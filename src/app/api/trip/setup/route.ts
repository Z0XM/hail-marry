import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { saveSetup } from "@/lib/trip/service";
import { setupSchema } from "@/lib/trip/setup-schema";

export const PUT = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const data = setupSchema.parse(await req.json());
  // ?via=ai: applied from a co-pilot card (marked as such in the log).
  const viaAi = req.nextUrl.searchParams.get("via") === "ai";
  const trip = await saveSetup(
    user,
    { ...data, journeys: data.journeys.map((j) => ({ ...j, departureAt: j.departureAt ? new Date(j.departureAt) : null })) },
    viaAi,
  );
  return NextResponse.json({ tripId: trip.id });
});
