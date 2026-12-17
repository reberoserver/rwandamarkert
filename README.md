# Rwanda MarketHub

**Every Marketplace. One Search.**

An e-commerce aggregation, price comparison, and market intelligence platform built for Rwanda with regional expansion across East and Central Africa (Uganda, Kenya, Tanzania, Burundi, DRC).

## Key Capabilities

- **Unified Marketplace & Price Comparison**: Search across verified local vendors and authorized marketplace feeds with RWF, USD, KES, UGX, and TZS conversion, seller comparison tables, historical price charts, and clear distinction between external seller links and internal checkout listings.
- **AI Product Matching Engine**: Combines Gemini (`@google/genai` Interactions API) with deterministic specification conflict detection so equivalent listings are grouped while distinct specs (e.g., `256GB` vs `512GB`) are never merged.
- **Multi-Marketplace Connector Framework**: Independently configurable connectors for Rwandan marketplaces (`Kikuu`, `Gurisha`, `Vuba Vuba`, `Carisoko`, independent stores, and authorized JSON/CSV feeds) respecting `robots.txt`, rate limits, and honest `unavailable` reporting.
- **Market Trends & Research**: AutoDS-inspired analytics showing observed search demand, price drops, competition density, and category distributions.
- **Vendor, Customer & Super Admin Portals**: Full RBAC (`super_admin`, `admin`, `vendor`, `customer`, `market_researcher`), CSV bulk imports, price alerts, internal checkout foundation, regional expansion controls, and immutable audit logs.

## Local Installation & Running

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and configure:
   - `GEMINI_API_KEY` (optional; enables Gemini-backed product matching & market briefs—falls back cleanly to deterministic spec matching when unset)
   - `ADMIN_PASSCODE` (optional; if unset, claim Super Admin access via the first-run setup form in the Sign In modal)

3. **Run unit tests**:
   ```bash
   npm test
   ```

4. **Start the full-stack application** (port `3000`):
   ```bash
   npm run dev
   ```

5. **Run the standalone scanning worker** (independently deployable):
   ```bash
   npx tsx scanner/worker.ts
   ```

## Production & Linux VPS / cPanel Deployment

1. Provision PostgreSQL 15+ and apply `/database/migrations/001_initial_schema.sql`.
2. Build the frontend bundle:
   ```bash
   npm run build
   ```
3. Start the Node.js server (`PORT=3000`):
   ```bash
   NODE_ENV=production npm run start
   ```
4. Schedule `npx tsx scanner/worker.ts` on a cron interval (e.g., every 6 hours) to execute enabled connectors independently of the web process.
