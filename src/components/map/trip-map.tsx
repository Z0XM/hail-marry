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
  onClick,
  children,
}: {
  config: MapsConfig;
  region: RegionDTO | undefined;
  onClick?: (e: MapMouseEvent) => void;
  children?: React.ReactNode;
}) {
  const b = region?.bounds;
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
    () => (b ? { lat: (b.south + b.north) / 2, lng: (b.west + b.east) / 2 } : { lat: 23.5, lng: 75.5 }),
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
