"use client";

import type { MapMouseEvent } from "@vis.gl/react-google-maps";
import { Car, ListChecks, CalendarClock, CalendarCheck, Wrench, CalendarRange, Command, IndianRupee, List, LocateFixed, Map as MapIcon, Radio, Redo2, ScrollText, Settings2, StickyNote, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CameraController, DroppedPin, NoteMarkers, RouteLayer, StopMarkers } from "@/components/map/layers";
import { TripMap, type MapsConfig } from "@/components/map/trip-map";
import { DriveMode } from "@/components/tools/drive-mode";
import { AiDock } from "@/components/ai/ai-dock";
import { AiPlaceMarkers, NearbyMarkers, RefuelMarkers, TrafficLayer } from "@/components/tools/tool-layers";
import { ToolsPanel } from "@/components/tools/tools-panel";
import { Briefing } from "@/components/tools/briefing";
import { DaypartControl } from "@/components/map/daypart-legend";
import { GhostCar, ScrubBar } from "@/components/tools/scrubber";
import { SosCard } from "@/components/tools/sos-card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LiveFeed } from "@/components/live/live-feed";
import { LiveMarkers, TrailLayer } from "@/components/live/live-layers";
import { LivePanel } from "@/components/live/live-panel";
import { LocationSharer } from "@/components/live/location-sharer";
import { MissionBar } from "@/components/live/mission-bar";
import { Logo } from "@/components/shell/logo";
import { UserMenu } from "@/components/shell/user-menu";
import { BookingDialog } from "@/components/trip/booking-dialog";
import { BookingsPanel } from "@/components/trip/bookings-panel";
import { CommandPalette } from "@/components/trip/command-palette";
import { ChecklistsPanel } from "@/components/trip/checklists-panel";
import { MoneyPanel } from "@/components/trip/money-panel";
import { ItineraryView } from "@/components/trip/itinerary-view";
import { TimelinePanel } from "@/components/trip/timeline-panel";
import { LogPanel } from "@/components/trip/log-panel";
import { Metrics } from "@/components/trip/metrics";
import { NoteComposer } from "@/components/trip/note-composer";
import { NotesPanel } from "@/components/trip/notes-panel";
import { ListImportDialog } from "@/components/trip/list-import-dialog";
import { PlaceSearch, resolveCoords, type ListResult, type PickResult } from "@/components/trip/place-search";
import { SelectionCard } from "@/components/trip/selection-card";
import { SetupDialog } from "@/components/trip/setup-dialog";
import { StopsPanel } from "@/components/trip/stops-panel";
import { useUI, type Panel as PanelId } from "@/components/trip/store";
import { useIsMobile } from "@/components/trip/use-mobile";
import { useCosts, usePlan, useSchedule, useTrip, useTripActions, useViewData, type ViewData } from "@/components/trip/use-trip";
import { ViewToggle } from "@/components/trip/view-toggle";
import { BackupPlanBanner } from "@/components/trip/plan-switcher";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { PublicUser } from "@/lib/auth/session";
import { api } from "@/lib/fetcher";
import type { CostReport } from "@/lib/trip/costs";
import { planRefuels, type RefuelPoint } from "@/lib/trip/fuel";
import type { Schedule } from "@/lib/trip/schedule";
import type { TripBundle, TripPlan } from "@/lib/trip/types";
import { cn } from "@/lib/utils";

export function AppShell({ user, maps }: { user: PublicUser | null; maps: MapsConfig }) {
  const { data: bundle } = useTrip();
  const { data: plan, isFetching: planFetching } = usePlan(bundle);
  const view = useViewData(bundle, plan);
  const schedule = useSchedule(bundle, plan);
  const costs = useCosts(bundle, plan, schedule);
  const refuels = planRefuels(schedule, bundle?.car ?? null);
  const ui = useUI();
  const actions = useTripActions();
  const searchRef = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<ListResult | null>(null);
  const focusSearch = useCallback(() => searchRef.current?.focus(), []);
  useEffect(() => {
    void useUI.persist.rehydrate();
  }, []);

  const showPick = useCallback(
    ({ place, allowed }: PickResult) => {
      ui.select({ kind: "place", place, allowed });
      ui.flyTo({ lat: place.lat, lng: place.lng, zoom: 13 });
    },
    [ui],
  );

  // Crew can click anywhere (or on a Google POI) to inspect/add it.
  const onMapClick = useCallback(
    async (e: MapMouseEvent) => {
      const ll = e.detail.latLng;
      if (!ll) return;
      if (e.detail.placeId) e.stop(); // suppress Google's own info window
      if (!user) return;
      const loadingPlace = { placeId: null, name: "…", address: null, lat: ll.lat, lng: ll.lng, state: null };
      ui.select({ kind: "place", place: loadingPlace, allowed: true, loading: true });
      try {
        const r = e.detail.placeId
          ? await api<PickResult>(`/api/geo/place/${encodeURIComponent(e.detail.placeId)}`)
          : await resolveCoords(ll.lat, ll.lng);
        ui.select({ kind: "place", place: r.place, allowed: r.allowed });
      } catch (err) {
        ui.select(null);
        toast.error((err as Error).message);
      }
    },
    [user, ui],
  );

  // Keyboard: Ctrl/⌘K palette, "/" search, Ctrl+Z / Ctrl+Shift+Z undo/redo, Esc closes the card.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]");
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ui.setPaletteOpen(!ui.paletteOpen);
      } else if (typing) return;
      else if (e.key === "/" && user) {
        e.preventDefault();
        focusSearch();
      } else if (mod && e.key.toLowerCase() === "z" && user && bundle?.trip) {
        e.preventDefault();
        if (e.shiftKey) {
          if (bundle.canRedo) actions.redo();
        } else if (bundle.canUndo) actions.undo();
      } else if (e.key === "Escape") ui.select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui, user, bundle, actions, focusSearch]);

  const placeSel = ui.selection?.kind === "place" || ui.selection?.kind === "road" ? (ui.selection.kind === "place" ? ui.selection.place : ui.selection) : null;

  return (
    <div className="relative h-full w-full">
      <TripMap
        config={maps}
        region={bundle?.region}
        include={(ui.live?.members ?? []).flatMap((m) => (m.lat != null && m.lng != null ? [{ lat: m.lat, lng: m.lng }] : []))}
        onClick={onMapClick}
      >
        {bundle && (
          <>
            <RouteLayer view={view} schedule={schedule} />
            <StopMarkers bundle={bundle} view={view} />
            <NoteMarkers notes={bundle.notes} />
            <RefuelMarkers points={refuels.filter((r) => view.visibleIds.has(r.journeyId))} />
            <GhostCar bundle={bundle} view={view} schedule={schedule} />
          </>
        )}
        {ui.live && <LiveMarkers members={ui.live.members} />}
        <TrailLayer />
        <NearbyMarkers />
        <AiPlaceMarkers />
        <TrafficLayer />
        {placeSel && <DroppedPin lat={placeSel.lat} lng={placeSel.lng} />}
        <CameraController bundle={bundle} />
      </TripMap>

      {ui.mode === "itinerary" && bundle && (
        <div className="grid-bg absolute inset-0 z-[5] overflow-y-auto bg-background pt-[7.25rem] md:pl-[21rem]">
          <ItineraryView bundle={bundle} view={view} schedule={schedule} />
        </div>
      )}

      {/* Top bar */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start gap-2 p-3">
        <div className="hud pointer-events-auto flex h-11 shrink-0 items-center gap-3 px-3">
          <Logo />
          {bundle?.trip && (
            <>
              <span className="hidden h-5 w-px bg-border lg:block" />
              <span className="hidden max-w-64 truncate font-mono text-xs text-muted-foreground lg:block" title={bundle.trip.name}>
                {bundle.trip.name}
              </span>
            </>
          )}
        </div>
        {bundle?.trip && (
          <div className="hud pointer-events-auto flex h-11 items-center gap-0.5 px-1">
            <ModeButton active={ui.mode === "map"} onClick={() => ui.setMode("map")} icon={MapIcon} label="Map" />
            <ModeButton active={ui.mode === "itinerary"} onClick={() => ui.setMode("itinerary")} icon={CalendarRange} label="Itinerary" />
          </div>
        )}
        {bundle && bundle.journeys.length > 1 && (
          <div className="hud pointer-events-auto hidden h-11 items-center px-1 md:flex">
            <ViewToggle bundle={bundle} />
          </div>
        )}
        {user && bundle?.trip && (
          <div className="hud pointer-events-auto hidden h-11 w-full max-w-sm items-center px-1.5 sm:flex">
            <PlaceSearch inputRef={searchRef} onPick={showPick} onList={setList} placeholder="Search or paste a Maps link   ( / )" className="w-full" />
          </div>
        )}
        <div className="ml-auto flex gap-2">
          {user && bundle?.trip && (
            <div className="hud pointer-events-auto hidden h-11 items-center gap-0.5 px-1.5 md:flex">
              <Button size="icon-sm" variant="ghost" disabled={!bundle.canUndo} onClick={actions.undo} title="Undo (Ctrl+Z)">
                <Undo2 />
              </Button>
              <Button size="icon-sm" variant="ghost" disabled={!bundle.canRedo} onClick={actions.redo} title="Redo (Ctrl+Shift+Z)">
                <Redo2 />
              </Button>
              <Button size="icon-sm" variant="ghost" onClick={() => ui.setSetupOpen(true)} title="Trip setup">
                <Settings2 />
              </Button>
            </div>
          )}
          <div className="hud pointer-events-auto flex h-11 items-center gap-1 px-1.5">
            <Button size="icon-sm" variant="ghost" className="hidden md:inline-flex" onClick={() => ui.setPaletteOpen(true)} title="Command palette (Ctrl+K)">
              <Command />
            </Button>
            <UserMenu user={user} />
          </div>
        </div>
      </header>

      {/* Mission bar: progress, next stop, who's where */}
      {bundle?.trip && (
        <div className="pointer-events-none absolute inset-x-3 top-[4.25rem] z-10 flex justify-center md:left-[21.5rem]">
          <div className="flex w-full max-w-2xl flex-col items-center gap-2">
            <MissionBar bundle={bundle} view={view} schedule={schedule} />
            {user && <BackupPlanBanner bundle={bundle} />}
          </div>
        </div>
      )}

      {/* Route colouring by time of day */}
      {bundle?.trip && ui.mode === "map" && (
        <div className="pointer-events-none absolute right-3 top-[8.5rem] z-[9] flex justify-end">
          <DaypartControl />
        </div>
      )}

      {/* Side panel (desktop) */}
      <aside className="hud absolute bottom-20 left-3 top-[4.25rem] z-10 hidden w-80 flex-col overflow-hidden md:flex">
        {bundle && <Panel bundle={bundle} view={view} user={user} schedule={schedule} costs={costs} refuels={refuels} plan={plan} />}
      </aside>

      {/* Side panel (mobile) */}
      <Sheet open={ui.mobilePanelOpen} onOpenChange={ui.setMobilePanelOpen}>
        <SheetContent side="bottom" className="h-[75vh] p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Trip</SheetTitle>
          </SheetHeader>
          {user && bundle?.trip && (
            <div className="border-b border-border p-2 pr-12">
              <PlaceSearch
                onPick={(r) => {
                  ui.setMobilePanelOpen(false);
                  showPick(r);
                }}

              />
            </div>
          )}
          {bundle && bundle.journeys.length > 1 && (
            <div className="border-b border-border p-1.5">
              <ViewToggle bundle={bundle} className="flex-wrap" />
            </div>
          )}
          {bundle && <Panel bundle={bundle} view={view} user={user} schedule={schedule} costs={costs} refuels={refuels} plan={plan} />}
        </SheetContent>
      </Sheet>

      {/* Bottom: metrics + mobile panel button */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-center gap-2 p-3">
        <Button className="pointer-events-auto h-12 px-4 md:hidden" onClick={() => ui.setMobilePanelOpen(true)}>
          <List /> Trip
        </Button>
        {bundle?.trip && (
          <Button variant="outline" className="hud pointer-events-auto h-12 w-12 md:hidden" aria-label="Drive mode" onClick={() => ui.setDriveMode(true)}>
            <Car />
          </Button>
        )}
        {ui.live?.members.some((m) => m.lat != null) && (
          <Button
            variant="outline"
            className="hud pointer-events-auto h-12 w-12 md:hidden"
            aria-label="Show the crew"
            onClick={() => {
              const pts = ui.live!.members.filter((m) => m.lat != null).map((m) => ({ lat: m.lat!, lng: m.lng! }));
              ui.setMode("map");
              ui.flyTo(pts.length === 1 ? { ...pts[0], zoom: 13 } : { fit: pts });
            }}
          >
            <LocateFixed />
          </Button>
        )}
        {bundle?.trip && <Metrics view={view} schedule={schedule} fetching={planFetching} />}
      </footer>

      {bundle && <SelectionCard bundle={bundle} plan={plan} schedule={schedule} user={user} />}
      {bundle && user && <BookingDialog bundle={bundle} />}
      {bundle && user && <ListImportDialog bundle={bundle} list={list} onClose={() => setList(null)} />}
      {bundle && user && <SetupDialog bundle={bundle} />}
      {user && <NoteComposer listenDraft />}
      <CommandPalette bundle={bundle} user={user} focusSearch={focusSearch} />
      <LiveFeed />
      {user && bundle?.trip && !ui.driveMode && <AiDock user={user} />}
      {bundle?.trip && <ScrubBar bundle={bundle} view={view} schedule={schedule} />}
      {bundle?.trip && <Briefing bundle={bundle} view={view} schedule={schedule} refuels={refuels} auto={!!user} />}
      <Dialog open={ui.sosOpen} onOpenChange={ui.setSosOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">SOS</DialogTitle>
            <DialogDescription>Emergency numbers work anywhere in India, even without balance.</DialogDescription>
          </DialogHeader>
          <SosCard onSearched={() => ui.setSosOpen(false)} />
        </DialogContent>
      </Dialog>
      {bundle?.trip && ui.driveMode && <DriveMode bundle={bundle} view={view} schedule={schedule} refuels={refuels} crew={!!user} />}
      {user && <LocationSharer user={user} />}
    </div>
  );
}

function Panel({
  bundle,
  view,
  user,
  schedule,
  costs,
  refuels,
  plan,
}: {
  bundle: TripBundle;
  view: ViewData;
  user: PublicUser | null;
  schedule: Schedule;
  costs: CostReport | null;
  refuels: RefuelPoint[];
  plan: TripPlan | null | undefined;
}) {
  const panel = useUI((s) => s.panel);
  const setPanel = useUI((s) => s.setPanel);
  const mobile = useIsMobile();
  const liveCount = useUI((s) => s.live?.members.filter((m) => m.lat != null && m.status !== "offline").length ?? 0);
  const errors = schedule.conflicts.filter((c) => c.level === "error").length;
  const tabs: { id: PanelId; label: string; icon: typeof List; badge?: number }[] = [
    { id: "live", label: liveCount ? `Live ${liveCount}` : "Live", icon: Radio },
    { id: "stops", label: "Stops", icon: List },
    { id: "plan", label: "Plan", icon: CalendarClock, badge: errors },
    { id: "tools", label: "Tools", icon: Wrench },
    { id: "bookings", label: "Bookings", icon: CalendarCheck, badge: undefined },
    ...(user ? [{ id: "costs" as const, label: "Money", icon: IndianRupee }] : []),
    ...(user ? [{ id: "lists" as const, label: "Lists", icon: ListChecks }] : []),
    { id: "notes", label: "Notes", icon: StickyNote, badge: undefined },
    ...(user && !mobile ? [{ id: "log" as const, label: "Log", icon: ScrollText }] : []),
  ];
  const current = tabs.some((t) => t.id === panel) ? panel : "stops";
  return (
    <>
      <div className="no-scrollbar flex overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setPanel(t.id)}
            className={cn(
              "relative flex min-w-11 flex-1 shrink-0 flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-1.5 font-mono text-[9px] uppercase tracking-wider max-md:min-h-12 max-md:text-[10px]",
              current === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-3.5" /> {t.label}
            {!!t.badge && <span className="absolute right-1.5 top-1 size-1.5 rounded-full bg-destructive" />}
          </button>
        ))}
      </div>
      {current === "live" && <LivePanel user={user} />}
      {current === "stops" && <StopsPanel bundle={bundle} view={view} user={user} schedule={schedule} plan={plan} />}
      {current === "plan" && <TimelinePanel bundle={bundle} view={view} schedule={schedule} user={user} />}
      {current === "tools" && <ToolsPanel bundle={bundle} view={view} schedule={schedule} user={user} refuels={refuels} />}
      {current === "bookings" && <BookingsPanel bundle={bundle} user={user} />}
      {current === "costs" && user && bundle.trip && <MoneyPanel bundle={bundle} report={costs} view={view} schedule={schedule} userId={user.id} />}
      {current === "lists" && bundle.trip && <ChecklistsPanel bundle={bundle} user={user} />}
      {current === "notes" && <NotesPanel bundle={bundle} user={user} />}
      {current === "log" && user && <LogPanel bundle={bundle} />}
    </>
  );
}

function ModeButton({ active, onClick, icon: Icon, label }: { active: boolean; onClick: () => void; icon: typeof List; label: string }) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] uppercase tracking-wider",
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" />
      <span className="hidden lg:inline">{label}</span>
    </button>
  );
}
