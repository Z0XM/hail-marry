"use client";

import { SunMoon } from "lucide-react";
import { useUI } from "@/components/trip/store";
import { DAYPART_INFO, type DayPart } from "@/lib/trip/daypart";
import { cn } from "@/lib/utils";

const ORDER: DayPart[] = ["morning", "afternoon", "evening", "night"];

/** Map-corner switch: colour the route by time of day, with its key. */
export function DaypartControl({ className }: { className?: string }) {
  const on = useUI((s) => s.layers.daypart);
  const toggle = useUI((s) => s.toggleLayer);
  return (
    <div className={cn("hud pointer-events-auto flex items-center gap-2 px-2 py-1.5 text-[11px]", className)}>
      <button
        onClick={() => toggle("daypart")}
        className={cn("flex items-center gap-1.5 font-mono", on ? "text-primary" : "text-muted-foreground hover:text-foreground")}
        title="Colour the route by the time of day you'll be driving it"
        aria-pressed={on}
      >
        <SunMoon className="size-3.5" />
        Time of day
      </button>
      {on &&
        ORDER.map((p) => (
          <span key={p} className="hidden items-center gap-1 sm:inline-flex" title={`${DAYPART_INFO[p].hours} IST`}>
            <span className="h-1.5 w-4 rounded-full" style={{ background: DAYPART_INFO[p].color }} />
            {DAYPART_INFO[p].label}
          </span>
        ))}
      {on && (
        <span className="inline-flex gap-0.5 sm:hidden">
          {ORDER.map((p) => (
            <span key={p} title={DAYPART_INFO[p].label}>
              {DAYPART_INFO[p].emoji}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
