import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { deleteFuel } from "@/lib/trip/ledger";

export const DELETE = handler(async (_req: NextRequest, ctx: RouteContext<"/api/fuel/[id]">) => {
  const user = await requireUser();
  await deleteFuel(user, Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
