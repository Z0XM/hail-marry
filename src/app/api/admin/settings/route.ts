import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";
import { STATE_BOUNDS } from "@/lib/geo/region";
import { hasAi } from "@/lib/ai/client";
import { sharingChanged } from "@/lib/live/hub";
import { getSetting, setSetting } from "@/lib/settings";

export const GET = handler(async () => {
  await requireAdmin();
  return NextResponse.json({
    region_states: await getSetting("region_states"),
    timing: await getSetting("timing"),
    live_public: await getSetting("live_public"),
    ai_model: await getSetting("ai_model"),
    ai_effort: await getSetting("ai_effort"),
    ai_daily_cap_usd: await getSetting("ai_daily_cap_usd"),
    ai_configured: hasAi(),
    available_states: Object.keys(STATE_BOUNDS),
  });
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const body = z.object({
  region_states: z.array(z.enum(Object.keys(STATE_BOUNDS) as [string, ...string[]])).min(1).optional(),
  live_public: z.boolean().optional(),
  ai_model: z.enum(["claude-haiku-5-5", "claude-sonnet-5-5"]).optional(),
  ai_effort: z.enum(["low", "medium", "high"]).optional(),
  ai_daily_cap_usd: z.number().min(0).max(50).optional(),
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
  if (data.ai_model) await setSetting("ai_model", data.ai_model);
  if (data.ai_effort) await setSetting("ai_effort", data.ai_effort);
  if (data.ai_daily_cap_usd !== undefined) await setSetting("ai_daily_cap_usd", data.ai_daily_cap_usd);
  if (data.live_public !== undefined) {
    await setSetting("live_public", data.live_public);
    sharingChanged();
  }
  return NextResponse.json({ ok: true });
});
