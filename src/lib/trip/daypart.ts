// Time of day (IST): morning / afternoon / evening / night, and splitting drives by it.
// Pure: shared by the map (route colouring) and the itinerary (day bands).

import { decodePolyline, haversineMeters } from "@/lib/geo/polyline";
import type { LatLng } from "@/lib/geo/types";

export type DayPart = "morning" | "afternoon" | "evening" | "night";

const IST = 330 * 60_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Start hour (IST) of each part, in order through the day. Night wraps midnight. */
export const DAYPARTS: { part: DayPart; from: number; to: number; label: string; color: string; emoji: string }[] = [
  { part: "night", from: 0, to: 5, label: "Night", color: "#6366F1", emoji: "🌙" },
  { part: "morning", from: 5, to: 12, label: "Morning", color: "#FDE047", emoji: "🌅" },
  { part: "afternoon", from: 12, to: 17, label: "Afternoon", color: "#FB923C", emoji: "☀️" },
  { part: "evening", from: 17, to: 20, label: "Evening", color: "#E879F9", emoji: "🌇" },
  { part: "night", from: 20, to: 24, label: "Night", color: "#6366F1", emoji: "🌙" },
];

export const DAYPART_INFO: Record<DayPart, { label: string; color: string; emoji: string; hours: string }> = {
  morning: { label: "Morning", color: "#FDE047", emoji: "🌅", hours: "05–12" },
  afternoon: { label: "Afternoon", color: "#FB923C", emoji: "☀️", hours: "12–17" },
  evening: { label: "Evening", color: "#E879F9", emoji: "🌇", hours: "17–20" },
  night: { label: "Night", color: "#6366F1", emoji: "🌙", hours: "20–05" },
};

const hourOf = (ms: number) => (((ms + IST) % DAY) + DAY) % DAY / HOUR;

export function partAt(ms: number): DayPart {
  const h = hourOf(ms);
  return DAYPARTS.find((p) => h >= p.from && h < p.to)!.part;
}

/** Cut [from, to) at every part boundary. Adjacent pieces of the same part are merged. */
export function splitInterval(from: number, to: number): { part: DayPart; from: number; to: number }[] {
  const out: { part: DayPart; from: number; to: number }[] = [];
  let t = from;
  while (t < to) {
    const h = hourOf(t);
    const p = DAYPARTS.find((x) => h >= x.from && h < x.to)!;
    const end = Math.min(to, t + (p.to - h) * HOUR);
    const prev = out.at(-1);
    if (prev && prev.part === p.part) prev.to = end;
    else out.push({ part: p.part, from: t, to: end });
    t = end > t ? end : t + 1;
  }
  return out;
}

/**
 * Split a drive's line into pieces by time of day, assuming steady progress along
 * the road between departure and arrival (good enough for a planning view).
 */
export function splitLegByDaypart(encoded: string, departAt: number, arriveAt: number): { part: DayPart; from: number; to: number; path: LatLng[] }[] {
  const pts = decodePolyline(encoded);
  if (pts.length < 2 || arriveAt <= departAt) return [];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversineMeters(pts[i - 1], pts[i]));
  const total = cum.at(-1)!;
  if (total <= 0) return [];
  const span = arriveAt - departAt;
  const pointAt = (d: number): LatLng => {
    const i = cum.findIndex((c) => c >= d);
    if (i <= 0) return pts[Math.max(0, i)];
    const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * f };
  };
  return splitInterval(departAt, arriveAt).map((piece) => {
    const d0 = ((piece.from - departAt) / span) * total;
    const d1 = ((piece.to - departAt) / span) * total;
    const path = [pointAt(d0)];
    for (let i = 0; i < pts.length; i++) if (cum[i] > d0 && cum[i] < d1) path.push(pts[i]);
    path.push(pointAt(d1));
    return { ...piece, path };
  });
}
