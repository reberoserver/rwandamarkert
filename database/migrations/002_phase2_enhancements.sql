-- Rwanda MarketHub: Phase 2 PostgreSQL Enhancements Migration (002)
-- Adds stable external application identifiers, connector auth/extraction configs,
-- worker job queue fields, enriched price history tracking, and country/plan tables.

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(120) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS countries (
  code VARCHAR(8) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  default_currency VARCHAR(8) NOT NULL REFERENCES currencies(code),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  launch_phase VARCHAR(120) NOT NULL DEFAULT 'Planned'
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  target_audience VARCHAR(200) NOT NULL,
  monthly_price_rwf NUMERIC(12, 2) NOT NULL DEFAULT 0,
  max_listings INTEGER NOT NULL DEFAULT 25,
  csv_bulk_import BOOLEAN NOT NULL DEFAULT FALSE,
  market_intel_access BOOLEAN NOT NULL DEFAULT FALSE,
  commission_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 5.0
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_external_id ON users(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS subscription_plan_id VARCHAR(64) NOT NULL DEFAULT 'plan-starter';
CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_external_id ON vendors(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE stores ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stores_external_id ON stores(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE product_categories ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_external_id ON product_categories(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE products ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_external_id ON products(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS is_reported BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS report_reason TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_external_id ON product_listings(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS auth_config_json JSONB NOT NULL DEFAULT '{"type":"none"}'::jsonb;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS extraction_config_json JSONB NOT NULL DEFAULT '{"format":"json_feed"}'::jsonb;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS last_success_at TIMESTAMPTZ;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS consecutive_failures INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_connectors_external_id ON marketplace_connectors(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS trigger_source VARCHAR(32) NOT NULL DEFAULT 'manual';
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3;
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS timeout_ms INTEGER NOT NULL DEFAULT 15000;
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS cancel_requested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS duplicates_skipped INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scan_jobs ADD COLUMN IF NOT EXISTS stock_changes_detected INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_scan_jobs_external_id ON scan_jobs(external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scan_jobs_queue ON scan_jobs(status, next_retry_at);

ALTER TABLE price_history ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS product_id INTEGER REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS previous_price NUMERIC(14, 2);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS new_price NUMERIC(14, 2);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS original_currency VARCHAR(8);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS normalized_currency VARCHAR(8) NOT NULL DEFAULT 'RWF';
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS source VARCHAR(180);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS availability_before VARCHAR(32);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS availability_after VARCHAR(32);
CREATE UNIQUE INDEX IF NOT EXISTS idx_price_history_external_id ON price_history(external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_price_history_product ON price_history(product_id, recorded_at DESC);

ALTER TABLE product_matches ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE product_matches ADD COLUMN IF NOT EXISTS candidate_title VARCHAR(255);
ALTER TABLE product_matches ADD COLUMN IF NOT EXISTS image_similarity NUMERIC(5, 4);
ALTER TABLE product_matches ADD COLUMN IF NOT EXISTS reviewed_by_email VARCHAR(255);
ALTER TABLE product_matches ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_matches_external_id ON product_matches(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE favorites ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE price_alerts ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE searches ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_provider VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_external_id ON orders(external_id) WHERE external_id IS NOT NULL;

ALTER TABLE order_items ADD COLUMN IF NOT EXISTS product_name VARCHAR(255);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS external_id VARCHAR(120);

COMMIT;
