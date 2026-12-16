import "server-only";
// Crew photos attached to stops.

import { and, asc, eq } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import type { User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { requireActiveTrip } from "./service";
import type { StopPhotoDTO } from "./types";

export async function loadPhotos(db: DB, tripId: number): Promise<StopPhotoDTO[]> {
  return db
    .select({ id: schema.stopPhotos.id, stopId: schema.stopPhotos.stopId, name: schema.stopPhotos.name, size: schema.stopPhotos.size })
    .from(schema.stopPhotos)
    .innerJoin(schema.stops, eq(schema.stops.id, schema.stopPhotos.stopId))
    .where(eq(schema.stops.tripId, tripId))
    .orderBy(asc(schema.stopPhotos.id));
}

const PHOTO = /^image\/(png|jpe?g|webp|heic|heif|gif)$/;
export const MAX_PHOTO = 6 * 1024 * 1024;

export async function addPhoto(user: User, stopId: number, file: File) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [s] = await db.select({ id: schema.stops.id }).from(schema.stops).where(and(eq(schema.stops.id, stopId), eq(schema.stops.tripId, trip.id)));
  if (!s) throw new HttpError(404, "Stop not found");
  if (file.size > MAX_PHOTO) throw new HttpError(413, "Photo is over 6 MB");
  if (!PHOTO.test(file.type)) throw new HttpError(415, "Only images");
  const [row] = await db
    .insert(schema.stopPhotos)
    .values({ stopId, name: file.name.slice(0, 200) || "photo", mime: file.type, size: file.size, data: Buffer.from(await file.arrayBuffer()), uploadedBy: user.id })
    .returning({ id: schema.stopPhotos.id, stopId: schema.stopPhotos.stopId, name: schema.stopPhotos.name, size: schema.stopPhotos.size });
  return row;
}

export async function getPhoto(id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [row] = await db
    .select({ p: schema.stopPhotos, tripId: schema.stops.tripId })
    .from(schema.stopPhotos)
    .innerJoin(schema.stops, eq(schema.stops.id, schema.stopPhotos.stopId))
    .where(eq(schema.stopPhotos.id, id));
  if (!row || row.tripId !== trip.id) throw new HttpError(404, "Not found");
  return row.p;
}

export async function deletePhoto(id: number) {
  const db = await getDb();
  await getPhoto(id);
  await db.delete(schema.stopPhotos).where(eq(schema.stopPhotos.id, id));
}
