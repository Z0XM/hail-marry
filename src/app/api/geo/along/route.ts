import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { hasGoogle, searchAlong } from "@/lib/geo/google";
import { NEARBY, type NearbyKind } from "@/lib/geo/nearby-types";

const body = z.object({
  kind: z.enum(Object.keys(NEARBY) as [NearbyKind, ...NearbyKind[]]),
  polyline: z.string().min(4).max(20_000),
});

/** Places along the road ahead (the client sends the next stretch of route as an encoded polyline). */
export const POST = handler(async (req: NextRequest) => {
  await requireUser();
  const p = body.parse(await req.json());
  return NextResponse.json({ enabled: hasGoogle(), places: await searchAlong(p.kind, p.polyline) });
});
