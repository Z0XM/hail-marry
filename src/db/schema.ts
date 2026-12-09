import {
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const roleEnum = pgEnum("role", ["admin", "member"]);
export const sharingEnum = pgEnum("sharing", ["on", "paused", "fuzzed"]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  /** null for the admin account, whose password lives in ADMIN_PASSWORD. */
  passwordHash: text("password_hash"),
  role: roleEnum("role").notNull().default("member"),
  color: text("color").notNull().default("#FF6A00"),
  sharing: sharingEnum("sharing").notNull().default("on"),
  /** Bumped on password reset to invalidate existing sessions. */
  sessionVersion: integer("session_version").notNull().default(1),
  disabled: boolean("disabled").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastSeenAt: ts("last_seen_at"),
  /** sha256 of the background-tracking token (OwnTracks app); null = not set up. */
  trackingTokenHash: text("tracking_token_hash"),
});

/** Free-form app settings: ai_model, ai_effort, ai_daily_cap, … */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const fuelEnum = pgEnum("fuel", ["petrol", "diesel", "cng", "ev"]);

export const cars = pgTable("cars", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  fuel: fuelEnum("fuel").notNull().default("petrol"),
  tankLitres: doublePrecision("tank_litres").notNull().default(45),
  mileageKmpl: doublePrecision("mileage_kmpl").notNull().default(14),
  reservePct: integer("reserve_pct").notNull().default(20),
  fuelPricePerLitre: doublePrecision("fuel_price_per_litre").notNull().default(105),
});

export const tripStatusEnum = pgEnum("trip_status", ["planning", "live", "done"]);

export const trips = pgTable("trips", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  departureAt: ts("departure_at"),
  carId: integer("car_id").references(() => cars.id, { onDelete: "set null" }),
  status: tripStatusEnum("status").notNull().default("planning"),
  active: boolean("active").notNull().default(false),
  /** Cost panel inputs: food per person per day, buffer %, extra lines. */
  costExtras: jsonb("cost_extras"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/**
 * A trip is made of journeys driven one after another (e.g. "Going" Pune→Udaipur→Delhi,
 * "Return" Delhi→Pune). Each has its own start, main cities, end and stops.
 */
export const journeys = pgTable(
  "journeys",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    order: integer("order").notNull().default(0),
    /** null = sets off when the previous journey ends (timing engine, Phase 3). */
    departureAt: ts("departure_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("journeys_trip_idx").on(t.tripId)],
);

export const stopKindEnum = pgEnum("stop_kind", [
  "anchor",
  "visit",
  "hotel",
  "meal",
  "fuel",
  "rest",
  "custom",
]);
export const priorityEnum = pgEnum("priority", ["primary", "secondary"]);
export const stopSourceEnum = pgEnum("stop_source", ["manual", "ai"]);
export const stopStateEnum = pgEnum("stop_state", ["suggested", "accepted"]);

export const stops = pgTable(
  "stops",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    journeyId: integer("journey_id")
      .notNull()
      .references(() => journeys.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address"),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    placeId: text("place_id"),
    kind: stopKindEnum("kind").notNull().default("visit"),
    enabled: boolean("enabled").notNull().default(true),
    priority: priorityEnum("priority").notNull().default("primary"),
    /** Anchors are ordered by `order`; other stops get their segment from routing. */
    order: integer("order").notNull().default(0),
    /** User pinned the order manually; optimiser must not move it. */
    orderLocked: boolean("order_locked").notNull().default(false),
    /** Force this stop into the leg after anchor #segment (0-based). null = auto. */
    segment: integer("segment"),
    dwellMin: integer("dwell_min").notNull().default(60),
    fixedDepartAt: ts("fixed_depart_at"),
    overnight: boolean("overnight").notNull().default(false),
    /** Entry/ticket estimate per person (₹), used when no booking covers it. */
    costPerPerson: doublePrecision("cost_per_person"),
    notes: text("notes"),
    phone: text("phone"),
    website: text("website"),
    details: jsonb("details"),
    source: stopSourceEnum("source").notNull().default("manual"),
    state: stopStateEnum("state").notNull().default("accepted"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("stops_trip_idx").on(t.tripId), index("stops_journey_idx").on(t.journeyId)],
);

export const locations = pgTable(
  "locations",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    accuracy: doublePrecision("accuracy"),
    speed: doublePrecision("speed"),
    heading: doublePrecision("heading"),
    battery: doublePrecision("battery"),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
  },
  (t) => [index("locations_user_time_idx").on(t.userId, t.recordedAt)],
);

/** Server-side cache for Google / weather responses. */
export const geoCache = pgTable(
  "geo_cache",
  {
    key: text("key").primaryKey(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
  },
  (t) => [index("geo_cache_expires_idx").on(t.expiresAt)],
);

/** Calls per external SKU per day, to watch free-tier limits. */
export const apiUsage = pgTable(
  "api_usage",
  {
    day: text("day").notNull(),
    sku: text("sku").notNull(),
    calls: integer("calls").notNull().default(0),
    cacheHits: integer("cache_hits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.sku] })],
);

/** Audit log + undo stack for trip edits (by humans or the AI). */
export const changes = pgTable(
  "changes",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    viaAi: boolean("via_ai").notNull().default(false),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    undone: boolean("undone").notNull().default(false),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("changes_trip_idx").on(t.tripId, t.at)],
);

export const aiUsage = pgTable(
  "ai_usage",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    costMicroUsd: integer("cost_micro_usd").notNull().default(0),
  },
  (t) => [uniqueIndex("ai_usage_user_day_model").on(t.userId, t.day, t.model)],
);

export const noteTargetEnum = pgEnum("note_target", ["stop", "place", "point", "day", "trip"]);
export const visibilityEnum = pgEnum("visibility", ["private", "crew", "public"]);

/** Notes written by crew members on stops, places, map points, days or the whole trip. */
export const userNotes = pgTable(
  "user_notes",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    target: noteTargetEnum("target").notNull(),
    /** Kept (set null) if the stop is deleted — the note survives as a point note via lat/lng. */
    stopId: integer("stop_id").references(() => stops.id, { onDelete: "set null" }),
    placeId: text("place_id"),
    placeName: text("place_name"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    day: integer("day"),
    body: text("body").notNull(),
    visibility: visibilityEnum("visibility").notNull().default("crew"),
    pinned: boolean("pinned").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("user_notes_trip_idx").on(t.tripId)],
);

/**
 * People on the trip: a user account (synced automatically) or a name-only guest.
 * `absentLegs` lists legs they are NOT on, each keyed by the id of the anchor the leg starts at,
 * so new legs default to "present" and edits to stops in between never lose the ticks.
 */
export const travellers = pgTable(
  "travellers",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    onTrip: boolean("on_trip").notNull().default(true),
    absentLegs: jsonb("absent_legs").$type<number[]>().notNull().default([]),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("travellers_trip_idx").on(t.tripId), uniqueIndex("travellers_trip_user").on(t.tripId, t.userId)],
);

export const bookingTypeEnum = pgEnum("booking_type", ["hotel", "ticket", "activity", "restaurant", "transport", "other"]);
export const paymentStatusEnum = pgEnum("payment_status", ["unpaid", "paid", "pay_at_venue", "partial"]);
export const costBasisEnum = pgEnum("cost_basis", ["total", "per_person"]);

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    stopId: integer("stop_id").references(() => stops.id, { onDelete: "set null" }),
    type: bookingTypeEnum("type").notNull().default("other"),
    title: text("title").notNull(),
    provider: text("provider"),
    confirmationNo: text("confirmation_no"),
    /** Hotel: check-in. Ticket/activity: slot start. */
    startsAt: ts("starts_at"),
    /** Hotel: check-out. Ticket/activity: slot end. */
    endsAt: ts("ends_at"),
    address: text("address"),
    phone: text("phone"),
    cost: doublePrecision("cost"),
    costBasis: costBasisEnum("cost_basis").notNull().default("total"),
    paymentStatus: paymentStatusEnum("payment_status").notNull().default("unpaid"),
    paidAmount: doublePrecision("paid_amount"),
    /** Traveller ids; null = whoever is on that leg. */
    guests: jsonb("guests").$type<number[] | null>(),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("bookings_trip_idx").on(t.tripId)],
);

/** Booking attachments (PDF / screenshots), kept in Postgres — small files, one less volume to back up. */
export const bookingFiles = pgTable(
  "booking_files",
  {
    id: serial("id").primaryKey(),
    bookingId: integer("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("booking_files_booking_idx").on(t.bookingId)],
);

export type User = typeof users.$inferSelect;
export type Traveller = typeof travellers.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type UserNote = typeof userNotes.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type Stop = typeof stops.$inferSelect;
export type Journey = typeof journeys.$inferSelect;
export type Car = typeof cars.$inferSelect;

/** AI-generated practical notes per place (§5.7), shared across trips. Keyed by Google place ID or "ll:<lat>,<lng>". */
export const placeNotes = pgTable("place_notes", {
  placeKey: text("place_key").primaryKey(),
  name: text("name").notNull(),
  data: jsonb("data").notNull(),
  model: text("model").notNull(),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type PlaceNote = typeof placeNotes.$inferSelect;

export const expenseCategoryEnum = pgEnum("expense_category", ["fuel", "food", "stay", "tickets", "tolls", "parking", "shopping", "other"]);

/** Money actually spent, for settle-up. Split among `splitAmong` travellers (default: everyone on that leg). */
export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  paidBy: integer("paid_by").references(() => travellers.id, { onDelete: "set null" }),
  amount: doublePrecision("amount").notNull(),
  label: text("label").notNull(),
  category: expenseCategoryEnum("category").notNull().default("other"),
  /** Leg it belongs to (start anchor id) — decides who shares it by default. */
  legAnchorId: integer("leg_anchor_id"),
  splitAmong: jsonb("split_among").$type<number[]>(),
  spentAt: ts("spent_at").notNull().defaultNow(),
  /** Set when the expense came from a fuel-log entry. */
  fuelLogId: integer("fuel_log_id"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export type Expense = typeof expenses.$inferSelect;

/** Refuels: litres + odometer give the car's real mileage. */
export const fuelLogs = pgTable("fuel_logs", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  litres: doublePrecision("litres").notNull(),
  amount: doublePrecision("amount"),
  odometerKm: doublePrecision("odometer_km"),
  fullTank: boolean("full_tank").notNull().default(true),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  station: text("station"),
  paidBy: integer("paid_by").references(() => travellers.id, { onDelete: "set null" }),
  filledAt: ts("filled_at").notNull().defaultNow(),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export type FuelLog = typeof fuelLogs.$inferSelect;

export const checklistEnum = pgEnum("checklist", ["packing", "documents", "car"]);

export const checklistItems = pgTable("checklist_items", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  list: checklistEnum("list").notNull(),
  text: text("text").notNull(),
  done: boolean("done").notNull().default(false),
  /** Traveller responsible, if any. */
  assignee: integer("assignee").references(() => travellers.id, { onDelete: "set null" }),
  doneBy: integer("done_by").references(() => users.id, { onDelete: "set null" }),
  order: integer("order").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});
export type ChecklistItem = typeof checklistItems.$inferSelect;

/** Photos attached to a stop. */
export const stopPhotos = pgTable("stop_photos", {
  id: serial("id").primaryKey(),
  stopId: integer("stop_id")
    .notNull()
    .references(() => stops.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: integer("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Co-pilot conversations, per person (shown in the chat's history list). */
export const aiChats = pgTable(
  "ai_chats",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** The chat as the dock shows it: text plus tool labels, place results and proposal cards. */
    messages: jsonb("messages").notNull().default([]),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("ai_chats_user_idx").on(t.userId, t.updatedAt)],
);
export type AiChat = typeof aiChats.$inferSelect;

/**
 * Alternative plans for one journey. The places (stops) are shared by every plan; what differs is
 * which are on, their order, stay and leave times, and when the journey sets off.
 * The default plan's values live in the stops/journeys rows themselves (so Live, exports and the
 * co-pilot follow it); a backup plan keeps its own values in `settings` and is laid over the rows
 * for whoever is viewing it. Switching the default swaps the two.
 */
export const journeyPlans = pgTable(
  "journey_plans",
  {
    id: serial("id").primaryKey(),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    journeyId: integer("journey_id")
      .notNull()
      .references(() => journeys.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    order: integer("order").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    /** Backup plans only: { departureAt?, stops: { [stopId]: per-plan fields } }. Empty for the default. */
    settings: jsonb("settings").notNull().default({ stops: {} }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("journey_plans_journey_idx").on(t.journeyId)],
);
export type JourneyPlanRow = typeof journeyPlans.$inferSelect;
