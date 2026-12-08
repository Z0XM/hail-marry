"use client";

import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PublicUser } from "@/lib/auth/session";
import type { NoteDTO, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { NoteComposer } from "./note-composer";
import { NoteItem } from "./note-item";
import { useUI } from "./store";

type Filter = "all" | "mine" | "pinned" | "trip";

export function NotesPanel({ bundle, user }: { bundle: TripBundle; user: PublicUser | null }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<NoteDTO | null>(null);
  const setNoteDraft = useUI((s) => s.setNoteDraft);
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  const showLayer = useUI((s) => s.layers.notes);
  const toggleLayer = useUI((s) => s.toggleLayer);

  const notes = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return bundle.notes.filter((n) => {
      if (filter === "mine" && n.authorId !== user?.id) return false;
      if (filter === "pinned" && !n.pinned) return false;
      if (filter === "trip" && n.target !== "trip" && n.target !== "day") return false;
      return !needle || n.body.toLowerCase().includes(needle) || n.placeName?.toLowerCase().includes(needle);
    });
  }, [bundle.notes, filter, q, user]);

  const open = (n: NoteDTO) => {
    if (n.stopId) select({ kind: "stop", stopId: n.stopId });
    else select({ kind: "note", noteId: n.id });
    if (n.lat != null && n.lng != null) flyTo({ lat: n.lat, lng: n.lng, zoom: 13 });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b border-border p-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" className="h-8 pl-8 text-sm" />
          </div>
          {user && bundle.trip && (
            <Button size="sm" variant="outline" onClick={() => setNoteDraft({ target: "trip", label: "Note on the whole trip" })} title="Trip-wide note">
              <Plus /> Note
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1">
          {(["all", "mine", "pinned", "trip"] as Filter[])
            .filter((f) => user || f !== "mine")
            .map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider",
                  filter === f ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "trip" ? "trip/day" : f}
              </button>
            ))}
          <label className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={showLayer} onChange={() => toggleLayer("notes")} className="accent-[#FF6A00]" />
            on map
          </label>
        </div>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {notes.length === 0 && (
          <p className="p-4 text-center text-xs text-muted-foreground">
            {user ? "No notes yet. Click any place on the map, or a stop, to add one." : "No public notes."}
          </p>
        )}
        {notes.map((n) => (
          <NoteItem key={n.id} note={n} user={user} onEdit={setEditing} onOpen={open} />
        ))}
      </div>
      <NoteComposer editing={editing} onDone={() => setEditing(null)} />
    </div>
  );
}
