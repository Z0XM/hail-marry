import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { hasGoogle, placeDetails } from "@/lib/geo/google";
import { isAllowed } from "@/lib/geo/region";
import { getRegion } from "@/lib/trip/service";

export const GET = handler(async (req: NextRequest, ctx: RouteContext<"/api/geo/place/[id]">) => {
  await requireUser();
  if (!hasGoogle()) throw new HttpError(503, "Place search needs GOOGLE_MAPS_SERVER_KEY");
  const place = await placeDetails((await ctx.params).id, req.nextUrl.searchParams.get("session") ?? undefined);
  const region = await getRegion();
  return NextResponse.json({ place, allowed: isAllowed(region.states, place.state, place.lat, place.lng) });
});
