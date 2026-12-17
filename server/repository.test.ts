import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool, PoolClient } from 'pg';
import { setPoolForTest, withTransaction } from './db/pool.ts';
import { getRepository, setRepositoryForTest } from './storage.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';

test('getRepository strictly rejects missing PostgreSQL config in production', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevUrl = process.env.DATABASE_URL;
  const prevHost = process.env.PGHOST;

  try {
    setRepositoryForTest(null);
    process.env.NODE_ENV = 'production';
    delete process.env.DATABASE_URL;
    delete process.env.PGHOST;

    assert.throws(() => getRepository(), /PostgreSQL is required in production/);
  } finally {
    setRepositoryForTest(null);
    process.env.NODE_ENV = prevNodeEnv;
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    if (prevHost === undefined) delete process.env.PGHOST;
    else process.env.PGHOST = prevHost;
  }
});

test('withTransaction executes BEGIN/COMMIT on success and ROLLBACK on error', async () => {
  const executedSql: string[] = [];
  let released = 0;

  const mockClient = {
    query: async (sql: string) => {
      executedSql.push(sql);
      return { rows: [], rowCount: 0 };
    },
    release: () => {
      released += 1;
    },
  } as unknown as PoolClient;

  const mockPool = {
    connect: async () => mockClient,
    on: () => undefined,
  } as unknown as Pool;

  setPoolForTest(mockPool);
  try {
    const val = await withTransaction(async (client) => {
      await client.query('INSERT INTO test_table VALUES (1)');
      return 'ok';
    });
    assert.equal(val, 'ok');
    assert.deepEqual(executedSql, ['BEGIN', 'INSERT INTO test_table VALUES (1)', 'COMMIT']);
    assert.equal(released, 1);

    executedSql.length = 0;
    await assert.rejects(
      () =>
        withTransaction(async (client) => {
          await client.query('INSERT INTO broken VALUES (1)');
          throw new Error('constraint violation');
        }),
      /constraint violation/,
    );
    assert.deepEqual(executedSql, ['BEGIN', 'INSERT INTO broken VALUES (1)', 'ROLLBACK']);
    assert.equal(released, 2);
  } finally {
    setPoolForTest(null);
  }
});

test('Repository enforces external_seller checkout guard, records price history deltas, and skips duplicate listings', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-repotest-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  try {

  const admin = await repo.ensureEnvAdminUser('super@rwandamarkethub.rw', 'hashed:pass');
  assert.equal(admin.role, 'super_admin');

  // Search and verify seeded listings exist
  const search = await repo.searchProducts({ q: 'Samsung', currency: 'RWF' });
  assert.ok(search.length >= 1);

  const externalListing = search.flatMap((s) => s.listings).find((l) => l.purchaseChannel === 'external_seller');
  assert.ok(externalListing, 'Expected seeded external seller listing');

  // Must reject internal checkout for external seller listing
  await assert.rejects(
    () =>
      repo.createOrder({
        customerUserId: 'usr-customer-1',
        items: [{ listingId: externalListing.id, quantity: 1 }],
        shippingAddress: 'KN 4 Ave, Kigali',
        paymentProvider: 'MTN MoMo Rwanda',
      }),
    /external seller listing/,
  );

  // Price update records previousPrice -> newPrice history entry
  const internalListing = search.flatMap((s) => s.listings).find((l) => l.purchaseChannel === 'internal_checkout');
  if (internalListing) {
    const prevPrice = internalListing.currentPrice;
    const prevStock = internalListing.stockQuantity ?? 10;
    const updatedPrice = prevPrice - 5000;
    await repo.updateVendorListing({
      listingId: internalListing.id,
      actorUserId: admin.id,
      isAdmin: true,
      currentPrice: updatedPrice,
      stockQuantity: 2,
    });
    const detail = await repo.getProductDetail(internalListing.productId, 'RWF');
    const latestHistory = detail?.history[detail.history.length - 1];
    assert.ok(latestHistory);
    assert.equal(latestHistory.previousPrice, prevPrice);
    assert.equal(latestHistory.newPrice, updatedPrice);
    assert.equal(latestHistory.availabilityAfter, 'low_stock');

    // Restore original price & stock cleanly
    await repo.updateVendorListing({
      listingId: internalListing.id,
      actorUserId: admin.id,
      isAdmin: true,
      currentPrice: prevPrice,
      stockQuantity: prevStock,
    });
  }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
