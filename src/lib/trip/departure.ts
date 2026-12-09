import "server-only";

import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { recordChange } from "./changes";
import { fmtDateTime } from "./schedule";
import { viewedBackups, writePlanStops } from "./plan-view";
import { requireActiveTrip } from "./service";

/** Set when a journey leaves (one undo step). The first journey's time is also the trip's. */
export async function setDeparture(user: User, journeyId: number, departureAt: Date) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [before] = await db.select().from(schema.journeys).where(and(eq(schema.journeys.id, journeyId), eq(schema.journeys.tripId, trip.id)));
  if (!before) throw new HttpError(404, "Journey not found");
  // Looking at a backup plan: only that plan's departure moves.
  const backup = (await viewedBackups(db, trip.id)).get(journeyId);
  if (backup) {
    const planAfter = await writePlanStops(db, backup, new Map(), new Map(), departureAt.toISOString());
    await recordChange(db, {
      tripId: trip.id,
      userId: user.id,
      action: "departure",
      summary: `${before.name} (${backup.name}): leave ${fmtDateTime(departureAt.getTime())}`,
      before: { journeyPlans: [backup] as never },
      after: { journeyPlans: [planAfter] as never },
    });
    return { ...before, departureAt };
  }
  const [after] = await db.update(schema.journeys).set({ departureAt }).where(eq(schema.journeys.id, journeyId)).returning();
  const first = (await db.select().from(schema.journeys).where(eq(schema.journeys.tripId, trip.id))).sort((a, b) => a.order - b.order)[0];
  let tripAfter = trip;
  if (first?.id === journeyId) [tripAfter] = await db.update(schema.trips).set({ departureAt, updatedAt: new Date() }).where(eq(schema.trips.id, trip.id)).returning();
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "departure",
    summary: `${before.name}: leave ${fmtDateTime(departureAt.getTime())}`,
    before: { journeys: [before] as never, trips: [trip] as never },
    after: { journeys: [after] as never, trips: [tripAfter] as never },
  });
  return after;
}
