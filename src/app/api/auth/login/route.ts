import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { ensureAdmin } from "@/lib/auth/bootstrap";
import { safeEqual, verifyPassword } from "@/lib/auth/password";
import { createSession, HttpError, publicUser } from "@/lib/auth/session";
import { env } from "@/lib/env";

const body = z.object({
  username: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

// Tiny in-memory brute-force guard (single instance app).
const failures = new Map<string, { count: number; until: number }>();
function ipOf(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

export const POST = handler(async (req: NextRequest) => {
  const ip = ipOf(req);
  const f = failures.get(ip);
  if (f && f.count >= 8 && f.until > Date.now()) {
    throw new HttpError(429, "Too many attempts. Try again in a minute.");
  }
  const { username, password } = body.parse(await req.json());
  const db = await getDb();
  if (username === "admin") await ensureAdmin();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.username, username));

  let ok = false;
  if (user && !user.disabled) {
    ok =
      user.role === "admin" && user.username === "admin"
        ? safeEqual(password, env.ADMIN_PASSWORD)
        : !!user.passwordHash && (await verifyPassword(password, user.passwordHash));
  }
  if (!ok || !user) {
    const cur = failures.get(ip);
    failures.set(ip, {
      count: (cur && cur.until > Date.now() ? cur.count : 0) + 1,
      until: Date.now() + 60_000,
    });
    throw new HttpError(401, "Wrong username or password");
  }
  failures.delete(ip);
  await createSession(user);
  await db.update(schema.users).set({ lastSeenAt: new Date() }).where(eq(schema.users.id, user.id));
  return NextResponse.json({ user: publicUser(user) });
});
