// Fuel planner: where to refuel so the tank never drops into the reserve.
// Assumes a full tank at the start of each journey; real refuels (fuel log) reset the count.

import { decodePolyline, haversineMeters } from "@/lib/geo/polyline";
import { etaAlong, type Schedule } from "./schedule";
import type { CarDTO } from "./types";

export type RefuelPoint = {
  journeyId: number;
  fromId: number;
  toId: number;
  fraction: number;
  lat: number;
  lng: number;
  /** km since the journey started */
  km: number;
  eta: number;
};

/** Usable range on a full tank, keeping the reserve untouched. */
export const rangeKm = (car: CarDTO) => car.tankLitres * (1 - car.reservePct / 100) * car.mileageKmpl;

/** A point `fraction` of the way along an encoded polyline. */
export function pointAlong(encoded: string, fraction: number) {
  const pts = decodePolyline(encoded);
  if (pts.length < 2) return pts[0] ?? null;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversineMeters(pts[i - 1], pts[i]));
  const target = cum.at(-1)! * Math.max(0, Math.min(1, fraction));
  const i = Math.max(1, cum.findIndex((c) => c >= target));
  const seg = cum[i] - cum[i - 1] || 1;
  const t = (target - cum[i - 1]) / seg;
  return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * t, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * t };
}

/**
 * Refuel at ~80% of the usable range, so there's slack to find a decent pump.
 * `sinceRefuelKm` lets the live view start from the last logged refuel instead of a full tank.
 */
export function planRefuels(schedule: Schedule, car: CarDTO | null, opts: { margin?: number } = {}): RefuelPoint[] {
  if (!car || car.mileageKmpl <= 0 || car.tankLitres <= 0 || !schedule.ready) return [];
  const step = rangeKm(car) * (opts.margin ?? 0.8) * 1000;
  if (step <= 0) return [];
  const out: RefuelPoint[] = [];
  for (const js of schedule.journeys) {
    let since = 0;
    let journeyM = 0;
    for (const leg of js.legs) {
      let pos = 0; // metres into this leg
      while (since + (leg.distanceMeters - pos) >= step) {
        pos += step - since;
        since = 0;
        const fraction = leg.distanceMeters > 0 ? pos / leg.distanceMeters : 0;
        const p = leg.polyline ? pointAlong(leg.polyline, fraction) : null;
        if (p) out.push({ journeyId: js.journeyId, fromId: leg.fromId, toId: leg.toId, fraction, ...p, km: Math.round((journeyM + pos) / 1000), eta: etaAlong(leg, fraction) });
      }
      since += leg.distanceMeters - pos;
      journeyM += leg.distanceMeters;
    }
  }
  return out;
}
