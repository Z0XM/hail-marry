"use client";

import { Globe, Lock, Users } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { NoteDTO, Visibility } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useUI, type NoteDraft } from "./store";
import { useNoteActions } from "./use-trip";

export const VISIBILITY: Record<Visibility, { label: string; hint: string; icon: typeof Lock }> = {
  private: { label: "Only me", hint: "Just for your reference", icon: Lock },
  crew: { label: "Crew", hint: "Everyone logged in", icon: Users },
  public: { label: "Public", hint: "Visitors too", icon: Globe },
};

/**
 * Edit a note (pass `editing`), or — for the single global instance with `listenDraft` —
 * create one from the store's `noteDraft`.
 */
export function NoteComposer({
  editing,
  onDone,
  listenDraft = false,
}: {
  editing?: NoteDTO | null;
  onDone?: () => void;
  listenDraft?: boolean;
}) {
  const storeDraft = useUI((s) => s.noteDraft);
  const setDraft = useUI((s) => s.setNoteDraft);
  const draft = listenDraft ? storeDraft : null;
  const open = !!draft || !!editing;

  const close = () => {
    if (listenDraft) setDraft(null);
    onDone?.();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        {open && (
          <ComposerForm
            // Fresh form state for each note being edited / created.
            key={editing ? `e${editing.id}` : `d${draft?.label}${draft?.lat}${draft?.stopId}`}
            editing={editing ?? null}
            draft={draft}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ComposerForm({ editing, draft, onClose }: { editing: NoteDTO | null; draft: NoteDraft | null; onClose: () => void }) {
  const actions = useNoteActions();
  const [body, setBody] = useState(editing?.body ?? "");
  const [visibility, setVisibility] = useState<Visibility>(editing?.visibility ?? "crew");
  const [pinned, setPinned] = useState(editing?.pinned ?? false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!body.trim()) return;
    setBusy(true);
    try {
      if (editing) await actions.update(editing.id, { body, visibility, pinned });
      else if (draft) {
        const { label: _label, ...target } = draft;
        void _label;
        await actions.create({ ...target, body, visibility, pinned });
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? "Edit note" : "New note"}</DialogTitle>
        <DialogDescription>{editing ? (editing.placeName ?? "Trip note") : draft?.label}</DialogDescription>
      </DialogHeader>
      <Textarea
        autoFocus
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={6}
        maxLength={5000}
        placeholder={"Parking behind the temple, ₹50.\n- [ ] book tickets online\n- carry cash"}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
        }}
      />
      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(VISIBILITY) as Visibility[]).map((v) => {
          const V = VISIBILITY[v];
          return (
            <button
              key={v}
              type="button"
              onClick={() => setVisibility(v)}
              className={cn(
                "rounded-md border p-2 text-left transition-colors",
                visibility === v ? "border-primary bg-primary/10" : "border-border hover:bg-muted",
              )}
            >
              <div className="flex items-center gap-1.5 text-sm">
                <V.icon className="size-3.5" /> {V.label}
              </div>
              <div className="text-[11px] text-muted-foreground">{V.hint}</div>
            </button>
          );
        })}
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="accent-[#FF6A00]" />
        Pin to top
      </label>
      <DialogFooter>
        <span className="mr-auto self-center text-[11px] text-muted-foreground">Supports - lists, - [ ] checkboxes, **bold**</span>
        <Button onClick={save} disabled={busy || !body.trim()}>
          {editing ? "Save" : "Add note"}
        </Button>
      </DialogFooter>
    </>
  );
}
