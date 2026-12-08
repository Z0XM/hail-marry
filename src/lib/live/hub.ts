import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { haversineMeters } from "@/lib/geo/polyline";
import { getSetting } from "@/lib/settings";
import { getActiveTrip, loadStops } from "@/lib/trip/service";
import type { LiveMember, LiveSnapshot, LiveStatus } from "./types";

export type Fix = {
  lat: number;
  lng: number;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  battery: number | null;
  charging: boolean | null;
  at: number;
};

const OFFLINE_MS = 10 * 60_000;
const MIN_INTERVAL_MS = 5_000;
const DRIVING_MS = 2.5; // m/s ≈ 9 km/h
const AT_STOP_M = 300;

type Hub = {
  latest: Map<number, Fix>;
  lastStored: Map<number, Fix>;
  lastSeenWrite: Map<number, number>;
  listeners: Set<() => void>;
  loaded: Promise<void> | null;
};

// One hub per server process (survives dev hot reloads).
const g = globalThis as unknown as { __hmLive?: Hub };
const hub: Hub = (g.__hmLive ??= { latest: new Map(), lastStored: new Map(), lastSeenWrite: new Map(), listeners: new Set(), loaded: null });

async function ensureLoaded() {
  hub.loaded ??= (async () => {
    const db = await getDb();
    const rows = await db.execute<{ user_id: number; lat: number; lng: number; accuracy: number | null; speed: number | null; heading: number | null; battery: number | null; recorded_at: string | Date }>(
      sql`SELECT DISTINCT ON (user_id) user_id, lat, lng, accuracy, speed, heading, battery, recorded_at FROM locations ORDER BY user_id, recorded_at DESC`,
    );
    const list = (Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows) as {
      user_id: number;
      lat: number;
      lng: number;
      accuracy: number | null;
      speed: number | null;
      heading: number | null;
      battery: number | null;
      recorded_at: string | Date;
    }[];
    for (const r of list) {
      const fix: Fix = { lat: r.lat, lng: r.lng, accuracy: r.accuracy, speed: r.speed, heading: r.heading, battery: r.battery, charging: null, at: new Date(r.recorded_at).getTime() };
      if (!hub.latest.has(r.user_id)) hub.latest.set(r.user_id, fix);
      hub.lastStored.set(r.user_id, fix);
    }
  })().catch((e) => {
    hub.loaded = null;
    throw e;
  });
  return hub.loaded;
}

let notifyTimer: ReturnType<typeof setTimeout> | null = null;
function notify() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    for (const l of hub.listeners) l();
  }, 500);
}

export function subscribe(fn: () => void) {
  hub.listeners.add(fn);
  return () => hub.listeners.delete(fn);
}

/** Store a position from a member's phone. The live map gets every fix; the DB keeps a thinned track. */
export async function recordFix(user: User, fix: Fix): Promise<{ stored: boolean; paused?: boolean; throttled?: boolean }> {
  await ensureLoaded();
  if (user.sharing === "paused") return { stored: false, paused: true };
  const prev = hub.latest.get(user.id);
  if (prev && fix.at - prev.at < MIN_INTERVAL_MS) return { stored: false, throttled: true };
  hub.latest.set(user.id, fix);

  const db = await getDb();
  const last = hub.lastStored.get(user.id);
  if (!last || haversineMeters(last, fix) > 25 || fix.at - last.at > 60_000) {
    await db.insert(schema.locations).values({
      userId: user.id,
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      speed: fix.speed,
      heading: fix.heading,
      battery: fix.battery,
      recordedAt: new Date(fix.at),
    });
    hub.lastStored.set(user.id, fix);
  }
  if (fix.at - (hub.lastSeenWrite.get(user.id) ?? 0) > 60_000) {
    hub.lastSeenWrite.set(user.id, fix.at);
    await db.update(schema.users).set({ lastSeenAt: new Date(fix.at) }).where(eq(schema.users.id, user.id));
  }
  notify();
  return { stored: true };
}

/** Privacy: forget a member's live position and their whole stored track. */
export async function clearTrack(userId: number) {
  await ensureLoaded();
  hub.latest.delete(userId);
  hub.lastStored.delete(userId);
  const db = await getDb();
  await db.delete(schema.locations).where(eq(schema.locations.userId, userId));
  notify();
}

/** Sharing mode changed (pause/fuzz): push a fresh snapshot to everyone. */
export const sharingChanged = () => notify();

/** Snap to a ~2 km grid so the public sees the area, not the spot. */
const fuzz = (v: number) => Math.round(v * 50) / 50;

export async function snapshot(viewer: User | null): Promise<LiveSnapshot> {
  await ensureLoaded();
  const db = await getDb();
  const [users, publicLive, trip] = await Promise.all([
    db.select().from(schema.users).where(eq(schema.users.disabled, false)),
    getSetting("live_public"),
    getActiveTrip(db),
  ]);
  const stops = trip ? (await loadStops(db, trip.id)).filter((s) => s.enabled) : [];
  const now = Date.now();
  const crew = !!viewer;

  const members: LiveMember[] = users
    .map((u) => {
      const fix = hub.latest.get(u.id);
      let status: LiveStatus = "never";
      let placeName: string | null = null;
      if (u.sharing === "paused") status = "paused";
      else if (fix) {
        if (now - fix.at > OFFLINE_MS) status = "offline";
        else if ((fix.speed ?? 0) >= DRIVING_MS) status = "driving";
        else {
          const near = stops.map((s) => ({ s, d: haversineMeters(s, fix) })).sort((a, b) => a.d - b.d)[0];
          if (near && near.d < AT_STOP_M) [status, placeName] = ["at_stop", near.s.name];
          else status = "stopped";
        }
      }
      const show = fix && u.sharing !== "paused" && (crew || publicLive);
      const fuzzed = !crew && u.sharing === "fuzzed";
      return {
        userId: u.id,
        name: crew ? u.name : u.name.split(" ")[0],
        color: u.color,
        status: !crew && !publicLive && status !== "paused" ? ("never" as const) : status,
        lat: show ? (fuzzed ? fuzz(fix.lat) : fix.lat) : null,
        lng: show ? (fuzzed ? fuzz(fix.lng) : fix.lng) : null,
        fuzzed,
        accuracy: show && crew ? fix.accuracy : null,
        speed: show && !fuzzed ? fix.speed : null,
        heading: show && !fuzzed ? fix.heading : null,
        battery: show && crew ? fix.battery : null,
        charging: show && crew ? fix.charging : null,
        at: show || crew ? (fix?.at ?? null) : null,
        placeName: fuzzed ? null : placeName,
      };
    })
    // The public only sees people who have actually shared.
    .filter((m) => crew || m.lat != null);
  return { members, now, publicLive };
}

/** Recent track for one member (crew only), newest last. */
export async function track(userId: number, sinceMs: number) {
  const db = await getDb();
  const rows = await db
    .select({ lat: schema.locations.lat, lng: schema.locations.lng, at: schema.locations.recordedAt })
    .from(schema.locations)
    .where(and(eq(schema.locations.userId, userId), sql`${schema.locations.recordedAt} > ${new Date(sinceMs)}`))
    .orderBy(desc(schema.locations.recordedAt))
    .limit(2000);
  return rows.reverse().map((r) => ({ lat: r.lat, lng: r.lng, at: r.at.getTime() }));
}
