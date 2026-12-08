export type LatLng = { lat: number; lng: number };

export type Bounds = { south: number; west: number; north: number; east: number };

export type PlaceSummary = {
  placeId: string | null;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  /** Indian state (administrative_area_level_1), when known. */
  state: string | null;
  googleMapsUri?: string | null;
};

export type Suggestion = { placeId: string; main: string; secondary: string };

export type RouteLeg = { distanceMeters: number; durationSec: number; polyline: string };

export type RouteResult = {
  distanceMeters: number;
  durationSec: number;
  polyline: string;
  legs: RouteLeg[];
  /** Order in which the intermediates are visited (indexes into the input array). */
  order: number[];
  /** "estimate" = straight-line fallback used when no Google server key is configured. */
  source: "google" | "estimate";
};
