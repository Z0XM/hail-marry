"use client";

import { ArrowDown, ArrowUp, Lock, Plus, Route, Settings2, Sparkles, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { PublicUser } from "@/lib/auth/session";
import { formatDuration, formatKm } from "@/lib/format";
import { DAYPART_INFO, partAt } from "@/lib/trip/daypart";
import { fmtDate, fmtTime, type Schedule, type StopTime } from "@/lib/trip/schedule";
import type { Detour, JourneyDTO, PlanLeg, StopDTO, TripBundle, TripPlan } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { LeaveShiftButton, LeaveShifter } from "./leave-shift";
import { PlanSwitcher } from "./plan-switcher";
import { useUI } from "./store";
import { useTripActions, type ViewData } from "./use-trip";

export function StopsPanel({
  bundle,
  view,
  user,
  schedule,
  plan: tripPlan,
}: {
  bundle: TripBundle;
  view: ViewData;
  user: PublicUser | null;
  schedule: Schedule;
  plan: TripPlan | null | undefined;
}) {
  const setSetupOpen = useUI((s) => s.setSetupOpen);
  const crew = !!user;

  if (!bundle.trip) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Route className="size-6 text-primary" />
        <div className="font-mono text-sm">No trip yet</div>
        <p className="text-xs text-muted-foreground">
          {crew ? "Set up the going and return journeys, departure times and car." : "The crew hasn’t published a trip yet."}
        </p>
        {crew && (
          <Button size="sm" onClick={() => setSetupOpen(true)}>
            <Settings2 /> Set up trip
          </Button>
        )}
      </div>
    );
  }

  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const multi = view.journeys.length > 1;

  return (
    <div className="flex-1 overflow-y-auto p-2">
      {view.journeys.map((j) => {
        const plan = j.plan;
        const mine = bundle.stops.filter((s) => s.journeyId === j.id && s.kind !== "anchor");
        const off = mine.filter((s) => !s.enabled);
        const suggested = mine.filter((s) => s.enabled && s.state === "suggested");
        return (
          <section key={j.id} className={cn(multi && "mb-4")}>
            <div className="mb-1 flex items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5">
              <span className="size-2.5 rounded-full" style={{ background: j.color, boxShadow: `0 0 8px ${j.color}` }} />
              <span className="font-mono text-xs font-semibold uppercase tracking-wider">{j.name}</span>
              {plan?.ready && (
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                  {formatKm(plan.totals.distanceMeters)} · {formatDuration(plan.totals.driveSec)}
                </span>
              )}
            </div>
            {crew && <PlanSwitcher bundle={bundle} journeyId={j.id} />}
            {schedule.ready && crew && (
              <DepartureShift journey={bundle.journeys.find((x) => x.id === j.id)} bundle={bundle} plan={tripPlan} schedule={schedule} crew={crew} />
            )}
            {plan?.ready ? (
              plan.segments.map((seg) => (
                <Segment
                  key={seg.index}
                  index={seg.index}
                  color={j.color}
                  from={byId.get(seg.fromAnchorId)}
                  to={seg.index === plan.segments.length - 1 ? (byId.get(seg.toAnchorId) ?? null) : null}
                  stops={seg.stopIds.map((id) => byId.get(id)).filter((s): s is StopDTO => !!s)}
                  legs={seg.legs}
                  detours={plan.detours.filter((d) => d.segment === seg.index)}
                  byId={byId}
                  optimized={seg.optimized}
                  distance={seg.distanceMeters}
                  duration={seg.durationSec}
                  crew={crew}
                  times={schedule.stopTimes}
                  shift={crew && schedule.ready ? { bundle, plan: tripPlan, schedule } : undefined}
                />
              ))
            ) : (
              <p className="p-3 text-xs text-muted-foreground">{plan?.reason ?? "Calculating route…"}</p>
            )}
            {suggested.length > 0 && (
              <Group title="AI suggestions" icon={<Sparkles className="size-3 text-info" />}>
                {suggested.map((s) => (
                  <StopRow key={s.id} stop={s} crew={crew} />
                ))}
              </Group>
            )}
            {off.length > 0 && (
              <Group title={`Turned off · ${off.length}`}>
                {off.map((s) => (
                  <StopRow key={s.id} stop={s} crew={crew} />
                ))}
              </Group>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Group({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="pt-3">
      <div className="hud-label flex items-center gap-1.5 px-2 pb-1">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

function Segment({
  index,
  color,
  from,
  to,
  stops,
  legs,
  detours,
  byId,
  optimized,
  distance,
  duration,
  crew,
  times,
  shift,
}: {
  index: number;
  color: string;
  from: StopDTO | undefined;
  to: StopDTO | null;
  stops: StopDTO[];
  legs: PlanLeg[];
  detours: Detour[];
  byId: Map<number, StopDTO>;
  optimized: boolean;
  distance: number;
  duration: number;
  crew: boolean;
  times: Map<number, StopTime>;
  shift?: ShiftCtx;
}) {
  const actions = useTripActions();
  const locked = stops.some((s) => s.orderLocked);
  const ids = stops.map((s) => s.id);

  const move = (i: number, dir: -1 | 1) => {
    const next = [...ids];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    void actions.setOrder(index, next, ids);
  };

  return (
    <div>
      {from && <AnchorRow stop={from} color={color} time={times.get(from.id)} shift={index > 0 ? shift : undefined} />}
      <div className="ml-[11px] border-l-2 pl-3" style={{ borderColor: color, opacity: 1 }}>
        <div className="flex items-center justify-between py-1 font-mono text-[10px] text-muted-foreground">
          <span>
            LEG {index + 1} · {formatKm(distance)} · {formatDuration(duration)}
          </span>
          {stops.length > 1 && crew && (
            <button
              className="flex items-center gap-1 hover:text-foreground"
              title={locked ? "Order pinned by you. Click to let the optimiser choose." : "Order chosen by the optimiser"}
              onClick={() => locked && actions.setOrder(index, null, ids)}
            >
              {locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
              {locked ? "pinned" : optimized ? "optimised" : "auto"}
            </button>
          )}
        </div>
        {stops.map((s, i) => (
          <div key={s.id}>
            <LegLine leg={legs[i]} />
            <StopRow
              stop={s}
              crew={crew}
              time={times.get(s.id)}
              shift={shift}
              extra={
                crew && stops.length > 1 ? (
                  <div className="flex flex-col">
                    <button disabled={i === 0} onClick={() => move(i, -1)} className="text-muted-foreground hover:text-foreground disabled:opacity-20" aria-label="Move up">
                      <ArrowUp className="size-3" />
                    </button>
                    <button disabled={i === stops.length - 1} onClick={() => move(i, 1)} className="text-muted-foreground hover:text-foreground disabled:opacity-20" aria-label="Move down">
                      <ArrowDown className="size-3" />
                    </button>
                  </div>
                ) : null
              }
            />
          </div>
        ))}
        <LegLine leg={legs[stops.length]} />
        {detours.map((d) => {
          const s = byId.get(d.stopId);
          return s ? <StopRow key={s.id} stop={s} crew={crew} detour={d} /> : null;
        })}
      </div>
      {to && <AnchorRow stop={to} color={color} time={times.get(to.id)} />}
    </div>
  );
}

function LegLine({ leg }: { leg: PlanLeg | undefined }) {
  if (!leg) return null;
  return (
    <div className="py-0.5 pl-1 font-mono text-[10px] text-muted-foreground/70">
      ↓ {formatKm(leg.distanceMeters)} · {formatDuration(leg.durationSec)}
    </div>
  );
}

type ShiftCtx = { bundle: TripBundle; plan: TripPlan | null | undefined; schedule: Schedule };

function AnchorRow({ stop, color, time, shift }: { stop: StopDTO; color: string; time?: StopTime; shift?: ShiftCtx }) {
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  return (
    <div className="flex items-center gap-1 rounded-md hover:bg-muted/50">
    <button
      className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1.5 text-left"
      onClick={() => {
        select({ kind: "stop", stopId: stop.id });
        flyTo({ lat: stop.lat, lng: stop.lng, zoom: 11 });
      }}
    >
      <span className="grid size-6 place-items-center">
        <span className="size-3.5 rotate-45" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{stop.name}</span>
        <TimeLine time={time} />
      </span>
      {stop.dwellMin > 0 && <span className="font-mono text-[11px] text-muted-foreground">{formatDuration(stop.dwellMin * 60)}</span>}
    </button>
      {shift && time?.departAt != null && <LeaveShiftButton stopId={stop.id} {...shift} />}
    </div>
  );
}

function StopRow({ stop, crew, detour, extra, time, shift }: { stop: StopDTO; crew: boolean; detour?: Detour; extra?: React.ReactNode; time?: StopTime; shift?: ShiftCtx }) {
  const actions = useTripActions();
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  const selected = useUI((s) => s.selection?.kind === "stop" && s.selection.stopId === stop.id);
  const secondary = stop.priority === "secondary";

  return (
    <div
      className={cn(
        "group flex items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-muted/50",
        selected && "bg-accent/60",
        !stop.enabled && "opacity-60",
      )}
    >
      {extra}
      <button
        className="min-w-0 flex-1 text-left"
        onClick={() => {
          select({ kind: "stop", stopId: stop.id });
          flyTo({ lat: stop.lat, lng: stop.lng, zoom: 12 });
        }}
      >
        <div className={cn("truncate text-sm", secondary && "text-[#FFC27A]", !stop.enabled && "line-through")}>{stop.name}</div>
        <div className="font-mono text-[10px] text-muted-foreground">
          {detour ? (
            <>
              optional · +{formatKm(detour.extraMeters)} · +{formatDuration(detour.extraSec)}
            </>
          ) : time ? (
            <TimeLine time={time} />
          ) : (
            <>{formatDuration(stop.dwellMin * 60)} stay</>
          )}
        </div>
      </button>
      {crew && detour && (
        <Button size="xs" variant="outline" onClick={() => actions.updateStop(stop.id, { priority: "primary" }, `Added ${stop.name} to the route`)}>
          <Plus /> Add
        </Button>
      )}
      {shift && !detour && time?.departAt != null && stop.enabled && <LeaveShiftButton stopId={stop.id} {...shift} />}
      {crew && stop.state === "suggested" && (
        <Button size="xs" variant="outline" onClick={() => actions.updateStop(stop.id, { state: "accepted" }, `Accepted ${stop.name}`)}>
          Accept
        </Button>
      )}
      {crew && (
        <Switch
          size="sm"
          checked={stop.enabled}
          onCheckedChange={(v) => actions.updateStop(stop.id, { enabled: v }, `${v ? "Turned on" : "Turned off"} ${stop.name}`)}
          aria-label="Include in trip"
        />
      )}
    </div>
  );
}

/** "D1 · 09:43–10:13" with a time-of-day dot; start/end rows say leave/arrive. */
function TimeLine({ time }: { time?: StopTime }) {
  if (!time) return null;
  const at = time.arriveAt ?? time.departAt;
  if (at == null) return null;
  const info = DAYPART_INFO[partAt(at)];
  const sameDay = time.arriveAt != null && time.departAt != null && fmtDate(time.arriveAt) === fmtDate(time.departAt);
  const body =
    time.arriveAt == null
      ? `leave ${fmtTime(time.departAt!)} · ${fmtDate(time.departAt!)}`
      : time.departAt == null
        ? `arrive ${fmtTime(time.arriveAt)} · ${fmtDate(time.arriveAt)}`
        : sameDay
          ? `${fmtTime(time.arriveAt)}–${fmtTime(time.departAt)} · ${formatDuration((time.departAt - time.arriveAt) / 1000)}`
          : `${fmtTime(time.arriveAt)} → ${fmtDate(time.departAt)} ${fmtTime(time.departAt)}`;
  return (
    <span className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground" title={`Arrive in the ${info.label.toLowerCase()}`}>
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: info.color }} />
      <span className="text-foreground/70">D{time.day}</span>
      <span className="truncate">{body}</span>
    </span>
  );
}

/** Journey start: the leave-time shifter, always open at the top of the journey. */
function DepartureShift({ journey, bundle, plan, schedule }: { journey: JourneyDTO | undefined; bundle: TripBundle; plan: TripPlan | null | undefined; schedule: Schedule; crew: boolean }) {
  const first = schedule.journeys.find((x) => x.journeyId === journey?.id)?.stops[0];
  if (!first) return null;
  return (
    <div className="mb-1 rounded-md border border-border/60 px-2 py-1.5">
      <LeaveShifter stopId={first.stopId} bundle={bundle} plan={plan} schedule={schedule} />
    </div>
  );
}
