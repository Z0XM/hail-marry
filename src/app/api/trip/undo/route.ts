import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { undo } from "@/lib/trip/changes";
import { requireActiveTrip } from "@/lib/trip/service";

export const POST = handler(async () => {
  await requireUser();
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const summary = await undo(db, trip.id);
  return NextResponse.json({ summary });
});
