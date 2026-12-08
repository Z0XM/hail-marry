"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/fetcher";
import type { TimingSettings } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

type Settings = { region_states: string[]; available_states: string[]; timing: TimingSettings; live_public: boolean };
type Usage = { rows: { day: string; sku: string; calls: number; cacheHits: number }[] };

export function RegionPanel() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/api/admin/settings") });
  const [picked, setPicked] = useState<string[] | null>(null);
  const current = picked ?? data?.region_states ?? [];
  const save = useMutation({
    mutationFn: () => api("/api/admin/settings", { method: "PUT", json: { region_states: current } }),
    onSuccess: () => {
      toast.success("Trip region saved");
      setPicked(null);
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const toggle = (s: string) => setPicked(current.includes(s) ? current.filter((x) => x !== s) : [...current, s]);

  return (
    <section className="hud p-4">
      <h2 className="font-mono text-sm font-semibold tracking-wider">TRIP REGION</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        The map, place search and new stops are limited to these states.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {data?.available_states.map((s) => (
          <button
            key={s}
            onClick={() => toggle(s)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs",
              current.includes(s) ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" disabled={!picked || current.length === 0 || save.isPending} onClick={() => save.mutate()}>
          Save region
        </Button>
      </div>
    </section>
  );
}

const SKU_LABEL: Record<string, string> = {
  "routes.compute": "Routes",
  "routes.compute.optimized": "Routes (optimised order)",
  "routes.compute.traffic": "Routes (with traffic)",
  "places.autocomplete": "Place autocomplete",
  "places.details": "Place details",
  geocode: "Geocoding",
};

export function UsagePanel() {
  const { data } = useQuery({ queryKey: ["usage"], queryFn: () => api<Usage>("/api/admin/usage") });
  const month = new Date().toISOString().slice(0, 7);
  const totals = new Map<string, { calls: number; hits: number }>();
  for (const r of data?.rows ?? []) {
    if (!r.day.startsWith(month)) continue;
    const t = totals.get(r.sku) ?? { calls: 0, hits: 0 };
    totals.set(r.sku, { calls: t.calls + r.calls, hits: t.hits + r.cacheHits });
  }
  return (
    <section className="hud p-4">
      <h2 className="font-mono text-sm font-semibold tracking-wider">GOOGLE API USAGE · THIS MONTH</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Real calls vs answers served from our cache. India free tier is roughly 70k / 35k / 7k calls per API per month.
      </p>
      {totals.size === 0 ? (
        <p className="text-xs text-muted-foreground">No calls yet.</p>
      ) : (
        <table className="w-full font-mono text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-normal">API</th>
              <th className="py-1 text-right font-normal">calls</th>
              <th className="py-1 text-right font-normal">cache hits</th>
              <th className="py-1 text-right font-normal">hit rate</th>
            </tr>
          </thead>
          <tbody>
            {[...totals].map(([sku, t]) => (
              <tr key={sku} className="border-t border-border">
                <td className="py-1.5">{SKU_LABEL[sku] ?? sku}</td>
                <td className="py-1.5 text-right">{t.calls}</td>
                <td className="py-1.5 text-right">{t.hits}</td>
                <td className="py-1.5 text-right text-primary">
                  {t.calls + t.hits ? Math.round((t.hits / (t.calls + t.hits)) * 100) : 0}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function TimingPanel() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/api/admin/settings") });
  const [draft, setDraft] = useState<TimingSettings | null>(null);
  const t = draft ?? data?.timing;
  const save = useMutation({
    mutationFn: () => api("/api/admin/settings", { method: "PUT", json: { timing: t } }),
    onSuccess: () => {
      toast.success("Timing rules saved");
      setDraft(null);
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["trip"] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (!t) return null;
  const set = <K extends keyof TimingSettings>(k: K, v: TimingSettings[K]) => setDraft({ ...t, [k]: v });
  return (
    <section className="hud p-4">
      <h2 className="font-mono text-sm font-semibold tracking-wider">TIMING RULES</h2>
      <p className="mb-3 text-xs text-muted-foreground">Used by the day-by-day plan. All times IST.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Num label="Set off after a night at" type="time" value={t.dayStart} onChange={(v) => set("dayStart", v)} />
        <Num label="Night driving from" type="time" value={t.nightStart} onChange={(v) => set("nightStart", v)} />
        <Num label="Night driving until" type="time" value={t.nightEnd} onChange={(v) => set("nightEnd", v)} />
        <Num label="Max driving per day (h)" type="number" value={String(t.maxDriveHours)} onChange={(v) => set("maxDriveHours", Number(v) || 1)} />
        <Num label="Min sleep before setting off (h)" type="number" value={String(t.minSleepHours)} onChange={(v) => set("minSleepHours", Number(v) || 0)} />
      </div>
      <div className="mt-4 flex items-start justify-between gap-4 rounded-md border border-border p-3">
        <div>
          <div className="text-sm">Traffic-aware drive times</div>
          <p className="text-xs text-muted-foreground">
            Uses Google&apos;s predicted traffic at each leg&apos;s planned departure. One extra Routes call per leg group, cached per hour of departure.
            Billed at the higher Routes (Pro) rate — about 5k free calls a month.
          </p>
        </div>
        <Switch checked={t.trafficAware} onCheckedChange={(v) => set("trafficAware", v)} />
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" disabled={!draft || save.isPending} onClick={() => save.mutate()}>
          Save timing
        </Button>
      </div>
    </section>
  );
}

function Num({ label, value, onChange, type }: { label: string; value: string; onChange: (v: string) => void; type: "time" | "number" }) {
  return (
    <label className="space-y-1">
      <span className="hud-label">{label}</span>
      <Input type={type} value={value} min={0} max={24} step={type === "number" ? 0.5 : undefined} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function LivePanel() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/api/admin/settings") });
  if (!data) return null;
  return (
    <section className="hud p-4">
      <h2 className="font-mono text-sm font-semibold tracking-wider">LIVE VIEW</h2>
      <div className="mt-2 flex items-start justify-between gap-4">
        <p className="text-xs text-muted-foreground">
          Public visitors (not logged in) see the crew&apos;s live positions. Members can still pause or blur themselves from their name menu. Battery and
          accuracy are crew-only either way.
        </p>
        <Switch
          checked={data.live_public}
          onCheckedChange={(v) =>
            api("/api/admin/settings", { method: "PUT", json: { live_public: v } }).then(
              () => qc.invalidateQueries({ queryKey: ["settings"] }),
              (e: Error) => toast.error(e.message),
            )
          }
        />
      </div>
    </section>
  );
}
