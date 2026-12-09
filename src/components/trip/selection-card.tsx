"use client";

import { useWeather } from "@/components/tools/use-weather";
import { WeatherBlock } from "@/components/tools/weather-chip";
import { PlaceNotesCard } from "@/components/ai/place-notes-card";
import { LeaveShifter } from "./leave-shift";
import { StopDetails } from "./stop-details";
import { directionsUrls } from "@/lib/geo/gmaps";
import { BatteryCharging, BatteryMedium, CloudFog, ExternalLink, Footprints, Loader2, MapPin, Moon, Navigation, Plus, StickyNote, Trash2, TriangleAlert, Users, X } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { PublicUser } from "@/lib/auth/session";
import { formatDuration, formatKm, fromLocalInput, toLocalInput } from "@/lib/format";
import { buildSchedule, etaAlong, fmtDate, fmtDateTime, fmtTime, planWithDetour, type Schedule } from "@/lib/trip/schedule";
import type { NoteDTO, StopDTO, StopKind, TripBundle, TripPlan } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { initials } from "@/components/live/live-layers";
import { drift, STATUS_LABEL } from "@/components/live/mission-bar";
import { computeProgress } from "@/lib/live/progress";
import { timeAgo } from "@/lib/format";
import { BOOKING_ICON, bookingWhen } from "./bookings-panel";
import { NoteComposer } from "./note-composer";
import { NoteItem } from "./note-item";
import { useUI } from "./store";
import { useIsMobile } from "./use-mobile";
import { JOURNEY_COLORS, useTripActions } from "./use-trip";

export const KIND_LABEL: Record<StopKind, string> = {
  anchor: "Main stop",
  visit: "Visit",
  hotel: "Hotel / stay",
  meal: "Meal",
  fuel: "Fuel",
  rest: "Rest / break",
  custom: "Other",
};

const mapsLink = (lat: number, lng: number, placeId?: string | null) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}${placeId ? `&query_place_id=${placeId}` : ""}`;

export function SelectionCard({
  bundle,
  plan,
  schedule,
  user,
}: {
  bundle: TripBundle;
  plan: TripPlan | null | undefined;
  schedule: Schedule;
  user: PublicUser | null;
}) {
  const selection = useUI((s) => s.selection);
  const select = useUI((s) => s.select);
  const aiOpen = useUI((s) => s.aiOpen);
  const [editing, setEditing] = useState<NoteDTO | null>(null);
  if (!selection) return null;

  let content: React.ReactNode = null;
  if (selection.kind === "place") content = <PlaceView sel={selection} user={user} bundle={bundle} />;
  if (selection.kind === "stop") {
    const stop = bundle.stops.find((s) => s.id === selection.stopId);
    if (stop) content = <StopView stop={stop} bundle={bundle} plan={plan} schedule={schedule} user={user} onEditNote={setEditing} />;
  }
  if (selection.kind === "member") content = <MemberView userId={selection.userId} bundle={bundle} schedule={schedule} />;
  if (selection.kind === "road") content = <RoadView sel={selection} bundle={bundle} schedule={schedule} />;
  if (selection.kind === "note") {
    const note = bundle.notes.find((n) => n.id === selection.noteId);
    if (note)
      content = (
        <div className="space-y-2">
          <Header title={note.placeName ?? (note.target === "trip" ? "Trip note" : `Day ${note.day}`)} sub="Crew note" />
          <NoteItem note={note} user={user} onEdit={setEditing} />
        </div>
      );
  }
  if (!content) return null;

  return (
    <div className={cn("hud absolute inset-x-2 bottom-2 z-20 max-h-[60vh] overflow-y-auto p-4 md:inset-x-auto md:bottom-24 md:right-3 md:w-96", aiOpen && "md:right-[25.5rem]")}>
      <button className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:text-foreground" onClick={() => select(null)} aria-label="Close">
        <X className="size-4" />
      </button>
      {content}
      <NoteComposer editing={editing} onDone={() => setEditing(null)} />
    </div>
  );
}

function Header({ title, sub, badge }: { title: string; sub?: string | null; badge?: React.ReactNode }) {
  return (
    <div className="pr-6">
      <div className="flex items-center gap-2">
        <h3 className="font-medium leading-tight">{title}</h3>
        {badge}
      </div>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function PlaceView({
  sel,
  user,
  bundle,
}: {
  sel: Extract<NonNullable<ReturnType<typeof useUI.getState>["selection"]>, { kind: "place" }>;
  user: PublicUser | null;
  bundle: TripBundle;
}) {
  const actions = useTripActions();
  const select = useUI((s) => s.select);
  const view = useUI((s) => s.view);
  const setNoteDraft = useUI((s) => s.setNoteDraft);
  const [busy, setBusy] = useState(false);
  // Default: the journey being viewed; in "All" view, let the server pick the best fit.
  const [journeyId, setJourneyId] = useState<number | null>(typeof view === "number" ? view : null);
  const { place, allowed, loading } = sel;
  const hasTrip = !!bundle.trip;

  const add = async (priority: "primary" | "secondary") => {
    setBusy(true);
    try {
      const r = await actions.addStop(place, { priority, journeyId });
      select({ kind: "stop", stopId: r.stop.id });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <Header
        title={loading ? "Looking up…" : place.name}
        sub={place.address}
        badge={place.state ? <Badge variant="outline" className="font-mono text-[10px]">{place.state}</Badge> : null}
      />
      {loading && <Loader2 className="size-4 animate-spin text-primary" />}
      {!loading && !allowed && (
        <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> Outside the trip region. Change states in Admin → Settings.
        </div>
      )}
      {!loading && user && hasTrip && bundle.journeys.length > 1 && (
        <JourneyPicker bundle={bundle} value={journeyId} onChange={setJourneyId} allowAuto />
      )}
      {!loading && user && hasTrip && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!allowed || busy} onClick={() => add("primary")}>
            <Plus /> Add stop
          </Button>
          <Button size="sm" variant="outline" disabled={!allowed || busy} onClick={() => add("secondary")}>
            <Plus /> Add as optional
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setNoteDraft({
                target: place.placeId ? "place" : "point",
                placeId: place.placeId,
                placeName: place.name,
                lat: place.lat,
                lng: place.lng,
                label: place.name,
              })
            }
          >
            <StickyNote /> Note
          </Button>
        </div>
      )}
      {!loading && user && !hasTrip && <p className="text-xs text-muted-foreground">Set up the trip first to add stops.</p>}
      {!sel.loading && place.name !== "…" && <PlaceNotesCard place={place} crew={!!user} />}
      <a href={mapsLink(place.lat, place.lng, place.placeId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary">
        <ExternalLink className="size-3" /> Open in Google Maps
      </a>
    </div>
  );
}

const DWELL_CHIPS = [15, 30, 60, 120, 240];

function StopView({
  stop,
  bundle,
  plan,
  schedule,
  user,
  onEditNote,
}: {
  stop: StopDTO;
  bundle: TripBundle;
  plan: TripPlan | null | undefined;
  schedule: Schedule;
  user: PublicUser | null;
  onEditNote: (n: NoteDTO) => void;
}) {
  const actions = useTripActions();
  const weather = useWeather(bundle, schedule);
  const journeyPlan = plan?.journeys.find((p) => p.journeyId === stop.journeyId);
  const select = useUI((s) => s.select);
  const setNoteDraft = useUI((s) => s.setNoteDraft);
  const anchors = bundle.stops.filter((s) => s.kind === "anchor" && s.journeyId === stop.journeyId);
  const journey = bundle.journeys.find((j) => j.id === stop.journeyId);
  const isAnchor = stop.kind === "anchor";
  const detour = journeyPlan?.detours.find((d) => d.stopId === stop.id);
  const seg = journeyPlan?.segments.find((sg) => sg.stopIds.includes(stop.id) || sg.fromAnchorId === stop.id || sg.toAnchorId === stop.id);
  const legIn = journeyPlan?.segments.flatMap((s) => s.legs).find((l) => l.toId === stop.id);
  const notes = bundle.notes.filter((n) => n.stopId === stop.id || (stop.placeId && n.placeId === stop.placeId));
  const crew = !!user;
  const position = journeyPlan?.sequence.indexOf(stop.id);
  const time = schedule.stopTimes.get(stop.id);
  const bookings = bundle.bookings.filter((b) => b.stopId === stop.id);
  const conflicts = schedule.conflicts.filter((c) => c.stopId === stop.id && c.level !== "info");
  const setBookingDraft = useUI((s) => s.setBookingDraft);
  const mobile = useIsMobile();
  // Optional stop: re-run the schedule with it slotted in, to show its times and the knock-on effect.
  const whatIf = (() => {
    if (!detour || !plan || !stop.enabled) return null;
    const s2 = buildSchedule({
      trip: bundle.trip,
      journeys: bundle.journeys,
      stops: bundle.stops,
      bookings: bundle.bookings,
      travellers: bundle.travellers,
      timing: bundle.timing,
      plan: planWithDetour(plan, stop.journeyId, detour, bundle.stops),
    });
    const t = s2.stopTimes.get(stop.id);
    const before = schedule.journeys.find((j) => j.journeyId === stop.journeyId)?.endAt;
    const after = s2.journeys.find((j) => j.journeyId === stop.journeyId)?.endAt;
    if (!t || before == null || after == null) return null;
    const lastJourney = schedule.journeys.at(-1);
    const tripAfter = s2.journeys.at(-1)?.endAt;
    return { t, before, after, tripBefore: lastJourney?.endAt, tripAfter, lastIsSame: lastJourney?.journeyId === stop.journeyId };
  })(); // React Compiler memoizes this

  return (
    <div className="space-y-3">
      <Header
        title={stop.name}
        sub={stop.address}
        badge={
          <Badge variant="outline" className={cn("font-mono text-[10px]", isAnchor && "border-primary/50 text-primary")}>
            {KIND_LABEL[stop.kind]}
          </Badge>
        }
      />
      {journey && bundle.journeys.length > 1 && (
        <div className="-mt-1 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span className="size-2 rounded-full" style={{ background: JOURNEY_COLORS[bundle.journeys.indexOf(journey) % JOURNEY_COLORS.length] }} />
          {journey.name}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 font-mono text-xs">
        <Stat label="status" value={!stop.enabled ? "off" : stop.priority === "secondary" ? "optional" : position != null && position >= 0 ? `#${position}` : "on"} />
        <Stat label="stay" value={formatDuration(stop.dwellMin * 60)} />
        {detour ? (
          <Stat label="detour" value={`+${formatKm(detour.extraMeters)}`} sub={`+${formatDuration(detour.extraSec)}`} />
        ) : legIn ? (
          <Stat label="from prev" value={formatKm(legIn.distanceMeters)} sub={formatDuration(legIn.durationSec)} />
        ) : (
          <Stat label="leg" value={seg ? `${seg.index + 1}` : "—"} />
        )}
      </div>

      {time && (
        <div className="grid grid-cols-3 gap-2 font-mono text-xs">
          <Stat label="enter" value={time.arriveAt != null ? fmtTime(time.arriveAt) : "start"} sub={time.arriveAt != null ? `day ${time.day} · ${fmtDate(time.arriveAt)}` : undefined} />
          <Stat label="leave" value={time.departAt != null ? fmtTime(time.departAt) : "end"} sub={time.departAt != null ? fmtDate(time.departAt) : undefined} />
          <Stat
            label="time there"
            value={time.arriveAt != null && time.departAt != null ? formatDuration((time.departAt - time.arriveAt) / 1000) : "—"}
            sub={time.hold === "overnight" || time.hold === "hotel" ? "overnight" : time.waitMin ? `incl. ${time.waitMin}m wait` : undefined}
          />
        </div>
      )}
      {time?.departAt != null && crew && schedule.ready && (
        <details className="group rounded-md border border-border/60 px-2 py-1.5">
          <summary className="cursor-pointer list-none text-xs text-muted-foreground hover:text-foreground">
            <span className="text-primary">⏱</span> Leave earlier or later… <span className="font-mono">(see what changes)</span>
          </summary>
          <div className="pt-1.5">
            <LeaveShifter stopId={stop.id} bundle={bundle} plan={plan} schedule={schedule} />
          </div>
        </details>
      )}
      {time && <WeatherBlock w={weather[`s${stop.id}`]} label={`forecast ${fmtTime(time.arriveAt ?? time.departAt ?? 0)}`} />}
      <StopDetails stop={stop} bundle={bundle} user={user} />
      {stop.kind !== "anchor" && <PlaceNotesCard place={{ name: stop.name, address: stop.address, lat: stop.lat, lng: stop.lng, placeId: stop.placeId, stopId: stop.id }} crew={!!user} />}
      {whatIf && (
        <div className="space-y-2 rounded-md border border-dashed border-primary/50 bg-primary/5 p-2.5">
          <div className="hud-label text-primary">if you add it</div>
          <div className="grid grid-cols-3 gap-2 font-mono text-xs">
            <Stat label="enter" value={whatIf.t.arriveAt != null ? fmtTime(whatIf.t.arriveAt) : "—"} sub={whatIf.t.arriveAt != null ? `day ${whatIf.t.day}` : undefined} />
            <Stat label="leave" value={whatIf.t.departAt != null ? fmtTime(whatIf.t.departAt) : "—"} />
            {whatIf.after - whatIf.before < 60_000 ? (
              <Stat label="adds" value="no change" sub="absorbed by a later hotel / fixed time" />
            ) : (
              <Stat label="adds" value={`+${formatDuration((whatIf.after - whatIf.before) / 1000)}`} sub={`${formatDuration(detour!.extraSec)} drive + ${formatDuration(stop.dwellMin * 60)} stay`} />
            )}
          </div>
          <div className="text-xs">
            <span className="text-muted-foreground">{journey?.name ?? "Journey"} ends </span>
            <span className="font-mono">{fmtDateTime(whatIf.before)}</span>
            <span className="text-muted-foreground"> → </span>
            <span className="font-mono text-primary">{fmtDateTime(whatIf.after)}</span>
          </div>
          {!whatIf.lastIsSame && whatIf.tripBefore != null && whatIf.tripAfter != null && whatIf.tripAfter !== whatIf.tripBefore && (
            <div className="text-xs">
              <span className="text-muted-foreground">Trip ends </span>
              <span className="font-mono">{fmtDateTime(whatIf.tripBefore)}</span>
              <span className="text-muted-foreground"> → </span>
              <span className="font-mono text-primary">{fmtDateTime(whatIf.tripAfter)}</span>
            </div>
          )}
          {whatIf.after - whatIf.before > (detour!.extraSec + stop.dwellMin * 60) * 1000 + 15 * 60_000 && (
            <p className="text-[11px] text-warning">Pushes a later stop past a booking, fixed time or into the next morning — the end moves more than the detour itself.</p>
          )}
        </div>
      )}
      {conflicts.map((c, i) => (
        <div key={i} className={cn("flex items-start gap-2 rounded-md border p-2 text-xs", c.level === "error" ? "border-destructive/50 text-destructive" : "border-warning/40 text-warning")}>
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {c.message}
        </div>
      ))}

      {crew && (
        <div className="space-y-3 rounded-md border border-border p-3">
          {!isAnchor && (
            <div className="flex items-center justify-between">
              <span className="text-sm">Part of the trip</span>
              <Switch
                checked={stop.enabled}
                onCheckedChange={(v) => actions.updateStop(stop.id, { enabled: v }, `${v ? "Turned on" : "Turned off"} ${stop.name}`)}
              />
            </div>
          )}
          {!isAnchor && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">Priority</span>
              <div className="flex rounded-md border border-border p-0.5">
                {(["primary", "secondary"] as const).map((p) => (
                  <button
                    key={p}
                    className={cn(
                      "rounded px-2 py-0.5 text-xs capitalize",
                      stop.priority === p ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                    onClick={() => stop.priority !== p && actions.updateStop(stop.id, { priority: p }, `Made ${stop.name} ${p === "primary" ? "a main stop" : "optional"}`)}
                  >
                    {p === "primary" ? "Main" : "Optional"}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <span className="text-sm">Time here</span>
            <div className="flex flex-wrap gap-1">
              {DWELL_CHIPS.map((m) => (
                <button
                  key={m}
                  onClick={() => actions.updateStop(stop.id, { dwellMin: m }, `${stop.name}: ${formatDuration(m * 60)} stay`)}
                  className={cn(
                    "rounded border px-2 py-0.5 font-mono text-xs",
                    stop.dwellMin === m ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {formatDuration(m * 60)}
                </button>
              ))}
              <input
                type="number"
                min={0}
                max={4320}
                defaultValue={stop.dwellMin}
                key={stop.dwellMin}
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v !== stop.dwellMin) actions.updateStop(stop.id, { dwellMin: Math.round(v) }, `${stop.name}: ${v} min stay`);
                }}
                className="h-6 w-16 rounded border border-border bg-transparent px-1.5 font-mono text-xs"
                aria-label="Minutes"
              />
              <span className="self-center text-[11px] text-muted-foreground">min</span>
            </div>
          </div>
          <TimingControls stop={stop} last={time?.hold === "end" || time?.hold === "start"} />
          {!isAnchor && bundle.journeys.length > 1 && (
            <JourneyPicker
              bundle={bundle}
              value={stop.journeyId}
              onChange={(id) => id && id !== stop.journeyId && actions.updateStop(stop.id, { journeyId: id }, `Moved ${stop.name} to ${bundle.journeys.find((j) => j.id === id)?.name}`)}
            />
          )}
          {!isAnchor && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="hud-label">type</span>
                <select
                  value={stop.kind}
                  onChange={(e) => actions.updateStop(stop.id, { kind: e.target.value as StopKind })}
                  className="h-7 w-full rounded border border-border bg-background px-1.5 text-xs"
                >
                  {(Object.keys(KIND_LABEL) as StopKind[])
                    .filter((k) => k !== "anchor")
                    .map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                </select>
              </label>
              {anchors.length > 2 && (
                <label className="space-y-1">
                  <span className="hud-label">leg</span>
                  <select
                    value={stop.segment ?? ""}
                    onChange={(e) =>
                      actions.updateStop(stop.id, { segment: e.target.value === "" ? null : Number(e.target.value) }, `Moved ${stop.name} to another leg`)
                    }
                    className="h-7 w-full rounded border border-border bg-background px-1.5 text-xs"
                  >
                    <option value="">Auto</option>
                    {anchors.slice(0, -1).map((a, k) => (
                      <option key={a.id} value={k}>
                        {a.name} → {anchors[k + 1].name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
      )}

      {(bookings.length > 0 || crew) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="hud-label">bookings</span>
            {crew && !mobile && (
              <Button size="xs" variant="ghost" onClick={() => setBookingDraft({ stopId: stop.id })}>
                <Plus /> Booking
              </Button>
            )}
          </div>
          {bookings.length === 0 && <p className="text-xs text-muted-foreground">Nothing booked here.</p>}
          {bookings.map((b) => {
            const Icon = BOOKING_ICON[b.type];
            return (
              <button
                key={b.id}
                disabled={!crew || mobile}
                onClick={() => setBookingDraft({ id: b.id })}
                className="flex w-full items-center gap-2 rounded-md border border-border px-2 py-1.5 text-left text-xs enabled:hover:border-primary/50"
              >
                <Icon className="size-3.5 text-primary" />
                <span className="truncate">{b.title}</span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">{bookingWhen(b)}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="hud-label">crew notes</span>
          {crew && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                setNoteDraft({ target: "stop", stopId: stop.id, placeId: stop.placeId, placeName: stop.name, lat: stop.lat, lng: stop.lng, label: stop.name })
              }
            >
              <Plus /> Note
            </Button>
          )}
        </div>
        {notes.length === 0 && <p className="text-xs text-muted-foreground">No notes yet.</p>}
        {notes.map((n) => (
          <NoteItem key={n.id} note={n} user={user} onEdit={onEditNote} compact />
        ))}
      </div>

      <div className="flex items-center justify-between pt-1">
        <a href={mapsLink(stop.lat, stop.lng, stop.placeId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary">
          <MapPin className="size-3" /> Open in Google Maps
        </a>
        {crew && !isAnchor && (
          <Button
            size="xs"
            variant="ghost"
            onClick={async () => {
              await actions.deleteStop(stop);
              select(null);
            }}
          >
            <Trash2 className="text-destructive" /> Remove
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-border bg-background/40 px-2 py-1.5">
      <div className="hud-label leading-none">{label}</div>
      <div className="tabular mt-1 text-sm">{value}</div>
      {sub && <div className="tabular text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function JourneyPicker({
  bundle,
  value,
  onChange,
  allowAuto,
}: {
  bundle: TripBundle;
  value: number | null;
  onChange: (id: number | null) => void;
  allowAuto?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm">Journey</span>
      <div className="flex flex-wrap justify-end rounded-md border border-border p-0.5">
        {allowAuto && (
          <button
            className={cn("rounded px-2 py-0.5 text-xs", value == null ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            onClick={() => onChange(null)}
            title="Add to whichever journey passes closest"
          >
            Best fit
          </button>
        )}
        {bundle.journeys.map((j, i) => (
          <button
            key={j.id}
            className={cn(
              "flex items-center gap-1 rounded px-2 py-0.5 text-xs",
              value === j.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChange(j.id)}
          >
            <span className="size-1.5 rounded-full" style={{ background: JOURNEY_COLORS[i % JOURNEY_COLORS.length] }} />
            {j.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function TimingControls({ stop, last }: { stop: StopDTO; last: boolean }) {
  const actions = useTripActions();
  return (
    <div className="space-y-2">
      {!last && (
        <div className="flex items-center justify-between">
          <span className="text-sm">Overnight here</span>
          <Switch checked={stop.overnight} onCheckedChange={(v) => actions.updateStop(stop.id, { overnight: v }, `${v ? "Overnight at" : "No overnight at"} ${stop.name}`)} />
        </div>
      )}
      {!last && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm">Leave at</span>
          <div className="flex items-center gap-1">
            <input
              type="datetime-local"
              key={stop.fixedDepartAt ?? "none"}
              defaultValue={toLocalInput(stop.fixedDepartAt)}
              onBlur={(e) => {
                const v = fromLocalInput(e.target.value);
                if (v !== stop.fixedDepartAt) actions.updateStop(stop.id, { fixedDepartAt: v }, v ? `${stop.name}: leave at ${fmtDateTime(Date.parse(v))}` : `${stop.name}: leave time cleared`);
              }}
              className="h-7 rounded border border-border bg-transparent px-1.5 font-mono text-[11px]"
              aria-label="Fixed departure"
            />
            {stop.fixedDepartAt && (
              <button className="text-muted-foreground hover:text-foreground" onClick={() => actions.updateStop(stop.id, { fixedDepartAt: null }, `${stop.name}: leave time cleared`)} aria-label="Clear">
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm">Entry / ticket</span>
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          ₹
          <input
            type="number"
            min={0}
            key={stop.costPerPerson ?? "none"}
            defaultValue={stop.costPerPerson ?? ""}
            placeholder="0"
            onBlur={(e) => {
              const v = e.target.value.trim() === "" ? null : Math.max(0, Number(e.target.value));
              if (v !== stop.costPerPerson && (v == null || Number.isFinite(v))) actions.updateStop(stop.id, { costPerPerson: v }, `${stop.name}: entry ₹${v ?? 0}/person`);
            }}
            className="h-7 w-20 rounded border border-border bg-transparent px-1.5 font-mono text-xs text-foreground"
            aria-label="Entry cost per person"
          />
          / person
        </div>
      </div>
    </div>
  );
}

function RoadView({
  sel,
  bundle,
  schedule,
}: {
  sel: Extract<NonNullable<ReturnType<typeof useUI.getState>["selection"]>, { kind: "road" }>;
  bundle: TripBundle;
  schedule: Schedule;
}) {
  const leg = schedule.journeys.find((j) => j.journeyId === sel.journeyId)?.legs.find((l) => l.fromId === sel.fromId && l.toId === sel.toId);
  const from = bundle.stops.find((s) => s.id === sel.fromId);
  const to = bundle.stops.find((s) => s.id === sel.toId);
  const journey = bundle.journeys.find((j) => j.id === sel.journeyId);
  const eta = leg ? etaAlong(leg, sel.fraction) : null;
  const weather = useWeather(bundle, schedule);
  const legUrl = from && to ? directionsUrls([from, to])[0] : null;
  return (
    <div className="space-y-3">
      <Header title={eta ? `Pass here ~${fmtTime(eta)}` : "On the route"} sub={`${from?.name ?? "?"} → ${to?.name ?? "?"}${journey && bundle.journeys.length > 1 ? ` · ${journey.name}` : ""}`} />
      {leg ? (
        <>
          <div className="grid grid-cols-3 gap-2 font-mono text-xs">
            <Stat label="when" value={fmtTime(eta!)} sub={`day ${leg.day} · ${fmtDate(eta!)}`} />
            <Stat label="from start" value={formatKm(leg.distanceMeters * sel.fraction)} sub={formatDuration(leg.durationSec * sel.fraction)} />
            <Stat label="to next" value={formatKm(leg.distanceMeters * (1 - sel.fraction))} sub={formatDuration(leg.durationSec * (1 - sel.fraction))} />
          </div>
          <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {leg.night && (
              <span className="inline-flex items-center gap-1 text-sky-300">
                <Moon className="size-3" /> night driving
              </span>
            )}
            {leg.fog && (
              <span className="inline-flex items-center gap-1">
                <CloudFog className="size-3" /> fog risk
              </span>
            )}
            {leg.headcount != null && (
              <span className="inline-flex items-center gap-1">
                <Users className="size-3" /> {leg.headcount} on this leg
              </span>
            )}
          </div>
          <WeatherBlock w={weather[`l${leg.fromId}-${leg.toId}`]} label="mid-leg forecast" />
        </>
      ) : (
        <p className="text-xs text-muted-foreground">{schedule.reason ?? "Set a departure time to see when you pass here."}</p>
      )}
      <a
        href={`https://www.google.com/maps/dir/?api=1&destination=${sel.lat},${sel.lng}&travelmode=driving`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
      >
        <Navigation className="size-3" /> Navigate here in Google Maps
      </a>
      {legUrl && (
        <a href={legUrl} target="_blank" rel="noreferrer" className="ml-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary">
          <Navigation className="size-3" /> Open this leg in Google Maps
        </a>
      )}
    </div>
  );
}

function MemberView({ userId, bundle, schedule }: { userId: number; bundle: TripBundle; schedule: Schedule }) {
  const live = useUI((s) => s.live);
  const trailUserId = useUI((s) => s.trailUserId);
  const setTrailUserId = useUI((s) => s.setTrailUserId);
  const m = live?.members.find((x) => x.userId === userId);
  if (!m) return <Header title="Not sharing" />;
  const progress = live ? computeProgress(schedule, [m], live.now) : null;
  const next = progress && bundle.stops.find((s) => s.id === progress.nextStopId);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 pr-6">
        <div className="flex size-10 items-center justify-center rounded-full font-mono text-sm font-bold text-background" style={{ background: m.color }}>
          {initials(m.name)}
        </div>
        <div>
          <h3 className="font-medium leading-tight">{m.name}</h3>
          <p className="text-xs text-muted-foreground">
            {m.status === "at_stop" && m.placeName ? `At ${m.placeName}` : STATUS_LABEL[m.status]}
            {m.at ? ` · ${timeAgo(new Date(m.at))}` : ""}
            {m.fuzzed ? " · approximate area" : ""}
          </p>
        </div>
      </div>
      {m.lat != null && (
        <div className="grid grid-cols-3 gap-2 font-mono text-xs">
          <Stat label="speed" value={m.speed != null ? `${Math.round(m.speed * 3.6)} km/h` : "—"} />
          <Stat
            label="battery"
            value={m.battery != null ? `${Math.round(m.battery * 100)}%` : "—"}
            sub={m.charging ? "charging" : undefined}
          />
          <Stat label="accuracy" value={m.accuracy != null ? `±${Math.round(m.accuracy)} m` : "—"} />
        </div>
      )}
      {progress && next && !progress.offRoute && (
        <div className="rounded-md border border-border p-2 text-xs">
          <div className="text-muted-foreground">Next on the plan</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-medium">{next.name}</span>
            <span className="font-mono">~{fmtTime(progress.etaNext)}</span>
            <span className={cn("ml-auto font-mono", drift(progress.driftMin).cls)}>{drift(progress.driftMin).text}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">planned {fmtTime(progress.plannedNext)}</div>
        </div>
      )}
      {m.battery != null && m.battery < 0.2 && !m.charging && (
        <div className="flex items-center gap-1.5 text-xs text-warning">
          {m.charging ? <BatteryCharging className="size-3.5" /> : <BatteryMedium className="size-3.5" />} Low battery
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {m.lat != null && !m.fuzzed && (
          <Button size="sm" variant="outline" render={<a href={`https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}&travelmode=driving`} target="_blank" rel="noreferrer" />}>
            <Navigation /> Navigate to {m.name.split(" ")[0]}
          </Button>
        )}
        {bundle.travellers.length > 0 && (
          <Button size="sm" variant={trailUserId === m.userId ? "default" : "ghost"} onClick={() => setTrailUserId(trailUserId === m.userId ? null : m.userId)}>
            <Footprints /> {trailUserId === m.userId ? "Hide trail" : "Trail (24 h)"}
          </Button>
        )}
      </div>
    </div>
  );
}
