import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { repeatStop, toStopDTO } from "@/lib/trip/service";

type Ctx = RouteContext<"/api/trip/stops/[id]/repeat">;

const body = z.object({
  /** Leg to put the copy in (0-based); null = let routing decide (optional stops). */
  segment: z.number().int().min(0).nullable(),
  /** That leg's stops in the order shown; the copy goes after them. */
  legIds: z.array(z.number().int()).max(100),
});

/** Add the same place to the trip again (e.g. back to the hotel). One undo step. */
export const POST = handler(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const b = body.parse(await req.json());
  const stop = await repeatStop(user, Number(id), b.segment, b.legIds);
  return NextResponse.json({ stop: toStopDTO(stop) });
});
