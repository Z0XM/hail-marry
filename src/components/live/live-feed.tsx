"use client";

import { useEffect } from "react";
import { useUI } from "@/components/trip/store";
import { api } from "@/lib/fetcher";
import type { LiveSnapshot } from "@/lib/live/types";

/** Keeps live positions in the store: server-sent events, falling back to polling. */
export function LiveFeed() {
  const setLive = useUI((s) => s.setLive);
  useEffect(() => {
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let failures = 0;
    const fetchOnce = () => api<LiveSnapshot>("/api/live").then(setLive, () => {});
    const startPolling = () => {
      if (poll) return;
      void fetchOnce();
      poll = setInterval(fetchOnce, 30_000);
    };
    const connect = () => {
      es = new EventSource("/api/live/stream");
      es.onmessage = (e) => {
        failures = 0;
        try {
          setLive(JSON.parse(e.data));
        } catch {}
      };
      es.onerror = () => {
        // EventSource reconnects by itself; after repeated failures (proxy buffering, etc.) poll instead.
        if (++failures >= 4) {
          es?.close();
          es = null;
          startPolling();
        }
      };
    };
    connect();
    const onVisible = () => document.visibilityState === "visible" && void fetchOnce();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      es?.close();
      if (poll) clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [setLive]);
  return null;
}
