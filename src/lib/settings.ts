import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";

export const DEFAULT_SETTINGS = {
  /** States the map, search and pins are limited to. */
  region_states: ["Maharashtra", "Gujarat", "Madhya Pradesh", "Rajasthan", "Haryana", "Delhi"] as string[],
  ai_model: "claude-haiku-5-5" as string,
  ai_effort: "medium" as string,
};
export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export async function getSetting<K extends SettingKey>(key: K): Promise<(typeof DEFAULT_SETTINGS)[K]> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  return (row?.value as (typeof DEFAULT_SETTINGS)[K]) ?? DEFAULT_SETTINGS[key];
}

export async function setSetting<K extends SettingKey>(key: K, value: (typeof DEFAULT_SETTINGS)[K]) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}
