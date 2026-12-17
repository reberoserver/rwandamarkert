-- Phase 9 Migration: Autonomous AliExpress Product Discovery, Unified Marketplace Integration & Rwanda Free-Shipping Publishing
-- Idempotent migration compatible with single-transaction database/migrate.ts runner (no top-level BEGIN/COMMIT).

-- 1. Seed missing canonical MarketHub categories cleanly (no duplicates via slug / external_id)
INSERT INTO product_categories (external_id, slug, name, sort_order)
VALUES
  ('cat-smartphones', 'smartphones', 'Phones & Electronics', 1),
  ('cat-laptops', 'laptops', 'Computers & Accessories', 2),
  ('cat-audio', 'audio', 'Audio & Accessories', 3),
  ('cat-energy', 'solar-energy', 'Solar & Backup Power', 4),
  ('cat-coffee', 'rwanda-origin', 'Rwanda Origin & Food', 5),
  ('cat-appliances', 'home-appliances', 'Home & Kitchen', 6),
  ('cat-fashion', 'fashion-clothing', 'Fashion & Clothing', 7),
  ('cat-shoes', 'shoes-accessories', 'Shoes & Accessories', 8),
  ('cat-beauty', 'beauty-personal-care', 'Beauty & Personal Care', 9),
  ('cat-baby', 'baby-childrens-products', 'Baby & Children''s Products', 10),
  ('cat-sports', 'sports-outdoor', 'Sports & Outdoor', 11),
  ('cat-automotive', 'automotive-accessories', 'Automotive Accessories', 12),
  ('cat-tools', 'tools-hardware', 'Tools & Hardware', 13),
  ('cat-toys', 'toys-hobbies', 'Toys & Hobbies', 14),
  ('cat-office', 'office-supplies', 'Office Supplies', 15),
  ('cat-pets', 'pet-supplies', 'Pet Supplies', 16)
ON CONFLICT (slug) DO UPDATE SET
  external_id = COALESCE(product_categories.external_id, EXCLUDED.external_id);

-- 2. Configurable & expandable Autonomous Discovery Categories
CREATE TABLE IF NOT EXISTS discovery_categories (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  aliexpress_category_id TEXT NOT NULL,
  markethub_category_slug TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  last_discovered_at TIMESTAMPTZ,
  last_item_count INTEGER NOT NULL DEFAULT 0,
  last_free_rwanda_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO discovery_categories (
  external_id,
  slug,
  name,
  aliexpress_category_id,
  markethub_category_slug,
  keywords,
  is_enabled,
  sort_order
)
VALUES
  ('dcat-phones-electronics', 'phones-electronics', 'Phones & Electronics', '509', 'smartphones', 'smartphone tablet charger powerbank', TRUE, 1),
  ('dcat-computers-accessories', 'computers-accessories', 'Computers & Accessories', '7', 'laptops', 'laptop hub ssd mouse keyboard', TRUE, 2),
  ('dcat-home-kitchen', 'home-kitchen', 'Home & Kitchen', '15', 'home-appliances', 'kitchen appliance blender kettle projector', TRUE, 3),
  ('dcat-fashion-clothing', 'fashion-clothing', 'Fashion & Clothing', '3', 'fashion-clothing', 'jacket dress shirt apparel', TRUE, 4),
  ('dcat-shoes-accessories', 'shoes-accessories', 'Shoes & Accessories', '322', 'shoes-accessories', 'sneakers boots sandals leather belt', TRUE, 5),
  ('dcat-beauty-personal-care', 'beauty-personal-care', 'Beauty & Personal Care', '66', 'beauty-personal-care', 'skincare serum hair dryer trimmer', TRUE, 6),
  ('dcat-baby-childrens', 'baby-childrens-products', 'Baby & Children''s Products', '1501', 'baby-childrens-products', 'baby monitor stroller carrier feeding', TRUE, 7),
  ('dcat-sports-outdoor', 'sports-outdoor', 'Sports & Outdoor', '18', 'sports-outdoor', 'fitness camping cycling headlamp bottle', TRUE, 8),
  ('dcat-automotive-accessories', 'automotive-accessories', 'Automotive Accessories', '34', 'automotive-accessories', 'dashcam tire inflator car charger obd2', TRUE, 9),
  ('dcat-tools-hardware', 'tools-hardware', 'Tools & Hardware', '1420', 'tools-hardware', 'cordless drill multimeter screwdriver toolkit', TRUE, 10),
  ('dcat-toys-hobbies', 'toys-hobbies', 'Toys & Hobbies', '26', 'toys-hobbies', 'educational building blocks rc drone puzzle', TRUE, 11),
  ('dcat-office-supplies', 'office-supplies', 'Office Supplies', '21', 'office-supplies', 'label printer desk lamp ergonomic stand', TRUE, 12),
  ('dcat-pet-supplies', 'pet-supplies', 'Pet Supplies', '200003498', 'pet-supplies', 'pet feeder grooming collar leash', TRUE, 13)
ON CONFLICT (slug) DO NOTHING;

-- 3. Extend sweep_settings for autonomous engine operation & switch default mode to AUTO_PUBLISH
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS engine_status TEXT NOT NULL DEFAULT 'NEEDS_CONFIGURATION' CHECK (engine_status IN ('RUNNING', 'PAUSED', 'NEEDS_CONFIGURATION'));
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS discovery_interval_minutes INTEGER NOT NULL DEFAULT 180 CHECK (discovery_interval_minutes >= 15);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS products_per_run INTEGER NOT NULL DEFAULT 25 CHECK (products_per_run >= 1 AND products_per_run <= 200);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS destination_country TEXT NOT NULL DEFAULT 'RW';
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS min_supplier_price_usd NUMERIC(12, 2);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS max_supplier_price_usd NUMERIC(12, 2);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS min_seller_rating NUMERIC(3, 2);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS min_review_count INTEGER;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS max_delivery_days INTEGER;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS last_discovery_at TIMESTAMPTZ;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS next_discovery_at TIMESTAMPTZ;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS last_discovery_error TEXT;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS api_quota_remaining INTEGER;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS api_quota_reset_at TIMESTAMPTZ;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS scheduler_heartbeat_at TIMESTAMPTZ;

ALTER TABLE sweep_settings ALTER COLUMN publishing_mode SET DEFAULT 'AUTO_PUBLISH';
ALTER TABLE sweep_settings ALTER COLUMN auto_publish_require_free_rwanda SET DEFAULT TRUE;

UPDATE sweep_settings
SET publishing_mode = 'AUTO_PUBLISH',
    auto_publish_require_free_rwanda = TRUE
WHERE id = 'default';

-- 4. Distributed discovery runs & worker lock table
CREATE TABLE IF NOT EXISTS discovery_runs (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  worker_id TEXT NOT NULL,
  trigger_source TEXT NOT NULL CHECK (trigger_source IN ('scheduler', 'worker', 'admin_manual', 'api_retry')),
  idempotency_key TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'partial', 'failed', 'awaiting_credentials', 'rate_limited', 'paused')),
  lock_expires_at TIMESTAMPTZ NOT NULL,
  categories_total INTEGER NOT NULL DEFAULT 0,
  categories_completed INTEGER NOT NULL DEFAULT 0,
  discovered_count INTEGER NOT NULL DEFAULT 0,
  free_rwanda_count INTEGER NOT NULL DEFAULT 0,
  rejected_shipping_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  published_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  unavailable_count INTEGER NOT NULL DEFAULT 0,
  exception_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  logs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_discovery_runs_started ON discovery_runs (started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_discovery_single_running_lock ON discovery_runs ((1)) WHERE status = 'running';

-- 5. Extend sweep_imported_products with autonomous discovery, shipping evidence & exception review queue
ALTER TABLE sweep_imported_products DROP CONSTRAINT IF EXISTS sweep_imported_products_import_status_check;
ALTER TABLE sweep_imported_products ADD CONSTRAINT sweep_imported_products_import_status_check
  CHECK (import_status IN ('pending_review', 'approved', 'rejected', 'rejected_shipping', 'exception_review', 'published', 'unavailable'));

ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS discovery_run_id TEXT;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS discovery_category_slug TEXT;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS shipping_evidence_json JSONB;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS exception_reason TEXT;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS candidate_match_product_id TEXT;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS match_confidence NUMERIC(5, 4);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS classification_confidence NUMERIC(5, 4);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS review_count INTEGER;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS markethub_product_id TEXT;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS markethub_listing_id TEXT;

CREATE INDEX IF NOT EXISTS idx_sweep_items_exception ON sweep_imported_products (import_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sweep_items_markethub ON sweep_imported_products (markethub_product_id, markethub_listing_id);

-- 6. Extend unified product_listings so AliExpress & other external free-RW offers store verified shipping & markup metadata
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS free_shipping_eligible BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS rwanda_shipping_status TEXT CHECK (rwanda_shipping_status IS NULL OR rwanda_shipping_status IN ('FREE_TO_RWANDA', 'PAID_SHIPPING', 'SHIPPING_UNAVAILABLE', 'SHIPPING_UNVERIFIED'));
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS shipping_cost NUMERIC(12, 2);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS shipping_currency TEXT;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS shipping_verified_at TIMESTAMPTZ;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS affiliate_url TEXT;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS supplier_price NUMERIC(14, 2);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS supplier_currency TEXT;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS markup_percent NUMERIC(6, 2);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS estimated_delivery_min_days INTEGER;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS estimated_delivery_max_days INTEGER;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS seller_rating NUMERIC(3, 2);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS review_count INTEGER;

CREATE INDEX IF NOT EXISTS idx_listings_free_shipping ON product_listings (free_shipping_eligible, is_approved) WHERE deleted_at IS NULL;
