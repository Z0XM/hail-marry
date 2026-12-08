import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { getCurrentUser, requireUser } from "@/lib/auth/session";
import { hasAi } from "@/lib/ai/client";
import { generateNote, getNotes } from "@/lib/ai/place-notes";
import { placeKeyOf } from "@/lib/ai/place-notes-types";
import { getDb } from "@/db";
import { computePlan, loadPlanInputs } from "@/lib/trip/plan-server";

/** Cached notes for some places (public: general info). ?keys=a,b */
export const GET = handler(async (req: NextRequest) => {
  const keys = (req.nextUrl.searchParams.get("keys") ?? "").split(",").filter(Boolean);
  const user = await getCurrentUser();
  return NextResponse.json({ notes: await getNotes(keys), canGenerate: !!user && hasAi() });
});

const body = z.object({
  name: z.string().min(1).max(200),
  address: z.string().max(400).nullish(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  placeId: z.string().max(300).nullish(),
  stopId: z.number().int().nullish(),
});

/** Generate (or regenerate) one place's notes now. Crew only. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const b = body.parse(await req.json());
  let arriveAt: number | null = null;
  if (b.stopId) {
    // Check the visit day against opening days.
    const inp = await loadPlanInputs(await getDb());
    if (inp) arriveAt = (await computePlan(inp)).schedule.stopTimes.get(b.stopId)?.arriveAt ?? null;
  }
  const note = await generateNote(user, { placeKey: placeKeyOf(b), name: b.name, address: b.address, lat: b.lat, lng: b.lng, placeId: b.placeId, arriveAt });
  return NextResponse.json({ note });
});
