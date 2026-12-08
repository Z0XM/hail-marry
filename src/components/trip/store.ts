"use client";

import { create } from "zustand";
import type { PlaceSummary } from "@/lib/geo/types";
import type { BookingType } from "@/lib/trip/types";

export type Selection =
  | { kind: "place"; place: PlaceSummary; allowed: boolean; loading?: boolean }
  | { kind: "stop"; stopId: number }
  | { kind: "note"; noteId: number }
  /** A point clicked on the route: when the crew passes it. */
  | { kind: "road"; lat: number; lng: number; journeyId: number; fromId: number; toId: number; fraction: number }
  | null;

export type Panel = "stops" | "plan" | "bookings" | "costs" | "notes" | "log";

export type BookingDraft = { id?: number; stopId?: number | null; type?: BookingType };

type Camera = { lat: number; lng: number; zoom?: number } | { fit: { lat: number; lng: number }[] };

/** "all" or a single journey id. */
export type View = "all" | number;

type UI = {
  /** Map, or the itinerary (days × hours) in place of the map. */
  mode: "map" | "itinerary";
  setMode: (m: "map" | "itinerary") => void;
  view: View;
  setView: (v: View) => void;
  selection: Selection;
  select: (s: Selection) => void;
  panel: Panel;
  setPanel: (p: Panel) => void;
  layers: { notes: boolean; detours: boolean; days: boolean };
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

export const useUI = create<UI>((set) => ({
  mode: "map",
  setMode: (mode) => set({ mode }),
  view: "all",
  setView: (view) => set({ view }),
  selection: null,
  select: (selection) => set({ selection }),
  panel: "stops",
  setPanel: (panel) => set({ panel }),
  layers: { notes: true, detours: true, days: false },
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
}));
