import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { addStopsBulk } from "@/lib/trip/service";
import { placeInput } from "@/lib/validators";

const body = z.object({
  journeyId: z.number().int().nullish(),
  places: z.array(placeInput).min(1).max(200),
  label: z.string().trim().max(120).nullish(),
});

/** Add many places at once as optional stops; skips duplicates and places outside the region. One undo step. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const { places, journeyId, label } = body.parse(await req.json());
  return NextResponse.json(await addStopsBulk(user, places, { journeyId: journeyId ?? null, label: label ?? null }));
});
