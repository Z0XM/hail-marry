"use client";

import { Car, Coffee, Fuel, Navigation, ParkingCircle, Siren, Toilet, X } from "lucide-react";
import { useEffect, useState } from "react";
import { drift } from "@/components/live/mission-bar";
import { useNow } from "@/components/trip/itinerary-view";
import { useUI } from "@/components/trip/store";
import type { ViewData } from "@/components/trip/use-trip";
import { formatDuration, formatKm } from "@/lib/format";
import { navigateUrl } from "@/lib/geo/gmaps";
import { NEARBY, type NearbyKind } from "@/lib/geo/nearby-types";
import { haversineMeters } from "@/lib/geo/polyline";
import { weatherWarnings } from "@/lib/geo/weather-types";
import { roadAhead } from "@/lib/live/ahead";
import { computeProgress, leadMember } from "@/lib/live/progress";
import { useTripActions } from "@/components/trip/use-trip";
import type { RefuelPoint } from "@/lib/trip/fuel";
import { fmtTime, type Schedule } from "@/lib/trip/schedule";
import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { currentPosition, searchAlongRoad, searchNear } from "./search";
import { SosCard } from "./sos-card";
import { useWeather } from "./use-weather";
import { WeatherChip } from "./weather-chip";

/** Big-button, glanceable screen for the phone on the dashboard. Keeps the screen awake. */
export function DriveMode({ bundle, view, schedule, refuels, crew }: { bundle: TripBundle; view: ViewData; schedule: Schedule; refuels: RefuelPoint[]; crew: boolean }) {
  const ui = useUI();
  const now = useNow(15_000);
  const weather = useWeather(bundle, schedule);
  const [sos, setSos] = useState(false);
  const actions = useTripActions();
  // Continuous driving: since when the car has been moving without a 15-minute stop.
  const [drivingSince, setDrivingSince] = useState<number | null>(null);
  const [dismissedBreak, setDismissedBreak] = useState<number | null>(null);
  useEffect(() => {
    let since: number | null = null;
    let lastMoving = 0;
    const tick = () => {
      const t = Date.now();
      const lead = leadMember(useUI.getState().live?.members ?? [], t);
      if (lead?.status === "driving") {
        since ??= t;
        lastMoving = t;
      } else if (since != null && t - lastMoving > 15 * 60_000) since = null;
      setDrivingSince(since);
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const progress = ui.live ? computeProgress(schedule, ui.live.members, now, view.visibleIds) : null;

  // Keep the screen on while Drive Mode is open.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const get = () => navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    get();
    const onVis = () => document.visibilityState === "visible" && get();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      lock?.release().catch(() => {});
    };
  }, []);

  // Next stop: from live progress, else the plan.
  const legs = schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId)).flatMap((j) => j.legs);
  const planned = legs.find((l) => l.arriveAt > now);
  const nextId = progress?.nextStopId ?? planned?.toId ?? null;
  const next = nextId ? byId.get(nextId) : null;
  const eta = progress?.etaNext ?? planned?.arriveAt ?? null;
  const kmLeft = progress ? progress.leg.distanceMeters * (1 - progress.fraction) : null;
  const d = progress ? drift(progress.driftMin) : null;
  const w = nextId ? weather[`s${nextId}`] : null;
  const warns = weatherWarnings(w);
  const here = progress ? { lat: progress.lead.lat!, lng: progress.lead.lng! } : null;
  const nextRefuel = refuels.find((r) => r.eta > now && (!here || haversineMeters(here, r) > 2000));

  const find = async (kind: NearbyKind) => {
    const ahead = progress ? roadAhead(schedule, progress, kind === "fuel" ? 80 : 40) : null;
    if (ahead) await searchAlongRoad(kind, ahead, "ahead");
    else {
      try {
        await searchNear(kind, await currentPosition(), "near you", 8000);
      } catch (e) {
        (await import("sonner")).toast.error((e as Error).message);
      }
    }
  };
  const results = ui.nearby;
  const drivenMs = drivingSince != null ? now - drivingSince : 0;
  const needBreak = drivenMs > 2 * 3600_000 && (dismissedBreak == null || now - dismissedBreak > 45 * 60_000);

  // Running late: offer to skip or shorten the next optional-ish stops before the next fixed point.
  let catchUp: { id: number; name: string; dwell: number }[] = [];
  if (crew && progress && progress.driftMin >= 30) {
    const js = schedule.journeys.find((j) => j.journeyId === progress.journeyId);
    const idx = js ? js.stops.findIndex((st) => st.stopId === progress.nextStopId) : -1;
    for (const st of js && idx >= 0 ? js.stops.slice(idx) : []) {
      const s = byId.get(st.stopId);
      if (!s || s.kind === "anchor" || st.hold === "overnight" || st.hold === "hotel" || st.hold === "slot" || st.hold === "fixed") break;
      if (s.dwellMin >= 20) catchUp.push({ id: s.id, name: s.name, dwell: s.dwellMin });
    }
    catchUp = catchUp.slice(0, 2);
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2">
        <Car className="size-5 text-primary" />
        <span className="font-mono text-sm font-semibold uppercase tracking-widest">Drive mode</span>
        {progress?.speedKmh != null && <span className="ml-3 font-mono text-sm text-muted-foreground">{progress.speedKmh} km/h</span>}
        <button onClick={() => ui.setDriveMode(false)} className="ml-auto grid size-11 place-items-center rounded-full border border-border" aria-label="Exit drive mode">
          <X />
        </button>
      </div>

      {sos ? (
        <div className="mt-4 flex-1">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-mono text-lg font-bold text-destructive">SOS</span>
            <button className="text-sm text-muted-foreground underline" onClick={() => setSos(false)}>
              back
            </button>
          </div>
          <SosCard onSearched={() => setSos(false)} />
        </div>
      ) : (
        <>
          <div className="mt-6 rounded-xl border border-border p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground">Next stop</div>
            <div className="mt-1 text-3xl font-semibold leading-tight">{next?.name ?? "—"}</div>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              {eta != null && <span className="font-mono text-2xl text-primary">{fmtTime(eta)}</span>}
              {kmLeft != null && <span className="font-mono text-lg">{formatKm(kmLeft)}</span>}
              {d && <span className={cn("font-mono text-lg", d.cls)}>{d.text}</span>}
              <WeatherChip w={w} className="text-base" />
            </div>
            {warns
              .filter((x) => x.level === "warn")
              .map((x) => (
                <div key={x.kind} className="mt-2 rounded-md bg-warning/15 px-2 py-1 text-sm text-warning">
                  {x.text}
                </div>
              ))}
            {!progress && <div className="mt-2 text-xs text-muted-foreground">From the plan — share your location for live ETA.</div>}
            {next && (
              <a href={navigateUrl(next)} target="_blank" rel="noreferrer" className="mt-3 flex h-14 items-center justify-center gap-2 rounded-lg bg-primary text-lg font-semibold text-primary-foreground">
                <Navigation /> Navigate
              </a>
            )}
          </div>

          {needBreak && (
            <div className="mt-3 rounded-lg border border-warning/50 bg-warning/10 p-3">
              <div className="text-base text-warning">Driving for {formatDuration(drivenMs / 1000)} — time for a break?</div>
              <div className="mt-2 flex gap-2">
                <button onClick={() => find("food")} className="h-11 flex-1 rounded-lg bg-warning text-sm font-semibold text-background">
                  Find chai / food ahead
                </button>
                <button onClick={() => setDismissedBreak(now)} className="h-11 rounded-lg border border-border px-3 text-sm">
                  Later
                </button>
              </div>
            </div>
          )}

          {catchUp.length > 0 && progress && (
            <div className="mt-3 rounded-lg border border-destructive/40 p-3">
              <div className="text-sm">Running {drift(progress.driftMin).text}. To catch up:</div>
              {catchUp.map((c) => (
                <div key={c.id} className="mt-2 flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                  <button onClick={() => actions.updateStop(c.id, { dwellMin: 15 }, `${c.name}: stay cut to 15 min`)} className="h-10 rounded-md border border-border px-2 text-xs">
                    15 min (−{c.dwell - 15}m)
                  </button>
                  <button onClick={() => actions.updateStop(c.id, { enabled: false }, `Skipped ${c.name}`)} className="h-10 rounded-md border border-destructive/50 px-2 text-xs text-destructive">
                    Skip
                  </button>
                </div>
              ))}
            </div>
          )}

          {nextRefuel && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-warning/40 px-3 py-2 text-sm">
              <Fuel className="size-4 text-warning" /> Refuel around km {nextRefuel.km} · ~{fmtTime(nextRefuel.eta)}
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <Big icon={Fuel} label="Petrol" onClick={() => find("fuel")} />
            <Big icon={Coffee} label="Food" onClick={() => find("food")} />
            <Big icon={Toilet} label="Washroom" onClick={() => find("washroom")} />
            <Big icon={ParkingCircle} label="Parking" onClick={() => find("parking")} />
          </div>
          <button onClick={() => setSos(true)} className="mt-3 flex h-14 items-center justify-center gap-2 rounded-xl border-2 border-destructive bg-destructive/15 text-lg font-bold text-destructive">
            <Siren /> SOS
          </button>

          {results && (
            <div className="mt-4">
              <div className="mb-1 text-sm text-muted-foreground">
                {NEARBY[results.kind].label} {results.where} {results.loading && "· searching…"}
              </div>
              <ul className="space-y-2">
                {results.results.slice(0, 6).map((p) => (
                  <li key={p.placeId}>
                    <a href={navigateUrl(p)} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg border border-border p-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-base">{p.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {p.rating != null && `★ ${p.rating.toFixed(1)} · `}
                          {here && formatKm(haversineMeters(here, p))}
                          {p.openNow === false && " · closed"}
                        </div>
                      </div>
                      <Navigation className="size-5 shrink-0 text-primary" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Big({ icon: Icon, label, onClick }: { icon: typeof Car; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex h-20 flex-col items-center justify-center gap-1 rounded-xl border border-border bg-muted/30 text-base active:bg-primary/20">
      <Icon className="size-6 text-primary" />
      {label}
    </button>
  );
}
