import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { setSegmentOrder } from "@/lib/trip/service";

const body = z.object({
  segment: z.number().int().min(0),
  orderedIds: z.array(z.number().int()).nullable(),
  currentIds: z.array(z.number().int()),
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const b = body.parse(await req.json());
  await setSegmentOrder(user, b.segment, b.orderedIds, b.currentIds);
  return NextResponse.json({ ok: true });
});
