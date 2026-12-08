"use client";

import { CalendarDays, Fuel, MapPinned, Route, Timer, TriangleAlert } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDuration, formatKm } from "@/lib/format";
import { fmtDateTime, type Schedule } from "@/lib/trip/schedule";
import { cn } from "@/lib/utils";
import type { ViewData } from "./use-trip";

export function Metrics({ view, schedule, fetching }: { view: ViewData; schedule: Schedule; fetching: boolean }) {
  const shown = schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId));
  const days = shown.length ? new Set(shown.flatMap((j) => [...j.legs.map((l) => l.day), ...j.stops.map((s) => s.day)])) : null;
  const end = shown.at(-1)?.endAt;
  const t = view.totals;
  const label = view.journeys.length === 1 ? view.journeys[0].name : "whole trip";
  return (
    <div className="hud pointer-events-auto relative flex min-w-0 items-center gap-x-4 gap-y-2 overflow-hidden px-3 py-2 sm:gap-x-5 sm:px-4 sm:py-2.5">
      {fetching && <div className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-primary" />}
      <div className="hidden max-w-24 truncate font-mono text-[10px] uppercase tracking-wider text-muted-foreground lg:block" title={label}>
        {label}
      </div>
      <Metric icon={<Route className="size-3.5" />} label="distance" value={t ? formatKm(t.distanceMeters) : "—"} />
      <Metric icon={<Timer className="size-3.5" />} label="driving" value={t ? formatDuration(t.driveSec) : "—"} />
      <Metric className="hidden sm:flex" icon={<MapPinned className="size-3.5" />} label="stops" value={t ? `${t.stops}` : "—"} sub={t ? `${formatDuration(t.dwellMin * 60)} at stops` : undefined} />
      <Metric
        icon={<CalendarDays className="size-3.5" />}
        label="days"
        value={days ? `${Math.max(...days) - Math.min(...days) + 1}` : "—"}
        sub={end ? `arrive ${fmtDateTime(end)}` : undefined}
      />
      <Metric
        className="hidden sm:flex"
        icon={<Fuel className="size-3.5" />}
        label="fuel"
        value={t?.fuelCost != null ? `₹${Math.round(t.fuelCost).toLocaleString("en-IN")}` : "—"}
        sub={t?.fuelLitres != null ? `${Math.round(t.fuelLitres)} L` : undefined}
      />
      {view.source && (view.source !== "google" || view.warnings.length > 0) && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="flex cursor-help items-center gap-1 rounded border border-warning/40 px-1.5 py-0.5 font-mono text-[10px] uppercase text-warning">
                <TriangleAlert className="size-3" /> {view.source !== "google" ? "estimate" : "warnings"}
              </span>
            }
          />
          <TooltipContent className="max-w-xs">
            {view.source !== "google" && <p>Straight-line estimate: road routing needs GOOGLE_MAPS_SERVER_KEY.</p>}
            {view.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

function Metric({ icon, label, value, sub, className }: { icon: React.ReactNode; label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)} title={sub}>
      <span className="text-primary">{icon}</span>
      <div>
        <div className="hud-label leading-none">{label}</div>
        <div className="tabular font-mono text-sm">{value}</div>
      </div>
    </div>
  );
}
