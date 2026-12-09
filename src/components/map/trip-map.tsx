"use client";

import { APIProvider, ColorScheme, Map, RenderingType, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { MapPinOff } from "lucide-react";
import { useMemo } from "react";
import type { RegionDTO } from "@/lib/trip/types";

export type MapsConfig = { apiKey: string | null; mapId: string | null };

const PAD = 1.5; // degrees of slack around the trip region so panning never feels boxed in

export function TripMap({
  config,
  region,
  include,
  onClick,
  children,
}: {
  config: MapsConfig;
  region: RegionDTO | undefined;
  /** Points that must stay reachable even outside the trip region (e.g. someone sharing from another city). */
  include?: { lat: number; lng: number }[];
  onClick?: (e: MapMouseEvent) => void;
  children?: React.ReactNode;
}) {
  const r = region?.bounds;
  // Grow the region to cover the extra points; rounded so small moves don't change the key.
  const b = r
    ? (include ?? []).reduce(
        (a, p) => ({
          south: Math.min(a.south, Math.floor(p.lat)),
          north: Math.max(a.north, Math.ceil(p.lat)),
          west: Math.min(a.west, Math.floor(p.lng)),
          east: Math.max(a.east, Math.ceil(p.lng)),
        }),
        { south: r.south, north: r.north, west: r.west, east: r.east },
      )
    : undefined;
  const key = b ? `${b.south},${b.west},${b.north},${b.east}` : "";
  // Stable objects so the map doesn't re-apply options on every render.
  const restriction = useMemo(
    () =>
      b
        ? { latLngBounds: { south: b.south - PAD, west: b.west - PAD, north: b.north + PAD, east: b.east + PAD }, strictBounds: false }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const center = useMemo(
    () => (r ? { lat: (r.south + r.north) / 2, lng: (r.west + r.east) / 2 } : { lat: 23.5, lng: 75.5 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  if (!config.apiKey) return <MapPlaceholder />;
  return (
    <APIProvider apiKey={config.apiKey} region="IN" language="en">
      <Map
        className="absolute inset-0"
        mapId={config.mapId ?? "DEMO_MAP_ID"}
        colorScheme={ColorScheme.DARK}
        renderingType={RenderingType.VECTOR}
        defaultCenter={center}
        defaultZoom={6}
        minZoom={5}
        gestureHandling="greedy"
        disableDefaultUI
        zoomControl
        clickableIcons
        restriction={restriction}
        onClick={onClick}
      >
        {children}
      </Map>
    </APIProvider>
  );
}

/** Shown until a Google Maps browser key is configured. */
function MapPlaceholder() {
  return (
    <div className="grid-bg absolute inset-0 grid place-items-center">
      <div className="hud max-w-sm p-5 text-center">
        <MapPinOff className="mx-auto mb-3 size-6 text-primary" />
        <div className="font-mono text-sm font-semibold tracking-wider">MAP OFFLINE</div>
        <p className="mt-2 text-xs text-muted-foreground">
          Set <code className="text-primary">GOOGLE_MAPS_BROWSER_KEY</code> and{" "}
          <code className="text-primary">GOOGLE_MAP_ID</code> in the environment to load the map. Everything else
          still works from the side panel.
        </p>
      </div>
    </div>
  );
}
