import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import type { Traveller, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { recordChange } from "./changes";
import { requireActiveTrip } from "./service";
import type { TravellerDTO } from "./types";

const GUEST_COLORS = ["#22D3EE", "#A3E635", "#F472B6", "#FACC15", "#818CF8", "#FB923C", "#34D399"];

/**
 * Every account counts as crew: members join the trip automatically, the shared admin
 * account is added but switched off (it isn't a person). Runs on each read; cheap.
 */
async function sync(db: DB, tripId: number) {
  const [users, rows] = await Promise.all([
    db.select().from(schema.users).where(eq(schema.users.disabled, false)),
    db.select().from(schema.travellers).where(eq(schema.travellers.tripId, tripId)),
  ]);
  const have = new Set(rows.map((r) => r.userId));
  const missing = users.filter((u) => !have.has(u.id));
  if (missing.length) {
    await db
      .insert(schema.travellers)
      .values(missing.map((u) => ({ tripId, userId: u.id, name: u.name, onTrip: u.username !== "admin" })))
      .onConflictDoNothing();
  }
}

export async function loadTravellers(db: DB, tripId: number): Promise<TravellerDTO[]> {
  await sync(db, tripId);
  const rows = await db
    .select({ t: schema.travellers, userName: schema.users.name, color: schema.users.color, disabled: schema.users.disabled })
    .from(schema.travellers)
    .leftJoin(schema.users, eq(schema.users.id, schema.travellers.userId))
    .where(eq(schema.travellers.tripId, tripId))
    .orderBy(asc(schema.travellers.id));
  return rows
    .filter((r) => !r.disabled)
    .map(({ t, userName, color }) => ({
      id: t.id,
      userId: t.userId,
      name: userName ?? t.name,
      color: color ?? GUEST_COLORS[t.id % GUEST_COLORS.length],
      onTrip: t.onTrip,
      absentLegs: t.absentLegs ?? [],
    }));
}

async function log(db: DB, tripId: number, user: User, summary: string, before: Traveller[], after: Traveller[]) {
  await recordChange(db, { tripId, userId: user.id, action: "crew", summary, before: { travellers: before as never }, after: { travellers: after as never } });
}

export async function addGuest(user: User, name: string) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [row] = await db.insert(schema.travellers).values({ tripId: trip.id, name, onTrip: true }).returning();
  await log(db, trip.id, user, `Added ${name} to the crew`, [], [row]);
  return row;
}

export async function updateTraveller(user: User, id: number, patch: { onTrip?: boolean; absentLegs?: number[]; name?: string }) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [before] = await db.select().from(schema.travellers).where(and(eq(schema.travellers.id, id), eq(schema.travellers.tripId, trip.id)));
  if (!before) throw new HttpError(404, "Not found");
  if (patch.name && before.userId) throw new HttpError(400, "Rename accounts in Users");
  const set = { ...patch, ...(patch.absentLegs ? { absentLegs: [...new Set(patch.absentLegs)] } : {}) };
  const [after] = await db.update(schema.travellers).set(set).where(eq(schema.travellers.id, id)).returning();
  const who = patch.name ?? before.name;
  const summary =
    patch.onTrip !== undefined ? `${who} ${patch.onTrip ? "joins" : "is off"} the trip` : patch.absentLegs ? `Changed which legs ${who} is on` : `Edited ${who}`;
  await log(db, trip.id, user, summary, [before], [after]);
  return after;
}

export async function removeGuest(user: User, id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [before] = await db
    .select()
    .from(schema.travellers)
    .where(and(eq(schema.travellers.id, id), eq(schema.travellers.tripId, trip.id), isNull(schema.travellers.userId)));
  if (!before) throw new HttpError(404, "Only guests can be removed — switch an account off instead");
  await db.delete(schema.travellers).where(eq(schema.travellers.id, id));
  await log(db, trip.id, user, `Removed ${before.name} from the crew`, [before], []);
}
