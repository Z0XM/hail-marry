"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/fetcher";

type Status = { running: boolean; startedAt?: string; total?: number; done?: number; finished?: { saved: number; failed: number } };

/** "Generate notes for all stops": fills only missing ones, via the half-price batch API. */
export function BulkNotes() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["notes-bulk"],
    queryFn: async () => {
      const s = await api<Status>("/api/ai/notes/bulk");
      if (s.finished) {
        toast.success(`Place notes ready: ${s.finished.saved} saved${s.finished.failed ? `, ${s.finished.failed} failed` : ""}`);
        qc.invalidateQueries({ queryKey: ["place-notes"] });
      }
      return s;
    },
    refetchInterval: (query) => (query.state.data?.running ? 60_000 : false),
  });
  const start = async () => {
    try {
      const r = await api<{ started: boolean; count: number }>("/api/ai/notes/bulk", { method: "POST" });
      toast(r.started ? `Researching ${r.count} places — results in minutes to an hour` : "Every stop already has notes");
      qc.invalidateQueries({ queryKey: ["notes-bulk"] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const s = q.data;
  return (
    <div className="space-y-1">
      <Button size="sm" variant="outline" disabled={!!s?.running} onClick={start}>
        <Sparkles /> {s?.running ? `Generating… ${s.done ?? 0}/${s.total ?? "?"}` : "Notes for all stops"}
      </Button>
      <p className="text-[10px] text-muted-foreground">AI timings, tickets and parking for every stop that has none yet. Runs in the background at half price.</p>
    </div>
  );
}
