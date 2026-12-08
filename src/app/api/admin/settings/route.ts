import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";
import { STATE_BOUNDS } from "@/lib/geo/region";
import { sharingChanged } from "@/lib/live/hub";
import { getSetting, setSetting } from "@/lib/settings";

export const GET = handler(async () => {
  await requireAdmin();
  return NextResponse.json({
    region_states: await getSetting("region_states"),
    timing: await getSetting("timing"),
    live_public: await getSetting("live_public"),
    available_states: Object.keys(STATE_BOUNDS),
  });
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const body = z.object({
  region_states: z.array(z.enum(Object.keys(STATE_BOUNDS) as [string, ...string[]])).min(1).optional(),
  live_public: z.boolean().optional(),
  timing: z
    .object({
      dayStart: hhmm,
      nightStart: hhmm,
      nightEnd: hhmm,
      maxDriveHours: z.number().min(1).max(24),
      minSleepHours: z.number().min(0).max(16),
      trafficAware: z.boolean(),
    })
    .optional(),
});

export const PUT = handler(async (req: NextRequest) => {
  await requireAdmin();
  const data = body.parse(await req.json());
  if (data.region_states) await setSetting("region_states", data.region_states);
  if (data.timing) await setSetting("timing", data.timing);
  if (data.live_public !== undefined) {
    await setSetting("live_public", data.live_public);
    sharingChanged();
  }
  return NextResponse.json({ ok: true });
});
