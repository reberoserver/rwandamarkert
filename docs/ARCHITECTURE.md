# Rwanda MarketHub — Technical Architecture & System Blueprint

Tagline: **"Every Marketplace. One Search."**

---

## 1. Complete Technical Architecture

Rwanda MarketHub is organized as a modular, multi-tenant e-commerce aggregation and market intelligence platform:

1. **Client Application (`src/`)**: React 19 + TypeScript + Tailwind CSS SPA providing the Public Marketplace, Product Comparison Engine, AutoDS-inspired Market Trends Console, Customer Watchlist & Cart Portal, Vendor Store & CSV Portal, and Super Admin Governance Console.
2. **Backend API & Persistence (`server.ts`, `server/`, `database/`)**: Express + TypeScript REST API enforcing `scrypt` credential hashing, HMAC-signed Bearer authentication, brute-force login lockout, RBAC guards, SSRF + DNS redirect validation, and transactional `pg.Pool` PostgreSQL persistence (`server/repositories/postgres.ts` backed by `/database/migrations/001_initial_schema.sql` and `002_phase2_enhancements.sql`, with an isolated non-production preview repository when Postgres env vars are absent).
3. **AI Product Matching & Intelligence (`server/ai.ts`, `server/domain.ts`)**: Server-side `@google/genai` (`gemini-4-hydrogen` via Interactions API) paired with deterministic brand-alias, RAM/storage/weight/volume/screen conflict guards, image URL similarity, and URL canonicalization.
4. **Standalone Scanning Worker (`server/scanner.ts` & `scanner/worker.ts`)**: Independently deployable queue worker supporting persistent `scan_jobs`, concurrency controls, timeouts, exponential backoff retries, job cancellation, official APIs (env-var credential refs), authorized JSON/Shopify/WooCommerce/HTML-LD/CSV feeds, `robots.txt` inspection, and dry-run connector testing.

---

## 2. Database Relationship Diagram (29 Core Tables)

```text
roles ──< role_permissions >── permissions
  │
  └──< users ──< vendors ──< stores ──< product_listings
         │         │                        │
         │         ├──< subscriptions       ├──> products ──> product_categories
         │         └──< commissions         │       ├──< product_images
         │                                  │       └──< product_variants
         ├──< favorites ────────────────────┤
         ├──< price_alerts ─────────────────┤
         ├──< searches                      ├──< product_matches
         ├──< notifications                 └──< price_history
         ├──< orders ──< order_items
         │      └──< payments
         └──< audit_logs

marketplaces ──< marketplace_connectors ──< scan_jobs ──< scan_logs
currencies ──< exchange_rates
system_settings (standalone configuration KV)
```

All 29 tables are formally defined with foreign keys, full-text GIN indexes, partial soft-delete indexes, and check constraints in `/database/migrations/001_initial_schema.sql`.

---

## 3. Folder Structure

```text
/
├── database/
│   └── migrations/
│       └── 001_initial_schema.sql     # Complete 29-table PostgreSQL DDL
├── docs/
│   └── ARCHITECTURE.md                # Full architecture, ERD, API & deployment spec
├── scanner/
│   └── worker.ts                      # Standalone CLI / cron scanning worker
├── server/
│   ├── ai.ts                          # Server-side Gemini AI matching & market briefs
│   ├── auth.ts                        # scrypt password hashing, Bearer tokens, RBAC, Admin claim
│   ├── domain.ts                      # Pure currency, spec normalization, matching & SSRF logic
│   ├── domain.test.ts                 # node:test deterministic unit tests
│   ├── scanner.ts                     # Connector framework, robots.txt check, CSV/feed ingestion
│   └── storage.ts                     # Persistent atomic store & initial Rwanda catalog
├── shared/
│   └── types.ts                       # Shared domain & API contracts
├── src/
│   ├── components/
│   │   ├── Charts.tsx                 # SVG price history, category & competition charts
│   │   ├── MarketplaceView.tsx        # Search, filters, product cards & comparison modal
│   │   ├── TrendsView.tsx             # AutoDS-style research dashboard & AI market briefs
│   │   ├── CustomerDashboard.tsx      # Favorites, price alerts, compare list, cart & orders
│   │   ├── VendorDashboard.tsx        # Store registration, product CRUD, CSV bulk import, orders
│   │   ├── AdminDashboard.tsx         # 15-section Super Admin console, connectors & audit logs
│   │   └── AuthModal.tsx              # Login, registration & first-run Admin bootstrap claim
│   ├── utils/
│   │   └── format.ts                  # Currency formatting & safe URL helpers
│   ├── App.tsx                        # Top Bar, Workspace Toolbar & view orchestration
│   └── index.css                      # Tailwind v4 & typography tokens
├── server.ts                          # Express API server + Vite SSR/dev middleware
├── .env.example                       # Runtime environment template
└── README.md                          # Installation, worker & VPS/cPanel deployment guide
```

---

## 4. API Endpoint Specification

| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server health check |
| `GET` | `/api/bootstrap` | Public | Initial catalog, categories, currencies, rates, countries, connectors & plans |
| `GET` | `/api/products` | Public | Filtered & sorted product search (`q`, `category`, `brand`, `country`, `condition`, `availability`, `minPrice`, `maxPrice`, `sort`) |
| `GET` | `/api/products/:id` | Public | Product detail, seller listings, price analytics & price history |
| `GET` | `/api/trends` | Public | Observed search volume, price drops, competition & category analytics |
| `GET` | `/api/feeds/demo-rwanda-partner` | Public | Local authorized partner JSON feed endpoint for live scanner verification |
| `GET` | `/api/auth/admin-status` | Public | Check if Super Admin passcode or claimed hash is configured |
| `POST` | `/api/auth/claim-admin` | Public (1-time) | First-run Super Admin password claim when `ADMIN_PASSCODE` is unset |
| `POST` | `/api/auth/register` | Public | Register Customer, Vendor, or Market Researcher account |
| `POST` | `/api/auth/login` | Public | Authenticate user and issue Bearer session token |
| `GET` | `/api/auth/me` | Authenticated | Fetch current user profile & notifications |
| `POST` | `/api/customer/favorites` | Authenticated | Toggle saved product |
| `POST` | `/api/customer/alerts` | Authenticated | Create or toggle target price alert |
| `POST` | `/api/customer/orders` | Authenticated | Create internal checkout order for platform-enabled vendor listings |
| `POST` | `/api/vendor/store` | Vendor / Admin | Register or update vendor & store profile |
| `POST` | `/api/vendor/products` | Vendor / Admin | Upload single product listing (triggers price history snapshot) |
| `POST` | `/api/vendor/import-csv` | Vendor / Admin | Validate & bulk import CSV listings |
| `PATCH` | `/api/vendor/listings/:id` | Vendor / Admin | Update inventory quantity, availability, or price |
| `POST` | `/api/scanner/run` | Admin | Execute authorized connector scan (respects `robots.txt` & rate limits) |
| `POST` | `/api/ai/match` | Admin / Researcher | Run AI + deterministic spec matching between listings |
| `POST` | `/api/ai/market-brief` | Authenticated | Generate Gemini-backed market intelligence brief from observed data |
| `PATCH` | `/api/admin/vendors/:id` | Admin | Approve, reject, or suspend vendor (writes Audit Log) |
| `PATCH` | `/api/admin/listings/:id` | Admin | Approve or flag product listing (writes Audit Log) |
| `PATCH` | `/api/admin/connectors/:id` | Admin | Configure scan frequency, rate limits, URL & enabled flag |
| `POST` | `/api/admin/matches/:id` | Admin | Approve or reject matched product grouping |
| `PATCH` | `/api/admin/settings` | Admin | Update commissions, currencies, exchange rates & regional countries |

---

## 5. User Journey Diagrams

### Customer Search & Price Comparison
```text
[Search "Galaxy S24 Ultra"] -> [Filter by Kigali / Condition / Max RWF]
  -> [Select Canonical Product] -> [Compare 3 Sellers + Price History Chart]
  -> [Visit External Store OR Add Internal Vendor Listing to Cart]
  -> [Set Price Drop Alert in RWF/USD]
```

### Vendor Onboarding & Bulk Import
```text
[Register Vendor Account] -> [Submit Business & Store Profile]
  -> [Admin Approves Vendor (Audit Logged)] -> [Upload Product or Bulk CSV]
  -> [Listings Indexed + Price History Initialized] -> [Track Views & Orders]
```

### Authorized Marketplace Scanning & AI Matching
```text
[Admin Triggers Connector] -> [SSRF + Allowlist Check] -> [robots.txt Check]
  -> [Authorized Feed / Public Endpoint?]
       ├─ No  -> [Mark Connector "Unavailable" + Log Reason (Zero Fake Data)]
       └─ Yes -> [Extract Listings + Detect Price Changes + Trigger Alerts]
                 -> [AI Matching Engine Checks Brand/Model/Specs -> Group or Reject]
```

---

## 6. Connector Architecture

Every marketplace source is modeled as an independent `MarketplaceConnector`:
- **`official_api`**: Uses partner API credentials configured via server environment variables.
- **`authorized_feed`**: Fetches structured JSON or XML product feeds from verified partner URLs.
- **`authorized_public`**: Inspects `robots.txt`, honors `maxRequestsPerMinute`, parses public `application/ld+json` (`schema.org/Product`), and stops immediately if access is blocked or CAPTCHA-protected.
- **`csv_import` / `vendor_portal`**: Enables verified Rwandan merchants to push structured inventory directly.

Connectors without authorized access (`Kikuu`, `Gurisha`, `Vuba Vuba`, `Carisoko` prior to partner credentials) remain honestly marked `unavailable` with diagnostic notes.

---

## 7. Deployment Strategy

- **AI Studio / Cloud Run**: Single Node.js service (`npm run build && npm run start`) serving `/api/*` and bundled Vite assets on port `3000`.
- **Linux VPS / cPanel Node.js App**:
  1. Provision PostgreSQL 15+ and apply `database/migrations/001_initial_schema.sql`.
  2. Set `GEMINI_API_KEY`, `ADMIN_PASSCODE`, and `PORT=3000` in environment config.
  3. Build frontend (`npm run build`) and run `npm run start` under PM2 / systemd / cPanel Passenger.
  4. Schedule `npx tsx scanner/worker.ts` via cron or systemd timer to run independently of the web server.

---

## 8. Development Milestones

- **Phase 1 (Foundation)**: Schema, auth, RBAC, public catalog, search/filters, Admin dashboard.
- **Phase 2 (Connectors)**: Modular connector framework, authorized partner feed, CSV bulk import, scan history & error logging.
- **Phase 3 (Intelligence)**: AI + spec-safe product matching, multi-currency price comparison, historical price charts, Market Trends dashboard.
- **Phase 4 (Business System)**: Vendor registration, store profiles, inventory management, subscription plans, internal checkout & commissions.
- **Phase 5 (Automation)**: Standalone scanning worker CLI, configurable schedules, rate limiting, price-drop alert notifications.
- **Phase 6 (African Expansion)**: Multi-country switcher (Rwanda, Uganda, Kenya, Tanzania, Burundi, DRC) and real-time normalized currency conversions (`RWF`, `USD`, `KES`, `UGX`, `TZS`).
