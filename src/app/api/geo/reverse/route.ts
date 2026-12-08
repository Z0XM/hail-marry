import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { reverseGeocode } from "@/lib/geo/google";
import { isAllowed } from "@/lib/geo/region";
import { getRegion } from "@/lib/trip/service";
import { lat, lng } from "@/lib/validators";

export const GET = handler(async (req: NextRequest) => {
  await requireUser();
  const p = z
    .object({ lat: z.coerce.number().pipe(lat), lng: z.coerce.number().pipe(lng) })
    .parse(Object.fromEntries(req.nextUrl.searchParams));
  const place = await reverseGeocode(p);
  const region = await getRegion();
  return NextResponse.json({ place, allowed: isAllowed(region.states, place.state, place.lat, place.lng) });
});
