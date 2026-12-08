import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { HttpError } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { getSetting } from "@/lib/settings";

export const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5" } as const;
export type ModelChoice = keyof typeof MODELS;
export const MODEL_LABEL: Record<string, string> = { "claude-haiku-5-5": "Haiku 5.5", "claude-sonnet-5-5": "Sonnet 5.5" };

/** USD per million tokens. Haiku's rate is the ≤100K-token prompt card (our prompts are far smaller). */
const PRICE: Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};
const WEB_SEARCH_USD = 0.01; // $10 per 1,000 searches

let client: Anthropic | null | undefined;
export function getClient(): Anthropic | null {
  if (client === undefined) client = env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }) : null;
  return client;
}
export const hasAi = () => !!env.ANTHROPIC_API_KEY;

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; searches: number };
export const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0 });

export function addUsage(u: Usage, m: Anthropic.Message["usage"]) {
  u.input += m.input_tokens ?? 0;
  u.output += m.output_tokens ?? 0;
  u.cacheRead += m.cache_read_input_tokens ?? 0;
  u.cacheWrite += m.cache_creation_input_tokens ?? 0;
  u.searches += m.server_tool_use?.web_search_requests ?? 0;
}

export function costUsd(model: string, u: Usage, discount = 1) {
  const p = PRICE[model] ?? PRICE["claude-sonnet-5-5"];
  return ((u.input * p.in + u.output * p.out + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite) / 1e6) * discount + u.searches * WEB_SEARCH_USD;
}

export const istDayKey = (ms = Date.now()) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);

export async function recordAiUsage(userId: number, model: string, u: Usage, discount = 1) {
  const db = await getDb();
  const t = schema.aiUsage;
  const micro = Math.round(costUsd(model, u, discount) * 1e6);
  const input = u.input + u.cacheWrite;
  await db
    .insert(t)
    .values({ userId, day: istDayKey(), model, inputTokens: input, outputTokens: u.output, cacheReadTokens: u.cacheRead, costMicroUsd: micro })
    .onConflictDoUpdate({
      target: [t.userId, t.day, t.model],
      set: {
        inputTokens: sql`${t.inputTokens} + ${input}`,
        outputTokens: sql`${t.outputTokens} + ${u.output}`,
        cacheReadTokens: sql`${t.cacheReadTokens} + ${u.cacheRead}`,
        costMicroUsd: sql`${t.costMicroUsd} + ${micro}`,
      },
    });
}

export async function spentTodayUsd(userId: number) {
  const db = await getDb();
  const rows = await db
    .select({ c: schema.aiUsage.costMicroUsd })
    .from(schema.aiUsage)
    .where(and(eq(schema.aiUsage.userId, userId), eq(schema.aiUsage.day, istDayKey())));
  return rows.reduce((t, r) => t + r.c, 0) / 1e6;
}

/** Throws unless AI is configured, enabled and the user is under today's cap. */
export async function assertBudget(user: User) {
  if (!hasAi()) throw new HttpError(503, "AI isn't configured (ANTHROPIC_API_KEY is not set)");
  const cap = await getSetting("ai_daily_cap_usd");
  if (cap <= 0) throw new HttpError(403, "The AI co-pilot is turned off in Admin → Settings");
  const spent = await spentTodayUsd(user.id);
  if (spent >= cap) throw new HttpError(429, `You've used today's AI allowance (US$ ${cap.toFixed(2)}). It resets at midnight IST.`);
  return { cap, spent };
}

export async function chosenModel(choice?: ModelChoice | null): Promise<string> {
  if (choice && MODELS[choice]) return MODELS[choice];
  const m = await getSetting("ai_model");
  return (Object.values(MODELS) as string[]).includes(m) ? m : MODELS.haiku;
}

export async function chosenEffort(): Promise<"low" | "medium" | "high"> {
  const e = await getSetting("ai_effort");
  return e === "low" || e === "high" ? e : "medium";
}

const LOCATION = { type: "approximate", country: "IN", timezone: "Asia/Kolkata" } as const;

/** Web search tool version supported by the model (Haiku keeps the basic variant). */
export const webSearchTool = (model: string, maxUses: number) =>
  model === MODELS.haiku
    ? ({ type: "web_search_20250305", name: "web_search", max_uses: maxUses, user_location: LOCATION } as const)
    : ({ type: "web_search_20260209", name: "web_search", max_uses: maxUses, user_location: LOCATION } as const);

/** All text blocks of a message, joined. */
export const textOf = (m: Anthropic.Message) =>
  m.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
