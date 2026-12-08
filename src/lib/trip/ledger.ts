import "server-only";
// Money actually spent (expenses + fuel log), checklists and stop photos.

import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import type { ChecklistItem, Expense, FuelLog, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { recordChange } from "./changes";
import { requireActiveTrip } from "./service";
import type { ChecklistItemDTO, ChecklistKind, ExpenseCategory, ExpenseDTO, FuelLogDTO, StopPhotoDTO } from "./types";

const iso = (d: Date) => d.toISOString();

export const toExpenseDTO = (e: Expense): ExpenseDTO => ({
  id: e.id,
  paidBy: e.paidBy,
  amount: e.amount,
  label: e.label,
  category: e.category,
  legAnchorId: e.legAnchorId,
  splitAmong: e.splitAmong ?? null,
  spentAt: iso(e.spentAt),
  fuelLogId: e.fuelLogId,
});

export const toFuelDTO = (f: FuelLog): FuelLogDTO => ({
  id: f.id,
  litres: f.litres,
  amount: f.amount,
  odometerKm: f.odometerKm,
  fullTank: f.fullTank,
  lat: f.lat,
  lng: f.lng,
  station: f.station,
  paidBy: f.paidBy,
  filledAt: iso(f.filledAt),
});

const toItemDTO = (c: ChecklistItem): ChecklistItemDTO => ({ id: c.id, list: c.list, text: c.text, done: c.done, assignee: c.assignee, order: c.order });

export async function loadLedger(db: DB, tripId: number) {
  const [expenses, fuelLogs, checklists, photos] = await Promise.all([
    db.select().from(schema.expenses).where(eq(schema.expenses.tripId, tripId)).orderBy(asc(schema.expenses.spentAt)),
    db.select().from(schema.fuelLogs).where(eq(schema.fuelLogs.tripId, tripId)).orderBy(asc(schema.fuelLogs.filledAt)),
    db.select().from(schema.checklistItems).where(eq(schema.checklistItems.tripId, tripId)).orderBy(asc(schema.checklistItems.order), asc(schema.checklistItems.id)),
    db
      .select({ id: schema.stopPhotos.id, stopId: schema.stopPhotos.stopId, name: schema.stopPhotos.name, size: schema.stopPhotos.size })
      .from(schema.stopPhotos)
      .innerJoin(schema.stops, eq(schema.stops.id, schema.stopPhotos.stopId))
      .where(eq(schema.stops.tripId, tripId))
      .orderBy(asc(schema.stopPhotos.id)),
  ]);
  return { expenses: expenses.map(toExpenseDTO), fuelLogs: fuelLogs.map(toFuelDTO), checklists: checklists.map(toItemDTO), photos: photos as StopPhotoDTO[] };
}

async function checkTravellers(db: DB, tripId: number, ids: (number | null | undefined)[]) {
  const want = ids.filter((x): x is number => x != null);
  if (!want.length) return;
  const rows = await db.select({ id: schema.travellers.id }).from(schema.travellers).where(and(eq(schema.travellers.tripId, tripId), inArray(schema.travellers.id, want)));
  if (rows.length !== new Set(want).size) throw new HttpError(400, "Unknown person");
}

// ---------------------------------------------------------------- Expenses

export type ExpenseInput = {
  paidBy: number | null;
  amount: number;
  label: string;
  category: ExpenseCategory;
  legAnchorId?: number | null;
  splitAmong?: number[] | null;
  spentAt?: Date;
};

export async function createExpense(user: User, input: ExpenseInput) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  await checkTravellers(db, trip.id, [input.paidBy, ...(input.splitAmong ?? [])]);
  const [row] = await db.insert(schema.expenses).values({ ...input, tripId: trip.id, createdBy: user.id }).returning();
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "add_expense", summary: `Spent ₹${Math.round(row.amount)}: ${row.label}`, before: { expenses: [] }, after: { expenses: [row] as never } });
  return row;
}

async function ownExpense(db: DB, tripId: number, id: number) {
  const [e] = await db.select().from(schema.expenses).where(and(eq(schema.expenses.id, id), eq(schema.expenses.tripId, tripId)));
  if (!e) throw new HttpError(404, "Expense not found");
  return e;
}

export async function updateExpense(user: User, id: number, patch: Partial<ExpenseInput>) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const before = await ownExpense(db, trip.id, id);
  await checkTravellers(db, trip.id, [patch.paidBy, ...(patch.splitAmong ?? [])]);
  const [after] = await db.update(schema.expenses).set(patch).where(eq(schema.expenses.id, id)).returning();
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "update_expense", summary: `Edited expense: ${after.label}`, before: { expenses: [before] as never }, after: { expenses: [after] as never } });
  return after;
}

export async function deleteExpense(user: User, id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const before = await ownExpense(db, trip.id, id);
  await db.delete(schema.expenses).where(eq(schema.expenses.id, id));
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "delete_expense", summary: `Removed expense: ${before.label}`, before: { expenses: [before] as never }, after: { expenses: [] } });
}

// ---------------------------------------------------------------- Fuel log

export type FuelInput = {
  litres: number;
  amount?: number | null;
  odometerKm?: number | null;
  fullTank?: boolean;
  lat?: number | null;
  lng?: number | null;
  station?: string | null;
  paidBy?: number | null;
  legAnchorId?: number | null;
};

/** A refuel; with an amount it also becomes an expense (fuel, shared by the leg). One undo step. */
export async function logFuel(user: User, input: FuelInput) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  await checkTravellers(db, trip.id, [input.paidBy]);
  const { legAnchorId, ...f } = input;
  const [log] = await db.insert(schema.fuelLogs).values({ ...f, tripId: trip.id, createdBy: user.id }).returning();
  let exp: Expense | null = null;
  if (input.amount) {
    [exp] = await db
      .insert(schema.expenses)
      .values({ tripId: trip.id, paidBy: input.paidBy ?? null, amount: input.amount, label: `Fuel ${input.litres} L${input.station ? ` · ${input.station}` : ""}`, category: "fuel", legAnchorId: legAnchorId ?? null, fuelLogId: log.id, createdBy: user.id })
      .returning();
  }
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "log_fuel",
    summary: `Refuelled ${input.litres} L${input.amount ? ` for ₹${Math.round(input.amount)}` : ""}`,
    before: { fuelLogs: [], expenses: [] },
    after: { fuelLogs: [log] as never, expenses: (exp ? [exp] : []) as never },
  });
  return log;
}

export async function deleteFuel(user: User, id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [log] = await db.select().from(schema.fuelLogs).where(and(eq(schema.fuelLogs.id, id), eq(schema.fuelLogs.tripId, trip.id)));
  if (!log) throw new HttpError(404, "Not found");
  const linked = await db.select().from(schema.expenses).where(eq(schema.expenses.fuelLogId, id));
  if (linked.length) await db.delete(schema.expenses).where(eq(schema.expenses.fuelLogId, id));
  await db.delete(schema.fuelLogs).where(eq(schema.fuelLogs.id, id));
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "delete_fuel", summary: `Removed refuel of ${log.litres} L`, before: { fuelLogs: [log] as never, expenses: linked as never }, after: { fuelLogs: [], expenses: [] } });
}

export async function setCarMileage(user: User, mileageKmpl: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  if (!trip.carId) throw new HttpError(400, "No car set up");
  const [before] = await db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId));
  const [after] = await db.update(schema.cars).set({ mileageKmpl }).where(eq(schema.cars.id, trip.carId)).returning();
  await recordChange(db, { tripId: trip.id, userId: user.id, action: "car_mileage", summary: `Car mileage set to ${mileageKmpl} km/L (from the fuel log)`, before: { cars: [before] as never }, after: { cars: [after] as never } });
}

// ---------------------------------------------------------------- Checklists (no undo: ticking boxes would flood the history)

export const SUGGESTED: Record<ChecklistKind, string[]> = {
  documents: ["Driving licences", "RC (registration certificate)", "Car insurance (valid)", "PUC certificate", "FASTag recharged", "Aadhaar / ID for everyone", "Hotel confirmations (offline copy)", "Tickets / booking PDFs downloaded"],
  car: ["Tyre pressure incl. spare", "Engine oil & coolant", "Brake check", "Wipers & washer fluid", "Headlights, fog lamps, indicators", "Jack, wrench & tow rope", "First-aid kit", "Warning triangle", "Phone chargers & mount", "Clean windscreen (fog season)"],
  packing: ["Warm layers (north is cold in Dec–Jan)", "Sunglasses & sunscreen", "Water bottles", "Snacks", "Medicines", "Power bank", "Cash for tolls/dhabas", "Blanket / neck pillow", "Torch", "Tissues & sanitiser"],
};

export async function addItems(tripId: number, list: ChecklistKind, texts: string[]) {
  const db = await getDb();
  const existing = await db.select({ text: schema.checklistItems.text, order: schema.checklistItems.order }).from(schema.checklistItems).where(and(eq(schema.checklistItems.tripId, tripId), eq(schema.checklistItems.list, list)));
  const have = new Set(existing.map((e) => e.text.toLowerCase()));
  let order = Math.max(0, ...existing.map((e) => e.order));
  const fresh = texts.map((t) => t.trim()).filter((t) => t && !have.has(t.toLowerCase()));
  if (!fresh.length) return [];
  return db
    .insert(schema.checklistItems)
    .values(fresh.map((text) => ({ tripId, list, text, order: ++order })))
    .returning();
}

export async function updateItem(user: User, id: number, patch: { done?: boolean; text?: string; assignee?: number | null }) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  await checkTravellers(db, trip.id, [patch.assignee]);
  const set = { ...patch, ...(patch.done !== undefined ? { doneBy: patch.done ? user.id : null } : {}) };
  const [row] = await db.update(schema.checklistItems).set(set).where(and(eq(schema.checklistItems.id, id), eq(schema.checklistItems.tripId, trip.id))).returning();
  if (!row) throw new HttpError(404, "Not found");
  return row;
}

export async function deleteItem(id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  await db.delete(schema.checklistItems).where(and(eq(schema.checklistItems.id, id), eq(schema.checklistItems.tripId, trip.id)));
}

// ---------------------------------------------------------------- Stop photos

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
