"use client";

import { Ambulance, Copy, Phone, Share2, Shield, Siren, TrafficCone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { searchNear, currentPosition } from "./search";

const NUMBERS = [
  { n: "112", label: "Emergency (all services)", icon: Siren },
  { n: "108", label: "Ambulance", icon: Ambulance },
  { n: "1033", label: "NHAI highway helpline", icon: TrafficCone },
  { n: "100", label: "Police", icon: Shield },
];

/** Emergency numbers, your coordinates, and a one-tap share. Works offline except the search buttons. */
export function SosCard({ onSearched }: { onSearched?: () => void }) {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const locate = async () => {
    setErr(null);
    try {
      setPos(await currentPosition());
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const link = pos ? `https://www.google.com/maps/search/?api=1&query=${pos.lat.toFixed(6)},${pos.lng.toFixed(6)}` : null;
  const share = async () => {
    if (!link) return;
    const text = `I need help. My location: ${link}`;
    if (navigator.share) await navigator.share({ title: "My location", text }).catch(() => {});
    else {
      await navigator.clipboard.writeText(text);
      toast.success("Copied location");
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {NUMBERS.map(({ n, label, icon: Icon }) => (
          <a key={n} href={`tel:${n}`} className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 hover:bg-destructive/20">
            <Icon className="size-5 shrink-0 text-destructive" />
            <div className="min-w-0">
              <div className="font-mono text-lg font-bold leading-none">{n}</div>
              <div className="truncate text-[10px] text-muted-foreground">{label}</div>
            </div>
          </a>
        ))}
      </div>
      <div className="rounded-lg border border-border p-3">
        {pos ? (
          <>
            <div className="font-mono text-sm">
              {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={share}>
                <Share2 /> Share location
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(`${pos.lat.toFixed(6)}, ${pos.lng.toFixed(6)}`).then(() => toast.success("Copied"))}>
                <Copy /> Copy
              </Button>
              <Button size="sm" variant="outline" onClick={() => searchNear("hospital", pos, "near you", 20_000).then(onSearched)}>
                Hospitals
              </Button>
              <Button size="sm" variant="outline" onClick={() => searchNear("police", pos, "near you", 20_000).then(onSearched)}>
                Police
              </Button>
            </div>
          </>
        ) : (
          <Button size="sm" variant="outline" onClick={locate}>
            <Phone /> Get my coordinates
          </Button>
        )}
        {err && <p className="mt-1 text-xs text-destructive">{err}</p>}
      </div>
    </div>
  );
}
