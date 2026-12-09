"use client";

import { BedDouble, CalendarClock, Car, Ticket, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDuration, formatKm } from "@/lib/format";
import { fmtTime, istDay, type Schedule } from "@/lib/trip/schedule";
import type { TripBundle } from "@/lib/trip/types";
import { DAYPART_INFO, DAYPARTS, type DayPart } from "@/lib/trip/daypart";
import { cn } from "@/lib/utils";
import { useWeather } from "@/components/tools/use-weather";
import { WeatherChip } from "@/components/tools/weather-chip";
import type { HourWeather } from "@/lib/geo/weather-types";
import { useUI } from "./store";
import type { ViewData } from "./use-trip";

const DAY = 86_400_000;
const IST = 330 * 60_000;
const dayStartMs = (d: number) => d * DAY - IST;

type Block = {
  key: string;
  kind: "drive" | "visit" | "night" | "slot";
  from: number;
  to: number;
  label: string;
  color: string;
  stopId: number | null;
};

type AgendaItem = { at: number; text: string; sub?: string; w?: HourWeather | null; stopId: number | null; icon: "start" | "stop" | "drive" | "night" | "slot" | "end"; color: string };

/** The trip laid out in days and hours: one 24-hour bar per day plus a short agenda. */
export function ItineraryView({ bundle, view, schedule }: { bundle: TripBundle; view: ViewData; schedule: Schedule }) {
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  const now = useNow(60_000);
  const weather = useWeather(bundle, schedule);
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const colorOf = view.colorOf;

  if (!schedule.ready) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
        <CalendarClock className="size-6 text-primary" />
        {schedule.reason}
      </div>
    );
  }

  const blocks: Block[] = [];
  const agenda: AgendaItem[] = [];
  for (const js of schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId))) {
    const color = colorOf(js.journeyId);
    const jName = bundle.journeys.find((j) => j.id === js.journeyId)?.name ?? "";
    for (const [i, st] of js.stops.entries()) {
      const s = byId.get(st.stopId);
      const name = s?.name ?? "?";
      if (st.hold === "start" && st.departAt != null) {
        agenda.push({ at: st.departAt, text: `Leave ${name}`, sub: bundle.journeys.length > 1 ? jName : undefined, stopId: st.stopId, icon: "start", color });
      }
      if (st.arriveAt != null && st.departAt != null) {
        const night = st.hold === "overnight" || st.hold === "hotel";
        blocks.push({ key: `s${st.stopId}`, kind: night ? "night" : st.hold === "slot" ? "slot" : "visit", from: st.arriveAt, to: st.departAt, label: name, color, stopId: st.stopId });
        agenda.push({
          at: st.arriveAt,
          text: name,
          sub: `${fmtTime(st.arriveAt)}–${fmtTime(st.departAt)} · ${night ? "overnight" : formatDuration((st.departAt - st.arriveAt) / 1000)}${st.waitMin ? ` · wait ${st.waitMin}m` : ""}`,
          stopId: st.stopId,
          w: weather[`s${st.stopId}`],
          icon: night ? "night" : st.hold === "slot" ? "slot" : "stop",
          color,
        });
      }
      if (st.hold === "end" && st.arriveAt != null) {
        agenda.push({ at: st.arriveAt, text: `Arrive ${name}`, sub: bundle.journeys.length > 1 ? `end of ${jName}` : "end", stopId: st.stopId, icon: "end", color });
      }
      const leg = js.legs.find((l) => l.toId === js.stops[i + 1]?.stopId && l.fromId === st.stopId);
      if (leg) {
        const to = byId.get(leg.toId)?.name ?? "?";
        blocks.push({ key: `l${leg.fromId}-${leg.toId}`, kind: "drive", from: leg.departAt, to: leg.arriveAt, label: `→ ${to}`, color, stopId: null });
        agenda.push({
          at: leg.departAt,
          text: `Drive to ${to}`,
          sub: `${formatDuration(leg.durationSec)} · ${formatKm(leg.distanceMeters)}${leg.night ? " · night" : ""}${leg.fog ? " · fog risk" : ""}`,
          stopId: null,
          w: weather[`l${leg.fromId}-${leg.toId}`],
          icon: "drive",
          color,
        });
      }
    }
  }
  if (!blocks.length && !agenda.length) return null;

  const first = istDay(Math.min(...[...blocks.map((b) => b.from), ...agenda.map((a) => a.at)]));
  const last = istDay(Math.max(...[...blocks.map((b) => b.to), ...agenda.map((a) => a.at)]));
  const days = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const pick = (stopId: number | null) => {
    if (!stopId) return;
    const s = byId.get(stopId);
    select({ kind: "stop", stopId });
    if (s) flyTo({ lat: s.lat, lng: s.lng, zoom: 11 });
  };
  const nightStart = hm(bundle.timing.nightStart);
  const nightEnd = hm(bundle.timing.nightEnd);

  return (
    <div className="mx-auto max-w-5xl space-y-3 p-3 pb-28 md:p-4 md:pb-28">
      <div className="sticky top-0 z-[2] -mx-1 flex items-end bg-background/90 px-1 pb-1 pt-1 backdrop-blur">
        <div className="hidden w-28 shrink-0 md:block" />
        <div className="relative h-8 flex-1 font-mono text-[10px] text-muted-foreground">
          {DAYPARTS.map((p) => (
            <span
              key={p.from}
              className="absolute top-0 flex h-3.5 items-center justify-center overflow-hidden rounded-sm text-[9px] uppercase tracking-wider"
              style={{ left: `${(p.from / 24) * 100}%`, width: `${((p.to - p.from) / 24) * 100}%`, background: `${p.color}26`, color: p.color }}
              title={`${p.label} · ${DAYPART_INFO[p.part].hours}`}
            >
              {p.to - p.from >= 4 ? p.label : DAYPART_INFO[p.part].emoji}
            </span>
          ))}
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
            <span key={h} className="absolute bottom-0 -translate-x-1/2" style={{ left: `${(h / 24) * 100}%` }}>
              {String(h % 24).padStart(2, "0")}
            </span>
          ))}
        </div>
      </div>

      {days.map((d) => {
        const idx = d - schedule.startDay + 1;
        const start = dayStartMs(d);
        const end = start + DAY;
        const mine = blocks.filter((b) => b.to > start && b.from < end);
        const items = agenda.filter((a) => istDay(a.at) === d).sort((a, b) => a.at - b.at);
        const summary = schedule.days.find((x) => x.day === idx);
        const pct = (t: number) => ((Math.min(Math.max(t, start), end) - start) / DAY) * 100;
        return (
          <section key={d} className="hud p-3">
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-mono text-sm font-semibold text-primary">DAY {idx}</span>
              <span className="text-sm">{new Date(start + IST).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })}</span>
              {summary ? (
                <span className={cn("ml-auto font-mono text-[11px]", summary.overLimit ? "text-warning" : "text-muted-foreground")}>
                  {summary.overLimit && <TriangleAlert className="mr-1 inline size-3" />}
                  {formatDuration(summary.driveSec)} driving · {formatKm(summary.distanceMeters)}
                </span>
              ) : (
                <span className="ml-auto font-mono text-[11px] text-muted-foreground">no driving</span>
              )}
            </div>
            <div className="flex items-start gap-3">
              <div className="hidden w-28 shrink-0 md:block" />
              <div className="relative h-9 flex-1 overflow-hidden rounded-md border border-border bg-muted/20">
                {/* Time of day: morning / afternoon / evening / night */}
                {DAYPARTS.map((p) => (
                  <div key={p.from} className="absolute inset-y-0" style={{ left: `${(p.from / 24) * 100}%`, width: `${((p.to - p.from) / 24) * 100}%`, background: `${p.color}14` }} />
                ))}
                {/* Night-driving window (from Trip settings) */}
                <div className="absolute bottom-0 h-0.5 bg-sky-400/50" style={{ left: 0, width: `${(nightEnd / 24) * 100}%` }} />
                <div className="absolute bottom-0 right-0 h-0.5 bg-sky-400/50" style={{ width: `${((24 - nightStart) / 24) * 100}%` }} />
                {[3, 6, 9, 12, 15, 18, 21].map((h) => (
                  <div key={h} className="absolute inset-y-0 w-px bg-border/60" style={{ left: `${(h / 24) * 100}%` }} />
                ))}
                {mine.map((b) => {
                  const left = pct(b.from);
                  const width = Math.max(0.4, pct(b.to) - left);
                  return (
                    <button
                      key={b.key}
                      title={`${b.label} · ${fmtTime(b.from)}–${fmtTime(b.to)}`}
                      onClick={() => pick(b.stopId)}
                      className={cn(
                        "absolute flex items-center overflow-hidden whitespace-nowrap rounded-sm px-1 text-left text-[10px] leading-none",
                        b.kind === "drive" ? "inset-y-2.5 text-background" : "inset-y-1 border",
                        b.kind === "night" && "border-indigo-400/40 bg-indigo-400/15 text-indigo-200",
                        (b.kind === "visit" || b.kind === "slot") && "bg-background/70 text-foreground",
                        !b.stopId && "cursor-default",
                      )}
                      style={{
                        left: `${left}%`,
                        width: `${width}%`,
                        ...(b.kind === "drive"
                          ? { background: `repeating-linear-gradient(135deg, ${b.color}, ${b.color} 6px, ${b.color}cc 6px, ${b.color}cc 12px)` }
                          : b.kind !== "night"
                            ? { borderColor: b.color }
                            : {}),
                      }}
                    >
                      {width > 7 && <span className="truncate">{b.label}</span>}
                    </button>
                  );
                })}
                {now >= start && now < end && <div className="absolute inset-y-0 w-0.5 bg-destructive shadow-[0_0_6px] shadow-destructive" style={{ left: `${pct(now)}%` }} title="Now" />}
              </div>
            </div>
            <PartSummary blocks={mine} start={start} />
            {items.length > 0 && (
              <ol className="mt-2 space-y-0.5 md:pl-[7.75rem]">
                {items.map((a, i) => (
                  <li key={i}>
                    <button
                      onClick={() => pick(a.stopId)}
                      disabled={!a.stopId}
                      className="flex w-full items-center gap-2 rounded px-1 py-1 text-left text-sm enabled:hover:bg-muted/40"
                    >
                      <span className="w-11 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{fmtTime(a.at)}</span>
                      <AgendaIcon icon={a.icon} color={a.color} />
                      <span className="min-w-0 flex-1 truncate">{a.text}</span>
                      <WeatherChip w={a.w} className="shrink-0" />
                      {a.sub && <span className="hidden shrink-0 font-mono text-[11px] text-muted-foreground sm:inline">{a.sub}</span>}
                    </button>
                    {a.sub && <div className="pl-[4.4rem] font-mono text-[10px] text-muted-foreground sm:hidden">{a.sub}</div>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-muted-foreground">
        <Legend className="h-1.5 w-5 rounded-sm bg-primary" label="driving" />
        <Legend className="h-3 w-5 rounded-sm border border-primary bg-background/70" label="visit / stop" />
        <Legend className="h-3 w-5 rounded-sm border border-indigo-400/40 bg-indigo-400/15" label="night / hotel" />
        <Legend className="h-0.5 w-5 bg-sky-400/50" label={`night-driving hours (${bundle.timing.nightStart}–${bundle.timing.nightEnd})`} />
        {(["morning", "afternoon", "evening", "night"] as DayPart[]).map((p) => (
          <span key={p} className="inline-flex items-center gap-1.5">
            <span className="h-3 w-5 rounded-sm" style={{ background: `${DAYPART_INFO[p].color}33` }} /> {DAYPART_INFO[p].label} {DAYPART_INFO[p].hours}
          </span>
        ))}
        <span>Times in IST</span>
      </div>
    </div>
  );
}

/** One line per day: what each part of the day is spent on (driving / at a stop / sleeping). */
function PartSummary({ blocks, start }: { blocks: Block[]; start: number }) {
  const HOUR = 3_600_000;
  const parts = (["morning", "afternoon", "evening", "night"] as DayPart[]).map((part) => {
    const ranges = DAYPARTS.filter((p) => p.part === part).map((p) => [start + p.from * HOUR, start + p.to * HOUR] as const);
    const total = { drive: 0, visit: 0, night: 0 };
    for (const b of blocks) {
      const k = b.kind === "drive" ? "drive" : b.kind === "night" ? "night" : "visit";
      for (const [a, z] of ranges) total[k] += Math.max(0, Math.min(b.to, z) - Math.max(b.from, a));
    }
    return { part, ...total };
  });
  if (!parts.some((p) => p.drive || p.visit || p.night)) return null;
  const h = (ms: number) => formatDuration(Math.round(ms / 60_000) * 60);
  return (
    <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4 md:ml-[7.75rem]">
      {parts.map((p) => {
        const info = DAYPART_INFO[p.part];
        const bits = [p.drive && `🚗 ${h(p.drive)}`, p.visit && `📍 ${h(p.visit)}`, p.night && `🛏 ${h(p.night)}`].filter(Boolean);
        return (
          <div key={p.part} className="rounded-sm border-l-2 px-1.5 py-0.5 text-[10px]" style={{ borderColor: info.color, background: `${info.color}0d` }}>
            <div className="font-mono uppercase tracking-wider" style={{ color: info.color }}>
              {info.emoji} {info.label}
            </div>
            <div className="font-mono text-muted-foreground">{bits.length ? bits.join(" · ") : "free"}</div>
          </div>
        );
      })}
    </div>
  );
}

function AgendaIcon({ icon, color }: { icon: AgendaItem["icon"]; color: string }) {
  const cls = "size-3.5 shrink-0";
  if (icon === "drive") return <Car className={cls} style={{ color }} />;
  if (icon === "night") return <BedDouble className={cn(cls, "text-indigo-300")} />;
  if (icon === "slot") return <Ticket className={cls} style={{ color }} />;
  if (icon === "end" || icon === "start") return <span className="size-2.5 shrink-0 rounded-full border-2" style={{ borderColor: color, background: icon === "end" ? color : "transparent" }} />;
  return <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />;
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={className} /> {label}
    </span>
  );
}

const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
};

export function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

