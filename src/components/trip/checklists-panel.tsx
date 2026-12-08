"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Car, FileText, Luggage, Plus, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import type { PublicUser } from "@/lib/auth/session";
import { api } from "@/lib/fetcher";
import type { ChecklistItemDTO, ChecklistKind, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";

const LISTS: { id: ChecklistKind; label: string; icon: typeof Car }[] = [
  { id: "documents", label: "Documents", icon: FileText },
  { id: "car", label: "Car check", icon: Car },
  { id: "packing", label: "Packing", icon: Luggage },
];

/** Shared checklists: documents, car check, packing. Ticks sync to everyone. */
export function ChecklistsPanel({ bundle, user }: { bundle: TripBundle; user: PublicUser | null }) {
  const [list, setList] = useState<ChecklistKind>("documents");
  const [text, setText] = useState("");
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["trip"] });
  if (!user) return <p className="p-4 text-xs text-muted-foreground">Log in to see the crew&apos;s checklists.</p>;

  // Optimistic tick: flip it in the cached bundle right away.
  const toggle = async (item: ChecklistItemDTO) => {
    qc.setQueryData<TripBundle>(["trip"], (b) => (b ? { ...b, checklists: b.checklists.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c)) } : b));
    try {
      await api(`/api/checklists/${item.id}`, { method: "PATCH", json: { done: !item.done } });
    } catch (e) {
      toast.error((e as Error).message);
    }
    refresh();
  };
  const call = (p: Promise<unknown>) => p.then(refresh, (e: Error) => toast.error(e.message));
  const items = bundle.checklists.filter((c) => c.list === list);
  const done = items.filter((c) => c.done).length;
  const onTrip = bundle.travellers.filter((t) => t.onTrip);
  const add = () => {
    if (!text.trim()) return;
    call(api("/api/checklists", { method: "POST", json: { list, text } }));
    setText("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-1 border-b border-border p-1.5">
        {LISTS.map((l) => {
          const mine = bundle.checklists.filter((c) => c.list === l.id);
          return (
            <button key={l.id} onClick={() => setList(l.id)} className={cn("flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-xs", list === l.id ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
              <l.icon className="size-3.5" /> {l.label}
              {mine.length > 0 && (
                <span className="font-mono text-[9px] opacity-70">
                  {mine.filter((c) => c.done).length}/{mine.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {items.length > 0 && (
          <div className="mb-2 h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-success transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
          </div>
        )}
        {items.map((c) => (
          <div key={c.id} className="group flex items-center gap-2 rounded px-1 py-1 hover:bg-muted/30">
            <input type="checkbox" checked={c.done} onChange={() => toggle(c)} className="size-4 accent-[#22C55E]" aria-label={c.text} />
            <span className={cn("min-w-0 flex-1 text-sm", c.done && "text-muted-foreground line-through")}>{c.text}</span>
            <select
              value={c.assignee ?? ""}
              onChange={(e) => call(api(`/api/checklists/${c.id}`, { method: "PATCH", json: { assignee: e.target.value ? Number(e.target.value) : null } }))}
              className="h-6 max-w-20 rounded border border-transparent bg-transparent text-[10px] text-muted-foreground hover:border-border"
              aria-label="Who"
            >
              <option value="">anyone</option>
              {onTrip.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button onClick={() => call(api(`/api/checklists/${c.id}`, { method: "DELETE" }))} className="text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 max-md:opacity-100" aria-label="Remove">
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {items.length === 0 && (
          <button onClick={() => call(api("/api/checklists", { method: "POST", json: { list, suggested: true } }))} className="flex w-full items-center gap-2 rounded-md border border-dashed border-border p-3 text-left text-xs text-muted-foreground hover:border-primary hover:text-primary">
            <Sparkles className="size-3.5" /> Start with suggested items for this list
          </button>
        )}
        <form
          className="mt-2 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an item…" maxLength={200} />
          <button type="submit" className="grid size-8 shrink-0 place-items-center rounded-md border border-border hover:border-primary" aria-label="Add">
            <Plus className="size-4" />
          </button>
        </form>
        {items.length > 0 && (
          <button onClick={() => call(api("/api/checklists", { method: "POST", json: { list, suggested: true } }))} className="mt-2 text-[11px] text-muted-foreground hover:text-primary">
            + add any missing suggested items
          </button>
        )}
      </div>
    </div>
  );
}
