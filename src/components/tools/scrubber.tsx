"use client";

import { AdvancedMarker } from "@vis.gl/react-google-maps";
import { Car, X } from "lucide-react";
import { useUI } from "@/components/trip/store";
import type { ViewData } from "@/components/trip/use-trip";
import { fmtDateTime, type Schedule } from "@/lib/trip/schedule";
import { ghostAt } from "@/lib/trip/ghost";
import type { TripBundle } from "@/lib/trip/types";

/** Drag through the trip: a ghost car shows where the plan puts you at that moment. */
export function ScrubBar({ bundle, view, schedule }: { bundle: TripBundle; view: ViewData; schedule: Schedule }) {
  const scrub = useUI((s) => s.scrub);
  const setScrub = useUI((s) => s.setScrub);
  if (scrub == null || !schedule.ready) return null;
  const shown = schedule.journeys.filter((j) => view.visibleIds.has(j.journeyId));
  if (!shown.length) return null;
  const start = shown[0].startAt;
  const end = shown.at(-1)!.endAt;
  const g = ghostAt(schedule, bundle.stops, scrub, view.visibleIds);
  return (
    <div className="hud pointer-events-auto absolute inset-x-3 bottom-[4.5rem] z-20 mx-auto max-w-2xl px-3 py-2 md:bottom-4">
      <div className="mb-1 flex items-center gap-2 text-xs">
        <Car className="size-3.5 text-primary" />
        <span className="font-mono text-primary">{fmtDateTime(scrub)}</span>
        <span className="truncate text-muted-foreground">{g?.label}</span>
        <button onClick={() => setScrub(null)} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Close time scrubber">
          <X className="size-4" />
        </button>
      </div>
      <input
        type="range"
        min={start}
        max={end}
        step={5 * 60_000}
        value={Math.min(Math.max(scrub, start), end)}
        onChange={(e) => setScrub(Number(e.target.value))}
        className="w-full accent-[#FF6A00]"
        aria-label="Trip time"
      />
    </div>
  );
}

export function GhostCar({ bundle, view, schedule }: { bundle: TripBundle; view: ViewData; schedule: Schedule }) {
  const scrub = useUI((s) => s.scrub);
  if (scrub == null) return null;
  const g = ghostAt(schedule, bundle.stops, scrub, view.visibleIds);
  if (!g) return null;
  return (
    <AdvancedMarker position={g} zIndex={60} title={g.label}>
      <div className="grid size-8 place-items-center rounded-full border-2 border-primary bg-background/90 text-primary shadow-[0_0_14px] shadow-primary/60">
        <Car className="size-4" />
      </div>
    </AdvancedMarker>
  );
}
