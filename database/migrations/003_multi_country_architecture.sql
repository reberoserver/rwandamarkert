-- Rwanda MarketHub: Multi-Country East & Central African Marketplace Migration (003)
-- Safely extends schema for Rwanda, Kenya, Uganda, Tanzania, Burundi, DR Congo, and future African markets
-- while preserving all existing records and historical price data.

BEGIN;

-- 1. Ensure regional currencies exist (including BIF for Burundi and CDF for DR Congo)
INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
VALUES
  ('BIF', 'Burundian Franc', 'BIF', 0, TRUE),
  ('CDF', 'Congolese Franc', 'CDF', 0, TRUE)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    symbol = EXCLUDED.symbol,
    decimal_places = EXCLUDED.decimal_places,
    is_active = TRUE;

-- 2. Extend countries with tax, import duty, supported currencies, and regional metadata
ALTER TABLE countries ADD COLUMN IF NOT EXISTS supported_currencies JSONB NOT NULL DEFAULT '["USD"]'::jsonb;
ALTER TABLE countries ADD COLUMN IF NOT EXISTS vat_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 18.00;
ALTER TABLE countries ADD COLUMN IF NOT EXISTS import_duty_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE countries ADD COLUMN IF NOT EXISTS clearing_fee_usd NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE countries ADD COLUMN IF NOT EXISTS tax_label VARCHAR(40) NOT NULL DEFAULT 'VAT';
ALTER TABLE countries ADD COLUMN IF NOT EXISTS delivery_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE countries ADD COLUMN IF NOT EXISTS dial_code VARCHAR(16) NOT NULL DEFAULT '+250';
ALTER TABLE countries ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 10;

-- 3. Country-to-Currency relational mapping (e.g. DRC supports both CDF and USD)
CREATE TABLE IF NOT EXISTS country_currencies (
  country_code VARCHAR(8) NOT NULL REFERENCES countries(code) ON DELETE CASCADE,
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code) ON DELETE CASCADE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (country_code, currency_code)
);

-- 4. Delivery destinations & shipping rate matrix per country
CREATE TABLE IF NOT EXISTS delivery_destinations (
  id SERIAL PRIMARY KEY,
  external_id VARCHAR(120) UNIQUE,
  country_code VARCHAR(8) NOT NULL REFERENCES countries(code) ON DELETE CASCADE,
  city_or_zone VARCHAR(140) NOT NULL,
  region_type VARCHAR(32) NOT NULL DEFAULT 'domestic'
    CHECK (region_type IN ('domestic', 'cross_border', 'international_hub')),
  base_shipping_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (base_shipping_fee >= 0),
  currency_code VARCHAR(8) NOT NULL REFERENCES currencies(code),
  estimated_days_min SMALLINT NOT NULL DEFAULT 1 CHECK (estimated_days_min >= 0),
  estimated_days_max SMALLINT NOT NULL DEFAULT 3 CHECK (estimated_days_max >= estimated_days_min),
  carrier_name VARCHAR(120) NOT NULL DEFAULT 'Regional Courier',
  cash_on_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_code, city_or_zone)
);
CREATE INDEX IF NOT EXISTS idx_delivery_destinations_country
  ON delivery_destinations(country_code, is_active);

-- 5. Configurable exchange-rate provider configuration & historical rate audit log
CREATE TABLE IF NOT EXISTS fx_provider_configs (
  id VARCHAR(64) PRIMARY KEY,
  provider_name VARCHAR(120) NOT NULL,
  endpoint_url TEXT NOT NULL DEFAULT '',
  base_currency VARCHAR(8) NOT NULL DEFAULT 'USD' REFERENCES currencies(code),
  refresh_interval_minutes INTEGER NOT NULL DEFAULT 360,
  auth_header_env VARCHAR(80),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_sync_at TIMESTAMPTZ,
  last_status VARCHAR(32) NOT NULL DEFAULT 'configured',
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fx_rate_history (
  id SERIAL PRIMARY KEY,
  base_currency VARCHAR(8) NOT NULL REFERENCES currencies(code),
  quote_currency VARCHAR(8) NOT NULL REFERENCES currencies(code),
  rate NUMERIC(18, 8) NOT NULL CHECK (rate > 0),
  provider_name VARCHAR(120) NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fx_rate_history_pair
  ON fx_rate_history(quote_currency, fetched_at DESC);

-- 6. Country-specific vendor & store extensions
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS supported_countries JSONB NOT NULL DEFAULT '["RW"]'::jsonb;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS tax_id VARCHAR(80);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS cross_border_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_destinations JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS default_currency VARCHAR(8) REFERENCES currencies(code);

UPDATE vendors
SET supported_countries = jsonb_build_array(country_code)
WHERE supported_countries = '["RW"]'::jsonb AND country_code <> 'RW';

-- 7. Multi-country listing schema (seller_id, seller country, available countries, delivery destinations, listing_type, last_verified_at)
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS seller_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS seller_country_code VARCHAR(8);
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS available_countries JSONB NOT NULL DEFAULT '["RW"]'::jsonb;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS delivery_destinations JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS listing_type VARCHAR(32) NOT NULL DEFAULT 'local_stock'
  CHECK (listing_type IN ('local_stock', 'cross_border', 'international_import', 'authorized_feed'));
ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;

-- Safe backfill preserving existing listings
UPDATE product_listings l
SET seller_id = COALESCE(l.seller_id, s.vendor_id)
FROM stores s
WHERE l.store_id = s.id AND l.seller_id IS NULL;

UPDATE product_listings
SET seller_country_code = COALESCE(seller_country_code, country_code, 'RW'),
    available_countries = CASE
      WHEN available_countries = '["RW"]'::jsonb AND country_code <> 'RW' THEN jsonb_build_array(country_code)
      ELSE available_countries
    END,
    last_verified_at = COALESCE(last_verified_at, last_scanned_at, created_at)
WHERE seller_country_code IS NULL OR last_verified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_listings_available_countries
  ON product_listings USING GIN (available_countries) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_listings_seller_country
  ON product_listings(seller_country_code, listing_type) WHERE deleted_at IS NULL;

-- 8. Country-specific price history enrichment (preserves historical normalized_rwf snapshots)
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS country_code VARCHAR(8) NOT NULL DEFAULT 'RW';
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS normalized_usd NUMERIC(16, 4);
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS fx_rate_snapshot NUMERIC(18, 8);

UPDATE price_history ph
SET country_code = COALESCE(l.seller_country_code, l.country_code, 'RW')
FROM product_listings l
WHERE ph.listing_id = l.id AND (ph.country_code IS NULL OR ph.country_code = 'RW') AND l.country_code <> 'RW';

CREATE INDEX IF NOT EXISTS idx_price_history_country
  ON price_history(country_code, recorded_at DESC);

-- 9. Country-level administration scopes & permissions
CREATE TABLE IF NOT EXISTS admin_country_scopes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  country_code VARCHAR(8) NOT NULL,
  can_manage_settings BOOLEAN NOT NULL DEFAULT TRUE,
  can_moderate_listings BOOLEAN NOT NULL DEFAULT TRUE,
  can_verify_vendors BOOLEAN NOT NULL DEFAULT TRUE,
  can_manage_connectors BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, country_code)
);
CREATE INDEX IF NOT EXISTS idx_admin_country_scopes_user ON admin_country_scopes(user_id);

-- Grant global '*' scope to existing super_admin accounts safely
INSERT INTO admin_country_scopes (user_id, country_code, can_manage_settings, can_moderate_listings, can_verify_vendors, can_manage_connectors)
SELECT u.id, '*', TRUE, TRUE, TRUE, TRUE
FROM users u
JOIN roles r ON r.id = u.role_id
WHERE r.slug = 'super_admin'
ON CONFLICT (user_id, country_code) DO NOTHING;

COMMIT;
