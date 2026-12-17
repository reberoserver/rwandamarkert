-- Rwanda MarketHub: Initial PostgreSQL Relational Schema Migration (001)
-- Supports Rwanda-first aggregation with East/Central African regional expansion.

BEGIN;

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  country_code VARCHAR(8) NOT NULL DEFAULT 'RW',
  preferred_currency VARCHAR(8) NOT NULL DEFAULT 'RWF',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS currencies (
  code VARCHAR(8) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  symbol VARCHAR(16) NOT NULL,
  decimal_places SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exchange_rates (
  id SERIAL PRIMARY KEY,
  base_currency VARCHAR(8) NOT NULL REFERENCES currencies(code),
  quote_currency VARCHAR(8) NOT NULL REFERENCES currencies(code),
  rate NUMERIC(18, 8) NOT NULL CHECK (rate > 0),
  source VARCHAR(120) NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (base_currency, quote_currency)
);

CREATE TABLE IF NOT EXISTS vendors (
  id SERIAL PRIMARY KEY,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  business_name VARCHAR(200) NOT NULL,
  registration_number VARCHAR(120),
  contact_email VARCHAR(255) NOT NULL,
  contact_phone VARCHAR(64),
  country_code VARCHAR(8) NOT NULL DEFAULT 'RW',
  city VARCHAR(120) NOT NULL DEFAULT 'Kigali',
  verification_status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
  internal_checkout_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_vendors_status ON vendors(verification_status) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS stores (
  id SERIAL PRIMARY KEY,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  slug VARCHAR(200) NOT NULL UNIQUE,
  description TEXT,
  website_url TEXT,
  logo_url TEXT,
  banner_url TEXT,
  location_label VARCHAR(160) NOT NULL DEFAULT 'Kigali, Rwanda',
  country_code VARCHAR(8) NOT NULL DEFAULT 'RW',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS marketplaces (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  base_url TEXT NOT NULL,
  country_code VARCHAR(8) NOT NULL DEFAULT 'RW',
  access_mode VARCHAR(40) NOT NULL CHECK (access_mode IN ('official_api', 'authorized_feed', 'authorized_public', 'csv_import', 'vendor_portal')),
  status VARCHAR(32) NOT NULL DEFAULT 'unavailable' CHECK (status IN ('active', 'paused', 'unavailable', 'error')),
  status_note TEXT,
  robots_txt_respected BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marketplace_connectors (
  id SERIAL PRIMARY KEY,
  marketplace_id INTEGER NOT NULL REFERENCES marketplaces(id) ON DELETE CASCADE,
  connector_key VARCHAR(100) NOT NULL UNIQUE,
  endpoint_url TEXT,
  scan_interval_minutes INTEGER NOT NULL DEFAULT 1440,
  max_products_per_scan INTEGER NOT NULL DEFAULT 100,
  max_requests_per_minute INTEGER NOT NULL DEFAULT 10,
  auto_retry BOOLEAN NOT NULL DEFAULT TRUE,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_scan_at TIMESTAMPTZ,
  last_health_status VARCHAR(32) NOT NULL DEFAULT 'unavailable',
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scan_jobs (
  id SERIAL PRIMARY KEY,
  connector_id INTEGER NOT NULL REFERENCES marketplace_connectors(id) ON DELETE CASCADE,
  triggered_by_user_id INTEGER REFERENCES users(id),
  status VARCHAR(32) NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'unavailable', 'failed', 'cancelled')),
  products_discovered INTEGER NOT NULL DEFAULT 0,
  products_updated INTEGER NOT NULL DEFAULT 0,
  price_changes_detected INTEGER NOT NULL DEFAULT 0,
  unavailable_marked INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_scan_jobs_connector ON scan_jobs(connector_id, started_at DESC);

CREATE TABLE IF NOT EXISTS scan_logs (
  id SERIAL PRIMARY KEY,
  scan_job_id INTEGER NOT NULL REFERENCES scan_jobs(id) ON DELETE CASCADE,
  level VARCHAR(16) NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  message TEXT NOT NULL,
  context_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_categories (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  parent_id INTEGER REFERENCES product_categories(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  canonical_slug VARCHAR(220) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  brand VARCHAR(120) NOT NULL,
  model_code VARCHAR(120),
  normalized_specs_key VARCHAR(255) NOT NULL,
  category_id INTEGER NOT NULL REFERENCES product_categories(id),
  description TEXT NOT NULL,
  specs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  search_count INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_products_search ON products USING GIN (to_tsvector('english', name || ' ' || brand || ' ' || description));
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS product_images (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  alt_text VARCHAR(255),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS product_variants (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku VARCHAR(120) NOT NULL,
  variant_label VARCHAR(160) NOT NULL,
  attributes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (product_id, sku)
);

CREATE TABLE IF NOT EXISTS product_listings (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  marketplace_id INTEGER REFERENCES marketplaces(id),
  store_id INTEGER REFERENCES stores(id),
  external_listing_id VARCHAR(180),
  seller_name VARCHAR(180) NOT NULL,
  seller_location VARCHAR(160) NOT NULL,
  country_code VARCHAR(8) NOT NULL DEFAULT 'RW',
  raw_title VARCHAR(255) NOT NULL,
  product_url TEXT NOT NULL,
  condition VARCHAR(32) NOT NULL DEFAULT 'new' CHECK (condition IN ('new', 'refurbished', 'used')),
  availability VARCHAR(32) NOT NULL DEFAULT 'in_stock' CHECK (availability IN ('in_stock', 'low_stock', 'out_of_stock', 'unavailable')),
  stock_quantity INTEGER,
  current_price NUMERIC(14, 2) NOT NULL CHECK (current_price >= 0),
  original_price NUMERIC(14, 2),
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  data_provenance VARCHAR(32) NOT NULL CHECK (data_provenance IN ('verified_vendor', 'authorized_feed', 'demo_catalog')),
  purchase_channel VARCHAR(32) NOT NULL CHECK (purchase_channel IN ('external_seller', 'internal_checkout')),
  is_sponsored BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  last_scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_listings_product ON product_listings(product_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_listings_country ON product_listings(country_code, availability) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS product_matches (
  id SERIAL PRIMARY KEY,
  canonical_product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES product_listings(id) ON DELETE CASCADE,
  confidence_score NUMERIC(5, 4) NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 1),
  match_method VARCHAR(32) NOT NULL CHECK (match_method IN ('gemini_ai', 'deterministic_spec', 'manual_admin')),
  status VARCHAR(32) NOT NULL DEFAULT 'pending_review' CHECK (status IN ('approved', 'pending_review', 'rejected')),
  rationale TEXT,
  reviewed_by_user_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (canonical_product_id, listing_id)
);

CREATE TABLE IF NOT EXISTS price_history (
  id SERIAL PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES product_listings(id) ON DELETE CASCADE,
  price NUMERIC(14, 2) NOT NULL CHECK (price >= 0),
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  normalized_rwf NUMERIC(16, 2) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_price_history_listing ON price_history(listing_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS favorites (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS price_alerts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  target_price NUMERIC(14, 2) NOT NULL CHECK (target_price > 0),
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_triggered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS searches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  query_text VARCHAR(255) NOT NULL,
  country_code VARCHAR(8) NOT NULL DEFAULT 'RW',
  results_count INTEGER NOT NULL DEFAULT 0,
  searched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_searches_time ON searches(searched_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  notification_type VARCHAR(48) NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id SERIAL PRIMARY KEY,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  plan_code VARCHAR(64) NOT NULL,
  monthly_price NUMERIC(12, 2) NOT NULL,
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  status VARCHAR(32) NOT NULL CHECK (status IN ('active', 'trialing', 'past_due', 'cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  renews_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  customer_user_id INTEGER NOT NULL REFERENCES users(id),
  vendor_id INTEGER NOT NULL REFERENCES vendors(id),
  status VARCHAR(32) NOT NULL CHECK (status IN ('pending', 'paid', 'processing', 'shipped', 'delivered', 'refunded', 'cancelled')),
  subtotal_amount NUMERIC(14, 2) NOT NULL,
  commission_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14, 2) NOT NULL,
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  shipping_address TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES product_listings(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14, 2) NOT NULL,
  line_total NUMERIC(14, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider VARCHAR(64) NOT NULL,
  provider_reference VARCHAR(180),
  amount NUMERIC(14, 2) NOT NULL,
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  status VARCHAR(32) NOT NULL CHECK (status IN ('initiated', 'succeeded', 'failed', 'refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS commissions (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id),
  rate_percent NUMERIC(5, 2) NOT NULL,
  amount NUMERIC(14, 2) NOT NULL,
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  status VARCHAR(32) NOT NULL DEFAULT 'accrued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(id),
  actor_email VARCHAR(255),
  action VARCHAR(120) NOT NULL,
  target_type VARCHAR(80) NOT NULL,
  target_id VARCHAR(120) NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(120) PRIMARY KEY,
  setting_value JSONB NOT NULL,
  updated_by_user_id INTEGER REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
