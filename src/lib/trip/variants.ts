import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { JourneyPlanRow, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { recordChange } from "./changes";
import { loadPlanRows, settingsOf, viewedBackups } from "./plan-view";
import { nextPlanName, PLAN_FIELDS, snapshotPlan, stopInPlan } from "./plan-variants";
import { loadJourneys, loadStops, requireActiveTrip, toJourneyDTO, toStopDTO } from "./service";

async function journeyOf(journeyId: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const journeys = await loadJourneys(db, trip.id);
  const journey = journeys.find((j) => j.id === journeyId);
  if (!journey) throw new HttpError(404, "Journey not found");
  return { db, trip, journey, journeys };
}

async function planOf(id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [row] = await db.select().from(schema.journeyPlans).where(and(eq(schema.journeyPlans.id, id), eq(schema.journeyPlans.tripId, trip.id)));
  if (!row) throw new HttpError(404, "Plan not found");
  return { db, trip, row };
}

/**
 * New plan for a journey, starting as a copy of the plan being viewed. The first time, the
 * journey's current setup becomes "Plan A" (the default) and the new one is the backup.
 */
export async function createPlan(user: User, journeyId: number, name?: string) {
  const { db, trip, journey } = await journeyOf(journeyId);
  const rows = await loadPlanRows(db, trip.id);
  const mine = rows.filter((r) => r.journeyId === journeyId);
  const created: JourneyPlanRow[] = [];
  if (!mine.length) {
    const [a] = await db.insert(schema.journeyPlans).values({ tripId: trip.id, journeyId, name: "Plan A", order: 0, isDefault: true, settings: { stops: {} } }).returning();
    created.push(a);
    mine.push(a);
  }
  const viewing = (await viewedBackups(db, trip.id)).get(journeyId);
  const stops = (await loadStops(db, trip.id)).filter((s) => s.journeyId === journeyId).map(toStopDTO);
  const seen = viewing ? stops.map((s) => stopInPlan(s, settingsOf(viewing))) : stops;
  const j = toJourneyDTO(journey);
  const vs = viewing ? settingsOf(viewing) : null;
  const settings = snapshotPlan(vs && "departureAt" in vs ? { ...j, departureAt: vs.departureAt ?? null } : j, seen);
  const [row] = await db
    .insert(schema.journeyPlans)
    .values({
      tripId: trip.id,
      journeyId,
      name: name?.trim() || nextPlanName(mine.map((r) => r.name)),
      order: Math.max(...mine.map((r) => r.order)) + 1,
      settings,
    })
    .returning();
  created.push(row);
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "plan_create",
    summary: `${journey.name}: new plan “${row.name}”`,
    before: { journeyPlans: [] },
    after: { journeyPlans: created as never },
  });
  return row;
}

export async function renamePlan(user: User, id: number, name: string) {
  const { db, trip, row } = await planOf(id);
  const [after] = await db.update(schema.journeyPlans).set({ name }).where(eq(schema.journeyPlans.id, id)).returning();
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "plan_rename",
    summary: `Renamed “${row.name}” to “${name}”`,
    before: { journeyPlans: [row] as never },
    after: { journeyPlans: [after] as never },
  });
  return after;
}

/** Deletes a backup plan. When only the default is left, the journey goes back to a single plan. */
export async function deletePlan(user: User, id: number) {
  const { db, trip, row } = await planOf(id);
  if (row.isDefault) throw new HttpError(400, "This is the plan you're following — make another plan the default first");
  const mine = (await loadPlanRows(db, trip.id)).filter((r) => r.journeyId === row.journeyId);
  const left = mine.filter((r) => r.id !== id);
  const remove = left.length === 1 ? mine : [row];
  await db.delete(schema.journeyPlans).where(inArray(schema.journeyPlans.id, remove.map((r) => r.id)));
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "plan_delete",
    summary: `Deleted plan “${row.name}”`,
    before: { journeyPlans: remove as never },
    after: { journeyPlans: [] },
  });
}

/**
 * Follow a backup plan from now on: its stop settings and departure move into the trip itself
 * (what Live, exports and the co-pilot use), and the old default keeps a copy of how things were.
 */
export async function makeDefault(user: User, id: number) {
  const { db, trip, row } = await planOf(id);
  if (row.isDefault) return row;
  const { journey, journeys } = await journeyOf(row.journeyId);
  const mine = (await loadPlanRows(db, trip.id)).filter((r) => r.journeyId === row.journeyId);
  const oldDefault = mine.find((r) => r.isDefault);
  const stopRows = (await loadStops(db, trip.id)).filter((s) => s.journeyId === row.journeyId);
  const oldSnap = snapshotPlan(toJourneyDTO(journey), stopRows.map(toStopDTO));
  const settings = settingsOf(row);

  const stopsBefore = [];
  const stopsAfter = [];
  for (const r of stopRows) {
    const target = stopInPlan(toStopDTO(r), settings);
    const cur = toStopDTO(r);
    const patch: Record<string, unknown> = {};
    for (const f of PLAN_FIELDS) if (target[f] !== cur[f]) patch[f] = f === "fixedDepartAt" ? (target.fixedDepartAt ? new Date(target.fixedDepartAt) : null) : target[f];
    if (!Object.keys(patch).length) continue;
    stopsBefore.push(r);
    stopsAfter.push((await db.update(schema.stops).set(patch).where(eq(schema.stops.id, r.id)).returning())[0]);
  }

  const journeysBefore = [];
  const journeysAfter = [];
  const tripsBefore = [];
  const tripsAfter = [];
  if ("departureAt" in settings && (settings.departureAt ?? null) !== (journey.departureAt?.toISOString() ?? null)) {
    const departureAt = settings.departureAt ? new Date(settings.departureAt) : null;
    journeysBefore.push(journey);
    journeysAfter.push((await db.update(schema.journeys).set({ departureAt }).where(eq(schema.journeys.id, journey.id)).returning())[0]);
    if (journeys[0]?.id === journey.id && departureAt) {
      tripsBefore.push(trip);
      tripsAfter.push((await db.update(schema.trips).set({ departureAt, updatedAt: new Date() }).where(eq(schema.trips.id, trip.id)).returning())[0]);
    }
  }

  const plansBefore = [row, ...(oldDefault ? [oldDefault] : [])];
  const plansAfter = [(await db.update(schema.journeyPlans).set({ isDefault: true, settings: { stops: {} } }).where(eq(schema.journeyPlans.id, row.id)).returning())[0]];
  if (oldDefault) {
    plansAfter.push((await db.update(schema.journeyPlans).set({ isDefault: false, settings: oldSnap }).where(eq(schema.journeyPlans.id, oldDefault.id)).returning())[0]);
  }

  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "plan_default",
    summary: `${journey.name}: now following “${row.name}”`,
    before: { stops: stopsBefore as never, journeys: journeysBefore as never, trips: tripsBefore as never, journeyPlans: plansBefore as never },
    after: { stops: stopsAfter as never, journeys: journeysAfter as never, trips: tripsAfter as never, journeyPlans: plansAfter as never },
  });
  return plansAfter[0];
}
