import { z } from "zod";

export const lat = z.number().min(-90).max(90);
export const lng = z.number().min(-180).max(180);

export const placeInput = z.object({
  name: z.string().trim().min(1).max(120),
  address: z.string().max(300).nullish(),
  lat,
  lng,
  placeId: z.string().max(300).nullish(),
  state: z.string().max(80).nullish(),
});
