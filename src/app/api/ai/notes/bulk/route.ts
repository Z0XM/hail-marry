import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { pollBulk, startBulk } from "@/lib/ai/place-notes";
import { placeKeyOf } from "@/lib/ai/place-notes-types";
import { getDb } from "@/db";
import { computePlan, loadPlanInputs } from "@/lib/trip/plan-server";

/** Status of the bulk run; collects results once the batch has ended. */
export const GET = handler(async () => {
  await requireUser();
  return NextResponse.json(await pollBulk());
});

/** Start notes for every stop that has none yet (Message Batches, half price). */
export const POST = handler(async () => {
  const user = await requireUser();
  const inp = await loadPlanInputs(await getDb());
  if (!inp) return NextResponse.json({ started: false, count: 0 });
  const { schedule } = await computePlan(inp);
  const targets = inp.stops
    .filter((s) => s.kind !== "anchor" && s.enabled)
    .map((s) => ({ placeKey: placeKeyOf(s), name: s.name, address: s.address, lat: s.lat, lng: s.lng, placeId: s.placeId, arriveAt: schedule.stopTimes.get(s.id)?.arriveAt ?? null }));
  return NextResponse.json(await startBulk(user, targets));
});
