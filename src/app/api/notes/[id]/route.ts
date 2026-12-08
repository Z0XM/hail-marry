import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";

const patch = z.object({
  body: z.string().trim().min(1).max(5000).optional(),
  visibility: z.enum(["private", "crew", "public"]).optional(),
  pinned: z.boolean().optional(),
});

async function load(ctx: RouteContext<"/api/notes/[id]">) {
  const db = await getDb();
  const [note] = await db
    .select()
    .from(schema.userNotes)
    .where(eq(schema.userNotes.id, Number((await ctx.params).id)));
  if (!note) throw new HttpError(404, "Note not found");
  return { db, note };
}

export const PATCH = handler(async (req: NextRequest, ctx: RouteContext<"/api/notes/[id]">) => {
  const user = await requireUser();
  const { db, note } = await load(ctx);
  const data = patch.parse(await req.json());
  // Only the author edits text/visibility; anyone in the crew can pin crew/public notes.
  const onlyPin = Object.keys(data).every((k) => k === "pinned");
  if (note.authorId !== user.id && !(onlyPin && note.visibility !== "private")) {
    throw new HttpError(403, "Only the author can edit this note");
  }
  await db
    .update(schema.userNotes)
    .set({ ...data, ...(onlyPin ? {} : { updatedAt: new Date() }) })
    .where(eq(schema.userNotes.id, note.id));
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (_req: NextRequest, ctx: RouteContext<"/api/notes/[id]">) => {
  const user = await requireUser();
  const { db, note } = await load(ctx);
  if (note.authorId !== user.id && user.role !== "admin") throw new HttpError(403, "Only the author can delete this note");
  await db.delete(schema.userNotes).where(eq(schema.userNotes.id, note.id));
  return NextResponse.json({ ok: true });
});
