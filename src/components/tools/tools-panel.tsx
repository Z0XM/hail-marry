"use client";

import { CalendarPlus, Car, Clock3, Copy, Download, ExternalLink, Fuel, LocateFixed, MapPin, Navigation, Route, Siren, Star, Sunrise, TrafficCone, X } from "lucide-react";
import { toast } from "sonner";
import { buildGpx, buildIcs, buildItineraryText, download } from "@/lib/trip/export";
import { useNow } from "@/components/trip/itinerary-view";
import { useUI } from "@/components/trip/store";
import type { ViewData } from "@/components/trip/use-trip";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { formatKm } from "@/lib/format";
import { directionsUrls, navigateUrl, placeUrl } from "@/lib/geo/gmaps";
import { NEARBY, type NearbyKind } from "@/lib/geo/nearby-types";
import { haversineMeters } from "@/lib/geo/polyline";
import { roadAhead } from "@/lib/live/ahead";
import { computeProgress } from "@/lib/live/progress";
import { rangeKm, type RefuelPoint } from "@/lib/trip/fuel";
import { fmtTime, type Schedule } from "@/lib/trip/schedule";
import type { TripBundle, TripPlan } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { BulkNotes } from "@/components/ai/bulk-notes";
import { currentPosition, searchAlongRoad, searchNear } from "./search";

const KINDS: NearbyKind[] = ["fuel", "food", "washroom", "parking", "cafe", "atm", "hospital", "hotel", "police"];

export function ToolsPanel({ bundle, view, schedule, user, refuels }: { bundle: TripBundle; view: ViewData; schedule: Schedule; user: PublicUser | null; refuels: RefuelPoint[] }) {
  const ui = useUI();
  const now = useNow(60_000);
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const progress = ui.live ? computeProgress(schedule, ui.live.members, now, view.visibleIds) : null;
  const sel = ui.selection;
  const selPoint =
    sel?.kind === "stop" ? byId.get(sel.stopId) && { lat: byId.get(sel.stopId)!.lat, lng: byId.get(sel.stopId)!.lng, name: byId.get(sel.stopId)!.name }
    : sel?.kind === "place" ? { lat: sel.place.lat, lng: sel.place.lng, name: sel.place.name }
    : sel?.kind === "road" ? { lat: sel.lat, lng: sel.lng, name: "the selected point" }
    : null;
  // Along the road: ahead of the crew when live, else the selected leg.
  const selLeg = sel?.kind === "road" ? schedule.journeys.flatMap((j) => j.legs).find((l) => l.fromId === sel.fromId && l.toId === sel.toId) : null;
  const ahead = progress ? roadAhead(schedule, progress, 150) : selLeg?.polyline ?? null;
  const aheadLabel = progress ? "in the next 150 km" : selLeg ? `on the way to ${byId.get(selLeg.toId)?.name ?? "?"}` : "";
  const nearby = ui.nearby;
  const origin = nearby && progress ? { lat: progress.lead.lat!, lng: progress.lead.lng! } : selPoint;

  const near = async (kind: NearbyKind, mode: "me" | "sel" | "road") => {
    if (mode === "road" && ahead) return searchAlongRoad(kind, ahead, aheadLabel);
    if (mode === "sel" && selPoint) return searchNear(kind, selPoint, `near ${selPoint.name}`);
    try {
      const at = await currentPosition();
      await searchNear(kind, at, "near you");
    } catch (e) {
      const { toast } = await import("sonner");
      toast.error((e as Error).message);
    }
  };

  // Day-by-day Google Maps links for the visible journeys.
  const dayLinks: { day: number; urls: string[] }[] = [];
  if (schedule.ready) {
    const legs = schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId)).flatMap((j) => j.legs);
    for (const d of [...new Set(legs.map((l) => l.day))].sort((a, b) => a - b)) {
      const mine = legs.filter((l) => l.day === d);
      const pts = [mine[0].fromId, ...mine.map((l) => l.toId)].map((id) => byId.get(id)).filter((s) => !!s);
      dayLinks.push({ day: d, urls: directionsUrls(pts) });
    }
  }
  const visibleRefuels = refuels.filter((r) => view.visibleIds.has(r.journeyId));

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-3">
      <section>
        <Title icon={Car}>On the road</Title>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => ui.setDriveMode(true)}>
            <Car /> Drive Mode
          </Button>
          <Button size="sm" variant={ui.layers.traffic ? "default" : "outline"} onClick={() => ui.toggleLayer("traffic")}>
            <TrafficCone /> Traffic
          </Button>
          <Button size="sm" variant={ui.layers.fuel ? "default" : "outline"} onClick={() => ui.toggleLayer("fuel")}>
            <Fuel /> Refuel points
          </Button>
          <Button size="sm" variant="outline" disabled={!schedule.ready} onClick={() => ui.setBriefingOpen(true)}>
            <Sunrise /> Day briefing
          </Button>
          <Button
            size="sm"
            variant={ui.scrub != null ? "default" : "outline"}
            disabled={!schedule.ready}
            onClick={() => {
              const first = schedule.journeys.find((j) => view.visibleIds.has(j.journeyId));
              ui.setMode("map");
              ui.setScrub(ui.scrub != null ? null : Math.max(first?.startAt ?? now, Math.min(now, schedule.journeys.at(-1)?.endAt ?? now)));
            }}
          >
            <Clock3 /> Time scrubber
          </Button>
          <Button size="sm" variant="outline" className="border-destructive/50 text-destructive" onClick={() => ui.setSosOpen(true)}>
            <Siren /> SOS
          </Button>
        </div>
      </section>

      <section>
        <Title icon={MapPin}>Find nearby</Title>
        {!user ? (
          <p className="text-xs text-muted-foreground">Log in to search for petrol, food, washrooms and parking.</p>
        ) : (
          <div className="space-y-1.5">
            {KINDS.map((k) => (
              <div key={k} className="flex items-center gap-1">
                <span className="w-20 shrink-0 text-xs">{NEARBY[k].label}</span>
                <Chip onClick={() => near(k, "me")} icon={LocateFixed} label="Near me" />
                <Chip onClick={() => near(k, "sel")} icon={MapPin} label="Near selected" disabled={!selPoint} />
                <Chip onClick={() => near(k, "road")} icon={Route} label="Along route" disabled={!ahead} />
              </div>
            ))}
            {!ahead && <p className="text-[10px] text-muted-foreground">“Along route” follows the crew when someone shares location, or a leg you click on the map.</p>}
          </div>
        )}
        {nearby && (
          <div className="mt-2 rounded-md border border-border">
            <div className="flex items-center gap-2 border-b border-border px-2 py-1.5 text-xs">
              <span className="font-medium">
                {NEARBY[nearby.kind].label} {nearby.where}
              </span>
              <span className="ml-auto font-mono text-[10px] text-muted-foreground">{nearby.loading ? "searching…" : `${nearby.results.length}`}</span>
              <button onClick={() => ui.setNearby(null)} aria-label="Clear results" className="text-muted-foreground hover:text-foreground">
                <X className="size-3.5" />
              </button>
            </div>
            <ol className="max-h-72 divide-y divide-border overflow-y-auto">
              {nearby.results.map((p, i) => (
                <li key={p.placeId} className="flex items-start gap-2 px-2 py-1.5">
                  <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-sky-400 font-mono text-[9px] font-bold text-background">{i + 1}</span>
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      ui.select({ kind: "place", place: { placeId: p.placeId, name: p.name, address: p.address, lat: p.lat, lng: p.lng, state: null }, allowed: true });
                      ui.flyTo({ lat: p.lat, lng: p.lng, zoom: 15 });
                    }}
                  >
                    <div className="truncate text-xs font-medium">{p.name}</div>
                    <div className="flex flex-wrap gap-x-2 font-mono text-[10px] text-muted-foreground">
                      {p.rating != null && (
                        <span className="inline-flex items-center gap-0.5">
                          <Star className="size-2.5 fill-current text-warning" /> {p.rating.toFixed(1)}
                          {p.ratings ? ` (${p.ratings})` : ""}
                        </span>
                      )}
                      {p.openNow != null && <span className={p.openNow ? "text-success" : "text-destructive"}>{p.openNow ? "open" : "closed"}</span>}
                      {origin && <span>{formatKm(haversineMeters(origin, p))}</span>}
                      {p.parking.length > 0 && <span>P: {p.parking.join(", ")}</span>}
                    </div>
                  </button>
                  <a href={navigateUrl(p)} target="_blank" rel="noreferrer" className="shrink-0 text-primary" title="Navigate in Google Maps">
                    <Navigation className="size-4" />
                  </a>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      <section>
        <Title icon={Fuel}>Fuel plan</Title>
        {!bundle.car || bundle.car.mileageKmpl <= 0 ? (
          <p className="text-xs text-muted-foreground">Add the car (tank, mileage, reserve) in Trip Setup.</p>
        ) : (
          <>
            <p className="mb-1.5 text-xs text-muted-foreground">
              {bundle.car.name}: ~{Math.round(rangeKm(bundle.car))} km per tank before the {bundle.car.reservePct}% reserve. Suggested fill-ups at ~80% of that, starting full:
            </p>
            {visibleRefuels.length === 0 ? (
              <p className="text-xs">No refuel needed between cities — fill up at each start.</p>
            ) : (
              <ol className="space-y-1">
                {visibleRefuels.map((r, i) => (
                  <li key={i} className="flex items-center gap-2 text-xs">
                    <Fuel className="size-3.5 shrink-0 text-warning" />
                    <span className="min-w-0 flex-1 truncate">
                      ~{r.km} km · {byId.get(r.fromId)?.name} → {byId.get(r.toId)?.name}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">{fmtTime(r.eta)}</span>
                    {user && (
                      <button className="text-[10px] text-primary hover:underline" onClick={() => searchNear("fuel", r, `around km ${r.km}`, 10_000)}>
                        pumps
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>

      {user && (
        <section>
          <Title icon={MapPin}>Place notes</Title>
          <BulkNotes />
        </section>
      )}

      {dayLinks.length > 0 && (
        <section>
          <Title icon={ExternalLink}>Open in Google Maps</Title>
          <div className="flex flex-wrap gap-1.5">
            {dayLinks.flatMap(({ day, urls }) =>
              urls.map((u, i) => (
                <a key={`${day}-${i}`} href={u} target="_blank" rel="noreferrer" className="rounded-md border border-border px-2 py-1 font-mono text-[11px] hover:border-primary hover:text-primary">
                  Day {day}
                  {urls.length > 1 ? ` (${i + 1}/${urls.length})` : ""}
                </a>
              )),
            )}
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">Each link opens the day&apos;s drive with its stops as waypoints. Single legs: click a road on the map.</p>
        </section>
      )}
      <section>
        <Title icon={Download}>Export</Title>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" disabled={!schedule.ready} onClick={() => download("hail-marry.ics", buildIcs(bundle, schedule), "text/calendar")}>
            <CalendarPlus /> Calendar (.ics)
          </Button>
          <Button size="sm" variant="outline" onClick={() => download("hail-marry.gpx", buildGpx(bundle, { journeys: view.journeys.flatMap((j) => (j.plan ? [j.plan] : [])) } as TripPlan), "application/gpx+xml")}>
            <Route /> Route (GPX)
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              navigator.clipboard.writeText(buildItineraryText(bundle, schedule)).then(
                () => toast.success("Itinerary copied — paste it in the group chat"),
                () => download("itinerary.txt", buildItineraryText(bundle, schedule), "text/plain"),
              )
            }
          >
            <Copy /> Copy itinerary
          </Button>
          <Button size="sm" variant="ghost" onClick={() => download("itinerary.txt", buildItineraryText(bundle, schedule), "text/plain")}>
            .txt
          </Button>
        </div>
        <p className="mt-1 text-[10px] text-muted-foreground">Calendar has every drive, stop and booking; GPX opens in OsmAnd, Organic Maps or Google My Maps.</p>
      </section>

      {selPoint && (
        <a href={placeUrl({ ...selPoint, placeId: sel?.kind === "place" ? sel.place.placeId : null })} target="_blank" rel="noreferrer" className="block text-xs text-primary hover:underline">
          Open {selPoint.name} in Google Maps ↗
        </a>
      )}
    </div>
  );
}

function Title({ icon: Icon, children }: { icon: typeof Car; children: React.ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      <Icon className="size-3.5 text-primary" /> {children}
    </h3>
  );
}

function Chip({ onClick, icon: Icon, label, disabled }: { onClick: () => void; icon: typeof Car; label: string; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={cn("inline-flex h-7 items-center gap-1 rounded-md border border-border px-1.5 text-[10px] enabled:hover:border-primary enabled:hover:text-primary disabled:opacity-35")}
    >
      <Icon className="size-3" /> <span className="hidden xl:inline">{label}</span>
      <span className="xl:hidden">{label.split(" ")[0] === "Near" ? label.split(" ")[1] : "Route"}</span>
    </button>
  );
}
