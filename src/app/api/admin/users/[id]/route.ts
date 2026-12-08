import { eq, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { hashPassword, humanPassword } from "@/lib/auth/password";
import { HttpError, publicUser, requireAdmin } from "@/lib/auth/session";

const patch = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  role: z.enum(["admin", "member"]).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  disabled: z.boolean().optional(),
  resetPassword: z.boolean().optional(),
});

async function target(ctx: RouteContext<"/api/admin/users/[id]">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) throw new HttpError(400, "Bad id");
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id));
  if (!user) throw new HttpError(404, "User not found");
  return { db, user };
}

export const PATCH = handler(async (req: NextRequest, ctx: RouteContext<"/api/admin/users/[id]">) => {
  await requireAdmin();
  const { db, user } = await target(ctx);
  const { resetPassword, ...data } = patch.parse(await req.json());
  if (user.username === "admin" && (data.role === "member" || data.disabled || resetPassword)) {
    throw new HttpError(400, "The built-in admin is managed via ADMIN_PASSWORD");
  }
  let password: string | undefined;
  const set: Record<string, unknown> = { ...data };
  if (resetPassword) {
    password = humanPassword();
    set.passwordHash = await hashPassword(password);
  }
  if (resetPassword || data.disabled) {
    // Log the user out everywhere.
    set.sessionVersion = sql`${schema.users.sessionVersion} + 1`;
  }
  const [updated] = await db
    .update(schema.users)
    .set(set as Partial<typeof schema.users.$inferInsert>)
    .where(eq(schema.users.id, user.id))
    .returning();
  return NextResponse.json({ user: publicUser(updated), password });
});

export const DELETE = handler(async (_req: NextRequest, ctx: RouteContext<"/api/admin/users/[id]">) => {
  await requireAdmin();
  const { db, user } = await target(ctx);
  if (user.username === "admin") throw new HttpError(400, "Cannot delete the built-in admin");
  await db.delete(schema.users).where(eq(schema.users.id, user.id));
  return NextResponse.json({ ok: true });
});
