import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getActiveTrip } from "@/lib/trip/service";

/** Recent edits for the change log panel. */
export const GET = handler(async () => {
  await requireUser();
  const db = await getDb();
  const trip = await getActiveTrip(db);
  if (!trip) return NextResponse.json({ changes: [] });
  const rows = await db
    .select({
      id: schema.changes.id,
      summary: schema.changes.summary,
      at: schema.changes.at,
      undone: schema.changes.undone,
      viaAi: schema.changes.viaAi,
      user: schema.users.name,
      color: schema.users.color,
    })
    .from(schema.changes)
    .leftJoin(schema.users, eq(schema.users.id, schema.changes.userId))
    .where(eq(schema.changes.tripId, trip.id))
    .orderBy(desc(schema.changes.id))
    .limit(50);
  return NextResponse.json({ changes: rows });
});
