import "server-only";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import type { Car, Journey, Stop, Trip, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { haversineMeters } from "@/lib/geo/polyline";
import { isAllowed, regionBounds } from "@/lib/geo/region";
import { getSetting } from "@/lib/settings";
import { recordChange } from "./changes";
import { applyBatch, BATCH_FIELDS, type PlanBatch } from "./plan-batch";
import { backupSettings, loadPlanRows, pickBackups, readPlanView, settingsOf, toPlanDTO, viewedBackups, writePlanStops } from "./plan-view";
import { overlayPlans, pickPlanFields, PLAN_FIELDS, stopInPlan, type PlanStopFields } from "./plan-variants";
import { bestJourneyFor } from "./planner";
import { DEFAULT_EXTRAS } from "./costs";
import { loadTravellers } from "./crew";
import { loadPhotos } from "./photos";
import type { CarDTO, CostExtras, JourneyDTO, NoteDTO, StopDTO, TripBundle, TripDTO } from "./types";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toStopDTO = (s: Stop): StopDTO => ({
  id: s.id,
  journeyId: s.journeyId,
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
  costPerPerson: s.costPerPerson,
  notes: s.notes,
  phone: s.phone,
  website: s.website,
  source: s.source,
  state: s.state,
});
const toCarDTO = (c: Car): CarDTO => ({ ...c });
export const toJourneyDTO = (j: Journey): JourneyDTO => ({ id: j.id, name: j.name, order: j.order, departureAt: iso(j.departureAt) });
export async function loadJourneys(db: DB, tripId: number) {
  return db.select().from(schema.journeys).where(eq(schema.journeys.tripId, tripId)).orderBy(asc(schema.journeys.order), asc(schema.journeys.id));
}
const toTripDTO = (t: Trip): TripDTO => ({
  id: t.id,
  name: t.name,
  departureAt: iso(t.departureAt),
  status: t.status,
  costExtras: { ...DEFAULT_EXTRAS, ...((t.costExtras as Partial<CostExtras> | null) ?? {}) },
});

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
  const [region, timing] = await Promise.all([getRegion(), getSetting("timing")]);
  const trip = await getActiveTrip(db);
  if (!trip) {
    return { trip: null, car: null, journeys: [], stops: [], plans: [], planView: {}, notes: [], travellers: [], photos: [], timing, region, canUndo: false, canRedo: false };
  }

  const [journeys, stops, car, notes, changes, travellers, photos, planRows, view] = await Promise.all([
    loadJourneys(db, trip.id),
    loadStops(db, trip.id),
    trip.carId ? db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)).then((r) => r[0]) : null,
    loadNotes(db, trip.id, viewer),
    viewer
      ? db.select({ undone: schema.changes.undone }).from(schema.changes).where(eq(schema.changes.tripId, trip.id))
      : [],
    viewer ? loadTravellers(db, trip.id) : [],
    viewer ? loadPhotos(db, trip.id) : [],
    loadPlanRows(db, trip.id),
    viewer ? readPlanView() : {},
  ]);
  // Public visitors always see the default plan.
  const backups = pickBackups(planRows, view);
  const shown = overlayPlans(
    journeys.map(toJourneyDTO),
    stops.filter((s) => viewer || s.state === "accepted").map(toStopDTO),
    backupSettings(backups),
  );

  return {
    trip: toTripDTO(trip),
    car: car ? toCarDTO(car) : null,
    journeys: shown.journeys,
    // Public visitors don't see AI suggestions that the crew hasn't accepted.
    stops: shown.stops,
    plans: planRows.map(toPlanDTO),
    planView: Object.fromEntries([...backups].map(([j, r]) => [j, r.id])),
    notes,
    travellers,
    photos,
    timing,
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

export type JourneyInput = {
  id?: number;
  name: string;
  departureAt: Date | null;
  /** Ordered: start, main cities…, end. */
  anchors: AnchorInput[];
};

export type SetupInput = {
  name: string;
  journeys: JourneyInput[];
  car: Omit<CarDTO, "id">;
};

/** Creates the trip on first run, or updates name/car/journeys and their anchors. */
export async function saveSetup(user: User, input: SetupInput, viaAi = false) {
  const db = await getDb();
  if (!input.journeys.length) throw new HttpError(400, "Add at least one journey");
  for (const j of input.journeys) {
    if (j.anchors.length < 2) throw new HttpError(400, `${j.name}: needs a start and an end`);
  }
  let trip = await getActiveTrip(db);
  const beforeTrip = trip ? [trip] : [];
  const beforeCar = trip?.carId ? await db.select().from(schema.cars).where(eq(schema.cars.id, trip.carId)) : [];
  const beforeJourneys = trip ? await loadJourneys(db, trip.id) : [];
  const allBefore = trip ? await loadStops(db, trip.id) : [];
  const keptJourneyIds = new Set(input.journeys.map((j) => j.id).filter(Boolean) as number[]);
  // Removing a journey removes its stops too — keep them in the snapshot so undo restores them.
  const beforeStops = allBefore.filter((s) => s.kind === "anchor" || !keptJourneyIds.has(s.journeyId));

  let carId = trip?.carId ?? null;
  if (carId) await db.update(schema.cars).set(input.car).where(eq(schema.cars.id, carId));
  else carId = (await db.insert(schema.cars).values(input.car).returning())[0].id;

  const departure = input.journeys[0].departureAt;
  if (trip) {
    [trip] = await db
      .update(schema.trips)
      .set({ name: input.name, departureAt: departure, carId, updatedAt: new Date() })
      .where(eq(schema.trips.id, trip.id))
      .returning();
  } else {
    [trip] = await db.insert(schema.trips).values({ name: input.name, departureAt: departure, carId, active: true }).returning();
  }

  const removed = beforeJourneys.filter((j) => !keptJourneyIds.has(j.id)).map((j) => j.id);
  if (removed.length) await db.delete(schema.journeys).where(inArray(schema.journeys.id, removed));

  const keepStops = new Set<number>();
  for (const [order, j] of input.journeys.entries()) {
    let journey = beforeJourneys.find((x) => x.id === j.id);
    if (journey) {
      [journey] = await db
        .update(schema.journeys)
        .set({ name: j.name, order, departureAt: j.departureAt })
        .where(eq(schema.journeys.id, journey.id))
        .returning();
    } else {
      [journey] = await db.insert(schema.journeys).values({ tripId: trip.id, name: j.name, order, departureAt: j.departureAt }).returning();
    }
    const existingAnchors = allBefore.filter((s) => s.kind === "anchor" && s.journeyId === journey.id);
    for (const [i, a] of j.anchors.entries()) {
      const values = {
        tripId: trip.id,
        journeyId: journey.id,
        name: a.name,
        address: a.address ?? null,
        lat: a.lat,
        lng: a.lng,
        placeId: a.placeId ?? null,
        kind: "anchor" as const,
        order: i,
        dwellMin: a.dwellMin ?? (i === 0 || i === j.anchors.length - 1 ? 0 : 60),
        createdBy: user.id,
      };
      const existing = a.id ? existingAnchors.find((s) => s.id === a.id && !keepStops.has(s.id)) : undefined;
      if (existing) {
        await db.update(schema.stops).set(values).where(eq(schema.stops.id, existing.id));
        keepStops.add(existing.id);
      } else {
        const [row] = await db.insert(schema.stops).values(values).returning();
        keepStops.add(row.id);
      }
    }
  }
  const dropAnchors = allBefore
    .filter((s) => s.kind === "anchor" && keptJourneyIds.has(s.journeyId) && !keepStops.has(s.id))
    .map((s) => s.id);
  if (dropAnchors.length) await db.delete(schema.stops).where(inArray(schema.stops.id, dropAnchors));

  const afterJourneys = await loadJourneys(db, trip.id);
  const afterStops = (await loadStops(db, trip.id)).filter((s) => s.kind === "anchor");
  const afterCar = await db.select().from(schema.cars).where(eq(schema.cars.id, carId));
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    viaAi,
    action: "setup",
    summary: beforeTrip.length ? "Updated trip setup" : "Created the trip",
    before: { trips: beforeTrip as never, cars: beforeCar as never, journeys: beforeJourneys as never, stops: beforeStops as never },
    after: { trips: [trip] as never, cars: afterCar as never, journeys: afterJourneys as never, stops: afterStops as never },
  });
  return trip;
}

// ----------------------------------------------------------------- Stops

export type StopInput = {
  /** Omit to pick the journey the stop fits best. */
  journeyId?: number | null;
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
  const [all, journeys] = await Promise.all([loadStops(db, trip.id), loadJourneys(db, trip.id)]);
  let journeyId = input.journeyId ?? null;
  if (journeyId && !journeys.some((j) => j.id === journeyId)) throw new HttpError(400, "Unknown journey");
  journeyId ??= bestJourneyFor(input, journeys.map(toJourneyDTO), all.map(toStopDTO));
  if (!journeyId) throw new HttpError(409, "Set up a journey first");
  const maxOrder = Math.max(0, ...all.map((s) => s.order));
  // Added while looking at a backup plan: on in that plan only (off in the default).
  const backup = (await viewedBackups(db, trip.id)).get(journeyId);
  // A hotel is somewhere you sleep, unless you say otherwise (switch it off for a bag drop).
  const overnight = input.kind === "hotel";
  const [stop] = await db
    .insert(schema.stops)
    .values({ overnight, ...input, ...(backup ? { enabled: false } : {}), journeyId, tripId: trip.id, order: maxOrder + 1, createdBy: user.id })
    .returning();
  let planAfter = null;
  if (backup) {
    const dto = toStopDTO(stop);
    planAfter = await writePlanStops(db, backup, new Map([[stop.id, { enabled: input.enabled ?? true }]]), new Map([[stop.id, dto]]));
  }
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    viaAi,
    action: "add_stop",
    summary: `Added ${stop.name}${backup ? ` to ${backup.name}` : ""}`,
    before: { stops: [], ...(backup ? { journeyPlans: [backup] as never } : {}) },
    after: { stops: [stop] as never, ...(planAfter ? { journeyPlans: [planAfter] as never } : {}) },
  });
  return stop;
}

export type StopPatch = Partial<
  Pick<
    Stop,
    "name" | "kind" | "priority" | "enabled" | "dwellMin" | "notes" | "phone" | "website" | "overnight" | "segment" | "orderLocked" | "state" | "journeyId" | "costPerPerson"
  >
> & { fixedDepartAt?: Date | null };

function describe(stop: Stop, patch: StopPatch): string {
  if (patch.enabled !== undefined) return `${patch.enabled ? "Turned on" : "Turned off"} ${stop.name}`;
  if (patch.priority) return `Made ${stop.name} ${patch.priority}`;
  if (patch.state === "accepted") return `Accepted ${stop.name}`;
  if (patch.dwellMin !== undefined) return `Set ${stop.name} stay to ${patch.dwellMin} min`;
  if (patch.journeyId !== undefined) return `Moved ${stop.name} to another journey`;
  if (patch.overnight !== undefined) return `${patch.overnight ? "Overnight at" : "No overnight at"} ${stop.name}`;
  if (patch.fixedDepartAt !== undefined) return patch.fixedDepartAt ? `Fixed departure from ${stop.name}` : `Cleared fixed departure from ${stop.name}`;
  if (patch.costPerPerson !== undefined) return `Set entry cost at ${stop.name}`;
  if (patch.notes !== undefined || patch.phone !== undefined || patch.website !== undefined) return `Edited details of ${stop.name}`;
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
  if (patch.kind === "hotel" && before.kind !== "hotel" && patch.overnight === undefined) patch = { ...patch, overnight: true };
  if (patch.journeyId !== undefined && patch.journeyId !== before.journeyId) {
    if (before.kind === "anchor") throw new HttpError(400, "Change main stops in Trip Setup");
    const journeys = await loadJourneys(db, trip.id);
    if (!journeys.some((j) => j.id === patch.journeyId)) throw new HttpError(400, "Unknown journey");
    patch = { ...patch, segment: null, orderLocked: false }; // its leg/order meant nothing in the other journey
  }
  // Looking at a backup plan: plan fields (on/off, order, stay, leave time…) go to that plan only.
  const backup = patch.journeyId === undefined || patch.journeyId === before.journeyId ? (await viewedBackups(db, trip.id)).get(before.journeyId) : undefined;
  if (backup) {
    const planPart: Partial<PlanStopFields> = {};
    const shared: StopPatch = {};
    for (const [k, v] of Object.entries(patch)) {
      if ((PLAN_FIELDS as readonly string[]).includes(k)) Object.assign(planPart, { [k]: v instanceof Date ? v.toISOString() : v });
      else Object.assign(shared, { [k]: v });
    }
    const after = Object.keys(shared).length ? (await db.update(schema.stops).set(shared).where(eq(schema.stops.id, id)).returning())[0] : before;
    const seen = stopInPlan(toStopDTO(before), settingsOf(backup));
    const planAfter = Object.keys(planPart).length ? await writePlanStops(db, backup, new Map([[id, planPart]]), new Map([[id, seen]])) : backup;
    await recordChange(db, {
      tripId: trip.id,
      userId: user.id,
      viaAi,
      action: "update_stop",
      summary: `${backup.name}: ${describe(before, patch)}`,
      before: { stops: [before] as never, journeyPlans: [backup] as never },
      after: { stops: [after] as never, journeyPlans: [planAfter] as never },
    });
    return after;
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
 * Visit a place again (a hotel you come back to, say): copies the stop into the same journey.
 * `legIds` is leg `segment`'s stop order as shown; the copy goes last and that order is pinned,
 * so the optimiser can't fold it back next to the first visit. One undo step.
 */
export async function repeatStop(user: User, id: number, segment: number | null, legIds: number[]) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [src] = await db.select().from(schema.stops).where(and(eq(schema.stops.id, id), eq(schema.stops.tripId, trip.id)));
  if (!src) throw new HttpError(404, "Stop not found");
  const leg = segment == null ? [] : await db.select().from(schema.stops).where(and(eq(schema.stops.tripId, trip.id), inArray(schema.stops.id, legIds.length ? legIds : [-1])));
  if (leg.length !== legIds.length || leg.some((s) => s.kind === "anchor" || s.journeyId !== src.journeyId)) throw new HttpError(400, "Bad stop list");
  const backup = (await viewedBackups(db, trip.id)).get(src.journeyId);
  const seenSrc = backup ? stopInPlan(toStopDTO(src), settingsOf(backup)) : toStopDTO(src);
  const maxOrder = Math.max(0, ...(await loadStops(db, trip.id)).map((s) => s.order));
  const copy: typeof schema.stops.$inferInsert = {
    tripId: trip.id,
    journeyId: src.journeyId,
    name: src.name,
    address: src.address,
    lat: src.lat,
    lng: src.lng,
    placeId: src.placeId,
    kind: src.kind === "anchor" ? "visit" : src.kind,
    priority: segment == null ? seenSrc.priority : "primary",
    dwellMin: seenSrc.dwellMin,
    overnight: seenSrc.overnight,
    costPerPerson: src.costPerPerson,
    notes: src.notes,
    phone: src.phone,
    website: src.website,
    details: src.details,
    source: "manual",
    state: "accepted",
    segment,
    orderLocked: segment != null,
    order: maxOrder + 1,
    createdBy: user.id,
    // Added while looking at a backup plan: on in that plan only.
    enabled: !backup,
  };
  const [stop] = await db.insert(schema.stops).values(copy).returning();
  const ids = segment == null ? [] : [...legIds, stop.id];
  const summary = `Added ${src.name} again`;

  if (backup) {
    const seen = new Map(leg.map((r) => [r.id, stopInPlan(toStopDTO(r), settingsOf(backup))]));
    seen.set(stop.id, { ...toStopDTO(stop), enabled: true });
    const base = Math.min(maxOrder + 1, ...[...seen.values()].map((s) => s.order));
    const updates = new Map<number, Partial<PlanStopFields>>([[stop.id, { enabled: true }]]);
    for (const [i, sid] of ids.entries()) updates.set(sid, { ...updates.get(sid), order: base + i, orderLocked: true, segment });
    const planAfter = await writePlanStops(db, backup, updates, seen);
    await recordChange(db, {
      tripId: trip.id,
      userId: user.id,
      action: "add_stop",
      summary: `${backup.name}: ${summary}`,
      before: { stops: [], journeyPlans: [backup] as never },
      after: { stops: [stop] as never, journeyPlans: [planAfter] as never },
    });
    return stop;
  }

  const base = Math.min(maxOrder + 1, ...leg.map((s) => s.order));
  for (const [i, sid] of ids.entries()) {
    await db.update(schema.stops).set({ order: base + i, orderLocked: true, segment }).where(eq(schema.stops.id, sid));
  }
  const after = ids.length ? await db.select().from(schema.stops).where(inArray(schema.stops.id, ids)) : [stop];
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "add_stop",
    summary,
    before: { stops: leg as never },
    after: { stops: after as never },
  });
  return after.find((s) => s.id === stop.id) ?? stop;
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
  if (before.length !== ids.length || before.some((s) => s.kind === "anchor") || new Set(before.map((s) => s.journeyId)).size > 1) {
    throw new HttpError(400, "Bad stop list");
  }
  const backup = (await viewedBackups(db, trip.id)).get(before[0].journeyId);
  if (backup) {
    const seen = new Map(before.map((r) => [r.id, stopInPlan(toStopDTO(r), settingsOf(backup))]));
    const base = Math.min(...[...seen.values()].map((s) => s.order));
    const updates = new Map<number, Partial<PlanStopFields>>(ids.map((id, i) => [id, orderedIds ? { order: base + i, orderLocked: true, segment } : { orderLocked: false }]));
    const planAfter = await writePlanStops(db, backup, updates, seen);
    await recordChange(db, {
      tripId: trip.id,
      userId: user.id,
      action: "reorder",
      summary: `${backup.name}: ${orderedIds ? `pinned stop order on leg ${segment + 1}` : `auto-ordering leg ${segment + 1}`}`,
      before: { journeyPlans: [backup] as never },
      after: { journeyPlans: [planAfter] as never },
    });
    return;
  }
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

/** Cost panel inputs (food/day, buffer, extra lines). */
export async function saveCostExtras(user: User, extras: CostExtras) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const [after] = await db.update(schema.trips).set({ costExtras: extras, updatedAt: new Date() }).where(eq(schema.trips.id, trip.id)).returning();
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    action: "cost_extras",
    summary: "Updated cost estimates",
    before: { trips: [trip] as never },
    after: { trips: [after] as never },
  });
}

/**
 * Bulk add (e.g. a pasted Google Maps list): every place becomes an optional stop in the journey
 * it fits best. Places already on the trip (within 150 m) or outside the region are skipped.
 */
export async function addStopsBulk(
  user: User,
  places: { name: string; address?: string | null; lat: number; lng: number; placeId?: string | null; state?: string | null }[],
  opts: { journeyId: number | null; label: string | null },
) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const region = await getRegion();
  const [existing, journeys] = await Promise.all([loadStops(db, trip.id), loadJourneys(db, trip.id)]);
  if (opts.journeyId && !journeys.some((j) => j.id === opts.journeyId)) throw new HttpError(400, "Unknown journey");
  const journeyDTOs = journeys.map(toJourneyDTO);
  const stopDTOs = existing.map(toStopDTO);
  const taken = [...existing];
  let order = Math.max(0, ...existing.map((s) => s.order));
  const rows = [];
  let duplicates = 0;
  let outside = 0;
  for (const p of places) {
    if (taken.some((s) => haversineMeters(s, p) < 150 || (p.placeId && s.placeId === p.placeId))) {
      duplicates++;
      continue;
    }
    if (!isAllowed(region.states, p.state ?? null, p.lat, p.lng)) {
      outside++;
      continue;
    }
    const journeyId = opts.journeyId ?? bestJourneyFor(p, journeyDTOs, stopDTOs);
    if (!journeyId) throw new HttpError(409, "Set up a journey first");
    rows.push({
      tripId: trip.id,
      journeyId,
      name: p.name.slice(0, 120),
      address: p.address ?? null,
      lat: p.lat,
      lng: p.lng,
      placeId: p.placeId ?? null,
      kind: "visit" as const,
      priority: "secondary" as const,
      dwellMin: 60,
      order: ++order,
      createdBy: user.id,
    });
    taken.push({ ...rows.at(-1)!, placeId: p.placeId ?? null } as never);
  }
  // Journeys showing a backup plan get the new places in that plan only.
  const backups = await viewedBackups(db, trip.id);
  for (const r of rows) if (backups.has(r.journeyId)) Object.assign(r, { enabled: false });
  const added = rows.length ? await db.insert(schema.stops).values(rows).returning() : [];
  const plansBefore = [];
  const plansAfter = [];
  for (const [journeyId, row] of backups) {
    const mine = added.filter((s) => s.journeyId === journeyId);
    if (!mine.length) continue;
    plansBefore.push(row);
    plansAfter.push(
      await writePlanStops(db, row, new Map(mine.map((s) => [s.id, { enabled: true }])), new Map(mine.map((s) => [s.id, toStopDTO(s)]))),
    );
  }
  if (added.length) {
    await recordChange(db, {
      tripId: trip.id,
      userId: user.id,
      action: "add_stops",
      summary: `Added ${added.length} optional stop${added.length > 1 ? "s" : ""}${opts.label ? ` from “${opts.label}”` : ""}`,
      before: { stops: [], journeyPlans: plansBefore as never },
      after: { stops: added as never, journeyPlans: plansAfter as never },
    });
  }
  return { added: added.length, duplicates, outside };
}

/** Apply a co-pilot plan (several stop edits + pinned leg orders) as one undo step. */
export async function applyPlanBatch(user: User, batch: PlanBatch, viaAi = true) {
  const db = await getDb();
  const trip = await requireActiveTrip(db);
  const rows = await loadStops(db, trip.id);
  const backups = await viewedBackups(db, trip.id);
  const current = overlayPlans([], rows.map(toStopDTO), backupSettings(backups)).stops;
  let next: StopDTO[];
  try {
    next = applyBatch(current, batch);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const journeys = await loadJourneys(db, trip.id);
  if (next.some((s) => !journeys.some((j) => j.id === s.journeyId))) throw new HttpError(400, "Unknown journey");
  const prev = new Map(current.map((s) => [s.id, s]));
  const before: Stop[] = [];
  const after: Stop[] = [];
  const planUpdates = new Map<number, Map<number, Partial<PlanStopFields>>>();
  let changed = 0;
  // Visits again: insert the copies first. In a backup plan the copy is on in that plan only.
  for (const s of next.filter((x) => x.id < 0)) {
    const src = rows.find((r) => r.id === batch.repeats.find((r2) => r2.ref === s.id)?.stopId);
    const backup = backups.get(s.journeyId);
    const fields = {
      enabled: s.enabled,
      priority: s.priority,
      order: s.order,
      orderLocked: s.orderLocked,
      segment: s.segment,
      dwellMin: s.dwellMin,
      overnight: s.overnight,
      fixedDepartAt: s.fixedDepartAt ? new Date(s.fixedDepartAt) : null,
    };
    const [row] = await db
      .insert(schema.stops)
      .values({
        tripId: trip.id,
        journeyId: s.journeyId,
        name: s.name,
        address: s.address,
        lat: s.lat,
        lng: s.lng,
        placeId: s.placeId,
        kind: s.kind,
        costPerPerson: s.costPerPerson,
        notes: s.notes,
        phone: s.phone,
        website: s.website,
        details: src?.details ?? null,
        source: "manual",
        state: "accepted",
        createdBy: user.id,
        ...fields,
        ...(backup ? { enabled: false } : {}),
      })
      .returning();
    changed++;
    after.push(row);
    if (backup) {
      const m = planUpdates.get(s.journeyId) ?? new Map();
      m.set(row.id, pickPlanFields(s));
      planUpdates.set(s.journeyId, m);
      prev.set(row.id, { ...s, id: row.id });
    }
  }
  for (const s of next) {
    if (s.id < 0) continue;
    const p = prev.get(s.id)!;
    const patch: Record<string, unknown> = {};
    for (const f of BATCH_FIELDS) if (s[f] !== p[f]) patch[f] = s[f];
    if (!Object.keys(patch).length) continue;
    changed++;
    // In a backup plan (and staying in its journey), plan fields go to the plan; the rest is shared.
    const backup = s.journeyId === p.journeyId ? backups.get(p.journeyId) : undefined;
    const shared: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (backup && (PLAN_FIELDS as readonly string[]).includes(k)) {
        const m = planUpdates.get(p.journeyId) ?? new Map();
        m.set(s.id, { ...m.get(s.id), [k]: v });
        planUpdates.set(p.journeyId, m);
      } else shared[k] = k === "fixedDepartAt" ? (v ? new Date(v as string) : null) : v;
    }
    if (!Object.keys(shared).length) continue;
    before.push(rows.find((r) => r.id === s.id)!);
    const [row] = await db.update(schema.stops).set(shared).where(eq(schema.stops.id, s.id)).returning();
    after.push(row);
  }
  if (!changed) return 0;
  const plansBefore = [];
  const plansAfter = [];
  for (const [journeyId, updates] of planUpdates) {
    const row = backups.get(journeyId)!;
    plansBefore.push(row);
    plansAfter.push(await writePlanStops(db, row, updates, prev));
  }
  const where = planUpdates.size ? ` (${[...planUpdates.keys()].map((j) => backups.get(j)!.name).join(", ")})` : "";
  await recordChange(db, {
    tripId: trip.id,
    userId: user.id,
    viaAi,
    action: "plan_batch",
    summary: `Plan: ${batch.title}${where}`,
    before: { stops: before as never, journeyPlans: plansBefore as never },
    after: { stops: after as never, journeyPlans: plansAfter as never },
  });
  return changed;
}
