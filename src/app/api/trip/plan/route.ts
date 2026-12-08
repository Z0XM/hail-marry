import { NextResponse } from "next/server";
import { handler } from "@/lib/api";
import { computePlan, loadPlanInputs } from "@/lib/trip/plan-server";

export const GET = handler(async () => {
  const inp = await loadPlanInputs();
  if (!inp) return NextResponse.json(null);
  return NextResponse.json((await computePlan(inp)).plan);
});
