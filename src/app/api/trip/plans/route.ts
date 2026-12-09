import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { toPlanDTO } from "@/lib/trip/plan-view";
import { createPlan } from "@/lib/trip/variants";

const body = z.object({ journeyId: z.number().int(), name: z.string().trim().max(40).optional() });

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const { journeyId, name } = body.parse(await req.json());
  return NextResponse.json({ plan: toPlanDTO(await createPlan(user, journeyId, name)) });
});
