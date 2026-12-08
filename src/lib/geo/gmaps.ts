// Deep links into the Google Maps app/site (no key needed).

import type { LatLng } from "./types";

const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const MAX_WAYPOINTS = 9; // Maps URLs accept up to 9 on mobile

/** Driving directions through the given points (first = origin). Long lists are split into several links. */
export function directionsUrls(points: LatLng[]): string[] {
  if (points.length < 2) return [];
  const out: string[] = [];
  const step = MAX_WAYPOINTS + 1;
  for (let i = 0; i < points.length - 1; i += step) {
    const chunk = points.slice(i, i + step + 1);
    const q = new URLSearchParams({ api: "1", origin: ll(chunk[0]), destination: ll(chunk.at(-1)!), travelmode: "driving" });
    const mid = chunk.slice(1, -1);
    if (mid.length) q.set("waypoints", mid.map(ll).join("|"));
    out.push(`https://www.google.com/maps/dir/?${q}`);
  }
  return out;
}

/** Navigate from wherever the phone is now. */
export const navigateUrl = (to: LatLng) => `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination: ll(to), travelmode: "driving" })}`;

export const placeUrl = (p: { name: string; placeId?: string | null; lat: number; lng: number }) =>
  `https://www.google.com/maps/search/?${new URLSearchParams(p.placeId ? { api: "1", query: p.name, query_place_id: p.placeId } : { api: "1", query: ll(p) })}`;
