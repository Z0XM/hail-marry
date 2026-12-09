// Several plans per journey over one shared set of places. Pure: used by server and browser.
import type { JourneyDTO, StopDTO } from "./types";

/** Stop fields that belong to a plan; everything else (name, notes, cost, kind…) is shared. */
export const PLAN_FIELDS = ["enabled", "priority", "order", "orderLocked", "segment", "dwellMin", "fixedDepartAt", "overnight"] as const;
export type PlanField = (typeof PLAN_FIELDS)[number];
export type PlanStopFields = Pick<StopDTO, PlanField>;

export type PlanSettings = {
  /** Present = this plan sets its own departure (null = leave when the previous journey ends). */
  departureAt?: string | null;
  stops: Record<string, Partial<PlanStopFields>>;
};

export type JourneyPlanDTO = {
  id: number;
  journeyId: number;
  name: string;
  order: number;
  isDefault: boolean;
};

/** journeyId → id of the backup plan being viewed. Journeys not listed show their default plan. */
export type PlanView = Record<number, number>;

export const PLAN_VIEW_COOKIE = "hm-plan-view";

export function parsePlanView(raw: string | undefined | null): PlanView {
  const out: PlanView = {};
  for (const part of (raw ?? "").split(",")) {
    const [j, p] = part.split(":").map(Number);
    if (Number.isInteger(j) && Number.isInteger(p) && j > 0 && p > 0) out[j] = p;
  }
  return out;
}

export const formatPlanView = (v: PlanView) =>
  Object.entries(v)
    .map(([j, p]) => `${j}:${p}`)
    .join(",");

export const pickPlanFields = (s: PlanStopFields): PlanStopFields => ({
  enabled: s.enabled,
  priority: s.priority,
  order: s.order,
  orderLocked: s.orderLocked,
  segment: s.segment,
  dwellMin: s.dwellMin,
  fixedDepartAt: s.fixedDepartAt,
  overnight: s.overnight,
});

/** A plan's own copy of every stop in the journey, plus its departure. */
export function snapshotPlan(journey: JourneyDTO, stops: StopDTO[]): PlanSettings {
  return {
    departureAt: journey.departureAt,
    stops: Object.fromEntries(stops.filter((s) => s.journeyId === journey.id).map((s) => [String(s.id), pickPlanFields(s)])),
  };
}

/**
 * A stop as a backup plan sees it. Places added after the plan was made (no entry) are off in it,
 * except main cities, which are part of every plan.
 */
export function stopInPlan(stop: StopDTO, settings: PlanSettings): StopDTO {
  const own = settings.stops[String(stop.id)];
  if (own) return { ...stop, ...own };
  return stop.kind === "anchor" ? stop : { ...stop, enabled: false };
}

/** Lays the viewed backup plans over the default-plan rows. */
export function overlayPlans(
  journeys: JourneyDTO[],
  stops: StopDTO[],
  backups: Map<number, PlanSettings>,
): { journeys: JourneyDTO[]; stops: StopDTO[] } {
  if (!backups.size) return { journeys, stops };
  return {
    journeys: journeys.map((j) => {
      const s = backups.get(j.id);
      return s && "departureAt" in s ? { ...j, departureAt: s.departureAt ?? null } : j;
    }),
    stops: stops.map((s) => {
      const settings = backups.get(s.journeyId);
      return settings ? stopInPlan(s, settings) : s;
    }),
  };
}

/** Shades of the journey colour, one per plan: the default keeps the colour itself. */
export function planShade(base: string, index: number): string {
  if (index <= 0) return base;
  const steps = [0, 0.38, -0.32, 0.62, -0.5, 0.8];
  const t = steps[index % steps.length] || 0.25;
  const n = parseInt(base.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(t > 0 ? c + (255 - c) * t : c * (1 + t)));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** "Plan A", "Plan B"… — the first letter not already used. */
export function nextPlanName(existing: string[]): string {
  for (let i = 0; i < 26; i++) {
    const n = `Plan ${String.fromCharCode(65 + i)}`;
    if (!existing.includes(n)) return n;
  }
  return `Plan ${existing.length + 1}`;
}
