"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, MapPin, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/fetcher";
import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import type { ListResult } from "./place-search";
import { useUI } from "./store";
import { JOURNEY_COLORS, useTripActions } from "./use-trip";

/** Preview of a pasted Google Maps saved list: pick places, add them all as optional stops. */
export function ListImportDialog({ bundle, list, onClose }: { bundle: TripBundle; list: ListResult | null; onClose: () => void }) {
  return (
    <Dialog open={!!list} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{list?.title ?? "Saved list"}</DialogTitle>
          <DialogDescription>Picked places are added as optional stops. You can make any of them a main stop later.</DialogDescription>
        </DialogHeader>
        {list && <ImportForm key={list.places.map((p) => `${p.place.lat},${p.place.lng}`).join("|")} bundle={bundle} list={list} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function ImportForm({ bundle, list, onDone }: { bundle: TripBundle; list: ListResult; onDone: () => void }) {
  const qc = useQueryClient();
  const actions = useTripActions();
  const view = useUI((s) => s.view);
  const flyTo = useUI((s) => s.flyTo);
  const [picked, setPicked] = useState(() => new Set(list.places.flatMap((p, i) => (p.allowed && !p.existingStopId ? [i] : []))));
  const [journeyId, setJourneyId] = useState<number | null>(typeof view === "number" ? view : null);
  const [busy, setBusy] = useState(false);
  const toggle = (i: number) => setPicked((s) => (s.has(i) ? (s.delete(i), new Set(s)) : new Set(s.add(i))));

  const add = async () => {
    setBusy(true);
    try {
      const places = [...picked].map((i) => list.places[i].place);
      const r = await api<{ added: number; duplicates: number; outside: number }>("/api/trip/stops/bulk", {
        method: "POST",
        json: { places, journeyId, label: list.title },
      });
      qc.invalidateQueries({ queryKey: ["trip"] });
      const extra = [r.duplicates && `${r.duplicates} already on the trip`, r.outside && `${r.outside} outside the region`].filter(Boolean).join(", ");
      toast(`Added ${r.added} optional stop${r.added === 1 ? "" : "s"}${extra ? ` (${extra} skipped)` : ""}`, {
        action: r.added ? { label: "Undo", onClick: () => actions.undo() } : undefined,
      });
      if (r.added) flyTo({ fit: places });
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {bundle.journeys.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <span className="mr-1 text-muted-foreground">Add to</span>
          {[{ id: null, name: "Best fit each" }, ...bundle.journeys].map((j, i) => (
            <button
              key={String(j.id)}
              onClick={() => setJourneyId(j.id)}
              className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5", journeyId === j.id ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}
            >
              {j.id != null && <span className="size-1.5 rounded-full" style={{ background: JOURNEY_COLORS[(i - 1) % JOURNEY_COLORS.length] }} />}
              {j.name}
            </button>
          ))}
        </div>
      )}
      <div className="-mx-1 max-h-[50vh] space-y-0.5 overflow-y-auto px-1">
        {list.places.map((p, i) => {
          const disabled = !p.allowed || !!p.existingStopId;
          const on = picked.has(i);
          return (
            <button
              key={i}
              disabled={disabled}
              onClick={() => toggle(i)}
              className={cn("flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left", disabled ? "opacity-50" : "hover:bg-muted/50")}
            >
              <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
                {on && <Check className="size-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{p.place.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {p.existingStopId ? (
                    <>Already on the trip{p.existingName && p.existingName !== p.place.name ? ` as ${p.existingName}` : ""}</>
                  ) : !p.allowed ? (
                    <span className="inline-flex items-center gap-1 text-warning">
                      <TriangleAlert className="size-3" /> Outside the trip region
                    </span>
                  ) : (
                    (p.place.address ?? `${p.place.lat.toFixed(4)}, ${p.place.lng.toFixed(4)}`)
                  )}
                </span>
              </span>
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            </button>
          );
        })}
      </div>
      <DialogFooter>
        <Button onClick={add} disabled={busy || picked.size === 0}>
          {busy && <Loader2 className="animate-spin" />} Add {picked.size} as optional
        </Button>
      </DialogFooter>
    </>
  );
}
