import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";
import { addGuest, loadTravellers } from "@/lib/trip/crew";
import { getActiveTrip, loadJourneys, loadStops } from "@/lib/trip/service";

/** Crew + every leg (anchor → next anchor) across journeys, for the who-is-on-which-leg grid. */
export const GET = handler(async () => {
  await requireAdmin();
  const db = await getDb();
  const trip = await getActiveTrip(db);
  if (!trip) return NextResponse.json({ travellers: [], legs: [] });
  const [travellers, journeys, stops] = await Promise.all([loadTravellers(db, trip.id), loadJourneys(db, trip.id), loadStops(db, trip.id)]);
  const legs = journeys.flatMap((j) => {
    const anchors = stops.filter((s) => s.journeyId === j.id && s.kind === "anchor").sort((a, b) => a.order - b.order);
    return anchors.slice(0, -1).map((a, k) => ({ fromAnchorId: a.id, journeyId: j.id, journeyName: j.name, from: a.name, to: anchors[k + 1].name }));
  });
  return NextResponse.json({ travellers, legs });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireAdmin();
  const { name } = z.object({ name: z.string().trim().min(1).max(40) }).parse(await req.json());
  const row = await addGuest(user, name);
  return NextResponse.json({ id: row.id });
});
