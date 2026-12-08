import { desc, eq, gte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";
import { istDayKey } from "@/lib/ai/client";

/** Last 30 days of AI usage per user, day and model. */
export const GET = handler(async () => {
  await requireAdmin();
  const db = await getDb();
  const since = istDayKey(Date.now() - 30 * 86_400_000);
  const rows = await db
    .select({
      day: schema.aiUsage.day,
      model: schema.aiUsage.model,
      userId: schema.aiUsage.userId,
      name: schema.users.name,
      input: schema.aiUsage.inputTokens,
      output: schema.aiUsage.outputTokens,
      cacheRead: schema.aiUsage.cacheReadTokens,
      micro: schema.aiUsage.costMicroUsd,
    })
    .from(schema.aiUsage)
    .innerJoin(schema.users, eq(schema.users.id, schema.aiUsage.userId))
    .where(gte(schema.aiUsage.day, since))
    .orderBy(desc(schema.aiUsage.day));
  return NextResponse.json({ today: istDayKey(), rows: rows.map((r) => ({ ...r, costUsd: r.micro / 1e6 })) });
});
