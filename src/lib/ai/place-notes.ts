import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { PlaceNote, User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { getSetting, setSetting } from "@/lib/settings";
import { addUsage, assertBudget, chosenEffort, chosenModel, emptyUsage, getClient, recordAiUsage, textOf, webSearchTool } from "./client";
import { placeNoteSchema, STALE_DAYS, type PlaceNoteData, type PlaceNoteDTO } from "./place-notes-types";

export type NoteTarget = { placeKey: string; name: string; address?: string | null; lat: number; lng: number; placeId?: string | null; arriveAt?: number | null };

const SYSTEM = `You write short, practical visitor notes for places on an Indian road trip.
Use web search to check current facts (timings, ticket prices, closed days, parking). Prefer official sources (ASI, state tourism, the venue's own site) and recent ones.
If something can't be verified, use null rather than guessing. Prices in rupees, e.g. "₹50". Keep every string brief (one line); tips and warnings at most 5 items each.
If the planned visit time is given, add a warning when the place is closed or about to close then (e.g. "Closed on Mondays — you arrive on a Monday").
Reply with ONLY one JSON object (no prose, no code fences) with exactly these keys:
{"summary": string (what it is, why go; 1-2 sentences), "suggested_duration_min": number|null,
 "timings": {"hours": string|null, "closed_days": string[], "best_time": string|null, "last_entry": string|null},
 "tickets": {"indian_adult": string|null, "child": string|null, "foreigner": string|null, "camera": string|null, "how_to_buy": string|null, "advance_booking": boolean|null},
 "parking": {"available": boolean|null, "details": string|null, "cost": string|null, "tips": string|null},
 "tips": string[], "warnings": string[], "sources": [{"title": string, "url": string}]}`;

const WD = (ms: number) => new Date(ms + 330 * 60_000).toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });

function userPrompt(t: NoteTarget) {
  return [
    `Place: ${t.name}`,
    t.address && `Address: ${t.address}`,
    `Coordinates: ${t.lat.toFixed(5)}, ${t.lng.toFixed(5)}`,
    t.placeId && `Google place ID: ${t.placeId}`,
    t.arriveAt && `Planned visit: ${WD(t.arriveAt)} IST`,
  ]
    .filter(Boolean)
    .join("\n");
}

function requestParams(model: string, effort: "low" | "medium" | "high", t: NoteTarget) {
  return {
    model,
    max_tokens: 6000,
    system: [{ type: "text" as const, text: SYSTEM, cache_control: { type: "ephemeral" as const } }],
    tools: [webSearchTool(model, 4)],
    output_config: { effort },
    messages: [{ role: "user" as const, content: userPrompt(t) }],
  };
}

/** Pull the JSON object out of the reply (web-search citations can split it across text blocks). */
export function parseNote(text: string, msg?: Anthropic.Message): PlaceNoteData {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new HttpError(502, "The AI didn't return notes — try again");
  const data = placeNoteSchema.parse(JSON.parse(text.slice(a, b + 1)));
  // Add any cited pages the model didn't list itself.
  const cited = new Map<string, string>();
  for (const block of msg?.content ?? []) {
    if (block.type === "text") for (const c of block.citations ?? []) if ("url" in c && c.url) cited.set(c.url, ("title" in c && c.title) || c.url);
  }
  for (const [url, title] of cited) if (!data.sources.some((s) => s.url === url)) data.sources.push({ title, url });
  data.sources = data.sources.slice(0, 8);
  return data;
}

export function toNoteDTO(n: PlaceNote): PlaceNoteDTO {
  return {
    placeKey: n.placeKey,
    name: n.name,
    data: n.data as PlaceNoteData,
    model: n.model,
    createdAt: n.createdAt.toISOString(),
    stale: Date.now() - n.createdAt.getTime() > STALE_DAYS * 86_400_000,
  };
}

export async function getNotes(keys: string[]) {
  if (!keys.length) return [];
  const db = await getDb();
  const rows = await db.select().from(schema.placeNotes).where(inArray(schema.placeNotes.placeKey, keys.slice(0, 200)));
  return rows.map(toNoteDTO);
}

async function save(t: NoteTarget, data: PlaceNoteData, model: string, userId: number | null) {
  const db = await getDb();
  const values = { placeKey: t.placeKey, name: t.name, data, model, createdBy: userId, createdAt: new Date() };
  const [row] = await db.insert(schema.placeNotes).values(values).onConflictDoUpdate({ target: schema.placeNotes.placeKey, set: values }).returning();
  return toNoteDTO(row);
}

/** Generate (or regenerate) one place's notes now. */
export async function generateNote(user: User, t: NoteTarget) {
  await assertBudget(user);
  const client = getClient()!;
  const [model, effort] = await Promise.all([chosenModel(), chosenEffort()]);
  const usage = emptyUsage();
  const params = requestParams(model, effort, t);
  let messages: Anthropic.MessageParam[] = params.messages;
  let msg: Anthropic.Message;
  try {
    // Server-side web search can pause a long turn; resume it a couple of times.
    for (let i = 0; ; i++) {
      msg = await client.messages.create({ ...params, messages });
      addUsage(usage, msg.usage);
      if (msg.stop_reason !== "pause_turn" || i >= 2) break;
      messages = [...messages, { role: "assistant", content: msg.content }];
    }
  } finally {
    await recordAiUsage(user.id, model, usage);
  }
  if (msg.stop_reason === "refusal") throw new HttpError(422, "The AI declined to write notes for this place");
  return save(t, parseNote(textOf(msg), msg), model, user.id);
}

// ---------------------------------------------------------------- Bulk (Message Batches, 50% cheaper)

export async function startBulk(user: User, targets: NoteTarget[]) {
  await assertBudget(user);
  const running = await getSetting("ai_notes_batch");
  if (running) throw new HttpError(409, "A bulk run is already in progress");
  const db = await getDb();
  const have = new Set((await db.select({ k: schema.placeNotes.placeKey }).from(schema.placeNotes).where(inArray(schema.placeNotes.placeKey, targets.map((t) => t.placeKey)))).map((r) => r.k));
  const missing = [...new Map(targets.filter((t) => !have.has(t.placeKey)).map((t) => [t.placeKey, t])).values()].slice(0, 100);
  if (!missing.length) return { started: false, count: 0 };
  const [model, effort] = await Promise.all([chosenModel(), chosenEffort()]);
  const batch = await getClient()!.messages.batches.create({
    requests: missing.map((t, i) => ({ custom_id: `n${i}`, params: requestParams(model, effort, t) })),
  });
  await setSetting("ai_notes_batch", { id: batch.id, startedAt: new Date().toISOString(), keys: missing.map((t) => JSON.stringify({ ...t, by: user.id, model })) });
  return { started: true, count: missing.length };
}

/** Check the running batch; when it has ended, store every note it produced. */
export async function pollBulk() {
  const running = await getSetting("ai_notes_batch");
  if (!running) return { running: false as const };
  const client = getClient();
  if (!client) return { running: false as const };
  const batch = await client.messages.batches.retrieve(running.id);
  const counts = batch.request_counts;
  if (batch.processing_status !== "ended") return { running: true as const, startedAt: running.startedAt, total: running.keys.length, done: counts.succeeded + counts.errored + counts.expired + counts.canceled };
  let saved = 0;
  let failed = 0;
  const targets = running.keys.map((k) => JSON.parse(k) as NoteTarget & { by: number; model: string });
  const usage = new Map<string, ReturnType<typeof emptyUsage>>();
  for await (const r of await client.messages.batches.results(running.id)) {
    const t = targets[Number(r.custom_id.slice(1))];
    if (!t) continue;
    if (r.result.type !== "succeeded") {
      failed++;
      continue;
    }
    const msg = r.result.message;
    const u = usage.get(`${t.by}:${t.model}`) ?? emptyUsage();
    addUsage(u, msg.usage);
    usage.set(`${t.by}:${t.model}`, u);
    try {
      await save(t, parseNote(textOf(msg), msg), t.model, t.by);
      saved++;
    } catch {
      failed++;
    }
  }
  for (const [k, u] of usage) {
    const [by, model] = [Number(k.split(":")[0]), k.split(":").slice(1).join(":")];
    await recordAiUsage(by, model, u, 0.5).catch(() => {});
  }
  await setSetting("ai_notes_batch", null);
  return { running: false as const, finished: { saved, failed } };
}

export async function deleteNote(placeKey: string) {
  const db = await getDb();
  await db.delete(schema.placeNotes).where(eq(schema.placeNotes.placeKey, placeKey));
}
