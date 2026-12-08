import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { weatherAt } from "@/lib/geo/weather";

const body = z.object({
  points: z
    .array(z.object({ key: z.string().max(40), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), at: z.number().int() }))
    .max(120),
});

/** Weather at arrival for each stop (public: it's general info). */
export const POST = handler(async (req: NextRequest) => {
  const { points } = body.parse(await req.json());
  const out = await weatherAt(points);
  return NextResponse.json({ weather: Object.fromEntries(points.map((p, i) => [p.key, out[i]])) });
});
