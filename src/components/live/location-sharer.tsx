"use client";

import { LocateFixed, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/trip/store";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { haversineMeters } from "@/lib/geo/polyline";

const MIN_GAP_MS = 15_000;
const HEARTBEAT_MS = 45_000;
const BIG_MOVE_M = 100;

type BatteryManager = { level: number; charging: boolean };
type Fix = { lat: number; lng: number; accuracy: number; speed: number | null; heading: number | null; at: number };

const key = (userId: number) => `hm-share-${userId}`;

/** This device's choice: "on" | "off" | null (not asked yet). */
export function getDeviceChoice(userId: number) {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(key(userId)) as "on" | "off" | null;
}

export function setDeviceChoice(userId: number, v: "on" | "off") {
  localStorage.setItem(key(userId), v);
  window.dispatchEvent(new Event("hm-share-change"));
}

/**
 * Sends this phone's position while the app is open: every 15 s when moving, at once on a big move,
 * and a heartbeat every 45 s so the crew sees "online". Browsers pause this when the screen locks.
 */
export function LocationSharer({ user }: { user: PublicUser }) {
  const sharer = useUI((s) => s.sharer);
  const setSharer = useUI((s) => s.setSharer);
  const last = useRef<{ sent: Fix | null; fix: Fix | null; inflight: boolean }>({ sent: null, fix: null, inflight: false });

  // Decide initial state from this device's stored choice and the account's sharing mode.
  useEffect(() => {
    const sync = () => {
      const choice = getDeviceChoice(user.id);
      if (user.sharing === "paused") setSharer({ state: "paused" });
      else if (!("geolocation" in navigator)) setSharer({ state: "unavailable" });
      else if (choice === "on") setSharer({ state: "starting" });
      else if (choice === "off") setSharer({ state: "off" });
      else setSharer({ state: "ask" });
    };
    sync();
    window.addEventListener("hm-share-change", sync);
    return () => window.removeEventListener("hm-share-change", sync);
  }, [user.id, user.sharing, setSharer]);

  const active = sharer.state === "starting" || sharer.state === "on";

  useEffect(() => {
    if (!active) return;
    let battery: BatteryManager | null = null;
    (navigator as Navigator & { getBattery?: () => Promise<BatteryManager> }).getBattery?.().then((b) => (battery = b), () => {});

    const send = async (fix: Fix, heartbeat = false) => {
      const st = last.current;
      if (st.inflight) return;
      st.inflight = true;
      try {
        const res = await fetch("/api/live/location", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            lat: fix.lat,
            lng: fix.lng,
            accuracy: fix.accuracy,
            // A heartbeat re-sends an old fix: don't claim we're still moving.
            speed: heartbeat && Date.now() - fix.at > 60_000 ? 0 : fix.speed,
            heading: fix.heading,
            battery: battery?.level ?? null,
            charging: battery?.charging ?? null,
            at: heartbeat ? Date.now() : fix.at,
          }),
        });
        const r = await res.json().catch(() => ({}));
        if (r.paused) setSharer({ state: "paused" });
        else if (res.ok) {
          st.sent = fix;
          setSharer({ state: "on", lastSentAt: Date.now() });
        }
      } catch {
        // offline: try again on the next fix / heartbeat
      } finally {
        st.inflight = false;
      }
    };

    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        const fix: Fix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speed: pos.coords.speed != null && !Number.isNaN(pos.coords.speed) ? pos.coords.speed : null,
          heading: pos.coords.heading != null && !Number.isNaN(pos.coords.heading) ? pos.coords.heading : null,
          at: pos.timestamp,
        };
        last.current.fix = fix;
        const sent = last.current.sent;
        const gap = sent ? fix.at - sent.at : Infinity;
        if (gap >= MIN_GAP_MS || (gap >= 5_000 && sent && haversineMeters(sent, fix) > BIG_MOVE_M)) void send(fix);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setSharer({ state: "denied" });
          toast.error("Location permission is blocked for this site. Allow it in the browser settings to share.");
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    const beat = setInterval(() => {
      const f = last.current.fix;
      if (f && document.visibilityState === "visible") void send(f, true);
    }, HEARTBEAT_MS);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(beat);
    };
  }, [active, setSharer]);

  if (sharer.state !== "ask") return null;
  return (
    <div className="hud pointer-events-auto absolute bottom-20 left-1/2 z-30 w-[min(22rem,calc(100%-1.5rem))] -translate-x-1/2 p-3 md:bottom-24">
      <button className="absolute right-2 top-2 text-muted-foreground hover:text-foreground" onClick={() => setDeviceChoice(user.id, "off")} aria-label="Not now">
        <X className="size-4" />
      </button>
      <div className="flex items-start gap-3 pr-5">
        <LocateFixed className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="space-y-2">
          <div className="text-sm font-medium">Share your live location?</div>
          <p className="text-xs text-muted-foreground">
            The crew sees you on the map while this app is open on this phone. You can pause it, or blur it for public visitors, from your name menu.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setDeviceChoice(user.id, "on")}>
              Share
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeviceChoice(user.id, "off")}>
              Not now
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
