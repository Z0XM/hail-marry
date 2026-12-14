"use client";

import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarClock, Eye, Flag, IndianRupee, Layers, MapPin, Palette, Plus, Redo2, Search, Settings2, Shield, StickyNote, Undo2 } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import type { PublicUser } from "@/lib/auth/session";
import type { TripBundle } from "@/lib/trip/types";
import { useUI } from "./store";
import { useTripActions } from "./use-trip";

export function CommandPalette({ bundle, user, focusSearch }: { bundle: TripBundle | undefined; user: PublicUser | null; focusSearch: () => void }) {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPaletteOpen);
  const ui = useUI();
  const actions = useTripActions();
  const router = useRouter();
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Command palette">
      <CommandInput placeholder="Type a command or a stop name…" />
      <CommandList>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {user && (
          <CommandGroup heading="Actions">
            <CommandItem onSelect={run(() => setTimeout(focusSearch, 50))}>
              <Search /> Search places to add
              <CommandShortcut>/</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={run(() => ui.setSetupOpen(true))}>
              <Settings2 /> Trip setup (start, cities, departure, car)
            </CommandItem>
            {bundle?.trip && (
              <CommandItem onSelect={run(() => ui.setNoteDraft({ target: "trip", label: "Note on the whole trip" }))}>
                <StickyNote /> New trip note
              </CommandItem>
            )}
            <CommandItem disabled={!bundle?.canUndo} onSelect={run(actions.undo)}>
              <Undo2 /> Undo
              <CommandShortcut>Ctrl Z</CommandShortcut>
            </CommandItem>
            <CommandItem disabled={!bundle?.canRedo} onSelect={run(actions.redo)}>
              <Redo2 /> Redo
              <CommandShortcut>Ctrl Shift Z</CommandShortcut>
            </CommandItem>
            {user.role === "admin" && (
              <CommandItem onSelect={run(() => router.push("/admin"))}>
                <Shield /> Admin console
              </CommandItem>
            )}
          </CommandGroup>
        )}
        <CommandGroup heading="View">
          {bundle && bundle.journeys.length > 1 && (
            <>
              {bundle.journeys.map((j) => (
                <CommandItem key={j.id} value={`show journey ${j.name}`} onSelect={run(() => ui.setView(j.id))}>
                  <Flag /> Show only {j.name}
                </CommandItem>
              ))}
              <CommandItem value="show all journeys" onSelect={run(() => ui.setView("all"))}>
                <Flag /> Show all journeys
              </CommandItem>
            </>
          )}
          {bundle?.trip && (
            <CommandItem onSelect={run(() => ui.setMissionHidden(!ui.missionHidden))}>
              <Eye /> {ui.missionHidden ? "Show" : "Hide"} the trip status bar
            </CommandItem>
          )}
          <CommandItem onSelect={run(() => ui.toggleLayer("notes"))}>
            <Layers /> {ui.layers.notes ? "Hide" : "Show"} notes on map
          </CommandItem>
          <CommandItem onSelect={run(() => ui.setMode(ui.mode === "map" ? "itinerary" : "map"))}>
            <CalendarClock /> {ui.mode === "map" ? "Itinerary view (days × hours)" : "Back to the map"}
          </CommandItem>
          <CommandItem onSelect={run(() => ui.setPanel("plan"))}>
            <CalendarClock /> Day-by-day plan
          </CommandItem>
          <CommandItem onSelect={run(() => ui.setPanel("bookings"))}>
            <CalendarCheck /> Bookings
          </CommandItem>
          {user && (
            <>
              <CommandItem onSelect={run(() => ui.setPanel("costs"))}>
                <IndianRupee /> Costs &amp; per-head split
              </CommandItem>
              {bundle?.trip && (
                <CommandItem onSelect={run(() => ui.setBookingDraft({}))}>
                  <Plus /> New booking
                </CommandItem>
              )}
            </>
          )}
          <CommandItem onSelect={run(() => ui.toggleLayer("days"))}>
            <Palette /> {ui.layers.days ? "Colour route by journey" : "Colour route by day"}
          </CommandItem>
          <CommandItem onSelect={run(() => ui.toggleLayer("daypart"))}>
            <Palette /> {ui.layers.daypart ? "Stop colouring by time of day" : "Colour route by time of day"}
          </CommandItem>
          <CommandItem onSelect={run(() => ui.toggleLayer("detours"))}>
            <Eye /> {ui.layers.detours ? "Hide" : "Show"} optional detours
          </CommandItem>
          {bundle?.stops.length ? (
            <CommandItem onSelect={run(() => ui.flyTo({ fit: bundle.stops.filter((s) => s.enabled) }))}>
              <Flag /> Fit whole trip
            </CommandItem>
          ) : null}
        </CommandGroup>
        {bundle?.stops.length ? (
          <CommandGroup heading="Stops">
            {bundle.stops.map((s) => (
              <CommandItem
                key={s.id}
                value={`stop ${s.name} ${s.id}`}
                onSelect={run(() => {
                  ui.select({ kind: "stop", stopId: s.id });
                  ui.flyTo({ lat: s.lat, lng: s.lng, zoom: 12 });
                })}
              >
                <MapPin className={s.enabled ? "text-primary" : "text-muted-foreground"} /> {s.name}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
