import type { JourneyPlanDTO, PlanView } from "./plan-variants";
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
  costPerPerson: number | null;
  notes: string | null;
  phone: string | null;
  website: string | null;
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

export type CostExtras = {
  foodPerPersonPerDay: number;
  bufferPct: number;
  lines: { label: string; amount: number; perPerson: boolean }[];
};

export type TripDTO = {
  id: number;
  name: string;
  departureAt: string | null;
  status: "planning" | "live" | "done";
  costExtras: CostExtras;
};

export type TravellerDTO = {
  id: number;
  userId: number | null;
  name: string;
  color: string;
  onTrip: boolean;
  /** Legs this person is NOT on, keyed by the leg's starting anchor id. */
  absentLegs: number[];
};

export type BookingType = "hotel" | "ticket" | "activity" | "restaurant" | "transport" | "other";
export type PaymentStatus = "unpaid" | "paid" | "pay_at_venue" | "partial";

export type BookingFileDTO = { id: number; name: string; mime: string; size: number };

export type BookingDTO = {
  id: number;
  stopId: number | null;
  type: BookingType;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  /** Public visitors get only type, stop and dates; everything below is null for them. */
  masked: boolean;
  provider: string | null;
  confirmationNo: string | null;
  address: string | null;
  phone: string | null;
  cost: number | null;
  costBasis: "total" | "per_person";
  paymentStatus: PaymentStatus;
  paidAmount: number | null;
  guests: number[] | null;
  notes: string | null;
  files: BookingFileDTO[];
};

export type TimingSettings = {
  /** "HH:MM" IST — when the crew sets off after a night's rest. */
  dayStart: string;
  nightStart: string;
  nightEnd: string;
  maxDriveHours: number;
  minSleepHours: number;
  trafficAware: boolean;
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
  /** Alternative plans per journey (none = the journey has just its one plan). */
  plans: JourneyPlanDTO[];
  /** journeyId → backup plan this viewer is looking at; `stops`/`journeys` already show it. */
  planView: PlanView;
  notes: NoteDTO[];
  bookings: BookingDTO[];
  /** Crew only (empty for public visitors). */
  travellers: TravellerDTO[];
  timing: TimingSettings;
  region: RegionDTO;
  /** Crew only. */
  expenses: ExpenseDTO[];
  fuelLogs: FuelLogDTO[];
  checklists: ChecklistItemDTO[];
  photos: StopPhotoDTO[];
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
  /** Durations use predicted traffic at the scheduled departure. */
  traffic?: boolean;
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

export type ExpenseCategory = "fuel" | "food" | "stay" | "tickets" | "tolls" | "parking" | "shopping" | "other";
export type ExpenseDTO = {
  id: number;
  paidBy: number | null;
  amount: number;
  label: string;
  category: ExpenseCategory;
  legAnchorId: number | null;
  splitAmong: number[] | null;
  spentAt: string;
  fuelLogId: number | null;
};
export type FuelLogDTO = {
  id: number;
  litres: number;
  amount: number | null;
  odometerKm: number | null;
  fullTank: boolean;
  lat: number | null;
  lng: number | null;
  station: string | null;
  paidBy: number | null;
  filledAt: string;
};
export type ChecklistKind = "packing" | "documents" | "car";
export type ChecklistItemDTO = { id: number; list: ChecklistKind; text: string; done: boolean; assignee: number | null; order: number };
export type StopPhotoDTO = { id: number; stopId: number; name: string; size: number };
