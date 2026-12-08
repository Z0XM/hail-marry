import "server-only";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import type { Car, Stop, Trip, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { regionBounds } from "@/lib/geo/region";
import { getSetting } from "@/lib/settings";
import { recordChange } from "./changes";
import type { CarDTO, NoteDTO, StopDTO, TripBundle, TripDTO } from "./types";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toStopDTO = (s: Stop): StopDTO => ({
  id: s.id,
  name: s.name,
  address: s.address,
  lat: s.lat,
  lng: s.lng,
  placeId: s.placeId,
  kind: s.kind,
  enabled: s.enabled,
  priority: s.priority,
  order: s.order,
  orderLocked: s.orderLocked,
  segment: s.segment,
  dwellMin: s.dwellMin,
  fixedDepartAt: iso(s.fixedDepartAt),
  overnight: s.overnight,
  notes: s.notes,
  source: s.source,
  state: s.state,
});
const toCarDTO = (c: Car): CarDTO => ({ ...c });
const toTripDTO = (t: Trip): TripDTO => ({ id: t.id, name: t.name, departureAt: iso(t.departureAt), status: t.status });

export async function getActiveTrip(db: DB): Promise<Trip | null> {
  const [trip] = await db
    .select()
    .from(schema.trips)
    .where(eq(schema.trips.active, true))
    .orderBy(desc(schema.trips.updatedAt))
    .limit(1);
  return trip ?? null;
}

export async function requireActiveTrip(db: DB): Promise<Trip> {
  const trip = await getActiveTrip(db);
  if (!trip) throw new HttpError(409, "No trip set up yet");
  return trip;
}

export async function getRegion() {
  const states = await getSetting("region_states");
  return { states, bounds: regionBounds(states) };
}

export async function loadStops(db: DB, tripId: number) {
  return db.select().from(schema.stops).where(eq(schema.stops.tripId, tripId)).orderBy(asc(schema.stops.order), asc(schema.stops.id));
}

/** Everything the map screen needs, filtered for the viewer. */
export async function getBundle(viewer: User | null): Promise<TripBundle> {
  const db = await getDb();
  const region = await getRegion();
  const trip = await getActiveTrip(db);
  if (!trip) return { trip: null, car: null, stops: [], notes: [], region, canUndo: false, canRedo: false };

  const [stops, car, notes, changes] = await Promise.all([
    loadStops(db, trip.id),
    trip.carId ? db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)).then((r) => r[0]) : null,
    loadNotes(db, trip.id, viewer),
    viewer
      ? db.select({ undone: schema.changes.undone }).from(schema.changes).where(eq(schema.changes.tripId, trip.id))
      : [],
  ]);

  return {
    trip: toTripDTO(trip),
    car: car ? toCarDTO(car) : null,
    // Public visitors don't see AI suggestions that the crew hasn't accepted.
    stops: stops.filter((s) => viewer || s.state === "accepted").map(toStopDTO),
    notes,
    region,
    canUndo: changes.some((c) => !c.undone),
    canRedo: changes.some((c) => c.undone),
  };
}

export async function loadNotes(db: DB, tripId: number, viewer: User | null): Promise<NoteDTO[]> {
  const vis = viewer
    ? or(
        inArray(schema.userNotes.visibility, ["crew", "public"]),
        and(eq(schema.userNotes.visibility, "private"), eq(schema.userNotes.authorId, viewer.id)),
      )
    : eq(schema.userNotes.visibility, "public");
  const rows = await db
    .select({ note: schema.userNotes, name: schema.users.name, color: schema.users.color })
    .from(schema.userNotes)
    .innerJoin(schema.users, eq(schema.users.id, schema.userNotes.authorId))
    .where(and(eq(schema.userNotes.tripId, tripId), vis))
    .orderBy(desc(schema.userNotes.pinned), desc(schema.userNotes.updatedAt));
  return rows.map(({ note: n, name, color }) => ({
    id: n.id,
    authorId: n.authorId,
    authorName: name,
    authorColor: color,
    target: n.target,
    stopId: n.stopId,
    placeId: n.placeId,
    placeName: n.placeName,
    lat: n.lat,
    lng: n.lng,
    day: n.day,
    body: n.body,
    visibility: n.visibility,
    pinned: n.pinned,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  }));
}

// ----------------------------------------------------------------- Trip setup

export type AnchorInput = {
  id?: number;
  name: string;
  address?: string | null;
  lat: number;
  lng: number;
  placeId?: string | null;
  dwellMin?: number;
};

export type SetupInput = {
  name: string;
  departureAt: Date | null;
  /** Full ordered list: start, main cities…, end (end = copy of start for a round trip). */
  anchors: AnchorInput[];
  car: Omit<CarDTO, "id">;
};

/** Creates the trip on first run, or updates name/departure/car/anchors. */
export async function saveSetup(user: User, input: SetupInput) {
  const db = await getDb();
  if (input.anchors.length < 2) throw new HttpError(400, "Need a start and an end");
  let trip = await getActiveTrip(db);
  const beforeStops = trip ? (await loadStops(db, trip.id)).filter((s) => s.kind === "anchor") : [];
  const beforeTrip = trip ? [trip] : [];
  const beforeCar = trip?.carId ? await db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)) : [];

  let carId = trip?.carId ?? null;
  if (carId) await db.update(schema.cars).set(input.car).where(eq(schema.cars.id, carId));
  else carId = (await db.insert(schema.cars).values(input.car).returning())[0].id;

  if (trip) {
    [trip] = await db
      .update(schema.trips)
      .set({ name: input.name, departureAt: input.departureAt, carId, updatedAt: new Date() })
      .where(eq(schema.trips.id, trip.id))
      .returning();
  } else {
    [trip] = await db
      .insert(schema.trips)
      .values({ name: input.name, departureAt: input.departureAt, carId, active: true })
      .returning();
  }

  const list = input.anchors;

  const keep = new Set<number>();
  for (const [i, a] of list.entries()) {
    const values = {
      tripId: trip.id,
      name: a.name,
      address: a.address ?? null,
      lat: a.lat,
      lng: a.lng,
      placeId: a.placeId ?? null,
      kind: "anchor" as const,
      order: i,
      dwellMin: a.dwellMin ?? (i === 0 || i === list.length - 1 ? 0 : 60),
      createdBy: user.id,
    };
    const existing = a.id ? beforeStops.find((s) => s.id === a.id && !keep.has(s.id)) : undefined;
    if (existing) {
      await db.update(schema.stops).set(values).where(eq(schema.stops.id, existing.id));
      keep.add(existing.id);
    } else {
      const [row] = await db.insert(schema.stops).values(values).returning();
      keep.add(row.id);
    }
  }
  const remove = beforeStops.filter((s) => !keep.has(s.id)).map((s) => s.id);
  if (remove.length) await db.delete(schema.stops).where(inArray(schema.stops.id, remove));

  const afterStops = (await loadStops(db, trip.id)).filter((s) => s.kind === "anchor");
  const afterCar = await db.select().from(schema.cars).where(eq(schema.cars.id, carId));
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "setup",
    summary: beforeTrip.length ? "Updated trip setup" : "Created the trip",
    before: { trips: beforeTrip as never, cars: beforeCar as never, stops: beforeStops as never },
    after: { trips: [trip] as never, cars: afterCar as never, stops: afterStops as never },
  });
  return trip;
}

// ----------------------------------------------------------------- Stops

export type StopInput = {
  name: string;
  address?: string | null;
  lat: number;
  lng: number;
  placeId?: string | null;
  kind?: Exclude<StopDTO["kind"], "anchor">;
  priority?: StopDTO["priority"];
  enabled?: boolean;
  dwellMin?: number;
  notes?: string | null;
  source?: "manual" | "ai";
  state?: "suggested" | "accepted";
};

export async function addStop(user: User, input: StopInput, viaAi = false) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const all = await loadStops(db, trip.id);
  const maxOrder = Math.max(0, ...all.map((s) => s.order));
  const [stop] = await db
    .insert(schema.stops)
    .values({ ...input, tripId: trip.id, order: maxOrder + 1, createdBy: user.id })
    .returning();
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    viaAi,
    action: "add_stop",
    summary: `Added ${stop.name}`,
    before: { stops: [] },
    after: { stops: [stop] as never },
  });
  return stop;
}

export type StopPatch = Partial<
  Pick<Stop, "name" | "kind" | "priority" | "enabled" | "dwellMin" | "notes" | "overnight" | "segment" | "orderLocked" | "state">
> & { fixedDepartAt?: Date | null };

function describe(stop: Stop, patch: StopPatch): string {
  if (patch.enabled !== undefined) return `${patch.enabled ? "Turned on" : "Turned off"} ${stop.name}`;
  if (patch.priority) return `Made ${stop.name} ${patch.priority}`;
  if (patch.state === "accepted") return `Accepted ${stop.name}`;
  if (patch.dwellMin !== undefined) return `Set ${stop.name} stay to ${patch.dwellMin} min`;
  return `Edited ${stop.name}`;
}

export async function updateStop(user: User, id: number, patch: StopPatch, viaAi = false) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [before] = await db.select().from(schema.stops).where(and(eq(schema.stops.id, id), eq(schema.stops.tripId, trip.id)));
  if (!before) throw new HttpError(404, "Stop not found");
  if (before.kind === "anchor" && (patch.enabled === false || patch.priority === "secondary")) {
    throw new HttpError(400, "Start, end and main cities are always part of the trip");
  }
  const [after] = await db.update(schema.stops).set(patch).where(eq(schema.stops.id, id)).returning();
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    viaAi,
    action: "update_stop",
    summary: describe(before, patch),
    before: { stops: [before] as never },
    after: { stops: [after] as never },
  });
  return after;
}

export async function deleteStop(user: User, id: number) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [before] = await db.select().from(schema.stops).where(and(eq(schema.stops.id, id), eq(schema.stops.tripId, trip.id)));
  if (!before) throw new HttpError(404, "Stop not found");
  if (before.kind === "anchor") throw new HttpError(400, "Remove main cities from Trip Setup");
  await db.delete(schema.stops).where(eq(schema.stops.id, id));
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "delete_stop",
    summary: `Removed ${before.name}`,
    before: { stops: [before] as never },
    after: { stops: [] },
  });
}

/**
 * Pin a manual order for one leg: `orderedIds` is the full list of that leg's primary stops.
 * Pass `null` to unlock and let the optimiser decide again.
 */
export async function setSegmentOrder(user: User, segment: number, orderedIds: number[] | null, currentIds: number[]) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const ids = orderedIds ?? currentIds;
  if (!ids.length) return;
  const before = await db.select().from(schema.stops).where(and(eq(schema.stops.tripId, trip.id), inArray(schema.stops.id, ids)));
  if (before.length !== ids.length || before.some((s) => s.kind === "anchor")) throw new HttpError(400, "Bad stop list");
  const base = Math.min(...before.map((s) => s.order));
  for (const [i, id] of ids.entries()) {
    await db
      .update(schema.stops)
      .set(orderedIds ? { order: base + i, orderLocked: true, segment } : { orderLocked: false })
      .where(eq(schema.stops.id, id));
  }
  const after = await db.select().from(schema.stops).where(inArray(schema.stops.id, ids));
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "reorder",
    summary: orderedIds ? `Pinned stop order on leg ${segment + 1}` : `Auto-ordering leg ${segment + 1}`,
    before: { stops: before as never },
    after: { stops: after as never },
  });
}
