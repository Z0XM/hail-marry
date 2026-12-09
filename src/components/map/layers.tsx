"use client";

import { AdvancedMarker, Polyline, useMap } from "@vis.gl/react-google-maps";
import { StickyNote } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import { useUI } from "@/components/trip/store";
import type { ViewData } from "@/components/trip/use-trip";
import type { NoteDTO, StopDTO, TripBundle } from "@/lib/trip/types";
import { decodePolyline, haversineMeters } from "@/lib/geo/polyline";
import { DAYPART_INFO, splitLegByDaypart } from "@/lib/trip/daypart";
import { fmtTime, type LegTime, type Schedule } from "@/lib/trip/schedule";
import { cn } from "@/lib/utils";

export const DAY_COLORS = ["#FF6A00", "#22D3EE", "#A3E635", "#F472B6", "#FACC15", "#818CF8", "#34D399", "#FB7185"];

/** How far along a leg (0–1) a clicked point is, by distance along the line. */
function fractionAlong(encoded: string, p: { lat: number; lng: number }) {
  const pts = decodePolyline(encoded);
  if (pts.length < 2) return 0.5;
  let best = 0;
  let bestD = Infinity;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversineMeters(pts[i - 1], pts[i]));
  pts.forEach((q, i) => {
    const d = haversineMeters(q, p);
    if (d < bestD) [bestD, best] = [d, i];
  });
  return cum.at(-1)! > 0 ? cum[best] / cum.at(-1)! : 0.5;
}

export function RouteLayer({ view, schedule }: { view: ViewData; schedule: Schedule }) {
  const showDetours = useUI((s) => s.layers.detours);
  const byDay = useUI((s) => s.layers.days);
  const byPart = useUI((s) => s.layers.daypart);
  const select = useUI((s) => s.select);
  const legTime = new Map<string, LegTime>();
  for (const js of schedule.journeys) for (const l of js.legs) legTime.set(`${l.fromId}-${l.toId}`, l);
  return (
    <>
      {view.journeys.map(({ id, color, plan }) => {
        if (!plan?.ready) return null;
        const geodesic = plan.source !== "google";
        return (
          <Fragment key={id}>
            {plan.segments.flatMap((seg) =>
              seg.legs.map((leg, i) => {
                const lt = legTime.get(`${leg.fromId}-${leg.toId}`);
                const day = lt?.day;
                const c = byDay && day ? DAY_COLORS[(day - 1) % DAY_COLORS.length] : color;
                // Time of day: cut the drive where morning/afternoon/evening/night change.
                const parts = byPart && lt ? splitLegByDaypart(leg.polyline, lt.departAt, lt.arriveAt) : null;
                const onClick = (e: google.maps.MapMouseEvent) => {
                  const ll = e.latLng?.toJSON();
                  if (!ll) return;
                  e.stop();
                  select({ kind: "road", ...ll, journeyId: id, fromId: leg.fromId, toId: leg.toId, fraction: fractionAlong(leg.polyline, ll) });
                };
                return (
                  <Fragment key={`${seg.index}-${i}-${leg.polyline.length}`}>
                    {/* Wide, faint halo doubles as an easy click target. */}
                    <Polyline encodedPath={leg.polyline} strokeColor={c} strokeOpacity={0.16} strokeWeight={14} zIndex={5} geodesic={geodesic} clickable onClick={onClick} />
                    {parts?.slice(1).map((p) => (
                      // Where the drive crosses into a new part of the day: "🌙 20:00".
                      <AdvancedMarker key={`pm${p.from}`} position={p.path[0]} zIndex={12} onClick={() => select({ kind: "road", ...p.path[0], journeyId: id, fromId: leg.fromId, toId: leg.toId, fraction: fractionAlong(leg.polyline, p.path[0]) })}>
                        <div
                          className="flex items-center gap-1 rounded-full border bg-background/90 px-1.5 py-0.5 font-mono text-[10px] leading-none shadow"
                          style={{ borderColor: DAYPART_INFO[p.part].color, color: DAYPART_INFO[p.part].color }}
                          title={`${DAYPART_INFO[p.part].label} from ${fmtTime(p.from)}`}
                        >
                          {DAYPART_INFO[p.part].emoji} {fmtTime(p.from)}
                        </div>
                      </AdvancedMarker>
                    ))}
                    {parts?.map((p, k) => (
                      <Polyline
                        key={`p${k}-${p.from}`}
                        path={p.path}
                        strokeColor={DAYPART_INFO[p.part].color}
                        strokeOpacity={0.95}
                        strokeWeight={5}
                        zIndex={11}
                        geodesic={geodesic}
                        clickable
                        onClick={onClick}
                      />
                    ))}
                    {/* Alternate brightness per leg so consecutive legs are distinguishable. */}
                    <Polyline
                      encodedPath={leg.polyline}
                      strokeColor={c}
                      strokeOpacity={parts?.length ? 0 : seg.index % 2 ? 0.7 : 0.95}
                      strokeWeight={4}
                      zIndex={10}
                      geodesic={geodesic}
                      clickable
                      onClick={onClick}
                    />
                  </Fragment>
                );
              }),
            )}
            {showDetours &&
              plan.detours.map((d) => (
                <Polyline
                  key={`d-${d.stopId}-${d.polyline.length}`}
                  encodedPath={d.polyline}
                  strokeOpacity={0}
                  zIndex={8}
                  clickable
                  onClick={() => select({ kind: "stop", stopId: d.stopId })}
                  icons={[{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.85, strokeColor: color, scale: 3 }, offset: "0", repeat: "14px" }]}
                  geodesic={geodesic}
                />
              ))}
          </Fragment>
        );
      })}
    </>
  );
}

export function StopMarkers({ bundle, view }: { bundle: TripBundle; view: ViewData }) {
  const select = useUI((s) => s.select);
  const selection = useUI((s) => s.selection);
  const seqIndex = new Map<number, number>();
  for (const j of view.journeys) (j.plan?.sequence ?? []).forEach((id, i) => seqIndex.set(id, i));
  const visible = bundle.stops.filter((s) => view.visibleIds.has(s.journeyId));

  // Main stops of different journeys often share a city (Going ends where Return starts): draw each place once.
  const anchorLetters = new Map<number, string>();
  const seen = new Map<string, number>();
  const hidden = new Set<number>();
  for (const j of view.journeys) {
    const anchors = visible.filter((s) => s.journeyId === j.id && s.kind === "anchor");
    anchors.forEach((a, i) => {
      anchorLetters.set(a.id, String.fromCharCode(65 + i));
      const k = `${a.lat.toFixed(4)},${a.lng.toFixed(4)}`;
      if (seen.has(k)) hidden.add(a.id);
      else seen.set(k, a.id);
    });
  }

  return (
    <>
      {visible
        .filter((s) => !hidden.has(s.id))
        .map((s) => (
          <AdvancedMarker
            key={s.id}
            position={{ lat: s.lat, lng: s.lng }}
            zIndex={s.kind === "anchor" ? 30 : s.enabled ? 20 : 10}
            onClick={() => select({ kind: "stop", stopId: s.id })}
            title={s.name}
          >
            <StopGlyph
              stop={s}
              color={view.colorOf(s.journeyId)}
              index={seqIndex.get(s.id)}
              anchorLetter={anchorLetters.get(s.id) ?? ""}
              selected={selection?.kind === "stop" && selection.stopId === s.id}
            />
          </AdvancedMarker>
        ))}
    </>
  );
}

function StopGlyph({
  stop,
  color,
  index,
  anchorLetter,
  selected,
}: {
  stop: StopDTO;
  color: string;
  index: number | undefined;
  anchorLetter: string;
  selected: boolean;
}) {
  if (stop.kind === "anchor") {
    return (
      <div className={cn("group relative grid place-items-center", selected && "scale-125")}>
        <div className="size-5 rotate-45 border-2 border-background" style={{ background: color, boxShadow: `0 0 16px ${color}` }} />
        <span className="absolute font-mono text-[10px] font-bold text-primary-foreground">{anchorLetter}</span>
        <Label text={stop.name} strong />
      </div>
    );
  }
  const off = !stop.enabled;
  const secondary = stop.priority === "secondary";
  const suggested = stop.state === "suggested";
  return (
    <div className={cn("group relative grid place-items-center transition-transform", selected && "scale-125")}>
      <div
        className={cn(
          "grid size-6 place-items-center rounded-full border-2 font-mono text-[10px] font-bold",
          off && "border-muted-foreground/50 bg-muted text-muted-foreground opacity-60",
          !off && !secondary && "border-background text-black",
          !off && secondary && "border-dashed bg-background/80",
          suggested && "border-info text-info",
        )}
        style={
          off
            ? undefined
            : secondary
              ? { borderColor: color, color }
              : { background: color, boxShadow: `0 0 12px ${color}aa` }
        }
      >
        {!off && !secondary && index != null ? index : "•"}
      </div>
      <Label text={stop.name} dim={off} />
    </div>
  );
}

function Label({ text, strong, dim }: { text: string; strong?: boolean; dim?: boolean }) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-background/85 px-1.5 py-0.5 font-mono text-[10px] backdrop-blur",
        strong ? "text-foreground" : "text-muted-foreground opacity-0 group-hover:opacity-100",
        dim && "line-through",
      )}
    >
      {text}
    </span>
  );
}

export function NoteMarkers({ notes }: { notes: NoteDTO[] }) {
  const show = useUI((s) => s.layers.notes);
  const select = useUI((s) => s.select);
  if (!show) return null;
  return (
    <>
      {notes
        .filter((n) => n.lat != null && n.lng != null && n.target !== "stop")
        .map((n) => (
          <AdvancedMarker
            key={n.id}
            position={{ lat: n.lat!, lng: n.lng! }}
            zIndex={15}
            onClick={() => select({ kind: "note", noteId: n.id })}
            title={n.body.slice(0, 60)}
          >
            <div
              className="grid size-6 place-items-center rounded-md border border-background shadow-lg"
              style={{ background: n.authorColor }}
            >
              <StickyNote className="size-3.5 text-black/80" />
            </div>
          </AdvancedMarker>
        ))}
    </>
  );
}

export function DroppedPin({ lat, lng }: { lat: number; lng: number }) {
  return (
    <AdvancedMarker position={{ lat, lng }} zIndex={40}>
      <div className="relative grid size-8 place-items-center">
        <span className="pulse-ring absolute inset-0 rounded-full bg-primary/40" />
        <span className="size-3 rounded-full border-2 border-background bg-primary" />
      </div>
    </AdvancedMarker>
  );
}

/** Applies camera requests from the store, and fits the trip once on first load. */
export function CameraController({ bundle }: { bundle: TripBundle | undefined }) {
  const map = useMap();
  const camera = useUI((s) => s.camera);
  const fitted = useRef(false);

  useEffect(() => {
    if (!map || !camera) return;
    const r = camera.req;
    if ("fit" in r) fit(map, r.fit);
    else {
      map.panTo({ lat: r.lat, lng: r.lng });
      if (r.zoom) map.setZoom(r.zoom);
    }
  }, [map, camera]);

  useEffect(() => {
    if (!map || fitted.current || !bundle?.stops.length) return;
    fitted.current = true;
    fit(map, bundle.stops.filter((s) => s.enabled));
  }, [map, bundle]);

  return null;
}

function fit(map: google.maps.Map, pts: { lat: number; lng: number }[]) {
  if (!pts.length) return;
  if (pts.length === 1) {
    map.panTo(pts[0]);
    map.setZoom(12);
    return;
  }
  const b = new google.maps.LatLngBounds();
  pts.forEach((p) => b.extend(p));
  map.fitBounds(b, { top: 80, bottom: 110, left: 360, right: 40 });
}
