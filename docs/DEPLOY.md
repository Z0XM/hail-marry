# Deploying Trip Control on Dokploy

Target: `https://trip.z0xm.com` on the Hostinger VM.

## 1. DNS
Add an **A record**: `trip` → your VM's public IP (in the z0xm.com DNS zone).

## 2. Postgres (Dokploy)
1. In your Dokploy project → **Create Service → Database → PostgreSQL**.
2. Name `trip-db`, database `trip`, user `trip`, a strong password. Deploy it.
3. Copy the **Internal connection URL** (looks like `postgres://trip:…@trip-db:5432/trip`).

## 3. App (Dokploy)
1. **Create Service → Application**, source: this Git repository (GitHub/Gitea) or a Docker image.
2. Build type: **Dockerfile** (path `./Dockerfile`).
3. **Environment** tab — paste and fill (see `.env.example`):
   ```
   DATABASE_URL=<internal URL from step 2>
   SESSION_SECRET=<openssl rand -base64 48>
   ADMIN_PASSWORD=<something readable, e.g. saffron-highway-27>
   APP_URL=https://trip.z0xm.com
   GOOGLE_MAPS_BROWSER_KEY=…
   GOOGLE_MAP_ID=…
   GOOGLE_MAPS_SERVER_KEY=…
   ANTHROPIC_API_KEY=…
   ```
   Google values are read at runtime, so changing them only needs a restart, not a rebuild.
4. **Domains** tab → add `trip.z0xm.com`, container port **3000**, HTTPS on, certificate **Let's Encrypt**.
   HTTPS is mandatory — browsers only allow location sharing on secure origins.
5. Deploy. Migrations run automatically on startup. Check `https://trip.z0xm.com/api/health` → `{"ok":true}`.

## 4. First login
Go to `/login`, username **admin**, password = `ADMIN_PASSWORD`. Open **Admin console** from the user menu to create crew accounts; each gets a readable password shown once.

## 5. Google Maps Platform setup
1. console.cloud.google.com → new project `trip-control`.
2. **Billing** → link a billing account (card required; use an Indian billing address for India pricing).
3. **APIs & Services → Library**, enable: *Maps JavaScript API*, *Routes API*, *Places API (New)*, *Geocoding API*.
4. **Google Maps Platform → Map management → Create Map ID**: type *JavaScript*, *Vector*. Copy the Map ID → `GOOGLE_MAP_ID`. (Optional: attach a dark/orange style; the app already requests the dark colour scheme.)
5. **Credentials → Create API key** ×2:
   - Browser key → *Website restrictions*: `https://trip.z0xm.com/*`, `http://localhost:3000/*`; *API restrictions*: Maps JavaScript API → `GOOGLE_MAPS_BROWSER_KEY`.
   - Server key → *IP restrictions*: the VM's public IP; *API restrictions*: Routes API, Places API (New), Geocoding API → `GOOGLE_MAPS_SERVER_KEY`.
6. **Billing → Budgets & alerts** → budget ₹500 with email alerts. Optionally cap daily requests per API under **APIs & Services → Quotas**.

## Local development
```bash
pnpm install
pnpm dev
```
Without `DATABASE_URL`, an embedded Postgres (PGlite) is created in `./.data`. Dev admin password defaults to `orange-falcon-dev` unless `ADMIN_PASSWORD` is set in `.env.local`.
