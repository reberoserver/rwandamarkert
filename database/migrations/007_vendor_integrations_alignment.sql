-- Rwanda MarketHub: Align vendor_integrations columns and CHECK constraints with PostgresRepository (007)
-- Safe and idempotent on both fresh databases (001 -> 004 -> 007) and existing databases with rows.

BEGIN;

-- 1. Drop legacy/existing CHECK constraints first so subsequent column updates cannot violate old rules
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
        OR c.conname IN ('vendor_integrations_platform_check', 'vendor_integrations_last_status_check')
      )
  LOOP
    EXECUTE format('ALTER TABLE vendor_integrations DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

-- 2. Rename legacy 004 columns in the active schema if not already aligned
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

-- 3. Ensure target columns & defaults exist cleanly
ALTER TABLE vendor_integrations ADD COLUMN IF NOT EXISTS endpoint_url TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_integrations ADD COLUMN IF NOT EXISTS last_status VARCHAR(32) NOT NULL DEFAULT 'never_synced';
ALTER TABLE vendor_integrations ADD COLUMN IF NOT EXISTS imported_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE vendor_integrations ALTER COLUMN endpoint_url SET DEFAULT '';
ALTER TABLE vendor_integrations ALTER COLUMN last_status SET DEFAULT 'never_synced';
ALTER TABLE vendor_integrations ALTER COLUMN imported_count SET DEFAULT 0;

-- 4. Backfill existing row values safely before re-attaching CHECK constraints
UPDATE vendor_integrations SET last_status = 'never_synced' WHERE last_status IS NULL OR last_status = 'configured';
UPDATE vendor_integrations SET last_status = 'ok' WHERE last_status = 'synced';
UPDATE vendor_integrations
SET last_status = 'error'
WHERE last_status NOT IN ('never_synced', 'ok', 'configured', 'synced', 'error', 'dry_run');

UPDATE vendor_integrations
SET platform = 'json_feed'
WHERE platform IS NULL OR platform NOT IN ('woocommerce', 'shopify', 'authorized_json_feed', 'json_feed');

-- 5. Re-apply aligned CHECK constraints matching PostgresRepository & server.ts
ALTER TABLE vendor_integrations
  ADD CONSTRAINT vendor_integrations_platform_check
  CHECK (platform IN ('woocommerce', 'shopify', 'authorized_json_feed', 'json_feed'));

ALTER TABLE vendor_integrations
  ADD CONSTRAINT vendor_integrations_last_status_check
  CHECK (last_status IN ('never_synced', 'ok', 'configured', 'synced', 'error', 'dry_run'));

COMMIT;
