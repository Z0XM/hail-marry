"use client";

import { useQuery } from "@tanstack/react-query";
import { Bot, Redo2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/fetcher";
import { timeAgo } from "@/lib/format";
import type { TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useTripActions } from "./use-trip";

type Change = { id: number; summary: string; at: string; undone: boolean; viaAi: boolean; user: string | null; color: string | null };

export function LogPanel({ bundle }: { bundle: TripBundle }) {
  const actions = useTripActions();
  // Refetch whenever the trip data changes.
  const { data } = useQuery({
    queryKey: ["changes", bundle.stops.length, bundle.canUndo, bundle.canRedo, JSON.stringify(bundle.stops.map((s) => [s.enabled, s.priority, s.dwellMin, s.order]))],
    queryFn: () => api<{ changes: Change[] }>("/api/trip/changes"),
  });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 border-b border-border p-2">
        <Button size="sm" variant="outline" className="flex-1" disabled={!bundle.canUndo} onClick={actions.undo}>
          <Undo2 /> Undo
        </Button>
        <Button size="sm" variant="outline" className="flex-1" disabled={!bundle.canRedo} onClick={actions.redo}>
          <Redo2 /> Redo
        </Button>
      </div>
      <ol className="flex-1 overflow-y-auto p-2">
        {data?.changes.map((c) => (
          <li key={c.id} className={cn("flex items-start gap-2 rounded px-2 py-1.5 text-sm", c.undone && "opacity-40 line-through")}>
            <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: c.color ?? "#888" }} />
            <div className="min-w-0 flex-1">
              <div className="truncate">{c.summary}</div>
              <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                {c.viaAi && <Bot className="size-3 text-info" />}
                {c.user ?? "someone"} · {timeAgo(new Date(c.at))}
              </div>
            </div>
          </li>
        ))}
        {data?.changes.length === 0 && <li className="p-4 text-center text-xs text-muted-foreground">No edits yet.</li>}
      </ol>
    </div>
  );
}
