import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";
import { STATE_BOUNDS } from "@/lib/geo/region";
import { getSetting, setSetting } from "@/lib/settings";

export const GET = handler(async () => {
  await requireAdmin();
  return NextResponse.json({
    region_states: await getSetting("region_states"),
    available_states: Object.keys(STATE_BOUNDS),
  });
});

const body = z.object({
  region_states: z.array(z.enum(Object.keys(STATE_BOUNDS) as [string, ...string[]])).min(1).optional(),
});

export const PUT = handler(async (req: NextRequest) => {
  await requireAdmin();
  const data = body.parse(await req.json());
  if (data.region_states) await setSetting("region_states", data.region_states);
  return NextResponse.json({ ok: true });
});
