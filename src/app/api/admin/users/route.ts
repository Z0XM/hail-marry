import { asc } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { hashPassword, humanPassword } from "@/lib/auth/password";
import { HttpError, publicUser, requireAdmin } from "@/lib/auth/session";

export const GET = handler(async () => {
  await requireAdmin();
  const db = await getDb();
  const rows = await db.select().from(schema.users).orderBy(asc(schema.users.id));
  return NextResponse.json({ users: rows.map(publicUser) });
});

const PALETTE = ["#FF6A00", "#22D3EE", "#A3E635", "#F472B6", "#FACC15", "#818CF8", "#34D399", "#FB7185"];

const create = z.object({
  name: z.string().trim().min(1).max(40),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{2,24}$/, "2–24 chars: letters, numbers, . _ -"),
  role: z.enum(["admin", "member"]).default("member"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

/** Creates a friend account and returns its generated password once. */
export const POST = handler(async (req: NextRequest) => {
  await requireAdmin();
  const data = create.parse(await req.json());
  if (data.username === "admin") throw new HttpError(400, "Username reserved");
  const db = await getDb();
  const password = humanPassword();
  const count = (await db.select({ id: schema.users.id }).from(schema.users)).length;
  const [user] = await db
    .insert(schema.users)
    .values({
      ...data,
      color: data.color ?? PALETTE[count % PALETTE.length],
      passwordHash: await hashPassword(password),
    })
    .onConflictDoNothing()
    .returning();
  if (!user) throw new HttpError(409, "Username already taken");
  return NextResponse.json({ user: publicUser(user), password });
});
