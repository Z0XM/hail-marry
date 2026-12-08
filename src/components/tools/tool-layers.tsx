"use client";

import { AdvancedMarker, useMap } from "@vis.gl/react-google-maps";
import { Fuel, Sparkles } from "lucide-react";
import { useEffect } from "react";
import { useUI } from "@/components/trip/store";
import type { RefuelPoint } from "@/lib/trip/fuel";
import { fmtTime } from "@/lib/trip/schedule";

/** Results of the last nearby / along-route search. Clicking one opens it in the place card. */
export function NearbyMarkers() {
  const nearby = useUI((s) => s.nearby);
  const select = useUI((s) => s.select);
  if (!nearby?.results.length) return null;
  return (
    <>
      {nearby.results.map((p, i) => (
        <AdvancedMarker
          key={p.placeId}
          position={{ lat: p.lat, lng: p.lng }}
          zIndex={40}
          title={p.name}
          onClick={() => select({ kind: "place", place: { placeId: p.placeId, name: p.name, address: p.address, lat: p.lat, lng: p.lng, state: null }, allowed: true })}
        >
          <div className="grid size-6 place-items-center rounded-full border-2 border-background bg-sky-400 font-mono text-[10px] font-bold text-background shadow-[0_0_8px] shadow-sky-400/60">
            {i + 1}
          </div>
        </AdvancedMarker>
      ))}
    </>
  );
}

/** Where the fuel planner suggests filling up. */
export function RefuelMarkers({ points }: { points: RefuelPoint[] }) {
  const on = useUI((s) => s.layers.fuel);
  if (!on || !points.length) return null;
  return (
    <>
      {points.map((p, i) => (
        <AdvancedMarker key={i} position={p} zIndex={20} title={`Refuel around here (~${p.km} km, ${fmtTime(p.eta)})`}>
          <div className="grid size-6 place-items-center rounded-md border border-warning/60 bg-background/90 text-warning shadow">
            <Fuel className="size-3.5" />
          </div>
        </AdvancedMarker>
      ))}
    </>
  );
}

/** Google's live traffic overlay. */
export function TrafficLayer() {
  const map = useMap();
  const on = useUI((s) => s.layers.traffic);
  useEffect(() => {
    if (!map || !on || typeof google === "undefined") return;
    const layer = new google.maps.TrafficLayer();
    layer.setMap(map);
    return () => layer.setMap(null);
  }, [map, on]);
  return null;
}

/** Places the co-pilot found. Click one to inspect / add it. */
export function AiPlaceMarkers() {
  const ai = useUI((s) => s.aiPlaces);
  const select = useUI((s) => s.select);
  if (!ai?.places.length) return null;
  return (
    <>
      {ai.places.map((p, i) => (
        <AdvancedMarker
          key={`${p.placeId ?? i}`}
          position={{ lat: p.lat, lng: p.lng }}
          zIndex={45}
          title={p.name}
          onClick={() => select({ kind: "place", place: { placeId: p.placeId, name: p.name, address: p.address, lat: p.lat, lng: p.lng, state: null }, allowed: true })}
        >
          <div className="flex items-center gap-1 rounded-full border border-info/60 bg-background/90 py-0.5 pl-1 pr-1.5 text-[10px] text-info shadow-[0_0_8px] shadow-info/40">
            <Sparkles className="size-3" />
            <span className="max-w-28 truncate">{p.name}</span>
          </div>
        </AdvancedMarker>
      ))}
    </>
  );
}
