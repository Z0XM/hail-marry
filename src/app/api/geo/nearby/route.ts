import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { hasGoogle, searchNearby } from "@/lib/geo/google";
import { NEARBY, type NearbyKind } from "@/lib/geo/nearby-types";

const q = z.object({
  kind: z.enum(Object.keys(NEARBY) as [NearbyKind, ...NearbyKind[]]),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radius: z.coerce.number().min(200).max(50_000).default(5_000),
});

export const GET = handler(async (req: NextRequest) => {
  await requireUser();
  const p = q.parse(Object.fromEntries(req.nextUrl.searchParams));
  return NextResponse.json({ enabled: hasGoogle(), places: await searchNearby(p.kind, p, p.radius) });
});
