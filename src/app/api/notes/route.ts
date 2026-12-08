import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { requireActiveTrip } from "@/lib/trip/service";
import { lat, lng } from "@/lib/validators";

const body = z.object({
  target: z.enum(["stop", "place", "point", "day", "trip"]),
  stopId: z.number().int().nullish(),
  placeId: z.string().max(300).nullish(),
  placeName: z.string().max(120).nullish(),
  lat: lat.nullish(),
  lng: lng.nullish(),
  day: z.number().int().min(1).max(60).nullish(),
  body: z.string().trim().min(1).max(5000),
  visibility: z.enum(["private", "crew", "public"]).default("crew"),
  pinned: z.boolean().default(false),
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const data = body.parse(await req.json());
  if (["stop", "place", "point"].includes(data.target) && (data.lat == null || data.lng == null)) {
    throw new HttpError(400, "Location required for this note");
  }
  if (data.target === "stop" && !data.stopId) throw new HttpError(400, "stopId required");
  if (data.target === "day" && !data.day) throw new HttpError(400, "day required");
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [note] = await db
    .insert(schema.userNotes)
    .values({ ...data, tripId: trip.id, authorId: user.id })
    .returning();
  return NextResponse.json({ id: note.id });
});
