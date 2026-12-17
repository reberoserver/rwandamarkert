# Rwanda MarketHub

**Every Marketplace. One Search.**

An e-commerce aggregation, price comparison, and market intelligence platform built for Rwanda with regional expansion across East and Central Africa (Uganda, Kenya, Tanzania, Burundi, DRC).

## Key Capabilities

- **PostgreSQL-Backed Persistence**: Transactional `pg.Pool` repository layer (`server/repositories/postgres.ts`), idempotent SQL migrations (`npm run migrate`), reference seeding (`npm run seed`), and JSON-to-PostgreSQL data migration (`npm run migrate:json`).
- **Modular Marketplace Scanner & Worker Queue**: Supports authorized JSON feeds, official partner APIs (`bearer_env`, `header_env`, `query_env`, `basic_env`), Shopify `/products.json`, WooCommerce Store API, HTML `schema.org` JSON-LD, remote CSV feeds, and vendor portal uploads with `robots.txt` compliance, SSRF + DNS protection, rate limiting, exponential backoff retries, timeouts, and Super Admin dry-run **Connector Testing**.
- **Honest Rwanda Source Coverage**: Verified access status for `Kikuu`, `Gurisha`, `Vuba Vuba`, and `Carisoko` (kept `unavailable` until official partner feeds/credentials are supplied), paired with verified merchant onboarding and CSV imports.
- **Product Intelligence & Price History**: Brand alias normalization, storage/RAM/weight/volume/screen conflict guards, image similarity scoring, URL canonicalization, duplicate listing detection, and full price/availability transition history.
- **Security Hardening**: Mandatory 32+ char `SESSION_SECRET` in production, demo evaluation sessions disabled in production (`NODE_ENV=production`), `scrypt` password hashing, brute-force exponential login lockout, and audit trails.

## Local Installation & Running

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env`:
   - Configure `DATABASE_URL` (or `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`) for PostgreSQL.
   - Set `SESSION_SECRET` (`openssl rand -hex 32`) — mandatory when `NODE_ENV=production`.
   - Optionally set `GEMINI_API_KEY` for Gemini-backed product matching & market briefs.

3. **Run PostgreSQL migrations and seed reference data**:
   ```bash
   npm run migrate
   npm run seed
   ```

4. **Run automated tests**:
   ```bash
   npm test
   ```

5. **Start the full-stack application** (port `3000`):
   ```bash
   npm run dev
   ```

6. **Run the standalone scanning worker** (independently of the web server):
   ```bash
   npm run worker
   # Or run continuously as a queue daemon:
   npx tsx scanner/worker.ts --daemon
   ```

## Production & Linux VPS / cPanel Deployment

See `/docs/DEPLOYMENT_VPS_CPANEL.md` for complete Ubuntu Linux VPS (`PostgreSQL + Nginx + systemd/cron`) and cPanel (`Node.js Selector + PostgreSQL + Cron`) instructions, including migrating legacy Phase 1 JSON data (`npm run migrate:json -- --skip-demo`).
