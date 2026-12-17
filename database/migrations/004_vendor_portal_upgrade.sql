-- Rwanda MarketHub: East African Vendor Portal Upgrade Migration (004)
-- Safely extends vendors, stores, listings, subscription plans, and adds merchant store integrations
-- while preserving all existing user accounts, vendor records, stores, and product listings.

BEGIN;

-- 1. Extend vendors table with full East African merchant onboarding & verification metadata
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS business_address TEXT NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS default_currency VARCHAR(8) REFERENCES currencies(code);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS product_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS verification_documents_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS verification_note TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS verified_by_email VARCHAR(255);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS subscription_status VARCHAR(32) NOT NULL DEFAULT 'active';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;

-- Relax & update verification_status check constraint to support pending, verified, approved (legacy), rejected, suspended
DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  WHERE t.relname = 'vendors' AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%verification_status%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE vendors DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE vendors
  ADD CONSTRAINT vendors_verification_status_check
  CHECK (verification_status IN ('pending', 'verified', 'approved', 'rejected', 'suspended'));

-- Backfill existing approved vendors to canonical 'verified' status and assign default currency from country
UPDATE vendors v
SET verification_status = 'verified',
    verified_at = COALESCE(v.verified_at, v.updated_at, v.created_at)
WHERE v.verification_status = 'approved';

UPDATE vendors v
SET default_currency = COALESCE(v.default_currency, c.default_currency, 'RWF')
FROM countries c
WHERE v.country_code = c.code AND v.default_currency IS NULL;

-- 2. Extend stores with approval state, address, contact info, and category associations
ALTER TABLE stores ADD COLUMN IF NOT EXISTS is_approved BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS business_address TEXT NOT NULL DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(64);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS product_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Preserve active stores belonging to already-verified vendors as approved
UPDATE stores s
SET is_approved = TRUE,
    approved_at = COALESCE(s.approved_at, s.created_at)
FROM vendors v
WHERE s.vendor_id = v.id AND v.verification_status IN ('verified', 'approved') AND s.is_approved = FALSE;

-- 3. Extend product_listings with variants, analytics counters, and structured matching attributes
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS click_count INTEGER NOT NULL DEFAULT 0 CHECK (click_count >= 0);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS search_appearances INTEGER NOT NULL DEFAULT 0 CHECK (search_appearances >= 0);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS variants_json JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS gtin VARCHAR(32);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS model_number VARCHAR(120);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS color VARCHAR(64);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS size_label VARCHAR(64);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS packaging VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_listings_vendor_metrics
  ON product_listings(store_id, click_count DESC) WHERE deleted_at IS NULL;

-- 4. Merchant store integrations (WooCommerce, Shopify, Authorised JSON Feeds)
CREATE TABLE IF NOT EXISTS vendor_integrations (
  id SERIAL PRIMARY KEY,
  external_id VARCHAR(120) UNIQUE,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  platform VARCHAR(32) NOT NULL CHECK (platform IN ('woocommerce', 'shopify', 'json_feed')),
  label VARCHAR(160) NOT NULL,
  store_or_feed_url TEXT NOT NULL,
  auth_header_env VARCHAR(80),
  sync_frequency_minutes INTEGER NOT NULL DEFAULT 360 CHECK (sync_frequency_minutes >= 15),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_sync_at TIMESTAMPTZ,
  last_sync_status VARCHAR(32) NOT NULL DEFAULT 'configured'
    CHECK (last_sync_status IN ('configured', 'synced', 'error', 'dry_run')),
  last_error TEXT,
  products_synced INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendor_integrations_vendor
  ON vendor_integrations(vendor_id, is_enabled);

-- 5. Extend subscription plans for Free Trial, Basic, Professional, Enterprise tiers
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS tier VARCHAR(32) NOT NULL DEFAULT 'basic';
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS listing_visibility VARCHAR(32) NOT NULL DEFAULT 'standard';
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS feed_integrations_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS max_variants_per_product INTEGER NOT NULL DEFAULT 5;
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

INSERT INTO subscription_plans (
  id, name, target_audience, monthly_price_rwf, max_listings, csv_bulk_import,
  market_intel_access, commission_rate_percent, tier, listing_visibility,
  trial_days, feed_integrations_enabled, max_variants_per_product, is_active
) VALUES
  ('plan-free-trial', 'Free Trial', '30-day East Africa merchant evaluation', 0, 20, TRUE, TRUE, 4.5, 'free_trial', 'standard', 30, TRUE, 5, TRUE),
  ('plan-basic', 'Basic', 'For independent shops & local retailers', 18000, 75, TRUE, FALSE, 4.0, 'basic', 'standard', 0, FALSE, 10, TRUE),
  ('plan-professional', 'Professional', 'For multi-channel regional merchants', 48000, 500, TRUE, TRUE, 3.0, 'professional', 'priority', 0, TRUE, 25, TRUE),
  ('plan-enterprise', 'Enterprise', 'For cross-border distributors & retail chains', 120000, 5000, TRUE, TRUE, 1.8, 'enterprise', 'featured', 0, TRUE, 100, TRUE)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  target_audience = EXCLUDED.target_audience,
  monthly_price_rwf = EXCLUDED.monthly_price_rwf,
  max_listings = EXCLUDED.max_listings,
  csv_bulk_import = EXCLUDED.csv_bulk_import,
  market_intel_access = EXCLUDED.market_intel_access,
  commission_rate_percent = EXCLUDED.commission_rate_percent,
  tier = EXCLUDED.tier,
  listing_visibility = EXCLUDED.listing_visibility,
  trial_days = EXCLUDED.trial_days,
  feed_integrations_enabled = EXCLUDED.feed_integrations_enabled,
  max_variants_per_product = EXCLUDED.max_variants_per_product,
  is_active = TRUE;

COMMIT;
