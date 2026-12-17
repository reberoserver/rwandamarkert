-- Phase 8 Migration: Product Sweep, 15% Automatic Markup, Rwanda Free Shipping Verification & Auto-Publishing
-- Idempotent migration compatible with single-transaction database/migrate.ts runner (no BEGIN/COMMIT).

CREATE TABLE IF NOT EXISTS sweep_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  default_markup_percent NUMERIC(6, 2) NOT NULL DEFAULT 15.00 CHECK (default_markup_percent >= 0 AND default_markup_percent <= 500),
  rounding_mode TEXT NOT NULL DEFAULT 'none' CHECK (rounding_mode IN ('none', 'nearest_whole', 'nearest_10', 'nearest_100', 'psychological_99')),
  category_markup_overrides_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  publishing_mode TEXT NOT NULL DEFAULT 'MANUAL_APPROVAL' CHECK (publishing_mode IN ('MANUAL_APPROVAL', 'AUTO_PUBLISH')),
  auto_publish_require_free_rwanda BOOLEAN NOT NULL DEFAULT FALSE,
  monitor_interval_minutes INTEGER NOT NULL DEFAULT 360 CHECK (monitor_interval_minutes >= 15),
  max_requests_per_minute INTEGER NOT NULL DEFAULT 12 CHECK (max_requests_per_minute >= 1 AND max_requests_per_minute <= 120),
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO sweep_settings (
  id,
  default_markup_percent,
  rounding_mode,
  publishing_mode,
  auto_publish_require_free_rwanda,
  monitor_interval_minutes,
  max_requests_per_minute
)
VALUES ('default', 15.00, 'none', 'MANUAL_APPROVAL', FALSE, 360, 12)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS sweep_jobs (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  source_url TEXT NOT NULL,
  source_platform TEXT NOT NULL CHECK (source_platform IN ('aliexpress', 'authorized_feed', 'unsupported')),
  source_type TEXT NOT NULL CHECK (source_type IN ('product', 'store', 'category', 'collection', 'feed', 'monitor')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'partial', 'failed', 'awaiting_credentials', 'blocked')),
  connector_key TEXT NOT NULL DEFAULT '',
  publish_mode TEXT NOT NULL DEFAULT 'MANUAL_APPROVAL' CHECK (publish_mode IN ('MANUAL_APPROVAL', 'AUTO_PUBLISH')),
  target_country TEXT NOT NULL DEFAULT 'RW',
  markup_percent NUMERIC(6, 2) NOT NULL DEFAULT 15.00,
  items_found INTEGER NOT NULL DEFAULT 0,
  items_imported INTEGER NOT NULL DEFAULT 0,
  duplicates_detected INTEGER NOT NULL DEFAULT 0,
  free_rwanda_count INTEGER NOT NULL DEFAULT 0,
  paid_shipping_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  logs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  actor_email TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sweep_imported_products (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  sweep_job_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  supplier_platform TEXT NOT NULL CHECK (supplier_platform IN ('aliexpress', 'authorized_feed', 'unsupported')),
  supplier_product_id TEXT NOT NULL,
  sku TEXT,
  gtin TEXT,
  canonical_url TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  images_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  category_id TEXT NOT NULL,
  category_slug TEXT NOT NULL,
  category_name TEXT NOT NULL,
  variants_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_sizes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_colors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  supplier_price NUMERIC(14, 2) NOT NULL CHECK (supplier_price >= 0),
  supplier_currency TEXT NOT NULL DEFAULT 'USD',
  markup_percent NUMERIC(6, 2) NOT NULL DEFAULT 15.00 CHECK (markup_percent >= 0),
  markup_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  displayed_price NUMERIC(14, 2) NOT NULL CHECK (displayed_price >= 0),
  displayed_currency TEXT NOT NULL DEFAULT 'USD',
  rounding_rule TEXT NOT NULL DEFAULT 'nearest_whole',
  seller_name TEXT,
  seller_rating NUMERIC(3, 2),
  source_url TEXT NOT NULL,
  affiliate_url TEXT NOT NULL,
  availability TEXT NOT NULL DEFAULT 'in_stock' CHECK (availability IN ('in_stock', 'low_stock', 'out_of_stock', 'unavailable')),
  stock_quantity INTEGER,
  rwanda_shipping_status TEXT NOT NULL DEFAULT 'SHIPPING_UNVERIFIED' CHECK (rwanda_shipping_status IN ('FREE_TO_RWANDA', 'PAID_SHIPPING', 'SHIPPING_UNAVAILABLE', 'SHIPPING_UNVERIFIED')),
  shipping_cost NUMERIC(12, 2),
  shipping_currency TEXT NOT NULL DEFAULT 'USD',
  shipping_destination TEXT NOT NULL DEFAULT 'RW',
  free_shipping_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  free_shipping_condition TEXT,
  free_shipping_min_order_usd NUMERIC(10, 2),
  free_shipping_min_qty INTEGER,
  shipping_method TEXT NOT NULL DEFAULT '',
  delivery_restrictions TEXT,
  estimated_delivery_min_days INTEGER,
  estimated_delivery_max_days INTEGER,
  import_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (import_status IN ('pending_review', 'approved', 'rejected', 'published', 'unavailable')),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_of_id TEXT,
  validation_errors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_reason TEXT,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_product_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sweep_price_history (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  imported_product_id TEXT NOT NULL,
  supplier_price NUMERIC(14, 2) NOT NULL,
  displayed_price NUMERIC(14, 2) NOT NULL,
  currency_code TEXT NOT NULL DEFAULT 'USD',
  rwanda_shipping_status TEXT NOT NULL,
  shipping_cost NUMERIC(12, 2),
  availability TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sweep_monitor_alerts (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  imported_product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('free_shipping_withdrawn', 'price_changed', 'became_unavailable', 'fetch_failed')),
  previous_value TEXT NOT NULL DEFAULT '',
  next_value TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Extend international_products safely to store markup & sweep attributes alongside existing records
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS supplier_price NUMERIC(14, 2);
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS supplier_currency TEXT;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS markup_percent NUMERIC(6, 2);
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS markup_amount NUMERIC(14, 2);
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS displayed_price NUMERIC(14, 2);
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS rwanda_shipping_status TEXT;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS variants_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS sku TEXT;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS gtin TEXT;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS seller_name TEXT;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS seller_rating NUMERIC(3, 2);
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS stock_quantity INTEGER;
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS import_status TEXT DEFAULT 'published';
ALTER TABLE international_products ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_sweep_jobs_created ON sweep_jobs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sweep_items_status ON sweep_imported_products (import_status, rwanda_shipping_status);
CREATE INDEX IF NOT EXISTS idx_sweep_items_source_id ON sweep_imported_products (supplier_id, supplier_product_id);
CREATE INDEX IF NOT EXISTS idx_sweep_items_published ON sweep_imported_products (is_published, published_product_id);
CREATE INDEX IF NOT EXISTS idx_sweep_history_item ON sweep_price_history (imported_product_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_sweep_alerts_created ON sweep_monitor_alerts (resolved, created_at DESC);
