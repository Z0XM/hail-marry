"use client";

import { ChevronDown, Info, Plus, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CATEGORY_LABEL, rupees, type CostReport } from "@/lib/trip/costs";
import type { CostExtras, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useBookingActions } from "./use-trip";

const CAT_COLOR: Record<string, string> = {
  fuel: "#FF6A00",
  stay: "#22D3EE",
  tickets: "#A3E635",
  food: "#F472B6",
  other: "#FACC15",
  buffer: "#818CF8",
};

export function CostsPanel({ bundle, report }: { bundle: TripBundle; report: CostReport | null }) {
  const [showItems, setShowItems] = useState(false);
  if (!report) return null;
  const max = Math.max(1, ...report.people.map((p) => p.total));
  const journeyName = (id: number | null) => (id == null ? "Trip-wide" : (bundle.journeys.find((j) => j.id === id)?.name ?? "—"));

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-2">
      <div className="grid grid-cols-2 gap-2">
        <Tile label="trip total" value={rupees(report.total)} sub={`${rupees(report.confirmed)} booked · ${rupees(report.estimated)} est.`} />
        <Tile label="per head (avg)" value={report.perHead != null ? rupees(report.perHead) : "—"} sub={`${report.people.filter((p) => p.total > 0).length} people`} accent />
      </div>
      {report.paid > 0 && (
        <div className="font-mono text-[11px] text-muted-foreground">
          <span className="text-success">{rupees(report.paid)} already paid</span> · {rupees(Math.max(0, report.confirmed - report.paid))} of bookings still due
        </div>
      )}

      {report.byCategory.length > 0 && (
        <section>
          <div className="mb-1 flex h-2 overflow-hidden rounded-full bg-muted">
            {report.byCategory.map((c) => (
              <div key={c.category} style={{ width: `${(c.amount / report.total) * 100}%`, background: CAT_COLOR[c.category] }} title={CATEGORY_LABEL[c.category]} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            {report.byCategory.map((c) => (
              <div key={c.category} className="flex items-center gap-1.5 text-xs">
                <span className="size-2 rounded-sm" style={{ background: CAT_COLOR[c.category] }} />
                <span className="text-muted-foreground">{CATEGORY_LABEL[c.category]}</span>
                <span className="ml-auto font-mono">{rupees(c.amount)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {report.people.length > 0 && (
        <section>
          <h4 className="hud-label mb-1 flex items-center gap-1">
            <Users className="size-3" /> each person pays
          </h4>
          <div className="space-y-1">
            {report.people.map((p) => (
              <div key={p.id} className="text-xs" title={Object.entries(p.byCategory).map(([k, v]) => `${CATEGORY_LABEL[k as keyof typeof CATEGORY_LABEL]}: ${rupees(v!)}`).join("\n")}>
                <div className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: p.color }} />
                  <span className="truncate">{p.name}</span>
                  <span className="ml-auto font-mono">{rupees(p.total)}</span>
                </div>
                <div className="mt-0.5 flex h-1 overflow-hidden rounded-full bg-muted">
                  {Object.entries(p.byCategory).map(([k, v]) => (
                    <div key={k} style={{ width: `${(v! / max) * 100}%`, background: CAT_COLOR[k] }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {report.unassigned > 1 && (
            <p className="mt-1 text-[11px] text-warning">{rupees(report.unassigned)} isn&apos;t assigned to anyone (a leg with nobody on it).</p>
          )}
        </section>
      )}

      {bundle.journeys.length > 1 && (
        <section>
          <h4 className="hud-label mb-1">by journey</h4>
          {report.byJourney.map((j) => (
            <div key={String(j.journeyId)} className="flex text-xs">
              <span className="text-muted-foreground">{journeyName(j.journeyId)}</span>
              <span className="ml-auto font-mono">{rupees(j.amount)}</span>
            </div>
          ))}
        </section>
      )}

      <section>
        <button className="hud-label flex w-full items-center gap-1" onClick={() => setShowItems(!showItems)}>
          <ChevronDown className={cn("size-3 transition-transform", !showItems && "-rotate-90")} /> all items ({report.items.length})
        </button>
        {showItems && (
          <div className="mt-1 space-y-0.5">
            {report.items.map((i, k) => (
              <div key={k} className="flex items-center gap-1.5 text-xs">
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: CAT_COLOR[i.category] }} />
                <span className="truncate">{i.label}</span>
                {!i.confirmed && <span className="font-mono text-[9px] uppercase text-muted-foreground">est</span>}
                <span className="ml-auto font-mono">{rupees(i.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <ExtrasForm key={JSON.stringify(bundle.trip?.costExtras)} extras={bundle.trip!.costExtras} />

      {report.notes.map((n) => (
        <p key={n} className="flex items-start gap-1 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 size-3 shrink-0" /> {n}
        </p>
      ))}
      <p className="text-[10px] text-muted-foreground">
        Fuel is split among the people on each leg, bookings among their guests, entry fees among those present. Tolls not included.
      </p>
    </div>
  );
}

function Tile({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={cn("rounded-md border bg-background/40 px-2.5 py-2", accent ? "border-primary/50" : "border-border")}>
      <div className="hud-label leading-none">{label}</div>
      <div className={cn("tabular mt-1 font-mono text-lg", accent && "text-primary")}>{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function ExtrasForm({ extras }: { extras: CostExtras }) {
  const actions = useBookingActions();
  const [f, setF] = useState(extras);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(f) !== JSON.stringify(extras);
  const setLine = (i: number, patch: Partial<CostExtras["lines"][number]>) => setF({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  return (
    <section className="space-y-2 rounded-md border border-border p-2">
      <h4 className="hud-label">estimates</h4>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs">
          <span className="text-muted-foreground">Food / person / day (₹)</span>
          <Input type="number" min={0} value={f.foodPerPersonPerDay || ""} onChange={(e) => setF({ ...f, foodPerPersonPerDay: Number(e.target.value) || 0 })} />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-muted-foreground">Buffer %</span>
          <Input type="number" min={0} max={100} value={f.bufferPct || ""} onChange={(e) => setF({ ...f, bufferPct: Math.min(100, Number(e.target.value) || 0) })} />
        </label>
      </div>
      {f.lines.map((l, i) => (
        <div key={i} className="flex items-center gap-1">
          <Input value={l.label} placeholder="Parking, tips…" onChange={(e) => setLine(i, { label: e.target.value })} className="h-7 flex-1 text-xs" />
          <Input type="number" min={0} value={l.amount || ""} onChange={(e) => setLine(i, { amount: Number(e.target.value) || 0 })} className="h-7 w-20 text-xs" />
          <button
            onClick={() => setLine(i, { perPerson: !l.perPerson })}
            className={cn("h-7 rounded border px-1.5 font-mono text-[10px]", l.perPerson ? "border-primary text-primary" : "border-border text-muted-foreground")}
            title="Per person, or a total split between everyone"
          >
            {l.perPerson ? "/pp" : "total"}
          </button>
          <button onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-destructive" aria-label="Remove line">
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Button size="xs" variant="ghost" onClick={() => setF({ ...f, lines: [...f.lines, { label: "", amount: 0, perPerson: false }] })} disabled={f.lines.length >= 30}>
          <Plus /> Line
        </Button>
        <Button
          size="xs"
          className="ml-auto"
          disabled={!dirty || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await actions.saveExtras({ ...f, lines: f.lines.filter((l) => l.label.trim() || l.amount) });
            } finally {
              setBusy(false);
            }
          }}
        >
          Save
        </Button>
      </div>
    </section>
  );
}
