import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { clearTrack, recordFix } from "@/lib/live/hub";

const body = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000).nullish(),
  speed: z.number().min(0).max(100).nullish(),
  heading: z.number().min(0).max(360).nullish(),
  battery: z.number().min(0).max(1).nullish(),
  charging: z.boolean().nullish(),
  /** Device time of the fix; clamped to now so a wrong phone clock can't jump ahead. */
  at: z.number().int().optional(),
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const f = body.parse(await req.json());
  const now = Date.now();
  const at = f.at && f.at <= now && now - f.at < 10 * 60_000 ? f.at : now;
  const r = await recordFix(user, {
    lat: f.lat,
    lng: f.lng,
    accuracy: f.accuracy ?? null,
    speed: f.speed ?? null,
    heading: f.heading ?? null,
    battery: f.battery ?? null,
    charging: f.charging ?? null,
    at,
  });
  return NextResponse.json(r);
});

/** Forget my live position and my stored track. */
export const DELETE = handler(async () => {
  const user = await requireUser();
  await clearTrack(user.id);
  return NextResponse.json({ ok: true });
});
