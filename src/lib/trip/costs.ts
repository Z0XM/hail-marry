// Cost analytics: an approximate cost of the trip and a fair per-person split.
// Each leg's fuel is shared by the people on that leg; a booking by its guests;
// a per-person ticket only by those present. Pure, runs in the browser.

import type { Schedule } from "./schedule";
import type { BookingDTO, BookingType, CarDTO, CostExtras, StopDTO, TravellerDTO, TripPlan } from "./types";

export type CostCategory = "fuel" | "stay" | "tickets" | "food" | "other" | "buffer";
export const CATEGORY_LABEL: Record<CostCategory, string> = {
  fuel: "Fuel",
  stay: "Stay",
  tickets: "Tickets & entry",
  food: "Food",
  other: "Other",
  buffer: "Buffer",
};

export type CostItem = {
  category: CostCategory;
  label: string;
  amount: number;
  confirmed: boolean;
  journeyId: number | null;
  /** traveller id → share */
  shares: Map<number, number>;
  bookingId?: number;
  stopId?: number;
};

export type PersonCost = { id: number; name: string; color: string; total: number; byCategory: Partial<Record<CostCategory, number>> };

export type CostReport = {
  total: number;
  confirmed: number;
  estimated: number;
  paid: number;
  /** Amount nobody is assigned to (e.g. a leg with nobody ticked). */
  unassigned: number;
  perHead: number | null;
  people: PersonCost[];
  byCategory: { category: CostCategory; amount: number; confirmed: number }[];
  byJourney: { journeyId: number | null; amount: number }[];
  items: CostItem[];
  notes: string[];
};

export const DEFAULT_EXTRAS: CostExtras = { foodPerPersonPerDay: 0, bufferPct: 0, lines: [] };

const BOOKING_CAT: Record<BookingType, CostCategory> = {
  hotel: "stay",
  ticket: "tickets",
  activity: "tickets",
  restaurant: "food",
  transport: "other",
  other: "other",
};

function split(amount: number, ids: number[]): Map<number, number> {
  const m = new Map<number, number>();
  if (!ids.length) return m;
  for (const id of ids) m.set(id, amount / ids.length);
  return m;
}

export function bookingTotal(b: BookingDTO, guests: number) {
  if (b.cost == null) return 0;
  return b.costBasis === "per_person" ? b.cost * Math.max(guests, 1) : b.cost;
}

export function computeCosts(input: {
  car: CarDTO | null;
  stops: StopDTO[];
  bookings: BookingDTO[];
  travellers: TravellerDTO[];
  extras: CostExtras;
  plan: TripPlan | null | undefined;
  schedule: Schedule;
}): CostReport {
  const { car, stops, bookings, travellers, extras, plan, schedule } = input;
  const onTrip = travellers.filter((t) => t.onTrip);
  const everyone = onTrip.map((t) => t.id);
  const byId = new Map(stops.map((s) => [s.id, s]));
  const notes: string[] = [];
  const items: CostItem[] = [];

  /** Who is on the leg starting at this anchor. */
  const onLeg = (fromAnchorId: number) => onTrip.filter((t) => !t.absentLegs.includes(fromAnchorId)).map((t) => t.id);

  // Where each routed stop sits: journey + the leg you arrive on (start city → first leg).
  const placement = new Map<number, { journeyId: number; fromAnchorId: number }>();
  for (const p of plan?.journeys ?? []) {
    if (!p.ready) continue;
    for (const sg of p.segments) {
      if (sg.index === 0) placement.set(sg.fromAnchorId, { journeyId: p.journeyId, fromAnchorId: sg.fromAnchorId });
      for (const id of [...sg.stopIds, sg.toAnchorId]) placement.set(id, { journeyId: p.journeyId, fromAnchorId: sg.fromAnchorId });
    }
  }
  const presentAt = (stopId: number | null) => {
    const pl = stopId ? placement.get(stopId) : undefined;
    return pl ? onLeg(pl.fromAnchorId) : everyone;
  };

  // Fuel, leg by leg.
  if (car && car.mileageKmpl > 0) {
    for (const p of plan?.journeys ?? []) {
      if (!p.ready) continue;
      for (const sg of p.segments) {
        const amount = (sg.distanceMeters / 1000 / car.mileageKmpl) * car.fuelPricePerLitre;
        const from = byId.get(sg.fromAnchorId)?.name ?? "?";
        const to = byId.get(sg.toAnchorId)?.name ?? "?";
        items.push({ category: "fuel", label: `${from} → ${to}`, amount, confirmed: false, journeyId: p.journeyId, shares: split(amount, onLeg(sg.fromAnchorId)) });
      }
    }
  } else notes.push("Add the car's mileage and fuel price in Trip Setup for fuel costs.");

  // Bookings.
  const ticketed = new Set<number>();
  for (const b of bookings) {
    if (b.masked || b.cost == null) continue;
    const valid = b.guests?.filter((g) => travellers.some((t) => t.id === g));
    const guests = valid?.length ? valid : presentAt(b.stopId);
    const amount = bookingTotal(b, guests.length);
    if (b.stopId && (b.type === "ticket" || b.type === "activity")) ticketed.add(b.stopId);
    items.push({
      category: BOOKING_CAT[b.type],
      label: b.title,
      amount,
      confirmed: true,
      journeyId: b.stopId ? (placement.get(b.stopId)?.journeyId ?? null) : null,
      shares: split(amount, guests),
      bookingId: b.id,
      stopId: b.stopId ?? undefined,
    });
  }

  // Ticket estimates for routed stops with no ticket booking.
  for (const [stopId, pl] of placement) {
    const s = byId.get(stopId);
    if (!s?.costPerPerson || ticketed.has(stopId)) continue;
    const who = onLeg(pl.fromAnchorId);
    const shares = new Map(who.map((id) => [id, s.costPerPerson!]));
    items.push({ category: "tickets", label: `${s.name} (entry)`, amount: s.costPerPerson * who.length, confirmed: false, journeyId: pl.journeyId, shares, stopId });
  }

  // Food per person per day: each person pays for the days they're on at least one leg.
  if (extras.foodPerPersonPerDay > 0) {
    if (!schedule.ready) notes.push("Food per day needs a schedule (set a departure time).");
    else {
      const days = new Map<number, Set<number>>(); // traveller → days
      const dayJourney = new Map<number, number>();
      for (const js of schedule.journeys) {
        for (const l of js.legs) {
          if (!dayJourney.has(l.day)) dayJourney.set(l.day, js.journeyId);
          const sg = plan?.journeys.find((p) => p.journeyId === js.journeyId)?.segments[l.segment];
          if (!sg) continue;
          for (const id of onLeg(sg.fromAnchorId)) {
            const set = days.get(id) ?? new Set<number>();
            for (let d = l.day; d <= l.arriveDay; d++) set.add(d);
            days.set(id, set);
          }
        }
      }
      // Rest days between legs (e.g. sightseeing in Udaipur) count for whoever is on the next leg.
      const allDays = [...new Set([...days.values()].flatMap((d) => [...d]))].sort((a, b) => a - b);
      const first = allDays[0] ?? 1;
      const last = allDays.at(-1) ?? 1;
      for (const set of days.values()) {
        const mine = [...set].sort((a, b) => a - b);
        for (let d = mine[0]; d <= mine.at(-1)!; d++) set.add(d);
      }
      const byDay = new Map<number, number[]>();
      for (const [id, set] of days) for (const d of set) byDay.set(d, [...(byDay.get(d) ?? []), id]);
      for (let d = first; d <= last; d++) {
        const who = byDay.get(d) ?? [];
        if (!who.length) continue;
        items.push({
          category: "food",
          label: `Food · day ${d}`,
          amount: who.length * extras.foodPerPersonPerDay,
          confirmed: false,
          journeyId: dayJourney.get(d) ?? null,
          shares: new Map(who.map((id) => [id, extras.foodPerPersonPerDay])),
        });
      }
    }
  }

  // Manual lines.
  for (const l of extras.lines) {
    if (!l.amount) continue;
    const amount = l.perPerson ? l.amount * everyone.length : l.amount;
    items.push({
      category: "other",
      label: l.label || "Extra",
      amount,
      confirmed: false,
      journeyId: null,
      shares: l.perPerson ? new Map(everyone.map((id) => [id, l.amount])) : split(amount, everyone),
    });
  }

  // Buffer on top of everything, per person in proportion to their share.
  if (extras.bufferPct > 0) {
    const pct = extras.bufferPct / 100;
    const sub = items.reduce((t, i) => t + i.amount, 0);
    const shares = new Map<number, number>();
    for (const i of items) for (const [id, v] of i.shares) shares.set(id, (shares.get(id) ?? 0) + v * pct);
    items.push({ category: "buffer", label: `Buffer ${extras.bufferPct}%`, amount: sub * pct, confirmed: false, journeyId: null, shares });
  }

  const people: PersonCost[] = travellers
    .map((t) => ({ id: t.id, name: t.name, color: t.color, total: 0, byCategory: {} as PersonCost["byCategory"] }))
    .map((p) => {
      for (const i of items) {
        const v = i.shares.get(p.id);
        if (!v) continue;
        p.total += v;
        p.byCategory[i.category] = (p.byCategory[i.category] ?? 0) + v;
      }
      return p;
    })
    .filter((p) => p.total > 0 || onTrip.some((t) => t.id === p.id));

  const total = items.reduce((t, i) => t + i.amount, 0);
  const assigned = people.reduce((t, p) => t + p.total, 0);
  const paying = people.filter((p) => p.total > 0);
  const cats = new Map<CostCategory, { amount: number; confirmed: number }>();
  const journeys = new Map<number | null, number>();
  for (const i of items) {
    const c = cats.get(i.category) ?? { amount: 0, confirmed: 0 };
    c.amount += i.amount;
    if (i.confirmed) c.confirmed += i.amount;
    cats.set(i.category, c);
    journeys.set(i.journeyId, (journeys.get(i.journeyId) ?? 0) + i.amount);
  }
  const paid = bookings.reduce((t, b) => {
    if (b.masked) return t;
    if (b.paymentStatus === "paid") return t + (items.find((i) => i.bookingId === b.id)?.amount ?? b.cost ?? 0);
    if (b.paymentStatus === "partial") return t + (b.paidAmount ?? 0);
    return t;
  }, 0);
  if (!travellers.length) notes.push("No crew yet — add people in Admin → Crew to split costs.");

  return {
    total,
    confirmed: items.filter((i) => i.confirmed).reduce((t, i) => t + i.amount, 0),
    estimated: items.filter((i) => !i.confirmed).reduce((t, i) => t + i.amount, 0),
    paid,
    unassigned: Math.max(0, total - assigned),
    perHead: paying.length ? assigned / paying.length : null,
    people: people.sort((a, b) => b.total - a.total),
    byCategory: [...cats].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.amount - a.amount),
    byJourney: [...journeys].map(([journeyId, amount]) => ({ journeyId, amount })),
    items,
    notes,
  };
}

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
