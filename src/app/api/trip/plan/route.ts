import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { buildPlan } from "@/lib/trip/planner";
import { getActiveTrip, loadStops, toStopDTO } from "@/lib/trip/service";

export const GET = handler(async () => {
  const db = await getDb();
  const trip = await getActiveTrip(db);
  if (!trip) return NextResponse.json(null);
  const [stops, car] = await Promise.all([
    loadStops(db, trip.id),
    trip.carId ? db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)).then((r) => r[0] ?? null) : null,
  ]);
  return NextResponse.json(await buildPlan(stops.map(toStopDTO), car));
});
