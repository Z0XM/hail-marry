import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { TimingSettings } from "@/lib/trip/types";

export const DEFAULT_SETTINGS = {
  /** States the map, search and pins are limited to. */
  region_states: ["Maharashtra", "Gujarat", "Madhya Pradesh", "Rajasthan", "Haryana", "Delhi"] as string[],
  ai_model: "claude-haiku-5-5" as string,
  ai_effort: "medium" as string,
  /** Per-user daily spend cap for the co-pilot, in US dollars (0 = AI off). */
  ai_daily_cap_usd: 0.5 as number,
  /** Running Message Batch for bulk place notes, if any. */
  ai_notes_batch: null as { id: string; startedAt: string; keys: string[] } | null,
  /** Public (logged-out) visitors see live positions. */
  live_public: true as boolean,
  timing: {
    dayStart: "07:30",
    nightStart: "22:00",
    nightEnd: "05:00",
    maxDriveHours: 10,
    minSleepHours: 7,
    trafficAware: false,
  } as TimingSettings,
};
export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export async function getSetting<K extends SettingKey>(key: K): Promise<(typeof DEFAULT_SETTINGS)[K]> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  const def = DEFAULT_SETTINGS[key];
  const v = row?.value as (typeof DEFAULT_SETTINGS)[K] | undefined;
  if (v && typeof def === "object" && !Array.isArray(def)) return { ...(def as object), ...(v as object) } as typeof v; // new fields get defaults
  return v ?? def;
}

export async function setSetting<K extends SettingKey>(key: K, value: (typeof DEFAULT_SETTINGS)[K]) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}
