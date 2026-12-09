import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { planBatchSchema } from "@/lib/trip/plan-batch";
import { applyPlanBatch } from "@/lib/trip/service";

/** Apply a co-pilot plan (one undo step). */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const batch = planBatchSchema.parse(await req.json());
  const changed = await applyPlanBatch(user, batch);
  return NextResponse.json({ changed });
});
