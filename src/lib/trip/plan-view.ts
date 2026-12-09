import "server-only";
import { asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { schema, type DB } from "@/db";
import type { JourneyPlanRow } from "@/db/schema";
import { parsePlanView, pickPlanFields, PLAN_VIEW_COOKIE, type JourneyPlanDTO, type PlanSettings, type PlanStopFields, type PlanView } from "./plan-variants";
import type { StopDTO } from "./types";

/** Which backup plans this browser is looking at (a cookie, so every request — co-pilot included — follows it). */
export async function readPlanView(): Promise<PlanView> {
  try {
    return parsePlanView((await cookies()).get(PLAN_VIEW_COOKIE)?.value);
  } catch {
    return {}; // outside a request
  }
}

export function loadPlanRows(db: DB, tripId: number) {
  return db.select().from(schema.journeyPlans).where(eq(schema.journeyPlans.tripId, tripId)).orderBy(asc(schema.journeyPlans.order), asc(schema.journeyPlans.id));
}

export const settingsOf = (row: JourneyPlanRow): PlanSettings => {
  const s = (row.settings ?? {}) as Partial<PlanSettings>;
  return { ...s, stops: s.stops ?? {} };
};

export const toPlanDTO = (r: JourneyPlanRow): JourneyPlanDTO => ({ id: r.id, journeyId: r.journeyId, name: r.name, order: r.order, isDefault: r.isDefault });

/** journeyId → the backup plan row being viewed (default plans and stale ids are dropped). */
export function pickBackups(rows: JourneyPlanRow[], view: PlanView): Map<number, JourneyPlanRow> {
  const out = new Map<number, JourneyPlanRow>();
  for (const [j, p] of Object.entries(view)) {
    const row = rows.find((r) => r.id === p && r.journeyId === Number(j) && !r.isDefault);
    if (row) out.set(row.journeyId, row);
  }
  return out;
}

export async function viewedBackups(db: DB, tripId: number) {
  return pickBackups(await loadPlanRows(db, tripId), await readPlanView());
}

export const backupSettings = (b: Map<number, JourneyPlanRow>) => new Map([...b].map(([j, r]) => [j, settingsOf(r)]));

/**
 * Writes per-plan stop fields into a backup plan. `current` gives each stop as the plan sees it now,
 * so the entry stays complete.
 */
export async function writePlanStops(
  db: DB,
  row: JourneyPlanRow,
  updates: Map<number, Partial<PlanStopFields>>,
  current: Map<number, StopDTO>,
  departureAt?: string | null,
): Promise<JourneyPlanRow> {
  const s = settingsOf(row);
  const stops = { ...s.stops };
  for (const [id, u] of updates) {
    const cur = current.get(id);
    stops[String(id)] = { ...(cur ? pickPlanFields(cur) : {}), ...stops[String(id)], ...u };
  }
  const settings: PlanSettings = { ...s, stops, ...(departureAt !== undefined ? { departureAt } : {}) };
  const [after] = await db.update(schema.journeyPlans).set({ settings }).where(eq(schema.journeyPlans.id, row.id)).returning();
  return after;
}
