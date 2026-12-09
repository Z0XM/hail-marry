"use client";

import { Clock } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDuration } from "@/lib/format";
import { DAYPART_INFO, partAt } from "@/lib/trip/daypart";
import { buildSchedule, fmtDate, fmtDateTime, fmtTime, type Schedule } from "@/lib/trip/schedule";
import type { StopDTO, TripBundle, TripPlan } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useTripActions } from "./use-trip";

const SHIFTS = [-60, -30, -15, 15, 30, 60];
export const signedMin = (min: number) => `${min > 0 ? "+" : "−"}${formatDuration(Math.abs(min) * 60)}`;

type Ctx = { bundle: TripBundle; plan: TripPlan | null | undefined; schedule: Schedule };

/** What "leave N min later" means for this place, and the edited trip to preview it with. */
function planShift(ctx: Ctx, stopId: number, offset: number) {
  const { bundle, schedule } = ctx;
  const time = schedule.stopTimes.get(stopId);
  const stop = bundle.stops.find((s) => s.id === stopId);
  const journey = bundle.journeys.find((j) => j.id === stop?.journeyId);
  if (!time || time.departAt == null || !stop || !journey) return null;
  const leave = time.departAt + offset * 60_000;
  const js = schedule.journeys.find((j) => j.journeyId === journey.id);
  let journeys = bundle.journeys;
  let stops = bundle.stops;
  let how: string;
  const ops: ({ kind: "journey"; at: number } | { kind: "stop"; patch: Partial<StopDTO> })[] = [];

  if (time.hold === "start") {
    journeys = journeys.map((j) => (j.id === journey.id ? { ...j, departureAt: new Date(leave).toISOString() } : j));
    ops.push({ kind: "journey", at: leave });
    how = "moves the whole journey";
  } else if (time.hold === "dwell") {
    const dwell = stop.dwellMin + offset;
    if (dwell < 0) return { error: `Only ${formatDuration(stop.dwellMin * 60)} planned here, so you can't leave that much earlier.` };
    stops = stops.map((s) => (s.id === stop.id ? { ...s, dwellMin: dwell } : s));
    ops.push({ kind: "stop", patch: { dwellMin: dwell } });
    how = `stay ${formatDuration(stop.dwellMin * 60)} → ${formatDuration(dwell * 60)}`;
  } else {
    // Hotel / overnight / slot / already fixed: pin the leave time.
    if (time.arriveAt != null && leave < time.arriveAt) return { error: "That's before you arrive." };
    const fixed = new Date(leave).toISOString();
    stops = stops.map((s) => (s.id === stop.id ? { ...s, fixedDepartAt: fixed } : s));
    ops.push({ kind: "stop", patch: { fixedDepartAt: fixed } });
    // Leaving the first place earlier than the journey's own start also moves the start.
    if (time.arriveAt == null && js && leave < js.startAt) {
      journeys = journeys.map((j) => (j.id === journey.id ? { ...j, departureAt: fixed } : j));
      ops.push({ kind: "journey", at: leave });
    }
    how = time.hold === "fixed" ? "changes the fixed leave time" : `sets a fixed leave time${time.hold === "hotel" ? " (instead of check-out)" : ""}`;
  }

  const s2 = buildSchedule({ ...bundle, journeys, stops, plan: ctx.plan });
  return { stop, journey, time, leave, how, ops, s2 };
}

/** Rows that move: later arrivals in this journey (next stop, nights, the end) and later journeys' ends. */
function knockOn(ctx: Ctx, stopId: number, s2: Schedule, journeyId: number) {
  const { bundle, schedule } = ctx;
  const name = (id: number) => bundle.stops.find((s) => s.id === id)?.name ?? "?";
  const rows: { key: string; label: string; before: number; after: number }[] = [];
  const mine = s2.journeys.find((x) => x.journeyId === journeyId);
  const idx = mine?.stops.findIndex((x) => x.stopId === stopId) ?? -1;
  for (const [k, st] of (mine?.stops ?? []).entries()) {
    if (k <= idx || st.arriveAt == null) continue;
    const old = schedule.stopTimes.get(st.stopId)?.arriveAt;
    if (old == null) continue;
    const important = k === idx + 1 || st.hold === "overnight" || st.hold === "hotel" || st.hold === "fixed" || st.hold === "slot" || st.hold === "end";
    if (important) rows.push({ key: `s${st.stopId}`, label: k === idx + 1 ? `${name(st.stopId)} (next)` : name(st.stopId), before: old, after: st.arriveAt });
  }
  for (const j2 of s2.journeys) {
    if (j2.journeyId === journeyId) continue;
    const old = schedule.journeys.find((x) => x.journeyId === j2.journeyId)?.endAt;
    if (old != null && old !== j2.endAt) {
      const jn = bundle.journeys.find((x) => x.id === j2.journeyId)?.name ?? "Next journey";
      rows.push({ key: `j${j2.journeyId}`, label: `${jn} ends`, before: old, after: j2.endAt });
    }
  }
  const was = new Set(schedule.conflicts.filter((c) => c.level !== "info").map((c) => c.message));
  const now = new Set(s2.conflicts.filter((c) => c.level !== "info").map((c) => c.message));
  return {
    rows,
    added: [...now].filter((m) => !was.has(m)),
    fixed: [...was].filter((m) => !now.has(m)).length,
  };
}

/** Leave earlier/later in 15-min steps, see what moves, then apply (one undo step). */
export function LeaveShifter({ stopId, bundle, plan, schedule, onDone, compact }: Ctx & { stopId: number; onDone?: () => void; compact?: boolean }) {
  const actions = useTripActions();
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const ctx = { bundle, plan, schedule };
  const base = schedule.stopTimes.get(stopId);
  if (!base || base.departAt == null) return null;
  const shift = offset ? planShift(ctx, stopId, offset) : null;
  const leave = base.departAt + offset * 60_000;
  const part = DAYPART_INFO[partAt(leave)];
  const result = shift && "s2" in shift && shift.s2 ? { ...shift, ...knockOn(ctx, stopId, shift.s2, shift.journey.id) } : null;

  const apply = async () => {
    if (!result) return;
    setBusy(true);
    const label = `${result.stop.name}: leave ${fmtDateTime(result.leave)} (${signedMin(offset)})`;
    try {
      for (const op of result.ops) {
        if (op.kind === "journey") await actions.setDeparture(result.journey.id, op.at, label);
        else await actions.updateStop(result.stop.id, op.patch, label);
      }
      setOffset(0);
      onDone?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs">
        <Clock className="size-3 text-primary" />
        <span className="text-muted-foreground">Leave</span>
        <span className="font-mono">{fmtDateTime(leave)}</span>
        <span title={`${part.label} (${part.hours})`}>{part.emoji}</span>
        {offset !== 0 && <span className="font-mono text-[11px] text-primary">{signedMin(offset)}</span>}
      </div>
      <div className={cn("flex flex-wrap items-center gap-1", compact && "gap-0.5")}>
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
      {shift && "error" in shift && <div className="text-[11px] text-warning">{shift.error}</div>}
      {result && (
        <div className="space-y-0.5 border-t border-border/60 pt-1.5">
          <div className="pb-0.5 text-[10px] text-muted-foreground">This {result.how}.</div>
          {result.rows.length === 0 && <div className="font-mono text-[10px] text-muted-foreground">Nothing after this moves.</div>}
          {result.rows.map((r) => {
            const d = Math.round((r.after - r.before) / 60_000);
            return (
              <div key={r.key} className="flex items-center gap-1.5 font-mono text-[10px]">
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: DAYPART_INFO[partAt(r.after)].color }} title={DAYPART_INFO[partAt(r.after)].label} />
                <span className="min-w-0 flex-1 truncate text-foreground/80">{r.label}</span>
                <span className="text-muted-foreground line-through">{fmtTime(r.before)}</span>
                <span>
                  {fmtDate(r.after) !== fmtDate(r.before) ? `${fmtDate(r.after)} ` : ""}
                  {fmtTime(r.after)}
                </span>
                <span className={cn("w-12 text-right", d ? "text-primary" : "text-muted-foreground")}>{d ? signedMin(d) : "same"}</span>
              </div>
            );
          })}
          {result.added.slice(0, 2).map((m) => (
            <div key={m} className="text-[10px] text-warning">
              ⚠ {m}
            </div>
          ))}
          {result.fixed > 0 && <div className="text-[10px] text-emerald-400">Fixes {result.fixed} timing problem{result.fixed > 1 ? "s" : ""}.</div>}
          <div className="flex gap-1.5 pt-1">
            <Button size="xs" disabled={busy} onClick={() => void apply()}>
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

/** Small clock button that opens the shifter: used on every row you leave from. */
export function LeaveShiftButton(props: Ctx & { stopId: number; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn("grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-primary", open && "text-primary", props.className)}
        aria-label="Leave earlier or later"
        title="Leave earlier or later: see what changes"
        onClick={(e) => e.stopPropagation()}
      >
        <Clock className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <LeaveShifter {...props} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
