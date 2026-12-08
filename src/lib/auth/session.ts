import "server-only";
import { eq } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { env } from "@/lib/env";

export const SESSION_COOKIE = "tc_session";
const MAX_AGE = 60 * 60 * 24 * 60; // 60 days — friends stay logged in for the whole trip
const key = new TextEncoder().encode(env.SESSION_SECRET);

type Payload = { uid: number; v: number };

export async function createSession(user: Pick<User, "id" | "sessionVersion">) {
  const token = await new SignJWT({ uid: user.id, v: user.sessionVersion } satisfies Payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** The logged-in user, or null for public visitors. */
export async function getCurrentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify<Payload>(token, key);
    const db = await getDb();
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, payload.uid));
    if (!user || user.disabled || user.sessionVersion !== payload.v) return null;
    return user;
  } catch {
    return null;
  }
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Login required");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "admin") throw new HttpError(403, "Admin only");
  return user;
}

/** Safe subset of a user for sending to the browser. */
export function publicUser(u: User) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    color: u.color,
    sharing: u.sharing,
    disabled: u.disabled,
    lastSeenAt: u.lastSeenAt,
  };
}
export type PublicUser = ReturnType<typeof publicUser>;
