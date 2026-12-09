import "server-only";
// Background tracking from a phone app (OwnTracks, HTTP mode). Each person gets a
// long random token; only its sha256 is stored, and making a new one revokes the old.

import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { safeEqual } from "@/lib/auth/password";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createTrackingToken(user: User) {
  const token = randomBytes(24).toString("base64url");
  const db = await getDb();
  await db.update(schema.users).set({ trackingTokenHash: sha(token) }).where(eq(schema.users.id, user.id));
  return token;
}

export async function revokeTrackingToken(user: User) {
  const db = await getDb();
  await db.update(schema.users).set({ trackingTokenHash: null }).where(eq(schema.users.id, user.id));
}

/** The user behind an `Authorization: Basic username:token` header, or null. */
export async function userFromBasicAuth(header: string | null): Promise<User | null> {
  if (!header?.toLowerCase().startsWith("basic ")) return null;
  const raw = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
  const i = raw.indexOf(":");
  if (i < 1) return null;
  const username = raw.slice(0, i).trim().toLowerCase();
  const token = raw.slice(i + 1);
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.username, username));
  if (!u || u.disabled || !u.trackingTokenHash) return null;
  return safeEqual(sha(token), u.trackingTokenHash) ? u : null;
}
