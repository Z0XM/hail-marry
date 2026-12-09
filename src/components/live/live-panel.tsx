"use client";

import { BatteryCharging, BatteryLow, BatteryMedium, LocateFixed, Radio } from "lucide-react";
import { useNow } from "@/components/trip/itinerary-view";
import { useUI } from "@/components/trip/store";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BackgroundTracking } from "./background-tracking";
import { initials } from "./live-layers";
import { setDeviceChoice } from "./location-sharer";
import { STATUS_DOT, STATUS_LABEL } from "./mission-bar";

const ORDER = { driving: 0, at_stop: 1, stopped: 2, offline: 3, paused: 4, never: 5 };

/** Who's where: the crew list, tap to find someone on the map. */
export function LivePanel({ user }: { user: PublicUser | null }) {
  const live = useUI((s) => s.live);
  const sharer = useUI((s) => s.sharer);
  const select = useUI((s) => s.select);
  const flyTo = useUI((s) => s.flyTo);
  const setMobilePanelOpen = useUI((s) => s.setMobilePanelOpen);
  useNow(30_000); // refresh "x min ago"
  const members = [...(live?.members ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));

  return (
    <div className="flex-1 overflow-y-auto p-2">
      {user && (sharer.state === "off" || sharer.state === "ask") && (
        <div className="mb-2 flex items-center gap-2 rounded-md border border-primary/40 bg-primary/5 p-2 text-xs">
          <LocateFixed className="size-4 shrink-0 text-primary" />
          <span className="flex-1">You&apos;re not sharing from this device.</span>
          <Button size="sm" onClick={() => setDeviceChoice(user.id, "on")}>
            Share
          </Button>
        </div>
      )}
      {user && (sharer.state === "on" || sharer.state === "starting") && (
        <div className="mb-2 flex items-center gap-2 rounded-md border border-success/40 bg-success/5 p-2 text-xs">
          <span className="relative flex size-2.5 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-success" />
          </span>
          <span className="flex-1">
            {sharer.state === "starting" ? "Starting location sharing…" : "You’re sharing your live location from this device."}
            {sharer.lastSentAt ? <span className="text-muted-foreground"> Last sent {timeAgo(new Date(sharer.lastSentAt))}.</span> : null}
          </span>
        </div>
      )}
      {user && sharer.state === "paused" && (
        <p className="mb-2 rounded-md border border-border p-2 text-xs text-muted-foreground">Sharing is paused — others see you as paused. Resume from your name menu.</p>
      )}
      {user && <BackgroundTracking user={user} />}
      {user && sharer.state === "denied" && (
        <p className="mb-2 rounded-md border border-warning/40 p-2 text-xs text-warning">Location is blocked for this site — allow it in your browser&apos;s site settings.</p>
      )}
      {!members.length && (
        <div className="flex flex-col items-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <Radio className="size-5 text-primary" /> Nobody is sharing their location yet.
        </div>
      )}
      <ul className="space-y-1">
        {members.map((m) => (
          <li key={m.userId}>
            <button
              onClick={() => {
                select({ kind: "member", userId: m.userId });
                if (m.lat != null && m.lng != null) {
                  flyTo({ lat: m.lat, lng: m.lng, zoom: 13 });
                  setMobilePanelOpen(false);
                }
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted/40"
            >
              <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold text-background" style={{ background: m.color }}>
                {initials(m.name)}
                <span className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-card", STATUS_DOT[m.status])} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{m.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {(m.status === "driving" || m.status === "stopped" || m.status === "at_stop") && <span className="text-success">● Live · </span>}
                  {m.status === "at_stop" && m.placeName ? `At ${m.placeName}` : STATUS_LABEL[m.status]}
                  {m.at ? ` · updated ${timeAgo(new Date(m.at))}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right font-mono text-[11px] text-muted-foreground">
                {m.status === "driving" && m.speed != null && <span className="block text-foreground">{Math.round(m.speed * 3.6)} km/h</span>}
                {m.battery != null && (
                  <span className={cn("inline-flex items-center gap-0.5", m.battery < 0.2 && !m.charging && "text-warning")} title="Phone battery">
                    {m.charging ? <BatteryCharging className="size-3" /> : m.battery < 0.2 ? <BatteryLow className="size-3" /> : <BatteryMedium className="size-3" />}
                    {Math.round(m.battery * 100)}%
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
