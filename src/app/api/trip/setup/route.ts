import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { saveSetup } from "@/lib/trip/service";
import { placeInput } from "@/lib/validators";

const body = z.object({
  name: z.string().trim().min(1).max(80),
  departureAt: z.iso.datetime({ offset: true }).nullable(),
  anchors: z
    .array(placeInput.extend({ id: z.number().int().optional(), dwellMin: z.number().int().min(0).max(4320).optional() }))
    .min(2)
    .max(12),
  car: z.object({
    name: z.string().trim().min(1).max(60),
    fuel: z.enum(["petrol", "diesel", "cng", "ev"]),
    tankLitres: z.number().positive().max(200),
    mileageKmpl: z.number().positive().max(60),
    reservePct: z.number().int().min(5).max(50),
    fuelPricePerLitre: z.number().positive().max(500),
  }),
});

export const PUT = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const data = body.parse(await req.json());
  const trip = await saveSetup(user, {
    ...data,
    departureAt: data.departureAt ? new Date(data.departureAt) : null,
  });
  return NextResponse.json({ tripId: trip.id });
});
