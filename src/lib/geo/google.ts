import "server-only";
import { env } from "@/lib/env";
import { cached } from "./cache";
import { encodePolyline, haversineMeters } from "./polyline";
import { canonicalState } from "./region";
import { NEARBY, type NearbyKind, type NearbyPlace } from "./nearby-types";
import type { Bounds, LatLng, PlaceSummary, RouteLeg, RouteResult, Suggestion } from "./types";

const DAY = 86400;

export const hasGoogle = () => !!env.GOOGLE_MAPS_SERVER_KEY;

class GoogleError extends Error {}

async function gfetch<T>(url: string, init: RequestInit & { fieldMask?: string } = {}): Promise<T> {
  const { fieldMask, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY!,
      ...(fieldMask ? { "X-Goog-FieldMask": fieldMask } : {}),
      ...rest.headers,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new GoogleError(`Google API ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

const rect = (b: Bounds) => ({
  rectangle: { low: { latitude: b.south, longitude: b.west }, high: { latitude: b.north, longitude: b.east } },
});
const ll = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
const round = (n: number, d = 5) => Number(n.toFixed(d));
const secs = (s: string | undefined) => (s ? Number(s.replace("s", "")) : 0);

// ---------------------------------------------------------------- Places

type AutocompleteResp = {
  suggestions?: {
    placePrediction?: {
      placeId: string;
      text?: { text: string };
      structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
    };
  }[];
};

export async function autocomplete(input: string, bounds: Bounds, sessionToken?: string): Promise<Suggestion[]> {
  if (!hasGoogle()) return [];
  const q = input.trim().toLowerCase();
  return cached("ac", { q, bounds }, DAY, "places.autocomplete", async () => {
    const r = await gfetch<AutocompleteResp>("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      body: JSON.stringify({
        input: q,
        sessionToken,
        locationRestriction: rect(bounds),
        includedRegionCodes: ["in"],
        languageCode: "en",
      }),
    });
    return (r.suggestions ?? [])
      .map((s) => s.placePrediction)
      .filter((p): p is NonNullable<typeof p> => !!p)
      .map((p) => ({
        placeId: p.placeId,
        main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
        secondary: p.structuredFormat?.secondaryText?.text ?? "",
      }));
  });
}

type PlaceResp = {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  addressComponents?: { longText: string; types: string[] }[];
  googleMapsUri?: string;
};

export async function placeDetails(placeId: string, sessionToken?: string): Promise<PlaceSummary> {
  return cached("place", placeId, 7 * DAY, "places.details", async () => {
    const qs = new URLSearchParams({ languageCode: "en", ...(sessionToken ? { sessionToken } : {}) });
    const p = await gfetch<PlaceResp>(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?${qs}`, {
      fieldMask: "id,displayName,formattedAddress,location,addressComponents,googleMapsUri",
    });
    return {
      placeId: p.id,
      name: p.displayName?.text ?? p.formattedAddress ?? "Unnamed place",
      address: p.formattedAddress ?? null,
      lat: p.location?.latitude ?? 0,
      lng: p.location?.longitude ?? 0,
      state: canonicalState(p.addressComponents?.find((c) => c.types.includes("administrative_area_level_1"))?.longText),
      googleMapsUri: p.googleMapsUri ?? null,
    };
  });
}

type GeocodeResp = {
  status: string;
  results: {
    formatted_address: string;
    place_id: string;
    types: string[];
    address_components: { long_name: string; types: string[] }[];
  }[];
};

/** Name/address/state for an arbitrary map point. */
export async function reverseGeocode(p: LatLng): Promise<PlaceSummary> {
  const point = { lat: round(p.lat, 4), lng: round(p.lng, 4) };
  if (!hasGoogle()) {
    return { placeId: null, name: `${point.lat}, ${point.lng}`, address: null, lat: p.lat, lng: p.lng, state: null };
  }
  const r = await cached("geocode", point, 30 * DAY, "geocode", async () => {
    const qs = new URLSearchParams({
      latlng: `${point.lat},${point.lng}`,
      language: "en",
      key: env.GOOGLE_MAPS_SERVER_KEY!,
    });
    const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${qs}`, { cache: "no-store" });
    const json = (await res.json()) as GeocodeResp;
    if (json.status !== "OK" && json.status !== "ZERO_RESULTS") throw new GoogleError(`Geocode ${json.status}`);
    return json;
  });
  const best = r.results[0];
  const comp = (type: string) =>
    r.results.flatMap((x) => x.address_components).find((c) => c.types.includes(type))?.long_name;
  const name =
    comp("point_of_interest") ?? comp("premise") ?? comp("route") ?? comp("sublocality") ?? comp("locality") ??
    `${point.lat}, ${point.lng}`;
  return {
    placeId: null, // a dropped pin is a point, not the geocoded place
    name,
    address: best?.formatted_address ?? null,
    lat: p.lat,
    lng: p.lng,
    state: canonicalState(comp("administrative_area_level_1")),
  };
}

// ---------------------------------------------------------------- Routes

type RoutesResp = {
  routes?: {
    distanceMeters?: number;
    duration?: string;
    polyline?: { encodedPolyline: string };
    optimizedIntermediateWaypointIndex?: number[];
    legs?: { distanceMeters?: number; duration?: string; polyline?: { encodedPolyline: string } }[];
  }[];
};

/**
 * Driving route origin → intermediates → destination.
 * With `optimize`, Google reorders intermediates for the shortest trip (Enterprise SKU).
 * Without a server key, returns a straight-line estimate so the app stays usable in dev.
 */
export async function computeRoute(
  origin: LatLng,
  destination: LatLng,
  intermediates: LatLng[],
  optimize: boolean,
  /** Predicted-traffic durations for this departure (rounded to the hour; future times only). */
  departAt?: number,
): Promise<RouteResult> {
  const hour = departAt && departAt > Date.now() + 60_000 ? Math.ceil(departAt / 3600_000) * 3600_000 : null;
  const key = {
    o: [round(origin.lat), round(origin.lng)],
    d: [round(destination.lat), round(destination.lng)],
    i: intermediates.map((p) => [round(p.lat), round(p.lng)]),
    optimize: optimize && intermediates.length > 1,
    ...(hour ? { t: hour } : {}),
  };
  if (!hasGoogle()) return estimateRoute(origin, destination, intermediates, key.optimize);
  const sku = hour ? "routes.compute.traffic" : key.optimize ? "routes.compute.optimized" : "routes.compute";
  return cached("route", key, 7 * DAY, sku, async () => {
    const r = await gfetch<RoutesResp>("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      fieldMask:
        "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.optimizedIntermediateWaypointIndex," +
        "routes.legs.distanceMeters,routes.legs.duration,routes.legs.polyline.encodedPolyline",
      body: JSON.stringify({
        origin: ll(origin),
        destination: ll(destination),
        intermediates: intermediates.map(ll),
        travelMode: "DRIVE",
        routingPreference: hour ? "TRAFFIC_AWARE" : "TRAFFIC_UNAWARE",
        ...(hour ? { departureTime: new Date(hour).toISOString() } : {}),
        optimizeWaypointOrder: key.optimize,
        regionCode: "IN",
        units: "METRIC",
        languageCode: "en",
      }),
    });
    const route = r.routes?.[0];
    if (!route) throw new GoogleError("No drivable route found between these points");
    const order =
      key.optimize && route.optimizedIntermediateWaypointIndex?.length
        ? route.optimizedIntermediateWaypointIndex
        : intermediates.map((_, i) => i);
    return {
      distanceMeters: route.distanceMeters ?? 0,
      durationSec: secs(route.duration),
      polyline: route.polyline?.encodedPolyline ?? "",
      legs: (route.legs ?? []).map((l) => ({
        distanceMeters: l.distanceMeters ?? 0,
        durationSec: secs(l.duration),
        polyline: l.polyline?.encodedPolyline ?? "",
      })),
      order,
      source: "google" as const,
    };
  });
}

// ---------------------------------------------------------------- Fallback

const ROAD_FACTOR = 1.25; // straight line → road distance
const AVG_KMH = 55;

function estimateLeg(a: LatLng, b: LatLng): RouteLeg {
  const d = haversineMeters(a, b) * ROAD_FACTOR;
  return { distanceMeters: d, durationSec: (d / 1000 / AVG_KMH) * 3600, polyline: encodePolyline([a, b]) };
}

function pathLength(points: LatLng[]) {
  let t = 0;
  for (let i = 1; i < points.length; i++) t += haversineMeters(points[i - 1], points[i]);
  return t;
}

/** Shortest visiting order with fixed endpoints: exact for ≤7 stops, nearest-neighbour + 2-opt beyond. */
export function localOrder(origin: LatLng, destination: LatLng, pts: LatLng[]): number[] {
  const idx = pts.map((_, i) => i);
  const cost = (o: number[]) => pathLength([origin, ...o.map((i) => pts[i]), destination]);
  if (pts.length <= 1) return idx;
  if (pts.length <= 7) {
    let best = idx;
    let bestCost = Infinity;
    const permute = (arr: number[], k: number) => {
      if (k === arr.length) {
        const c = cost(arr);
        if (c < bestCost) [bestCost, best] = [c, [...arr]];
        return;
      }
      for (let i = k; i < arr.length; i++) {
        [arr[k], arr[i]] = [arr[i], arr[k]];
        permute(arr, k + 1);
        [arr[k], arr[i]] = [arr[i], arr[k]];
      }
    };
    permute([...idx], 0);
    return best;
  }
  const left = new Set(idx);
  const order: number[] = [];
  let cur = origin;
  while (left.size) {
    let pick = -1;
    let d = Infinity;
    for (const i of left) {
      const di = haversineMeters(cur, pts[i]);
      if (di < d) [d, pick] = [di, i];
    }
    order.push(pick);
    left.delete(pick);
    cur = pts[pick];
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (cost(cand) < cost(order) - 1) {
          order.splice(0, order.length, ...cand);
          improved = true;
        }
      }
    }
  }
  return order;
}

function estimateRoute(origin: LatLng, destination: LatLng, inter: LatLng[], optimize: boolean): RouteResult {
  const order = optimize ? localOrder(origin, destination, inter) : inter.map((_, i) => i);
  const seq = [origin, ...order.map((i) => inter[i]), destination];
  const legs = seq.slice(1).map((p, i) => estimateLeg(seq[i], p));
  return {
    distanceMeters: legs.reduce((s, l) => s + l.distanceMeters, 0),
    durationSec: legs.reduce((s, l) => s + l.durationSec, 0),
    polyline: encodePolyline(seq),
    legs,
    order,
    source: "estimate",
  };
}

// ---------------------------------------------------------------- Nearby / along route

type SearchPlace = {
  id: string;
  displayName?: { text: string };
  shortFormattedAddress?: string;
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { openNow?: boolean };
  parkingOptions?: Record<string, boolean>;
  nationalPhoneNumber?: string;
};

const SEARCH_FIELDS =
  "places.id,places.displayName,places.shortFormattedAddress,places.location,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.parkingOptions,places.nationalPhoneNumber";

const PARKING_LABEL: Record<string, string> = {
  freeParkingLot: "free lot",
  paidParkingLot: "paid lot",
  freeStreetParking: "free street",
  paidStreetParking: "paid street",
  valetParking: "valet",
  freeGarageParking: "free garage",
  paidGarageParking: "paid garage",
};

function toNearby(p: SearchPlace): NearbyPlace {
  return {
    placeId: p.id,
    name: p.displayName?.text ?? "Unnamed",
    address: p.shortFormattedAddress ?? p.formattedAddress ?? null,
    lat: p.location?.latitude ?? 0,
    lng: p.location?.longitude ?? 0,
    rating: p.rating ?? null,
    ratings: p.userRatingCount ?? null,
    openNow: p.currentOpeningHours?.openNow ?? null,
    parking: Object.entries(p.parkingOptions ?? {})
      .filter(([, v]) => v)
      .map(([k]) => PARKING_LABEL[k] ?? k),
    phone: p.nationalPhoneNumber ?? null,
  };
}

/** Places of a kind around a point (Places API New, Nearby Search). Cached 1 day per ~500 m cell. */
export async function searchNearby(kind: NearbyKind, at: LatLng, radiusM: number): Promise<NearbyPlace[]> {
  if (!hasGoogle()) return [];
  const key = { kind, lat: round(at.lat, 3), lng: round(at.lng, 3), r: Math.round(radiusM / 500) * 500 };
  return cached("nearby", key, DAY, "places.nearby", async () => {
    const r = await gfetch<{ places?: SearchPlace[] }>("https://places.googleapis.com/v1/places:searchNearby", {
      method: "POST",
      fieldMask: SEARCH_FIELDS,
      body: JSON.stringify({
        includedTypes: NEARBY[kind].types,
        maxResultCount: 12,
        rankPreference: "DISTANCE",
        locationRestriction: { circle: { center: { latitude: at.lat, longitude: at.lng }, radius: Math.min(50_000, key.r || 500) } },
        languageCode: "en",
        regionCode: "IN",
      }),
    });
    return (r.places ?? []).map(toNearby);
  });
}

/** Places of a kind along a stretch of road (Text Search with searchAlongRouteParameters). */
export async function searchAlong(kind: NearbyKind, encodedPolyline: string): Promise<NearbyPlace[]> {
  if (!hasGoogle()) return [];
  return cached("along", { kind, p: encodedPolyline }, DAY, "places.along", async () => {
    const r = await gfetch<{ places?: SearchPlace[] }>("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      fieldMask: SEARCH_FIELDS,
      body: JSON.stringify({
        textQuery: NEARBY[kind].text,
        searchAlongRouteParameters: { polyline: { encodedPolyline } },
        maxResultCount: 15,
        languageCode: "en",
        regionCode: "IN",
      }),
    });
    return (r.places ?? []).map(toNearby);
  });
}

/** Free-text place search ("best dal baati near Udaipur"), biased to a point. */
export async function textSearch(query: string, bias?: LatLng, radiusM = 30_000): Promise<NearbyPlace[]> {
  if (!hasGoogle()) return [];
  const key = { q: query.trim().toLowerCase(), b: bias ? [round(bias.lat, 2), round(bias.lng, 2)] : null, r: radiusM };
  return cached("text", key, DAY, "places.text", async () => {
    const r = await gfetch<{ places?: SearchPlace[] }>("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      fieldMask: SEARCH_FIELDS,
      body: JSON.stringify({
        textQuery: query,
        maxResultCount: 8,
        languageCode: "en",
        regionCode: "IN",
        ...(bias ? { locationBias: { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: Math.min(radiusM, 50_000) } } } : {}),
      }),
    });
    return (r.places ?? []).map(toNearby);
  });
}
