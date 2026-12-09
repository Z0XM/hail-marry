import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import { hasGoogle } from "@/lib/geo/google";
import { getSetting } from "@/lib/settings";
import { loadBookings } from "./bookings";
import { applyTraffic, buildTripPlan } from "./planner";
import { overlayPlans } from "./plan-variants";
import { backupSettings, viewedBackups } from "./plan-view";
import { buildSchedule } from "./schedule";
import { getActiveTrip, loadJourneys, loadStops, toJourneyDTO, toStopDTO } from "./service";
import type { CarDTO, StopDTO, TripDTO } from "./types";

/** Everything needed to plan + schedule the active trip on the server. */
export async function loadPlanInputs(db?: DB) {
  db ??= await getDb();
  const trip = await getActiveTrip(db);
  if (!trip) return null;
  const [journeyRows, stopRows, car, timing, bookings, backups] = await Promise.all([
    loadJourneys(db, trip.id),
    loadStops(db, trip.id),
    trip.carId ? db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)).then((r) => r[0] ?? null) : null,
    getSetting("timing"),
    loadBookings(db, trip.id, null),
    viewedBackups(db, trip.id),
  ]);
  // Follows the plans this browser is viewing (default plan otherwise).
  const { journeys, stops } = overlayPlans(journeyRows.map(toJourneyDTO), stopRows.map(toStopDTO), backupSettings(backups));
  return { trip, journeys, stops, car: car as CarDTO | null, timing, bookings, viewing: [...backups.values()].map((r) => ({ journeyId: r.journeyId, name: r.name })) };
}

export type PlanInputs = NonNullable<Awaited<ReturnType<typeof loadPlanInputs>>>;

/** Route + (optionally traffic-aware) timing for a set of stops. `stops` may be a hypothetical variant. */
export async function computePlan(inp: PlanInputs, stops: StopDTO[] = inp.stops) {
  const { trip, journeys, car, timing, bookings } = inp;
  let plan = await buildTripPlan(journeys, stops, car);
  const sched = () =>
    buildSchedule({ trip: { departureAt: trip.departureAt?.toISOString() ?? null } as TripDTO, journeys, stops, bookings, travellers: [], timing, plan });
  if (timing.trafficAware && hasGoogle()) {
    // Schedule with traffic-free times, then re-time each leg group at its departure.
    const departures = new Map<string, number>();
    for (const js of sched().journeys) {
      for (const l of js.legs) {
        const k = `${js.journeyId}:${l.segment}`;
        if (!departures.has(k)) departures.set(k, l.departAt);
      }
    }
    plan = await applyTraffic(plan, stops, departures);
  }
  return { plan, schedule: sched() };
}
