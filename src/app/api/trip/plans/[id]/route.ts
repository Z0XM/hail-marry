import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { toPlanDTO } from "@/lib/trip/plan-view";
import { deletePlan, makeDefault, renamePlan } from "@/lib/trip/variants";

const patch = z.object({ name: z.string().trim().min(1).max(40).optional(), makeDefault: z.literal(true).optional() });
const idOf = async (ctx: RouteContext<"/api/trip/plans/[id]">) => Number((await ctx.params).id);

export const PATCH = handler(async (req: NextRequest, ctx: RouteContext<"/api/trip/plans/[id]">) => {
  const user = await requireUser();
  const id = await idOf(ctx);
  const b = patch.parse(await req.json());
  let row = b.name ? await renamePlan(user, id, b.name) : null;
  if (b.makeDefault) row = await makeDefault(user, id);
  return NextResponse.json({ plan: row ? toPlanDTO(row) : null });
});

export const DELETE = handler(async (_req: NextRequest, ctx: RouteContext<"/api/trip/plans/[id]">) => {
  const user = await requireUser();
  await deletePlan(user, await idOf(ctx));
  return NextResponse.json({ ok: true });
});
