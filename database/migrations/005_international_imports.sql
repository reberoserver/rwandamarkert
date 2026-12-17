-- Phase 5 Migration: International Imports Affiliate Discovery Module
-- Separate international catalogue, supplier adapters, country import-cost assumptions,
-- destination-specific verified shipping table, and sync logs.

CREATE TABLE IF NOT EXISTS international_suppliers (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  supplier_type TEXT NOT NULL CHECK (supplier_type IN ('aliexpress_iop', 'authorized_affiliate_feed', 'demo_reference')),
  portal_url TEXT NOT NULL,
  api_gateway_url TEXT NOT NULL DEFAULT '',
  endpoint_url TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'awaiting_credentials' CHECK (status IN ('active', 'awaiting_credentials', 'paused', 'error')),
  status_note TEXT NOT NULL DEFAULT '',
  app_key_env_var TEXT NOT NULL DEFAULT '',
  app_secret_env_var TEXT NOT NULL DEFAULT '',
  tracking_id_env_var TEXT NOT NULL DEFAULT '',
  capabilities_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_sync_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS international_categories (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  aliexpress_category_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS international_country_import_configs (
  country_code TEXT PRIMARY KEY CHECK (country_code IN ('RW', 'KE', 'UG', 'TZ', 'BI', 'CD')),
  country_name TEXT NOT NULL,
  default_currency TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  import_duty_percent NUMERIC(6, 2) NOT NULL DEFAULT 25.00,
  vat_percent NUMERIC(6, 2) NOT NULL DEFAULT 18.00,
  other_fees_usd NUMERIC(10, 2) NOT NULL DEFAULT 12.00,
  other_fees_label TEXT NOT NULL DEFAULT 'Estimated Customs Clearance & Handling',
  de_minimis_threshold_usd NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  tax_authority_label TEXT NOT NULL DEFAULT '',
  customs_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS international_products (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  external_product_id TEXT NOT NULL,
  supplier_external_id TEXT NOT NULL REFERENCES international_suppliers(external_id) ON DELETE CASCADE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  category_external_id TEXT NOT NULL REFERENCES international_categories(external_id) ON DELETE RESTRICT,
  original_price NUMERIC(14, 2) NOT NULL,
  original_currency TEXT NOT NULL DEFAULT 'USD',
  product_url TEXT NOT NULL,
  affiliate_url TEXT NOT NULL,
  availability TEXT NOT NULL DEFAULT 'in_stock' CHECK (availability IN ('in_stock', 'low_stock', 'out_of_stock', 'unavailable')),
  rating NUMERIC(3, 2),
  order_volume INTEGER,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (supplier_external_id, external_product_id)
);

CREATE TABLE IF NOT EXISTS international_product_shipping (
  id BIGSERIAL PRIMARY KEY,
  product_external_id TEXT NOT NULL REFERENCES international_products(external_id) ON DELETE CASCADE,
  destination_country TEXT NOT NULL CHECK (destination_country IN ('RW', 'KE', 'UG', 'TZ', 'BI', 'CD')),
  ships_to_destination BOOLEAN NOT NULL DEFAULT FALSE,
  shipping_verified BOOLEAN NOT NULL DEFAULT FALSE,
  shipping_cost NUMERIC(12, 2),
  shipping_currency TEXT NOT NULL DEFAULT 'USD',
  free_shipping_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  free_shipping_condition TEXT,
  free_shipping_min_order_usd NUMERIC(10, 2),
  estimated_delivery_min_days INTEGER,
  estimated_delivery_max_days INTEGER,
  carrier_or_method TEXT NOT NULL DEFAULT '',
  is_fast_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_external_id, destination_country)
);

CREATE TABLE IF NOT EXISTS international_sync_logs (
  id BIGSERIAL PRIMARY KEY,
  external_id TEXT UNIQUE NOT NULL,
  supplier_external_id TEXT NOT NULL REFERENCES international_suppliers(external_id) ON DELETE CASCADE,
  destination_country TEXT NOT NULL DEFAULT 'ALL',
  status TEXT NOT NULL CHECK (status IN ('completed', 'missing_credentials', 'failed', 'dry_run')),
  products_synced INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  actor_email TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intl_products_supplier ON international_products (supplier_external_id);
CREATE INDEX IF NOT EXISTS idx_intl_products_category ON international_products (category_external_id);
CREATE INDEX IF NOT EXISTS idx_intl_shipping_dest ON international_product_shipping (destination_country, ships_to_destination, free_shipping_eligible);
CREATE INDEX IF NOT EXISTS idx_intl_sync_logs_created ON international_sync_logs (created_at DESC);
