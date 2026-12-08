// Exports: calendar (.ics), route (GPX) and a plain-text itinerary. Pure; runs in the browser.

import { formatDuration, formatKm } from "@/lib/format";
import { decodePolyline } from "@/lib/geo/polyline";
import { fmtDate, fmtTime, istDay, type Schedule } from "./schedule";
import type { TripBundle, TripPlan } from "./types";

const icsDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545 line folding at 75 octets. */
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let n = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (n + len > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      n = 0;
    }
    cur += ch;
    n += len;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function buildIcs(bundle: TripBundle, schedule: Schedule) {
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const stamp = icsDate(Date.now());
  const ev: string[][] = [];
  const add = (uid: string, start: number, end: number, summary: string, extra: string[] = []) =>
    ev.push(["BEGIN:VEVENT", `UID:${uid}@hail-marry`, `DTSTAMP:${stamp}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(Math.max(end, start + 60_000))}`, `SUMMARY:${esc(summary)}`, ...extra, "END:VEVENT"]);
  for (const js of schedule.journeys) {
    for (const l of js.legs) {
      const a = byId.get(l.fromId);
      const b = byId.get(l.toId);
      if (!a || !b) continue;
      add(`leg-${l.fromId}-${l.toId}`, l.departAt, l.arriveAt, `🚗 ${a.name} → ${b.name}`, [
        `DESCRIPTION:${esc(`${formatDuration(l.durationSec)}, ${formatKm(l.distanceMeters)}${l.night ? " · night driving" : ""}${l.fog ? " · fog risk" : ""}\nhttps://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}&travelmode=driving`)}`,
        "TRANSP:OPAQUE",
      ]);
    }
    for (const st of js.stops) {
      const s = byId.get(st.stopId);
      if (!s || st.arriveAt == null || st.departAt == null) continue;
      const brief = s.kind === "anchor" && st.hold !== "overnight" && st.hold !== "hotel" && st.departAt - st.arriveAt < 30 * 60_000;
      if (brief) continue;
      add(`stop-${s.id}`, st.arriveAt, st.departAt, `📍 ${s.name}`, [`LOCATION:${esc(s.address ?? s.name)}`, `GEO:${s.lat.toFixed(6)};${s.lng.toFixed(6)}`, ...(s.notes ? [`DESCRIPTION:${esc(s.notes)}`] : [])]);
    }
  }
  for (const b of bundle.bookings) {
    if (!b.startsAt) continue;
    const start = Date.parse(b.startsAt);
    const end = b.endsAt ? Date.parse(b.endsAt) : start + 3600_000;
    const desc = [b.provider, b.confirmationNo && `Ref ${b.confirmationNo}`, b.phone, b.address].filter(Boolean).join("\n");
    // Hotels: just check-in as an hour-long event (a multi-day block clutters calendars).
    add(`booking-${b.id}`, start, b.type === "hotel" ? start + 3600_000 : end, `${b.type === "hotel" ? "🏨 Check in: " : "🎟 "}${b.title}`, desc ? [`DESCRIPTION:${esc(desc)}`] : []);
  }
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hail Marry//Trip//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${esc(bundle.trip?.name ?? "Trip")}`, ...ev.flat(), "END:VCALENDAR"];
  return lines.map(fold).join("\r\n") + "\r\n";
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function buildGpx(bundle: TripBundle, plan: TripPlan | null | undefined) {
  const routed = new Set(plan?.journeys.flatMap((j) => j.sequence) ?? []);
  const wpts = bundle.stops
    .filter((s) => routed.has(s.id))
    .map((s) => `  <wpt lat="${s.lat.toFixed(6)}" lon="${s.lng.toFixed(6)}"><name>${xml(s.name)}</name>${s.address ? `<desc>${xml(s.address)}</desc>` : ""}</wpt>`);
  const trks = (plan?.journeys ?? [])
    .filter((j) => j.ready)
    .map((j) => {
      const name = bundle.journeys.find((x) => x.id === j.journeyId)?.name ?? "Route";
      const pts = j.segments.flatMap((sg) => sg.legs.flatMap((l) => decodePolyline(l.polyline)));
      return `  <trk><name>${xml(name)}</name><trkseg>\n${pts.map((p) => `    <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"/>`).join("\n")}\n  </trkseg></trk>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Hail Marry" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${xml(bundle.trip?.name ?? "Trip")}</name></metadata>\n${wpts.join("\n")}\n${trks.join("\n")}\n</gpx>\n`;
}

/** Plain text, day by day — easy to paste into WhatsApp. */
export function buildItineraryText(bundle: TripBundle, schedule: Schedule) {
  if (!schedule.ready) return `${bundle.trip?.name ?? "Trip"}\n\n${schedule.reason ?? "Schedule not ready."}`;
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const out: string[] = [`*${bundle.trip?.name ?? "Trip"}*`];
  let lastDay = -1;
  for (const js of schedule.journeys) {
    out.push("", `— ${bundle.journeys.find((j) => j.id === js.journeyId)?.name ?? "Journey"} —`);
    for (const [i, st] of js.stops.entries()) {
      const s = byId.get(st.stopId);
      if (!s) continue;
      const leg = js.legs.find((l) => l.toId === st.stopId && l.fromId === js.stops[i - 1]?.stopId);
      const t = st.arriveAt ?? st.departAt!;
      const d = istDay(leg?.departAt ?? t) - schedule.startDay + 1;
      if (d !== lastDay) {
        lastDay = d;
        out.push("", `*Day ${d} · ${fmtDate(leg?.departAt ?? t)}*`);
      }
      if (leg) out.push(`   🚗 ${formatDuration(leg.durationSec)} · ${formatKm(leg.distanceMeters)}${leg.night ? " · night" : ""}`);
      const when = st.arriveAt != null && st.departAt != null ? `${fmtTime(st.arriveAt)}–${fmtTime(st.departAt)}` : st.departAt != null ? `leave ${fmtTime(st.departAt)}` : `arrive ${fmtTime(st.arriveAt!)}`;
      const night = st.hold === "overnight" || st.hold === "hotel" ? " (overnight)" : "";
      out.push(`${when}  ${s.name}${night}`);
      for (const b of bundle.bookings.filter((x) => x.stopId === s.id && !x.masked)) out.push(`   🎫 ${b.title}${b.startsAt ? ` · ${fmtTime(Date.parse(b.startsAt))}` : ""}${b.confirmationNo ? ` · ref ${b.confirmationNo}` : ""}`);
    }
  }
  out.push("", "Times in IST · via Hail Marry");
  return out.join("\n");
}

export function download(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
