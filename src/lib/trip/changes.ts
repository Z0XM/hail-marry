import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "@/db";
import { schema } from "@/db";
import { HttpError } from "@/lib/auth/session";

/**
 * Tables whose rows can be undone/redone. All have a serial `id` primary key.
 * Order matters: parents before children so foreign keys are satisfied on restore.
 */
const TABLES = {
  cars: schema.cars,
  trips: schema.trips,
  journeys: schema.journeys,
  journeyPlans: schema.journeyPlans,
  stops: schema.stops,
  travellers: schema.travellers,
  bookings: schema.bookings,
  fuelLogs: schema.fuelLogs,
  expenses: schema.expenses,
} as const;
type TableName = keyof typeof TABLES;
type Row = { id: number } & Record<string, unknown>;
export type Snapshot = Partial<Record<TableName, Row[]>>;

const DATE_FIELDS = new Set(["createdAt", "updatedAt", "fixedDepartAt", "departureAt", "startsAt", "endsAt", "spentAt", "filledAt"]);

function revive(row: Row): Row {
  const out: Row = { ...row };
  for (const k of Object.keys(out)) {
    if (DATE_FIELDS.has(k) && typeof out[k] === "string") out[k] = new Date(out[k] as string);
  }
  return out;
}

/** Record an edit. Starting a new edit clears the redo stack. */
export async function recordChange(
  db: DB,
  c: { tripId: number; userId: number | null; action: string; summary: string; before: Snapshot; after: Snapshot; viaAi?: boolean },
) {
  await db.delete(schema.changes).where(and(eq(schema.changes.tripId, c.tripId), eq(schema.changes.undone, true)));
  await db.insert(schema.changes).values({
    tripId: c.tripId,
    userId: c.userId,
    viaAi: c.viaAi ?? false,
    action: c.action,
    summary: c.summary,
    before: c.before,
    after: c.after,
  });
}

/** Make the DB match `target` for every row mentioned in either snapshot. */
async function apply(db: DB, from: Snapshot, target: Snapshot) {
  for (const name of Object.keys(TABLES) as TableName[]) {
    const table = TABLES[name];
    const fromRows = from[name] ?? [];
    const toRows = (target[name] ?? []).map(revive);
    const toIds = new Set(toRows.map((r) => r.id));
    const removeIds = fromRows.map((r) => r.id).filter((id) => !toIds.has(id));
    if (removeIds.length) await db.delete(table).where(inArray(table.id, removeIds));
    for (const row of toRows) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await db.insert(table).values(row as any).onConflictDoUpdate({ target: table.id, set: row as any });
    }
  }
}

export async function undo(db: DB, tripId: number) {
  const [last] = await db
    .select()
    .from(schema.changes)
    .where(and(eq(schema.changes.tripId, tripId), eq(schema.changes.undone, false)))
    .orderBy(desc(schema.changes.id))
    .limit(1);
  if (!last) throw new HttpError(400, "Nothing to undo");
  await apply(db, last.after as Snapshot, last.before as Snapshot);
  await db.update(schema.changes).set({ undone: true }).where(eq(schema.changes.id, last.id));
  return last.summary;
}

export async function redo(db: DB, tripId: number) {
  const undone = await db
    .select()
    .from(schema.changes)
    .where(and(eq(schema.changes.tripId, tripId), eq(schema.changes.undone, true)))
    .orderBy(desc(schema.changes.id));
  const next = undone.at(-1); // oldest undone = the one undone last
  if (!next) throw new HttpError(400, "Nothing to redo");
  await apply(db, next.before as Snapshot, next.after as Snapshot);
  await db.update(schema.changes).set({ undone: false }).where(eq(schema.changes.id, next.id));
  return next.summary;
}
