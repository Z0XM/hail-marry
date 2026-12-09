# Hail Marry — Project Plan

A self-hosted, map-first web app to plan, run and live-track a road trip (first use: Pune → Udaipur → Delhi → Pune), with a built-in AI co-pilot.

- **URL:** https://trip.z0xm.com
- **Hosting:** Hostinger VM (4 GB RAM), deployed with Dokploy
- **Status:** All phases (1–7) built and deployed: planning, timing, crew & costs, live tracking, road-trip tools, AI co-pilot, and polish (PWA/offline, SOS, fuel log, expenses & settle-up, checklists, stop details, briefing, time scrubber, exports).

---

## 1. Principles

1. **The map is the app.** Everything else is a panel, sheet or overlay on top of a full-screen map.
2. **Nothing trip-specific is hardcoded.** Trips, anchors, stops, car specs and dates are all set inside the app; the system derives routes, timings, fuel stops and weather from them.
3. **One action, instant feedback.** Toggling a stop, changing a dwell time or moving a departure reroutes and re-times the whole trip immediately — no "edit stops" dialogs.
4. **Public to view, password to act.** Anyone can watch the live trip; only logged-in users edit, share location, or use AI.
5. **Cheap to run.** Stay inside free API tiers; make AI calls cache-friendly.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 15 (App Router) + TypeScript, single full-stack app |
| UI | Tailwind CSS v4 + shadcn/ui, dark theme, orange (`#FF6A00`) on near-black, Geist Sans + Geist Mono (mono for all numbers/ETAs) |
| State | Zustand (client map/trip state) + TanStack Query (server data) |
| Database | Postgres 16 (Dokploy service) + Drizzle ORM + migrations |
| Map | Google Maps JavaScript API, vector map with a cloud-styled dark/orange Map ID (`@vis.gl/react-google-maps`) |
| Routing | Google Routes API — traffic-aware, future `departureTime`, `optimizeWaypointOrder`, toll info (FASTag) |
| Places | Google Places API (New) — Text Search with *search along route*, Nearby Search, ratings/reviews |
| Weather | Open-Meteo (free, no key) — hourly temp, precipitation, **visibility** (fog), sunrise/sunset |
| Realtime | Server-Sent Events + in-process pub/sub (single instance is enough) |
| Auth | Signed HTTP-only session cookie (`jose`); admin password from env; friend accounts in DB (argon2 hashes) |
| AI | Anthropic SDK (`@anthropic-ai/sdk`), tool runner, streaming. Default **Claude Haiku 5.5 @ medium effort**, switchable in-app to **Claude Sonnet 5.5 @ medium** |
| Deploy | Multi-stage Dockerfile → Dokploy app; Traefik + Let's Encrypt for HTTPS (required for geolocation) |

### Why no vector DB (for now)
The whole trip state is a few KB and fits in every AI request. With prompt caching that's cheaper and more accurate than retrieval. If we later store large docs (bookings, PDFs, journals), add `pgvector` in the same Postgres.

---

## 3. Google Maps Platform — setup & cost

### What you (the owner) need to do
1. **Create a GCP project** at console.cloud.google.com (e.g. `hail-marry`).
2. **Enable billing** — a card is required even though usage should stay free. Use an Indian billing address to get India pricing (much larger free caps).
3. **Enable these APIs:** Maps JavaScript API, Routes API, Places API (New), Geocoding API.
4. **Create a Map ID** (Maps Management → Map styles): vector, JavaScript. I'll provide the dark/orange style JSON to paste in.
5. **Create two API keys** and restrict them:
   - **Browser key** → application restriction: HTTP referrers `https://trip.z0xm.com/*` (+ `http://localhost:3000/*` for dev); API restriction: Maps JavaScript API only.
   - **Server key** → application restriction: the VM's public IP; API restriction: Routes, Places (New), Geocoding.
6. **Safety nets:** set a Billing budget alert (e.g. ₹500), and per-API daily quotas in *APIs & Services → Quotas* so it can never run away.
7. **Put the keys in Dokploy env vars** (and in your local `.env.local`). You do **not** need to paste keys into chat.

### Will it be paid?
Expected cost: **₹0.** Since March 2025 every SKU has its own free monthly allowance (the old $200 credit is gone). For India-billed accounts the caps are roughly:

| Tier | Free calls / SKU / month (India) | What we use there |
|---|---|---|
| Essentials | ~70,000 | Map loads, basic routes, geocoding |
| Pro | ~35,000 | Traffic-aware routes, Places text search |
| Enterprise | ~7,000 | Waypoint optimisation, place reviews/ratings |

A trip with 6 users, hundreds of reroutes and searches is a tiny fraction of that. The app also caches route results (keyed by stops + departure hour) to avoid repeat calls. Verify figures on Google's India pricing page before relying on them.

---

## 3a. Google API caching (server-side)

All Google calls go through our server (`/api/geo/*`), never straight from the browser (except map tiles, which the Maps JS SDK loads itself and the browser caches).

| Data | Cache key | TTL | Notes |
|---|---|---|---|
| Routes (traffic-aware) | hash(ordered stop coords + departure rounded to 15 min) | 6 h | Traffic predictions change; re-fetch when stale |
| Routes (no traffic, for detour previews) | hash(ordered stop coords) | 7 days | |
| Places search results | hash(query + area/polyline bucket) | 7 days | |
| Place details (rating, reviews, hours) | place_id | 7 days | |
| Place IDs on our stops | — | forever | Google allows storing place IDs indefinitely |
| Geocoding | normalised text / rounded lat,lng | 30 days | |
| Weather (Open-Meteo) | rounded lat,lng + hour | 1 h | |

- Stored in Postgres (`geo_cache` table, jsonb + `expires_at`), plus an in-memory LRU in front.
- Identical in-flight requests are de-duplicated.
- Debounced recomputation on the client: rapid toggles result in one route call.
- Every Google call is counted per SKU per day and shown in Admin, so we can see how close we are to free limits.
- Google's terms cap cached content (e.g. coordinates/details ≤ 30 days); TTLs above stay inside that.

---

## 4. Domain model

```
users        id, name, username, password_hash, role(admin|member), color, sharing(on|paused|fuzzed)
settings     key, value                      -- ai_model, ai_effort, ai_daily_cap, units…
trips        id, name, departure_at, car_id, status(planning|live|done), active
journeys     id, trip_id, name, order, departure_at?   -- null = leaves after previous journey ends
stops        id, trip_id, journey_id, name, lat, lng, place_id,
             kind(anchor|visit|hotel|meal|fuel|rest|custom),
             enabled, priority(primary|secondary), segment, order,
             dwell_min, fixed_depart_at, overnight, notes,
             source(manual|ai), state(suggested|accepted)
travellers   id, trip_id, user_id?, name, on_trip, absent_legs(jsonb: leg start-anchor ids)
                                             -- a user account (auto-synced) or a name-only guest
cars         id, name, fuel(petrol|diesel|cng|ev), tank_l, mileage_kmpl, reserve_pct
geo_cache    key, kind, payload(jsonb), expires_at
api_usage    date, sku, calls
locations    user_id, lat, lng, accuracy, speed, heading, battery, recorded_at
fuel_log     trip_id, at, lat, lng, litres, price, odometer
chat_threads / chat_messages / ai_usage(user_id, date, input_tokens, output_tokens, cost)
changes      id, trip_id, user_id, at, action, before(jsonb), after(jsonb)   -- audit + undo
bookings     id, trip_id, stop_id?, type(hotel|ticket|activity|restaurant|transport|other),
             title, provider, confirmation_no, starts_at, ends_at, address, phone,
             cost, paid(paid|pay_at_venue|partial), guests, notes, extracted_from_ai
booking_files id, booking_id, filename, mime, bytes(bytea)        -- PDFs/screenshots, crew-only
user_notes   id, trip_id, author_id, target(stop|place|point|day|trip), stop_id?, place_id?,
             lat?, lng?, day?, body(markdown), visibility(private|crew|public),
             pinned, color, created_at, updated_at
place_notes  place_key(place_id or rounded lat,lng), content(jsonb), sources(jsonb),
             model, generated_at, generated_by                     -- shared across trips
```

**Journeys** are the core unit: a trip holds one or more journeys (e.g. *Going*, *Return*), each with its own start, main cities, end, stops and departure. A return can start and end somewhere different from the going leg. Each journey is routed and measured on its own; a header toggle shows one journey at a time or **All** (each journey in its own colour). New stops go to the best-fitting journey unless one is picked, and can be moved between journeys from the stop card.

**Anchors** (start, major cities, end) are just stops of `kind=anchor`, ordered, within a journey. Stops between two anchors form a *segment*; optimisation reorders within a segment, never across, so the trip skeleton is always respected. All of this is configured in the in-app **Trip Setup** wizard.

---

## 5. Core features

### 5.1 Map & stops
- Full-screen dark map; click anywhere or search to drop a pin → quick card: name, **Add as stop**, primary/secondary, dwell.
- Every stop has an **on/off toggle** and **priority**:
  - *Primary + on* → part of the main route (solid orange line).
  - *Secondary + on* → shown as a dashed detour with its cost (`+42 min · +31 km`) until confirmed.
  - *Off* → stays on the map as a dim marker, not routed.
- Drag a stop in the sidebar to pin its order manually, or let it auto-optimise.
- Trip metrics strip: total km, drive time, stops, days, per-day drive hours, tolls, fuel cost.

### 5.1a Trip region (map limit)
- The map, search and pin-dropping are limited to the trip's states. Default: **Maharashtra, Gujarat, Madhya Pradesh, Rajasthan, Haryana, Delhi**. Editable in Admin → Settings (stored in `settings`, not in code).
- Map: `restriction.latLngBounds` = bounding box of the selected states (~15.6–30.9°N, 68.1–82.8°E), with loose edges so panning doesn't feel boxed in.
- Search: Places requests use that box as `locationRestriction`, then results are filtered to the allowed states (by the state in the address). Pins dropped outside the region are refused with a short message.
- Benefit: more relevant results and better cache hits. It does not reduce map-load billing (billed per page load, not per area).

### 5.2 Timing engine
- Inputs: departure time, per-stop dwell (visit/meal/rest/sleep/buffer), fixed departure times (hotel check-out), overnight flags.
- Output: arrival/departure for every stop, using traffic predictions for the actual time each leg is driven.
- **Click anywhere on the route** → "You'll be here around 14:35, Day 2".
- Timeline panel (per day) — the source of truth for "what are we doing when".
- Any change ripples through downstream times instantly.

### 5.2a Bookings
- A **Bookings** panel (and a section on each stop's card) for hotels, monument tickets, activities, restaurant reservations, car service, anything.
- Fields: type, title, linked stop, provider, confirmation number, check-in/out or slot start/end, address, phone, cost, payment status (paid / pay at venue / partial), guests, notes, attachments (PDF or screenshot).
- **Add from a confirmation:** paste the booking email/SMS text or upload the PDF/screenshot → AI extracts the fields → you review and save.
- **Feeds the timing engine:**
  - a hotel booking makes its stop an overnight with check-in/check-out as fixed times;
  - a ticket/activity slot becomes a fixed arrival window;
  - conflicts are flagged, e.g. "ETA 21:40 but check-in desk closes 21:00", "slot 10:00 but you arrive 10:45".
- Editing a booking updates the schedule immediately; every edit goes into the change log/undo.
- **Privacy:** public visitors see only "Hotel · Udaipur · 2 nights". Confirmation numbers, costs, phones and files are crew-only.

### 5.2b Crew: who is on which leg
- Every user the admin creates counts as part of the trip by default, travelling the whole route. The admin can also add **name-only guests**: people who travel along but have no account.
- In **Admin → Crew** the admin picks who is on the trip and **which legs they are on**. A leg is the stretch between two main cities (anchors), across every journey.
  - A grid: rows are people, columns are legs (`Pune→Udaipur`, `Udaipur→Delhi`, `Delhi→Pune`…), with a tick in each cell. Example: A→B 3 people, B→C 5, C→D 4.
  - Quick actions: "whole trip", "joins at …", "leaves at …".
  - Stored as the legs a person *skips*, keyed by the city the leg starts from. New legs default to "on", and changing stops between cities never loses the ticks.
- Where it shows up: headcount on each leg in the timeline and on the map ("👥 5"), a booking's guests default to who is present that night, and the live view marks members who are not on the current leg as "not on this leg".
- Every edit goes into the change log/undo.

### 5.2c Cost analytics (per-head estimate)
- A **Costs** panel giving an approximate cost of the whole trip, from the estimates the app already has:
  - **Fuel**, from each leg's distance, the car's mileage and the fuel price (plus tolls if enabled).
  - **Bookings**: hotels, tickets and activities, using each booking's cost.
  - **Ticket estimates** from AI place notes (entry fees) for stops with no booking yet, marked as *estimate*.
  - Optional manual lines, such as food per person per day, or a buffer %.
- **Fair split by leg:** each leg's fuel is split among the people on that leg. A booking is split among its guests, and a per-person ticket is charged only to those present. So someone who joins at Udaipur pays only from Udaipur onward.
- Views:
  - trip total and the average per head;
  - **each person's own share**, which differs when people join or leave;
  - a breakdown by category (fuel / stay / tickets / other) and by journey.
- Every figure shows whether it is a *confirmed* booking or an *estimate*. It updates live as stops, bookings or crew change.
- Later (P2 expense splitting) adds real spends beside the estimates, plus a settle-up summary.
- Crew-only: the public view never sees costs.

### 5.3 Road conditions
- Google live traffic layer + traffic-aware ETAs.
- Road quality is **estimated**: road class (expressway / NH / SH / local) + AI web research on known bad stretches. Labelled as estimate.

### 5.4 Accounts & live tracking
- Public: view trip, live positions, schedule.
- Admin: password from `ADMIN_PASSWORD`; creates/resets friend accounts with human-readable passwords (e.g. `amber-falcon-42`). Start with 5.
- Members: on login, prompt for location → send position every 15–30 s → live markers for everyone.
- Caveat: browsers pause tracking when the phone locks/backgrounds. Optional later: accept OwnTracks pings for true background tracking.

### 5.5 Road-trip utilities
- **Fuel planner** from car specs: marks recommended pumps before reserve; **"Next petrol pump"** button searches ahead along the remaining route.
- **Nearby**: parking (with ratings/reviews), restaurants, washrooms, ATMs, hospitals — near me / near a stop / along route.
- **Weather at arrival time** for every stop; fog/low-visibility and cold warnings.

### 5.6 AI co-pilot (logged-in only)
- Chat dock beside the map, streaming responses.
- Model switch in Admin → Settings: Haiku 5.5 (default) ↔ Sonnet 5.5, both at medium effort.
- Tools: `get_trip`, `add_stop`, `update_stop` (toggle/priority/dwell), `suggest_places` (renders AI markers), `search_along_route`, `search_nearby`, `get_weather`, `eta_at_point`, `get_friend_locations`, `plan_fuel`, plus Anthropic's server-side `web_search`.
- Edits are applied with **undo**; bigger changes come as a **preview diff** ("+2 stops, +1h10, arrive Delhi 21:40 instead of 20:30") to accept/reject.
- Cost controls: cached system prompt + tool list; compact trip snapshot per turn; history compaction; per-user daily cap; usage shown in Admin.

### 5.7 Place notes (AI, generated once, cached)
For every stop, a **Notes** tab with practical, place-specific info:

| Section | Examples |
|---|---|
| Summary | What it is, why go, how long to spend |
| Timings | Opening hours, closed days, best time of day, last entry |
| Tickets | Price (Indian adult / child / foreigner), camera fee, where/how to buy (online link, counter, ASI app), advance booking needed? |
| Parking | Available? on-site/street/paid lot, approx cost, distance to entrance, tips for busy days |
| Rules & tips | Dress code, bags/phones allowed, guides, crowds, scams to avoid, toilets, food nearby |
| Warnings | e.g. "Closed Mondays — you arrive on a Monday" (checked against our schedule) |
| Sources | Links the AI used, plus a "generated on" date |

- **How it's made:** Google Places data (hours, rating, parking options) as facts + Claude with web search to fill the rest, returned as structured JSON (fixed schema) so it renders as clean cards.
- **Cached in `place_notes`**, keyed by Google place ID and shared across trips. Generated only when missing; **Regenerate** button per place; notes older than 60 days show "may be outdated".
- **Bulk:** "Generate notes for all stops" fills only the missing ones. Bulk runs use the Message Batches API (50% cheaper, results within minutes to hours); a single place generates live.
- Visible to everyone (general info). Generating/regenerating is crew-only.
- The co-pilot reads these notes, so "is there parking at Kumbhalgarh?" is answered from the cache instead of a new web search.

### 5.8 Crew notes (user-written)
Any logged-in user can write their own notes, separate from the AI place notes.

- **Attach a note to:** a stop, any Google place (even one that isn't a stop), any point on the map (long-press / right-click → "Add note here"), a day of the trip, or the trip as a whole.
- **Visibility per note:**
  - *Private*: only the author sees it (personal reference).
  - *Crew*: every logged-in user sees it (default).
  - *Public*: also visible to visitors without login.
- **On the map:** a "Notes" layer shows small note markers in the author's colour; toggle it on/off. Notes on a stop also show in that stop's card next to the AI notes and bookings.
- **Notes panel:** all notes in one list, filter by mine / crew / day / place, search the text, pin important ones to the top.
- Markdown text (lists, links, checkboxes), edit/delete by the author (admin can delete any), "edited" timestamp.
- **AI uses them:** the co-pilot reads crew and public notes (and the asking user's own private notes, never anyone else's), so "what did Rohan say about the Udaipur parking?" works.

---

## 6. Additional UI/UX & quality-of-life features

Prioritised into **P1** (fold into v1), **P2** (soon after) and **P3** (nice to have).

### On the road
| Feature | What it does | Pri |
|---|---|---|
| **Open in Google Maps** | One tap per leg opens turn-by-turn navigation in the Google Maps app (we don't rebuild navigation). | P1 |
| **Drive Mode** | Phone UI for the passenger: big next-stop card, ETA, km left, fuel range, weather, and huge buttons — *Petrol · Food · Washroom · Parking · SOS*. | P1 |
| **Plan vs actual** | Compares live position with the plan: "38 min behind — Udaipur now 19:10". Recomputes downstream times from reality. | P1 |
| **Catch-up suggestions** | When behind, suggests which secondary stops / buffers to drop to get back on schedule. | P2 |
| **Night & fog driving warnings** | Highlights route segments driven after sunset or in low visibility; suggests shifting departure. | P1 |
| **Fatigue / break reminders** | Flags stretches of >2.5 h continuous driving and suggests a break stop; optional driver rotation between friends. | P2 |
| **Offline-ready (PWA)** | Installable to home screen; caches route, stops, schedule and contacts for patchy highway signal. | P2 |
| **SOS / emergency card** | Nearest hospital & police, emergency contacts, roadside assistance, share exact location. | P2 |

### Planning
| Feature | What it does | Pri |
|---|---|---|
| **Command palette (⌘K / `/`)** | Search places, jump to stops, run actions ("add stop", "set departure 5:30"). | P1 |
| **Time scrubber** | Drag a slider across the trip; a car icon moves along the route and weather/sun overlays update for that moment. | P2 |
| **Day colouring & tabs** | Each day's route segment gets its own shade; tap a day to focus it. | P1 |
| **Undo / redo + change log** | Every edit (human or AI) is reversible; see who changed what. | P1 |
| **Scenarios** | Duplicate the plan ("Plan B — via Jaipur"), compare totals side by side, promote one. | P3 |
| **Corridor explorer** | "Highly-rated places within 15 km of my route" heat overlay. | P3 |
| **Stop details** | Notes, phone, photos per stop. Bookings and AI place notes are now core features (§5.2a, §5.7). | P2 |

### Money & logistics
| Feature | What it does | Pri |
|---|---|---|
| **Fuel cost estimate** | Fuel price × distance / mileage. Toll prices (FASTag, from Routes API) shown too, as optional extra. | P1 |
| **Fuel log** | Log refuels (litres, ₹, odometer) → real mileage feeds back into range predictions. | P2 |
| **Expense splitting** | Add real expenses next to the §5.2c estimates, split by who was on that leg, settle-up summary. | P2 |
| **Checklists** | Packing, documents (DL, RC, PUC, insurance), pre-trip car check. Shared, tickable. | P2 |
| **Export** | Itinerary PDF, `.ics` calendar of stops, GPX of the route. | P3 |

### Group & live view
| Feature | What it does | Pri |
|---|---|---|
| **Public "Mission Control" header** | Progress bar Pune→…→Pune, km done, current speed, next stop + ETA. | P1 |
| **Member status & battery** | "Driving / At hotel / Offline", last seen, battery %. | P1 |
| **Privacy controls** | Pause sharing, or *fuzz* exact location on the public view. | P1 |
| **Map pings / regroup point** | Drop a pin with a short message ("meet here"), visible to all. | P2 |
| **Breadcrumb track & replay** | Record the actual driven path; replay the trip afterwards. | P3 |
| **Trip journal & wrap-up** | Photos/notes pinned to places; end-of-trip stats ("2,840 km, 47 h driving, ₹18k fuel"). | P3 |

### AI extras
| Feature | What it does | Pri |
|---|---|---|
| **Morning briefing** | One tap: today's drive, weather/fog, fuel stops, meals, check-in times. | P2 |
| **Proactive alerts** | Web push: "leave in 20 min to keep schedule", fog ahead, low fuel by distance since last refuel. | P3 |
| **Explain this plan** | Ask why a stop is ordered where it is, or what the trade-offs of a detour are. | P2 |

---

## 7. UI layout

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ◉ HAIL MARRY     Pune → Udaipur → Delhi → Pune   ▓▓▓▓░░░ 42%   [⌘K] [👤] │  ← top bar / mission header
├──────────┬───────────────────────────────────────────────────┬───────────┤
│ STOPS    │                                                   │ AI        │
│ ▸ Day 1  │                                                   │ CO-PILOT  │
│  ● Pune  │               FULL-SCREEN DARK MAP                │           │
│  ◐ Nashik│        (orange route, dashed detours,             │  chat…    │
│  ○ …     │         live friend markers, weather pins)        │           │
│ ▸ Day 2  │                                                   │           │
│          │   ┌─────────────────────────────────────────┐     │           │
│ TIMELINE │   │ 1,412 km · 26h40 drive · 9 stops · ₹2.1k│     │           │
│          │   └─────────────────────────────────────────┘     │           │
└──────────┴───────────────────────────────────────────────────┴───────────┘
Mobile: map full screen, stops/timeline/AI as swipe-up bottom sheets; Drive Mode as a separate view.
```

### 7a. Two views: Map and Itinerary
- A **Map / Itinerary** switch in the top bar. Itinerary replaces the map with the trip laid out in days and hours.
  - One row per day, on a 24-hour bar: driving blocks (journey colour), visits and stays, nights. The night-driving window is shaded.
  - Under each bar, a short agenda (time · what).
  - Clicking a block opens the same stop card as on the map. It follows the Going / Return / All toggle.

### 7b. Stop cards: time in and out
- Every stop on the route shows **enter**, **leave** and **time there** (and day). New visits default to a **1 h** stay.
- **Optional stops** show the same times *as if added*, plus the impact on the journey:
  - the detour (+km, +min);
  - the stay;
  - the new **journey end time**, worked out by re-running the schedule with the stop inserted, so overnights and bookings are respected.

### 7c. Mobile = follow the plan
Laptops plan, phones follow. On a phone the app is trimmed to what's useful on the road:
- **Kept:** the map and route, live crew positions and trail, the mission bar (progress, next stop, ETA), the day plan / itinerary, stop cards (info, times, notes, on/off toggle, optional ⇄ main, stay time), bookings (read), navigation hand-off to Google Maps.
- **Desktop-only (hidden or read-only on phones):** Trip Setup, booking editing, the costs editor, Admin (crew grid, users, settings), the change log, bulk list import.
- **Layout:** a bottom sheet with Live · Stops · Plan tabs, big touch targets (≥ 44 px), and no hover-only controls.

---

## 8. Build phases

Each phase ends with a deploy to `trip.z0xm.com`.

| # | Phase | Deliverables |
|---|---|---|
| 1 | **Foundation** | Next.js app, theme, Postgres + Drizzle, auth (admin + members), Admin user management, dark Google map, Dockerfile, Dokploy deploy |
| 2 | **Trip setup & routing** | Trip Setup wizard (anchors, departure, car), trip region (state limit), stops CRUD on map, crew notes (stops/places/map points, visibility, notes layer & panel), toggle/priority, segment optimisation, secondary detours, metrics strip, route cache, undo/change log, ⌘K |
| 3 | **Timing & bookings** | Dwell/overnight/fixed departures, traffic-aware leg timing, timeline, click-route ETA, day colouring, night/fog flags, fuel cost (+ tolls if cheap), bookings panel + attachments, booking → schedule constraints & conflict warnings, **crew by leg** (who is on which leg, guests), **cost analytics** (trip total, per-head and per-person split by leg) |
| 3 ✓ | *built:* IST timeline per day, overnight / fixed-departure / hotel check-out / ticket-slot holds, max-drive-per-day, night & fog flags, click-route ETA, colour-by-day, optional traffic-aware times (admin toggle), bookings + attachments (in Postgres), crew grid, per-head costs | |
| 4 | **Live + mobile** | Location sharing, SSE live markers, member status/battery, privacy controls, public mission header, plan vs actual, **mobile follow mode (§7c)** |
| 5 | **Road-trip tools** | Fuel planner + next pump, nearby search (parking/food/washroom), weather at arrival, Drive Mode, Open-in-Google-Maps |
| 6 | **AI co-pilot** | Chat dock, tools, AI suggestion markers, preview diffs, model switch, usage caps & dashboard, place notes (generate/cache/regenerate, bulk via Batches), booking extraction from email/PDF |
| 7 | **P2/P3 polish** | PWA/offline, SOS, fuel log, expenses, checklists, stop details, morning briefing, time scrubber |

---

## 9. Environment variables

```
DATABASE_URL=postgres://…
SESSION_SECRET=<32+ random bytes>
ADMIN_PASSWORD=<human-readable>
ANTHROPIC_API_KEY=…
GOOGLE_MAPS_BROWSER_KEY=<browser key>
GOOGLE_MAP_ID=<map id>
GOOGLE_MAPS_SERVER_KEY=<server key>
APP_URL=https://trip.z0xm.com
```

---

## 10. Open items (needed later, not blocking)
- Car specs (tank size, mileage, fuel type) — entered in-app in Phase 2/5.
- Trip dates & anchors — entered in-app via Trip Setup.
- Google Cloud project + keys — needed before Phase 1 map work (can develop with a placeholder until then).

- **MCP server (future, not built):** expose the trip tools to Claude / Gemini apps (incl. Android) via MCP so people can use their own subscriptions. Design and trade-offs in [MCP-PLAN.md](MCP-PLAN.md).
