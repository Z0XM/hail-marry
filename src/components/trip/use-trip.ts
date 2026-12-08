"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";
import { api } from "@/lib/fetcher";
import type { PlaceSummary } from "@/lib/geo/types";
import type { NoteDTO, Plan, StopDTO, TripBundle, Visibility } from "@/lib/trip/types";

export function useTrip() {
  return useQuery({ queryKey: ["trip"], queryFn: () => api<TripBundle>("/api/trip"), refetchInterval: 30_000 });
}

/** Re-fetches the route only when something that affects routing changed. */
export function usePlan(bundle: TripBundle | undefined) {
  const sig = useMemo(() => {
    if (!bundle?.trip) return null;
    return JSON.stringify([
      bundle.car?.mileageKmpl,
      bundle.car?.fuelPricePerLitre,
      bundle.stops.map((s) => [s.id, s.lat, s.lng, s.enabled, s.priority, s.state, s.order, s.orderLocked, s.segment, s.dwellMin, s.kind]),
    ]);
  }, [bundle]);
  return useQuery({
    queryKey: ["plan", sig],
    queryFn: () => api<Plan | null>("/api/trip/plan"),
    enabled: !!sig,
    placeholderData: (prev) => prev, // keep the old route on screen while recomputing
    staleTime: Infinity,
  });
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
    addStop: (place: PlaceSummary, opts: { priority?: StopDTO["priority"]; kind?: StopDTO["kind"]; dwellMin?: number } = {}) =>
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
    deleteStop: (stop: StopDTO) =>
      edit(() => api(`/api/trip/stops/${stop.id}`, { method: "DELETE" }), () => `Removed ${stop.name}`),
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
