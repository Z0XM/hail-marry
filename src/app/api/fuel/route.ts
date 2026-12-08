import { NextResponse, type NextRequest } from "next/server";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { fuelCreate } from "@/lib/trip/ledger-schema";
import { logFuel, toFuelDTO } from "@/lib/trip/ledger";

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const row = await logFuel(user, fuelCreate.parse(await req.json()));
  return NextResponse.json({ fuel: toFuelDTO(row) });
});
