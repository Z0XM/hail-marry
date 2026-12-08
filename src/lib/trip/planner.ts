import "server-only";
import { computeRoute } from "@/lib/geo/google";
import { haversineMeters } from "@/lib/geo/polyline";
import type { LatLng, RouteResult } from "@/lib/geo/types";
import type { CarDTO, Detour, JourneyDTO, Plan, PlanSegment, StopDTO, TripPlan } from "./types";

const MAX_INTERMEDIATES = 25; // Google Routes API limit

const insertionCost = (a: LatLng, s: LatLng, b: LatLng) =>
  haversineMeters(a, s) + haversineMeters(s, b) - haversineMeters(a, b);

/** Which leg (between anchor k and k+1) a stop belongs to: manual override, else cheapest insertion. */
export function segmentOf(stop: StopDTO, anchors: StopDTO[]): number {
  const n = anchors.length - 1;
  if (stop.segment != null && stop.segment >= 0 && stop.segment < n) return stop.segment;
  let best = 0;
  let bestCost = Infinity;
  for (let k = 0; k < n; k++) {
    const c = insertionCost(anchors[k], stop, anchors[k + 1]);
    if (c < bestCost) [bestCost, best] = [c, k];
  }
  return best;
}

const isRouted = (s: StopDTO) => s.kind !== "anchor" && s.enabled && s.state === "accepted";

export async function buildPlan(stops: StopDTO[], car: CarDTO | null): Promise<Plan> {
  const anchors = stops.filter((s) => s.kind === "anchor").sort((a, b) => a.order - b.order);
  const empty: Plan = {
    ready: false,
    segments: [],
    detours: [],
    sequence: [],
    totals: { distanceMeters: 0, driveSec: 0, dwellMin: 0, stops: 0, fuelLitres: null, fuelCost: null },
    source: "estimate",
    warnings: [],
  };
  if (anchors.length < 2) return { ...empty, reason: "Add a start and an end in Trip Setup." };

  const primaries = stops.filter((s) => isRouted(s) && s.priority === "primary");
  const secondaries = stops.filter((s) => isRouted(s) && s.priority === "secondary");
  const warnings: string[] = [];

  const bySeg = new Map<number, StopDTO[]>();
  for (const s of primaries) {
    const k = segmentOf(s, anchors);
    bySeg.set(k, [...(bySeg.get(k) ?? []), s]);
  }

  const segments: PlanSegment[] = await Promise.all(
    anchors.slice(0, -1).map(async (from, k) => {
      const to = anchors[k + 1];
      let inSeg = bySeg.get(k) ?? [];
      const locked = inSeg.some((s) => s.orderLocked);
      if (locked) inSeg = [...inSeg].sort((a, b) => a.order - b.order);
      let route: RouteResult;
      let optimize = !locked;
      if (inSeg.length > MAX_INTERMEDIATES) {
        warnings.push(`Leg ${k + 1} has more than ${MAX_INTERMEDIATES} stops; showing an estimate.`);
        optimize = false;
      }
      try {
        route = await computeRoute(from, to, inSeg.slice(0, MAX_INTERMEDIATES), optimize);
      } catch (e) {
        warnings.push(`Leg ${from.name} → ${to.name}: ${(e as Error).message}`);
        route = {
          distanceMeters: 0,
          durationSec: 0,
          polyline: "",
          legs: [],
          order: inSeg.map((_, i) => i),
          source: "estimate",
        };
      }
      const ordered = route.order.map((i) => inSeg[i]);
      const seq = [from, ...ordered, to];
      return {
        index: k,
        fromAnchorId: from.id,
        toAnchorId: to.id,
        stopIds: ordered.map((s) => s.id),
        legs: route.legs.map((l, i) => ({ ...l, fromId: seq[i].id, toId: seq[i + 1].id })),
        distanceMeters: route.distanceMeters,
        durationSec: route.durationSec,
        optimized: optimize && inSeg.length > 1,
        source: route.source,
      };
    }),
  );

  // Secondary stops: cost of slotting each into the main route at its cheapest position.
  const byId = new Map(stops.map((s) => [s.id, s]));
  const detours = (
    await Promise.all(
      secondaries.map(async (s): Promise<Detour | null> => {
        const k = segmentOf(s, anchors);
        const seg = segments[k];
        const seq = [seg.fromAnchorId, ...seg.stopIds, seg.toAnchorId].map((id) => byId.get(id)!);
        let i = 0;
        let best = Infinity;
        for (let j = 0; j < seq.length - 1; j++) {
          const c = insertionCost(seq[j], s, seq[j + 1]);
          if (c < best) [best, i] = [c, j];
        }
        try {
          const r = await computeRoute(seq[i], seq[i + 1], [s], false);
          const base = seg.legs[i];
          return {
            stopId: s.id,
            segment: k,
            afterId: seq[i].id,
            beforeId: seq[i + 1].id,
            extraMeters: Math.max(0, r.distanceMeters - (base?.distanceMeters ?? 0)),
            extraSec: Math.max(0, r.durationSec - (base?.durationSec ?? 0)),
            polyline: r.polyline,
          };
        } catch (e) {
          warnings.push(`Detour to ${s.name}: ${(e as Error).message}`);
          return null;
        }
      }),
    )
  ).filter((d): d is Detour => !!d);

  const sequence = [anchors[0].id, ...segments.flatMap((sg) => [...sg.stopIds, sg.toAnchorId])];
  const distanceMeters = segments.reduce((t, s) => t + s.distanceMeters, 0);
  const driveSec = segments.reduce((t, s) => t + s.durationSec, 0);
  // Dwell counts every stop after the start and before the final destination.
  const dwellMin = sequence.slice(1, -1).reduce((t, id) => t + (byId.get(id)?.dwellMin ?? 0), 0);
  const fuelLitres = car && car.mileageKmpl > 0 ? distanceMeters / 1000 / car.mileageKmpl : null;
  const sources = new Set(segments.map((s) => s.source));

  return {
    ready: true,
    segments,
    detours,
    sequence,
    totals: {
      distanceMeters,
      driveSec,
      dwellMin,
      stops: primaries.length,
      fuelLitres,
      fuelCost: fuelLitres != null && car ? fuelLitres * car.fuelPricePerLitre : null,
    },
    source: sources.size > 1 ? "mixed" : sources.has("google") ? "google" : "estimate",
    warnings,
  };
}

/** One independent plan per journey (going, return, …). */
export async function buildTripPlan(journeys: JourneyDTO[], stops: StopDTO[], car: CarDTO | null): Promise<TripPlan> {
  const plans = await Promise.all(
    journeys.map(async (j) => ({ journeyId: j.id, ...(await buildPlan(stops.filter((s) => s.journeyId === j.id), car)) })),
  );
  return { journeys: plans };
}

/** Cheapest journey to slot a new stop into (by straight-line insertion cost). */
export function bestJourneyFor(point: LatLng, journeys: JourneyDTO[], stops: StopDTO[]): number | null {
  let best: number | null = null;
  let bestCost = Infinity;
  for (const j of journeys) {
    const anchors = stops.filter((s) => s.journeyId === j.id && s.kind === "anchor").sort((a, b) => a.order - b.order);
    for (let k = 0; k < anchors.length - 1; k++) {
      const c = insertionCost(anchors[k], point, anchors[k + 1]);
      if (c < bestCost) [bestCost, best] = [c, j.id];
    }
  }
  return best ?? journeys[0]?.id ?? null;
}

/**
 * Second pass: re-time each leg group with predicted traffic at its scheduled departure.
 * Keeps the visiting order from the first pass; one Routes call per leg group (cached per hour).
 */
export async function applyTraffic(plan: TripPlan, stops: StopDTO[], departures: Map<string, number>): Promise<TripPlan> {
  const byId = new Map(stops.map((s) => [s.id, s]));
  const journeys = await Promise.all(
    plan.journeys.map(async (p) => {
      if (!p.ready) return p;
      const segments = await Promise.all(
        p.segments.map(async (sg) => {
          const dep = departures.get(`${p.journeyId}:${sg.index}`);
          const from = byId.get(sg.fromAnchorId);
          const to = byId.get(sg.toAnchorId);
          if (!dep || !from || !to || sg.source !== "google") return sg;
          try {
            const mids = sg.stopIds.map((id) => byId.get(id)!);
            const r = await computeRoute(from, to, mids, false, dep);
            if (r.legs.length !== sg.legs.length) return sg;
            return {
              ...sg,
              durationSec: r.durationSec,
              legs: sg.legs.map((l, i) => ({ ...l, durationSec: r.legs[i].durationSec })),
              traffic: true,
            };
          } catch {
            return sg;
          }
        }),
      );
      const driveSec = segments.reduce((t, s) => t + s.durationSec, 0);
      return { ...p, segments, totals: { ...p.totals, driveSec } };
    }),
  );
  return { journeys };
}
