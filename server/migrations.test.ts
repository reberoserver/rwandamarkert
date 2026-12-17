import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  findTopLevelTransactionStatements,
  loadMigrationFiles,
  runMigrations,
} from '../database/migrate.ts';
import { setPoolForTest } from './db/pool.ts';

function withTempPgEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevUrl = process.env.DATABASE_URL;
  const prevHost = process.env.PGHOST;
  const prevDb = process.env.PGDATABASE;
  const prevUser = process.env.PGUSER;
  process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/testdb';

  return fn().finally(() => {
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    if (prevHost === undefined) delete process.env.PGHOST;
    else process.env.PGHOST = prevHost;
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
    if (prevUser === undefined) delete process.env.PGUSER;
    else process.env.PGUSER = prevUser;
    setPoolForTest(null);
  });
}

test('all SQL migrations omit conflicting top-level BEGIN/COMMIT/ROLLBACK statements', () => {
  const migrationsDir = path.resolve(process.cwd(), 'database/migrations');
  const files = loadMigrationFiles(migrationsDir);
  assert.ok(files.length >= 8, `Expected at least 8 migration files, found ${files.length}`);
  assert.ok(files.includes('007_vendor_integrations_alignment.sql'));

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const topLevelTx = findTopLevelTransactionStatements(sql);
    assert.deepEqual(
      topLevelTx,
      [],
      `Migration ${file} must not declare top-level transaction control statements, found: ${topLevelTx.join(', ')}`,
    );
  }

  // Verify PL/pgSQL DO $$ ... BEGIN ... END $$; blocks remain intact in 004 & 007
  const sql004 = fs.readFileSync(path.join(migrationsDir, '004_vendor_portal_upgrade.sql'), 'utf8');
  const sql007 = fs.readFileSync(path.join(migrationsDir, '007_vendor_integrations_alignment.sql'), 'utf8');
  assert.match(sql004, /DO \$\$\s+DECLARE[\s\S]*\bBEGIN\b[\s\S]*\bEND \$\$;/);
  assert.match(sql007, /DO \$\$\s+DECLARE[\s\S]*\bBEGIN\b[\s\S]*\bEND \$\$;/);
});

test('findTopLevelTransactionStatements detects top-level tx control while ignoring DO blocks, comments, and literals', () => {
  const safeSql = `
    -- BEGIN; COMMIT; ROLLBACK;
    /* Nested /* BEGIN; */ COMMIT; */
    SELECT 'BEGIN COMMIT ROLLBACK START TRANSACTION' AS txt, "BEGIN" AS col;
    DO $$
    DECLARE
      v text := 'COMMIT';
    BEGIN
      PERFORM 1;
    END $$;
    DO $custom$ BEGIN PERFORM 2; END $custom$;
  `;
  assert.deepEqual(findTopLevelTransactionStatements(safeSql), []);

  const unsafeSql = `
    -- comment
    BEGIN;
    CREATE TABLE example (id INT);
    START TRANSACTION;
    ROLLBACK WORK;
    COMMIT TRANSACTION;
  `;
  assert.deepEqual(findTopLevelTransactionStatements(unsafeSql), [
    'BEGIN',
    'START TRANSACTION',
    'ROLLBACK WORK',
    'COMMIT TRANSACTION',
  ]);
});

test('runMigrations owns BEGIN/COMMIT boundaries, skips applied versions, and rolls back without recording failed migrations', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-migrate-test-'));
  try {
    fs.writeFileSync(path.join(tmpDir, '001_first.sql'), 'CREATE TABLE t1 (id INT);', 'utf8');
    fs.writeFileSync(path.join(tmpDir, '002_second.sql'), 'CREATE TABLE t2 (id INT);', 'utf8');
    fs.writeFileSync(path.join(tmpDir, '003_broken.sql'), 'INVALID SQL STATEMENT;', 'utf8');

    const appliedVersions = new Set<string>(['001_first.sql']);
    let stagedVersions: string[] = [];
    const txEvents: string[] = [];
    let releasedCount = 0;

    const createClient = (): PoolClient =>
      ({
        query: async (sql: string, params: unknown[] = []) => {
          const normalized = sql.trim();
          if (normalized === 'BEGIN') {
            stagedVersions = [];
            txEvents.push('BEGIN');
            return { rows: [], rowCount: 0 };
          }
          if (normalized === 'COMMIT') {
            for (const v of stagedVersions) appliedVersions.add(v);
            stagedVersions = [];
            txEvents.push('COMMIT');
            return { rows: [], rowCount: 0 };
          }
          if (normalized === 'ROLLBACK') {
            stagedVersions = [];
            txEvents.push('ROLLBACK');
            return { rows: [], rowCount: 0 };
          }
          if (normalized.startsWith('SELECT 1 FROM schema_migrations')) {
            const ver = String(params[0] ?? '');
            const exists = appliedVersions.has(ver) || stagedVersions.includes(ver);
            return { rows: exists ? [{ '?column?': 1 }] : [], rowCount: exists ? 1 : 0 };
          }
          if (normalized.startsWith('INSERT INTO schema_migrations')) {
            const ver = String(params[0] ?? '');
            stagedVersions.push(ver);
            txEvents.push(`RECORD:${ver}`);
            return { rows: [], rowCount: 1 };
          }
          if (normalized.includes('INVALID SQL STATEMENT')) {
            txEvents.push('FAIL_SQL');
            throw new Error('syntax error at or near "INVALID"');
          }
          txEvents.push(`EXEC:${normalized}`);
          return { rows: [], rowCount: 0 };
        },
        release: () => {
          releasedCount += 1;
        },
      }) as unknown as PoolClient;

    const mockPool = {
      query: async (sql: string, params: unknown[] = []) => {
        const normalized = sql.trim();
        if (normalized.startsWith('CREATE TABLE IF NOT EXISTS schema_migrations')) {
          return { rows: [], rowCount: 0 };
        }
        if (normalized.startsWith('SELECT 1 FROM schema_migrations')) {
          const ver = String(params[0] ?? '');
          const exists = appliedVersions.has(ver);
          return { rows: exists ? [{ '?column?': 1 }] : [], rowCount: exists ? 1 : 0 };
        }
        throw new Error(`Unexpected pool.query: ${normalized}`);
      },
      connect: async () => createClient(),
      on: () => undefined,
      end: async () => undefined,
    } as unknown as Pool;

    await withTempPgEnv(async () => {
      setPoolForTest(mockPool);

      await assert.rejects(
        () => runMigrations({ migrationsDir: tmpDir, log: () => undefined }),
        /syntax error at or near "INVALID"/,
      );

      // 001 skipped without tx; 002 executed & recorded inside single BEGIN..COMMIT;
      // 003 failed and rolled back without inserting into schema_migrations.
      assert.deepEqual(txEvents, [
        'BEGIN',
        'EXEC:CREATE TABLE t2 (id INT);',
        'RECORD:002_second.sql',
        'COMMIT',
        'BEGIN',
        'FAIL_SQL',
        'ROLLBACK',
      ]);
      assert.equal(appliedVersions.has('001_first.sql'), true);
      assert.equal(appliedVersions.has('002_second.sql'), true);
      assert.equal(appliedVersions.has('003_broken.sql'), false);
      assert.equal(releasedCount, 2);

      // Fix 003 and re-run: 001 & 002 are skipped; only 003 runs and commits cleanly.
      fs.writeFileSync(path.join(tmpDir, '003_broken.sql'), 'CREATE TABLE t3 (id INT);', 'utf8');
      txEvents.length = 0;

      const result = await runMigrations({ migrationsDir: tmpDir, log: () => undefined });
      assert.deepEqual(result.skipped, ['001_first.sql', '002_second.sql']);
      assert.deepEqual(result.applied, ['003_broken.sql']);
      assert.deepEqual(txEvents, [
        'BEGIN',
        'EXEC:CREATE TABLE t3 (id INT);',
        'RECORD:003_broken.sql',
        'COMMIT',
      ]);
      assert.equal(appliedVersions.has('003_broken.sql'), true);
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runMigrations rolls back migration DDL if recording schema_migrations fails', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-migrate-recfail-'));
  try {
    fs.writeFileSync(path.join(tmpDir, '001_init.sql'), 'CREATE TABLE t1 (id INT);', 'utf8');
    const txEvents: string[] = [];

    const mockClient = {
      query: async (sql: string) => {
        const normalized = sql.trim();
        if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
          txEvents.push(normalized);
          return { rows: [], rowCount: 0 };
        }
        if (normalized.startsWith('SELECT 1 FROM schema_migrations')) {
          return { rows: [], rowCount: 0 };
        }
        if (normalized.startsWith('INSERT INTO schema_migrations')) {
          txEvents.push('INSERT_SCHEMA_MIGRATIONS_FAIL');
          throw new Error('disk full while updating schema_migrations');
        }
        txEvents.push(`EXEC:${normalized}`);
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    } as unknown as PoolClient;

    const mockPool = {
      query: async () => ({ rows: [], rowCount: 0 }),
      connect: async () => mockClient,
      on: () => undefined,
      end: async () => undefined,
    } as unknown as Pool;

    await withTempPgEnv(async () => {
      setPoolForTest(mockPool);
      await assert.rejects(
        () => runMigrations({ migrationsDir: tmpDir, log: () => undefined }),
        /disk full while updating schema_migrations/,
      );
      assert.deepEqual(txEvents, [
        'BEGIN',
        'EXEC:CREATE TABLE t1 (id INT);',
        'INSERT_SCHEMA_MIGRATIONS_FAIL',
        'ROLLBACK',
      ]);
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runMigrations refuses migration files containing explicit top-level BEGIN/COMMIT before opening a transaction', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-migrate-guard-'));
  try {
    fs.writeFileSync(path.join(tmpDir, '001_bad_tx.sql'), 'BEGIN;\nCREATE TABLE t1 (id INT);\nCOMMIT;\n', 'utf8');
    let connectCalled = false;

    const mockPool = {
      query: async () => ({ rows: [], rowCount: 0 }),
      connect: async () => {
        connectCalled = true;
        throw new Error('connect should not be called');
      },
      on: () => undefined,
      end: async () => undefined,
    } as unknown as Pool;

    await withTempPgEnv(async () => {
      setPoolForTest(mockPool);
      await assert.rejects(
        () => runMigrations({ migrationsDir: tmpDir, log: () => undefined }),
        /owns transaction boundaries exclusively/,
      );
      assert.equal(connectCalled, false);
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('migration 007 safely handles fresh DBs, legacy column renames, repeated runs, and CHECK compatibility without overwriting valid rows', () => {
  const sql007 = fs.readFileSync(
    path.resolve(process.cwd(), 'database/migrations/007_vendor_integrations_alignment.sql'),
    'utf8',
  );

  // 1. Fresh DB support & idempotency
  assert.match(sql007, /CREATE TABLE IF NOT EXISTS vendor_integrations/i);
  assert.match(sql007, /CREATE INDEX IF NOT EXISTS idx_vendor_integrations_vendor/i);

  // 2. Drops legacy constraints in current_schema() BEFORE renames & new constraints
  const dropIdx = sql007.indexOf('DROP CONSTRAINT IF EXISTS');
  const renameIdx = sql007.indexOf('RENAME COLUMN store_or_feed_url TO endpoint_url');
  const addConstraintIdx = sql007.indexOf('ADD CONSTRAINT vendor_integrations_platform_check');
  assert.ok(dropIdx > 0 && renameIdx > dropIdx && addConstraintIdx > renameIdx);
  assert.match(sql007, /WHERE n\.nspname = current_schema\(\)/);

  // 3. Column renames guard both old presence & target absence
  assert.match(sql007, /column_name = 'store_or_feed_url'[\s\S]*column_name = 'endpoint_url'[\s\S]*RENAME COLUMN store_or_feed_url TO endpoint_url/);
  assert.match(sql007, /column_name = 'last_sync_status'[\s\S]*column_name = 'last_status'[\s\S]*RENAME COLUMN last_sync_status TO last_status/);
  assert.match(sql007, /column_name = 'products_synced'[\s\S]*column_name = 'imported_count'[\s\S]*RENAME COLUMN products_synced TO imported_count/);

  // 4. Does not delete or overwrite existing valid integration statuses/platforms
  assert.doesNotMatch(sql007, /\bDELETE\s+FROM\s+vendor_integrations\b/i);
  assert.doesNotMatch(sql007, /\bTRUNCATE\b/i);
  assert.doesNotMatch(sql007, /last_status\s*=\s*'configured'/i);
  assert.doesNotMatch(sql007, /last_status\s*=\s*'synced'/i);

  // 5. Superset CHECK constraints cover both 004 legacy rows and PostgresRepository values
  assert.match(
    sql007,
    /CHECK\s*\(\s*platform\s+IN\s*\('woocommerce',\s*'shopify',\s*'authorized_json_feed',\s*'json_feed'\)\s*\)/,
  );
  assert.match(
    sql007,
    /CHECK\s*\(\s*last_status\s+IN\s*\('never_synced',\s*'ok',\s*'configured',\s*'synced',\s*'error',\s*'dry_run'\)\s*\)/,
  );
});

test('migration 008 creates idempotent Product Sweep tables, defaults to 15% markup and MANUAL_APPROVAL, and enforces Rwanda shipping statuses', () => {
  const sql008 = fs.readFileSync(
    path.resolve(process.cwd(), 'database/migrations/008_product_sweep_autopublish.sql'),
    'utf8',
  );

  for (const table of [
    'sweep_settings',
    'sweep_jobs',
    'sweep_imported_products',
    'sweep_price_history',
    'sweep_monitor_alerts',
  ]) {
    assert.match(sql008, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`, 'i'));
  }

  assert.match(sql008, /default_markup_percent\s+NUMERIC\(6,\s*2\)\s+NOT NULL\s+DEFAULT\s+15\.00/i);
  assert.match(sql008, /publishing_mode\s+TEXT\s+NOT NULL\s+DEFAULT\s+'MANUAL_APPROVAL'/i);
  assert.match(sql008, /ON CONFLICT\s*\(id\)\s*DO NOTHING/i);
  assert.match(
    sql008,
    /CHECK\s*\(\s*rwanda_shipping_status\s+IN\s*\('FREE_TO_RWANDA',\s*'PAID_SHIPPING',\s*'SHIPPING_UNAVAILABLE',\s*'SHIPPING_UNVERIFIED'\)\s*\)/,
  );
  assert.match(sql008, /ALTER TABLE international_products ADD COLUMN IF NOT EXISTS displayed_price/i);
  assert.match(sql008, /CREATE INDEX IF NOT EXISTS idx_sweep_items_status/i);
});

test('migration 009 configures autonomous AliExpress discovery tables, 13 seeded categories, single-runner lock index, and unified listing columns', () => {
  const sql009 = fs.readFileSync(
    path.resolve(process.cwd(), 'database/migrations/009_autonomous_aliexpress_discovery.sql'),
    'utf8',
  );

  assert.equal(findTopLevelTransactionStatements(sql009).length, 0);
  assert.match(sql009, /CREATE TABLE IF NOT EXISTS discovery_categories\b/i);
  assert.match(sql009, /CREATE TABLE IF NOT EXISTS discovery_runs\b/i);
  assert.match(sql009, /CREATE UNIQUE INDEX IF NOT EXISTS idx_discovery_single_running_lock\b/i);
  assert.match(sql009, /WHERE status = 'running'/i);
  assert.match(sql009, /'dcat-phones-electronics'/);
  assert.match(sql009, /'dcat-pet-supplies'/);
  assert.match(sql009, /publishing_mode = 'AUTO_PUBLISH'/);
  assert.match(sql009, /auto_publish_require_free_rwanda = TRUE/);
  assert.match(sql009, /ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS free_shipping_eligible/i);
  assert.match(sql009, /ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS shipping_evidence_json/i);
});

test('migration 010 adds worker_locks, audit history tables, quota/quality columns, and aligns Category 5 to Shoes & Bags', () => {
  const sql010 = fs.readFileSync(
    path.resolve(process.cwd(), 'database/migrations/010_autonomous_upgrade_persistence.sql'),
    'utf8',
  );

  assert.equal(findTopLevelTransactionStatements(sql010).length, 0);
  assert.match(sql010, /CREATE TABLE IF NOT EXISTS worker_locks\b/i);
  assert.match(sql010, /CREATE TABLE IF NOT EXISTS publication_history\b/i);
  assert.match(sql010, /CREATE TABLE IF NOT EXISTS supplier_status_history\b/i);
  assert.match(sql010, /SET name = 'Shoes & Bags'/);
  assert.match(sql010, /ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS daily_api_request_limit/i);
  assert.match(sql010, /ALTER TABLE sweep_settings ADD COLUMN IF NOT EXISTS min_quality_score/i);
  assert.match(sql010, /ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS workflow_stage/i);
  assert.match(sql010, /ALTER TABLE sweep_imported_products ADD COLUMN IF NOT EXISTS affiliate_commission_rate/i);
  assert.match(sql010, /ALTER TABLE product_listings ADD COLUMN IF NOT EXISTS fx_rate_used/i);
});
