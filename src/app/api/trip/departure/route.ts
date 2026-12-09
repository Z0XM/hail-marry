import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { setDeparture } from "@/lib/trip/departure";

/** Move a journey's departure time (e.g. "leave 30 min later"). */
export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const { journeyId, departureAt } = z.object({ journeyId: z.number().int(), departureAt: z.iso.datetime({ offset: true }) }).parse(await req.json());
  const j = await setDeparture(user, journeyId, new Date(departureAt));
  return NextResponse.json({ journeyId: j.id, departureAt: j.departureAt?.toISOString() ?? null });
});
