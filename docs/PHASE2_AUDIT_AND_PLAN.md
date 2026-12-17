# Rwanda MarketHub — Phase 2 Engineering Audit & Implementation Plan

Date: 2026-12-17  
Target Repository: `https://github.com/reberoserver/rwandamarkert` (`main`)

---

## Part 1: Current Implementation Audit

### 1. Persistence & Database Layer (`server/storage.ts`, `database/migrations/001_initial_schema.sql`)
- **Finding (Critical)**: While `/database/migrations/001_initial_schema.sql` defines 29 PostgreSQL tables, the active application (`server.ts`, `server/scanner.ts`, `scanner/worker.ts`) uses synchronous JSON file reads/writes in `/server/storage.ts` (`data/markethub-db.json`).
- **Gaps**:
  - No `pg` driver or `pg.Pool` connection pool exists.
  - No transaction boundaries (`BEGIN` / `COMMIT` / `ROLLBACK`), risking partial updates on order creation, inventory updates, and scan ingestion.
  - No migration runner (`migrate.ts`) or safe data migration script from `markethub-db.json` into PostgreSQL.
  - `price_history` table in `001_initial_schema.sql` lacks `previous_price`, `original_currency`, `normalized_currency`, `source`, `availability_before`, and `availability_after` columns.

### 2. Marketplace Scanning Engine (`server/scanner.ts`)
- **Finding (High)**: `server/scanner.ts` currently handles only a hardcoded local partner feed (`rwanda-partner-feed`), a `vendor_portal` count check, basic `{ items: [...] }` JSON parsing, and a passive JSON-LD regex counter on HTML responses.
- **Gaps**:
  - `MarketplaceConnector` lacks structured `authConfig` (e.g., Bearer/Header API key env var references), `extractionConfig` (JSON root path, field mapping, HTML/JSON-LD mode), `lastSuccessAt`, `lastError`, and `consecutiveFailures`.
  - No CSV URL feed ingestion, no Shopify `/products.json` / WooCommerce Store API / schema.org `Product` extraction for permitted public Rwandan stores.
  - No dedicated **Connector Test** (`dryRun: true`) endpoint or Super Admin test inspector showing raw sample extracted fields before persisting listings.

### 3. Rwanda Marketplace Source Audit (Empirically Verified 2026-12-17)
Live `robots.txt` and public endpoint inspection returned the following verified findings:
- **Kikuu Rwanda (`https://www.kikuu.com/robots.txt`)**: HTTP `200`, explicitly declares `User-agent: *` -> `Disallow: /` (plus blocks `/categories`, `/api/`, `/cart`, `/orders`). **Status**: `unavailable` for crawling; requires official partner API or authorized feed.
- **Gurisha (`https://gurisha.rw/robots.txt`)**: DNS/network fetch failed (`fetch failed`). **Status**: `unavailable`; requires verified domain/feed or merchant CSV onboarding.
- **Carisoko (`https://carisoko.com/robots.txt`)**: HTTP `403` Cloudflare anti-bot challenge (`Just a moment...`). **Status**: `unavailable`; anti-bot protections are never bypassed; requires authorized API/feed.
- **Vuba Vuba (`https://vubavuba.rw/robots.txt` & `/sitemap.xml`)**: Public website exposes `Disallow: /cgi-bin/` and a marketing landing page (`sitemap.xml` lists only `/`, `/#how-it-works`, `/privacy.html`, zero public `ld+json` product catalog). Catalog lives behind app/partner APIs. **Status**: `unavailable` until partner API key is configured.
- **Independent Rwandan Online Stores & Vendor Feeds**: Viable primary ingestion path via (a) authorized WooCommerce/Shopify/schema.org JSON-LD public feeds when `robots.txt` permits, (b) vendor-hosted JSON/CSV feed URLs, and (c) the Vendor Portal & Bulk CSV import workflow.

### 4. Background Worker (`scanner/worker.ts`)
- **Finding (High)**: `scanner/worker.ts` iterates over `isEnabled` connectors once sequentially and exits.
- **Gaps**:
  - No persistent `scan_jobs` queue (`queued`, `running`, `completed`, `unavailable`, `failed`, `cancelled`, `attempt_count`, `next_retry_at`, `timeout_ms`).
  - No scheduled execution loop (`--daemon` / interval polling alongside cron mode).
  - No automatic retries with exponential backoff, concurrency control, scan timeouts, or scan cancellation support.
  - No stock/availability transition logging (`availabilityBefore` -> `availabilityAfter`) or external listing duplicate detection across feeds.

### 5. Authentication & Security (`server/auth.ts`, `server.ts`, `server/domain.ts`, `server/storage.ts`)
- **Finding (Critical)**:
  - `server/auth.ts` falls back to an ephemeral in-memory key even when `NODE_ENV === 'production'`. Production must require a persistent `SESSION_SECRET` (>= 32 chars).
  - `server/storage.ts` seeds 4 demo accounts with hardcoded passwords and `server.ts` exposes `/api/auth/demo-session` unconditionally (even in production).
  - `server.ts` rate limiter keys solely by `req.ip` without account-level lockout or stricter brute-force throttling on login/admin-login.
  - `validateSafeExternalUrl` checks literal hostnames/IPs syntactically, but does not resolve DNS hostnames to detect private-IP DNS rebinding, nor validate redirect `Location` targets during outbound `fetch`.
  - Admin PATCH/POST routes (`settings`, `connectors`, `vendors`, `users`, `categories`) need tighter schema validation and strict enforcement against non-admin access or privilege escalation.

### 6. Product Intelligence (`server/domain.ts`, `server/ai.ts`)
- **Finding (Medium)**: `computeProductMatchScore` blocks brand, storage, RAM, screen size, weight, and tier conflicts well, but lacks:
  - Brand alias normalization (e.g., `Hewlett-Packard` -> `HP`, `Galaxy` -> `Samsung` context, `MacBook` -> `Apple`).
  - Unit normalization across metric variants (`1TB` <-> `1024GB`, `1kg` <-> `1000g`, `1.5L` <-> `1500ml`, `14"` <-> `14inch`).
  - Optional image fingerprint/URL filename similarity scoring when images are present.
  - Duplicate listing detection within the same store/marketplace and automatic creation of `pending_review` `product_matches` records when confidence sits in the uncertain band (`0.50`–`0.78`).

### 7. Price History & Provenance (`shared/types.ts`, `src/components/Charts.tsx`)
- **Finding (Medium)**: `PriceHistoryEntry` stores only `{ id, listingId, productId, price, currencyCode, normalizedRwf, recordedAt }`. It omits `previousPrice`, `newPrice`, `normalizedCurrency`, `source`, `availabilityBefore`, and `availabilityAfter`.
- **UI**: Must distinguish `verified_vendor` / `authorized_feed` vs `demo_catalog` transparently on price history charts and market trend panels, never labeling demo seed data as live external marketplace scrapes.

### 8. Production Readiness & Documentation
- Missing `migrate` / `migrate:json` / `worker` / `test:all` npm scripts.
- Missing step-by-step Linux VPS (Ubuntu + Nginx + systemd + PostgreSQL) and cPanel (Node.js Selector / Phusion Passenger + PostgreSQL + Cron) deployment runbooks.

---

## Part 2: Prioritized Implementation Plan

| Priority | Workstream | Key Deliverables |
| :--- | :--- | :--- |
| **P0** | PostgreSQL Migration & Repository Layer | Install `pg` & `@types/pg`; add `002_phase2_enhancements.sql`; create `server/db/pool.ts`, async `MarketHubRepository`, `PostgresRepository` (with transactions & error handling), `DevPreviewRepository` (dev-only fallback), `database/migrate.ts`, `database/migrate-json-to-pg.ts`, `database/seed.ts`. |
| **P0** | Auth & Security Hardening | Enforce persistent `SESSION_SECRET` in production; remove demo seed accounts & `/api/auth/demo-session` in production; add login lockout & strict admin validation; upgrade SSRF guard with DNS resolution IP checks and manual redirect-chain validation; write `server/security.test.ts`. |
| **P1** | Modular Marketplace Scanner & Rwanda Sources | Upgrade `MarketplaceConnector` (`authConfig`, `extractionConfig`, `lastSuccessAt`, `lastError`, `healthStatus`); support JSON feed, official API, vendor feed, CSV URL, and permitted public schema.org/Shopify/WooCommerce extraction; record accurate Rwanda source statuses; add `/api/admin/connectors/:id/test` + Super Admin Connector Test panel. |
| **P1** | Background Worker & Job Queue | Upgrade `scanner/worker.ts` with persistent `scan_jobs` queue, `--daemon` scheduler, concurrency limits, timeouts, cancellation (`POST /api/scanner/jobs/:id/cancel`), exponential backoff retries, price/stock change detection, and duplicate checks. |
| **P2** | Product Matching & Price History | Extend `domain.ts` with brand aliases, metric unit normalization, image similarity scoring, duplicate detection, and uncertain-match review queue creation; upgrade `PriceHistoryEntry` and chart tooltips/provenance badges. |
| **P2** | Production Readiness & Deployment Docs | Update `/api/health` (real DB ping), `.env.example`, `package.json`, `README.md`, `/docs/DEPLOYMENT_VPS_CPANEL.md`; run full test suite (`domain`, `matching`, `security`, `scanner`, `repository`), `tsc --noEmit`, `vite build`, and headless browser verification. |
