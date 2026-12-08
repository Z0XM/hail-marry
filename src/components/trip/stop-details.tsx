"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Camera, Globe, Pencil, Phone, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { PublicUser } from "@/lib/auth/session";
import { api } from "@/lib/fetcher";
import type { StopDTO, TripBundle } from "@/lib/trip/types";
import { NoteBody } from "./note-body";
import { useTripActions } from "./use-trip";

/** The stop's own notes, phone, website and crew photos. */
export function StopDetails({ stop, bundle, user }: { stop: StopDTO; bundle: TripBundle; user: PublicUser | null }) {
  const actions = useTripActions();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ notes: stop.notes ?? "", phone: stop.phone ?? "", website: stop.website ?? "" });
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const photos = bundle.photos.filter((p) => p.stopId === stop.id);

  const save = async () => {
    const website = f.website.trim() && !/^https?:\/\//.test(f.website.trim()) ? `https://${f.website.trim()}` : f.website.trim();
    try {
      await actions.updateStop(stop.id, { notes: f.notes.trim() || null, phone: f.phone.trim() || null, website: website || null }, `Saved details of ${stop.name}`);
      setEditing(false);
    } catch {
      // toast shown
    }
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.set("file", file);
        const res = await fetch(`/api/trip/stops/${stop.id}/photos`, { method: "POST", body: fd });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Upload failed");
      }
      qc.invalidateQueries({ queryKey: ["trip"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (editing) {
    return (
      <div className="space-y-2 rounded-md border border-border p-2.5">
        <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Notes for the crew (what to see, where to park, who to call…)" rows={3} maxLength={2000} />
        <div className="grid grid-cols-2 gap-1.5">
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="Phone" inputMode="tel" maxLength={40} />
          <Input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="Website" maxLength={500} />
        </div>
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={save}>
            Save
          </Button>
        </div>
      </div>
    );
  }

  const has = stop.notes || stop.phone || stop.website || photos.length;
  if (!has && !user) return null;
  return (
    <div className="space-y-1.5">
      {stop.notes && <NoteBody body={stop.notes} className="space-y-0.5 text-xs" />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {stop.phone && (
          <a href={`tel:${stop.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 text-primary">
            <Phone className="size-3" /> {stop.phone}
          </a>
        )}
        {stop.website && (
          <a href={stop.website} target="_blank" rel="noreferrer" className="inline-flex max-w-48 items-center gap-1 truncate text-primary">
            <Globe className="size-3 shrink-0" /> {stop.website.replace(/^https?:\/\/(www\.)?/, "")}
          </a>
        )}
        {user && (
          <>
            <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              <Pencil className="size-3" /> {has ? "Edit details" : "Add notes, phone"}
            </button>
            <button onClick={() => fileRef.current?.click()} disabled={uploading} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              <Camera className="size-3" /> {uploading ? "Uploading…" : "Add photo"}
            </button>
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
          </>
        )}
      </div>
      {photos.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {photos.map((p) => (
            <div key={p.id} className="group relative shrink-0">
              <a href={`/api/photos/${p.id}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/photos/${p.id}`} alt={p.name} className="size-16 rounded-md border border-border object-cover" loading="lazy" />
              </a>
              {user && (
                <button
                  onClick={() => api(`/api/photos/${p.id}`, { method: "DELETE" }).then(() => qc.invalidateQueries({ queryKey: ["trip"] }), (e: Error) => toast.error(e.message))}
                  className="absolute -right-1 -top-1 hidden size-5 place-items-center rounded-full bg-background text-muted-foreground shadow group-hover:grid max-md:grid"
                  aria-label="Delete photo"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
