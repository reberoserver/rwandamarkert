# Rwanda MarketHub — Linux VPS & cPanel Production Deployment Guide

This guide covers deploying **Rwanda MarketHub** (`server.ts`, React SPA, PostgreSQL 15+, and the independent scanning worker `scanner/worker.ts`) to either a **Linux VPS (Ubuntu 22.04/24.04)** or **cPanel (Node.js Selector / Phusion Passenger)**.

---

## 1. Prerequisites & Environment Variables

Production mode (`NODE_ENV=production`) strictly requires:

1. **PostgreSQL 15+** — The application refuses to start in production without PostgreSQL (`DATABASE_URL` or `PGHOST`/`PGUSER`/`PGDATABASE`). JSON preview storage is disabled in production.
2. **Persistent `SESSION_SECRET`** — Minimum 32 random bytes (`openssl rand -hex 32`).
3. **Node.js 20+ LTS**.
4. **Demo accounts disabled** — `NODE_ENV=production` automatically disables `/api/auth/demo-session` and hides evaluation demo login buttons.

Example production `.env`:

```env
NODE_ENV=production
PORT=3000

# PostgreSQL Connection (choose DATABASE_URL OR PG* variables)
DATABASE_URL="postgresql://markethub_app:STRONG_DB_PASSWORD@127.0.0.1:5432/rwandamarkethub"
PGSSLMODE=disable
PGPOOL_MAX=15

# Security (generate with: openssl rand -hex 32)
SESSION_SECRET="REPLACE_WITH_64_HEX_CHARACTER_RANDOM_SECRET"
ALLOW_DEMO_ACCOUNTS=false

# Super Admin Bootstrap (either set ADMIN_PASSCODE OR omit to claim securely on first visit)
# ADMIN_PASSCODE="STRONG_ONE_TIME_OR_ROTATED_ADMIN_PASSCODE"

# Optional Gemini AI Matching & Briefs
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"

# Official AliExpress Affiliate IOP API (for Autonomous Discovery & Free-RW Verification)
ALIEXPRESS_APP_KEY="YOUR_ALIEXPRESS_APP_KEY"
ALIEXPRESS_APP_SECRET="YOUR_ALIEXPRESS_APP_SECRET"
ALIEXPRESS_TRACKING_ID="YOUR_ALIEXPRESS_TRACKING_ID"

# Standalone Worker Controls
WORKER_CONCURRENCY=2
WORKER_JOB_TIMEOUT_MS=20000
WORKER_POLL_INTERVAL_MS=30000
SCANNER_USER_AGENT="RwandaMarketHubBot/2.0 (+https://yourdomain.rw)"
```

---

## 2. Database Setup, Migrations & JSON Data Import

Run these steps once when provisioning PostgreSQL (and whenever pulling new migrations):

### Step A — Create Database & User

```bash
sudo -u postgres psql <<'SQL'
CREATE USER markethub_app WITH PASSWORD 'STRONG_DB_PASSWORD';
CREATE DATABASE rwandamarkethub OWNER markethub_app;
\c rwandamarkethub
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
SQL
```

### Step B — Build, Run Schema Migrations & Seed Core Reference Data

```bash
npm ci --no-audit --no-fund
npm run build
npm run migrate
npm run seed
```

Optional production dependency prune (removes `tsx`, `esbuild`, `typescript`, and test devDependencies while keeping compiled `dist/` + `dist-server/`):

```bash
npm prune --omit=dev
```

- `npm run build` compiles both the React client bundle (`dist/`) and standalone Node.js production entrypoints (`dist-server/server.mjs`, `dist-server/worker.mjs`, `dist-server/migrate.mjs`, `dist-server/seed.mjs`, `dist-server/passenger.cjs`) with zero runtime dependency on `tsx`.
- `npm run migrate` executes `/database/migrations/001` through `010` inside transactions and records applied versions in `schema_migrations`.
- `npm run seed` idempotently populates countries, currencies, exchange rates, categories, subscription plans, and Rwanda marketplace connectors **without creating demo user accounts**.

### Step C — Optional Migration of Existing Phase 1 JSON Data

If upgrading an existing deployment that used `data/markethub-db.json`, migrate products, listings, stores, vendors, and historical `price_history` into PostgreSQL safely:

```bash
npm run migrate:json -- --skip-demo
```

- `--skip-demo` excludes Phase 1 sample evaluation accounts (`customer@markethub.rw`, `vendor@kigalitech.rw`, `analyst@markethub.rw`) while preserving real vendors, products, listings, and historical price snapshots.

---

## 3. Option A: Linux VPS Deployment (Ubuntu + PostgreSQL + Nginx + systemd)

### 1. Build Application

```bash
npm ci --no-audit --no-fund
npm run build
# Optional: prune devDependencies after build so production only keeps runtime packages:
npm prune --omit=dev
```

### 2. Configure systemd Service for Web Server

Create `/etc/systemd/system/rwandamarkethub-web.service`:

```ini
[Unit]
Description=Rwanda MarketHub Web & API Server
After=network.target postgresql.service

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/rwandamarkethub
EnvironmentFile=/var/www/rwandamarkethub/.env
ExecStart=/usr/bin/node /var/www/rwandamarkethub/dist-server/server.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### 3. Configure systemd Service (or Cron) for Independent Scanning Worker

Either run the continuous queue daemon via systemd OR run cron periodically.

**Option 3a (Daemon — `/etc/systemd/system/rwandamarkethub-worker.service`):**

```ini
[Unit]
Description=Rwanda MarketHub Background Scanner Worker
After=network.target postgresql.service

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/rwandamarkethub
EnvironmentFile=/var/www/rwandamarkethub/.env
ExecStart=/usr/bin/node /var/www/rwandamarkethub/dist-server/worker.mjs --daemon
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

Enable and start services:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rwandamarkethub-web rwandamarkethub-worker
```

**Option 3b (Cron One-Shot):**

```cron
0 */4 * * * cd /var/www/rwandamarkethub && /usr/bin/node /var/www/rwandamarkethub/dist-server/worker.mjs >> /var/log/rmh-worker.log 2>&1
```

### 4. Configure Nginx Reverse Proxy + TLS

```nginx
server {
    listen 80;
    server_name markethub.rw www.markethub.rw;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable HTTPS with Certbot:

```bash
sudo certbot --nginx -d markethub.rw -d www.markethub.rw
```

---

## 4. Option B: cPanel Node.js Selector & PostgreSQL Deployment

1. **Create PostgreSQL Database in cPanel**:
   - Open **PostgreSQL Databases** in cPanel.
   - Create database `cpaneluser_rwandamarkethub` and user `cpaneluser_rmh`, and grant all privileges.
2. **Upload Repository & Build Production Artifacts**:
   - Upload project files to `/home/cpaneluser/rwandamarkethub` (via Git Version Control or File Manager).
   - If building on a CI runner or staging host and deploying only production dependencies (`npm ci --omit=dev`), copy the built `dist/` and `dist-server/` directories along with `package.json`, `package-lock.json`, and `database/`.
   - In cPanel **Setup Node.js App**, set **Application startup file** to `dist-server/passenger.cjs` (a generated CommonJS Phusion Passenger shim that boots `dist-server/server.mjs` without needing `tsx`).
3. **Configure Environment Variables in cPanel Node.js App UI**:
   - Set **Node.js version** to `20.x` or `22.x`.
   - Set **Application mode** to `Production`.
   - Add environment variables: `NODE_ENV=production`, `DATABASE_URL=...`, `SESSION_SECRET=...`, `ALLOW_DEMO_ACCOUNTS=false`, `WORKER_CRON_SECRET=...`, `ALIEXPRESS_APP_KEY=...`, `ALIEXPRESS_APP_SECRET=...`, `ALIEXPRESS_TRACKING_ID=...`, and optional `GEMINI_API_KEY`.
4. **Install Dependencies, Build, Migrate & Seed via cPanel Terminal**:
   ```bash
   source /home/cpaneluser/nodevenv/rwandamarkethub/22/bin/activate
   cd /home/cpaneluser/rwandamarkethub
   npm ci --no-audit --no-fund
   npm run build
   npm run migrate
   npm run seed
   # Optional: prune devDependencies after building if desired:
   npm prune --omit=dev
   ```
   (If deploying prebuilt `dist/` and `dist-server/` directly to cPanel, run `npm ci --omit=dev --no-audit --no-fund`, then `npm run migrate && npm run seed`.)
   Restart the Node.js application from cPanel UI.
5. **Configure cPanel Cron Job for Scanning Worker**:
   - Open **Cron Jobs** in cPanel and execute the compiled Node worker (no `tsx` required, every 15 minutes):
   ```cron
   */15 * * * * cd /home/cpaneluser/rwandamarkethub && /home/cpaneluser/nodevenv/rwandamarkethub/22/bin/node dist-server/worker.mjs >> /home/cpaneluser/logs/rmh-worker.log 2>&1
   ```
   - Or, on shared hosting where CLI cron memory limits apply, keep `WORKER_CRON_SECRET` in `.env` (`openssl rand -hex 32`) and invoke the persistent-locked HTTP cron endpoint securely:
   ```cron
   */15 * * * * curl -fsS -X POST -H "X-Cron-Secret: $WORKER_CRON_SECRET" https://yourdomain.rw/api/worker/cron/run >> /home/cpaneluser/logs/rmh-cron-http.log 2>&1
   ```

---

## 5. Post-Deployment Verification Checklist

1. `curl https://yourdomain.rw/api/health` returns HTTP `200` with `"storageMode":"postgresql"`.
2. `POST /api/auth/demo-session` returns HTTP `403` in production.
3. Visit `/#admin` or Sign In → **Super Admin** tab to claim Super Admin credentials (if `ADMIN_PASSCODE` was omitted).
4. In Super Admin → **Marketplaces & Scanner**, verify connector health and run **Test Connector** on an authorized partner endpoint before enabling scheduled scans.
5. In Super Admin → **Product Sweep & Discovery**, run **Test AliExpress Connection** (`POST /api/admin/sweep/aliexpress/live-test`) to execute a read-only check of all 5 official AliExpress Affiliate API methods without publishing test products.

---

## 6. Official AliExpress Affiliate API (IOP) Reference & Permissions

Gateway: `https://api-sg.aliexpress.com/sync` (HMAC-SHA256 uppercase hex signature with `sign_method=sha256` and millisecond Unix `timestamp`).

Required server-side environment variables (never expose to frontend or Git):

- `ALIEXPRESS_APP_KEY` — Open Platform App Key
- `ALIEXPRESS_APP_SECRET` — Open Platform App Secret
- `ALIEXPRESS_TRACKING_ID` — AliExpress Affiliate Portal Tracking ID
- `WORKER_CRON_SECRET` — Shared secret for cPanel HTTP cron triggers (`POST /api/worker/cron/run`)

Probed methods (not every affiliate tier grants all 5 permissions):

1. `aliexpress.affiliate.category.get` — Validates API authorization and fetches official category IDs.
2. `aliexpress.affiliate.product.query` — Discovers products with pagination (`page_no`, `page_size`, `total_record_count`) and destination filter (`ship_to_country=RW`).
3. `aliexpress.affiliate.productdetail.get` — Refreshes price, availability, stock, variants, and commission metadata.
4. `aliexpress.affiliate.link.generate` — Generates tracked affiliate promotion links when absent from query payloads.
5. `aliexpress.affiliate.product.shipping.get` — Verifies destination-specific Rwanda (`RW`) shipping method, cost (`ae_freight_Result_list` / `freight_list`), free-shipping conditions, and delivery estimate.

### Handling `SHIPPING_UNVERIFIED`

- Free shipping is **never** inferred from product titles, images, or banners.
- When `aliexpress.affiliate.product.shipping.get` is unavailable, unauthorized, or returns inconclusive data, items are tagged `SHIPPING_UNVERIFIED` and held in `pending_review` under the default strict free-RW auto-publish policy.
- Administrators can click **Re-verify RW** on any item (`POST /api/admin/sweep/items/:id/reverify-shipping`) or decide explicitly whether to publish it.

### Pricing & Markup Formula

- Default markup: `15%` (`Marketplace Price = Supplier Price × 1.15`).
- Supplier price, markup percentage, markup amount, and displayed marketplace price are stored separately.
- Markup is gross pricing spread before FX conversion, payment fees, commission variance, refunds, and taxes — never reported as net profit.

### Automated Tests vs. Live API Verification

- Automated CI runs mocked-transport tests (`npm test`, including `server/aliexpress-production.test.ts`). Mocked diagnostics explicitly report `isLiveVerification: false`.
- Live verification runs **only** via the admin-only read-only endpoint `POST /api/admin/sweep/aliexpress/live-test` with real server credentials and guarantees `productsPublishedDuringTest: 0`.

