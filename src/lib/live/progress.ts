// Plan vs actual: where the crew is on the planned route, what's next, and how late or early.
// Pure; runs in the browser on every live update.

import { decodePolyline, haversineMeters } from "@/lib/geo/polyline";
import type { LegTime, Schedule } from "@/lib/trip/schedule";
import type { LiveMember } from "./types";

const FRESH_MS = 15 * 60_000;
const OFF_ROUTE_M = 5_000;
/** Further than this from every planned road = not on the trip at all (e.g. still at home in another city). */
export const FAR_FROM_ROUTE_M = 30_000;

const decoded = new Map<string, { pts: { lat: number; lng: number }[]; cum: number[] }>();
function geometry(encoded: string) {
  let g = decoded.get(encoded);
  if (!g) {
    const pts = decodePolyline(encoded);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversineMeters(pts[i - 1], pts[i]));
    g = { pts, cum };
    if (decoded.size > 400) decoded.clear();
    decoded.set(encoded, g);
  }
  return g;
}

export type Progress = {
  lead: LiveMember;
  journeyId: number;
  leg: LegTime;
  /** 0–1 along the leg. */
  fraction: number;
  offRouteMeters: number;
  offRoute: boolean;
  doneMeters: number;
  totalMeters: number;
  nextStopId: number;
  etaNext: number;
  plannedNext: number;
  /** + late / − early, minutes. */
  driftMin: number;
  speedKmh: number | null;
};

/** The member whose position stands for "the car": freshest fix, preferring someone driving. */
export function leadMember(members: LiveMember[], now: number) {
  const fresh = members.filter((m) => m.lat != null && m.lng != null && m.at != null && now - m.at < FRESH_MS && !m.fuzzed);
  return fresh.sort((a, b) => Number(b.status === "driving") - Number(a.status === "driving") || b.at! - a.at!)[0] ?? null;
}

export function computeProgress(schedule: Schedule, members: LiveMember[], now: number, journeyIds?: Set<number>): Progress | null {
  if (!schedule.ready) return null;
  const lead = leadMember(members, now);
  if (!lead) return null;
  const p = { lat: lead.lat!, lng: lead.lng! };
  const journeys = schedule.journeys.filter((j) => !journeyIds || journeyIds.has(j.journeyId));
  const legs = journeys.flatMap((j) => j.legs);
  if (!legs.length) return null;

  const best = nearestLeg(legs, p, now);
  if (!best) return null;
  // Nowhere near the route: no progress to show (see routeDistance for "how far away").
  if (nearestLeg(legs, p)!.d > FAR_FROM_ROUTE_M) return null;

  // Sitting at the end of a leg = at the next stop: count as the start of the following leg.
  let { leg, fraction } = best;
  const seq = journeys.find((j) => j.journeyId === leg.journeyId)!;
  if (fraction > 0.98) {
    const nextLeg = seq.legs.find((l) => l.fromId === leg.toId);
    if (nextLeg) [leg, fraction] = [nextLeg, 0];
  }

  const totalMeters = legs.reduce((t, l) => t + l.distanceMeters, 0);
  const idx = legs.indexOf(leg);
  const doneMeters = legs.slice(0, idx).reduce((t, l) => t + l.distanceMeters, 0) + leg.distanceMeters * fraction;

  // ETA to the next stop: the leg's planned pace for the rest of it, from now.
  const remainingSec = leg.durationSec * (1 - fraction);
  const etaNext = now + remainingSec * 1000;
  const plannedNext = leg.arriveAt;
  return {
    lead,
    journeyId: leg.journeyId,
    leg,
    fraction,
    offRouteMeters: best.d,
    offRoute: best.d > OFF_ROUTE_M,
    doneMeters,
    totalMeters,
    nextStopId: leg.toId,
    etaNext,
    plannedNext,
    driftMin: Math.round((etaNext - plannedNext) / 60_000),
    speedKmh: lead.speed != null ? Math.round(lead.speed * 3.6) : null,
  };
}

/**
 * The leg closest to a point and how far along it (0–1). With `now`, legs far from their
 * planned time window are penalised: 1 hour away counts like 5 km off the road, so the
 * return trip on the same highway isn't confused with the way out.
 */
export function nearestLeg(legs: LegTime[], p: { lat: number; lng: number }, now?: number) {
  let best: { leg: LegTime; d: number; fraction: number; score: number } | null = null;
  for (const leg of legs) {
    if (!leg.polyline) continue;
    const g = geometry(leg.polyline);
    if (g.pts.length < 2) continue;
    // Closest point on any segment of the line (not just its vertices).
    let bd = Infinity;
    let along = 0;
    const kx = Math.cos((p.lat * Math.PI) / 180);
    for (let i = 1; i < g.pts.length; i++) {
      const a = g.pts[i - 1];
      const b = g.pts[i];
      const ax = (b.lng - a.lng) * kx;
      const ay = b.lat - a.lat;
      const px = (p.lng - a.lng) * kx;
      const py = p.lat - a.lat;
      const len2 = ax * ax + ay * ay;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * ax + py * ay) / len2)) : 0;
      const q = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
      const d = haversineMeters(q, p);
      if (d < bd) [bd, along] = [d, g.cum[i - 1] + (g.cum[i] - g.cum[i - 1]) * t];
    }
    const total = g.cum.at(-1)!;
    const fraction = total > 0 ? along / total : 0;
    const off = now == null ? 0 : now < leg.departAt ? leg.departAt - now : now > leg.arriveAt ? now - leg.arriveAt : 0;
    const score = bd + (off / 3600_000) * 5_000;
    if (!best || score < best.score) best = { leg, d: bd, fraction, score };
  }
  return best;
}

/** How far the lead member is from the nearest planned road, when someone is sharing. */
export function routeDistance(schedule: Schedule, members: LiveMember[], now: number, journeyIds?: Set<number>) {
  if (!schedule.ready) return null;
  const lead = leadMember(members, now);
  if (!lead) return null;
  const legs = schedule.journeys.filter((j) => !journeyIds || journeyIds.has(j.journeyId)).flatMap((j) => j.legs);
  const best = nearestLeg(legs, { lat: lead.lat!, lng: lead.lng! });
  return best ? { lead, meters: best.d, far: best.d > FAR_FROM_ROUTE_M } : null;
}
