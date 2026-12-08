"use client";

import { WifiOff } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Registers the service worker (production only) and shows a bar while offline. */
export function Pwa() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  if (online) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-50 flex justify-center pt-[max(0.25rem,env(safe-area-inset-top))]">
      <div className="flex items-center gap-1.5 rounded-full bg-warning px-3 py-1 text-xs font-medium text-background shadow">
        <WifiOff className="size-3.5" /> Offline — showing the last saved trip
      </div>
    </div>
  );
}
