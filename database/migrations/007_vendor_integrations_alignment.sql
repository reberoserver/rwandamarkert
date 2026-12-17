-- Rwanda MarketHub: Align vendor_integrations columns and CHECK constraints with PostgresRepository (007)
-- Safe and idempotent on fresh databases, existing databases with rows, and repeated execution.
-- Does not delete or overwrite existing vendor integration records.

-- 0. Ensure vendor_integrations exists if running on a clean schema with vendors & stores present
CREATE TABLE IF NOT EXISTS vendor_integrations (
  id SERIAL PRIMARY KEY,
  external_id VARCHAR(120) UNIQUE,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  platform VARCHAR(32) NOT NULL,
  label VARCHAR(160) NOT NULL,
  endpoint_url TEXT NOT NULL DEFAULT '',
  auth_header_env VARCHAR(80),
  sync_frequency_minutes INTEGER NOT NULL DEFAULT 360 CHECK (sync_frequency_minutes >= 15),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_sync_at TIMESTAMPTZ,
  last_status VARCHAR(32) NOT NULL DEFAULT 'never_synced',
  last_error TEXT,
  imported_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendor_integrations_vendor
  ON vendor_integrations(vendor_id, is_enabled);

-- 1. Drop legacy/existing platform & status CHECK constraints first (scoped to active schema)
--    so subsequent steps or repeated runs never collide on constraint names or definitions.
DO $$
DECLARE
  c_name text;
BEGIN
  FOR c_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'vendor_integrations'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ~* '\m(platform|last_status|last_sync_status)\M'
        OR c.conname IN (
          'vendor_integrations_platform_check',
          'vendor_integrations_last_status_check',
          'vendor_integrations_last_sync_status_check'
        )
      )
  LOOP
    EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT IF EXISTS %I', current_schema(), 'vendor_integrations', c_name);
  END LOOP;
END $$;

-- 2. Rename legacy 004 columns in the active schema if not already renamed
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'store_or_feed_url'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'endpoint_url'
  ) THEN
    ALTER TABLE vendor_integrations RENAME COLUMN store_or_feed_url TO endpoint_url;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'last_sync_status'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'last_status'
  ) THEN
    ALTER TABLE vendor_integrations RENAME COLUMN last_sync_status TO last_status;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'products_synced'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'imported_count'
  ) THEN
    ALTER TABLE vendor_integrations RENAME COLUMN products_synced TO imported_count;
  END IF;
END $$;

-- 3. Ensure target columns and defaults exist cleanly
ALTER TABLE vendor_integrations ADD COLUMN IF NOT EXISTS endpoint_url TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_integrations ADD COLUMN IF NOT EXISTS last_status VARCHAR(32) NOT NULL DEFAULT 'never_synced';
ALTER TABLE vendor_integrations ADD COLUMN IF NOT EXISTS imported_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE vendor_integrations ALTER COLUMN endpoint_url SET DEFAULT '';
ALTER TABLE vendor_integrations ALTER COLUMN last_status SET DEFAULT 'never_synced';
ALTER TABLE vendor_integrations ALTER COLUMN imported_count SET DEFAULT 0;

-- 4. Fill only NULL values (or missing values if both legacy and aligned columns coexisted)
--    without deleting or overwriting existing valid vendor integration data
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'store_or_feed_url'
  ) THEN
    UPDATE vendor_integrations
    SET endpoint_url = COALESCE(NULLIF(endpoint_url, ''), store_or_feed_url, '')
    WHERE endpoint_url IS NULL OR (endpoint_url = '' AND store_or_feed_url IS NOT NULL AND store_or_feed_url <> '');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'last_sync_status'
  ) THEN
    UPDATE vendor_integrations
    SET last_status = COALESCE(last_status, last_sync_status, 'never_synced')
    WHERE last_status IS NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'vendor_integrations' AND column_name = 'products_synced'
  ) THEN
    UPDATE vendor_integrations
    SET imported_count = COALESCE(imported_count, products_synced, 0)
    WHERE imported_count IS NULL;
  END IF;
END $$;

UPDATE vendor_integrations SET endpoint_url = '' WHERE endpoint_url IS NULL;
UPDATE vendor_integrations SET last_status = 'never_synced' WHERE last_status IS NULL;
UPDATE vendor_integrations SET imported_count = 0 WHERE imported_count IS NULL;

-- 5. Re-apply aligned CHECK constraints compatible with both 004 legacy rows and PostgresRepository
ALTER TABLE vendor_integrations
  ADD CONSTRAINT vendor_integrations_platform_check
  CHECK (platform IN ('woocommerce', 'shopify', 'authorized_json_feed', 'json_feed'));

ALTER TABLE vendor_integrations
  ADD CONSTRAINT vendor_integrations_last_status_check
  CHECK (last_status IN ('never_synced', 'ok', 'configured', 'synced', 'error', 'dry_run'));
