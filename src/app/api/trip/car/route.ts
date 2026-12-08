import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { setCarMileage } from "@/lib/trip/ledger";

/** Set the car's mileage (e.g. the real figure from the fuel log). */
export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const { mileageKmpl } = z.object({ mileageKmpl: z.number().min(1).max(60) }).parse(await req.json());
  await setCarMileage(user, Math.round(mileageKmpl * 10) / 10);
  return NextResponse.json({ ok: true });
});
