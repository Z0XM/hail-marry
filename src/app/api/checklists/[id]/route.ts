import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { deleteItem, updateItem } from "@/lib/trip/ledger";

type Ctx = RouteContext<"/api/checklists/[id]">;
const patch = z.object({ done: z.boolean().optional(), text: z.string().trim().min(1).max(200).optional(), assignee: z.number().int().nullable().optional() });

export const PATCH = handler(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  await updateItem(user, Number((await ctx.params).id), patch.parse(await req.json()));
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (_req: NextRequest, ctx: Ctx) => {
  await requireUser();
  await deleteItem(Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
