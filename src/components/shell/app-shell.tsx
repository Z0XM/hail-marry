"use client";

import { CalendarClock, Fuel, MapPinned, Route, Timer } from "lucide-react";
import { TripMap, type MapsConfig } from "@/components/map/trip-map";
import { Logo } from "@/components/shell/logo";
import { UserMenu } from "@/components/shell/user-menu";
import type { PublicUser } from "@/lib/auth/session";

export function AppShell({ user, maps }: { user: PublicUser | null; maps: MapsConfig }) {
  return (
    <div className="relative h-full w-full">
      <TripMap config={maps} />

      {/* Top bar / mission header */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3">
        <div className="hud pointer-events-auto flex h-11 items-center gap-4 px-3">
          <Logo />
          <span className="hidden h-5 w-px bg-border sm:block" />
          <div className="hidden items-center gap-2 sm:flex">
            <span className="hud-label">mission</span>
            <span className="font-mono text-xs text-muted-foreground">no trip set up yet</span>
          </div>
        </div>
        <div className="hud pointer-events-auto flex h-11 items-center gap-2 px-2">
          <UserMenu user={user} />
        </div>
      </header>

      {/* Left panel: stops & timeline (Phase 2/3) */}
      <aside className="hud absolute bottom-24 left-3 top-[4.25rem] z-10 hidden w-80 flex-col md:flex">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="hud-label">stops</span>
          <MapPinned className="size-4 text-primary" />
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
          <Route className="size-6 text-primary" />
          <div className="font-mono text-sm">Waiting for a route</div>
          <p className="text-xs text-muted-foreground">
            {user
              ? "Trip setup (start, cities, end, departure, car) arrives in the next build."
              : "The crew hasn’t published a trip yet."}
          </p>
        </div>
      </aside>

      {/* Metrics strip */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center p-3">
        <div className="hud pointer-events-auto grid grid-cols-2 gap-x-6 gap-y-2 px-5 py-3 sm:grid-cols-4">
          <Metric icon={<Route className="size-3.5" />} label="distance" value="— km" />
          <Metric icon={<Timer className="size-3.5" />} label="drive time" value="—" />
          <Metric icon={<CalendarClock className="size-3.5" />} label="days" value="—" />
          <Metric icon={<Fuel className="size-3.5" />} label="fuel" value="₹ —" />
        </div>
      </footer>
    </div>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-primary">{icon}</span>
      <div>
        <div className="hud-label leading-none">{label}</div>
        <div className="tabular font-mono text-sm">{value}</div>
      </div>
    </div>
  );
}
