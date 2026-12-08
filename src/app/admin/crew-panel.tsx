"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, UserRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/fetcher";
import type { TravellerDTO } from "@/lib/trip/types";
import { cn } from "@/lib/utils";

type Leg = { fromAnchorId: number; journeyId: number; journeyName: string; from: string; to: string };
type Crew = { travellers: TravellerDTO[]; legs: Leg[] };

/** Who is on the trip, and which legs (main city → main city) each person travels. */
export function CrewPanel() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["crew"], queryFn: () => api<Crew>("/api/admin/crew") });
  const [guest, setGuest] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["crew"] });
    qc.invalidateQueries({ queryKey: ["trip"] });
  };
  const patch = (id: number, body: Partial<TravellerDTO>) =>
    api(`/api/admin/crew/${id}`, { method: "PATCH", json: body }).then(refresh, (e: Error) => toast.error(e.message));

  if (!data) return null;
  const { travellers, legs } = data;
  const journeys = [...new Map(legs.map((l) => [l.journeyId, l.journeyName])).entries()];
  const count = (leg: Leg) => travellers.filter((t) => t.onTrip && !t.absentLegs.includes(leg.fromAnchorId)).length;
  const legIds = legs.map((l) => l.fromAnchorId);

  const setRange = (t: TravellerDTO, mode: "all" | "from" | "until", idx: number) => {
    const absent = mode === "all" ? [] : legIds.filter((_, i) => (mode === "from" ? i < idx : i > idx));
    patch(t.id, { absentLegs: absent });
  };

  return (
    <section className="hud p-4">
      <h2 className="font-mono text-sm font-semibold tracking-wider">CREW · WHO IS ON WHICH LEG</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Every account is on the trip by default. Untick the legs someone skips — costs and headcounts follow. Hover a tick to set
        &quot;joins here&quot; / &quot;leaves here&quot; quickly.
      </p>
      {legs.length === 0 ? (
        <p className="text-xs text-muted-foreground">Set up the trip first.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th />
                <th />
                {journeys.map(([id, name]) => (
                  <th key={id} colSpan={legs.filter((l) => l.journeyId === id).length} className="border-b border-border px-1 pb-1 text-center font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {name}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="py-1 pr-2 text-left font-normal text-muted-foreground">Person</th>
                <th className="px-1 font-normal text-muted-foreground">On trip</th>
                {legs.map((l) => (
                  <th key={l.fromAnchorId} className="min-w-20 px-1 py-1 text-center font-normal">
                    <div className="leading-tight">{l.from}</div>
                    <div className="leading-tight text-muted-foreground">→ {l.to}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-primary">👥 {count(l)}</div>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {travellers.map((t) => (
                <tr key={t.id} className={cn(!t.onTrip && "opacity-50")}>
                  <td className="border-t border-border py-1.5 pr-2">
                    <div className="flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ background: t.color }} />
                      <span className="truncate">{t.name}</span>
                      {!t.userId && <span className="font-mono text-[9px] uppercase text-muted-foreground">guest</span>}
                    </div>
                  </td>
                  <td className="border-t border-border px-1 text-center">
                    <Switch size="sm" checked={t.onTrip} onCheckedChange={(v) => patch(t.id, { onTrip: v })} />
                  </td>
                  {legs.map((l, i) => {
                    const on = !t.absentLegs.includes(l.fromAnchorId);
                    return (
                      <td key={l.fromAnchorId} className="border-t border-border px-1 text-center">
                        <div className="group relative inline-flex">
                          <input
                            type="checkbox"
                            disabled={!t.onTrip}
                            checked={on}
                            onChange={() => patch(t.id, { absentLegs: on ? [...t.absentLegs, l.fromAnchorId] : t.absentLegs.filter((x) => x !== l.fromAnchorId) })}
                            className="size-4 accent-[#FF6A00]"
                            aria-label={`${t.name} on ${l.from} to ${l.to}`}
                          />
                          {t.onTrip && (
                            <div className="absolute left-1/2 top-5 z-10 hidden -translate-x-1/2 gap-0.5 whitespace-nowrap rounded border border-border bg-popover p-0.5 shadow group-hover:flex">
                              <button className="rounded px-1 text-[10px] hover:bg-muted" onClick={() => setRange(t, "from", i)}>
                                joins here
                              </button>
                              <button className="rounded px-1 text-[10px] hover:bg-muted" onClick={() => setRange(t, "until", i)}>
                                leaves after
                              </button>
                              <button className="rounded px-1 text-[10px] hover:bg-muted" onClick={() => setRange(t, "all", i)}>
                                all
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="border-t border-border pl-1 text-right">
                    {!t.userId && (
                      <button
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${t.name}`}
                        onClick={() => api(`/api/admin/crew/${t.id}`, { method: "DELETE" }).then(refresh, (e: Error) => toast.error(e.message))}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!guest.trim()) return;
          api("/api/admin/crew", { method: "POST", json: { name: guest.trim() } }).then(() => {
            setGuest("");
            refresh();
          }, (err: Error) => toast.error(err.message));
        }}
      >
        <UserRound className="size-4 text-muted-foreground" />
        <Input value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Add a guest without an account" className="h-8 max-w-64" maxLength={40} />
        <Button size="sm" type="submit" variant="outline" disabled={!guest.trim()}>
          <Plus /> Add guest
        </Button>
      </form>
    </section>
  );
}
