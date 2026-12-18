import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { User } from "@/db/schema";
import { formatDuration, formatKm } from "@/lib/format";
import { placeDetails, searchAlong, searchNearby, textSearch } from "@/lib/geo/google";
import { NEARBY, type NearbyKind, type NearbyPlace } from "@/lib/geo/nearby-types";
import { decodePolyline, encodePolyline, haversineMeters } from "@/lib/geo/polyline";
import { isAllowed } from "@/lib/geo/region";
import { weatherAt } from "@/lib/geo/weather";
import { weatherLabel, weatherWarnings } from "@/lib/geo/weather-types";
import { snapshot as liveSnapshot } from "@/lib/live/hub";
import { computeProgress, nearestLeg } from "@/lib/live/progress";
import { planRefuels, rangeKm } from "@/lib/trip/fuel";
import { computePlan, type PlanInputs } from "@/lib/trip/plan-server";
import { etaAlong, fmtDateTime, fmtTime, type Schedule } from "@/lib/trip/schedule";
import { addStop, getRegion, toStopDTO } from "@/lib/trip/service";
import type { CarDTO, JourneyDTO, StopDTO, TripPlan } from "@/lib/trip/types";
import { applyBatch, istIso, type PlanBatch } from "@/lib/trip/plan-batch";
import { setupSchema, type SetupPayload } from "@/lib/trip/setup-schema";
import { getNotes } from "./place-notes";
import { placeKeyOf } from "./place-notes-types";

export type AiEvent =
  | { type: "text"; d: string }
  | { type: "tool"; name: string; label: string }
  | { type: "places"; title: string; places: AiPlace[] }
  | { type: "proposal"; proposal: Proposal }
  | { type: "changed" }
  | { type: "usage"; costUsd: number; spentUsd: number; capUsd: number; model: string }
  | { type: "error"; message: string }
  | { type: "done" };

export type AiPlace = { placeId: string | null; name: string; lat: number; lng: number; address: string | null; rating: number | null; note?: string };

export type StopProposal = {
  kind?: "stop";
  id: string;
  stopId: number;
  stopName: string;
  patch: { enabled?: boolean; priority?: "primary" | "secondary"; dwellMin?: number; overnight?: boolean };
  summary: string;
  impact: string | null;
};

/** Several edits at once (a day plan): applied together, one undo step. */
export type PlanProposal = {
  kind: "plan";
  id: string;
  summary: string;
  lines: string[];
  batch: PlanBatch;
  impact: string | null;
  /** The resulting timetable of the journeys it touches. */
  timetable: string[];
};

/** A Trip Setup change (journeys, main cities, departures, car): applied as a whole, one undo step. */
export type SetupProposal = {
  kind: "setup";
  id: string;
  summary: string;
  lines: string[];
  setup: SetupPayload;
  impact: string | null;
  timetable: string[];
};

export type Proposal = StopProposal | PlanProposal | SetupProposal;

export type ToolCtx = {
  user: User;
  inp: PlanInputs;
  plan: TripPlan;
  schedule: Schedule;
  emit: (e: AiEvent) => void;
};

const kinds = Object.keys(NEARBY) as [NearbyKind, ...NearbyKind[]];
const KIND_DESC = `one of: ${kinds.join(", ")}`;

/** Tool definitions, in a fixed order so the prompt cache stays warm. */
export const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_trip",
    description: "Full trip details: every stop with address, notes, entry cost and Google place id. With stop_id, that stop's details plus cached AI place notes (timings, tickets, parking, tips) if any.",
    input_schema: { type: "object", properties: { stop_id: { type: "integer" } } },
  },
  {
    name: "add_stop",
    description:
      "Add a place to the trip as an AI suggestion (shown on the map, not routed until a person accepts it). Give place_id from a search result when you have one, else lat/lng, else just the name. Returns the time impact if accepted.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        place_id: { type: "string" },
        lat: { type: "number" },
        lng: { type: "number" },
        journey_id: { type: "integer", description: "Omit to pick the best-fitting journey" },
        kind: { type: "string", enum: ["visit", "hotel", "meal", "fuel", "rest", "custom"] },
        priority: { type: "string", enum: ["primary", "secondary"], description: "primary = must-do, secondary = optional detour" },
        dwell_min: { type: "integer", description: "Minutes to spend there (default 60)" },
        reason: { type: "string", description: "One line on why — saved as the stop's note" },
      },
      required: ["name", "kind"],
    },
  },
  {
    name: "update_stop",
    description:
      "Propose a change to an existing stop: turn it on/off, make it must-do (primary) or optional (secondary), change minutes spent, or overnight. The user sees a preview with the time impact and applies it themselves.",
    input_schema: {
      type: "object",
      properties: {
        stop_id: { type: "integer" },
        enabled: { type: "boolean" },
        priority: { type: "string", enum: ["primary", "secondary"] },
        dwell_min: { type: "integer" },
        overnight: { type: "boolean" },
      },
      required: ["stop_id"],
    },
  },
  {
    name: "suggest_places",
    description: "Search Google Places by free text (e.g. 'rajasthani thali', 'stepwell'), near a stop or point. Results are shown to the user as markers on the map.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" }, near_stop_id: { type: "integer" }, lat: { type: "number" }, lng: { type: "number" } },
      required: ["query"],
    },
  },
  {
    name: "search_along_route",
    description: `Find places of a kind along the planned road between two stops (or along the leg leaving from_stop_id). kind is ${KIND_DESC}. Results go on the map.`,
    input_schema: {
      type: "object",
      properties: { kind: { type: "string", enum: kinds }, from_stop_id: { type: "integer" }, to_stop_id: { type: "integer" } },
      required: ["kind", "from_stop_id"],
    },
  },
  {
    name: "search_nearby",
    description: `Places of a kind around a stop or point (radius in metres, default 5000). kind is ${KIND_DESC}. Results go on the map.`,
    input_schema: {
      type: "object",
      properties: { kind: { type: "string", enum: kinds }, stop_id: { type: "integer" }, lat: { type: "number" }, lng: { type: "number" }, radius_m: { type: "integer" } },
      required: ["kind"],
    },
  },
  {
    name: "get_weather",
    description: "Forecast (up to 16 days ahead) at a stop for its planned arrival time, or at a point and ISO time. Includes fog / visibility / cold warnings.",
    input_schema: {
      type: "object",
      properties: { stop_id: { type: "integer" }, lat: { type: "number" }, lng: { type: "number" }, at: { type: "string", description: "ISO 8601 time; default = planned arrival" } },
    },
  },
  {
    name: "eta_at_point",
    description: "When the crew is planned to pass a point (nearest spot on the route), and how far it is from the previous stop.",
    input_schema: { type: "object", properties: { lat: { type: "number" }, lng: { type: "number" } }, required: ["lat", "lng"] },
  },
  {
    name: "get_friend_locations",
    description: "Where each crew member is right now (last shared location, status, speed, battery) and how the trip is going vs the plan.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "plan_fuel",
    description: "Range per tank and where to refuel along the route, from the car's tank, mileage and reserve.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "propose_plan",
    description: `Plan several stops at once (e.g. a day or a city): minutes at each stop, fixed leave times, overnights, accepting your own add_stop suggestions, turning stops on/off, visiting a stop again, and the visiting order of a leg.
Returns the resulting timetable and any new schedule problems, so you can check the times. Use preview_only=true to try drafts privately; then call once with preview_only=false to show the user ONE card they apply in a click (one undo step).
How the schedule works: a journey goes city to city (main cities are 'anchors'); other stops belong to the leg after the city they follow. A stop's leave time = arrival + minutes there, unless leave_at is set (then it leaves exactly then) or it's overnight (then it leaves next morning at the trip's day start). To visit places in a city over several days, put them on the leg that starts at that city, order them, and mark the last stop of each day overnight (or add a hotel stop). Meals are stops too (kind meal).
Coming back to a place (the hotel after a day out, a base city): list it in 'again' with a new_id of -1, -2…, then use that new_id like a stop id in 'orders' and 'changes' (e.g. order [sight A, sight B, -1] and mark -1 overnight). add_stop refuses places already on the trip; this is the way to visit one twice.`,
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short name, e.g. 'Udaipur 1–2 Jan + Kumbhalgarh'" },
        preview_only: { type: "boolean", description: "true = just return the timetable, don't show the user a card" },
        again: {
          type: "array",
          description: "Stops to visit again later. Each copy gets new_id (a negative number you choose) for use in changes and orders.",
          items: {
            type: "object",
            properties: {
              stop_id: { type: "integer", description: "The existing stop to come back to" },
              new_id: { type: "integer", description: "Stand-in id for the second visit: -1, -2…" },
            },
            required: ["stop_id", "new_id"],
          },
        },
        changes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              stop_id: { type: "integer" },
              dwell_min: { type: "integer", description: "Minutes spent there" },
              leave_at: { type: "string", description: "Fixed leave time, YYYY-MM-DDTHH:MM in IST" },
              clear_leave_at: { type: "boolean" },
              overnight: { type: "boolean" },
              enabled: { type: "boolean" },
              priority: { type: "string", enum: ["primary", "secondary"] },
              accept: { type: "boolean", description: "Make an AI suggestion a real must-do stop" },
            },
            required: ["stop_id"],
          },
        },
        orders: {
          type: "array",
          description: "Visiting order for a leg: list ALL non-city stops of that leg in order",
          items: {
            type: "object",
            properties: {
              journey_id: { type: "integer" },
              after_city_id: { type: "integer", description: "The main city (anchor) the leg starts from" },
              stop_ids: { type: "array", items: { type: "integer" } },
            },
            required: ["journey_id", "after_city_id", "stop_ids"],
          },
        },
      },
      required: ["title"],
    },
  },
  {
    name: "propose_setup",
    description: `Change the trip's structure (what Trip Setup edits): create, edit or delete journeys; a journey's start, end and main cities ('anchors') and their order; departure times; the trip name; the car.
Journeys you don't mention stay as they are. For a journey you edit, 'cities' (when given) is its FULL ordered list: start, main cities, end. Keep an existing city with {stop_id}; add a place with {place_id} from a search, {name, lat, lng}, or just {name} (looked up). Stops near a removed city stay but may move to another leg. Deleting a journey deletes its stops too.
departure: "YYYY-MM-DDTHH:MM" in IST, or "after_previous" to leave when the previous journey ends (not for the first journey). To change only when the trip leaves, set just the first journey's departure.
Returns the resulting timetable. Use preview_only=true to check privately, then ONE call with preview_only=false shows the user a card they apply in a click (one undo step).`,
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short name, e.g. 'Return via Jaipur, leave 6 am'" },
        preview_only: { type: "boolean", description: "true = just return the timetable, don't show the user a card" },
        trip_name: { type: "string" },
        car: {
          type: "object",
          description: "Only the fields to change",
          properties: {
            name: { type: "string" },
            fuel: { type: "string", enum: ["petrol", "diesel", "cng", "ev"] },
            tank_litres: { type: "number" },
            mileage_kmpl: { type: "number" },
            reserve_pct: { type: "integer" },
            fuel_price_per_litre: { type: "number" },
          },
        },
        journeys: {
          type: "array",
          description: "Journeys to create (omit journey_id) or edit (give journey_id)",
          items: {
            type: "object",
            properties: {
              journey_id: { type: "integer", description: "Existing journey to edit; omit to create one" },
              name: { type: "string", description: "e.g. 'Going', 'Return'" },
              departure: { type: "string", description: "YYYY-MM-DDTHH:MM (IST) or 'after_previous'" },
              position: { type: "integer", description: "1-based place among the journeys; new ones go last by default" },
              cities: {
                type: "array",
                description: "FULL ordered list: start, main cities, end",
                items: {
                  type: "object",
                  properties: {
                    stop_id: { type: "integer", description: "An existing stop (keeps a city of this journey as is)" },
                    place_id: { type: "string" },
                    name: { type: "string" },
                    lat: { type: "number" },
                    lng: { type: "number" },
                    stay_min: { type: "integer", description: "Minutes at a middle city (default 60; 0 at start and end)" },
                  },
                },
              },
            },
          },
        },
        delete_journey_ids: { type: "array", items: { type: "integer" } },
      },
      required: ["title"],
    },
  },
];

/** Short label shown in the chat while a tool runs. */
export const TOOL_LABEL: Record<string, string> = {
  get_trip: "Reading the trip",
  add_stop: "Adding a suggestion",
  update_stop: "Preparing a change",
  suggest_places: "Searching places",
  search_along_route: "Searching along the route",
  search_nearby: "Searching nearby",
  get_weather: "Checking the weather",
  eta_at_point: "Working out the ETA",
  get_friend_locations: "Checking the crew",
  plan_fuel: "Planning fuel",
  propose_plan: "Drafting the plan",
  propose_setup: "Drafting the trip setup",
  web_search: "Searching the web",
};

const num = z.number().finite();
const id = z.number().int();

function toAiPlaces(ps: NearbyPlace[]): AiPlace[] {
  return ps.map((p) => ({ placeId: p.placeId, name: p.name, lat: p.lat, lng: p.lng, address: p.address, rating: p.rating }));
}

const brief = (ps: NearbyPlace[], from?: { lat: number; lng: number }) =>
  ps.slice(0, 10).map((p) => ({
    place_id: p.placeId,
    name: p.name,
    address: p.address,
    rating: p.rating,
    reviews: p.ratings,
    open_now: p.openNow,
    parking: p.parking.length ? p.parking : undefined,
    km_away: from ? Math.round(haversineMeters(from, p) / 100) / 10 : undefined,
    lat: Number(p.lat.toFixed(5)),
    lng: Number(p.lng.toFixed(5)),
  }));

/** What changes if `stops` replaces the trip's stops: distance, drive time, the first arrival that moves, and the journey end. */
async function impact(ctx: ToolCtx, stops: StopDTO[]): Promise<string | null> {
  try {
    const { plan, schedule } = await computePlan(ctx.inp, stops);
    const name = (sid: number) => stops.find((s) => s.id === sid)?.name ?? `#${sid}`;
    const parts: string[] = [];
    for (const j of ctx.inp.journeys) {
      const a = ctx.plan.journeys.find((p) => p.journeyId === j.id);
      const b = plan.journeys.find((p) => p.journeyId === j.id);
      const ja = ctx.schedule.journeys.find((x) => x.journeyId === j.id);
      const jb = schedule.journeys.find((x) => x.journeyId === j.id);
      if (!a?.ready || !b?.ready || !ja || !jb) continue;
      const bits: string[] = [];
      const dSec = b.totals.driveSec - a.totals.driveSec;
      const dM = b.totals.distanceMeters - a.totals.distanceMeters;
      if (Math.abs(dSec) >= 60 || Math.abs(dM) >= 500) bits.push(`${dM >= 0 ? "+" : "−"}${formatKm(Math.abs(dM))}, ${dSec >= 0 ? "+" : "−"}${formatDuration(Math.abs(dSec))} driving`);
      // First stop (in visiting order) whose arrival moves by 5+ minutes.
      const before = new Map(ja.stops.map((st) => [st.stopId, st.arriveAt]));
      const moved = jb.stops.find((st) => {
        const was = before.get(st.stopId);
        return st.arriveAt != null && was != null && Math.abs(st.arriveAt - was) >= 5 * 60_000;
      });
      if (moved) {
        const was = before.get(moved.stopId)!;
        const sameTime = fmtTime(moved.arriveAt!) === fmtTime(was);
        const f = sameTime || Math.abs(moved.arriveAt! - was) > 12 * 3600_000 ? fmtDateTime : fmtTime;
        bits.push(`arrive ${name(moved.stopId)} ${f(moved.arriveAt!)} instead of ${f(was)}`);
      }
      const shift = Math.round((jb.endAt - ja.endAt) / 60_000);
      const endId = jb.stops.at(-1)?.stopId;
      if (Math.abs(shift) >= 5 && endId != null && endId !== moved?.stopId) bits.push(`reach ${name(endId)} ${fmtDateTime(jb.endAt)} (${shift > 0 ? "+" : "−"}${formatDuration(Math.abs(shift) * 60)})`);
      else if (moved && Math.abs(shift) < 5) bits.push(`end of ${j.name} unchanged (absorbed by a later fixed time)`);
      if (bits.length) parts.push(`${j.name}: ${bits.join("; ")}`);
    }
    const newIssues = schedule.conflicts.filter((c) => c.level === "error" && !ctx.schedule.conflicts.some((x) => x.message === c.message));
    if (newIssues.length) parts.push(`new problem: ${newIssues[0].message}`);
    return parts.length ? parts.join(" | ") : "No change to drive time or arrivals.";
  } catch {
    return null;
  }
}

function stopOrPoint(ctx: ToolCtx, a: { stop_id?: number; near_stop_id?: number; lat?: number; lng?: number }) {
  const sid = a.stop_id ?? a.near_stop_id;
  if (sid != null) {
    const s = ctx.inp.stops.find((x) => x.id === sid);
    if (!s) throw new Error(`No stop ${sid}`);
    return { lat: s.lat, lng: s.lng, label: s.name, stop: s };
  }
  if (a.lat != null && a.lng != null) return { lat: a.lat, lng: a.lng, label: `${a.lat.toFixed(3)}, ${a.lng.toFixed(3)}`, stop: null };
  return null;
}

export async function runTool(name: string, raw: unknown, ctx: ToolCtx): Promise<unknown> {
  const input = (raw ?? {}) as Record<string, unknown>;
  switch (name) {
    case "get_trip": {
      const a = z.object({ stop_id: id.optional() }).parse(input);
      if (a.stop_id == null) return { note: "Use the snapshot in the user's message for times; this adds per-stop details.", stops: ctx.inp.stops.map((s) => ({ id: s.id, name: s.name, address: s.address, notes: s.notes, entry_per_person: s.costPerPerson, place_id: s.placeId })) };
      const s = ctx.inp.stops.find((x) => x.id === a.stop_id);
      if (!s) return { error: `No stop ${a.stop_id}` };
      const t = ctx.schedule.stopTimes.get(s.id);
      const [note] = await getNotes([placeKeyOf(s)]);
      return {
        stop: { ...s, arrive: t?.arriveAt ? fmtDateTime(t.arriveAt) : null, depart: t?.departAt ? fmtDateTime(t.departAt) : null },
        place_notes: note ? { ...note.data, generated: note.createdAt.slice(0, 10), may_be_outdated: note.stale } : "none cached — use web search if needed",
      };
    }

    case "add_stop": {
      const a = z
        .object({
          name: z.string().min(1).max(200),
          place_id: z.string().max(300).optional(),
          lat: num.optional(),
          lng: num.optional(),
          journey_id: id.optional(),
          kind: z.enum(["visit", "hotel", "meal", "fuel", "rest", "custom"]),
          priority: z.enum(["primary", "secondary"]).optional(),
          dwell_min: z.number().int().min(0).max(4320).optional(),
          reason: z.string().max(500).optional(),
        })
        .parse(input);
      let place: { name: string; address: string | null; lat: number; lng: number; placeId: string | null; state: string | null } | null = null;
      if (a.place_id) place = await placeDetails(a.place_id).catch(() => null);
      if (!place && a.lat != null && a.lng != null) place = { name: a.name, address: null, lat: a.lat, lng: a.lng, placeId: null, state: null };
      if (!place) {
        const [hit] = await textSearch(a.name);
        if (hit) place = { name: hit.name, address: hit.address, lat: hit.lat, lng: hit.lng, placeId: hit.placeId, state: null };
      }
      if (!place) return { error: "Couldn't find that place — search first and pass place_id or lat/lng" };
      const region = await getRegion();
      if (!isAllowed(region.states, place.state, place.lat, place.lng)) return { error: `Outside the trip region (${region.states.join(", ")})` };
      const dup = ctx.inp.stops.find((s) => (place!.placeId && s.placeId === place!.placeId) || haversineMeters(s, place!) < 150);
      if (dup) return { error: `Already in the trip as [${dup.id}] ${dup.name}. To come back to it later (a hotel after sightseeing, say), use propose_plan with 'again'.` };
      const row = await addStop(
        ctx.user,
        {
          journeyId: a.journey_id ?? null,
          name: place.name || a.name,
          address: place.address,
          lat: place.lat,
          lng: place.lng,
          placeId: place.placeId,
          kind: a.kind,
          priority: a.priority ?? "secondary",
          dwellMin: a.dwell_min ?? 60,
          notes: a.reason ?? null,
          source: "ai",
          state: "suggested",
        },
        true,
      );
      const stop = toStopDTO(row);
      ctx.inp.stops.push(stop);
      ctx.emit({ type: "changed" });
      // Preview as visited (an accepted optional stop is only a detour option, so it wouldn't move anything).
      const visited = ctx.inp.stops.map((s) => (s.id === stop.id ? { ...s, state: "accepted" as const, priority: "primary" as const } : s));
      return {
        added: { id: stop.id, name: stop.name, journey_id: stop.journeyId, priority: stop.priority },
        status: "suggestion — the user must accept it in the Stops panel or on the map",
        if_visited: await impact(ctx, visited),
      };
    }

    case "update_stop": {
      const a = z
        .object({ stop_id: id, enabled: z.boolean().optional(), priority: z.enum(["primary", "secondary"]).optional(), dwell_min: z.number().int().min(0).max(4320).optional(), overnight: z.boolean().optional() })
        .parse(input);
      const s = ctx.inp.stops.find((x) => x.id === a.stop_id);
      if (!s) return { error: `No stop ${a.stop_id}` };
      const patch: StopProposal["patch"] = {};
      if (a.enabled !== undefined) patch.enabled = a.enabled;
      if (a.priority) patch.priority = a.priority;
      if (a.dwell_min !== undefined) patch.dwellMin = a.dwell_min;
      if (a.overnight !== undefined) patch.overnight = a.overnight;
      if (!Object.keys(patch).length) return { error: "Nothing to change" };
      const variant = ctx.inp.stops.map((x) => (x.id === s.id ? { ...x, ...patch } : x));
      const summary = [
        patch.enabled !== undefined && (patch.enabled ? "turn on" : "turn off"),
        patch.priority && (patch.priority === "primary" ? "make must-do" : "make optional"),
        patch.dwellMin !== undefined && `stay ${formatDuration(patch.dwellMin * 60)}`,
        patch.overnight !== undefined && (patch.overnight ? "stay overnight" : "no overnight"),
      ]
        .filter(Boolean)
        .join(", ");
      const proposal: StopProposal = { id: crypto.randomUUID(), stopId: s.id, stopName: s.name, patch, summary: `${s.name}: ${summary}`, impact: await impact(ctx, variant) };
      ctx.emit({ type: "proposal", proposal });
      return { proposed: proposal.summary, impact: proposal.impact, status: "shown to the user as a preview; not applied until they click Apply" };
    }

    case "suggest_places": {
      const a = z.object({ query: z.string().min(1).max(200), near_stop_id: id.optional(), lat: num.optional(), lng: num.optional() }).parse(input);
      const at = stopOrPoint(ctx, a);
      const res = await textSearch(a.query, at ?? undefined);
      ctx.emit({ type: "places", title: a.query, places: toAiPlaces(res) });
      return { results: brief(res, at ?? undefined) };
    }

    case "search_along_route": {
      const a = z.object({ kind: z.enum(kinds), from_stop_id: id, to_stop_id: id.optional() }).parse(input);
      const js = ctx.schedule.journeys.find((j) => j.legs.some((l) => l.fromId === a.from_stop_id));
      if (!js) return { error: "That stop isn't on a scheduled route (check the stop id, or set a departure time)" };
      const i = js.legs.findIndex((l) => l.fromId === a.from_stop_id);
      const k = a.to_stop_id != null ? js.legs.findIndex((l) => l.toId === a.to_stop_id) : i;
      if (k < i) return { error: "to_stop_id must come after from_stop_id on the same journey" };
      const pts = js.legs.slice(i, k + 1).flatMap((l) => decodePolyline(l.polyline));
      const every = Math.max(1, Math.ceil(pts.length / 400));
      const res = await searchAlong(a.kind, encodePolyline(pts.filter((_, n) => n % every === 0 || n === pts.length - 1)));
      ctx.emit({ type: "places", title: `${NEARBY[a.kind].label} along the route`, places: toAiPlaces(res) });
      return { results: brief(res) };
    }

    case "search_nearby": {
      const a = z.object({ kind: z.enum(kinds), stop_id: id.optional(), lat: num.optional(), lng: num.optional(), radius_m: z.number().int().min(200).max(50_000).optional() }).parse(input);
      const at = stopOrPoint(ctx, a);
      if (!at) return { error: "Give stop_id or lat/lng" };
      const res = await searchNearby(a.kind, at, a.radius_m ?? 5000);
      ctx.emit({ type: "places", title: `${NEARBY[a.kind].label} near ${at.label}`, places: toAiPlaces(res) });
      return { results: brief(res, at) };
    }

    case "get_weather": {
      const a = z.object({ stop_id: id.optional(), lat: num.optional(), lng: num.optional(), at: z.string().optional() }).parse(input);
      const p = stopOrPoint(ctx, a);
      if (!p) return { error: "Give stop_id or lat/lng" };
      const t = a.at ? Date.parse(a.at) : p.stop ? (ctx.schedule.stopTimes.get(p.stop.id)?.arriveAt ?? ctx.schedule.stopTimes.get(p.stop.id)?.departAt ?? Date.now()) : Date.now();
      if (!Number.isFinite(t)) return { error: "Bad time" };
      const [w] = await weatherAt([{ lat: p.lat, lng: p.lng, at: t }]);
      if (!w) return { error: "No forecast for that time (only up to 16 days ahead)" };
      return { place: p.label, at: fmtDateTime(w.time), conditions: weatherLabel(w.code), temp_c: w.temp, rain_chance_pct: w.precipProb, visibility_m: w.visibility, wind_kmh: w.wind, warnings: weatherWarnings(w).map((x) => x.text) };
    }

    case "eta_at_point": {
      const a = z.object({ lat: num, lng: num }).parse(input);
      const legs = ctx.schedule.journeys.flatMap((j) => j.legs);
      const best = nearestLeg(legs, a);
      if (!best) return { error: "No scheduled route yet" };
      const name = (sid: number) => ctx.inp.stops.find((s) => s.id === sid)?.name ?? `#${sid}`;
      return {
        between: `${name(best.leg.fromId)} → ${name(best.leg.toId)}`,
        pass_at: fmtDateTime(etaAlong(best.leg, best.fraction)),
        km_from_previous_stop: Math.round((best.leg.distanceMeters * best.fraction) / 1000),
        km_off_route: Math.round(best.d / 100) / 10,
      };
    }

    case "get_friend_locations": {
      const snap = await liveSnapshot(ctx.user);
      const now = Date.now();
      const progress = computeProgress(ctx.schedule, snap.members, now);
      const name = (sid: number) => ctx.inp.stops.find((s) => s.id === sid)?.name ?? `#${sid}`;
      return {
        members: snap.members.map((m) => ({
          name: m.name,
          status: m.status,
          at: m.placeName ?? (m.lat != null ? `${m.lat.toFixed(3)}, ${m.lng!.toFixed(3)}` : null),
          last_seen_min_ago: m.at ? Math.round((now - m.at) / 60_000) : null,
          speed_kmh: m.speed != null ? Math.round(m.speed * 3.6) : null,
          battery_pct: m.battery,
        })),
        progress: progress
          ? { next_stop: name(progress.nextStopId), eta: fmtTime(progress.etaNext), planned: fmtTime(progress.plannedNext), late_min: progress.driftMin, off_route: progress.offRoute }
          : "nobody is sharing a fresh location",
      };
    }

    case "propose_plan":
      return proposePlan(input, ctx);

    case "propose_setup":
      return proposeSetup(input, ctx);

    case "plan_fuel": {
      const car = ctx.inp.car;
      if (!car || car.mileageKmpl <= 0) return { error: "No car set up (Trip Setup → car)" };
      const name = (sid: number) => ctx.inp.stops.find((s) => s.id === sid)?.name ?? `#${sid}`;
      return {
        range_km_per_tank: Math.round(rangeKm(car)),
        assumption: "full tank at the start of each journey; refuel at ~80% of range",
        refuel_points: planRefuels(ctx.schedule, car).map((r) => ({ km_into_journey: r.km, between: `${name(r.fromId)} → ${name(r.toId)}`, around: fmtDateTime(r.eta), lat: Number(r.lat.toFixed(4)), lng: Number(r.lng.toFixed(4)) })),
      };
    }
  }
  return { error: `Unknown tool ${name}` };
}

const WD = (ms: number) => new Date(ms + 330 * 60_000).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Plain timetable lines for one journey of a schedule. */
function timetable(schedule: Schedule, stops: StopDTO[], journeyId: number): string[] {
  const js = schedule.journeys.find((j) => j.journeyId === journeyId);
  if (!js) return [];
  const name = (id: number) => stops.find((s) => s.id === id)?.name ?? `#${id}`;
  return js.stops.map((st, i) => {
    const leg = js.legs.find((l) => l.toId === st.stopId && l.fromId === js.stops[i - 1]?.stopId);
    const drive = leg ? `(drive ${formatDuration(leg.durationSec)}) ` : "";
    const a = st.arriveAt != null ? `${WD(st.arriveAt)} ${fmtTime(st.arriveAt)}` : "start";
    const d = st.departAt != null ? (st.arriveAt != null && WD(st.departAt) === WD(st.arriveAt) ? fmtTime(st.departAt) : `${WD(st.departAt)} ${fmtTime(st.departAt)}`) : "end";
    const why = st.hold === "overnight" ? " overnight" : st.hold === "fixed" ? " fixed leave" : "";
    return `${drive}[${st.stopId}] ${a} → ${d} ${name(st.stopId)}${why}`;
  });
}

async function proposePlan(input: Record<string, unknown>, ctx: ToolCtx) {
  const a = z
    .object({
      title: z.string().min(1).max(200),
      preview_only: z.boolean().optional(),
      again: z
        .array(z.object({ stop_id: id, new_id: z.number().int().max(-1) }))
        .max(20)
        .optional(),
      changes: z
        .array(
          z.object({
            stop_id: z.number().int(),
            dwell_min: z.number().int().min(0).max(4320).optional(),
            leave_at: z.string().max(40).optional(),
            clear_leave_at: z.boolean().optional(),
            overnight: z.boolean().optional(),
            enabled: z.boolean().optional(),
            priority: z.enum(["primary", "secondary"]).optional(),
            accept: z.boolean().optional(),
          }),
        )
        .max(60)
        .optional(),
      orders: z.array(z.object({ journey_id: id, after_city_id: id, stop_ids: z.array(z.number().int()).min(1).max(25) })).max(10).optional(),
    })
    .parse(input);
  const batch: PlanBatch = {
    title: a.title,
    repeats: (a.again ?? []).map((r) => ({ ref: r.new_id, stopId: r.stop_id })),
    changes: (a.changes ?? []).map((c) => ({
      stopId: c.stop_id,
      dwellMin: c.dwell_min,
      fixedDepartAt: c.leave_at ? istIso(c.leave_at) : c.clear_leave_at ? null : undefined,
      overnight: c.overnight,
      enabled: c.enabled,
      priority: c.priority,
      accept: c.accept,
    })),
    orders: (a.orders ?? []).map((o) => ({ journeyId: o.journey_id, fromAnchorId: o.after_city_id, stopIds: o.stop_ids })),
  };
  let stops: StopDTO[];
  try {
    stops = applyBatch(ctx.inp.stops, batch);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { schedule } = await computePlan(ctx.inp, stops);
  const touched = new Set([...batch.repeats.map((r) => stops.find((s) => s.id === r.ref)?.journeyId), ...batch.changes.map((c) => stops.find((s) => s.id === c.stopId)?.journeyId), ...batch.orders.map((o) => o.journeyId)].filter((x): x is number => x != null));
  const table = [...touched].flatMap((jid) => [`## ${ctx.inp.journeys.find((j) => j.id === jid)?.name ?? jid}`, ...timetable(schedule, stops, jid)]);
  const problems = schedule.conflicts.filter((c) => c.level !== "info" && !ctx.schedule.conflicts.some((x) => x.message === c.message)).map((c) => c.message);
  const imp = await impact(ctx, stops);
  if (a.preview_only) return { timetable: table, new_problems: problems, impact: imp, status: "preview only — nothing shown to the user yet" };

  const name = (sid: number) => `${stops.find((s) => s.id === sid)?.name ?? `#${sid}`}${sid < 0 ? " (again)" : ""}`;
  const lines = [
    ...batch.repeats.map((r) => `Come back to ${name(r.stopId)}`),
    ...batch.orders.map((o) => `Order after ${name(o.fromAnchorId)}: ${o.stopIds.map(name).join(" → ")}`),
    ...batch.changes.map((c) => {
      const bits = [
        c.accept && "add to route",
        c.enabled !== undefined && (c.enabled ? "turn on" : "turn off"),
        c.priority && (c.priority === "primary" ? "must-do" : "optional"),
        c.dwellMin !== undefined && `stay ${formatDuration(c.dwellMin * 60)}`,
        c.fixedDepartAt && `leave ${fmtDateTime(Date.parse(c.fixedDepartAt))}`,
        c.fixedDepartAt === null && "no fixed leave time",
        c.overnight !== undefined && (c.overnight ? "overnight" : "no overnight"),
      ].filter(Boolean);
      return `${name(c.stopId)}: ${bits.join(", ")}`;
    }),
  ];
  const proposal: PlanProposal = { kind: "plan", id: crypto.randomUUID(), summary: a.title, lines, batch, impact: imp, timetable: table };
  ctx.emit({ type: "proposal", proposal });
  return { proposed: a.title, timetable: table, new_problems: problems, impact: imp, status: "shown to the user as one card; not applied until they click Apply" };
}

type AnchorIn = SetupPayload["journeys"][number]["anchors"][number];
type JourneyDraft = { id?: number; ref: number; name: string; departureAt: string | null; anchors: AnchorIn[] };

const cityIn = z.object({
  stop_id: id.optional(),
  place_id: z.string().max(300).optional(),
  name: z.string().trim().max(120).optional(),
  lat: num.min(-90).max(90).optional(),
  lng: num.min(-180).max(180).optional(),
  stay_min: z.number().int().min(0).max(4320).optional(),
});

/** Trip Setup changes as one card: journeys, their main cities, departures, trip name, car. */
async function proposeSetup(input: Record<string, unknown>, ctx: ToolCtx) {
  let a;
  try {
    a = z
      .object({
        title: z.string().min(1).max(200),
        preview_only: z.boolean().optional(),
        trip_name: z.string().trim().min(1).max(80).optional(),
        car: z
          .object({
            name: z.string().trim().min(1).max(60).optional(),
            fuel: z.enum(["petrol", "diesel", "cng", "ev"]).optional(),
            tank_litres: num.positive().max(200).optional(),
            mileage_kmpl: num.positive().max(60).optional(),
            reserve_pct: z.number().int().min(5).max(50).optional(),
            fuel_price_per_litre: num.positive().max(500).optional(),
          })
          .optional(),
        journeys: z
          .array(
            z.object({
              journey_id: id.optional(),
              name: z.string().trim().min(1).max(40).optional(),
              departure: z.string().trim().max(40).optional(),
              position: z.number().int().min(1).max(6).optional(),
              cities: z.array(cityIn).min(2).max(12).optional(),
            }),
          )
          .max(6)
          .optional(),
        delete_journey_ids: z.array(id).max(6).optional(),
      })
      .parse(input);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { inp } = ctx;
  const anchorsOf = (jid: number) => inp.stops.filter((s) => s.journeyId === jid && s.kind === "anchor").sort((x, y) => x.order - y.order);
  const toAnchorIn = (s: StopDTO): AnchorIn => ({ id: s.id, name: s.name, address: s.address, lat: s.lat, lng: s.lng, placeId: s.placeId, dwellMin: s.dwellMin });
  const oldJourneys = [...inp.journeys].sort((x, y) => x.order - y.order);
  let drafts: JourneyDraft[] = oldJourneys.map((j) => ({ id: j.id, ref: j.id, name: j.name, departureAt: j.departureAt, anchors: anchorsOf(j.id).map(toAnchorIn) }));

  const resolveCity = async (c: z.infer<typeof cityIn>, journeyId: number | undefined, i: number, n: number): Promise<AnchorIn> => {
    const middle = i > 0 && i < n - 1;
    const stay = (old?: number) => c.stay_min ?? (old != null && !(old === 0 && middle) ? old : undefined);
    if (c.stop_id != null) {
      const s = inp.stops.find((x) => x.id === c.stop_id);
      if (!s) throw new Error(`No stop ${c.stop_id}`);
      const keep = s.kind === "anchor" && s.journeyId === journeyId;
      return { ...(keep ? { id: s.id } : {}), name: s.name, address: s.address, lat: s.lat, lng: s.lng, placeId: s.placeId, dwellMin: keep ? stay(s.dwellMin) : stay() };
    }
    if (c.place_id) {
      const p = await placeDetails(c.place_id).catch(() => null);
      if (!p) throw new Error(`Couldn't look up place ${c.place_id}`);
      return { name: c.name || p.name, address: p.address, lat: p.lat, lng: p.lng, placeId: p.placeId, state: p.state, dwellMin: stay() };
    }
    if (c.lat != null && c.lng != null && c.name) return { name: c.name, lat: c.lat, lng: c.lng, dwellMin: stay() };
    if (c.name) {
      const [hit] = await textSearch(c.name);
      if (!hit) throw new Error(`Couldn't find "${c.name}" — search for it first and pass place_id or lat/lng`);
      return { name: hit.name, address: hit.address, lat: hit.lat, lng: hit.lng, placeId: hit.placeId, dwellMin: stay() };
    }
    throw new Error("Each city needs stop_id, place_id, or a name");
  };
  const departureOf = (d: string) => (d === "after_previous" ? null : istIso(d));

  const lines: string[] = [];
  try {
    for (const jid of a.delete_journey_ids ?? []) {
      const j = oldJourneys.find((x) => x.id === jid);
      if (!j) throw new Error(`No journey ${jid}`);
      drafts = drafts.filter((d) => d.id !== jid);
      const n = inp.stops.filter((s) => s.journeyId === jid && s.kind !== "anchor").length;
      lines.push(`Delete journey ${j.name}${n ? ` and its ${n} stop${n > 1 ? "s" : ""}` : ""}`);
    }
    const moves: { d: JourneyDraft; position: number }[] = [];
    for (const [k, e] of (a.journeys ?? []).entries()) {
      let d: JourneyDraft;
      if (e.journey_id != null) {
        const found = drafts.find((x) => x.id === e.journey_id);
        if (!found) throw new Error(`No journey ${e.journey_id}${a.delete_journey_ids?.includes(e.journey_id) ? " (you are deleting it)" : ""}`);
        d = found;
      } else {
        if (!e.name || !e.cities) throw new Error("A new journey needs a name and cities (start … end)");
        d = { ref: -(k + 1), name: e.name, departureAt: null, anchors: [] };
        drafts.push(d);
      }
      const what: string[] = [];
      if (e.name && e.name !== d.name && d.id != null) what.push(`rename to ${e.name}`);
      if (e.name) d.name = e.name;
      if (e.departure !== undefined) {
        const dep = departureOf(e.departure);
        if (dep !== d.departureAt || d.id == null) what.push(dep ? `leave ${fmtDateTime(Date.parse(dep))}` : "leave when the previous journey ends");
        d.departureAt = dep;
      }
      if (e.cities) {
        const list = await Promise.all(e.cities.map((c, i) => resolveCity(c, d.id, i, e.cities!.length)));
        const before = d.anchors.map((x) => `${x.name}|${x.lat}|${x.lng}`).join(">");
        const oldStay = new Map(d.anchors.map((x) => [x.id, x.dwellMin]));
        d.anchors = list;
        if (list.map((x) => `${x.name}|${x.lat}|${x.lng}`).join(">") !== before) what.push(list.map((x) => x.name).join(" → "));
        for (const [i, x] of list.entries()) {
          const middle = i > 0 && i < list.length - 1;
          if (middle && x.id != null && x.dwellMin != null && x.dwellMin !== oldStay.get(x.id)) what.push(`stay ${formatDuration(x.dwellMin * 60)} in ${x.name}`);
        }
      }
      if (e.position != null) moves.push({ d, position: e.position });
      if (d.id == null) lines.push(`New journey ${d.name}: ${what.join("; ")}`);
      else if (what.length) lines.push(`${d.name}: ${what.join("; ")}`);
    }
    for (const m of moves) {
      drafts = drafts.filter((x) => x !== m.d);
      drafts.splice(Math.min(m.position - 1, drafts.length), 0, m.d);
      lines.push(`${m.d.name}: journey ${drafts.indexOf(m.d) + 1} of ${drafts.length}`);
    }
    if (!drafts.length) throw new Error("A trip needs at least one journey");
    if (!drafts[0].departureAt) throw new Error(`The first journey (${drafts[0].name}) needs a departure time`);
  } catch (e) {
    return { error: (e as Error).message };
  }

  const oldCar = inp.car;
  const c = a.car ?? {};
  const car = {
    name: c.name ?? oldCar?.name,
    fuel: c.fuel ?? oldCar?.fuel,
    tankLitres: c.tank_litres ?? oldCar?.tankLitres,
    mileageKmpl: c.mileage_kmpl ?? oldCar?.mileageKmpl,
    reservePct: c.reserve_pct ?? oldCar?.reservePct,
    fuelPricePerLitre: c.fuel_price_per_litre ?? oldCar?.fuelPricePerLitre,
  };
  const carBits = [
    c.name && c.name !== oldCar?.name && `name ${c.name}`,
    c.fuel && c.fuel !== oldCar?.fuel && c.fuel,
    c.tank_litres != null && c.tank_litres !== oldCar?.tankLitres && `tank ${c.tank_litres} L`,
    c.mileage_kmpl != null && c.mileage_kmpl !== oldCar?.mileageKmpl && `${c.mileage_kmpl} km/L`,
    c.reserve_pct != null && c.reserve_pct !== oldCar?.reservePct && `reserve ${c.reserve_pct}%`,
    c.fuel_price_per_litre != null && c.fuel_price_per_litre !== oldCar?.fuelPricePerLitre && `fuel ₹${c.fuel_price_per_litre}/L`,
  ].filter(Boolean);
  if (carBits.length) lines.unshift(`Car: ${carBits.join(", ")}`);
  if (a.trip_name && a.trip_name !== inp.trip.name) lines.unshift(`Rename the trip to ${a.trip_name}`);

  const parsed = setupSchema.safeParse({
    name: a.trip_name ?? inp.trip.name,
    car,
    journeys: drafts.map((d) => ({ ...(d.id != null ? { id: d.id } : {}), name: d.name, departureAt: d.departureAt, anchors: d.anchors })),
  });
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return { error: oldCar || a.car ? msg : `No car set up yet — give the car's name, fuel, tank_litres, mileage_kmpl, reserve_pct and fuel_price_per_litre. (${msg})` };
  }
  const setup = parsed.data;

  // Preview: the trip as it would be, with stand-in ids for new journeys and cities.
  let nextId = -1000;
  const journeys2: JourneyDTO[] = drafts.map((d, i) => ({ id: d.id ?? d.ref, name: d.name, order: i, departureAt: d.departureAt }));
  const kept = new Set(journeys2.map((j) => j.id));
  const stops2: StopDTO[] = inp.stops.filter((s) => s.kind !== "anchor" && kept.has(s.journeyId));
  for (const [k, d] of drafts.entries()) {
    for (const [i, x] of d.anchors.entries()) {
      const old = x.id != null ? inp.stops.find((s) => s.id === x.id) : undefined;
      const base: StopDTO = old ?? {
        id: 0,
        journeyId: 0,
        name: "",
        address: null,
        lat: 0,
        lng: 0,
        placeId: null,
        kind: "anchor",
        enabled: true,
        priority: "primary",
        order: 0,
        orderLocked: false,
        segment: null,
        dwellMin: 0,
        fixedDepartAt: null,
        overnight: false,
        costPerPerson: null,
        notes: null,
        phone: null,
        website: null,
        source: "manual",
        state: "accepted",
      };
      stops2.push({
        ...base,
        id: old?.id ?? nextId--,
        journeyId: journeys2[k].id,
        kind: "anchor",
        name: x.name,
        address: x.address ?? null,
        lat: x.lat,
        lng: x.lng,
        placeId: x.placeId ?? null,
        order: i,
        dwellMin: x.dwellMin ?? (i === 0 || i === d.anchors.length - 1 ? 0 : 60),
      });
    }
  }
  const car2: CarDTO = { id: oldCar?.id ?? 0, ...setup.car };
  const inp2 = { ...inp, trip: { ...inp.trip, name: setup.name, departureAt: new Date(setup.journeys[0].departureAt!) }, journeys: journeys2, car: car2 };
  let schedule: Schedule;
  try {
    ({ schedule } = await computePlan(inp2, stops2));
  } catch (e) {
    return { error: `Couldn't route it: ${(e as Error).message}` };
  }
  const table = journeys2.flatMap((j) => [`## ${j.name}`, ...timetable(schedule, stops2, j.id)]);
  const problems = schedule.conflicts.filter((x) => x.level !== "info" && !ctx.schedule.conflicts.some((y) => y.message === x.message)).map((x) => x.message);
  const endBefore = ctx.schedule.journeys.at(-1)?.endAt;
  const endAfter = schedule.journeys.at(-1)?.endAt;
  const impact = endAfter != null ? `Trip ends ${fmtDateTime(endAfter)}${endBefore != null && Math.abs(endAfter - endBefore) >= 5 * 60_000 ? ` instead of ${fmtDateTime(endBefore)}` : ""}` : null;
  if (!lines.length) return { error: "That changes nothing" };
  if (a.preview_only) return { timetable: table, new_problems: problems, impact, changes: lines, status: "preview only — nothing shown to the user yet" };

  const proposal: SetupProposal = { kind: "setup", id: crypto.randomUUID(), summary: a.title, lines, setup, impact, timetable: table };
  ctx.emit({ type: "proposal", proposal });
  return { proposed: a.title, changes: lines, timetable: table, new_problems: problems, impact, status: "shown to the user as one card; not applied until they click Apply" };
}
