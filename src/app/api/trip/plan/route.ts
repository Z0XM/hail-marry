import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { hasGoogle } from "@/lib/geo/google";
import { getSetting } from "@/lib/settings";
import { loadBookings } from "@/lib/trip/bookings";
import { applyTraffic, buildTripPlan } from "@/lib/trip/planner";
import { buildSchedule } from "@/lib/trip/schedule";
import { getActiveTrip, loadJourneys, loadStops, toJourneyDTO, toStopDTO } from "@/lib/trip/service";
import type { TripDTO } from "@/lib/trip/types";

export const GET = handler(async () => {
  const db = await getDb();
  const trip = await getActiveTrip(db);
  if (!trip) return NextResponse.json(null);
  const [journeyRows, stopRows, car, timing] = await Promise.all([
    loadJourneys(db, trip.id),
    loadStops(db, trip.id),
    trip.carId ? db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)).then((r) => r[0] ?? null) : null,
    getSetting("timing"),
  ]);
  const journeys = journeyRows.map(toJourneyDTO);
  const stops = stopRows.map(toStopDTO);
  let plan = await buildTripPlan(journeys, stops, car);

  if (timing.trafficAware && hasGoogle()) {
    // Schedule with traffic-free times, then re-time each leg group at its departure.
    const schedule = buildSchedule({
      trip: { departureAt: trip.departureAt?.toISOString() ?? null } as TripDTO,
      journeys,
      stops,
      bookings: await loadBookings(db, trip.id, null), // times only
      travellers: [],
      timing,
      plan,
    });
    const departures = new Map<string, number>();
    for (const js of schedule.journeys) {
      for (const l of js.legs) {
        const k = `${js.journeyId}:${l.segment}`;
        if (!departures.has(k)) departures.set(k, l.departAt);
      }
    }
    plan = await applyTraffic(plan, stops, departures);
  }
  return NextResponse.json(plan);
});
