// Timing engine: turns routed journeys + stays + bookings into clock times.
// Pure functions, shared by the browser (instant updates) and the server (traffic-aware pass).
// All wall-clock rules use IST (UTC+05:30) — the whole trip is in India.

import type { BookingDTO, Detour, JourneyDTO, JourneyPlan, StopDTO, TimingSettings, TravellerDTO, TripDTO, TripPlan } from "./types";

const IST = 330 * 60_000;
const DAY = 86_400_000;
const MIN = 60_000;
const SLACK = 5 * MIN;

/** Days since epoch in IST. */
export const istDay = (ms: number) => Math.floor((ms + IST) / DAY);
const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return ((h || 0) * 60 + (m || 0)) * MIN;
};
/** ms of HH:MM IST on a given IST day. */
const at = (day: number, time: string) => day * DAY - IST + hm(time);
/** First occurrence of HH:MM IST at or after `ms`. */
const nextAt = (ms: number, time: string) => {
  const t = at(istDay(ms), time);
  return t >= ms ? t : t + DAY;
};

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
export const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
export const fmtDateTime = (ms: number) => `${fmtDate(ms)} ${fmtTime(ms)}`;

export type StopTime = {
  stopId: number;
  journeyId: number;
  /** null for a journey's start. */
  arriveAt: number | null;
  /** null for a journey's end. */
  departAt: number | null;
  /** Why the departure time is what it is. */
  hold: "dwell" | "overnight" | "hotel" | "slot" | "fixed" | "start" | "end";
  waitMin: number;
  day: number;
};

export type LegTime = {
  journeyId: number;
  segment: number;
  fromId: number;
  toId: number;
  departAt: number;
  arriveAt: number;
  distanceMeters: number;
  durationSec: number;
  polyline: string;
  day: number;
  /** Day index the leg ends on (overnight drives end a day later). */
  arriveDay: number;
  night: boolean;
  fog: boolean;
  headcount: number | null;
};

export type Conflict = {
  level: "error" | "warn" | "info";
  message: string;
  stopId?: number;
  bookingId?: number;
  journeyId?: number;
  day?: number;
};

export type DaySummary = {
  day: number;
  date: string;
  driveSec: number;
  distanceMeters: number;
  overLimit: boolean;
};

export type JourneySchedule = {
  journeyId: number;
  startAt: number;
  endAt: number;
  stops: StopTime[];
  legs: LegTime[];
};

export type Schedule = {
  ready: boolean;
  reason?: string;
  /** IST day number of day 1. */
  startDay: number;
  journeys: JourneySchedule[];
  days: DaySummary[];
  conflicts: Conflict[];
  stopTimes: Map<number, StopTime>;
};

const NORTH_LAT = 23; // fog belt: Gujarat north, MP, Rajasthan, Haryana, Delhi

function overlapsWindow(from: number, to: number, start: string, end: string) {
  // Window may wrap midnight (22:00 → 05:00). Check each day the interval touches.
  for (let d = istDay(from) - 1; d <= istDay(to); d++) {
    const s = at(d, start);
    let e = at(d, end);
    if (e <= s) e += DAY;
    if (from < e && to > s) return true;
  }
  return false;
}

function isFogSeason(ms: number) {
  const m = new Date(ms + IST).getUTCMonth(); // 0 = Jan
  return m === 11 || m === 0 || m === 1;
}

/** People on each leg, keyed by the leg's starting anchor id. */
export function headcountFor(fromAnchorId: number, travellers: TravellerDTO[]) {
  if (!travellers.length) return null;
  return travellers.filter((t) => t.onTrip && !t.absentLegs.includes(fromAnchorId)).length;
}

export function buildSchedule(input: {
  trip: TripDTO | null;
  journeys: JourneyDTO[];
  stops: StopDTO[];
  bookings: BookingDTO[];
  travellers: TravellerDTO[];
  timing: TimingSettings;
  plan: TripPlan | null | undefined;
}): Schedule {
  const { trip, journeys, stops, bookings, travellers, timing, plan } = input;
  const out: Schedule = { ready: false, startDay: 0, journeys: [], days: [], conflicts: [], stopTimes: new Map() };
  if (!trip || !plan) return { ...out, reason: "Loading route…" };
  const byId = new Map(stops.map((s) => [s.id, s]));
  const bookingsAt = new Map<number, BookingDTO[]>();
  for (const b of bookings) if (b.stopId) bookingsAt.set(b.stopId, [...(bookingsAt.get(b.stopId) ?? []), b]);
  const sleep = timing.minSleepHours * 3600_000;

  let prevEnd: number | null = null;
  let prevName = "";
  for (const [ji, j] of journeys.entries()) {
    const p: JourneyPlan | undefined = plan.journeys.find((x) => x.journeyId === j.id);
    if (!p?.ready) continue;
    let start: number | null = j.departureAt ? Date.parse(j.departureAt) : null;
    if (start == null && ji === 0 && trip.departureAt) start = Date.parse(trip.departureAt);
    if (start == null && prevEnd != null) {
      const endAnchor = byId.get(out.journeys.at(-1)?.stops.at(-1)?.stopId ?? -1);
      start = nextAt(prevEnd + (endAnchor?.dwellMin ?? 0) * MIN + sleep, timing.dayStart);
    }
    if (start == null) {
      out.conflicts.push({ level: "info", message: `${j.name}: set a departure time in Trip Setup to see the schedule.`, journeyId: j.id });
      continue;
    }
    if (prevEnd != null && start < prevEnd) {
      out.conflicts.push({
        level: "error",
        message: `${j.name} leaves ${fmtDateTime(start)}, before ${prevName} ends (${fmtDateTime(prevEnd)}).`,
        journeyId: j.id,
      });
    }

    const legs = p.segments.flatMap((sg) => sg.legs.map((l) => ({ ...l, segment: sg.index, fromAnchorId: sg.fromAnchorId })));
    const seq = p.sequence;
    const js: JourneySchedule = { journeyId: j.id, startAt: start, endAt: start, stops: [], legs: [] };
    let t = start;
    for (let i = 0; i < seq.length; i++) {
      const stop = byId.get(seq[i]);
      if (!stop) continue;
      const leg = i > 0 ? legs.find((l) => l.fromId === seq[i - 1] && l.toId === seq[i]) : undefined;
      if (i > 0 && !leg) out.conflicts.push({ level: "warn", message: `No route into ${stop.name}; times after it are rough.`, stopId: stop.id });
      const arrive = i === 0 ? null : t + (leg?.durationSec ?? 0) * 1000;
      const last = i === seq.length - 1;
      const here = bookingsAt.get(stop.id) ?? [];
      const hotel = here.find((b) => b.type === "hotel" && b.startsAt);
      const slot = here
        .filter((b) => b.type !== "hotel" && b.startsAt)
        .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!))[0];

      let depart: number | null = null;
      let hold: StopTime["hold"] = "dwell";
      let wait = 0;

      if (arrive != null && hotel) {
        const cin = Date.parse(hotel.startsAt!);
        const cout = hotel.endsAt ? Date.parse(hotel.endsAt) : null;
        if (cout != null && arrive > cout) {
          out.conflicts.push({ level: "error", message: `${stop.name}: you arrive ${fmtDateTime(arrive)}, after check-out ${fmtDateTime(cout)}.`, stopId: stop.id, bookingId: hotel.id });
        } else if (arrive > cin + 20 * 3600_000) {
          out.conflicts.push({ level: "error", message: `${stop.name}: booking starts ${fmtDate(cin)}, but you only arrive ${fmtDateTime(arrive)}.`, stopId: stop.id, bookingId: hotel.id });
        } else if (istDay(arrive) !== istDay(cin) && arrive < cin - 6 * 3600_000) {
          out.conflicts.push({ level: "error", message: `${stop.name}: booking starts ${fmtDate(cin)}, but you arrive ${fmtDate(arrive)}.`, stopId: stop.id, bookingId: hotel.id });
        } else if (istDay(arrive) !== istDay(cin) && arrive > cin) {
          out.conflicts.push({ level: "warn", message: `${stop.name}: check-in is ${fmtDateTime(cin)}, you arrive ${fmtDateTime(arrive)} (late arrival — tell the hotel).`, stopId: stop.id, bookingId: hotel.id });
        } else if (arrive < cin - 60 * MIN) {
          out.conflicts.push({ level: "info", message: `${stop.name}: check-in from ${fmtTime(cin)}, you arrive ${fmtTime(arrive)}.`, stopId: stop.id, bookingId: hotel.id });
        }
      }
      if (arrive != null && slot) {
        const s = Date.parse(slot.startsAt!);
        if (arrive > s + SLACK) {
          out.conflicts.push({ level: "error", message: `${slot.title}: slot ${fmtDateTime(s)}, but you arrive ${fmtDateTime(arrive)}.`, stopId: stop.id, bookingId: slot.id });
        }
      }

      if (i === 0) {
        hold = "start";
        depart = t;
        // A chosen leave time wins; otherwise a hotel at the start city holds you until check-out.
        if (stop.fixedDepartAt && Date.parse(stop.fixedDepartAt) > depart) [depart, hold] = [Date.parse(stop.fixedDepartAt), "fixed"];
        else if (!stop.fixedDepartAt && hotel?.endsAt && Date.parse(hotel.endsAt) > depart) [depart, hold] = [Date.parse(hotel.endsAt), "hotel"];
      } else if (last) {
        hold = "end";
      } else {
        const a = arrive!;
        let begin = a;
        // A slot during a hotel stay doesn't hold you; on a day stop you wait for it.
        if (slot && !hotel) {
          const s = Date.parse(slot.startsAt!);
          if (s > a) [begin, wait] = [s, Math.round((s - a) / MIN)];
        }
        let free = slot?.endsAt && !hotel ? Math.max(Date.parse(slot.endsAt), begin) : begin + stop.dwellMin * MIN;
        if (slot && !hotel) hold = "slot";
        if (stop.fixedDepartAt) {
          const f = Date.parse(stop.fixedDepartAt);
          if (free > f + SLACK) out.conflicts.push({ level: "warn", message: `${stop.name}: fixed departure ${fmtTime(f)} leaves only ${Math.max(0, Math.round((f - a) / MIN))} min here.`, stopId: stop.id });
          if (f < a) out.conflicts.push({ level: "error", message: `${stop.name}: fixed departure ${fmtDateTime(f)} is before you arrive (${fmtDateTime(a)}).`, stopId: stop.id });
          [free, hold] = [Math.max(a, f), "fixed"];
        } else if (hotel) {
          const cout = hotel.endsAt ? Date.parse(hotel.endsAt) : nextAt(free + sleep, timing.dayStart);
          [free, hold] = [Math.max(free, cout), "hotel"];
        } else if (stop.overnight || stop.kind === "hotel") {
          [free, hold] = [nextAt(Math.max(free, a + sleep), timing.dayStart), "overnight"];
        }
        depart = free;
      }

      const st: StopTime = {
        stopId: stop.id,
        journeyId: j.id,
        arriveAt: arrive,
        departAt: depart,
        hold,
        waitMin: wait,
        day: istDay(arrive ?? depart ?? t),
      };
      js.stops.push(st);
      out.stopTimes.set(stop.id, st);

      if (leg && i > 0) {
        const from = byId.get(seq[i - 1]) ?? stop;
        const dep = t;
        const arr = arrive!;
        js.legs.push({
          journeyId: j.id,
          segment: leg.segment,
          fromId: leg.fromId,
          toId: leg.toId,
          departAt: dep,
          arriveAt: arr,
          distanceMeters: leg.distanceMeters,
          durationSec: leg.durationSec,
          polyline: leg.polyline,
          day: istDay(dep),
          arriveDay: istDay(arr),
          night: overlapsWindow(dep, arr, timing.nightStart, timing.nightEnd),
          fog: isFogSeason(dep) && Math.max(from.lat, stop.lat) >= NORTH_LAT && overlapsWindow(dep, arr, "22:00", "09:00"),
          headcount: headcountFor(leg.fromAnchorId, travellers),
        });
      }
      t = depart ?? arrive ?? t;
    }
    js.endAt = t;
    out.journeys.push(js);
    prevEnd = t;
    prevName = j.name;
  }

  if (!out.journeys.length) return { ...out, reason: out.conflicts[0]?.message ?? "Nothing routed yet." };

  out.startDay = istDay(out.journeys[0].startAt);
  const toIdx = (d: number) => d - out.startDay + 1;
  for (const js of out.journeys) {
    for (const s of js.stops) s.day = toIdx(s.day);
    for (const l of js.legs) {
      l.day = toIdx(l.day);
      l.arriveDay = toIdx(l.arriveDay);
    }
  }

  // Driving per calendar day; a leg past midnight is split at the day boundary.
  const days = new Map<number, DaySummary>();
  for (const l of out.journeys.flatMap((x) => x.legs)) {
    const span = Math.max(1, l.arriveAt - l.departAt);
    for (let d = istDay(l.departAt); d <= istDay(l.arriveAt); d++) {
      const from = Math.max(l.departAt, d * DAY - IST);
      const to = Math.min(l.arriveAt, (d + 1) * DAY - IST);
      if (to <= from && l.arriveAt > l.departAt) continue;
      const share = l.arriveAt > l.departAt ? (to - from) / span : 1;
      const idx = toIdx(d);
      const sum = days.get(idx) ?? { day: idx, date: fmtDate(from), driveSec: 0, distanceMeters: 0, overLimit: false };
      sum.driveSec += l.durationSec * share;
      sum.distanceMeters += l.distanceMeters * share;
      days.set(idx, sum);
    }
  }
  out.days = [...days.values()].sort((a, b) => a.day - b.day);
  for (const d of out.days) {
    d.overLimit = d.driveSec > timing.maxDriveHours * 3600;
    if (d.overLimit) {
      out.conflicts.push({
        level: "warn",
        day: d.day,
        message: `Day ${d.day} (${d.date}): ${Math.round((d.driveSec / 3600) * 10) / 10} h of driving — over the ${timing.maxDriveHours} h limit. Add an overnight stop.`,
      });
    }
  }
  const nightLegs = out.journeys.flatMap((x) => x.legs).filter((l) => l.night);
  if (nightLegs.length) {
    out.conflicts.push({ level: "info", message: `${nightLegs.length} leg${nightLegs.length > 1 ? "s" : ""} driven at night (${timing.nightStart}–${timing.nightEnd}).` });
  }

  // Bookings that don't line up with the plan.
  const routed = new Set(out.stopTimes.keys());
  for (const b of bookings) {
    if (b.stopId && !routed.has(b.stopId)) {
      const s = byId.get(b.stopId);
      out.conflicts.push({ level: "warn", message: `${b.title}: booked at ${s?.name ?? "a removed stop"}, which is not on the route.`, bookingId: b.id, stopId: b.stopId });
    }
  }
  const order = { error: 0, warn: 1, info: 2 };
  out.conflicts.sort((a, b) => order[a.level] - order[b.level]);
  return { ...out, ready: true };
}

/** Time the crew passes a point `fraction` (0–1) along a leg. */
export const etaAlong = (leg: LegTime, fraction: number) => leg.departAt + fraction * (leg.arriveAt - leg.departAt);

/**
 * "What if" for an optional stop: the plan with it slotted in where its detour goes
 * (the replaced leg is split in two, in proportion to straight-line distance).
 * Re-running the schedule on this respects overnights, bookings and fixed times.
 */
export function planWithDetour(plan: TripPlan, journeyId: number, detour: Detour, stops: StopDTO[]): TripPlan {
  const byId = new Map(stops.map((s) => [s.id, s]));
  const a = byId.get(detour.afterId);
  const s = byId.get(detour.stopId);
  const b = byId.get(detour.beforeId);
  if (!a || !s || !b) return plan;
  const hav = (p: { lat: number; lng: number }, q: { lat: number; lng: number }) => Math.hypot(p.lat - q.lat, (p.lng - q.lng) * Math.cos((p.lat * Math.PI) / 180));
  const share = hav(a, s) / Math.max(1e-9, hav(a, s) + hav(s, b));
  return {
    journeys: plan.journeys.map((jp) => {
      if (jp.journeyId !== journeyId) return jp;
      const segments = jp.segments.map((sg) => {
        if (sg.index !== detour.segment) return sg;
        const i = sg.legs.findIndex((l) => l.fromId === detour.afterId && l.toId === detour.beforeId);
        if (i < 0) return sg;
        const base = sg.legs[i];
        const dist = base.distanceMeters + detour.extraMeters;
        const dur = base.durationSec + detour.extraSec;
        const legs = [
          ...sg.legs.slice(0, i),
          { fromId: a.id, toId: s.id, distanceMeters: dist * share, durationSec: dur * share, polyline: "" },
          { fromId: s.id, toId: b.id, distanceMeters: dist * (1 - share), durationSec: dur * (1 - share), polyline: "" },
          ...sg.legs.slice(i + 1),
        ];
        const ids = [sg.fromAnchorId, ...sg.stopIds, sg.toAnchorId];
        const at = ids.indexOf(detour.afterId);
        const stopIds = [...sg.stopIds];
        stopIds.splice(at, 0, s.id); // after `afterId` (index in stopIds is at, since ids has the start anchor first)
        return { ...sg, legs, stopIds, distanceMeters: sg.distanceMeters + detour.extraMeters, durationSec: sg.durationSec + detour.extraSec };
      });
      const sequence = [...jp.sequence];
      sequence.splice(sequence.indexOf(detour.afterId) + 1, 0, s.id);
      return { ...jp, segments, sequence };
    }),
  };
}
