"use client";

import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { timeAgo } from "@/lib/format";
import type { NoteDTO } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { VISIBILITY } from "./note-composer";
import { NoteBody } from "./note-body";
import { useNoteActions } from "./use-trip";

export function NoteItem({
  note,
  user,
  onEdit,
  onOpen,
  compact,
}: {
  note: NoteDTO;
  user: PublicUser | null;
  onEdit?: (n: NoteDTO) => void;
  onOpen?: (n: NoteDTO) => void;
  compact?: boolean;
}) {
  const actions = useNoteActions();
  const V = VISIBILITY[note.visibility];
  const mine = user?.id === note.authorId;
  const edited = note.updatedAt !== note.createdAt;
  return (
    <div
      className={cn(
        "group rounded-md border border-border bg-background/40 p-2.5",
        note.pinned && "border-primary/40",
        onOpen && "cursor-pointer hover:bg-muted/40",
      )}
      onClick={() => onOpen?.(note)}
    >
      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="size-2 rounded-full" style={{ background: note.authorColor }} />
        <span className="text-foreground/80">{note.authorName}</span>
        <span>· {timeAgo(new Date(note.updatedAt))}{edited ? " (edited)" : ""}</span>
        <V.icon className="ml-auto size-3" aria-label={V.label} />
        {note.pinned && <Pin className="size-3 text-primary" />}
      </div>
      {!compact && note.placeName && note.target !== "trip" && (
        <div className="mb-1 font-mono text-[11px] text-primary/90">{note.target === "day" ? `Day ${note.day}` : note.placeName}</div>
      )}
      <NoteBody body={note.body} className={cn("space-y-0.5 text-sm text-foreground/90", compact && "line-clamp-4")} />
      {user && (
        <div className="mt-1.5 flex justify-end gap-0.5 opacity-60 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
          {note.visibility !== "private" || mine ? (
            <Button size="icon-xs" variant="ghost" title={note.pinned ? "Unpin" : "Pin"} onClick={() => actions.update(note.id, { pinned: !note.pinned })}>
              {note.pinned ? <PinOff /> : <Pin />}
            </Button>
          ) : null}
          {mine && onEdit && (
            <Button size="icon-xs" variant="ghost" title="Edit" onClick={() => onEdit(note)}>
              <Pencil />
            </Button>
          )}
          {(mine || user.role === "admin") && (
            <Button
              size="icon-xs"
              variant="ghost"
              title="Delete"
              onClick={() => confirm("Delete this note?") && actions.remove(note.id)}
            >
              <Trash2 className="text-destructive" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
