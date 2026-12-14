"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { PlaceSummary } from "@/lib/geo/types";
import type { LiveSnapshot } from "@/lib/live/types";
import type { NearbyKind, NearbyPlace } from "@/lib/geo/nearby-types";
import type { BookingType } from "@/lib/trip/types";

export type Selection =
  | { kind: "place"; place: PlaceSummary; allowed: boolean; loading?: boolean }
  | { kind: "stop"; stopId: number }
  | { kind: "note"; noteId: number }
  | { kind: "member"; userId: number }
  /** A point clicked on the route: when the crew passes it. */
  | { kind: "road"; lat: number; lng: number; journeyId: number; fromId: number; toId: number; fraction: number }
  | null;

export type Panel = "live" | "stops" | "plan" | "tools" | "bookings" | "costs" | "notes" | "log" | "lists" | "ai";

export type BookingDraft = { id?: number; stopId?: number | null; type?: BookingType };

type Camera = { lat: number; lng: number; zoom?: number } | { fit: { lat: number; lng: number }[] };

/** "all" or a single journey id. */
export type View = "all" | number;

export type SharerState = "off" | "ask" | "starting" | "on" | "denied" | "unavailable" | "paused";

type UI = {
  live: LiveSnapshot | null;
  setLive: (l: LiveSnapshot) => void;
  /** This device's location sharing. */
  sharer: { state: SharerState; lastSentAt: number | null };
  setSharer: (s: Partial<UI["sharer"]>) => void;
  /** Member whose recent trail is drawn on the map. */
  trailUserId: number | null;
  setTrailUserId: (id: number | null) => void;
  /** Map, or the itinerary (days × hours) in place of the map. */
  mode: "map" | "itinerary";
  setMode: (m: "map" | "itinerary") => void;
  view: View;
  setView: (v: View) => void;
  selection: Selection;
  select: (s: Selection) => void;
  panel: Panel;
  setPanel: (p: Panel) => void;
  layers: { notes: boolean; detours: boolean; days: boolean; daypart: boolean; traffic: boolean; fuel: boolean };
  /** Results of the last nearby / along-route search, shown as map markers. */
  nearby: NearbySearch | null;
  setNearby: (n: NearbySearch | null) => void;
  driveMode: boolean;
  setDriveMode: (on: boolean) => void;
  /** Places the co-pilot found, drawn as AI markers. */
  aiPlaces: { title: string; places: AiPlace[] } | null;
  setAiPlaces: (p: { title: string; places: AiPlace[] } | null) => void;
  aiOpen: boolean;
  /** Mission bar (countdown / progress / who's sharing) collapsed to a small chip. */
  missionHidden: boolean;
  setMissionHidden: (h: boolean) => void;
  setAiOpen: (o: boolean) => void;
  /** Time scrubber: the moment shown by the ghost car, or null when off. */
  scrub: number | null;
  setScrub: (t: number | null) => void;
  briefingOpen: boolean;
  setBriefingOpen: (o: boolean) => void;
  sosOpen: boolean;
  setSosOpen: (o: boolean) => void;
  /** Booking editor: null = closed. */
  bookingDraft: BookingDraft | null;
  setBookingDraft: (d: BookingDraft | null) => void;
  toggleLayer: (l: keyof UI["layers"]) => void;
  setupOpen: boolean;
  setSetupOpen: (o: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (o: boolean) => void;
  mobilePanelOpen: boolean;
  setMobilePanelOpen: (o: boolean) => void;
  /** Note composer: prefilled target, or null when closed. */
  noteDraft: NoteDraft | null;
  setNoteDraft: (d: NoteDraft | null) => void;
  camera: { req: Camera; seq: number } | null;
  flyTo: (c: Camera) => void;
};

export type AiPlace = { placeId: string | null; name: string; lat: number; lng: number; address: string | null; rating: number | null };

export type NearbySearch = { kind: NearbyKind; where: string; results: NearbyPlace[]; loading?: boolean };

export type NoteDraft = {
  target: "stop" | "place" | "point" | "day" | "trip";
  stopId?: number;
  placeId?: string | null;
  placeName?: string | null;
  lat?: number;
  lng?: number;
  day?: number;
  label: string;
};

export const useUI = create<UI>()(
  persist(
    (set) => ({
      live: null,
      setLive: (live) => set({ live }),
      sharer: { state: "off", lastSentAt: null },
      setSharer: (p) => set((s) => ({ sharer: { ...s.sharer, ...p } })),
      trailUserId: null,
      setTrailUserId: (trailUserId) => set({ trailUserId }),
      mode: "map",
      setMode: (mode) => set({ mode }),
      view: "all",
      setView: (view) => set({ view }),
      selection: null,
      select: (selection) => set({ selection }),
      panel: "stops",
      setPanel: (panel) => set({ panel }),
      layers: { notes: true, detours: true, days: false, daypart: false, traffic: false, fuel: true },
      nearby: null,
      setNearby: (nearby) => set({ nearby }),
      driveMode: false,
      setDriveMode: (driveMode) => set({ driveMode }),
      aiPlaces: null,
      setAiPlaces: (aiPlaces) => set({ aiPlaces }),
      aiOpen: false,
      missionHidden: false,
      setMissionHidden: (missionHidden) => set({ missionHidden }),
      setAiOpen: (aiOpen) => set({ aiOpen }),
      scrub: null,
      setScrub: (scrub) => set({ scrub }),
      briefingOpen: false,
      setBriefingOpen: (briefingOpen) => set({ briefingOpen }),
      sosOpen: false,
      setSosOpen: (sosOpen) => set({ sosOpen }),
      bookingDraft: null,
      setBookingDraft: (bookingDraft) => set({ bookingDraft }),
      toggleLayer: (l) => set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),
      setupOpen: false,
      setSetupOpen: (setupOpen) => set({ setupOpen }),
      paletteOpen: false,
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      mobilePanelOpen: false,
      setMobilePanelOpen: (mobilePanelOpen) => set({ mobilePanelOpen }),
      noteDraft: null,
      setNoteDraft: (noteDraft) => set({ noteDraft }),
      camera: null,
      flyTo: (req) => set((s) => ({ camera: { req, seq: (s.camera?.seq ?? 0) + 1 } })),
    }),
    {
      // Where you were: map/itinerary, Going/Return/All, side-panel tab and map layers survive a reload.
      name: "hm-ui",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ mode: s.mode, view: s.view, panel: s.panel, layers: s.layers, missionHidden: s.missionHidden }),
      merge: (saved, current) => {
        const p = (saved ?? {}) as Partial<UI>;
        return { ...current, ...p, layers: { ...current.layers, ...(p.layers ?? {}) } };
      },
      // Restored after the first render (AppShell), so server and client HTML match.
      skipHydration: true,
    },
  ),
);
