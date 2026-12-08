import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import type { Booking, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { recordChange } from "./changes";
import { requireActiveTrip } from "./service";
import type { BookingDTO, BookingFileDTO, BookingType } from "./types";

const TYPE_LABEL: Record<BookingType, string> = {
  hotel: "Hotel",
  ticket: "Tickets",
  activity: "Activity",
  restaurant: "Restaurant",
  transport: "Transport",
  other: "Booking",
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toDTO(b: Booking, files: BookingFileDTO[], crew: boolean): BookingDTO {
  const base = { id: b.id, stopId: b.stopId, type: b.type, startsAt: iso(b.startsAt), endsAt: iso(b.endsAt), costBasis: b.costBasis };
  if (!crew) {
    // Public: "Hotel · 2 nights" only — no names, numbers, costs or files.
    return {
      ...base,
      title: TYPE_LABEL[b.type],
      masked: true,
      provider: null,
      confirmationNo: null,
      address: null,
      phone: null,
      cost: null,
      paymentStatus: "unpaid",
      paidAmount: null,
      guests: null,
      notes: null,
      files: [],
    };
  }
  return {
    ...base,
    title: b.title,
    masked: false,
    provider: b.provider,
    confirmationNo: b.confirmationNo,
    address: b.address,
    phone: b.phone,
    cost: b.cost,
    paymentStatus: b.paymentStatus,
    paidAmount: b.paidAmount,
    guests: b.guests ?? null,
    notes: b.notes,
    files,
  };
}

export async function loadBookings(db: DB, tripId: number, viewer: User | null): Promise<BookingDTO[]> {
  const rows = await db.select().from(schema.bookings).where(eq(schema.bookings.tripId, tripId)).orderBy(asc(schema.bookings.startsAt), asc(schema.bookings.id));
  if (!rows.length) return [];
  const files = viewer
    ? await db
        .select({ id: schema.bookingFiles.id, bookingId: schema.bookingFiles.bookingId, name: schema.bookingFiles.name, mime: schema.bookingFiles.mime, size: schema.bookingFiles.size })
        .from(schema.bookingFiles)
        .where(inArray(schema.bookingFiles.bookingId, rows.map((r) => r.id)))
        .orderBy(asc(schema.bookingFiles.id))
    : [];
  return rows.map((b) =>
    toDTO(
      b,
      files.filter((f) => f.bookingId === b.id).map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size })),
      !!viewer,
    ),
  );
}

export type BookingInput = {
  stopId?: number | null;
  type: BookingType;
  title: string;
  provider?: string | null;
  confirmationNo?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  address?: string | null;
  phone?: string | null;
  cost?: number | null;
  costBasis?: "total" | "per_person";
  paymentStatus?: "unpaid" | "paid" | "pay_at_venue" | "partial";
  paidAmount?: number | null;
  guests?: number[] | null;
  notes?: string | null;
};

async function checkStop(db: DB, tripId: number, stopId: number | null | undefined) {
  if (!stopId) return;
  const [s] = await db.select({ id: schema.stops.id }).from(schema.stops).where(and(eq(schema.stops.id, stopId), eq(schema.stops.tripId, tripId)));
  if (!s) throw new HttpError(400, "Unknown stop");
}

function checkDates(i: Partial<BookingInput>) {
  if (i.startsAt && i.endsAt && i.endsAt < i.startsAt) throw new HttpError(400, "End is before start");
}

export async function createBooking(user: User, input: BookingInput) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  await checkStop(db, trip.id, input.stopId);
  checkDates(input);
  const [row] = await db.insert(schema.bookings).values({ ...input, tripId: trip.id, createdBy: user.id }).returning();
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "add_booking", summary: `Added booking: ${row.title}`, before: { bookings: [] }, after: { bookings: [row] as never } });
  return row;
}

async function getOwn(db: DB, tripId: number, id: number) {
  const [b] = await db.select().from(schema.bookings).where(and(eq(schema.bookings.id, id), eq(schema.bookings.tripId, tripId)));
  if (!b) throw new HttpError(404, "Booking not found");
  return b;
}

export async function updateBooking(user: User, id: number, patch: Partial<BookingInput>) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const before = await getOwn(db, trip.id, id);
  await checkStop(db, trip.id, patch.stopId);
  checkDates({ startsAt: patch.startsAt === undefined ? before.startsAt : patch.startsAt, endsAt: patch.endsAt === undefined ? before.endsAt : patch.endsAt });
  const [after] = await db.update(schema.bookings).set({ ...patch, updatedAt: new Date() }).where(eq(schema.bookings.id, id)).returning();
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "update_booking", summary: `Edited booking: ${after.title}`, before: { bookings: [before] as never }, after: { bookings: [after] as never } });
  return after;
}

export async function deleteBooking(user: User, id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const before = await getOwn(db, trip.id, id);
  const nFiles = (await db.select({ id: schema.bookingFiles.id }).from(schema.bookingFiles).where(eq(schema.bookingFiles.bookingId, id))).length;
  await db.delete(schema.bookings).where(eq(schema.bookings.id, id));
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "delete_booking",
    // Attachments are not part of undo (they can be large); say so in the log.
    summary: `Removed booking: ${before.title}${nFiles ? ` (and ${nFiles} file${nFiles > 1 ? "s" : ""})` : ""}`,
    before: { bookings: [before] as never },
    after: { bookings: [] },
  });
}

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp|heic|heif|gif))$/;

export async function addFile(user: User, bookingId: number, file: File) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  await getOwn(db, trip.id, bookingId);
  if (file.size > MAX_FILE_BYTES) throw new HttpError(413, "File is over 8 MB");
  if (!ALLOWED.test(file.type)) throw new HttpError(415, "Only PDF or image files");
  const data = Buffer.from(await file.arrayBuffer());
  const [row] = await db
    .insert(schema.bookingFiles)
    .values({ bookingId, name: file.name.slice(0, 200) || "file", mime: file.type, size: file.size, data })
    .returning({ id: schema.bookingFiles.id, name: schema.bookingFiles.name, mime: schema.bookingFiles.mime, size: schema.bookingFiles.size });
  void user;
  return row;
}

export async function getFile(fileId: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [row] = await db
    .select({ f: schema.bookingFiles, tripId: schema.bookings.tripId })
    .from(schema.bookingFiles)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.bookingFiles.bookingId))
    .where(eq(schema.bookingFiles.id, fileId));
  if (!row || row.tripId !== trip.id) throw new HttpError(404, "File not found");
  return row.f;
}

export async function deleteFile(fileId: number) {
  const db = await getDb();
  await getFile(fileId);
  await db.delete(schema.bookingFiles).where(eq(schema.bookingFiles.id, fileId));
}
