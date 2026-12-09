import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { recordFix } from "@/lib/live/hub";
import { userFromBasicAuth } from "@/lib/live/tracking";

// OwnTracks HTTP mode: the app POSTs one JSON message per request and expects a JSON array back.
// https://owntracks.org/booklet/tech/http/
const location = z.object({
  _type: z.literal("location"),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  tst: z.number().int(),
  acc: z.number().min(0).optional(),
  /** km/h */
  vel: z.number().min(0).optional(),
  /** heading, degrees */
  cog: z.number().min(0).max(360).optional(),
  /** battery % */
  batt: z.number().min(0).max(100).optional(),
  /** battery status: 0 unknown, 1 unplugged, 2 charging, 3 full */
  bs: z.number().int().optional(),
});

export async function POST(req: NextRequest) {
  const user = await userFromBasicAuth(req.headers.get("authorization"));
  if (!user) return NextResponse.json({ error: "Bad username or tracking token" }, { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Hail Marry"' } });
  const body = await req.json().catch(() => null);
  const f = location.safeParse(body);
  // Other message types (waypoints, transitions, status…) are fine to ignore.
  if (!f.success) return NextResponse.json([]);
  const m = f.data;
  const now = Date.now();
  const tst = m.tst * 1000;
  const at = tst <= now + 60_000 ? Math.min(tst, now) : now;
  // Very old queued points would make the live dot jump back in time.
  if (now - at > 6 * 3600_000) return NextResponse.json([]);
  await recordFix(user, {
    lat: m.lat,
    lng: m.lon,
    accuracy: m.acc ?? null,
    speed: m.vel != null ? m.vel / 3.6 : null,
    heading: m.cog ?? null,
    battery: m.batt != null ? m.batt / 100 : null,
    charging: m.bs === 2 || m.bs === 3 ? true : m.bs === 1 ? false : null,
    at,
  });
  return NextResponse.json([]);
}
