import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { getCurrentUser, publicUser, requireUser } from "@/lib/auth/session";
import { sharingChanged } from "@/lib/live/hub";

export const GET = handler(async () => {
  const user = await getCurrentUser();
  return NextResponse.json({ user: user ? publicUser(user) : null });
});

const patch = z.object({
  sharing: z.enum(["on", "paused", "fuzzed"]).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  name: z.string().trim().min(1).max(40).optional(),
});

/** Members can change their own sharing mode, colour and display name. */
export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const data = patch.parse(await req.json());
  const db = await getDb();
  const [updated] = await db
    .update(schema.users)
    .set(data)
    .where(eq(schema.users.id, user.id))
    .returning();
  if (data.sharing || data.name || data.color) sharingChanged();
  return NextResponse.json({ user: publicUser(updated) });
});
