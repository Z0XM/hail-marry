// Where the plan says the car is at a given moment — for the time scrubber.

import { pointAlong } from "./fuel";
import type { Schedule } from "./schedule";
import type { StopDTO } from "./types";

export type Ghost = { lat: number; lng: number; label: string; moving: boolean };

export function ghostAt(schedule: Schedule, stops: StopDTO[], t: number, journeyIds?: Set<number>): Ghost | null {
  if (!schedule.ready) return null;
  const byId = new Map(stops.map((s) => [s.id, s]));
  const journeys = schedule.journeys.filter((j) => !journeyIds || journeyIds.has(j.journeyId));
  for (const js of journeys) {
    for (const l of js.legs) {
      if (t >= l.departAt && t <= l.arriveAt) {
        const f = l.arriveAt > l.departAt ? (t - l.departAt) / (l.arriveAt - l.departAt) : 0;
        const p = pointAlong(l.polyline, f);
        if (p) return { ...p, label: `→ ${byId.get(l.toId)?.name ?? "?"}`, moving: true };
      }
    }
    for (const st of js.stops) {
      const a = st.arriveAt ?? -Infinity;
      const d = st.departAt ?? Infinity;
      const s = byId.get(st.stopId);
      if (s && t >= a && t <= d && (st.arriveAt != null || st.departAt != null)) {
        // Before the journey starts / after it ends only counts for the first / last journey shown.
        if (st.arriveAt == null && js !== journeys[0]) continue;
        if (st.departAt == null && js !== journeys.at(-1)) continue;
        return { lat: s.lat, lng: s.lng, label: `at ${s.name}`, moving: false };
      }
    }
  }
  // Between journeys: at the end of the last finished one.
  const done = journeys.filter((j) => j.endAt <= t).at(-1);
  const end = done && byId.get(done.stops.at(-1)!.stopId);
  return end ? { lat: end.lat, lng: end.lng, label: `at ${end.name}`, moving: false } : null;
}
