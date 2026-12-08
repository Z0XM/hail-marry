// Shared (client + server) weather shapes and the road warnings we derive from them.

export type HourWeather = {
  time: number;
  temp: number | null;
  precipProb: number | null;
  code: number | null;
  visibility: number | null;
  wind: number | null;
};

export type WeatherWarning = { kind: "fog" | "visibility" | "cold" | "rain" | "storm" | "heat" | "wind"; text: string; level: "warn" | "info" };

/** WMO weather code → short label. */
export function weatherLabel(code: number | null): string {
  if (code == null) return "—";
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code >= 95) return "Thunderstorm";
  return "—";
}

export function weatherEmoji(code: number | null): string {
  if (code == null) return "·";
  if (code === 0) return "☀️";
  if (code <= 2) return "⛅";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if (code >= 95) return "⛈️";
  if (code >= 51) return "🌧️";
  return "·";
}

/** Road-relevant warnings: fog / low visibility first, then cold, rain, storms. */
export function weatherWarnings(w: HourWeather | null | undefined): WeatherWarning[] {
  if (!w) return [];
  const out: WeatherWarning[] = [];
  const fog = w.code === 45 || w.code === 48;
  if (fog) out.push({ kind: "fog", text: "Fog forecast — slow down, low beams, keep distance", level: "warn" });
  if (w.visibility != null && w.visibility < 1000 && !fog) out.push({ kind: "visibility", text: `Low visibility (${Math.round(w.visibility)} m)`, level: "warn" });
  else if (w.visibility != null && w.visibility < 1000 && fog) out[0].text = `Fog, visibility ~${Math.round(w.visibility)} m — slow down, low beams`;
  if (w.code != null && w.code >= 95) out.push({ kind: "storm", text: "Thunderstorm forecast", level: "warn" });
  else if (w.precipProb != null && w.precipProb >= 60) out.push({ kind: "rain", text: `Rain likely (${w.precipProb}%)`, level: "info" });
  if (w.temp != null && w.temp <= 6) out.push({ kind: "cold", text: `Very cold (${Math.round(w.temp)}°C) — warm layers`, level: "warn" });
  else if (w.temp != null && w.temp <= 10) out.push({ kind: "cold", text: `Cold (${Math.round(w.temp)}°C)`, level: "info" });
  if (w.temp != null && w.temp >= 40) out.push({ kind: "heat", text: `Very hot (${Math.round(w.temp)}°C) — carry water`, level: "warn" });
  if (w.wind != null && w.wind >= 45) out.push({ kind: "wind", text: `Strong wind (${Math.round(w.wind)} km/h)`, level: "info" });
  return out;
}
