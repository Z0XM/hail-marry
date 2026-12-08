// Shape of an AI place note (§5.7). Shared by server and client.

import { z } from "zod";

const s = z.string().nullable();

export const placeNoteSchema = z.object({
  summary: z.string(),
  suggested_duration_min: z.number().nullable(),
  timings: z.object({ hours: s, closed_days: z.array(z.string()), best_time: s, last_entry: s }),
  tickets: z.object({ indian_adult: s, child: s, foreigner: s, camera: s, how_to_buy: s, advance_booking: z.boolean().nullable() }),
  parking: z.object({ available: z.boolean().nullable(), details: s, cost: s, tips: s }),
  tips: z.array(z.string()),
  warnings: z.array(z.string()),
  sources: z.array(z.object({ title: z.string(), url: z.string() })),
});
export type PlaceNoteData = z.infer<typeof placeNoteSchema>;

export type PlaceNoteDTO = { placeKey: string; name: string; data: PlaceNoteData; model: string; createdAt: string; stale: boolean };

export const STALE_DAYS = 60;

/** Google place ID when known, else rounded coordinates. */
export const placeKeyOf = (p: { placeId?: string | null; lat: number; lng: number }) => p.placeId || `ll:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
