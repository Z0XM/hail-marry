import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireAdmin } from "@/lib/auth/session";
import { removeGuest, updateTraveller } from "@/lib/trip/crew";

type Ctx = RouteContext<"/api/admin/crew/[id]">;
const patch = z.object({
  onTrip: z.boolean().optional(),
  absentLegs: z.array(z.number().int()).max(200).optional(),
  name: z.string().trim().min(1).max(40).optional(),
});

export const PATCH = handler(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireAdmin();
  await updateTraveller(user, Number((await ctx.params).id), patch.parse(await req.json()));
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireAdmin();
  await removeGuest(user, Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
