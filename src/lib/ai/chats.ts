import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { HttpError } from "@/lib/auth/session";

const iso = (d: Date) => d.toISOString();

export async function listChats(userId: number) {
  const db = await getDb();
  const rows = await db
    .select({ id: schema.aiChats.id, title: schema.aiChats.title, updatedAt: schema.aiChats.updatedAt })
    .from(schema.aiChats)
    .where(eq(schema.aiChats.userId, userId))
    .orderBy(desc(schema.aiChats.updatedAt))
    .limit(100);
  return rows.map((r) => ({ ...r, updatedAt: iso(r.updatedAt) }));
}

export async function getChat(userId: number, id: number) {
  const db = await getDb();
  const [row] = await db.select().from(schema.aiChats).where(and(eq(schema.aiChats.id, id), eq(schema.aiChats.userId, userId)));
  if (!row) throw new HttpError(404, "Chat not found");
  return { id: row.id, title: row.title, messages: row.messages, updatedAt: iso(row.updatedAt) };
}

export async function createChat(userId: number, title: string, messages: unknown[]) {
  const db = await getDb();
  const [row] = await db.insert(schema.aiChats).values({ userId, title, messages }).returning({ id: schema.aiChats.id });
  return row.id;
}

export async function saveChat(userId: number, id: number, patch: { title?: string; messages?: unknown[] }) {
  const db = await getDb();
  const [row] = await db
    .update(schema.aiChats)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(schema.aiChats.id, id), eq(schema.aiChats.userId, userId)))
    .returning({ id: schema.aiChats.id });
  if (!row) throw new HttpError(404, "Chat not found");
}

export async function deleteChat(userId: number, id: number) {
  const db = await getDb();
  await db.delete(schema.aiChats).where(and(eq(schema.aiChats.id, id), eq(schema.aiChats.userId, userId)));
}
