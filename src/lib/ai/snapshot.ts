import "server-only";
// A compact, plain-text picture of the trip for the co-pilot: cheap in tokens, easy to cite by id.

import { formatDuration, formatKm } from "@/lib/format";
import { fmtDateTime, fmtTime, type Schedule } from "@/lib/trip/schedule";
import type { StopDTO, TravellerDTO, TripPlan } from "@/lib/trip/types";
import type { PlanInputs } from "@/lib/trip/plan-server";

const WD = (ms: number) => new Date(ms + 330 * 60_000).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });

export function tripSnapshot(inp: PlanInputs, plan: TripPlan, schedule: Schedule, opts: { travellers: TravellerDTO[]; detail?: boolean }) {
  const { trip, journeys, stops, car } = inp;
  const byId = new Map(stops.map((s) => [s.id, s]));
  const name = (id: number) => byId.get(id)?.name ?? `#${id}`;
  const L: string[] = [];
  L.push(`Trip "${trip.name}". Times are IST.`);
  if (car) L.push(`Car: ${car.name}, ${car.fuel}, tank ${car.tankLitres} L, ${car.mileageKmpl} km/L, reserve ${car.reservePct}%, fuel ₹${car.fuelPricePerLitre}/L.`);
  const on = opts.travellers.filter((t) => t.onTrip);
  if (on.length) L.push(`Crew on trip: ${on.map((t) => t.name).join(", ")}.`);
  if (!schedule.ready) L.push(`Schedule: ${schedule.reason ?? "not ready"}.`);

  for (const j of journeys) {
    const p = plan.journeys.find((x) => x.journeyId === j.id);
    const js = schedule.journeys.find((x) => x.journeyId === j.id);
    L.push("");
    const dep = j.departureAt ? `departure set to ${fmtDateTime(Date.parse(j.departureAt))}` : "departure: when the previous journey ends";
    L.push(`## Journey ${j.id} "${j.name}"${p?.ready ? ` — ${formatKm(p.totals.distanceMeters)}, ${formatDuration(p.totals.driveSec)} driving` : ""}${js ? `, ${fmtDateTime(js.startAt)} → ${fmtDateTime(js.endAt)}` : ""} (${dep})`);
    if (js) {
      for (const [i, st] of js.stops.entries()) {
        const s = byId.get(st.stopId);
        if (!s) continue;
        const leg = js.legs.find((l) => l.toId === st.stopId && l.fromId === js.stops[i - 1]?.stopId);
        if (leg) L.push(`   ↓ ${formatDuration(leg.durationSec)}, ${formatKm(leg.distanceMeters)}${leg.night ? ", night" : ""}${leg.fog ? ", fog risk" : ""}`);
        const when =
          st.arriveAt != null && st.departAt != null
            ? `${WD(st.arriveAt)} ${fmtTime(st.arriveAt)}–${WD(st.departAt) !== WD(st.arriveAt) || st.departAt - st.arriveAt > 86_400_000 ? `${WD(st.departAt)} ` : ""}${fmtTime(st.departAt)}`
            : st.departAt != null
              ? `depart ${WD(st.departAt)} ${fmtTime(st.departAt)}`
              : st.arriveAt != null
                ? `arrive ${WD(st.arriveAt)} ${fmtTime(st.arriveAt)}`
                : "";
        L.push(`[${s.id}] ${when} ${s.name} (${describe(s)}${st.hold === "overnight" ? ", overnight" : ""})`);
      }
    } else if (p?.ready) {
      for (const id of p.sequence) L.push(`[${id}] ${name(id)} (${describe(byId.get(id))})`);
    }
    const detours = p?.detours ?? [];
    if (detours.length) L.push(`Optional, not on route: ${detours.map((d) => `[${d.stopId}] ${name(d.stopId)} +${Math.round(d.extraSec / 60)}min detour`).join("; ")}`);
    const sugg = stops.filter((s) => s.journeyId === j.id && s.enabled && s.state === "suggested");
    if (sugg.length) L.push(`AI suggestions awaiting approval: ${sugg.map((s) => `[${s.id}] ${s.name}`).join("; ")}`);
    const off = stops.filter((s) => s.journeyId === j.id && !s.enabled);
    if (off.length) L.push(`Turned off: ${off.map((s) => `[${s.id}] ${s.name}`).join("; ")}`);
  }

  const issues = schedule.conflicts.filter((c) => c.level !== "info");
  if (issues.length) {
    L.push("");
    L.push("## Schedule problems");
    for (const c of issues.slice(0, 8)) L.push(`- ${c.level}: ${c.message}`);
  }
  if (opts.detail) {
    L.push("");
    L.push("## Stop details");
    for (const s of stops) {
      const extra = [s.address, s.notes && `notes: ${s.notes}`, s.costPerPerson != null && `entry ₹${s.costPerPerson}/person`, s.placeId && `place_id ${s.placeId}`].filter(Boolean);
      if (extra.length) L.push(`[${s.id}] ${s.name}: ${extra.join(" · ")}`);
    }
  }
  return L.join("\n");
}

function describe(s: StopDTO | undefined) {
  if (!s) return "?";
  if (s.kind === "anchor") return "city";
  return `${s.kind}, ${s.priority === "primary" ? "must-do" : "optional"}, stay ${s.dwellMin}m`;
}
