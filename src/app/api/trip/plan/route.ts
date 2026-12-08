import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { buildTripPlan } from "@/lib/trip/planner";
import { getActiveTrip, loadJourneys, loadStops, toJourneyDTO, toStopDTO } from "@/lib/trip/service";

export const GET = handler(async () => {
  const db = await getDb();
  const trip = await getActiveTrip(db);
  if (!trip) return NextResponse.json(null);
  const [journeys, stops, car] = await Promise.all([
    loadJourneys(db, trip.id),
    loadStops(db, trip.id),
    trip.carId ? db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)).then((r) => r[0] ?? null) : null,
  ]);
  return NextResponse.json(await buildTripPlan(journeys.map(toJourneyDTO), stops.map(toStopDTO), car));
});
