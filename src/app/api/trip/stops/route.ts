import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { isAllowed } from "@/lib/geo/region";
import { addStop, getRegion, toStopDTO } from "@/lib/trip/service";
import { placeInput } from "@/lib/validators";

const body = placeInput.extend({
  journeyId: z.number().int().nullish(),
  kind: z.enum(["visit", "hotel", "meal", "fuel", "rest", "custom"]).default("visit"),
  priority: z.enum(["primary", "secondary"]).default("primary"),
  dwellMin: z.number().int().min(0).max(4320).default(60),
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const { state, ...data } = body.parse(await req.json());
  const region = await getRegion();
  if (!isAllowed(region.states, state ?? null, data.lat, data.lng)) {
    throw new HttpError(400, `Outside the trip region (${region.states.join(", ")})`);
  }
  const stop = await addStop(user, data);
  return NextResponse.json({ stop: toStopDTO(stop) });
});
