"use client";

import { APIProvider, ColorScheme, Map, RenderingType } from "@vis.gl/react-google-maps";
import { MapPinOff } from "lucide-react";

export type MapsConfig = { apiKey: string | null; mapId: string | null };

// Roughly the centre of the Pune–Udaipur–Delhi triangle; the trip's own bounds take over once set.
const INDIA_WEST = { lat: 23.5, lng: 75.5 };

export function TripMap({ config, children }: { config: MapsConfig; children?: React.ReactNode }) {
  if (!config.apiKey) return <MapPlaceholder />;
  return (
    <APIProvider apiKey={config.apiKey} region="IN" language="en">
      <Map
        className="absolute inset-0"
        mapId={config.mapId ?? "DEMO_MAP_ID"}
        colorScheme={ColorScheme.DARK}
        renderingType={RenderingType.VECTOR}
        defaultCenter={INDIA_WEST}
        defaultZoom={6}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons={false}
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
          <code className="text-primary">GOOGLE_MAP_ID</code> in the environment to load the map.
        </p>
      </div>
    </div>
  );
}
