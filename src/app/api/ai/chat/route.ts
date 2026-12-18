import type Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { addUsage, assertBudget, chosenEffort, chosenModel, costUsd, emptyUsage, getClient, recordAiUsage, webSearchTool } from "@/lib/ai/client";
import { tripSnapshot } from "@/lib/ai/snapshot";
import { runTool, TOOL_LABEL, TOOLS, type AiEvent } from "@/lib/ai/tools";
import { getDb } from "@/db";
import { loadTravellers } from "@/lib/trip/crew";
import { computePlan, loadPlanInputs } from "@/lib/trip/plan-server";
import { fmtDateTime } from "@/lib/trip/schedule";

export const dynamic = "force-dynamic";

const SYSTEM = `You are the co-pilot of "Hail Marry", a road-trip planner used by a small group of friends driving in India.
You help plan and run the trip: suggest places, check timings, weather, fuel, and where the crew is.

How to work:
- The user's latest message starts with a <trip> snapshot: stops as [id] with planned times (IST). Refer to stops by name; use ids only in tool calls.
- Use tools for facts (places, weather, ETAs, locations). Use web_search only for things tools and cached place notes can't answer (opening hours, ticket prices, road conditions, events). Check get_trip with a stop_id first: it includes cached place notes.
- add_stop creates a suggestion the crew must accept; update_stop, propose_plan and propose_setup send a preview card the user applies. Never claim a change is applied. Mention the time impact the tool returns.
- Journeys, their start/end/main cities, departure times, the trip name and the car are Trip Setup: change them with propose_setup (preview first, then one card).
- When recommending places, search first so they appear on the map, then add the best one or two only if the user asked you to add.
- Be brief and concrete: short paragraphs or bullets, times like 14:30, distances in km, money in ₹. No filler.
- Indian road sense: avoid night driving on highways where possible, fog on northern highways in Dec–Feb mornings, plan breaks every 2–3 hours.
- If you don't know, say so. Never make up prices, timings or phone numbers.

Planning a day or a city (several stops):
- Work out a realistic order using opening hours and the best time for each place (e.g. palaces in the morning before crowds, lakes/ghats at sunset, markets in the evening). Include lunch (~1 h) and dinner (~1–1.5 h) as meal stops near where you'll be, plus 15–30 min buffers for parking, tickets and city traffic.
- add_stop any places that aren't in the trip yet (searching first so you have a place_id), then use propose_plan: try it with preview_only=true, fix any problems the timetable shows, then make ONE final propose_plan call with preview_only=false.
- In your reply, give the plan day by day with times (arrive–leave, what to do there, why that time), then the one or two assumptions the user should confirm. Don't ask questions you can answer with a sensible assumption; state the assumption instead.
- Never stop after only reading the trip or searching: always finish with a plan or a clear answer.`;

const msgSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) }))
    .min(1)
    .max(60),
  model: z.enum(["haiku", "sonnet"]).optional(),
});

/** Keep the conversation cheap: the last few turns, older replies trimmed. */
function compact(history: { role: "user" | "assistant"; content: string }[]): Anthropic.MessageParam[] {
  let h = history.slice(-12);
  while (h.length && h[0].role !== "user") h = h.slice(1);
  let budget = 24_000;
  const out: Anthropic.MessageParam[] = [];
  for (let i = h.length - 1; i >= 0; i--) {
    const m = h[i];
    const text = i < h.length - 3 && m.content.length > 1500 ? `${m.content.slice(0, 1500)}…` : m.content;
    budget -= text.length;
    if (budget < 0 && i < h.length - 1) break;
    out.unshift({ role: m.role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  if (history.length > out.length) out[0] = { role: "user", content: `(Earlier conversation omitted.)\n\n${out[0].content as string}` };
  return out;
}

const MAX_STEPS = 16;

export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const body = msgSchema.parse(await req.json());
  const { cap, spent } = await assertBudget(user);
  const client = getClient()!;
  const [model, effort] = await Promise.all([chosenModel(body.model ?? null), chosenEffort()]);

  const enc = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      closed = true; // the browser went away; stop writing
    },
    async start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const emit = (e: AiEvent) => send(`data: ${JSON.stringify(e)}\n\n`);
      // Keep the connection alive while tools and web searches run: proxies (Cloudflare)
      // drop a response that sends nothing for ~100 s.
      const ping = setInterval(() => send(`: ping\n\n`), 10_000);
      const usage = emptyUsage();
      try {
        const db = await getDb();
        const inp = await loadPlanInputs(db);
        if (!inp) throw new Error("No trip yet — set one up first");
        const [{ plan, schedule }, travellers] = await Promise.all([computePlan(inp), loadTravellers(db, inp.trip.id)]);
        const viewing = inp.viewing.map((v) => `${inp.journeys.find((j) => j.id === v.journeyId)?.name}: backup plan "${v.name}"`);
        const snap =
          tripSnapshot(inp, plan, schedule, { travellers }) +
          (viewing.length ? `\nThe user is viewing ${viewing.join("; ")}. Everything above shows that plan, and your changes go into it only (not the plan the trip follows).` : "");

        const history = compact(body.messages);
        const last = history.at(-1)!;
        const now = fmtDateTime(Math.floor(Date.now() / 60_000) * 60_000);
        history[history.length - 1] = { role: "user", content: `<trip now="${now}" user="${user.name}">\n${snap}\n</trip>\n\n${last.content as string}` };

        const tools = [...TOOLS, webSearchTool(model, 3)];
        const ctx = { user, inp, plan, schedule, emit };
        let messages = history;
        for (let step = 0; step < MAX_STEPS; step++) {
          const s = client.messages.stream({
            model,
            max_tokens: 8000,
            // The static system prompt + tools are cached; the conversation prefix is cached automatically.
            system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
            cache_control: { type: "ephemeral" },
            tools,
            output_config: { effort },
            messages,
          });
          for await (const ev of s) {
            if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") emit({ type: "text", d: ev.delta.text });
            else if (ev.type === "content_block_start" && (ev.content_block.type === "tool_use" || ev.content_block.type === "server_tool_use")) {
              emit({ type: "tool", name: ev.content_block.name, label: TOOL_LABEL[ev.content_block.name] ?? ev.content_block.name });
            }
          }
          const msg = await s.finalMessage();
          addUsage(usage, msg.usage);
          messages = [...messages, { role: "assistant", content: msg.content }];
          if (msg.stop_reason === "pause_turn") continue;
          if (msg.stop_reason === "refusal") {
            emit({ type: "text", d: "\n\n(I can't help with that one.)" });
            break;
          }
          if (msg.stop_reason !== "tool_use") break;
          const results: Anthropic.ToolResultBlockParam[] = [];
          for (const b of msg.content) {
            if (b.type !== "tool_use") continue;
            let content: string;
            let isError = false;
            try {
              content = JSON.stringify(await runTool(b.name, b.input, ctx));
            } catch (e) {
              isError = true;
              content = (e as Error).message || "Tool failed";
            }
            results.push({ type: "tool_result", tool_use_id: b.id, content, is_error: isError || undefined });
          }
          messages = [...messages, { role: "user", content: results }];
          if (step === MAX_STEPS - 1) emit({ type: "text", d: "\n\n(Stopped after several steps — ask me to continue.)" });
        }
      } catch (e) {
        emit({ type: "error", message: (e as Error).message || "Something went wrong" });
      } finally {
        await recordAiUsage(user.id, model, usage).catch(() => {});
        const cost = costUsd(model, usage);
        emit({ type: "usage", costUsd: cost, spentUsd: spent + cost, capUsd: cap, model });
        emit({ type: "done" });
        clearInterval(ping);
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
});

