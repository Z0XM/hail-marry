"use client";

import { BedDouble, Car, CloudFog, Fuel, Moon, Sunrise, Ticket, TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { useNow } from "@/components/trip/itinerary-view";
import { useUI } from "@/components/trip/store";
import type { ViewData } from "@/components/trip/use-trip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDuration, formatKm } from "@/lib/format";
import { weatherWarnings } from "@/lib/geo/weather-types";
import type { RefuelPoint } from "@/lib/trip/fuel";
import { fmtDate, fmtTime, istDay, type Schedule } from "@/lib/trip/schedule";
import type { TripBundle } from "@/lib/trip/types";
import { useWeather } from "./use-weather";
import { WeatherChip } from "./weather-chip";

/** The trip day to brief on: today if the trip is on, else the next trip day, else day 1. */
function briefDay(schedule: Schedule, now: number) {
  const days = [...new Set(schedule.journeys.flatMap((j) => j.legs.flatMap((l) => [istDay(l.departAt), istDay(l.arriveAt)])))].sort((a, b) => a - b);
  const today = istDay(now);
  return days.find((d) => d >= today) ?? days[0] ?? today;
}

/**
 * Morning briefing: today's drive, stops, bookings, weather and fuel at a glance.
 * Opens by itself once a day during the trip; always available from Tools.
 */
export function Briefing({ bundle, view, schedule, refuels, auto }: { bundle: TripBundle; view: ViewData; schedule: Schedule; refuels: RefuelPoint[]; auto: boolean }) {
  const open = useUI((s) => s.briefingOpen);
  const setOpen = useUI((s) => s.setBriefingOpen);
  const weather = useWeather(bundle, schedule);
  const now = useNow(60_000);

  // Once per day while the trip is under way.
  useEffect(() => {
    if (!auto || !schedule.ready) return;
    const now = Date.now();
    const first = schedule.journeys[0]?.startAt;
    const last = schedule.journeys.at(-1)?.endAt;
    if (first == null || last == null || now < first - 12 * 3600_000 || now > last) return;
    const key = `hm-brief-${istDay(now)}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, "1");
    const t = setTimeout(() => setOpen(true), 1500);
    return () => clearTimeout(t);
  }, [auto, schedule, setOpen]);

  if (!open || !schedule.ready) return null;
  const day = briefDay(schedule, now);
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const name = (id: number) => byId.get(id)?.name ?? "?";
  const shown = schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId));
  const legs = shown.flatMap((j) => j.legs).filter((l) => istDay(l.departAt) === day || istDay(l.arriveAt) === day);
  const stops = shown.flatMap((j) => j.stops).filter((st) => (st.arriveAt != null && istDay(st.arriveAt) === day) || (st.departAt != null && istDay(st.departAt) === day));
  const bookings = bundle.bookings.filter((b) => b.startsAt && istDay(Date.parse(b.startsAt)) === day);
  const fuel = refuels.filter((r) => istDay(r.eta) === day && view.visibleIds.has(r.journeyId));
  const issues = schedule.conflicts.filter((c) => c.level !== "info" && (!c.stopId || stops.some((s) => s.stopId === c.stopId)));
  const driveSec = legs.reduce((t, l) => t + l.durationSec, 0);
  const km = legs.reduce((t, l) => t + l.distanceMeters, 0);
  const firstDepart = legs[0]?.departAt;
  const warns = [...stops.map((s) => weather[`s${s.stopId}`]), ...legs.map((l) => weather[`l${l.fromId}-${l.toId}`])].flatMap((w) => weatherWarnings(w).filter((x) => x.level === "warn").map((x) => x.text));
  const dayIdx = day - schedule.startDay + 1;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sunrise className="size-5 text-primary" /> Day {dayIdx} briefing
          </DialogTitle>
          <DialogDescription>{fmtDate(firstDepart ?? stops[0]?.arriveAt ?? now)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {legs.length ? (
            <div className="grid grid-cols-3 gap-2 font-mono text-xs">
              <Tile label="leave" value={firstDepart ? fmtTime(firstDepart) : "—"} sub={legs[0] ? name(legs[0].fromId) : undefined} />
              <Tile label="driving" value={formatDuration(driveSec)} sub={formatKm(km)} />
              <Tile label="arrive" value={fmtTime(legs.at(-1)!.arriveAt)} sub={name(legs.at(-1)!.toId)} />
            </div>
          ) : (
            <p className="text-muted-foreground">No driving today — a rest / sightseeing day.</p>
          )}

          {[...new Set(warns)].map((w) => (
            <div key={w} className="flex items-start gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-xs text-warning">
              <CloudFog className="mt-0.5 size-3.5 shrink-0" /> {w}
            </div>
          ))}
          {legs.some((l) => l.night) && (
            <div className="flex items-center gap-1.5 text-xs text-sky-300">
              <Moon className="size-3.5" /> Some driving after dark today.
            </div>
          )}

          <ol className="space-y-1">
            {stops.map((st) => {
              const s = byId.get(st.stopId);
              if (!s) return null;
              const night = st.hold === "overnight" || st.hold === "hotel";
              return (
                <li key={st.stopId} className="flex items-center gap-2 text-xs">
                  <span className="w-11 shrink-0 font-mono text-muted-foreground">{fmtTime(st.arriveAt ?? st.departAt!)}</span>
                  {night ? <BedDouble className="size-3.5 text-indigo-300" /> : s.kind === "anchor" ? <Car className="size-3.5 text-primary" /> : <span className="size-2 rounded-full bg-primary" />}
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <WeatherChip w={weather[`s${st.stopId}`]} />
                </li>
              );
            })}
          </ol>

          {bookings.length > 0 && (
            <div className="space-y-1">
              {bookings.map((b) => (
                <div key={b.id} className="flex items-center gap-2 text-xs">
                  <Ticket className="size-3.5 text-primary" /> {b.title} · {fmtTime(Date.parse(b.startsAt!))}
                  {b.confirmationNo && <span className="font-mono text-[10px] text-muted-foreground">ref {b.confirmationNo}</span>}
                </div>
              ))}
            </div>
          )}
          {fuel.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <Fuel className="size-3.5 text-warning" /> Refuel around {fuel.map((f) => fmtTime(f.eta)).join(", ")}
            </div>
          )}
          {issues.slice(0, 3).map((c) => (
            <div key={c.message} className="flex items-start gap-1.5 text-xs text-warning">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {c.message}
            </div>
          ))}
          <p className="text-[10px] text-muted-foreground">Breaks every 2–3 hours; swap drivers before anyone gets tired. Times in IST.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-border p-2">
      <div className="hud-label">{label}</div>
      <div className="text-base text-foreground">{value}</div>
      {sub && <div className="truncate text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
