import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";

/** Ensures the built-in "admin" account row exists (its password comes from env). */
export async function ensureAdmin() {
  const db = await getDb();
  const [admin] = await db.select().from(schema.users).where(eq(schema.users.username, "admin"));
  if (admin) return admin;
  const [created] = await db
    .insert(schema.users)
    .values({ username: "admin", name: "Admin", role: "admin", passwordHash: null })
    .onConflictDoNothing()
    .returning();
  return created ?? (await db.select().from(schema.users).where(eq(schema.users.username, "admin")))[0];
}
