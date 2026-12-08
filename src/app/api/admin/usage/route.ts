import { desc, gte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";

/** External API calls vs cache hits, last 31 days. */
export const GET = handler(async () => {
  await requireAdmin();
  const db = await getDb();
  const since = new Date(Date.now() - 31 * 86400_000).toISOString().slice(0, 10);
  const rows = await db.select().from(schema.apiUsage).where(gte(schema.apiUsage.day, since)).orderBy(desc(schema.apiUsage.day));
  return NextResponse.json({ rows });
});
