"use client";

import { BedDouble, CalendarClock, CircleAlert, CloudFog, Info, Lock, Moon, Settings2, Ticket, TriangleAlert, Users } from "lucide-react";
import { Fragment, useState } from "react";
import { drift } from "@/components/live/mission-bar";
import { DAY_COLORS } from "@/components/map/layers";
import { computeProgress } from "@/lib/live/progress";
import { useWeather, type WeatherMap } from "@/components/tools/use-weather";
import { WeatherChip } from "@/components/tools/weather-chip";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { formatDuration, formatKm } from "@/lib/format";
import { fmtDate, fmtDateTime, fmtTime, type Conflict, type LegTime, type Schedule, type StopTime } from "@/lib/trip/schedule";
import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useUI } from "./store";
import type { ViewData } from "./use-trip";

const HOLD: Partial<Record<StopTime["hold"], { icon: typeof Moon; label: string }>> = {
  overnight: { icon: Moon, label: "overnight" },
  hotel: { icon: BedDouble, label: "hotel" },
  slot: { icon: Ticket, label: "booked slot" },
  fixed: { icon: Lock, label: "fixed time" },
};

export function TimelinePanel({ bundle, view, schedule, user }: { bundle: TripBundle; view: ViewData; schedule: Schedule; user: PublicUser | null }) {
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  const setSetupOpen = useUI((s) => s.setSetupOpen);
  const byDay = useUI((s) => s.layers.days);
  const live = useUI((s) => s.live);
  const progress = live ? computeProgress(schedule, live.members, live.now) : null;
  const toggleLayer = useUI((s) => s.toggleLayer);
  const byPart = useUI((s) => s.layers.daypart);
  const weather = useWeather(bundle, schedule);
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const pick = (stopId: number) => {
    const s = byId.get(stopId);
    if (!s) return;
    select({ kind: "stop", stopId });
    flyTo({ lat: s.lat, lng: s.lng, zoom: 11 });
  };

  if (!schedule.ready) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <CalendarClock className="size-6 text-primary" />
        <p className="text-xs text-muted-foreground">{schedule.reason}</p>
        {user && bundle.trip && (
          <Button size="sm" onClick={() => setSetupOpen(true)}>
            <Settings2 /> Set departure
          </Button>
        )}
      </div>
    );
  }

  const conflicts = schedule.conflicts.filter((c) => !c.journeyId || view.visibleIds.has(c.journeyId));
  return (
    <div className="flex-1 overflow-y-auto p-2">
      <label className="mb-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
        <input type="checkbox" checked={byDay} onChange={() => toggleLayer("days")} className="accent-[#FF6A00]" /> Colour the route by day
      </label>
      <label className="mb-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
        <input type="checkbox" checked={byPart} onChange={() => toggleLayer("daypart")} className="accent-[#FF6A00]" /> Colour the route by time of day
      </label>
      {conflicts.length > 0 && <Conflicts items={conflicts} onPick={pick} />}
      {view.journeys.map((j) => {
        const js = schedule.journeys.find((x) => x.journeyId === j.id);
        if (!js) return null;
        let day = -1;
        return (
          <section key={j.id} className="mb-4">
            <div className="mb-1 flex items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5">
              <span className="size-2.5 rounded-full" style={{ background: j.color, boxShadow: `0 0 8px ${j.color}` }} />
              <span className="font-mono text-xs font-semibold uppercase tracking-wider">{j.name}</span>
              <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                {fmtDate(js.startAt)} → {fmtDateTime(js.endAt)}
              </span>
            </div>
            {js.stops.map((st, i) => {
              const leg = i > 0 ? js.legs.find((l) => l.toId === st.stopId && l.fromId === js.stops[i - 1].stopId) : undefined;
              const d = leg?.day ?? st.day;
              const header = d !== day ? (day = d) : null;
              const summary = schedule.days.find((x) => x.day === d);
              return (
                <Fragment key={st.stopId}>
                  {header != null && (
                    <div className="sticky top-0 z-[1] mt-2 flex items-baseline gap-2 bg-card/95 px-1 py-1 backdrop-blur">
                      <span className="font-mono text-xs font-semibold" style={{ color: byDay ? DAY_COLORS[(d - 1) % DAY_COLORS.length] : "var(--primary)" }}>
                        DAY {d}
                      </span>
                      <span className="text-xs text-muted-foreground">{summary?.date ?? fmtDate(st.arriveAt ?? st.departAt ?? js.startAt)}</span>
                      {summary && (
                        <span className={cn("ml-auto font-mono text-[10px]", summary.overLimit ? "text-warning" : "text-muted-foreground")}>
                          {formatDuration(summary.driveSec)} driving
                        </span>
                      )}
                    </div>
                  )}
                  {leg && <LegRow leg={leg} weather={weather} />}
                  {leg && progress && progress.leg.fromId === leg.fromId && progress.leg.toId === leg.toId && <NowRow fraction={progress.fraction} eta={progress.etaNext} driftMin={progress.driftMin} offRoute={progress.offRoute} />}
                  <StopRow st={st} name={byId.get(st.stopId)?.name ?? "?"} anchor={byId.get(st.stopId)?.kind === "anchor"} onClick={() => pick(st.stopId)} bookings={bundle.bookings.filter((b) => b.stopId === st.stopId).length} weather={weather} />
                </Fragment>
              );
            })}
          </section>
        );
      })}
      <p className="px-1 pb-2 text-[10px] text-muted-foreground">
        Times in IST. Overnight stops leave at {bundle.timing.dayStart}.{" "}
        {view.journeys.some((j) => j.plan?.segments.some((s) => s.traffic)) ? "Drive times include predicted traffic." : "Drive times without traffic."}
      </p>
    </div>
  );
}

function StopRow({ st, name, anchor, onClick, bookings, weather }: { st: StopTime; name: string; anchor: boolean; onClick: () => void; bookings: number; weather: WeatherMap }) {
  const hold = HOLD[st.hold];
  const span = st.arriveAt != null && st.departAt != null && st.departAt - st.arriveAt;
  return (
    <button onClick={onClick} className="flex w-full items-start gap-2 rounded-md px-1 py-1.5 text-left hover:bg-muted/40">
      <div className="w-12 shrink-0 text-right font-mono text-[11px] leading-tight tabular-nums">
        {st.arriveAt != null && <div>{fmtTime(st.arriveAt)}</div>}
        {st.departAt != null && <div className={cn(st.arriveAt != null && "text-muted-foreground")}>{fmtTime(st.departAt)}</div>}
      </div>
      <span className={cn("mt-1 size-2 shrink-0 rounded-full border", anchor ? "border-primary bg-primary" : "border-muted-foreground")} />
      <div className="min-w-0 flex-1">
        <div className={cn("truncate text-sm", anchor && "font-medium")}>{name}</div>
        <div className="flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-muted-foreground">
          {st.hold === "start" && <span>depart</span>}
          {st.hold === "end" && <span>arrive</span>}
          {span ? <span>{formatDuration(span / 1000)} here</span> : null}
          {hold && (
            <span className="inline-flex items-center gap-0.5 text-primary">
              <hold.icon className="size-3" /> {hold.label}
            </span>
          )}
          {st.waitMin > 0 && <span className="text-warning">wait {formatDuration(st.waitMin * 60)}</span>}
          {bookings > 0 && <span>· {bookings} booking{bookings > 1 ? "s" : ""}</span>}
          <WeatherChip w={weather[`s${st.stopId}`]} />
        </div>
      </div>
    </button>
  );
}

function NowRow({ fraction, eta, driftMin, offRoute }: { fraction: number; eta: number; driftMin: number; offRoute: boolean }) {
  const d = drift(driftMin);
  return (
    <div className="ml-[3.1rem] flex items-center gap-2 py-0.5 font-mono text-[10px]">
      <span className="relative flex size-2.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
      </span>
      <span className="text-primary">NOW · {Math.round(fraction * 100)}% of this leg</span>
      <span>ETA {fmtTime(eta)}</span>
      {offRoute ? <span className="text-warning">off route</span> : <span className={d.cls}>{d.text}</span>}
    </div>
  );
}

function LegRow({ leg, weather }: { leg: LegTime; weather: WeatherMap }) {
  return (
    <div className="ml-[3.6rem] flex flex-wrap items-center gap-x-2 border-l border-dashed border-border py-0.5 pl-3 font-mono text-[10px] text-muted-foreground">
      <span>
        {formatDuration(leg.durationSec)} · {formatKm(leg.distanceMeters)}
      </span>
      {leg.night && (
        <span className="inline-flex items-center gap-0.5 text-sky-300">
          <Moon className="size-3" /> night
        </span>
      )}
      {leg.fog && (
        <span className="inline-flex items-center gap-0.5 text-slate-300" title="Dense fog is common on north Indian highways in Dec–Feb, late night to mid-morning">
          <CloudFog className="size-3" /> fog risk
        </span>
      )}
      <WeatherChip w={weather[`l${leg.fromId}-${leg.toId}`]} />
      {leg.headcount != null && (
        <span className="inline-flex items-center gap-0.5" title="People on this leg">
          <Users className="size-3" /> {leg.headcount}
        </span>
      )}
    </div>
  );
}

const LEVEL = {
  error: { icon: CircleAlert, cls: "text-destructive" },
  warn: { icon: TriangleAlert, cls: "text-warning" },
  info: { icon: Info, cls: "text-muted-foreground" },
};

function Conflicts({ items, onPick }: { items: Conflict[]; onPick: (stopId: number) => void }) {
  const [open, setOpen] = useState(items.some((c) => c.level !== "info"));
  const errors = items.filter((c) => c.level === "error").length;
  const warns = items.filter((c) => c.level === "warn").length;
  return (
    <div className={cn("mb-2 rounded-md border p-2", errors ? "border-destructive/50 bg-destructive/5" : warns ? "border-warning/40 bg-warning/5" : "border-border")}>
      <button className="flex w-full items-center gap-2 text-left font-mono text-[11px] uppercase tracking-wider" onClick={() => setOpen(!open)}>
        {errors ? <CircleAlert className="size-3.5 text-destructive" /> : <TriangleAlert className="size-3.5 text-warning" />}
        {errors ? `${errors} conflict${errors > 1 ? "s" : ""}` : warns ? `${warns} warning${warns > 1 ? "s" : ""}` : "Notes"}
        {errors > 0 && warns > 0 && <span className="text-muted-foreground">+ {warns} warning{warns > 1 ? "s" : ""}</span>}
        <span className="ml-auto text-muted-foreground">{open ? "hide" : "show"}</span>
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1">
          {items.map((c, i) => {
            const L = LEVEL[c.level];
            return (
              <li key={i}>
                <button
                  className="flex w-full items-start gap-1.5 text-left text-xs hover:underline disabled:no-underline"
                  disabled={!c.stopId}
                  onClick={() => c.stopId && onPick(c.stopId)}
                >
                  <L.icon className={cn("mt-0.5 size-3 shrink-0", L.cls)} />
                  <span>{c.message}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
