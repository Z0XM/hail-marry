"use client";

import { AdvancedMarker, Polyline, useMap } from "@vis.gl/react-google-maps";
import { StickyNote } from "lucide-react";
import { useEffect, useRef } from "react";
import { useUI } from "@/components/trip/store";
import type { NoteDTO, Plan, StopDTO, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";

/** Alternating orange shades so consecutive legs are distinguishable (day colours arrive with timing). */
export const LEG_COLORS = ["#FF6A00", "#FFA149", "#FF7E2E", "#FFC27A", "#E85D00", "#FFB15E"];

export function RouteLayer({ plan }: { plan: Plan | null | undefined }) {
  const showDetours = useUI((s) => s.layers.detours);
  const select = useUI((s) => s.select);
  if (!plan?.ready) return null;
  return (
    <>
      {plan.segments.flatMap((seg) =>
        seg.legs.map((leg, i) => (
          <Polyline
            key={`${seg.index}-${i}-${leg.polyline.length}`}
            encodedPath={leg.polyline}
            strokeColor={LEG_COLORS[seg.index % LEG_COLORS.length]}
            strokeOpacity={0.95}
            strokeWeight={4}
            zIndex={10}
            geodesic={plan.source !== "google"}
          />
        )),
      )}
      {/* Soft glow under the route */}
      {plan.segments.flatMap((seg) =>
        seg.legs.map((leg, i) => (
          <Polyline
            key={`g-${seg.index}-${i}-${leg.polyline.length}`}
            encodedPath={leg.polyline}
            strokeColor="#FF6A00"
            strokeOpacity={0.18}
            strokeWeight={12}
            zIndex={5}
            geodesic={plan.source !== "google"}
          />
        )),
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
            icons={[
              {
                icon: { path: "M 0,-1 0,1", strokeOpacity: 0.9, strokeColor: "#FFC27A", scale: 3 },
                offset: "0",
                repeat: "14px",
              },
            ]}
            geodesic={plan.source !== "google"}
          />
        ))}
    </>
  );
}

export function StopMarkers({ bundle, plan }: { bundle: TripBundle; plan: Plan | null | undefined }) {
  const select = useUI((s) => s.select);
  const selection = useUI((s) => s.selection);
  const seqIndex = new Map((plan?.sequence ?? []).map((id, i) => [id, i]));
  const anchors = bundle.stops.filter((s) => s.kind === "anchor");
  // A round trip's final anchor sits on top of the start; draw it once.
  const hidden = new Set<number>();
  const last = anchors.at(-1);
  if (last && anchors.length > 2 && same(last, anchors[0])) hidden.add(last.id);

  return (
    <>
      {bundle.stops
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
              index={seqIndex.get(s.id)}
              anchorLetter={String.fromCharCode(65 + anchors.findIndex((a) => a.id === s.id))}
              selected={selection?.kind === "stop" && selection.stopId === s.id}
            />
          </AdvancedMarker>
        ))}
    </>
  );
}

const same = (a: StopDTO, b: StopDTO) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

function StopGlyph({
  stop,
  index,
  anchorLetter,
  selected,
}: {
  stop: StopDTO;
  index: number | undefined;
  anchorLetter: string;
  selected: boolean;
}) {
  if (stop.kind === "anchor") {
    return (
      <div className={cn("group relative grid place-items-center", selected && "scale-125")}>
        <div className="size-5 rotate-45 border-2 border-background bg-primary shadow-[0_0_16px_#FF6A00]" />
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
          !off && !secondary && "border-background bg-primary text-primary-foreground shadow-[0_0_12px_#FF6A00aa]",
          !off && secondary && "border-dashed border-[#FFC27A] bg-background/80 text-[#FFC27A]",
          suggested && "border-info text-info",
        )}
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
