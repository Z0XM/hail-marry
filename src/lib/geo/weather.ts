import "server-only";
import { cached } from "./cache";

import type { HourWeather } from "./weather-types";
export type { HourWeather };

type OM = {
  hourly?: {
    time: number[];
    temperature_2m: (number | null)[];
    precipitation_probability: (number | null)[];
    weather_code: (number | null)[];
    visibility: (number | null)[];
    wind_speed_10m: (number | null)[];
  };
};

const cell = (v: number) => Math.round(v * 10) / 10; // ~11 km cells share a forecast

/** Forecast series for one ~11 km cell, cached 3 h. */
async function series(lat: number, lng: number): Promise<HourWeather[]> {
  const la = cell(lat);
  const ln = cell(lng);
  return cached("weather", { la, ln }, 3 * 3600, "weather.openmeteo", async () => {
    const qs = new URLSearchParams({
      latitude: String(la),
      longitude: String(ln),
      hourly: "temperature_2m,precipitation_probability,weather_code,visibility,wind_speed_10m",
      forecast_days: "16",
      timeformat: "unixtime",
      timezone: "UTC",
    });
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${qs}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Weather service ${res.status}`);
    const d = (await res.json()) as OM;
    const h = d.hourly;
    if (!h) return [];
    return h.time.map((t, i) => ({
      time: t * 1000,
      temp: h.temperature_2m[i],
      precipProb: h.precipitation_probability[i],
      code: h.weather_code[i],
      visibility: h.visibility[i],
      wind: h.wind_speed_10m[i],
    }));
  });
}

/** Weather at each (place, time); null when the time is outside the forecast window. */
export async function weatherAt(points: { lat: number; lng: number; at: number }[]): Promise<(HourWeather | null)[]> {
  return Promise.all(
    points.map(async (p) => {
      try {
        const s = await series(p.lat, p.lng);
        if (!s.length || p.at < s[0].time - 3600_000 || p.at > s.at(-1)!.time + 3600_000) return null;
        return s.reduce((best, h) => (Math.abs(h.time - p.at) < Math.abs(best.time - p.at) ? h : best), s[0]);
      } catch {
        return null;
      }
    }),
  );
}
