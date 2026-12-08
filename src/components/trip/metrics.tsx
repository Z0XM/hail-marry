"use client";

import { Fuel, MapPinned, Route, Timer, TriangleAlert } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDuration, formatKm } from "@/lib/format";
import type { Plan } from "@/lib/trip/types";

export function Metrics({ plan, fetching }: { plan: Plan | null | undefined; fetching: boolean }) {
  const t = plan?.ready ? plan.totals : null;
  return (
    <div className="hud pointer-events-auto relative flex items-center gap-x-5 gap-y-2 overflow-hidden px-4 py-2.5">
      {fetching && <div className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-primary" />}
      <Metric icon={<Route className="size-3.5" />} label="distance" value={t ? formatKm(t.distanceMeters) : "—"} />
      <Metric icon={<Timer className="size-3.5" />} label="driving" value={t ? formatDuration(t.driveSec) : "—"} />
      <Metric icon={<MapPinned className="size-3.5" />} label="stops" value={t ? `${t.stops}` : "—"} sub={t ? `${formatDuration(t.dwellMin * 60)} at stops` : undefined} />
      <Metric
        icon={<Fuel className="size-3.5" />}
        label="fuel"
        value={t?.fuelCost != null ? `₹${Math.round(t.fuelCost).toLocaleString("en-IN")}` : "—"}
        sub={t?.fuelLitres != null ? `${Math.round(t.fuelLitres)} L` : undefined}
      />
      {plan?.ready && (plan.source !== "google" || plan.warnings.length > 0) && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="flex cursor-help items-center gap-1 rounded border border-warning/40 px-1.5 py-0.5 font-mono text-[10px] uppercase text-warning">
                <TriangleAlert className="size-3" /> {plan.source !== "google" ? "estimate" : "warnings"}
              </span>
            }
          />
          <TooltipContent className="max-w-xs">
            {plan.source !== "google" && <p>Straight-line estimate: road routing needs GOOGLE_MAPS_SERVER_KEY.</p>}
            {plan.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

function Metric({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-center gap-2" title={sub}>
      <span className="text-primary">{icon}</span>
      <div>
        <div className="hud-label leading-none">{label}</div>
        <div className="tabular font-mono text-sm">{value}</div>
      </div>
    </div>
  );
}
