"use client";

import { Loader2, MapPin, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/fetcher";
import type { PlaceSummary, Suggestion } from "@/lib/geo/types";
import { cn } from "@/lib/utils";

const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

export type PickResult = { place: PlaceSummary; allowed: boolean };

/** Resolve a typed "lat, lng" or a Google place id to a place (with region check). */
export async function resolveCoords(lat: number, lng: number): Promise<PickResult> {
  return api<PickResult>(`/api/geo/reverse?lat=${lat}&lng=${lng}`);
}

/**
 * Place autocomplete limited to the trip region. Also accepts "lat, lng".
 * Calls `onPick` with the resolved place.
 */
export function PlaceSearch({
  onPick,
  placeholder = "Search a place or paste lat, lng",
  className,
  autoFocus,
  inputRef,
}: {
  onPick: (r: PickResult) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const session = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    if (q.trim().length < 2 || COORDS.test(q)) return;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api<{ suggestions: Suggestion[]; enabled: boolean }>(
          `/api/geo/autocomplete?q=${encodeURIComponent(q)}&session=${session.current}`,
        );
        setItems(r.suggestions);
        setEnabled(r.enabled);
        setActive(0);
        setOpen(true);
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const searchable = q.trim().length >= 2 && !COORDS.test(q);
  const shown = searchable ? items : [];

  async function pick(s?: Suggestion) {
    try {
      setLoading(true);
      const m = q.match(COORDS);
      let r: PickResult;
      if (!s && m) r = await resolveCoords(Number(m[1]), Number(m[2]));
      else if (s) r = await api<PickResult>(`/api/geo/place/${encodeURIComponent(s.placeId)}?session=${session.current}`);
      else return;
      session.current = crypto.randomUUID(); // a selection ends the billing session
      setQ("");
      setItems([]);
      setOpen(false);
      onPick(r);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => shown.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, shown.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter") {
            e.preventDefault();
            void pick(shown[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        placeholder={placeholder}
        className="h-8 pl-8 pr-7 text-sm"
      />
      {loading && <Loader2 className="absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-primary" />}
      {open && searchable && (shown.length > 0 || !enabled) && (
        <ul className="hud absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto p-1">
          {!enabled && (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">
              Place search needs the Google server key. You can still paste coordinates.
            </li>
          )}
          {shown.map((s, i) => (
            <li key={s.placeId}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
                className={cn(
                  "flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm",
                  i === active ? "bg-accent" : "hover:bg-muted",
                )}
              >
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block truncate">{s.main}</span>
                  <span className="block truncate text-xs text-muted-foreground">{s.secondary}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
