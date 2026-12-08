import "server-only";
import { createHash } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";

const MAX_MEM = 500;
const mem = new Map<string, { value: unknown; expires: number }>();
const inflight = new Map<string, Promise<unknown>>();

export function cacheKey(kind: string, parts: unknown): string {
  return `${kind}:${createHash("sha1").update(JSON.stringify(parts)).digest("hex")}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

/** Counts external API calls and cache hits per SKU per day (Admin shows these). */
export async function recordUsage(sku: string, hit: boolean) {
  try {
    const db = await getDb();
    await db
      .insert(schema.apiUsage)
      .values({ day: today(), sku, calls: hit ? 0 : 1, cacheHits: hit ? 1 : 0 })
      .onConflictDoUpdate({
        target: [schema.apiUsage.day, schema.apiUsage.sku],
        set: hit
          ? { cacheHits: sql`${schema.apiUsage.cacheHits} + 1` }
          : { calls: sql`${schema.apiUsage.calls} + 1` },
      });
  } catch (e) {
    console.error("usage record failed", e);
  }
}

/**
 * Memory LRU → Postgres → fetcher, with in-flight de-duplication.
 * `sku` is only recorded for real external calls (and hits, for the hit-rate stat).
 */
export async function cached<T>(
  kind: string,
  parts: unknown,
  ttlSec: number,
  sku: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const key = cacheKey(kind, parts);
  const now = Date.now();

  const m = mem.get(key);
  if (m && m.expires > now) {
    mem.delete(key);
    mem.set(key, m); // refresh LRU position
    void recordUsage(sku, true);
    return m.value as T;
  }

  const running = inflight.get(key);
  if (running) return running as Promise<T>;

  const p = (async () => {
    const db = await getDb();
    const [row] = await db
      .select()
      .from(schema.geoCache)
      .where(and(eq(schema.geoCache.key, key), gt(schema.geoCache.expiresAt, new Date())));
    if (row) {
      remember(key, row.payload, row.expiresAt.getTime());
      void recordUsage(sku, true);
      return row.payload as T;
    }
    const value = await fetcher();
    const expiresAt = new Date(Date.now() + ttlSec * 1000);
    await db
      .insert(schema.geoCache)
      .values({ key, kind, payload: value as object, expiresAt })
      .onConflictDoUpdate({ target: schema.geoCache.key, set: { payload: value as object, expiresAt } });
    remember(key, value, expiresAt.getTime());
    void recordUsage(sku, false);
    return value;
  })().finally(() => inflight.delete(key));

  inflight.set(key, p);
  return p;
}

function remember(key: string, value: unknown, expires: number) {
  mem.set(key, { value, expires });
  if (mem.size > MAX_MEM) mem.delete(mem.keys().next().value!);
}

/** Housekeeping: drop expired rows (called opportunistically). */
export async function purgeExpired() {
  const db = await getDb();
  await db.delete(schema.geoCache).where(lt(schema.geoCache.expiresAt, new Date()));
}
