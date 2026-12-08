"use client";

import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useUI } from "./store";
import { JOURNEY_COLORS } from "./use-trip";

/** Going / Return / … / All. Hidden when the trip has a single journey. */
export function ViewToggle({ bundle, className }: { bundle: TripBundle; className?: string }) {
  const view = useUI((s) => s.view);
  const setView = useUI((s) => s.setView);
  const select = useUI((s) => s.select);
  if (bundle.journeys.length < 2) return null;
  const pick = (v: "all" | number) => {
    setView(v);
    select(null);
  };
  return (
    <div className={cn("flex items-center gap-0.5 rounded-md p-0.5", className)} role="tablist" aria-label="Which journey to show">
      {bundle.journeys.map((j, i) => {
        const color = JOURNEY_COLORS[i % JOURNEY_COLORS.length];
        const active = view === j.id;
        return (
          <button
            key={j.id}
            role="tab"
            aria-selected={active}
            onClick={() => pick(j.id)}
            className={cn(
              "flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors",
              active ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="size-2 rounded-full" style={{ background: color, boxShadow: active ? `0 0 8px ${color}` : undefined }} />
            {j.name}
          </button>
        );
      })}
      <button
        role="tab"
        aria-selected={view === "all"}
        onClick={() => pick("all")}
        className={cn(
          "rounded px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors",
          view === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        All
      </button>
    </div>
  );
}
