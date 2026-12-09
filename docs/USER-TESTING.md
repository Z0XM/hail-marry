# Hail Marry — user testing checklist

Test on **https://trip.z0xm.com**. Use a **laptop** (planning) and at least one **phone** (following).
Tick each box; note anything odd with the device and time.

## 0. Setup (admin, once)

- [ ] Dokploy env has `GOOGLE_MAPS_SERVER_KEY`, `GOOGLE_MAPS_BROWSER_KEY`, `GOOGLE_MAP_ID` and `ANTHROPIC_API_KEY`. Redeploy after adding any of them.
- [ ] Admin → Settings → **AI co-pilot** says nothing about a missing key. Default model is Haiku 5.5, effort medium, daily cap US$ 0.50.
- [ ] Admin → Crew: every person exists; tick who is on which leg.

## 1. Planning basics (laptop)

- [ ] The map loads dark with the route drawn. "Hail Marry" shows top-left.
- [ ] Search a place, add it as must-do, then as optional. The route and times update.
- [ ] Paste a Google Maps place link and a public saved-list link. A list adds its places as optional stops, without duplicates.
- [ ] Ctrl+Z / Ctrl+Shift+Z undo and redo the last edit. The Log tab lists every change.
- [ ] Save Trip Setup: no "Could not load the page" error.

## 2. Timing, itinerary, bookings, costs

- [ ] Plan tab: day groups, conflicts (e.g. too many driving hours), night/fog flags.
- [ ] Itinerary mode (top bar): one bar per day. Clicking a block selects the stop.
- [ ] A stop card shows enter / leave / time there. An optional stop shows "if you add it" with the extra time.
- [ ] Add a hotel and a ticket booking. Times feed the schedule; the public view shows them masked.
- [ ] Money → Estimate: total, per head, and split by leg presence.

## 3. Live tracking (two phones)

- [ ] Each phone: allow location. Both appear on the map with initials. The mission bar shows next stop, ETA, late/early.
- [ ] Pause and blur from the name menu. A logged-out browser respects both.
- [ ] Lock one phone for 5+ min, then reopen. It reconnects (known limit: browsers pause GPS while the screen is locked).

## 4. Road-trip tools (Tools tab)

- [ ] Weather chips on stops, legs and the itinerary. A stop card shows the forecast and any fog/cold warnings (only within 16 days).
- [ ] Find nearby → Petrol near me, near selected, along route (click a road on the map first, or share location). Numbered blue markers appear; the navigate icon opens Google Maps.
- [ ] Fuel plan lists refuel points. Fuel markers toggle. "pumps" searches around a point.
- [ ] Traffic toggle shows Google traffic colours.
- [ ] "Open in Google Maps" day links include the stops as waypoints. A road card has "Open this leg".
- [ ] **Drive Mode** (phone, car button): big next-stop card, Navigate, Petrol/Food/Washroom/Parking, SOS. The screen stays on.
- [ ] SOS: tapping 112/108/1033 dials. "Get my coordinates" → Share works.

## 5. AI co-pilot (logged in)

- [ ] The Co-pilot button (bottom-right) opens chat. Ask "What's the plan for tomorrow?" — it streams an answer that matches the Plan tab.
- [ ] "Find a good lunch stop on the way to Udaipur": purple AI markers appear on the map.
- [ ] "Add the best one": it appears under Stops → AI suggestions, unrouted, with the time impact in the reply. Accept it in the Stops panel; undo works.
- [ ] "Make Nashik a 2-hour stop": a preview card with impact. Apply updates the plan; Ctrl+Z reverts.
- [ ] Haiku ↔ Sonnet switch works. The footer shows today's spend and the cap. Admin → AI shows per-person spend.
- [ ] Set the cap to 0.01 and send a message: you get a polite "allowance used" error. Put the cap back.
- [ ] Stop card → "Get AI place notes" (about 30 s): timings, tickets, parking, tips, sources. The refresh icon regenerates.
- [ ] Tools → "Notes for all stops": the button shows progress; notes appear within an hour (batch API).
- [ ] New booking → "Fill from a confirmation": paste an email or attach a PDF. Fields fill in; check them, then save.

## 6. Polish (Phase 7)

- [ ] **Install**: on a phone, Add to Home Screen. It opens full-screen with the orange HM icon.
- [ ] **Offline**: load the trip, switch on airplane mode, reopen. The orange "Offline" bar shows and the last trip still displays.
- [ ] **Money → Spent & settle**: add expenses paid by different people on different legs. Balances and "settle up" transfers make sense, and someone absent from a leg doesn't share its costs.
- [ ] **Money → Fuel**: log two full fills with odometer readings. Real mileage appears; "Use X" updates the planner's mileage (undoable). A fill with ₹ also shows under Spent.
- [ ] **Lists**: Documents / Car check / Packing → start with suggested items. Ticks and assignees sync to another phone within ~30 s.
- [ ] **Stop details**: add notes, phone (tap-to-call) and website. Add a photo from the phone camera. A logged-out browser can't see photos.
- [ ] **Day briefing** (Tools): today's or the next trip day's drive, stops, bookings, weather warnings, refuel times. It pops up once a day on its own during the trip.
- [ ] **Time scrubber** (Tools): drag the slider; the ghost car moves along the route and waits at stops overnight.
- [ ] **Export**: the .ics imports into Google Calendar with drives, stops and bookings. GPX opens in Organic Maps / Google My Maps. "Copy itinerary" pastes well into WhatsApp.
- [ ] Drive Mode after 2 h of continuous driving: break reminder. Running 30+ min late: Skip / 15 min buttons for upcoming stops.

## 7. Phones and permissions

- [ ] Phone layout: Trip button opens the bottom sheet. The tabs scroll sideways. Log stays laptop-only.
- [ ] A logged-out visitor sees the map, live positions (if public live is on), masked bookings, no money/lists/AI.

## 8. Alternative plans per journey

1. Stops panel → under a journey's name, click **Add another plan for this journey**. You get chips **Plan A ★** (the one the trip follows) and **Plan B** (a backup, now shown). The route on the map switches to a lighter or darker shade of the journey colour.
2. In Plan B: turn a place off, change a stay time, use the clock to leave later, or reorder a leg. Click **Plan A**: none of those changes are there.
3. Add a new place while viewing Plan B. It's on in Plan B and appears under "Turned off" in Plan A.
4. The banner under the mission bar says you're viewing a backup. **Back to Plan A** returns. **Follow it** makes Plan B the plan you follow: Live, the itinerary for public visitors, and exports switch to it. Plan A keeps how things were. Ctrl+Z undoes the switch.
5. Use **⋯** to rename (or double-click a chip), make a new plan from this one, or delete a backup. Deleting the last backup takes the journey back to a single plan.
6. Open the co-pilot while viewing Plan B and ask it to change something. It should edit Plan B only.
