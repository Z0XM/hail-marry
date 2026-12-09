"use client";

import { ArrowDown, ArrowUp, Clock, Lock, Plus, Route, Settings2, Sparkles, Unlock } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { PublicUser } from "@/lib/auth/session";
import { formatDuration, formatKm } from "@/lib/format";
import { DAYPART_INFO, partAt } from "@/lib/trip/daypart";
import { buildSchedule, fmtDate, fmtDateTime, fmtTime, type Schedule, type StopTime } from "@/lib/trip/schedule";
import type { Detour, JourneyDTO, PlanLeg, StopDTO, TripBundle, TripPlan } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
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
            {schedule.ready && (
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
      {from && <AnchorRow stop={from} color={color} time={times.get(from.id)} />}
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

function AnchorRow({ stop, color, time }: { stop: StopDTO; color: string; time?: StopTime }) {
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  return (
    <button
      className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left hover:bg-muted/50"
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
  );
}

function StopRow({ stop, crew, detour, extra, time }: { stop: StopDTO; crew: boolean; detour?: Detour; extra?: React.ReactNode; time?: StopTime }) {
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

const SHIFTS = [-60, -30, -15, 15, 30, 60];
const signed = (min: number) => `${min > 0 ? "+" : "−"}${formatDuration(Math.abs(min) * 60)}`;

/** Leave earlier/later in 15-min steps and preview how every arrival moves before applying. */
function DepartureShift({
  journey,
  bundle,
  plan,
  schedule,
  crew,
}: {
  journey: JourneyDTO | undefined;
  bundle: TripBundle;
  plan: TripPlan | null | undefined;
  schedule: Schedule;
  crew: boolean;
}) {
  const actions = useTripActions();
  const [offset, setOffset] = useState(0);
  const js = schedule.journeys.find((x) => x.journeyId === journey?.id);
  if (!journey || !js) return null;
  const start = js.startAt;
  const next = start + offset * 60_000;
  const part = DAYPART_INFO[partAt(next)];
  const name = (id: number) => bundle.stops.find((s) => s.id === id)?.name ?? "?";

  const preview = (() => {
    if (!offset) return null;
    const s2 = buildSchedule({
      trip: bundle.trip,
      journeys: bundle.journeys.map((x) => (x.id === journey.id ? { ...x, departureAt: new Date(next).toISOString() } : x)),
      stops: bundle.stops,
      bookings: bundle.bookings,
      travellers: bundle.travellers,
      timing: bundle.timing,
      plan,
    });
    const rows: { key: string; label: string; before: number; after: number }[] = [];
    const mine = s2.journeys.find((x) => x.journeyId === journey.id);
    for (const st of mine?.stops ?? []) {
      const old = schedule.stopTimes.get(st.stopId)?.arriveAt;
      if (st.arriveAt == null || old == null) continue;
      if (st.hold === "overnight" || st.hold === "hotel" || st.hold === "end") rows.push({ key: `s${st.stopId}`, label: name(st.stopId), before: old, after: st.arriveAt });
    }
    for (const j2 of s2.journeys) {
      if (j2.journeyId === journey.id) continue;
      const old = schedule.journeys.find((x) => x.journeyId === j2.journeyId)?.endAt;
      if (old != null && old !== j2.endAt) {
        const jn = bundle.journeys.find((x) => x.id === j2.journeyId)?.name ?? "Next journey";
        rows.push({ key: `j${j2.journeyId}`, label: `${jn} ends`, before: old, after: j2.endAt });
      }
    }
    return { rows, conflicts: s2.conflicts.filter((c) => c.level === "error" && c.journeyId === journey.id).length - schedule.conflicts.filter((c) => c.level === "error" && c.journeyId === journey.id).length };
  })(); // React Compiler memoizes this

  return (
    <div className="mb-1 rounded-md border border-border/60 px-2 py-1.5">
      <div className="flex items-center gap-1.5 text-xs">
        <Clock className="size-3 text-primary" />
        <span className="text-muted-foreground">Leave</span>
        <span className="font-mono">{fmtDateTime(next)}</span>
        <span title={`${part.label} (${part.hours})`}>{part.emoji}</span>
        {offset !== 0 && <span className="font-mono text-[11px] text-primary">{signed(offset)}</span>}
      </div>
      {crew && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {SHIFTS.map((m) => (
            <button
              key={m}
              onClick={() => setOffset((o) => o + m)}
              className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"
            >
              {m > 0 ? "+" : "−"}
              {Math.abs(m) < 60 ? `${Math.abs(m)}m` : `${Math.abs(m) / 60}h`}
            </button>
          ))}
        </div>
      )}
      {preview && (
        <div className="mt-1.5 space-y-0.5 border-t border-border/60 pt-1.5">
          {preview.rows.map((r) => {
            const d = Math.round((r.after - r.before) / 60_000);
            return (
              <div key={r.key} className="flex items-center gap-1.5 font-mono text-[10px]">
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: DAYPART_INFO[partAt(r.after)].color }} />
                <span className="min-w-0 flex-1 truncate text-foreground/80">{r.label}</span>
                <span className="text-muted-foreground line-through">{fmtTime(r.before)}</span>
                <span>{fmtDate(r.after) !== fmtDate(r.before) ? `${fmtDate(r.after)} ` : ""}{fmtTime(r.after)}</span>
                <span className={cn("w-12 text-right", d ? "text-primary" : "text-muted-foreground")}>{d ? signed(d) : "same"}</span>
              </div>
            );
          })}
          {preview.conflicts > 0 && <div className="text-[10px] text-warning">Adds {preview.conflicts} timing problem{preview.conflicts > 1 ? "s" : ""}: see the Plan tab after applying.</div>}
          {preview.conflicts < 0 && <div className="text-[10px] text-emerald-400">Fixes {-preview.conflicts} timing problem{preview.conflicts < -1 ? "s" : ""}.</div>}
          <div className="flex gap-1.5 pt-1">
            <Button
              size="xs"
              onClick={() => {
                void actions.setDeparture(journey.id, next, `${journey.name}: leave ${fmtDateTime(next)}`).then(() => setOffset(0));
              }}
            >
              Apply
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setOffset(0)}>
              Reset
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
