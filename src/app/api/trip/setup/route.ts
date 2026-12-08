import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { saveSetup } from "@/lib/trip/service";
import { placeInput } from "@/lib/validators";

const journey = z.object({
  id: z.number().int().optional(),
  name: z.string().trim().min(1).max(40),
  departureAt: z.iso.datetime({ offset: true }).nullable(),
  anchors: z
    .array(placeInput.extend({ id: z.number().int().optional(), dwellMin: z.number().int().min(0).max(4320).optional() }))
    .min(2)
    .max(12),
});

const body = z.object({
  name: z.string().trim().min(1).max(80),
  journeys: z.array(journey).min(1).max(6),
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
    journeys: data.journeys.map((j) => ({ ...j, departureAt: j.departureAt ? new Date(j.departureAt) : null })),
  });
  return NextResponse.json({ tripId: trip.id });
});
