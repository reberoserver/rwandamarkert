-- Rwanda MarketHub: Regional East African Connectors & Compliance Metadata Migration (004)
-- Adds compliance audit JSON, retry policy settings, demo source flags, test verification tracking,
-- and expands allowed access_mode values for modular Shopify/WooCommerce/XML/merchant feed connectors.

BEGIN;

ALTER TABLE marketplaces DROP CONSTRAINT IF EXISTS marketplaces_access_mode_check;
ALTER TABLE marketplaces
  ADD CONSTRAINT marketplaces_access_mode_check
  CHECK (access_mode IN (
    'official_api',
    'authorized_feed',
    'xml_feed',
    'authorized_public',
    'csv_import',
    'shopify_integration',
    'woocommerce_integration',
    'merchant_feed',
    'vendor_portal'
  ));

ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS max_retries INTEGER NOT NULL DEFAULT 3;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS retry_backoff_seconds INTEGER NOT NULL DEFAULT 15;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS is_demo_source BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS compliance_json JSONB;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS last_tested_at TIMESTAMPTZ;
ALTER TABLE marketplace_connectors ADD COLUMN IF NOT EXISTS last_test_passed BOOLEAN NOT NULL DEFAULT FALSE;

COMMIT;
