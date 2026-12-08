// Shapes shared by server and browser (dates arrive as ISO strings in the browser).

export type StopKind = "anchor" | "visit" | "hotel" | "meal" | "fuel" | "rest" | "custom";
export type Priority = "primary" | "secondary";
export type Visibility = "private" | "crew" | "public";

export type StopDTO = {
  id: number;
  journeyId: number;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  placeId: string | null;
  kind: StopKind;
  enabled: boolean;
  priority: Priority;
  order: number;
  orderLocked: boolean;
  segment: number | null;
  dwellMin: number;
  fixedDepartAt: string | null;
  overnight: boolean;
  notes: string | null;
  source: "manual" | "ai";
  state: "suggested" | "accepted";
};

export type CarDTO = {
  id: number;
  name: string;
  fuel: "petrol" | "diesel" | "cng" | "ev";
  tankLitres: number;
  mileageKmpl: number;
  reservePct: number;
  fuelPricePerLitre: number;
};

export type TripDTO = {
  id: number;
  name: string;
  departureAt: string | null;
  status: "planning" | "live" | "done";
};

export type JourneyDTO = {
  id: number;
  name: string;
  order: number;
  departureAt: string | null;
};

export type NoteDTO = {
  id: number;
  authorId: number;
  authorName: string;
  authorColor: string;
  target: "stop" | "place" | "point" | "day" | "trip";
  stopId: number | null;
  placeId: string | null;
  placeName: string | null;
  lat: number | null;
  lng: number | null;
  day: number | null;
  body: string;
  visibility: Visibility;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
};

export type RegionDTO = {
  states: string[];
  bounds: { south: number; west: number; north: number; east: number };
};

export type TripBundle = {
  trip: TripDTO | null;
  car: CarDTO | null;
  journeys: JourneyDTO[];
  stops: StopDTO[];
  notes: NoteDTO[];
  region: RegionDTO;
  canUndo: boolean;
  canRedo: boolean;
};

export type PlanLeg = {
  fromId: number;
  toId: number;
  distanceMeters: number;
  durationSec: number;
  polyline: string;
};

export type PlanSegment = {
  index: number;
  fromAnchorId: number;
  toAnchorId: number;
  /** Primary stops visited in this segment, in order. */
  stopIds: number[];
  legs: PlanLeg[];
  distanceMeters: number;
  durationSec: number;
  optimized: boolean;
  source: "google" | "estimate";
};

export type Detour = {
  stopId: number;
  segment: number;
  afterId: number;
  beforeId: number;
  extraMeters: number;
  extraSec: number;
  polyline: string;
};

export type Plan = {
  ready: boolean;
  reason?: string;
  segments: PlanSegment[];
  detours: Detour[];
  /** Full visiting order of all routed stops, anchors included. */
  sequence: number[];
  totals: {
    distanceMeters: number;
    driveSec: number;
    dwellMin: number;
    stops: number;
    fuelLitres: number | null;
    fuelCost: number | null;
  };
  source: "google" | "estimate" | "mixed";
  warnings: string[];
};

export type JourneyPlan = Plan & { journeyId: number };

export type TripPlan = { journeys: JourneyPlan[] };
