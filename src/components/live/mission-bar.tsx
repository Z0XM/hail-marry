"use client";

import { ChevronUp, Gauge, Navigation, Radio, Timer } from "lucide-react";
import { useNow } from "@/components/trip/itinerary-view";
import { useUI } from "@/components/trip/store";
import type { ViewData } from "@/components/trip/use-trip";
import { formatKm } from "@/lib/format";
import { computeProgress, routeDistance } from "@/lib/live/progress";
import type { LiveMember } from "@/lib/live/types";
import { fmtDateTime, fmtTime, type Schedule } from "@/lib/trip/schedule";
import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { initials } from "./live-layers";

export const STATUS_LABEL: Record<LiveMember["status"], string> = {
  driving: "Driving",
  stopped: "Not moving",
  at_stop: "At a stop",
  offline: "Offline",
  paused: "Sharing paused",
  never: "Not sharing",
};

export const STATUS_DOT: Record<LiveMember["status"], string> = {
  driving: "bg-success",
  stopped: "bg-warning",
  at_stop: "bg-primary",
  offline: "bg-muted-foreground",
  paused: "bg-muted-foreground",
  never: "bg-transparent border border-muted-foreground",
};

export function drift(min: number) {
  if (Math.abs(min) < 10) return { text: "on time", cls: "text-success" };
  const h = Math.floor(Math.abs(min) / 60);
  const m = Math.abs(min) % 60;
  const t = h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m} min`;
  return min > 0 ? { text: `${t} late`, cls: min > 45 ? "text-destructive" : "text-warning" } : { text: `${t} early`, cls: "text-sky-300" };
}

function countdown(ms: number) {
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** "Mission control": progress along the plan, speed, next stop + ETA vs plan, and who's where. */
export function MissionBar({ bundle, view, schedule }: { bundle: TripBundle; view: ViewData; schedule: Schedule }) {
  const live = useUI((s) => s.live);
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  const hidden = useUI((s) => s.missionHidden);
  const setHidden = useUI((s) => s.setMissionHidden);
  const now = useNow(30_000);
  const members = live?.members ?? [];
  const shown = schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId));
  const start = shown[0]?.startAt;
  const end = shown.at(-1)?.endAt;
  // Progress only counts around the trip itself: from 3 h before leaving until 6 h after arriving.
  const inWindow = start != null && end != null && now > start - 3 * 3600_000 && now < end + 6 * 3600_000;
  const progress = inWindow ? computeProgress(schedule, members, now, view.visibleIds) : null;
  const away = !progress ? routeDistance(schedule, members, now, view.visibleIds) : null;
  const awayNote = away?.far ? (
    <span className="truncate text-muted-foreground">
      · {away.lead.name.split(" ")[0]} is {formatKm(away.meters)} from the route
    </span>
  ) : null;
  const name = (id: number) => bundle.stops.find((s) => s.id === id)?.name ?? "?";

  let body: React.ReactNode = null;
  if (progress) {
    const d = drift(progress.driftMin);
    const legs = shown.flatMap((j) => j.legs);
    const total = progress.totalMeters || 1;
    const ticks = legs.map((l, i) => ({
      at: legs.slice(0, i + 1).reduce((t, x) => t + x.distanceMeters, 0) / total,
      anchor: bundle.stops.find((s) => s.id === l.toId)?.kind === "anchor",
    }));
    body = (
      <div className="min-w-0 flex-1 space-y-1">
        <div className="relative h-1.5 rounded-full bg-muted">
          <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${(progress.doneMeters / total) * 100}%` }} />
          {ticks.map((t, i) => (
            <div key={i} className={cn("absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full", t.anchor ? "size-2 bg-foreground" : "size-1 bg-muted-foreground")} style={{ left: `${t.at * 100}%` }} />
          ))}
          <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow-[0_0_8px] shadow-primary" style={{ left: `${(progress.doneMeters / total) * 100}%` }} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px]">
          <span>
            {formatKm(progress.doneMeters)} <span className="text-muted-foreground">/ {formatKm(total)}</span>
          </span>
          {progress.speedKmh != null && (
            <span className="inline-flex items-center gap-1">
              <Gauge className="size-3 text-primary" /> {progress.speedKmh} km/h
            </span>
          )}
          <span className="inline-flex min-w-0 items-center gap-1">
            <Navigation className="size-3 shrink-0 text-primary" />
            <span className="truncate">{name(progress.nextStopId)}</span> ~{fmtTime(progress.etaNext)}
          </span>
          {progress.offRoute ? <span className="text-warning">off the planned route</span> : <span className={d.cls}>{d.text}</span>}
        </div>
      </div>
    );
  } else if (start && now < start) {
    body = (
      <div className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[11px]">
        <Timer className="size-3.5 shrink-0 text-primary" />
        <span className="text-primary">T-{countdown(start - now)}</span>
        <span className="truncate text-muted-foreground">
          leaves {name(shown[0].stops[0].stopId)} · {fmtDateTime(start)}
        </span>
        {awayNote}
      </div>
    );
  } else if (end && now > end) {
    body = <div className="flex-1 font-mono text-[11px] text-muted-foreground">Trip complete · arrived {fmtDateTime(end)}</div>;
  } else if (start && end) {
    body = (
      <div className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[11px] text-muted-foreground">
        <Radio className="size-3.5 shrink-0" />
        {away?.far ? `Not on the route yet — ${away.lead.name.split(" ")[0]} is ${formatKm(away.meters)} away` : "On the road — waiting for someone to share their location"}
      </div>
    );
  }

  const visible = members.filter((m) => m.status !== "never" || members.length <= 8);
  if (!body && !visible.some((m) => m.lat != null)) return null;
  if (hidden) {
    const sharing = members.some((m) => m.status === "driving" || m.status === "stopped" || m.status === "at_stop");
    const Icon = progress ? Gauge : start && now < start ? Timer : Radio;
    return (
      <button
        onClick={() => setHidden(false)}
        className="hud pointer-events-auto relative flex size-8 items-center justify-center text-primary hover:text-foreground"
        title="Show trip status"
        aria-label="Show trip status"
      >
        <Icon className="size-4" />
        {sharing && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-success" />}
      </button>
    );
  }
  return (
    <div className={cn("hud pointer-events-auto flex max-w-2xl items-center gap-3 py-1 pl-3 pr-1", progress ? "min-h-11 w-full" : "min-h-9 w-auto")}>
      {body}
      {visible.length > 0 && (
        <div className="flex shrink-0 -space-x-1.5">
          {visible.slice(0, 8).map((m) => (
            <button
              key={m.userId}
              onClick={() => {
                select({ kind: "member", userId: m.userId });
                if (m.lat != null && m.lng != null) flyTo({ lat: m.lat, lng: m.lng, zoom: 13 });
              }}
              className={cn("relative flex size-7 items-center justify-center rounded-full border-2 border-card font-mono text-[10px] font-bold text-background", m.lat == null && "opacity-40")}
              style={{ background: m.color }}
              title={`${m.name} · ${STATUS_LABEL[m.status]}`}
            >
              {initials(m.name)}
              <span className={cn("absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card", STATUS_DOT[m.status])} />
            </button>
          ))}
        </div>
      )}
      <button
        onClick={() => setHidden(true)}
        className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Hide trip status (Ctrl+K to bring it back too)"
        aria-label="Hide trip status"
      >
        <ChevronUp className="size-4" />
      </button>
    </div>
  );
}
