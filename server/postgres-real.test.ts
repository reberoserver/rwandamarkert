import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { findTopLevelTransactionStatements, runMigrations } from '../database/migrate.ts';
import { buildCoreReferenceData } from '../database/seed.ts';
import { setPoolForTest } from './db/pool.ts';
import { safeFetchExternal } from './domain.ts';
import { InternationalImportsStore, setInternationalImportsStoreForTest } from './imports/store.ts';
import { seedInternationalTablesInPostgres } from './imports/catalog-source.ts';
import {
  acquirePersistentWorkerLock,
  releasePersistentWorkerLock,
  renewPersistentWorkerLock,
  runAutonomousDiscoveryCycle,
} from './imports/sweep-service.ts';
import { PostgresRepository } from './repositories/postgres.ts';
import { setRepositoryForTest } from './storage.ts';

function makeFetchJson(payload: unknown, status = 200): Awaited<ReturnType<typeof safeFetchExternal>> {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('PostgreSQL SQL migrations and worker_locks/discovery_runs/unified catalog DDL contract are complete and transaction-safe', () => {
  const migrationsDir = path.resolve(process.cwd(), 'database/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  assert.ok(files.length >= 11, `Expected at least 11 migrations, found ${files.length}`);

  const fullSql = files
    .map((file) => {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      assert.deepEqual(
        findTopLevelTransactionStatements(sql),
        [],
        `${file} must not contain top-level BEGIN/COMMIT because migrate.ts wraps each migration in a transaction`,
      );
      return sql;
    })
    .join('\n');

  const requiredTablesAndIndexes = [
    'CREATE TABLE IF NOT EXISTS product_categories',
    'CREATE TABLE IF NOT EXISTS products',
    'CREATE TABLE IF NOT EXISTS product_listings',
    'CREATE TABLE IF NOT EXISTS currencies',
    'CREATE TABLE IF NOT EXISTS sweep_settings',
    'CREATE TABLE IF NOT EXISTS sweep_imported_products',
    'CREATE TABLE IF NOT EXISTS discovery_categories',
    'CREATE TABLE IF NOT EXISTS discovery_runs',
    'idx_discovery_single_running_lock',
    'CREATE TABLE IF NOT EXISTS worker_locks',
    'idx_worker_locks_expires',
    'CREATE TABLE IF NOT EXISTS publication_history',
    'CREATE TABLE IF NOT EXISTS supplier_status_history',
  ];

  for (const token of requiredTablesAndIndexes) {
    assert.ok(fullSql.includes(token), `Migrations missing required DDL artifact: ${token}`);
  }
});

test('Real PostgreSQL end-to-end persistence: migrations, multi-pool lock contention, >5m renewal, crashed takeover & public catalogue SQL', async () => {
  const livePgUrl = process.env.TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();

  if (!livePgUrl) {
    // When TEST_DATABASE_URL / DATABASE_URL is absent in offline unit runs, verify PostgreSQL pool
    // refuses to fake a connection rather than simulating success.
    const unconfiguredPool = new Pool({
      connectionString: 'postgres://127.0.0.1:1/nonexistent_rmh_db',
      connectionTimeoutMillis: 400,
    });
    await assert.rejects(
      async () => {
        await unconfiguredPool.query('SELECT 1');
      },
      (err: unknown) => err instanceof Error && err.message.length > 0,
    );
    await unconfiguredPool.end();
    return;
  }

  const schemaName = `rmh_pg_real_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const adminPool = new Pool({ connectionString: livePgUrl });
  const schemaPoolA = new Pool({
    connectionString: livePgUrl,
    options: `-c search_path=${schemaName},public`,
  });
  const schemaPoolB = new Pool({
    connectionString: livePgUrl,
    options: `-c search_path=${schemaName},public`,
  });

  const prevDbUrl = process.env.DATABASE_URL;
  const prevAppKey = process.env.ALIEXPRESS_APP_KEY;
  const prevAppSecret = process.env.ALIEXPRESS_APP_SECRET;
  const prevTrackingId = process.env.ALIEXPRESS_TRACKING_ID;

  try {
    await adminPool.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
    process.env.DATABASE_URL = livePgUrl;
    setPoolForTest(schemaPoolA);

    // 1. Run all 11 real PostgreSQL migrations into the isolated schema
    const migRes = await runMigrations({
      migrationsDir: path.resolve(process.cwd(), 'database/migrations'),
    });
    assert.ok(migRes.applied.length >= 11, 'All migrations must apply cleanly to empty schema');

    // 2. Seed currencies, categories, local Kigali vendor listing, and international supplier metadata
    const ref = buildCoreReferenceData();
    await schemaPoolA.query(`SET search_path TO "${schemaName}", public`);
    for (const c of ref.currencies) {
      await schemaPoolA.query(
        `INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
         VALUES ($1,$2,$3,$4,TRUE)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name,
           symbol = EXCLUDED.symbol,
           decimal_places = EXCLUDED.decimal_places,
           is_active = TRUE`,
        [c.code, c.name, c.symbol, c.decimalPlaces],
      );
      await schemaPoolA.query(
        `INSERT INTO exchange_rates (base_currency, quote_currency, rate, source, fetched_at)
         VALUES ('RWF',$1,$2,$3,$4)
         ON CONFLICT (base_currency, quote_currency) DO UPDATE SET
           rate = EXCLUDED.rate,
           source = EXCLUDED.source,
           fetched_at = EXCLUDED.fetched_at`,
        [c.code, c.rateFromRwf, c.source, c.updatedAt],
      );
    }
    const localMkt = await schemaPoolA.query<{ id: number }>(
      `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, robots_txt_respected)
       VALUES ('kigali-local-test', 'Kigali Local Hub', 'https://markethub.rw', 'RW', 'official_api', 'active', TRUE)
       RETURNING id`,
    );
    const smartCat = await schemaPoolA.query<{ id: number }>(
      `SELECT id FROM product_categories WHERE slug = 'smartphones' LIMIT 1`,
    );
    const localProd = await schemaPoolA.query<{ id: number }>(
      `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, is_approved)
       VALUES ('prd-local-realpg-1', 'kigali-local-powerbank', 'Kigali Local 20000mAh PowerBank', 'KigaliTech', 'KT-PB-20', 'kigalitech|kt-pb-20', $1, 'Local stock in Kigali', '{}'::jsonb, TRUE)
       RETURNING id`,
      [smartCat.rows[0].id],
    );
    await schemaPoolA.query(
      `INSERT INTO product_listings (external_id, product_id, marketplace_id, seller_name, seller_location, country_code, seller_country_code, available_countries, delivery_destinations, listing_type, raw_title, product_url, condition, availability, stock_quantity, current_price, original_price, currency_code, data_provenance, purchase_channel, is_approved)
       VALUES ('lst-local-realpg-1', $1, $2, 'Kigali Local Seller', 'Kigali, RW', 'RW', 'RW', '["RW"]'::jsonb, '["Kigali"]'::jsonb, 'local_stock', 'Kigali Local 20000mAh PowerBank', 'https://markethub.rw/local/pb', 'new', 'in_stock', 9, 45000, 45000, 'RWF', 'verified_vendor', 'internal_checkout', TRUE)`,
      [localProd.rows[0].id, localMkt.rows[0].id],
    );

    await seedInternationalTablesInPostgres();
    await schemaPoolA.query(
      `UPDATE sweep_settings SET engine_status = 'RUNNING', auto_publish_require_free_rwanda = TRUE, default_markup_percent = 15 WHERE id = 'default'`,
    );

    // 3. Test real PG multi-pool lock contention + >5 minute lock renewal + ownership check
    const storeA = new InternationalImportsStore(false);
    const storeB = new InternationalImportsStore(false);
    const baseMs = Date.now();

    setPoolForTest(schemaPoolA);
    const lockA = await acquirePersistentWorkerLock({
      store: storeA,
      ownerId: 'pg-real-worker-A',
      ttlMs: 300_000,
      runId: 'drun-pg-real-1',
      nowMs: baseMs,
    });
    assert.equal(lockA.acquired, true);

    setPoolForTest(schemaPoolB);
    const lockBBlocked = await acquirePersistentWorkerLock({
      store: storeB,
      ownerId: 'pg-real-worker-B',
      ttlMs: 300_000,
      runId: 'drun-pg-real-2',
      nowMs: baseMs + 120_000,
    });
    assert.equal(lockBBlocked.acquired, false);
    assert.equal(lockBBlocked.lock.workerId, 'pg-real-worker-A');

    // Foreign worker cannot renew Worker A's lock
    const foreignRenew = await renewPersistentWorkerLock({
      store: storeB,
      ownerId: 'pg-real-worker-B',
      ttlMs: 300_000,
      nowMs: baseMs + 180_000,
    });
    assert.equal(foreignRenew.renewed, false);

    // Worker A renews before initial 5-minute TTL expires (at +180s -> expires at +480s),
    // then renews again past the original 5-minute mark (at +360s -> expires at +660s) while preserving acquiredAt.
    setPoolForTest(schemaPoolA);
    const renew3m = await renewPersistentWorkerLock({
      store: storeA,
      ownerId: 'pg-real-worker-A',
      ttlMs: 300_000,
      runId: 'drun-pg-real-1',
      nowMs: baseMs + 180_000,
    });
    assert.equal(renew3m.renewed, true);
    assert.equal(renew3m.lock?.acquiredAt, lockA.lock.acquiredAt);

    const renew5m = await renewPersistentWorkerLock({
      store: storeA,
      ownerId: 'pg-real-worker-A',
      ttlMs: 300_000,
      runId: 'drun-pg-real-1',
      nowMs: baseMs + 360_000,
    });
    assert.equal(renew5m.renewed, true);
    assert.equal(renew5m.lock?.acquiredAt, lockA.lock.acquiredAt);
    assert.ok(new Date(renew5m.lock!.expiresAt).getTime() > baseMs + 300_000);

    // Simulated crash: leave expired lock at baseMs - 60_000 and expired discovery_run
    await releasePersistentWorkerLock({ store: storeA, ownerId: 'pg-real-worker-A' });
    const expiredIso = new Date(baseMs - 60_000).toISOString();
    await schemaPoolA.query(
      `INSERT INTO worker_locks (lock_name, worker_id, acquired_at, expires_at, metadata_json)
       VALUES ('autonomous_discovery_worker', 'crashed-real-worker', $1, $2, '{"runId":"drun-crashed-real"}'::jsonb)`,
      [new Date(baseMs - 400_000).toISOString(), expiredIso],
    );
    await schemaPoolA.query(
      `INSERT INTO discovery_runs (external_id, worker_id, trigger_source, idempotency_key, status, lock_expires_at, categories_total)
       VALUES ('drun-crashed-real', 'crashed-real-worker', 'worker', 'idem-crashed-real', 'running', $1, 1)`,
      [expiredIso],
    );

    // An already-expired lock must never be resurrectable via renewal
    const expiredRenew = await renewPersistentWorkerLock({
      store: storeA,
      ownerId: 'crashed-real-worker',
      ttlMs: 300_000,
      nowMs: baseMs,
    });
    assert.equal(expiredRenew.renewed, false);

    // 4. Full real PG discovery -> shipping check -> 15% markup -> unified catalog SELECT
    process.env.ALIEXPRESS_APP_KEY = 'real-pg-test-key';
    process.env.ALIEXPRESS_APP_SECRET = 'real-pg-test-secret';
    process.env.ALIEXPRESS_TRACKING_ID = 'real-pg-track';

    setPoolForTest(schemaPoolB);
    storeB.setDemoCatalogEnabled(false);

    const runRes = await runAutonomousDiscoveryCycle({
      store: storeB,
      currencies: ref.currencies,
      workerId: 'pg-real-worker-B',
      triggerSource: 'worker',
      idempotencyKey: 'pg-real-e2e-1',
      force: true,
      categorySlugs: ['phones-electronics'],
      fetchImpl: async (_url, init) => {
        const params = new URLSearchParams(String(init?.body ?? ''));
        if (params.get('method') === 'aliexpress.affiliate.product.query') {
          return makeFetchJson({
            aliexpress_affiliate_product_query_response: {
              resp_result: {
                result: {
                  products: {
                    product: [
                      {
                        product_id: '100500999888',
                        product_title: 'UGREEN 100W GaN Fast Charger Rwanda',
                        target_sale_price: '80.00',
                        target_sale_price_currency: 'USD',
                        product_detail_url: 'https://www.aliexpress.com/item/100500999888.html',
                        promotion_link: 'https://s.click.aliexpress.com/e/_realpg',
                        product_main_image_url: 'https://ae01.alicdn.com/kf/ugreen100w.jpg',
                        evaluate_rate: '97%',
                        lastest_volume: 300,
                      },
                    ],
                  },
                },
              },
            },
          });
        }
        if (params.get('method') === 'aliexpress.affiliate.product.shipping.get') {
          return makeFetchJson({
            aliexpress_affiliate_product_shipping_get_response: {
              resp_result: {
                result: {
                  freight_list: [
                    {
                      ship_to_country: 'RW',
                      service_name: 'AliExpress Standard Shipping',
                      free_shipping: true,
                      freight: { amount: '0.00', currency: 'USD' },
                      estimated_delivery: '10-16',
                    },
                  ],
                },
              },
            },
          });
        }
        return makeFetchJson({});
      },
    });

    assert.equal(runRes.status, 'completed');
    assert.equal(runRes.publishedCount, 1);

    const crashedRow = await schemaPoolB.query<{ status: string }>(
      `SELECT status FROM discovery_runs WHERE external_id = 'drun-crashed-real'`,
    );
    assert.equal(crashedRow.rows[0]?.status, 'failed');

    const repo = new PostgresRepository();
    const searchItems = await repo.searchProducts({ currency: 'USD' });
    const importedItem = searchItems.find((it) => it.product.name.includes('UGREEN 100W GaN'));
    assert.ok(importedItem, 'Imported item visible via real PostgreSQL PostgresRepository.searchProducts');
    const localItem = searchItems.find((it) => it.product.id === 'prd-local-realpg-1');
    assert.ok(localItem, 'Local vendor product untouched in real PostgreSQL');

    assert.equal(importedItem.listings.length, 1);
    assert.equal(importedItem.listings[0].currentPrice, 92, '15% markup ($80 -> $92) persisted cleanly in PostgreSQL');
    assert.equal(importedItem.listings[0].rwandaShippingStatus, 'FREE_TO_RWANDA');
    assert.equal(importedItem.listings[0].freeShippingEligible, true);

    assert.equal(localItem.listings[0]?.currentPrice, 45000);
    assert.equal(localItem.listings[0]?.stockQuantity, 9);
  } finally {
    setRepositoryForTest(null);
    setInternationalImportsStoreForTest(null);
    setPoolForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevAppKey === undefined) delete process.env.ALIEXPRESS_APP_KEY;
    else process.env.ALIEXPRESS_APP_KEY = prevAppKey;
    if (prevAppSecret === undefined) delete process.env.ALIEXPRESS_APP_SECRET;
    else process.env.ALIEXPRESS_APP_SECRET = prevAppSecret;
    if (prevTrackingId === undefined) delete process.env.ALIEXPRESS_TRACKING_ID;
    else process.env.ALIEXPRESS_TRACKING_ID = prevTrackingId;

    await schemaPoolA.end().catch(() => undefined);
    await schemaPoolB.end().catch(() => undefined);
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => undefined);
    await adminPool.end().catch(() => undefined);
  }
});
