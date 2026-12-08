// The stretch of planned road ahead of the crew, for "next petrol pump" style searches.

import { decodePolyline, encodePolyline, haversineMeters } from "@/lib/geo/polyline";
import type { LatLng } from "@/lib/geo/types";
import type { Schedule } from "@/lib/trip/schedule";
import type { Progress } from "./progress";

/** Encoded polyline covering the next `km` of the plan from the current position (max ~400 points). */
export function roadAhead(schedule: Schedule, progress: Progress, km: number): string | null {
  const js = schedule.journeys.find((j) => j.journeyId === progress.journeyId);
  if (!js) return null;
  const start = js.legs.findIndex((l) => l.fromId === progress.leg.fromId && l.toId === progress.leg.toId);
  if (start < 0) return null;
  const out: LatLng[] = [{ lat: progress.lead.lat!, lng: progress.lead.lng! }];
  let left = km * 1000;
  for (let i = start; i < js.legs.length && left > 0; i++) {
    const pts = decodePolyline(js.legs[i].polyline);
    if (pts.length < 2) continue;
    // On the current leg, skip the part already driven.
    let from = 0;
    if (i === start) {
      const cum = [0];
      for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + haversineMeters(pts[k - 1], pts[k]));
      const target = cum.at(-1)! * progress.fraction;
      while (from < pts.length - 2 && cum[from + 1] < target) from++;
    }
    for (let k = Math.max(1, from + 1); k < pts.length && left > 0; k++) {
      left -= haversineMeters(pts[k - 1], pts[k]);
      out.push(pts[k]);
    }
  }
  if (out.length < 2) return null;
  const every = Math.ceil(out.length / 400);
  const thin = out.filter((_, i) => i % every === 0 || i === out.length - 1);
  return encodePolyline(thin);
}
