"use client";

import { CloudFog, Snowflake, TriangleAlert } from "lucide-react";
import { weatherEmoji, weatherLabel, weatherWarnings, type HourWeather } from "@/lib/geo/weather-types";
import { cn } from "@/lib/utils";

/** "⛅ 14°" plus an icon when there's a road warning. */
export function WeatherChip({ w, className }: { w: HourWeather | null | undefined; className?: string }) {
  if (!w) return null;
  const warns = weatherWarnings(w);
  const bad = warns.find((x) => x.level === "warn");
  const Icon = bad?.kind === "fog" || bad?.kind === "visibility" ? CloudFog : bad?.kind === "cold" ? Snowflake : TriangleAlert;
  return (
    <span
      className={cn("inline-flex items-center gap-0.5 font-mono text-[10px]", bad ? "text-warning" : "text-muted-foreground", className)}
      title={[weatherLabel(w.code), ...warns.map((x) => x.text)].join(" · ")}
    >
      <span className="text-[11px]">{weatherEmoji(w.code)}</span>
      {w.temp != null && `${Math.round(w.temp)}°`}
      {bad && <Icon className="size-3" />}
    </span>
  );
}

/** Full block for the stop card: conditions + every warning. */
export function WeatherBlock({ w, label }: { w: HourWeather | null | undefined; label: string }) {
  if (!w) return null;
  const warns = weatherWarnings(w);
  return (
    <div className="rounded-md border border-border bg-muted/20 px-2.5 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="text-base leading-none">{weatherEmoji(w.code)}</span>
        <span>{weatherLabel(w.code)}</span>
        {w.temp != null && <span className="font-mono">{Math.round(w.temp)}°C</span>}
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{label}</span>
      </div>
      {(w.precipProb != null || w.visibility != null) && (
        <div className="mt-1 font-mono text-[10px] text-muted-foreground">
          {w.precipProb != null && `rain ${w.precipProb}%`}
          {w.visibility != null && ` · visibility ${w.visibility >= 10000 ? "10+ km" : `${(w.visibility / 1000).toFixed(1)} km`}`}
          {w.wind != null && ` · wind ${Math.round(w.wind)} km/h`}
        </div>
      )}
      {warns.map((x) => (
        <div key={x.kind} className={cn("mt-1 flex items-center gap-1", x.level === "warn" ? "text-warning" : "text-muted-foreground")}>
          <TriangleAlert className="size-3 shrink-0" /> {x.text}
        </div>
      ))}
    </div>
  );
}
