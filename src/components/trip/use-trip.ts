"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";
import { api } from "@/lib/fetcher";
import type { PlaceSummary } from "@/lib/geo/types";
import { computeCosts, type CostReport } from "@/lib/trip/costs";
import { formatPlanView, PLAN_VIEW_COOKIE, planShade, type JourneyPlanDTO, type PlanView } from "@/lib/trip/plan-variants";
import { buildSchedule, type Schedule } from "@/lib/trip/schedule";
import type { CostExtras, JourneyDTO, JourneyPlan, NoteDTO, Plan, StopDTO, TripBundle, TripPlan, Visibility } from "@/lib/trip/types";
import { useUI } from "./store";

export function useTrip() {
  return useQuery({ queryKey: ["trip"], queryFn: () => api<TripBundle>("/api/trip"), refetchInterval: 30_000 });
}

/** Re-fetches the route only when something that affects routing changed. */
export function usePlan(bundle: TripBundle | undefined) {
  const sig = useMemo(() => {
    if (!bundle?.trip) return null;
    const t = bundle.timing.trafficAware; // traffic pass depends on the schedule too
    return JSON.stringify([
      t && [bundle.timing, bundle.trip.departureAt, bundle.journeys, bundle.stops.map((s) => [s.overnight, s.fixedDepartAt])],
      bundle.car?.mileageKmpl,
      bundle.car?.fuelPricePerLitre,
      bundle.journeys.map((j) => j.id),
      bundle.stops.map((s) => [s.id, s.journeyId, s.lat, s.lng, s.enabled, s.priority, s.state, s.order, s.orderLocked, s.segment, s.dwellMin, s.kind]),
    ]);
  }, [bundle]);
  const q = useQuery({
    queryKey: ["plan", sig],
    queryFn: () => api<TripPlan | null>("/api/trip/plan"),
    enabled: !!sig,
    placeholderData: (prev) => prev, // keep the old route on screen while recomputing
    staleTime: Infinity,
  });
  // The previous route is only shown while it still matches the trip: after Trip Setup replaces
  // cities, it points at stops that no longer exist, so drop it until the new one arrives.
  const data = useMemo(() => {
    const p = q.data;
    if (!p || !bundle) return p;
    const stopIds = new Set(bundle.stops.map((s) => s.id));
    const journeyIds = new Set(bundle.journeys.map((j) => j.id));
    const ok = p.journeys.every(
      (j) =>
        journeyIds.has(j.journeyId) &&
        j.sequence.every((id) => stopIds.has(id)) &&
        j.detours.every((d) => stopIds.has(d.stopId) && stopIds.has(d.afterId) && stopIds.has(d.beforeId)),
    );
    return ok ? p : undefined;
  }, [q.data, bundle]);
  return { ...q, data };
}

export const JOURNEY_COLORS = ["#FF6A00", "#22D3EE", "#A3E635", "#F472B6", "#FACC15", "#818CF8"];

export type ViewData = {
  /** Journeys shown in the current view, in trip order. */
  journeys: (JourneyDTO & { color: string; plan: JourneyPlan | undefined })[];
  visibleIds: Set<number>;
  colorOf: (journeyId: number) => string;
  /** Totals for the current view (one journey, or everything). */
  totals: Plan["totals"] | null;
  source: Plan["source"] | null;
  warnings: string[];
};

/** Narrows trip data to the Going / Return / All toggle. */
export function useViewData(bundle: TripBundle | undefined, plan: TripPlan | null | undefined): ViewData {
  const view = useUI((s) => s.view);
  return useMemo(() => {
    const all = bundle?.journeys ?? [];
    // A journey shown in one of its backup plans takes that plan's shade of the journey colour.
    const colors = new Map(
      all.map((j, i) => {
        const base = JOURNEY_COLORS[i % JOURNEY_COLORS.length];
        const viewing = bundle?.planView[j.id];
        return [j.id, viewing ? planColor(bundle!.plans, j.id, viewing, base) : base];
      }),
    );
    const shown = view === "all" || !all.some((j) => j.id === view) ? all : all.filter((j) => j.id === view);
    const journeys = shown.map((j) => ({ ...j, color: colors.get(j.id)!, plan: plan?.journeys.find((p) => p.journeyId === j.id) }));
    const ready = journeys.map((j) => j.plan).filter((p): p is JourneyPlan => !!p?.ready);
    const sum = (f: (t: Plan["totals"]) => number | null) => {
      const vals = ready.map((p) => f(p.totals));
      return vals.some((v) => v == null) ? null : vals.reduce<number>((a, b) => a + (b ?? 0), 0);
    };
    const sources = new Set(ready.map((p) => p.source));
    return {
      journeys,
      visibleIds: new Set(journeys.map((j) => j.id)),
      colorOf: (id: number) => colors.get(id) ?? JOURNEY_COLORS[0],
      totals: ready.length
        ? {
            distanceMeters: sum((t) => t.distanceMeters) ?? 0,
            driveSec: sum((t) => t.driveSec) ?? 0,
            dwellMin: sum((t) => t.dwellMin) ?? 0,
            stops: sum((t) => t.stops) ?? 0,
            fuelLitres: sum((t) => t.fuelLitres),
            fuelCost: sum((t) => t.fuelCost),
          }
        : null,
      source: !ready.length ? null : sources.size > 1 ? "mixed" : sources.has("google") ? "google" : sources.has("mixed") ? "mixed" : "estimate",
      warnings: ready.flatMap((p) => p.warnings),
    };
  }, [bundle, plan, view]);
}

/** Clock times for every stop and leg; recomputed instantly in the browser. */
export function useSchedule(bundle: TripBundle | undefined, plan: TripPlan | null | undefined): Schedule {
  return useMemo(
    () =>
      buildSchedule({
        trip: bundle?.trip ?? null,
        journeys: bundle?.journeys ?? [],
        stops: bundle?.stops ?? [],
        travellers: bundle?.travellers ?? [],
        timing: bundle?.timing ?? { dayStart: "07:30", nightStart: "22:00", nightEnd: "05:00", maxDriveHours: 10, minSleepHours: 7, trafficAware: false },
        plan,
      }),
    [bundle, plan],
  );
}

export function useCosts(bundle: TripBundle | undefined, plan: TripPlan | null | undefined, schedule: Schedule): CostReport | null {
  return useMemo(() => {
    if (!bundle?.trip) return null;
    return computeCosts({
      car: bundle.car,
      stops: bundle.stops,
      travellers: bundle.travellers,
      extras: bundle.trip.costExtras,
      plan,
      schedule,
    });
  }, [bundle, plan, schedule]);
}

export function useCostActions() {
  const qc = useQueryClient();
  return {
    saveExtras: (extras: CostExtras) =>
      api("/api/trip/costs", { method: "PUT", json: extras }).then(
        () => qc.invalidateQueries({ queryKey: ["trip"] }),
        (e: Error) => {
          toast.error(e.message);
          throw e;
        },
      ),
  };
}

export function useStopIndex(bundle: TripBundle | undefined) {
  return useMemo(() => new Map((bundle?.stops ?? []).map((s) => [s.id, s])), [bundle]);
}

export function useTripActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["trip"] });

  const undo = useMutation({
    mutationFn: () => api<{ summary: string }>("/api/trip/undo", { method: "POST" }),
    onSuccess: (r) => {
      toast(`Undid: ${r.summary}`);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const redo = useMutation({
    mutationFn: () => api<{ summary: string }>("/api/trip/redo", { method: "POST" }),
    onSuccess: (r) => {
      toast(`Redid: ${r.summary}`);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  /** Runs an edit, then shows a toast with an Undo button. */
  function edit<T>(fn: () => Promise<T>, message: (r: T) => string) {
    return fn()
      .then((r) => {
        refresh();
        toast(message(r), { action: { label: "Undo", onClick: () => undo.mutate() } });
        return r;
      })
      .catch((e: Error) => {
        toast.error(e.message);
        throw e;
      });
  }

  return {
    refresh,
    undo: () => undo.mutate(),
    redo: () => redo.mutate(),
    addStop: (
      place: PlaceSummary,
      opts: { priority?: StopDTO["priority"]; kind?: StopDTO["kind"]; dwellMin?: number; journeyId?: number | null } = {},
    ) =>
      edit(
        () =>
          api<{ stop: StopDTO }>("/api/trip/stops", {
            method: "POST",
            json: {
              name: place.name,
              address: place.address,
              lat: place.lat,
              lng: place.lng,
              placeId: place.placeId,
              state: place.state,
              ...opts,
            },
          }),
        (r) => `Added ${r.stop.name}${opts.priority === "secondary" ? " as optional" : ""}`,
      ),
    updateStop: (id: number, patch: Partial<StopDTO>, label?: string) =>
      edit(
        () => api<{ stop: StopDTO }>(`/api/trip/stops/${id}`, { method: "PATCH", json: patch }),
        (r) => label ?? `Updated ${r.stop.name}`,
      ),
    /** Same place again later in the journey (back to the hotel…): goes last on its leg, order pinned. */
    repeatStop: (stop: StopDTO, plan: JourneyPlan | undefined, anchors: StopDTO[]) => {
      let segment: number | null = null;
      let legIds: number[] = [];
      if (plan?.ready) {
        let k = plan.segments.findIndex((sg) => sg.stopIds.includes(stop.id));
        if (k < 0 && stop.kind === "anchor") {
          // A base you leave from and come back to: the leg after it (the one before, for the last stop).
          const a = [...anchors].sort((x, y) => x.order - y.order).findIndex((x) => x.id === stop.id);
          k = Math.min(Math.max(a, 0), plan.segments.length - 1);
        }
        if (k >= 0) [segment, legIds] = [k, plan.segments[k].stopIds];
      }
      return edit(
        () => api<{ stop: StopDTO }>(`/api/trip/stops/${stop.id}/repeat`, { method: "POST", json: { segment, legIds } }),
        () => `Added ${stop.name} again${segment != null ? " — use the arrows to move it" : ""}`,
      );
    },
    deleteStop: (stop: StopDTO) =>
      edit(() => api(`/api/trip/stops/${stop.id}`, { method: "DELETE" }), () => `Removed ${stop.name}`),
    setDeparture: (journeyId: number, departureAt: number, label: string) =>
      edit(() => api("/api/trip/departure", { method: "PATCH", json: { journeyId, departureAt: new Date(departureAt).toISOString() } }), () => label),
    setOrder: (segment: number, orderedIds: number[] | null, currentIds: number[]) =>
      edit(
        () => api("/api/trip/stops/order", { method: "POST", json: { segment, orderedIds, currentIds } }),
        () => (orderedIds ? "Stop order pinned" : "Back to automatic order"),
      ),
  };
}

export function useNoteActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["trip"] });
  const fail = (e: Error) => {
    toast.error(e.message);
    throw e;
  };
  return {
    create: (n: Partial<NoteDTO> & { body: string; visibility: Visibility; target: NoteDTO["target"] }) =>
      api("/api/notes", { method: "POST", json: n }).then(refresh, fail),
    update: (id: number, patch: { body?: string; visibility?: Visibility; pinned?: boolean }) =>
      api(`/api/notes/${id}`, { method: "PATCH", json: patch }).then(refresh, fail),
    remove: (id: number) => api(`/api/notes/${id}`, { method: "DELETE" }).then(refresh, fail),
  };
}

/** Plans of one journey in display order. */
export const plansOf = (plans: JourneyPlanDTO[], journeyId: number) => plans.filter((p) => p.journeyId === journeyId).sort((a, b) => a.order - b.order || a.id - b.id);

export function planColor(plans: JourneyPlanDTO[], journeyId: number, planId: number, base: string) {
  const i = plansOf(plans, journeyId).findIndex((p) => p.id === planId);
  return planShade(base, Math.max(0, i));
}

export function useJourneyColor(bundle: TripBundle | undefined, journeyId: number) {
  const i = (bundle?.journeys ?? []).findIndex((j) => j.id === journeyId);
  return JOURNEY_COLORS[Math.max(0, i) % JOURNEY_COLORS.length];
}

function writePlanView(v: PlanView) {
  document.cookie = `${PLAN_VIEW_COOKIE}=${formatPlanView(v)}; path=/; max-age=31536000; samesite=lax`;
}

/** Switch which plan you're looking at, and create / rename / delete / follow plans. */
export function usePlanActions(bundle: TripBundle | undefined) {
  const qc = useQueryClient();
  const trip = useTripActions();
  const refresh = () => qc.invalidateQueries({ queryKey: ["trip"] });
  const fail = (e: Error) => {
    toast.error(e.message);
    throw e;
  };
  const view = (journeyId: number, planId: number | null) => {
    const next: PlanView = { ...(bundle?.planView ?? {}) };
    if (planId == null) delete next[journeyId];
    else next[journeyId] = planId;
    writePlanView(next);
    return refresh();
  };
  return {
    view,
    create: (journeyId: number) =>
      api<{ plan: JourneyPlanDTO }>("/api/trip/plans", { method: "POST", json: { journeyId } }).then(async (r) => {
        await view(journeyId, r.plan.id);
        toast(`Made ${r.plan.name}: a copy you can change freely`, { action: { label: "Undo", onClick: trip.undo } });
        return r.plan;
      }, fail),
    rename: (plan: JourneyPlanDTO, name: string) =>
      api(`/api/trip/plans/${plan.id}`, { method: "PATCH", json: { name } }).then(refresh, fail),
    makeDefault: (plan: JourneyPlanDTO) =>
      api(`/api/trip/plans/${plan.id}`, { method: "PATCH", json: { makeDefault: true } }).then(async () => {
        await view(plan.journeyId, null);
        toast(`Now following ${plan.name}`, { action: { label: "Undo", onClick: trip.undo } });
      }, fail),
    remove: (plan: JourneyPlanDTO) =>
      api(`/api/trip/plans/${plan.id}`, { method: "DELETE" }).then(async () => {
        await view(plan.journeyId, null);
        toast(`Deleted ${plan.name}`, { action: { label: "Undo", onClick: trip.undo } });
      }, fail),
  };
}
