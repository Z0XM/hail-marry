import "server-only";
// Google Maps links pasted into search: a single place, or a public saved list ("label group").
// Short links are expanded by following redirects, only ever to Google Maps hosts.

import { autocomplete, placeDetails, reverseGeocode } from "./google";
import { cached } from "./cache";
import type { Bounds, LatLng, PlaceSummary } from "./types";

const DAY = 86400;
const UA = "Mozilla/5.0 (compatible; HailMarry/1.0)";

const SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const MAPS_HOST = /^(www\.|maps\.)?google\.(com|co\.in)$/;

export class LinkError extends Error {}

function allowed(u: URL) {
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (SHORT_HOSTS.has(u.hostname)) return true;
  return MAPS_HOST.test(u.hostname) && (u.hostname.startsWith("maps.") || u.pathname.startsWith("/maps"));
}

export function looksLikeMapsLink(s: string) {
  try {
    return allowed(new URL(s.trim()));
  } catch {
    return false;
  }
}

/** Follow short-link redirects (max 5 hops), refusing to leave Google Maps. */
async function expand(raw: string): Promise<string> {
  let u = new URL(raw.trim());
  if (!allowed(u)) throw new LinkError("Only Google Maps links are supported");
  if (!SHORT_HOSTS.has(u.hostname)) return u.toString();
  return cached("link", u.toString(), 30 * DAY, "link.expand", async () => {
    for (let hop = 0; hop < 5; hop++) {
      if (!SHORT_HOSTS.has(u.hostname)) return u.toString();
      const res = await fetch(u, { redirect: "manual", headers: { "user-agent": UA }, cache: "no-store", signal: AbortSignal.timeout(8000) });
      const loc = res.headers.get("location");
      if (!loc) throw new LinkError("That short link didn't lead anywhere — is it public?");
      const next = new URL(loc, u);
      // Consent interstitials carry the real target in ?continue=
      const cont = next.hostname === "consent.google.com" ? next.searchParams.get("continue") : null;
      u = cont ? new URL(cont) : next;
      if (!allowed(u)) throw new LinkError("That link doesn't point to Google Maps");
    }
    throw new LinkError("Too many redirects");
  });
}

export type ParsedLink =
  | { kind: "list"; listId: string }
  | { kind: "place"; placeId: string | null; name: string | null; coords: LatLng | null };

const COORDS = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/;

export function parseMapsUrl(href: string): ParsedLink {
  const u = new URL(href);
  const path = decodeURIComponent(u.pathname);
  const full = decodeURIComponent(u.toString());

  // Saved lists: /maps/placelists/list/<id>  or  data=…!11m…!2s<id>!3e3
  const pl = path.match(/\/maps\/placelists\/list\/([\w-]+)/);
  if (pl) return { kind: "list", listId: pl[1] };
  const dl = full.match(/!11m\d+!2s([\w-]{10,})/);
  if (dl) return { kind: "list", listId: dl[1] };

  const q = u.searchParams;
  const placeId = q.get("query_place_id") ?? q.get("place_id") ?? full.match(/place_id:([\w-]{10,})/)?.[1] ?? null;

  let coords: LatLng | null = null;
  const pin = full.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/); // the place's own pin, not the viewport
  if (pin) coords = { lat: Number(pin[1]), lng: Number(pin[2]) };
  for (const key of ["q", "query", "ll", "destination", "center"]) {
    const m = !coords && q.get(key)?.match(COORDS);
    if (m) coords = { lat: Number(m[1]), lng: Number(m[2]) };
  }
  const placeAt = path.match(/\/maps\/(?:place|search)\/[^/]*\/@(-?\d+\.\d+),(-?\d+\.\d+)/) ?? path.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (!coords && placeAt) coords = { lat: Number(placeAt[1]), lng: Number(placeAt[2]) };

  let name = path.match(/\/maps\/(?:place|search)\/([^/@]+)/)?.[1]?.replace(/\+/g, " ") ?? null;
  for (const key of ["q", "query"]) {
    const v = q.get(key);
    if (!name && v && !COORDS.test(v)) name = v;
  }
  if (name && COORDS.test(name)) name = null;
  return { kind: "place", placeId, name: name?.trim() || null, coords };
}

export async function resolvePlace(p: Extract<ParsedLink, { kind: "place" }>, bounds: Bounds): Promise<PlaceSummary> {
  if (p.placeId) {
    try {
      return await placeDetails(p.placeId);
    } catch {
      // fall through to coordinates
    }
  }
  if (p.coords) {
    const g = await reverseGeocode(p.coords);
    return { ...g, name: p.name ?? g.name, lat: p.coords.lat, lng: p.coords.lng };
  }
  if (p.name) {
    const [first] = await autocomplete(p.name, bounds);
    if (first) return placeDetails(first.placeId);
  }
  throw new LinkError("Couldn't find a place in that link");
}

export type ListPlace = { name: string; address: string | null; lat: number; lng: number };

/** Find the first [null, null, lat, lng] tuple anywhere inside a nested array. */
function findCoords(x: unknown, depth = 0): LatLng | null {
  if (!Array.isArray(x) || depth > 6) return null;
  if (x.length >= 4 && x[0] == null && x[1] == null && typeof x[2] === "number" && typeof x[3] === "number" && Math.abs(x[2]) <= 90 && Math.abs(x[3]) <= 180) {
    return { lat: x[2], lng: x[3] };
  }
  for (const y of x) {
    const c = findCoords(y, depth + 1);
    if (c) return c;
  }
  return null;
}

const isText = (v: unknown): v is string => typeof v === "string" && v.length > 1 && v.length < 200 && !/^(https?:|\/g\/|0x)/.test(v);

/** Entries of the list: the biggest array whose items each carry coordinates. */
function findEntries(x: unknown, depth = 0): unknown[] {
  if (!Array.isArray(x) || depth > 5) return [];
  let best: unknown[] = [];
  const withCoords = x.filter((e) => Array.isArray(e) && findCoords(e));
  if (withCoords.length >= 1 && withCoords.length >= x.length / 2) best = withCoords;
  for (const y of x) {
    const inner = findEntries(y, depth + 1);
    if (inner.length > best.length) best = inner;
  }
  return best;
}

export function parseListResponse(text: string): { title: string | null; places: ListPlace[] } {
  const json = JSON.parse(text.replace(/^\)\]\}'\s*/, ""));
  const meta = Array.isArray(json) ? json[0] : null;
  const entries = findEntries(meta ?? json);
  const places: ListPlace[] = [];
  for (const e of entries as unknown[][]) {
    const c = findCoords(e);
    if (!c) continue;
    // Known shape: [ ?, [ …, address(4), [null,null,lat,lng](5), … ], "Name", "note", … ]
    const info = Array.isArray(e[1]) ? (e[1] as unknown[]) : [];
    const name = isText(e[2]) ? e[2] : (e.find(isText) as string | undefined) ?? `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`;
    const address = isText(info[4]) ? (info[4] as string) : isText(info[2]) ? (info[2] as string) : null;
    places.push({ name, address, ...c });
  }
  const title = Array.isArray(meta) ? ((meta.find((v: unknown, i: number) => i >= 2 && isText(v)) as string | undefined) ?? null) : null;
  return { title, places };
}

/** Public saved list → places. Uses the same endpoint the Maps web app uses (unofficial). */
export async function fetchList(listId: string) {
  return cached("list", listId, 6 * 3600, "link.list", async () => {
    const pb = `!1m4!1s${listId}!2e1!3m1!1e1!2e2!3e2!4i500!16b1`;
    const url = `https://www.google.com/maps/preview/entitylist/getlist?authuser=0&hl=en&gl=in&pb=${encodeURIComponent(pb)}`;
    const res = await fetch(url, { headers: { "user-agent": UA }, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new LinkError(`Google returned ${res.status} for that list`);
    const out = parseListResponse(await res.text());
    if (!out.places.length) throw new LinkError("No places found — make sure the list is shared publicly (Share → link)");
    return out;
  });
}

export async function resolveLink(raw: string) {
  const href = await expand(raw);
  return { href, parsed: parseMapsUrl(href) };
}
