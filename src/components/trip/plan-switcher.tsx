"use client";

import { Check, Copy, Layers, MoreHorizontal, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { planShade, type JourneyPlanDTO } from "@/lib/trip/plan-variants";
import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { plansOf, useJourneyColor, usePlanActions } from "./use-trip";

/**
 * Plan chips for one journey. Every plan shares the journey's places; each keeps its own on/off,
 * order, stay and leave times. The starred plan is the one the trip follows (Live, exports).
 */
export function PlanSwitcher({ bundle, journeyId }: { bundle: TripBundle; journeyId: number }) {
  const actions = usePlanActions(bundle);
  const base = useJourneyColor(bundle, journeyId);
  const plans = plansOf(bundle.plans, journeyId);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [name, setName] = useState("");

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      // toast already shown
    } finally {
      setBusy(false);
    }
  };

  if (!plans.length) {
    return (
      <button
        disabled={busy}
        onClick={() => run(() => actions.create(journeyId))}
        className="mb-1 flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:opacity-50"
        title="Copy this journey into a backup plan: same places, try different choices"
      >
        <Layers className="size-3" /> Add another plan for this journey
      </button>
    );
  }

  const shownId = bundle.planView[journeyId] ?? plans.find((p) => p.isDefault)?.id;
  const shown = plans.find((p) => p.id === shownId) ?? plans[0];
  const backup = !shown.isDefault;
  const def = plans.find((p) => p.isDefault);

  const saveName = (p: JourneyPlanDTO) => {
    const n = name.trim();
    setRenaming(null);
    if (n && n !== p.name) void run(() => actions.rename(p, n));
  };

  return (
    <div className="mb-1 space-y-1 px-1">
      <div className="flex flex-wrap items-center gap-1">
        {plans.map((p, i) => {
          const color = planShade(base, i);
          const active = p.id === shown.id;
          if (renaming === p.id) {
            return (
              <input
                key={p.id}
                autoFocus
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => saveName(p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveName(p);
                  if (e.key === "Escape") setRenaming(null);
                }}
                className="h-6 w-28 rounded border border-primary bg-background px-1.5 font-mono text-[11px] outline-none"
              />
            );
          }
          return (
            <button
              key={p.id}
              disabled={busy}
              onClick={() => !active && run(() => actions.view(journeyId, p.isDefault ? null : p.id))}
              onDoubleClick={() => {
                setName(p.name);
                setRenaming(p.id);
              }}
              className={cn(
                "flex h-6 items-center gap-1.5 rounded border px-2 font-mono text-[11px] transition-colors",
                active ? "bg-muted text-foreground" : "border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
              style={active ? { borderColor: color } : undefined}
              title={p.isDefault ? `${p.name}: the plan the trip follows` : `${p.name}: backup plan (double-click to rename)`}
            >
              <span className="size-2 rounded-full" style={{ background: color, boxShadow: active ? `0 0 6px ${color}` : undefined }} />
              {p.name}
              {p.isDefault && <Star className="size-2.5 fill-primary text-primary" />}
            </button>
          );
        })}
        <Button size="icon-xs" variant="ghost" disabled={busy || plans.length >= 8} onClick={() => run(() => actions.create(journeyId))} title={`New plan (a copy of ${shown.name})`}>
          <Plus />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="icon-xs" variant="ghost" disabled={busy} title={`${shown.name} options`} />}>
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {backup && (
              <DropdownMenuItem onClick={() => run(() => actions.makeDefault(shown))}>
                <Check /> Follow {shown.name} from now on
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() => {
                setName(shown.name);
                setRenaming(shown.id);
              }}
            >
              <Pencil /> Rename {shown.name}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => run(() => actions.create(journeyId))}>
              <Copy /> New plan from {shown.name}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={!backup} onClick={() => run(() => actions.remove(shown))}>
              <Trash2 /> {backup ? `Delete ${shown.name}` : "Can't delete the plan you follow"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {backup && (
        <div className="flex items-center gap-2 rounded border border-dashed border-border px-2 py-1 text-[11px] text-muted-foreground">
          <span className="flex-1">Backup plan. Changes here leave {def?.name ?? "the main plan"} alone.</span>
          <button disabled={busy} className="shrink-0 font-medium text-primary hover:underline" onClick={() => run(() => actions.makeDefault(shown))}>
            Follow this
          </button>
        </div>
      )}
    </div>
  );
}

/** Map/itinerary reminder that you're looking at a backup plan, not the one the trip follows. */
export function BackupPlanBanner({ bundle }: { bundle: TripBundle }) {
  const actions = usePlanActions(bundle);
  const [busy, setBusy] = useState(false);
  const rows = Object.entries(bundle.planView)
    .map(([j, id]) => {
      const journey = bundle.journeys.find((x) => x.id === Number(j));
      const plan = bundle.plans.find((p) => p.id === id);
      const def = bundle.plans.find((p) => p.journeyId === Number(j) && p.isDefault);
      return journey && plan ? { journey, plan, def } : null;
    })
    .filter((r) => !!r);
  if (!rows.length) return null;
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    fn()
      .catch(() => {})
      .finally(() => setBusy(false));
  };
  return (
    <div className="hud pointer-events-auto flex flex-col gap-0.5 px-3 py-1.5 text-xs">
      {rows.map(({ journey, plan, def }) => (
        <div key={plan.id} className="flex items-center gap-2">
          <Layers className="size-3.5 text-primary" />
          <span>
            {journey.name}: viewing backup <b className="font-mono">{plan.name}</b>
          </span>
          <button disabled={busy} className="font-medium text-primary hover:underline" onClick={() => run(() => actions.makeDefault(plan))}>
            Follow it
          </button>
          <span className="text-muted-foreground">·</span>
          <button disabled={busy} className="text-muted-foreground hover:text-foreground" onClick={() => run(() => actions.view(journey.id, null))}>
            Back to {def?.name ?? "main plan"}
          </button>
        </div>
      ))}
    </div>
  );
}
