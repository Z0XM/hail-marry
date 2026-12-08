"use client";

import { toast } from "sonner";
import { useUI } from "@/components/trip/store";
import { api } from "@/lib/fetcher";
import { NEARBY, type NearbyKind, type NearbyPlace } from "@/lib/geo/nearby-types";
import type { LatLng } from "@/lib/geo/types";

type Res = { enabled: boolean; places: NearbyPlace[] };

function done(kind: NearbyKind, where: string, r: Res) {
  const set = useUI.getState().setNearby;
  if (!r.enabled) {
    set(null);
    toast.error("Nearby search needs the Google server key");
    return;
  }
  set({ kind, where, results: r.places });
  if (!r.places.length) toast(`No ${NEARBY[kind].label.toLowerCase()} found ${where}`);
  else {
    const pts = r.places.map((p) => ({ lat: p.lat, lng: p.lng }));
    useUI.getState().flyTo(pts.length === 1 ? { ...pts[0], zoom: 14 } : { fit: pts });
  }
}

export async function searchNear(kind: NearbyKind, at: LatLng, where: string, radius = 5000) {
  useUI.getState().setNearby({ kind, where, results: [], loading: true });
  try {
    const q = new URLSearchParams({ kind, lat: String(at.lat), lng: String(at.lng), radius: String(radius) });
    done(kind, where, await api<Res>(`/api/geo/nearby?${q}`));
  } catch (e) {
    useUI.getState().setNearby(null);
    toast.error((e as Error).message);
  }
}

export async function searchAlongRoad(kind: NearbyKind, polyline: string, where: string) {
  useUI.getState().setNearby({ kind, where, results: [], loading: true });
  try {
    done(kind, where, await api<Res>("/api/geo/along", { method: "POST", json: { kind, polyline } }));
  } catch (e) {
    useUI.getState().setNearby(null);
    toast.error((e as Error).message);
  }
}

/** One-shot GPS fix for "near me". */
export function currentPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location isn't available on this device"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? "Location permission denied" : "Couldn't get your location")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}
