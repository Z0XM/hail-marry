import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { saveCostExtras } from "@/lib/trip/service";

const body = z.object({
  foodPerPersonPerDay: z.number().min(0).max(100_000),
  bufferPct: z.number().min(0).max(100),
  lines: z.array(z.object({ label: z.string().trim().max(80), amount: z.number().min(0).max(10_000_000), perPerson: z.boolean() })).max(30),
});

export const PUT = handler(async (req: NextRequest) => {
  const user = await requireUser();
  await saveCostExtras(user, body.parse(await req.json()));
  return NextResponse.json({ ok: true });
});
