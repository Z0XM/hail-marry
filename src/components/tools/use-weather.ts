"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/fetcher";
import type { HourWeather } from "@/lib/geo/weather-types";
import type { Schedule } from "@/lib/trip/schedule";
import type { TripBundle } from "@/lib/trip/types";

const HORIZON = 16 * 86_400_000;

/**
 * Forecast at the time the crew is planned to be at each stop (key `s<stopId>`)
 * and at the middle of each leg (key `l<from>-<to>`). Only within the 16-day forecast window.
 */
export function useWeather(bundle: TripBundle | undefined, schedule: Schedule) {
  const [now] = useStableNow();
  const byId = new Map((bundle?.stops ?? []).map((s) => [s.id, s]));
  const points: { key: string; lat: number; lng: number; at: number }[] = [];
  if (schedule.ready) {
    for (const js of schedule.journeys) {
      for (const st of js.stops) {
        const s = byId.get(st.stopId);
        const at = st.arriveAt ?? st.departAt;
        if (s && at != null && at > now - 3600_000 && at < now + HORIZON) points.push({ key: `s${st.stopId}`, lat: s.lat, lng: s.lng, at: Math.round(at) });
      }
      for (const l of js.legs) {
        const a = byId.get(l.fromId);
        const b = byId.get(l.toId);
        const at = (l.departAt + l.arriveAt) / 2;
        if (a && b && at > now - 3600_000 && at < now + HORIZON) points.push({ key: `l${l.fromId}-${l.toId}`, lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2, at: Math.round(at) });
      }
    }
  }
  const pts = points.slice(0, 120);
  // Round times to the hour in the key so small schedule shifts don't refetch.
  const sig = pts.map((p) => `${p.key}@${Math.round(p.at / 3600_000)}`).join("|");
  const q = useQuery({
    queryKey: ["weather", sig],
    enabled: pts.length > 0,
    staleTime: 30 * 60_000,
    queryFn: () => api<{ weather: Record<string, HourWeather | null> }>("/api/weather", { method: "POST", json: { points: pts } }),
  });
  return q.data?.weather ?? {};
}

export type WeatherMap = Record<string, HourWeather | null>;

/** Now, fixed for the component's life (the forecast window doesn't need to tick). */
function useStableNow() {
  return useState(() => Date.now());
}
