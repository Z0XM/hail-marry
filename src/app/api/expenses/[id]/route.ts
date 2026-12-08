import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { expensePatch } from "@/lib/trip/ledger-schema";
import { deleteExpense, toExpenseDTO, updateExpense } from "@/lib/trip/ledger";

type Ctx = RouteContext<"/api/expenses/[id]">;

export const PATCH = handler(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { spentAt, ...rest } = expensePatch.parse(await req.json());
  const row = await updateExpense(user, Number((await ctx.params).id), { ...rest, ...(spentAt ? { spentAt: new Date(spentAt) } : {}) });
  return NextResponse.json({ expense: toExpenseDTO(row) });
});

export const DELETE = handler(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  await deleteExpense(user, Number((await ctx.params).id));
  return NextResponse.json({ ok: true });
});
