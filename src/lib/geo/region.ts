import type { Bounds } from "./types";

/** Approximate bounding boxes of Indian states (static geography, not trip data). */
export const STATE_BOUNDS: Record<string, Bounds> = {
  Maharashtra: { south: 15.6, west: 72.6, north: 22.1, east: 80.9 },
  Gujarat: { south: 20.1, west: 68.1, north: 24.7, east: 74.5 },
  "Madhya Pradesh": { south: 21.0, west: 74.0, north: 26.9, east: 82.8 },
  Rajasthan: { south: 23.0, west: 69.5, north: 30.2, east: 78.3 },
  Haryana: { south: 27.6, west: 74.4, north: 30.95, east: 77.6 },
  Delhi: { south: 28.4, west: 76.8, north: 28.9, east: 77.35 },
  "Uttar Pradesh": { south: 23.8, west: 77.1, north: 30.4, east: 84.6 },
  Punjab: { south: 29.5, west: 73.9, north: 32.5, east: 76.95 },
  Goa: { south: 14.9, west: 73.65, north: 15.8, east: 74.35 },
  Karnataka: { south: 11.6, west: 74.0, north: 18.5, east: 78.6 },
  Chhattisgarh: { south: 17.8, west: 80.2, north: 24.1, east: 84.4 },
  Telangana: { south: 15.8, west: 77.2, north: 19.95, east: 81.3 },
  Uttarakhand: { south: 28.7, west: 77.5, north: 31.5, east: 81.1 },
  "Himachal Pradesh": { south: 30.4, west: 75.55, north: 33.25, east: 79.0 },
  Chandigarh: { south: 30.65, west: 76.68, north: 30.8, east: 76.85 },
  "Dadra and Nagar Haveli and Daman and Diu": { south: 20.0, west: 70.8, north: 20.8, east: 73.25 },
};

const ALIASES: Record<string, string> = {
  "national capital territory of delhi": "Delhi",
  "nct of delhi": "Delhi",
  "new delhi": "Delhi",
};

export function canonicalState(name: string | null | undefined): string | null {
  if (!name) return null;
  const lower = name.trim().toLowerCase();
  if (ALIASES[lower]) return ALIASES[lower];
  return Object.keys(STATE_BOUNDS).find((s) => s.toLowerCase() === lower) ?? name.trim();
}

export function regionBounds(states: string[], padDeg = 0): Bounds {
  const boxes = states.map((s) => STATE_BOUNDS[s]).filter(Boolean);
  if (!boxes.length) return { south: 6, west: 68, north: 36, east: 98 }; // all of India
  return {
    south: Math.min(...boxes.map((b) => b.south)) - padDeg,
    west: Math.min(...boxes.map((b) => b.west)) - padDeg,
    north: Math.max(...boxes.map((b) => b.north)) + padDeg,
    east: Math.max(...boxes.map((b) => b.east)) + padDeg,
  };
}

export function inBounds(b: Bounds, lat: number, lng: number) {
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
}

/** True when the state is allowed; unknown state falls back to the bounding-box check. */
export function isAllowed(states: string[], state: string | null, lat: number, lng: number) {
  if (state) return states.includes(canonicalState(state)!);
  return inBounds(regionBounds(states), lat, lng);
}
