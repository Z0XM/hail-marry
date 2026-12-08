"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/fetcher";
import { cn } from "@/lib/utils";

type Settings = { region_states: string[]; available_states: string[] };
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
