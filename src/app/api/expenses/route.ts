import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { expenseCreate } from "@/lib/trip/ledger-schema";
import { createExpense, toExpenseDTO } from "@/lib/trip/ledger";

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const { spentAt, ...rest } = expenseCreate.parse(await req.json());
  const row = await createExpense(user, { ...rest, ...(spentAt ? { spentAt: new Date(spentAt) } : {}) });
  return NextResponse.json({ expense: toExpenseDTO(row) });
});
