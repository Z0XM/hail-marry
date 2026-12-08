"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Fuel, Gauge, Plus, Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useNow } from "@/components/trip/itinerary-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/fetcher";
import { computeProgress } from "@/lib/live/progress";
import { rupees, type CostReport } from "@/lib/trip/costs";
import type { Schedule } from "@/lib/trip/schedule";
import { realMileage, settle, sharersOf } from "@/lib/trip/settle";
import type { ExpenseCategory, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { CostsPanel } from "./costs-panel";
import { useUI } from "./store";
import { useTripActions, type ViewData } from "./use-trip";

const CATS: Record<ExpenseCategory, string> = {
  fuel: "Fuel",
  food: "Food",
  stay: "Stay",
  tickets: "Tickets",
  tolls: "Tolls",
  parking: "Parking",
  shopping: "Shopping",
  other: "Other",
};

type Leg = { anchorId: number; label: string };

/** Estimate (planned costs) · Spent (actual expenses + settle-up) · Fuel (log + real mileage). */
export function MoneyPanel({ bundle, report, view, schedule, userId }: { bundle: TripBundle; report: CostReport | null; view: ViewData; schedule: Schedule; userId: number }) {
  const [tab, setTab] = useState<"estimate" | "spent" | "fuel">("spent");
  const live = useUI((s) => s.live);
  const now = useNow(60_000);
  const name = (id: number) => bundle.stops.find((s) => s.id === id)?.name ?? "?";
  const legs: Leg[] = view.journeys.flatMap((j) => (j.plan?.ready ? j.plan.segments.map((sg) => ({ anchorId: sg.fromAnchorId, label: `${name(sg.fromAnchorId)} → ${name(sg.toAnchorId)}` })) : []));
  // Default leg: where the crew is now, else the first one.
  const progress = live ? computeProgress(schedule, live.members, now) : null;
  const liveLeg = progress ? view.journeys.find((j) => j.id === progress.journeyId)?.plan?.segments[progress.leg.segment]?.fromAnchorId : undefined;
  const me = bundle.travellers.find((t) => t.userId === userId)?.id ?? null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-1 border-b border-border p-1.5">
        {(["spent", "fuel", "estimate"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn("flex-1 rounded-md py-1 text-xs capitalize", tab === t ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
            {t === "spent" ? "Spent & settle" : t}
          </button>
        ))}
      </div>
      {tab === "estimate" && <CostsPanel bundle={bundle} report={report} />}
      {tab === "spent" && <Spent bundle={bundle} legs={legs} defaultLeg={liveLeg ?? null} me={me} />}
      {tab === "fuel" && <FuelLog bundle={bundle} legs={legs} defaultLeg={liveLeg ?? null} me={me} lead={progress ? { lat: progress.lead.lat!, lng: progress.lead.lng! } : null} />}
    </div>
  );
}

function useLedger() {
  const qc = useQueryClient();
  const actions = useTripActions();
  return async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ["trip"] });
      toast(msg, { action: { label: "Undo", onClick: () => actions.undo() } });
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
}

function Spent({ bundle, legs, defaultLeg, me }: { bundle: TripBundle; legs: Leg[]; defaultLeg: number | null; me: number | null }) {
  const run = useLedger();
  const [adding, setAdding] = useState(false);
  const s = settle(bundle.expenses, bundle.travellers);
  const who = (id: number | null) => bundle.travellers.find((t) => t.id === id)?.name ?? "—";
  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-2">
      <div className="flex items-end justify-between">
        <div>
          <div className="hud-label">spent so far</div>
          <div className="font-mono text-xl text-primary">{rupees(s.total)}</div>
        </div>
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus /> Expense
        </Button>
      </div>
      {adding && <ExpenseForm bundle={bundle} legs={legs} defaultLeg={defaultLeg} me={me} onDone={() => setAdding(false)} />}

      {s.people.length > 0 && (
        <section>
          <div className="hud-label mb-1">balances</div>
          {s.people.map((p) => (
            <div key={p.id} className="flex items-center gap-2 py-0.5 text-xs">
              <span className="size-2 rounded-full" style={{ background: p.color }} />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="font-mono text-[10px] text-muted-foreground">paid {rupees(p.paid)}</span>
              <span className={cn("w-20 text-right font-mono", p.net > 0.5 ? "text-success" : p.net < -0.5 ? "text-destructive" : "text-muted-foreground")}>
                {p.net > 0.5 ? "+" : ""}
                {rupees(p.net)}
              </span>
            </div>
          ))}
          {s.transfers.length > 0 && (
            <div className="mt-2 space-y-1 rounded-md border border-border p-2">
              <div className="hud-label flex items-center gap-1">
                <Wallet className="size-3" /> settle up
              </div>
              {s.transfers.map((t, i) => (
                <div key={i} className="flex items-center gap-1.5 text-xs">
                  {who(t.from)} <ArrowRight className="size-3 text-muted-foreground" /> {who(t.to)}
                  <span className="ml-auto font-mono text-primary">{rupees(t.amount)}</span>
                </div>
              ))}
            </div>
          )}
          {s.unassigned > 0 && <p className="mt-1 text-[10px] text-warning">{rupees(s.unassigned)} has no payer or nobody to split with.</p>}
        </section>
      )}

      <section>
        <div className="hud-label mb-1">expenses</div>
        {bundle.expenses.length === 0 && <p className="text-xs text-muted-foreground">Log tolls, food, fuel and anything else someone pays for. Each is split among the people on that leg.</p>}
        {[...bundle.expenses].reverse().map((e) => {
          const sharers = sharersOf(e, bundle.travellers);
          return (
            <div key={e.id} className="group flex items-start gap-2 border-b border-border/50 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="truncate">{e.label}</div>
                <div className="font-mono text-[10px] text-muted-foreground">
                  {CATS[e.category]} · {who(e.paidBy)} paid · split {sharers.length} ways
                  {e.legAnchorId != null && legs.find((l) => l.anchorId === e.legAnchorId) ? ` · ${legs.find((l) => l.anchorId === e.legAnchorId)!.label}` : ""}
                </div>
              </div>
              <span className="font-mono">{rupees(e.amount)}</span>
              <button
                className="text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 max-md:opacity-100"
                aria-label="Delete expense"
                onClick={() => run(() => api(`/api/expenses/${e.id}`, { method: "DELETE" }), `Removed ${e.label}`)}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function ExpenseForm({ bundle, legs, defaultLeg, me, onDone }: { bundle: TripBundle; legs: Leg[]; defaultLeg: number | null; me: number | null; onDone: () => void }) {
  const run = useLedger();
  const onTrip = bundle.travellers.filter((t) => t.onTrip);
  const [f, setF] = useState({ amount: "", label: "", category: "food" as ExpenseCategory, paidBy: (me ?? onTrip[0]?.id ?? null) as number | null, leg: defaultLeg, split: null as number[] | null });
  const leg = f.leg;
  const defaultSharers = onTrip.filter((t) => leg == null || !t.absentLegs.includes(leg)).map((t) => t.id);
  const sharers = f.split ?? defaultSharers;
  const save = async () => {
    const amount = Number(f.amount);
    if (!(amount > 0)) return toast.error("Enter an amount");
    const ok = await run(
      () =>
        api("/api/expenses", {
          method: "POST",
          json: { amount, label: f.label.trim() || CATS[f.category], category: f.category, paidBy: f.paidBy, legAnchorId: f.leg, splitAmong: f.split },
        }),
      `Added ${rupees(amount)}`,
    );
    if (ok) onDone();
  };
  return (
    <div className="space-y-2 rounded-md border border-primary/40 p-2.5">
      <div className="flex gap-2">
        <Input autoFocus inputMode="decimal" placeholder="₹ amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className="w-28" />
        <Input placeholder="What for (optional)" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} maxLength={160} />
      </div>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(CATS) as ExpenseCategory[]).map((c) => (
          <button key={c} onClick={() => setF({ ...f, category: c })} className={cn("rounded border px-1.5 py-0.5 text-[11px]", f.category === c ? "border-primary text-primary" : "border-border text-muted-foreground")}>
            {CATS[c]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label className="space-y-0.5">
          <span className="text-muted-foreground">Paid by</span>
          <select value={f.paidBy ?? ""} onChange={(e) => setF({ ...f, paidBy: e.target.value ? Number(e.target.value) : null })} className="h-8 w-full rounded-md border border-input bg-transparent px-1.5">
            {onTrip.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-0.5">
          <span className="text-muted-foreground">Leg</span>
          <select value={f.leg ?? ""} onChange={(e) => setF({ ...f, leg: e.target.value ? Number(e.target.value) : null, split: null })} className="h-8 w-full rounded-md border border-input bg-transparent px-1.5">
            <option value="">Whole trip</option>
            {legs.map((l) => (
              <option key={l.anchorId} value={l.anchorId}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div>
        <div className="mb-0.5 text-[11px] text-muted-foreground">Split among ({sharers.length})</div>
        <div className="flex flex-wrap gap-1">
          {onTrip.map((t) => {
            const on = sharers.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() => setF({ ...f, split: on ? sharers.filter((x) => x !== t.id) : [...sharers, t.id] })}
                className={cn("rounded-full border px-2 py-0.5 text-[11px]", on ? "border-primary bg-primary/10" : "border-border text-muted-foreground line-through")}
              >
                {t.name}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" onClick={save}>
          Save
        </Button>
      </div>
    </div>
  );
}

function FuelLog({ bundle, legs, defaultLeg, me, lead }: { bundle: TripBundle; legs: Leg[]; defaultLeg: number | null; me: number | null; lead: { lat: number; lng: number } | null }) {
  const run = useLedger();
  const onTrip = bundle.travellers.filter((t) => t.onTrip);
  const [f, setF] = useState({ litres: "", amount: "", odo: "", full: true, station: "", paidBy: (me ?? onTrip[0]?.id ?? null) as number | null, leg: defaultLeg });
  const real = realMileage(bundle.fuelLogs);
  const car = bundle.car;
  const save = async () => {
    const litres = Number(f.litres);
    if (!(litres > 0)) return toast.error("Enter litres");
    const amount = f.amount ? Number(f.amount) : null;
    const ok = await run(
      () =>
        api("/api/fuel", {
          method: "POST",
          json: { litres, amount, odometerKm: f.odo ? Number(f.odo) : null, fullTank: f.full, station: f.station || null, paidBy: f.paidBy, legAnchorId: f.leg, lat: lead?.lat ?? null, lng: lead?.lng ?? null },
        }),
      `Logged ${litres} L`,
    );
    if (ok) setF({ ...f, litres: "", amount: "", odo: "", station: "" });
  };
  const totalL = bundle.fuelLogs.reduce((t, l) => t + l.litres, 0);
  const totalRs = bundle.fuelLogs.reduce((t, l) => t + (l.amount ?? 0), 0);
  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-border p-2">
          <div className="hud-label">real mileage</div>
          <div className="font-mono text-lg text-primary">{real ? `${real.kmpl} km/L` : "—"}</div>
          <div className="font-mono text-[10px] text-muted-foreground">{real ? `${real.km} km on ${real.litres} L` : "needs 2 full fills with odometer"}</div>
        </div>
        <div className="rounded-md border border-border p-2">
          <div className="hud-label">fuel so far</div>
          <div className="font-mono text-lg">{Math.round(totalL)} L</div>
          <div className="font-mono text-[10px] text-muted-foreground">{rupees(totalRs)}</div>
        </div>
      </div>
      {real && car && Math.abs(real.kmpl - car.mileageKmpl) >= 0.5 && (
        <div className="flex items-center gap-2 rounded-md bg-primary/10 p-2 text-xs">
          <Gauge className="size-4 shrink-0 text-primary" />
          <span className="flex-1">
            Planner uses {car.mileageKmpl} km/L; you&apos;re getting {real.kmpl}.
          </span>
          <Button size="xs" onClick={() => run(() => api("/api/trip/car", { method: "PATCH", json: { mileageKmpl: real.kmpl } }), `Mileage set to ${real.kmpl} km/L`)}>
            Use {real.kmpl}
          </Button>
        </div>
      )}

      <div className="space-y-2 rounded-md border border-border p-2.5">
        <div className="hud-label flex items-center gap-1">
          <Fuel className="size-3" /> log a refuel
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <Input inputMode="decimal" placeholder="Litres" value={f.litres} onChange={(e) => setF({ ...f, litres: e.target.value })} />
          <Input inputMode="decimal" placeholder="₹ paid" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <Input inputMode="numeric" placeholder="Odometer" value={f.odo} onChange={(e) => setF({ ...f, odo: e.target.value })} />
        </div>
        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={f.full} onChange={(e) => setF({ ...f, full: e.target.checked })} className="accent-[#FF6A00]" /> Full tank
          </label>
          <select value={f.paidBy ?? ""} onChange={(e) => setF({ ...f, paidBy: e.target.value ? Number(e.target.value) : null })} className="h-7 flex-1 rounded-md border border-input bg-transparent px-1">
            {onTrip.map((t) => (
              <option key={t.id} value={t.id}>
                paid by {t.name}
              </option>
            ))}
          </select>
          <select value={f.leg ?? ""} onChange={(e) => setF({ ...f, leg: e.target.value ? Number(e.target.value) : null })} className="h-7 w-24 rounded-md border border-input bg-transparent px-1">
            <option value="">trip</option>
            {legs.map((l) => (
              <option key={l.anchorId} value={l.anchorId}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-1.5">
          <Input placeholder="Pump (optional)" value={f.station} onChange={(e) => setF({ ...f, station: e.target.value })} maxLength={120} />
          <Button size="sm" onClick={save}>
            Log
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground">With an amount it&apos;s also added to expenses, split among the people on that leg.</p>
      </div>

      {[...bundle.fuelLogs].reverse().map((l) => (
        <div key={l.id} className="group flex items-center gap-2 border-b border-border/50 py-1 text-xs">
          <Fuel className="size-3.5 text-muted-foreground" />
          <span className="flex-1">
            {l.litres} L{l.fullTank ? " (full)" : ""}
            {l.station ? ` · ${l.station}` : ""}
          </span>
          {l.odometerKm != null && <span className="font-mono text-[10px] text-muted-foreground">{Math.round(l.odometerKm)} km</span>}
          {l.amount != null && <span className="font-mono">{rupees(l.amount)}</span>}
          <button className="text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 max-md:opacity-100" aria-label="Delete refuel" onClick={() => run(() => api(`/api/fuel/${l.id}`, { method: "DELETE" }), "Removed refuel")}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
