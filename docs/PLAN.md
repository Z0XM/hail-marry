# Trip Control — Project Plan

A self-hosted, map-first web app to plan, run and live-track a road trip (first use: Pune → Udaipur → Delhi → Pune), with a built-in AI co-pilot.

- **URL:** https://trip.z0xm.com
- **Hosting:** Hostinger VM (4 GB RAM), deployed with Dokploy
- **Status:** Plan approved (incl. all §6 extras, except voice input). Building Phase 1.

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
1. **Create a GCP project** at console.cloud.google.com (e.g. `trip-control`).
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
stops        id, trip_id, name, lat, lng, place_id,
             kind(anchor|visit|hotel|meal|fuel|rest|custom),
             enabled, priority(primary|secondary), segment, order,
             dwell_min, fixed_depart_at, overnight, notes,
             source(manual|ai), state(suggested|accepted)
cars         id, name, fuel(petrol|diesel|cng|ev), tank_l, mileage_kmpl, reserve_pct
geo_cache    key, kind, payload(jsonb), expires_at
api_usage    date, sku, calls
locations    user_id, lat, lng, accuracy, speed, heading, battery, recorded_at
fuel_log     trip_id, at, lat, lng, litres, price, odometer
chat_threads / chat_messages / ai_usage(user_id, date, input_tokens, output_tokens, cost)
changes      id, trip_id, user_id, at, action, before(jsonb), after(jsonb)   -- audit + undo
```

**Anchors** (start, major cities, end) are just stops of `kind=anchor`, ordered. Stops between two anchors form a *segment*; optimisation reorders within a segment, never across, so the trip skeleton is always respected. All of this is configured in the in-app **Trip Setup** wizard.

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

### 5.2 Timing engine
- Inputs: departure time, per-stop dwell (visit/meal/rest/sleep/buffer), fixed departure times (hotel check-out), overnight flags.
- Output: arrival/departure for every stop, using traffic predictions for the actual time each leg is driven.
- **Click anywhere on the route** → "You'll be here around 14:35, Day 2".
- Timeline panel (per day) — the source of truth for "what are we doing when".
- Any change ripples through downstream times instantly.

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
| **Stop details** | Booking refs, check-in/out, phone, notes, attachments per stop (hotels). | P2 |

### Money & logistics
| Feature | What it does | Pri |
|---|---|---|
| **Fuel cost estimate** | Fuel price × distance / mileage. Toll prices (FASTag, from Routes API) shown too, as optional extra. | P1 |
| **Fuel log** | Log refuels (litres, ₹, odometer) → real mileage feeds back into range predictions. | P2 |
| **Expense splitting** | Add expenses, split among friends, settle-up summary. | P2 |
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
│ ◉ TRIP CONTROL   Pune → Udaipur → Delhi → Pune   ▓▓▓▓░░░ 42%   [⌘K] [👤] │  ← top bar / mission header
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

---

## 8. Build phases

Each phase ends with a deploy to `trip.z0xm.com`.

| # | Phase | Deliverables |
|---|---|---|
| 1 | **Foundation** | Next.js app, theme, Postgres + Drizzle, auth (admin + members), Admin user management, dark Google map, Dockerfile, Dokploy deploy |
| 2 | **Trip setup & routing** | Trip Setup wizard (anchors, departure, car), stops CRUD on map, toggle/priority, segment optimisation, secondary detours, metrics strip, route cache, undo/change log, ⌘K |
| 3 | **Timing** | Dwell/overnight/fixed departures, traffic-aware leg timing, timeline, click-route ETA, day colouring, night/fog flags, fuel cost (+ tolls if cheap) |
| 4 | **Live** | Location sharing, SSE live markers, member status/battery, privacy controls, public mission header, plan vs actual |
| 5 | **Road-trip tools** | Fuel planner + next pump, nearby search (parking/food/washroom), weather at arrival, Drive Mode, Open-in-Google-Maps |
| 6 | **AI co-pilot** | Chat dock, tools, AI suggestion markers, preview diffs, model switch, usage caps & dashboard |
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
