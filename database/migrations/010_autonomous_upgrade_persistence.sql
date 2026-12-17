-- Phase 10 Migration: Persistent Worker Locks, Audit History Tables, Quota/Quality Controls & Category 5 Alignment
-- Idempotent migration compatible with single-transaction database/migrate.ts runner (no top-level BEGIN/COMMIT).

-- 1. Align Category 5 display name to "Shoes & Bags" across canonical and discovery tables
UPDATE product_categories
SET name = 'Shoes & Bags'
WHERE slug = 'shoes-accessories';

UPDATE discovery_categories
SET name = 'Shoes & Bags',
    keywords = CASE
      WHEN keywords NOT ILIKE '%handbag%' THEN TRIM(BOTH ' ' FROM keywords || ' handbag backpack crossbody')
      ELSE keywords
    END,
    updated_at = NOW()
WHERE slug = 'shoes-accessories';

-- 2. Persistent distributed worker locks
CREATE TABLE IF NOT EXISTS worker_locks (
  lock_name TEXT PRIMARY KEY,
  worker_id TEXT NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_worker_locks_expires ON worker_locks (expires_at);

-- 3. Persistent publication lifecycle audit history
CREATE TABLE IF NOT EXISTS publication_history (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  sweep_item_id TEXT NOT NULL,
  markethub_product_id TEXT,
  markethub_listing_id TEXT,
  action TEXT NOT NULL,
  reason TEXT,
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_publication_history_item ON publication_history (sweep_item_id, created_at DESC);

-- 4. Persistent supplier availability & shipping transition history
CREATE TABLE IF NOT EXISTS supplier_status_history (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  supplier_id TEXT NOT NULL,
  sweep_item_id TEXT NOT NULL,
  previous_status TEXT,
  next_status TEXT NOT NULL,
  previous_shipping_status TEXT,
  next_shipping_status TEXT,
  note TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supplier_status_history_item ON supplier_status_history (sweep_item_id, recorded_at DESC);

-- 5. Extend sweep_settings with daily quota, quality gates, duplicate toggle & retry configuration
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS products_per_category INTEGER NOT NULL DEFAULT 10 CHECK (products_per_category >= 1 AND products_per_category <= 100);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS daily_api_request_limit INTEGER NOT NULL DEFAULT 2000 CHECK (daily_api_request_limit >= 10);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS daily_api_requests_used INTEGER NOT NULL DEFAULT 0 CHECK (daily_api_requests_used >= 0);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS daily_quota_reset_at TIMESTAMPTZ;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS min_quality_score NUMERIC(5, 2) NOT NULL DEFAULT 0.45;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS max_imported_products INTEGER NOT NULL DEFAULT 500 CHECK (max_imported_products >= 1);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS enable_duplicate_detection BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS max_retry_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_retry_attempts >= 0 AND max_retry_attempts <= 20);
ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS retry_backoff_minutes INTEGER NOT NULL DEFAULT 15 CHECK (retry_backoff_minutes >= 1);

-- 6. Extend sweep_imported_products with workflow stage, quality score, affiliate commission & FX conversion snapshot
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS workflow_stage TEXT DEFAULT 'DISCOVERED'
  CHECK (workflow_stage IS NULL OR workflow_stage IN ('DISCOVERED', 'VALIDATING', 'VALIDATED', 'PUBLISHED', 'REVIEW_REQUIRED', 'REJECTED'));
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS quality_score NUMERIC(5, 2);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS affiliate_commission_rate NUMERIC(6, 2);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS affiliate_commission_amount NUMERIC(12, 2);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS fx_rate_used NUMERIC(14, 6);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS fx_converted_at TIMESTAMPTZ;
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS estimated_landed_cost_usd NUMERIC(12, 2);
ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0;

-- 7. Extend unified product_listings with affiliate commission & FX metadata
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS affiliate_commission_rate NUMERIC(6, 2);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS fx_rate_used NUMERIC(14, 6);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS fx_converted_at TIMESTAMPTZ;
