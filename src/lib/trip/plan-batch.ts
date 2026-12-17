// A batch of stop edits applied together (one undo step): stays, leave times, overnights,
// accepting suggestions, visiting a stop again, and pinning the visiting order of a leg. Used by the co-pilot's
// propose_plan tool (preview) and the apply endpoint.

import { z } from "zod";
import type { StopDTO } from "./types";

export const planBatchSchema = z.object({
  title: z.string().trim().min(1).max(200),
  /** Visit an existing stop again (back to the hotel…). `ref` is a negative stand-in id that changes/orders use. */
  repeats: z
    .array(z.object({ ref: z.number().int().max(-1), stopId: z.number().int().min(1) }))
    .max(20)
    .default([]),
  changes: z
    .array(
      z.object({
        stopId: z.number().int(),
        enabled: z.boolean().optional(),
        priority: z.enum(["primary", "secondary"]).optional(),
        dwellMin: z.number().int().min(0).max(4320).optional(),
        overnight: z.boolean().optional(),
        /** ISO with offset, or null to clear. */
        fixedDepartAt: z.iso.datetime({ offset: true }).nullable().optional(),
        /** Turn an AI suggestion into a real stop. */
        accept: z.boolean().optional(),
        journeyId: z.number().int().optional(),
      }),
    )
    .max(60)
    .default([]),
  orders: z
    .array(z.object({ journeyId: z.number().int(), fromAnchorId: z.number().int(), stopIds: z.array(z.number().int()).min(1).max(25) }))
    .max(10)
    .default([]),
});
export type PlanBatch = z.infer<typeof planBatchSchema>;

/** "2027-01-01T10:30" (IST) or a full ISO string → ISO with offset. */
export function istIso(s: string): string {
  const t = s.trim();
  const withOffset = /([+-]\d\d:?\d\d|Z)$/.test(t) ? t : `${t.length === 16 ? `${t}:00` : t}+05:30`;
  const ms = Date.parse(withOffset);
  if (!Number.isFinite(ms)) throw new Error(`Bad time "${s}" — use YYYY-MM-DDTHH:MM (IST)`);
  return new Date(ms).toISOString();
}

/** The stops after the batch (pure). Throws with a readable message on a bad batch. */
export function applyBatch(stops: StopDTO[], batch: PlanBatch): StopDTO[] {
  const out = stops.map((s) => ({ ...s }));
  const byId = new Map(out.map((s) => [s.id, s]));
  let nextOrder = Math.max(0, ...out.map((s) => s.order)) + 1;
  for (const r of batch.repeats) {
    const src = byId.get(r.stopId);
    if (!src || r.stopId < 0) throw new Error(`No stop ${r.stopId} to visit again`);
    if (byId.has(r.ref)) throw new Error(`Visit-again id ${r.ref} is used twice`);
    const copy: StopDTO = {
      ...src,
      id: r.ref,
      kind: src.kind === "anchor" ? "visit" : src.kind,
      enabled: true,
      priority: "primary",
      state: "accepted",
      source: "manual",
      fixedDepartAt: null,
      segment: null,
      orderLocked: false,
      order: nextOrder++,
    };
    out.push(copy);
    byId.set(r.ref, copy);
  }
  for (const c of batch.changes) {
    const s = byId.get(c.stopId);
    if (!s) throw new Error(`No stop ${c.stopId}`);
    if (s.kind === "anchor" && (c.enabled === false || c.priority === "secondary" || c.journeyId !== undefined)) throw new Error(`${s.name} is a main city: it can't be turned off, made optional or moved`);
    if (c.journeyId !== undefined && c.journeyId !== s.journeyId) Object.assign(s, { journeyId: c.journeyId, segment: null, orderLocked: false });
    if (c.accept) Object.assign(s, { state: "accepted", enabled: true, priority: c.priority ?? "primary" });
    if (c.enabled !== undefined) s.enabled = c.enabled;
    if (c.priority) s.priority = c.priority;
    if (c.dwellMin !== undefined) s.dwellMin = c.dwellMin;
    if (c.overnight !== undefined) s.overnight = c.overnight;
    if (c.fixedDepartAt !== undefined) s.fixedDepartAt = c.fixedDepartAt;
  }
  for (const o of batch.orders) {
    const anchors = out.filter((s) => s.journeyId === o.journeyId && s.kind === "anchor").sort((a, b) => a.order - b.order);
    const k = anchors.findIndex((a) => a.id === o.fromAnchorId);
    if (k < 0 || k >= anchors.length - 1) throw new Error(`Stop ${o.fromAnchorId} isn't a main city that starts a leg of journey ${o.journeyId}`);
    const list = o.stopIds.map((id) => byId.get(id));
    if (list.some((s) => !s || s.kind === "anchor" || s.journeyId !== o.journeyId)) throw new Error("Order lists must hold non-city stops of that journey");
    const base = Math.min(...list.map((s) => s!.order));
    list.forEach((s, i) => Object.assign(s!, { order: base + i, orderLocked: true, segment: k }));
  }
  return out;
}

/** Fields of a stop that a batch may change (for the DB write). */
export const BATCH_FIELDS = ["enabled", "priority", "dwellMin", "overnight", "fixedDepartAt", "state", "journeyId", "segment", "order", "orderLocked"] as const;
