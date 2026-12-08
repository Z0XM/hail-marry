import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { hasAi, spentTodayUsd } from "@/lib/ai/client";
import { getSetting } from "@/lib/settings";

/** The signed-in user's AI allowance for today. */
export const GET = handler(async () => {
  const user = await requireUser();
  const [cap, model, spent] = await Promise.all([getSetting("ai_daily_cap_usd"), getSetting("ai_model"), spentTodayUsd(user.id)]);
  return NextResponse.json({ enabled: hasAi() && cap > 0, configured: hasAi(), capUsd: cap, spentUsd: spent, defaultModel: model });
});
