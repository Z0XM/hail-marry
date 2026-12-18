// What Trip Setup saves: trip name, car, and every journey with its main cities in order.
// Shared by the setup endpoint and the co-pilot's propose_setup cards.

import { z } from "zod";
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

export const setupSchema = z.object({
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
export type SetupPayload = z.infer<typeof setupSchema>;
