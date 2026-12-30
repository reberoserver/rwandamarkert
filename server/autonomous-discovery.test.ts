import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { CurrencyInfo, Product, ProductListing } from '../shared/types.ts';
import { createMarketHubApp } from '../server.ts';
import { signSessionToken } from './auth.ts';
import { setPoolForTest } from './db/pool.ts';
import { safeFetchExternal } from './domain.ts';
import { runWorkerCycle } from '../scanner/worker.ts';
import { classifyDiscoveredProduct, matchAgainstUnifiedCatalog } from './imports/categorizer.ts';
import { InternationalImportsStore, setInternationalImportsStoreForTest } from './imports/store.ts';
import {
  queryAliExpressProductShipping,
  testAliExpressGatewayConnection,
} from './imports/aliexpress-adapter.ts';
import {
  acquirePersistentWorkerLock,
  publishSweepItem,
  recoverStaleRunsAndRetryFailedJobs,
  releasePersistentWorkerLock,
  renewPersistentWorkerLock,
  resolveExceptionItem,
  retryFailedDiscoveryRun,
  runAutonomousDiscoveryCycle,
  runSweepMonitoringCycle,
} from './imports/sweep-service.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
import { PostgresRepository } from './repositories/postgres.ts';
import { setRepositoryForTest } from './storage.ts';
import type { MarketHubDatabase } from './repositories/types.ts';

const TEST_CURRENCIES: CurrencyInfo[] = [
  {
    code: 'RWF',
    name: 'Rwandan Franc',
    symbol: 'RWF',
    decimalPlaces: 0,
    rateFromRwf: 1,
    source: 'Test',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    decimalPlaces: 2,
    rateFromRwf: 1 / 1380,
    source: 'Test',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function createIsolatedDevDb(): { db: MarketHubDatabase; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-auto-test-'));
  const repo = new DevPreviewRepository(path.join(dir, 'db.json'));
  const db = repo.getInternalDb();
  return {
    db,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function makeFetchJson(
  payload: unknown,
  status = 200,
  headerMap: Record<string, string> = {},
): Awaited<ReturnType<typeof safeFetchExternal>> {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headerMap,
    },
  });
}

async function withAliExpressEnv<T>(
  creds: { appKey?: string; appSecret?: string; trackingId?: string } | null,
  fn: () => Promise<T>,
): Promise<T> {
  const prevKey = process.env.ALIEXPRESS_APP_KEY;
  const prevSecret = process.env.ALIEXPRESS_APP_SECRET;
  const prevTrack = process.env.ALIEXPRESS_TRACKING_ID;

  if (!creds) {
    delete process.env.ALIEXPRESS_APP_KEY;
    delete process.env.ALIEXPRESS_APP_SECRET;
    delete process.env.ALIEXPRESS_TRACKING_ID;
  } else {
    if (creds.appKey) process.env.ALIEXPRESS_APP_KEY = creds.appKey;
    else delete process.env.ALIEXPRESS_APP_KEY;
    if (creds.appSecret) process.env.ALIEXPRESS_APP_SECRET = creds.appSecret;
    else delete process.env.ALIEXPRESS_APP_SECRET;
    if (creds.trackingId) process.env.ALIEXPRESS_TRACKING_ID = creds.trackingId;
    else delete process.env.ALIEXPRESS_TRACKING_ID;
  }

  try {
    return await fn();
  } finally {
    if (prevKey === undefined) delete process.env.ALIEXPRESS_APP_KEY;
    else process.env.ALIEXPRESS_APP_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.ALIEXPRESS_APP_SECRET;
    else process.env.ALIEXPRESS_APP_SECRET = prevSecret;
    if (prevTrack === undefined) delete process.env.ALIEXPRESS_TRACKING_ID;
    else process.env.ALIEXPRESS_TRACKING_ID = prevTrack;
  }
}

test('Autonomous discovery halts with NEEDS_CONFIGURATION when AliExpress credentials are missing and never simulates products', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(null, async () => {
      const store = new InternationalImportsStore(false);
      const initialProductCount = devDb.products.length;

      const result = await runAutonomousDiscoveryCycle({
        store,
        currencies: TEST_CURRENCIES,
        workerId: 'test-worker-1',
        triggerSource: 'admin_manual',
        force: true,
        explicitDevDb: devDb,
      });

      assert.equal(result.ok, false);
      assert.equal(result.status, 'awaiting_credentials');
      assert.equal(result.discoveredCount, 0);
      assert.equal(result.publishedCount, 0);
      assert.deepEqual(result.missingEnvVars, [
        'ALIEXPRESS_APP_KEY',
        'ALIEXPRESS_APP_SECRET',
        'ALIEXPRESS_TRACKING_ID',
      ]);
      assert.equal(store.getSweepConfig().engineStatus, 'NEEDS_CONFIGURATION');
      assert.equal(store.getSweepItems().length, 0);
      assert.equal(devDb.products.length, initialProductCount);
    });
  } finally {
    cleanup();
  }
});

test('Autonomous discovery filters Rwanda free shipping strictly, applies 15% markup, classifies categories, and publishes to both unified MarketHub catalog and International Imports', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        const store = new InternationalImportsStore(false);

        const mockFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          const method = params.get('method');
          const shipTo = params.get('ship_to_country');

          if (method === 'aliexpress.affiliate.product.query') {
            assert.equal(shipTo, 'RW');
            return makeFetchJson(
              {
                aliexpress_affiliate_product_query_response: {
                  resp_result: {
                    result: {
                      products: {
                        product: [
                          {
                            product_id: 'AE-FREE-RW-100',
                            product_title: 'Xiaomi Redmi Watch 4 Bluetooth Smartwatch Amoled',
                            product_description: 'Waterproof smartwatch with GPS',
                            product_main_image_url: 'https://ae01.alicdn.com/kf/watch4.jpg',
                            target_sale_price: '100.00',
                            target_sale_price_currency: 'USD',
                            promotion_link: 'https://s.click.aliexpress.com/e/_watch4',
                            product_detail_url: 'https://www.aliexpress.com/item/100500111222.html',
                            shop_title: 'Xiaomi Mi Official Store',
                            evaluate_rate: '4.8',
                            evaluate_count: 1420,
                            lastest_volume: 1420,
                          },
                          {
                            product_id: 'AE-PAID-RW-200',
                            product_title: 'UGREEN Wireless Earbuds TWS',
                            product_main_image_url: 'https://ae01.alicdn.com/kf/tws.jpg',
                            target_sale_price: '40.00',
                            target_sale_price_currency: 'USD',
                            product_detail_url: 'https://www.aliexpress.com/item/100500222333.html',
                            shop_title: 'UGREEN Official Store',
                            evaluate_rate: '4.7',
                            lastest_volume: 300,
                          },
                          {
                            product_id: 'AE-KE-ONLY-300',
                            product_title: 'Anker Soundcore Mini Speaker',
                            product_main_image_url: 'https://ae01.alicdn.com/kf/speaker.jpg',
                            target_sale_price: '35.00',
                            target_sale_price_currency: 'USD',
                            product_detail_url: 'https://www.aliexpress.com/item/100500333444.html',
                            shop_title: 'Soundcore Direct',
                          },
                        ],
                      },
                    },
                  },
                },
              },
              200,
              { 'x-ratelimit-remaining': '98' },
            );
          }

          if (method === 'aliexpress.affiliate.product.shipping.get') {
            assert.equal(shipTo, 'RW');
            const productId = params.get('product_id');
            if (productId === 'AE-FREE-RW-100') {
              return makeFetchJson({
                aliexpress_affiliate_product_shipping_get_response: {
                  resp_result: {
                    result: {
                      freight_list: [
                        {
                          ship_to_country: 'RW',
                          service_name: 'AliExpress Selection Standard',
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
            if (productId === 'AE-PAID-RW-200') {
              return makeFetchJson({
                aliexpress_affiliate_product_shipping_get_response: {
                  resp_result: {
                    result: {
                      freight_list: [
                        {
                          ship_to_country: 'RW',
                          service_name: 'DHL Express',
                          free_shipping: false,
                          freight: { amount: '12.50', currency: 'USD' },
                          estimated_delivery: '5-8',
                        },
                      ],
                    },
                  },
                },
              });
            }
            // AE-KE-ONLY-300 claims destination KE instead of RW -> must reject
            return makeFetchJson({
              aliexpress_affiliate_product_shipping_get_response: {
                resp_result: {
                  result: {
                    freight_list: [
                      {
                        ship_to_country: 'KE',
                        service_name: 'Free Shipping to Kenya',
                        free_shipping: true,
                        freight: { amount: '0.00', currency: 'USD' },
                      },
                    ],
                  },
                },
              },
            });
          }

          throw new Error(`Unexpected API call: ${method}`);
        };

        const res = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'test-worker-rw',
          triggerSource: 'worker',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: mockFetch,
          explicitDevDb: devDb,
        });

        assert.equal(res.ok, true);
        assert.equal(res.status, 'completed');
        assert.equal(res.discoveredCount, 3);
        assert.equal(res.freeRwandaCount, 1);
        assert.equal(res.rejectedShippingCount, 2);
        assert.equal(res.publishedCount, 1);

        // Verify free item pricing, evidence & dual publishing
        const publishedItem = store.getSweepItems().find((i) => i.supplierProductId === 'AE-FREE-RW-100')!;
        assert.equal(publishedItem.importStatus, 'published');
        assert.equal(publishedItem.supplierPrice, 100);
        assert.equal(publishedItem.markupPercent, 15);
        assert.equal(publishedItem.displayedPrice, 115);
        assert.equal(publishedItem.rwandaShippingStatus, 'FREE_TO_RWANDA');
        assert.equal(publishedItem.shippingEvidence?.destinationCountry, 'RW');
        assert.equal(publishedItem.sellerRating, 4.8);
        assert.equal(publishedItem.reviewCount, 1420);
        assert.ok(publishedItem.markethubProductId);
        assert.ok(publishedItem.markethubListingId);

        // Verify International Imports storefront has it
        assert.ok(store.getProductById(publishedItem.publishedProductId!));

        // Verify unified MarketHub catalog (products + product_listings + price_history) has it cleanly
        const unifiedProduct = devDb.products.find((p: Product) => p.id === publishedItem.markethubProductId)!;
        assert.ok(unifiedProduct);
        const unifiedListing = devDb.listings.find((l: ProductListing) => l.id === publishedItem.markethubListingId)!;
        assert.ok(unifiedListing);
        assert.equal(unifiedListing.currentPrice, 115);
        assert.equal(unifiedListing.freeShippingEligible, true);
        assert.equal(unifiedListing.rwandaShippingStatus, 'FREE_TO_RWANDA');
        assert.equal(unifiedListing.shippingCost, 0);
        assert.equal(unifiedListing.affiliateUrl, 'https://s.click.aliexpress.com/e/_watch4');
        assert.equal(unifiedListing.sellerRating, 4.8);
        assert.equal(unifiedListing.reviewCount, 1420);

        // Verify paid & wrong-country shipping were rejected cleanly and NOT published
        const paidRejected = store.getSweepItems().find((i) => i.supplierProductId === 'AE-PAID-RW-200')!;
        assert.equal(paidRejected.importStatus, 'rejected_shipping');
        assert.equal(paidRejected.isPublished, false);

        const keRejected = store.getSweepItems().find((i) => i.supplierProductId === 'AE-KE-ONLY-300')!;
        assert.equal(keRejected.importStatus, 'rejected_shipping');
        assert.equal(keRejected.rwandaShippingStatus, 'SHIPPING_UNAVAILABLE');
        assert.equal(keRejected.isPublished, false);

        // Verify quota header stored
        assert.equal(store.getSweepConfig().apiQuotaRemaining, 98);
      },
    );
  } finally {
    cleanup();
  }
});

test('Multi-tier categorizer, canonical product matcher (attaching without mutating local vendor prices), and exception queue resolution work cleanly', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    const baseCategories = devDb.categories;
    const vendorProduct: Product = devDb.products[0];
    const vendorListingBefore = { ...devDb.listings.find((l: ProductListing) => l.productId === vendorProduct.id)! };

    // High-confidence category classification
    const petCat = await classifyDiscoveredProduct({
      title: 'Interactive Cat Toy Feather Ball Dog Collar Leash',
      description: 'Durable pet feeder bowl and grooming brush',
      supplierCategoryHint: 'Pet Supplies',
      categories: baseCategories,
    });
    assert.equal(petCat.categorySlug, 'pet-supplies');
    assert.equal(petCat.uncertain, false);

    // Uncertain vague title routes to exception review
    const vagueCat = await classifyDiscoveredProduct({
      title: 'ZX-900 Universal Component Module',
      description: 'Multi-purpose item',
      categories: baseCategories,
    });
    assert.equal(vagueCat.uncertain, true);
    assert.ok(vagueCat.confidence < 0.55);

    // High-confidence product match (via GTIN) attaches without modifying vendor listing
    const exactMatch = matchAgainstUnifiedCatalog({
      title: `${vendorProduct.brand} ${vendorProduct.name}`,
      gtin: vendorProduct.gtin,
      existingProducts: devDb.products,
    });
    assert.equal(exactMatch.kind, 'exact_match');
    assert.equal(exactMatch.matchedProduct?.id, vendorProduct.id);

    // Mid-confidence match check
    const ambigMatch = matchAgainstUnifiedCatalog({
      title: `${vendorProduct.brand} Protective Travel Case Bundle`,
      existingProducts: [
        {
          ...vendorProduct,
          id: 'prod-ambig-1',
          name: `${vendorProduct.brand} Protective Travel Bundle`,
          gtin: undefined,
        },
      ],
    });
    assert.ok(ambigMatch.confidence >= 0.45);

    // Run autonomous discovery with an uncertain-category product -> queues in exception_review -> resolve via admin action
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        const mockFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('method') === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  result: {
                    products: {
                      product: [
                        {
                          product_id: 'AE-AMBIG-999',
                          product_title: 'Samsung Galaxy S24 Ultra Leather Cover Protector Stand',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/zx900.jpg',
                          target_sale_price: '50.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500999111.html',
                          shop_title: 'Global Parts Store',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          return makeFetchJson({
            aliexpress_affiliate_product_shipping_get_response: {
              resp_result: {
                result: {
                  freight_list: [
                    {
                      ship_to_country: 'RW',
                      service_name: 'Cainiao Super Economy Global',
                      free_shipping: true,
                      freight: { amount: '0.00', currency: 'USD' },
                      estimated_delivery: '14-22',
                    },
                  ],
                },
              },
            },
          });
        };

        const runRes = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'test-exc',
          triggerSource: 'admin_manual',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: mockFetch,
          explicitDevDb: devDb,
        });

        assert.equal(runRes.exceptionCount, 1);
        assert.equal(runRes.publishedCount, 0);
        const excItem = store.getSweepItems()[0];
        assert.equal(excItem.importStatus, 'exception_review');

        // Admin resolves exception & attaches to canonical vendorProduct
        const resolved = await resolveExceptionItem({
          store,
          id: excItem.id,
          action: 'approve_publish',
          categoryId: vendorProduct.categoryId,
          matchProductId: vendorProduct.id,
          currencies: TEST_CURRENCIES,
          actorEmail: 'admin@markethub.rw',
          explicitDevDb: devDb,
        });

        assert.equal(resolved?.importStatus, 'published');
        assert.equal(resolved?.markethubProductId, vendorProduct.id);

        // Confirm local vendor's original listing remained completely untouched
        const vendorListingAfter = devDb.listings.find((l: ProductListing) => l.id === vendorListingBefore.id)!;
        assert.equal(vendorListingAfter.currentPrice, vendorListingBefore.currentPrice);
        assert.equal(vendorListingAfter.sellerName, vendorListingBefore.sellerName);
        // And new AliExpress listing was added separately to the same canonical product
        const allProductListings = devDb.listings.filter((l: ProductListing) => l.productId === vendorProduct.id);
        assert.ok(allProductListings.some((l: ProductListing) => l.id === resolved?.markethubListingId));
      },
    );
  } finally {
    cleanup();
  }
});

test('Distributed lock prevents concurrent overlapping discovery runs and recovers expired stale locks', async () => {
  const store = new InternationalImportsStore(false);
  const first = store.tryAcquireDiscoveryLock({
    workerId: 'worker-A',
    triggerSource: 'worker',
    idempotencyKey: 'key-1',
    categoriesTotal: 13,
    lockTtlMs: 30_000,
  });
  assert.equal(first.acquired, true);

  const overlap = store.tryAcquireDiscoveryLock({
    workerId: 'worker-B',
    triggerSource: 'scheduler',
    idempotencyKey: 'key-2',
    categoriesTotal: 13,
  });
  assert.equal(overlap.acquired, false);

  // Force expiration of worker-A's lock and verify stale recovery lets worker-C acquire
  store.updateDiscoveryRun(first.run!.id, {
    lockExpiresAt: new Date(Date.now() - 5_000).toISOString(),
  });
  const recoveredCount = store.recoverStaleDiscoveryRuns();
  assert.equal(recoveredCount, 1);
  assert.equal(store.getDiscoveryRunById(first.run!.id)?.status, 'failed');

  const nextLock = store.tryAcquireDiscoveryLock({
    workerId: 'worker-C',
    triggerSource: 'worker',
    idempotencyKey: 'key-3',
    categoriesTotal: 13,
  });
  assert.equal(nextLock.acquired, true);
});

test('HTTP 429 rate limits stop run cleanly with rate_limited status and unified listings reflect live approval', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'k', appSecret: 's', trackingId: 't' },
      async () => {
        const store = new InternationalImportsStore(false);

        let rateLimitNow = false;
        const mockFetch: typeof safeFetchExternal = async (_url, init) => {
          if (rateLimitNow) {
            return makeFetchJson({ error_response: { msg: 'Too many requests' } }, 429);
          }
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('method') === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  result: {
                    products: {
                      product: [
                        {
                          product_id: 'AE-MON-777',
                          product_title: 'Samsung 65W USB-C Power Bank Charger',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/pb65.jpg',
                          target_sale_price: '80.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500777888.html',
                          shop_title: 'PowerTech Store',
                          evaluate_rate: '4.9',
                          lastest_volume: 550,
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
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
                      estimated_delivery: '10-14',
                    },
                  ],
                },
              },
            },
          });
        };

        const initialRun = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w1',
          triggerSource: 'worker',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: mockFetch,
          explicitDevDb: devDb,
        });
        assert.equal(initialRun.publishedCount, 1);
        const item = store.getSweepItems()[0];
        assert.equal(
          devDb.listings.find((l: ProductListing) => l.id === item.markethubListingId)?.isApproved,
          true,
        );

        // Now simulate HTTP 429 rate-limit on subsequent run
        rateLimitNow = true;
        const rateRun = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w2',
          triggerSource: 'worker',
          idempotencyKey: 'rate-limit-run',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: mockFetch,
          explicitDevDb: devDb,
        });
        assert.equal(rateRun.status, 'rate_limited');
        assert.ok(rateRun.run?.errorMessage?.includes('429'));
      },
    );
  } finally {
    cleanup();
  }
});

test('PostgreSQL persistence failures propagate loudly instead of silently returning success in PG mode', async () => {
  const prevUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh';

  const failingPool = {
    query: async () => {
      throw new Error('PG_WRITE_FAILURE: relation unavailable');
    },
    connect: async () =>
      ({
        query: async (sql: string) => {
          if (sql.trim() === 'BEGIN' || sql.trim() === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          throw new Error('PG_WRITE_FAILURE: transaction aborted');
        },
        release: () => undefined,
      }) as unknown as PoolClient,
    on: () => undefined,
    end: async () => undefined,
  } as unknown as Pool;

  setPoolForTest(failingPool);
  try {
    await withAliExpressEnv(
      { appKey: 'k', appSecret: 's', trackingId: 't' },
      async () => {
        const store = new InternationalImportsStore(false);
        await assert.rejects(
          () =>
            runSweepMonitoringCycle({
              store,
              currencies: TEST_CURRENCIES,
              force: true,
            }).then(() =>
              runAutonomousDiscoveryCycle({
                store,
                currencies: TEST_CURRENCIES,
                workerId: 'pg-fail-worker',
                triggerSource: 'worker',
                force: true,
              }),
            ),
          /PG_WRITE_FAILURE|transaction aborted/i,
        );
      },
    );
  } finally {
    setPoolForTest(null);
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
  }
});

test('Background monitoring updates unified MarketHub listing price, withdraws free shipping label, and deactivates out-of-stock listings', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        const mockDiscoveryFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('method') === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  result: {
                    products: {
                      product: [
                        {
                          product_id: 'AE-MON-UNIFIED-1',
                          product_title: 'Anker 737 140W GaN Fast Charger Station',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/anker737.jpg',
                          target_sale_price: '80.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://partner.example/mon-unified?id=1',
                          shop_title: 'Anker Official Global',
                          evaluate_rate: '4.9',
                          evaluate_count: 820,
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          return makeFetchJson({
            aliexpress_affiliate_product_shipping_get_response: {
              resp_result: {
                result: {
                  freight_list: [
                    {
                      ship_to_country: 'RW',
                      service_name: 'AliExpress Selection Standard',
                      free_shipping: true,
                      freight: { amount: '0.00', currency: 'USD' },
                      estimated_delivery: '9-15',
                    },
                  ],
                },
              },
            },
          });
        };

        const runRes = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'mon-worker',
          triggerSource: 'worker',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: mockDiscoveryFetch,
          explicitDevDb: devDb,
        });
        assert.equal(runRes.publishedCount, 1);

        const swept = store.getSweepItems().find((i) => i.supplierProductId === 'AE-MON-UNIFIED-1')!;
        store.updateSupplier('sup-intl-partner', {
          endpointUrl: 'https://feeds.partner.example/mon-unified.json',
        });
        // Point sourceUrl to registered partner feed so monitoring connector transport simulates live supplier shifts cleanly
        store.upsertSweepItem({
          ...swept,
          sourceUrl: 'https://feeds.partner.example/mon-unified.json',
          canonicalUrl: 'https://feeds.partner.example/mon-unified.json',
        });

        let step: 'price_and_paid_ship' | 'out_of_stock' = 'price_and_paid_ship';
        const monTransport = async () =>
          makeFetchJson([
            step === 'price_and_paid_ship'
              ? {
                  id: 'AE-MON-UNIFIED-1',
                  title: 'Anker 737 140W GaN Fast Charger Station',
                  price: 100,
                  currency: 'USD',
                  image_url: 'https://ae01.alicdn.com/kf/anker737.jpg',
                  productUrl: 'https://feeds.partner.example/mon-unified.json',
                  ships_to_rwanda: true,
                  shipping_verified: true,
                  shipping_cost: 14,
                  free_shipping_rwanda: false,
                  availability: 'in_stock',
                  stockQuantity: 18,
                }
              : {
                  id: 'AE-MON-UNIFIED-1',
                  title: 'Anker 737 140W GaN Fast Charger Station',
                  price: 100,
                  currency: 'USD',
                  image_url: 'https://ae01.alicdn.com/kf/anker737.jpg',
                  productUrl: 'https://feeds.partner.example/mon-unified.json',
                  ships_to_rwanda: true,
                  shipping_verified: true,
                  shipping_cost: 14,
                  free_shipping_rwanda: false,
                  availability: 'out_of_stock',
                  stockQuantity: 0,
                },
          ]);

        // Step 1: Price change 80 -> 100 (+15% => 115) & Free shipping withdrawn -> PAID_SHIPPING
        const mon1 = await runSweepMonitoringCycle({
          store,
          currencies: TEST_CURRENCIES,
          transport: monTransport,
          force: true,
          explicitDevDb: devDb,
        });
        assert.equal(mon1.priceUpdates, 1);
        assert.equal(mon1.shippingWithdrawals, 1);

        const unifiedAfter1 = devDb.listings.find((l: ProductListing) => l.id === swept.markethubListingId)!;
        assert.equal(unifiedAfter1.currentPrice, 115);
        assert.equal(unifiedAfter1.freeShippingEligible, false);
        assert.equal(unifiedAfter1.rwandaShippingStatus, 'PAID_SHIPPING');
        assert.equal(unifiedAfter1.shippingCost, 14);

        // Step 2: Product goes out_of_stock -> unified listing & International Imports product deactivated
        step = 'out_of_stock';
        const mon2 = await runSweepMonitoringCycle({
          store,
          currencies: TEST_CURRENCIES,
          transport: monTransport,
          force: true,
          explicitDevDb: devDb,
        });
        assert.equal(mon2.unavailableCount, 1);

        const unifiedAfter2 = devDb.listings.find((l: ProductListing) => l.id === swept.markethubListingId)!;
        assert.equal(unifiedAfter2.isApproved, false);
        assert.equal(unifiedAfter2.availability, 'out_of_stock');
        assert.equal(store.getProductById(swept.publishedProductId!), undefined);
      },
    );
  } finally {
    cleanup();
  }
});

test('Category 5 Shoes & Bags classification, SKU shipping propagation, affiliate commission enrichment, and quality gating', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'ae-key', appSecret: 'ae-secret', trackingId: 'ae-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        const shoesCat = store.getDiscoveryCategories().find((c) => c.slug === 'shoes-accessories');
        assert.equal(shoesCat?.name, 'Shoes & Bags');

        const classifiedShoes = await classifyDiscoveredProduct({
          title: 'Genuine Leather Crossbody Handbag & Running Sneakers Bundle',
          description: 'Lightweight waterproof backpack and athletic shoes',
          supplierCategoryHint: 'Shoes & Bags',
          categories: devDb.categories,
        });
        assert.equal(classifiedShoes.categorySlug, 'shoes-accessories');
        assert.equal(classifiedShoes.categoryName, 'Shoes & Bags');

        const seenMethods: string[] = [];
        let seenSkuId: string | null = null;
        const mockFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          const method = params.get('method') ?? '';
          seenMethods.push(method);

          if (method === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  result: {
                    products: {
                      product: [
                        {
                          product_id: 'AE-SHOE-HIGH',
                          product_title: 'Men Leather Chelsea Boots & Travel Backpack',
                          product_description: 'Full-grain leather chelsea boots with breathable lining and water-resistant bag.',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/boots-hq.jpg',
                          target_sale_price: '60.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500555111.html',
                          shop_title: 'Kigali Step Leather Official',
                          commission_rate: '7.5%',
                          evaluate_rate: '4.9',
                          evaluate_count: 240,
                          sku_info_list: [
                            { sku_id: 'SKU-BOOT-42-BLK', sku_property: 'Black / EU 42', sku_sale_price: '60.00', sku_available_stock: 20 },
                          ],
                        },
                        {
                          product_id: 'AE-SHOE-LOWQ',
                          product_title: 'Shoe',
                          product_description: '',
                          product_main_image_url: '',
                          target_sale_price: '12.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500555222.html',
                          shop_title: '',
                          evaluate_rate: '1.5',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }

          if (method === 'aliexpress.affiliate.link.generate') {
            return makeFetchJson({
              aliexpress_affiliate_link_generate_response: {
                resp_result: {
                  result: {
                    promotion_links: {
                      promotion_link: [
                        {
                          source_value: 'https://www.aliexpress.com/item/100500555111.html',
                          promotion_link: 'https://s.click.aliexpress.com/e/_boots_rw',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }

          if (method === 'aliexpress.affiliate.product.shipping.get') {
            const productId = params.get('product_id');
            if (productId === 'AE-SHOE-HIGH') {
              seenSkuId = params.get('sku_id');
            }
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
                        estimated_delivery: '11-17',
                      },
                    ],
                  },
                },
              },
            });
          }

          throw new Error(`Unexpected method: ${method}`);
        };

        store.updateSweepConfig({ minQualityScore: 0.55 }, 'admin@markethub.rw');
        const res = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'shoe-worker',
          triggerSource: 'admin_manual',
          force: true,
          categorySlugs: ['shoes-accessories'],
          fetchImpl: mockFetch,
          explicitDevDb: devDb,
        });

        assert.equal(res.publishedCount, 1);
        assert.equal(res.exceptionCount, 1);
        assert.ok(seenMethods.includes('aliexpress.affiliate.link.generate'));
        assert.equal(seenSkuId, 'SKU-BOOT-42-BLK');

        const highItem = store.getSweepItems().find((i) => i.supplierProductId === 'AE-SHOE-HIGH')!;
        assert.equal(highItem.importStatus, 'published');
        assert.equal(highItem.workflowStage, 'PUBLISHED');
        assert.equal(highItem.affiliateCommissionRate, 7.5);
        assert.equal(highItem.affiliateCommissionAmount, 4.5);
        assert.equal(highItem.affiliateUrl, 'https://s.click.aliexpress.com/e/_boots_rw');
        assert.ok(typeof highItem.fxRateUsed === 'number' && highItem.fxRateUsed > 0);
        assert.ok(typeof highItem.fxConvertedAt === 'string');

        const lowItem = store.getSweepItems().find((i) => i.supplierProductId === 'AE-SHOE-LOWQ')!;
        assert.equal(lowItem.importStatus, 'exception_review');
        assert.equal(lowItem.workflowStage, 'REVIEW_REQUIRED');
        assert.ok((lowItem.qualityScore ?? 1) < 0.55);
      },
    );
  } finally {
    cleanup();
  }
});

test('Daily API quota enforcement halts discovery when exhausted and resets after 24h window', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'ae-key', appSecret: 'ae-secret', trackingId: 'ae-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        const futureReset = new Date(Date.now() + 3_600_000).toISOString();
        store.updateSweepConfig(
          {
            dailyApiRequestLimit: 10,
            dailyApiRequestsUsed: 10,
            dailyQuotaResetAt: futureReset,
          },
          'admin@markethub.rw',
        );

        let fetchCalled = false;
        const blocked = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'quota-worker',
          triggerSource: 'worker',
          force: true,
          fetchImpl: async () => {
            fetchCalled = true;
            return makeFetchJson({});
          },
          explicitDevDb: devDb,
        });
        assert.equal(blocked.ok, false);
        assert.equal(blocked.status, 'rate_limited');
        assert.equal(fetchCalled, false);

        // Expired quota window resets automatically and permits discovery
        store.updateSweepConfig(
          {
            dailyApiRequestLimit: 20,
            dailyApiRequestsUsed: 20,
            dailyQuotaResetAt: new Date(Date.now() - 10_000).toISOString(),
          },
          'admin@markethub.rw',
        );
        const okAfterReset = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'quota-worker',
          triggerSource: 'worker',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: async (_url, init) => {
            const m = new URLSearchParams(String(init?.body ?? '')).get('method');
            if (m === 'aliexpress.affiliate.product.query') {
              return makeFetchJson({
                aliexpress_affiliate_product_query_response: {
                  resp_result: { result: { products: { product: [] } } },
                },
              });
            }
            return makeFetchJson({});
          },
          explicitDevDb: devDb,
        });
        assert.equal(okAfterReset.ok, true);
        assert.equal(store.getSweepConfig().dailyApiRequestsUsed, 1);
      },
    );
  } finally {
    cleanup();
  }
});

test('Direct AliExpress IOP monitoring marks dead images/out-of-stock unavailable and logs supplier & publication history', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'ae-key', appSecret: 'ae-secret', trackingId: 'ae-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        const discoveryRes = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'mon-direct-w1',
          triggerSource: 'worker',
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
                            product_id: 'AE-DIRECT-MON-1',
                            product_title: 'Xiaomi Poco Fast Charging Smartphone',
                            product_description: '128GB Dual SIM 5G smartphone unlocked for global bands.',
                            product_main_image_url: 'https://ae01.alicdn.com/kf/poco-dead.jpg',
                            target_sale_price: '200.00',
                            target_sale_price_currency: 'USD',
                            product_detail_url: 'https://www.aliexpress.com/item/100500888999.html',
                            promotion_link: 'https://s.click.aliexpress.com/e/_poco',
                            shop_title: 'Xiaomi Global Direct',
                            evaluate_rate: '4.9',
                            evaluate_count: 500,
                          },
                        ],
                      },
                    },
                  },
                },
              });
            }
            return makeFetchJson({
              aliexpress_affiliate_product_shipping_get_response: {
                resp_result: {
                  result: {
                    freight_list: [
                      {
                        ship_to_country: 'RW',
                        service_name: 'AliExpress Selection Standard',
                        free_shipping: true,
                        freight: { amount: '0.00', currency: 'USD' },
                        estimated_delivery: '8-14',
                      },
                    ],
                  },
                },
              },
            });
          },
          explicitDevDb: devDb,
        });
        assert.equal(discoveryRes.publishedCount, 1);
        const item = store.getSweepItems()[0];

        // Now monitor via direct AliExpress IOP API (no custom connector transport) where image returns HTTP 404
        const monSummary = await runSweepMonitoringCycle({
          store,
          currencies: TEST_CURRENCIES,
          force: true,
          explicitDevDb: devDb,
          aliExpressFetch: async (url, init) => {
            const targetUrl = String(url);
            if (targetUrl.includes('poco-dead.jpg')) {
              return new Response('', { status: 404 });
            }
            const params = new URLSearchParams(String(init?.body ?? ''));
            if (params.get('method') === 'aliexpress.affiliate.productdetail.get') {
              return makeFetchJson({
                aliexpress_affiliate_productdetail_get_response: {
                  resp_result: {
                    result: {
                      products: {
                        product: [
                          {
                            product_id: 'AE-DIRECT-MON-1',
                            product_title: 'Xiaomi Poco Fast Charging Smartphone',
                            product_main_image_url: 'https://ae01.alicdn.com/kf/poco-dead.jpg',
                            target_sale_price: '200.00',
                            target_sale_price_currency: 'USD',
                            product_detail_url: 'https://www.aliexpress.com/item/100500888999.html',
                            shop_title: 'Xiaomi Global Direct',
                          },
                        ],
                      },
                    },
                  },
                },
              });
            }
            return makeFetchJson({
              aliexpress_affiliate_product_shipping_get_response: {
                resp_result: {
                  result: {
                    freight_list: [
                      {
                        ship_to_country: 'RW',
                        service_name: 'AliExpress Selection Standard',
                        free_shipping: true,
                        freight: { amount: '0.00', currency: 'USD' },
                      },
                    ],
                  },
                },
              },
            });
          },
        });

        assert.equal(monSummary.checkedCount, 1);
        assert.equal(monSummary.unavailableCount, 1);
        const refreshed = store.getSweepItemById(item.id)!;
        assert.equal(refreshed.importStatus, 'unavailable');
        assert.equal(refreshed.isPublished, false);
        assert.equal(
          devDb.listings.find((l: ProductListing) => l.id === refreshed.markethubListingId)?.isApproved,
          false,
        );
        assert.ok(store.getSupplierStatusHistory(item.id).length >= 1);
        assert.ok(store.getPublicationHistory(item.id).some((h) => h.action === 'deactivated'));
      },
    );
  } finally {
    cleanup();
  }
});

test('Persistent worker lock contention, stale run recovery retry, and manual retryFailedDiscoveryRun work deterministically', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'ae-key', appSecret: 'ae-secret', trackingId: 'ae-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        const lockA = await acquirePersistentWorkerLock({ store, ownerId: 'worker-alpha', ttlMs: 60_000 });
        assert.equal(lockA.acquired, true);
        const lockB = await acquirePersistentWorkerLock({ store, ownerId: 'worker-beta', ttlMs: 60_000 });
        assert.equal(lockB.acquired, false);
        assert.equal(lockB.lock.workerId, 'worker-alpha');

        const released = await releasePersistentWorkerLock({ store, ownerId: 'worker-alpha' });
        assert.equal(released, true);

        const lockAfter = await acquirePersistentWorkerLock({ store, ownerId: 'worker-beta', ttlMs: 60_000 });
        assert.equal(lockAfter.acquired, true);
        await releasePersistentWorkerLock({ store, ownerId: 'worker-beta' });

        // Seed an expired failed run past retryBackoffMinutes so recoverStaleRunsAndRetryFailedJobs retries cleanly
        const stuck = store.tryAcquireDiscoveryLock({
          workerId: 'crashed-worker',
          triggerSource: 'worker',
          idempotencyKey: 'crashed-key-1',
          categoriesTotal: 1,
          lockTtlMs: 30_000,
        });
        store.updateDiscoveryRun(stuck.run!.id, {
          lockExpiresAt: new Date(Date.now() - 120_000).toISOString(),
          startedAt: new Date(Date.now() - 2_000_000).toISOString(),
        });
        store.updateSweepConfig(
          { engineStatus: 'RUNNING', retryBackoffMinutes: 1, maxRetryAttempts: 3 },
          'admin@markethub.rw',
        );

        const recovery1 = await recoverStaleRunsAndRetryFailedJobs({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'recovery-worker',
          explicitDevDb: devDb,
          fetchImpl: async () =>
            makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            }),
        });
        assert.equal(recovery1.staleRecovered, 1);

        // Mark recovered failed run finishedAt past retryBackoffMinutes so scheduler auto-retry executes cleanly
        store.updateDiscoveryRun(stuck.run!.id, {
          status: 'failed',
          finishedAt: new Date(Date.now() - 120_000).toISOString(),
        });
        const recovery2 = await recoverStaleRunsAndRetryFailedJobs({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'recovery-worker',
          explicitDevDb: devDb,
          fetchImpl: async () =>
            makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            }),
        });
        assert.ok(recovery2.retriedRun);
        assert.equal(recovery2.retriedRun?.status, 'completed');

        // Also verify manual retryFailedDiscoveryRun re-runs the failed run ID
        const manualRetry = await retryFailedDiscoveryRun({
          store,
          runId: stuck.run!.id,
          currencies: TEST_CURRENCIES,
          actorEmail: 'admin@markethub.rw',
          explicitDevDb: devDb,
          fetchImpl: async () =>
            makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            }),
        });
        assert.equal(manualRetry.ok, true);
        assert.equal(manualRetry.status, 'completed');
      },
    );
  } finally {
    cleanup();
  }
});

test('HTTP routes: /api/worker/cron/run auth, unverified_shipping storefront filter, /api/imports/demo/toggle, /api/admin/sweep/runs/:id/retry, and /api/admin/imports/suppliers/:id/test', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-http-auto-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  const store = new InternationalImportsStore(false);
  setRepositoryForTest(repo);
  setInternationalImportsStoreForTest(store);

  const prevCronSecret = process.env.WORKER_CRON_SECRET;
  process.env.WORKER_CRON_SECRET = 'cron-secret-test-value-987654';

  const { app } = await createMarketHubApp({ repo, serveClientAssets: false });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    // 1. Worker cron endpoint rejects missing or bad secret, accepts valid secret and super_admin JWT
    const unauthCron = await fetch(`http://127.0.0.1:${port}/api/worker/cron/run`, { method: 'POST' });
    assert.equal(unauthCron.status, 401);

    const badSecretCron = await fetch(`http://127.0.0.1:${port}/api/worker/cron/run`, {
      method: 'POST',
      headers: { 'x-cron-secret': 'wrong-secret' },
    });
    assert.equal(badSecretCron.status, 401);

    const validCron = await fetch(`http://127.0.0.1:${port}/api/worker/cron/run`, {
      method: 'POST',
      headers: { 'x-cron-secret': 'cron-secret-test-value-987654', 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(validCron.status, 200);
    const validCronJson = (await validCron.json()) as { ok: boolean; authorizedVia: string };
    assert.equal(validCronJson.ok, true);
    assert.equal(validCronJson.authorizedVia, 'cron_secret');

    const adminToken = signSessionToken({
      id: 'usr-super-test',
      email: 'admin@markethub.rw',
      role: 'super_admin',
    });

    const superAdminCron = await fetch(`http://127.0.0.1:${port}/api/worker/cron/run`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(superAdminCron.status, 200);

    // 2. Demo toggle accepts `{ enabled }` and returns exact demoCount (0 when off, 21 when on)
    const toggleOff = await fetch(`http://127.0.0.1:${port}/api/admin/imports/demo/toggle`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(toggleOff.status, 200);
    const toggleOffJson = (await toggleOff.json()) as { demoEnabled: boolean; demoCount: number };
    assert.equal(toggleOffJson.demoEnabled, false);
    assert.equal(toggleOffJson.demoCount, 0);

    // 3. Publish a SHIPPING_UNVERIFIED sweep item through publishSweepItem and filter via shipping=unverified_shipping
    store.updateSweepConfig({ autoPublishRequireFreeRwanda: false, publishingMode: 'MANUAL_APPROVAL' }, 'admin@markethub.rw');
    const swpUnv = store.upsertSweepItem({
      id: 'swp-unv-1',
      sweepJobId: 'job-unv-1',
      supplierId: 'sup-aliexpress',
      supplierPlatform: 'aliexpress',
      supplierProductId: 'AE-UNV-1',
      sku: 'AE-UNV-SKU',
      gtin: null,
      canonicalUrl: 'https://www.aliexpress.com/item/100500444555.html',
      title: 'USB-C Hub Aluminum Adapter',
      description: '7-in-1 USB-C hub',
      imageUrl: 'https://ae01.alicdn.com/kf/usbhub.jpg',
      images: ['https://ae01.alicdn.com/kf/usbhub.jpg'],
      categoryId: 'cat-laptops',
      categorySlug: 'computers-accessories',
      categoryName: 'Computers & Accessories',
      variants: [],
      availableSizes: [],
      availableColors: [],
      supplierPrice: 20,
      supplierCurrency: 'USD',
      markupPercent: 15,
      markupAmount: 3,
      displayedPrice: 23,
      displayedCurrency: 'USD',
      roundingRule: 'none',
      sellerName: 'AliExpress Verified',
      sellerRating: 4.6,
      reviewCount: 120,
      sourceUrl: 'https://www.aliexpress.com/item/100500444555.html',
      affiliateUrl: 'https://www.aliexpress.com/item/100500444555.html',
      availability: 'in_stock',
      stockQuantity: 25,
      rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
      shippingCost: null,
      shippingCurrency: 'USD',
      shippingDestination: 'RW',
      freeShippingEligible: false,
      freeShippingCondition: null,
      freeShippingMinOrderUsd: null,
      freeShippingMinQuantity: null,
      shippingMethod: 'Supplier shipping quote pending verification',
      deliveryRestrictions: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      importStatus: 'pending_review',
      workflowStage: 'VALIDATED',
      qualityScore: 0.85,
      isPublished: false,
      isDuplicate: false,
      duplicateOfId: null,
      validationErrors: [],
      failureReason: null,
      lastCheckedAt: new Date().toISOString(),
      publishedProductId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const unverifiedProd = await publishSweepItem(
      store,
      swpUnv.id,
      TEST_CURRENCIES,
      'admin@markethub.rw',
      repo.getInternalDb(),
    );
    assert.ok(unverifiedProd.isPublished);

    const unvResp = await fetch(
      `http://127.0.0.1:${port}/api/imports/products?country=RW&currency=USD&shipping=unverified_shipping`,
    );
    assert.equal(unvResp.status, 200);
    const unvJson = (await unvResp.json()) as {
      items: Array<{ product: { id: string; rwandaShippingStatus?: string }; shipping: { freeShippingEligible: boolean } }>;
    };
    assert.equal(unvJson.items.length, 1);
    assert.equal(unvJson.items[0].product.id, unverifiedProd.publishedProductId);
    assert.equal(unvJson.items[0].shipping.freeShippingEligible, false);

    // 4. Live AliExpress test endpoint reports NEEDS_CONFIGURATION accurately when keys are missing
    await withAliExpressEnv(null, async () => {
      const testSupResp = await fetch(`http://127.0.0.1:${port}/api/admin/imports/suppliers/sup-aliexpress/test`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ destinationCountry: 'RW', verifyLiveApi: true }),
      });
      assert.equal(testSupResp.status, 200);
      const testSupJson = (await testSupResp.json()) as { passed: boolean; credentialsConfigured: boolean };
      assert.equal(testSupJson.credentialsConfigured, false);
      assert.equal(testSupJson.passed, false);
    });

    // 5. Failed discovery run retry route returns awaiting_credentials cleanly when unconfigured
    const failedRun = store.tryAcquireDiscoveryLock({
      workerId: 'w-fail',
      triggerSource: 'worker',
      idempotencyKey: 'http-fail-retry',
      categoriesTotal: 1,
    });
    store.updateDiscoveryRun(failedRun.run!.id, { status: 'failed', finishedAt: new Date().toISOString() });
    const retryResp = await fetch(`http://127.0.0.1:${port}/api/admin/sweep/runs/${failedRun.run!.id}/retry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(retryResp.status, 200);
    const retryJson = (await retryResp.json()) as { status: string };
    assert.equal(retryJson.status, 'awaiting_credentials');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setRepositoryForTest(null);
    setInternationalImportsStoreForTest(null);
    if (prevCronSecret === undefined) delete process.env.WORKER_CRON_SECRET;
    else process.env.WORKER_CRON_SECRET = prevCronSecret;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

function createWorkerConcurrencyPgMock(options?: {
  categories?: Array<{
    external_id: string;
    slug: string;
    name: string;
    aliexpress_category_id: string;
    markethub_category_slug: string;
    keywords: string;
    is_enabled: boolean;
    sort_order: number;
  }>;
  seedCatalog?: boolean;
}) {
  const workerLocks = new Map<
    string,
    {
      lock_name: string;
      worker_id: string;
      acquired_at: string;
      expires_at: string;
      metadata_json: Record<string, unknown>;
    }
  >();
  const lockRenewals: Array<{ lockName: string; workerId: string; expiresAt: string }> = [];
  const discoveryRunLockExtensions: Array<{ externalId: string; workerId: string; lockExpiresAt: string }> = [];
  const discoveryRuns = new Map<string, Record<string, unknown>>();
  let sweepSettings: Record<string, unknown> = {
    id: 'default',
    default_markup_percent: 15,
    rounding_mode: 'none',
    category_markup_overrides_json: {},
    publishing_mode: 'AUTO_PUBLISH',
    auto_publish_require_free_rwanda: true,
    monitor_interval_minutes: 180,
    max_requests_per_minute: 20,
    engine_status: 'RUNNING',
    discovery_interval_minutes: 180,
    products_per_run: 25,
    products_per_category: 10,
    daily_api_request_limit: 2000,
    daily_api_requests_used: 0,
    daily_quota_reset_at: null,
    min_quality_score: 0.45,
    max_imported_products: 500,
    enable_duplicate_detection: true,
    max_retry_attempts: 3,
    retry_backoff_minutes: 10,
    destination_country: 'RW',
    min_supplier_price_usd: null,
    max_supplier_price_usd: null,
    min_seller_rating: null,
    min_review_count: null,
    max_delivery_days: null,
    last_discovery_at: null,
    next_discovery_at: null,
    last_discovery_error: null,
    api_quota_remaining: null,
    api_quota_reset_at: null,
    scheduler_heartbeat_at: null,
    updated_by: 'system',
    updated_at: new Date().toISOString(),
  };
  const discoveryCategories = (options?.categories ?? [
    {
      external_id: 'dcat-phones-electronics',
      slug: 'phones-electronics',
      name: 'Phones & Electronics',
      aliexpress_category_id: '509',
      markethub_category_slug: 'smartphones',
      keywords: 'smartwatch charger',
      is_enabled: true,
      sort_order: 1,
    },
  ]).map((c) => ({
    ...c,
    last_discovered_at: null as string | null,
    last_item_count: 0,
    last_free_rwanda_count: 0,
  }));
  const sweepItems = new Map<string, Record<string, unknown>>();
  const productCategories = [
    { id: 1, external_id: 'cat-1', slug: 'smartphones', name: 'Phones & Electronics', sort_order: 1 },
    { id: 2, external_id: 'cat-2', slug: 'laptops', name: 'Computers & Peripherals', sort_order: 2 },
  ];

  // Optional full unified catalog PG tables (marketplaces, products, product_images, product_listings, price_history, currencies)
  let nextMktId = 2;
  let nextProdId = 2;
  let nextLstId = 2;
  const pgMarketplaces: Array<{ id: number; slug: string; name: string }> = [
    { id: 1, slug: 'kigali-local-vendor', name: 'Kigali Electronics Hub' },
  ];
  const pgProducts: Array<Record<string, unknown>> = options?.seedCatalog
    ? [
        {
          id: 1,
          external_id: 'prd-local-rw-1',
          canonical_slug: 'kigali-local-usb-c-dock',
          name: 'Kigali Local USB-C Workstation Dock',
          brand: 'KigaliTech',
          model_code: 'KT-DOCK-1',
          normalized_specs_key: 'kigalitech|kt-dock-1',
          category_id: 1,
          description: 'Stocked locally in Kigali Nyarugenge warehouse.',
          specs_json: { Brand: 'KigaliTech', Origin: 'Rwanda Local Stock' },
          search_count: 15,
          view_count: 42,
          is_approved: true,
          deleted_at: null,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ]
    : [];
  const pgProductImages: Array<{ product_id: number; image_url: string; is_primary: boolean; sort_order: number }> =
    options?.seedCatalog
      ? [
          {
            product_id: 1,
            image_url: 'https://markethub.rw/local-dock.jpg',
            is_primary: true,
            sort_order: 0,
          },
        ]
      : [];
  const pgListings: Array<Record<string, unknown>> = options?.seedCatalog
    ? [
        {
          id: 1,
          external_id: 'lst-local-rw-1',
          product_id: 1,
          marketplace_id: 1,
          external_listing_id: 'LOCAL-DOCK-1',
          seller_name: 'Kigali Electronics Hub (Local)',
          seller_location: 'Kigali, Rwanda',
          country_code: 'RW',
          seller_country_code: 'RW',
          available_countries: ['RW'],
          delivery_destinations: ['Kigali Same-Day Pickup'],
          listing_type: 'local_stock',
          raw_title: 'Kigali Local USB-C Workstation Dock',
          product_url: 'https://markethub.rw/vendor/kigali-dock',
          image_url: 'https://markethub.rw/local-dock.jpg',
          condition: 'new',
          availability: 'in_stock',
          stock_quantity: 12,
          current_price: 450000,
          original_price: 450000,
          currency_code: 'RWF',
          data_provenance: 'vendor_direct',
          purchase_channel: 'local_vendor',
          is_sponsored: false,
          is_approved: true,
          is_reported: false,
          report_reason: null,
          click_count: 5,
          search_appearances: 20,
          variants_json: [],
          free_shipping_eligible: true,
          rwanda_shipping_status: 'FREE_TO_RWANDA',
          shipping_cost: 0,
          shipping_currency: 'RWF',
          shipping_verified_at: '2026-01-01T00:00:00.000Z',
          affiliate_url: null,
          supplier_price: null,
          supplier_currency: null,
          markup_percent: null,
          affiliate_commission_rate: null,
          fx_rate_used: null,
          fx_converted_at: null,
          estimated_delivery_min_days: 1,
          estimated_delivery_max_days: 1,
          seller_rating: 4.9,
          review_count: 34,
          last_verified_at: '2026-01-01T00:00:00.000Z',
          last_scanned_at: '2026-01-01T00:00:00.000Z',
          deleted_at: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ]
    : [];
  const pgPriceHistory: Array<Record<string, unknown>> = [];

  const handleQuery = async (rawSql: string, params: unknown[] = []) => {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    const upper = sql.toUpperCase();

    if (upper === 'BEGIN' || upper === 'COMMIT' || upper === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }

    if (upper.startsWith('DELETE FROM WORKER_LOCKS WHERE LOCK_NAME = $1 AND EXPIRES_AT <=')) {
      const lockName = String(params[0]);
      const cutoffMs = params.length >= 2 ? Date.parse(String(params[1])) : Date.now();
      const existing = workerLocks.get(lockName);
      if (existing && Date.parse(existing.expires_at) <= cutoffMs) {
        workerLocks.delete(lockName);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (upper.startsWith('DELETE FROM WORKER_LOCKS WHERE EXPIRES_AT <=')) {
      const cutoffMs = params.length >= 1 ? Date.parse(String(params[0])) : Date.now();
      let deleted = 0;
      for (const [k, v] of workerLocks.entries()) {
        if (Date.parse(v.expires_at) <= cutoffMs) {
          workerLocks.delete(k);
          deleted += 1;
        }
      }
      return { rows: [], rowCount: deleted };
    }

    if (upper.startsWith('DELETE FROM WORKER_LOCKS WHERE LOCK_NAME = $1 AND WORKER_ID = $2')) {
      const lockName = String(params[0]);
      const workerId = String(params[1]);
      const existing = workerLocks.get(lockName);
      if (existing && existing.worker_id === workerId) {
        workerLocks.delete(lockName);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (upper.startsWith('DELETE FROM WORKER_LOCKS WHERE LOCK_NAME = $1')) {
      const lockName = String(params[0]);
      const had = workerLocks.delete(lockName);
      return { rows: [], rowCount: had ? 1 : 0 };
    }

    if (upper.startsWith('UPDATE WORKER_LOCKS')) {
      const lockName = String(params[0]);
      const workerId = String(params[1]);
      const expiresAt = String(params[2]);
      const metaRaw = params[3];
      const checkMs = params.length >= 5 ? Date.parse(String(params[4])) : null;
      const existing = workerLocks.get(lockName);
      if (
        !existing ||
        existing.worker_id !== workerId ||
        (checkMs !== null && Date.parse(existing.expires_at) <= checkMs)
      ) {
        return { rows: [], rowCount: 0 };
      }
      const next = {
        ...existing,
        expires_at: expiresAt,
        metadata_json: metaRaw ? JSON.parse(String(metaRaw)) : existing.metadata_json,
      };
      workerLocks.set(lockName, next);
      lockRenewals.push({ lockName, workerId, expiresAt });
      return { rows: [next], rowCount: 1 };
    }

    if (upper.startsWith('INSERT INTO WORKER_LOCKS')) {
      const isFiveParams = params.length >= 5;
      const lockName = String(params[0]);
      const workerId = String(params[1]);
      const nowIso = isFiveParams ? String(params[2]) : new Date().toISOString();
      const nowCompareMs = isFiveParams ? Date.parse(nowIso) : Date.now();
      const expiresAt = String(isFiveParams ? params[3] : params[2]);
      const metaRaw = isFiveParams ? params[4] : params[3];
      const meta = metaRaw ? JSON.parse(String(metaRaw)) : {};

      const existing = workerLocks.get(lockName);
      if (
        existing &&
        existing.worker_id !== workerId &&
        Date.parse(existing.expires_at) > nowCompareMs
      ) {
        return { rows: [], rowCount: 0 };
      }
      const preserveAcquired =
        existing && existing.worker_id === workerId && Date.parse(existing.expires_at) > nowCompareMs;
      const next = {
        lock_name: lockName,
        worker_id: workerId,
        acquired_at: preserveAcquired ? existing.acquired_at : nowIso,
        expires_at: expiresAt,
        metadata_json: meta,
      };
      workerLocks.set(lockName, next);
      return { rows: [next], rowCount: 1 };
    }

    if (upper.includes('FROM WORKER_LOCKS')) {
      if (params.length >= 1) {
        const lock = workerLocks.get(String(params[0]));
        if (lock && (!upper.includes('EXPIRES_AT > NOW()') || Date.parse(lock.expires_at) > Date.now())) {
          return { rows: [lock], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      const rows = Array.from(workerLocks.values()).filter((l) => Date.parse(l.expires_at) > Date.now());
      return { rows, rowCount: rows.length };
    }

    if (upper.startsWith('UPDATE DISCOVERY_RUNS SET LOCK_EXPIRES_AT =')) {
      const extId = String(params[0]);
      const workerId = String(params[1]);
      const lockExpiresAt = String(params[2]);
      const run = discoveryRuns.get(extId);
      if (run && String(run.worker_id) === workerId && run.status === 'running') {
        discoveryRuns.set(extId, { ...run, lock_expires_at: lockExpiresAt });
        discoveryRunLockExtensions.push({ externalId: extId, workerId, lockExpiresAt });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (upper.startsWith('UPDATE DISCOVERY_RUNS SET STATUS = \'FAILED\'')) {
      const cutoffMs = params.length >= 1 ? Date.parse(String(params[0])) : Date.now();
      const nowIso = new Date().toISOString();
      const updatedRows: Array<{ external_id: string }> = [];
      for (const [id, run] of discoveryRuns.entries()) {
        if (run.status === 'running' && Date.parse(String(run.lock_expires_at)) <= cutoffMs) {
          discoveryRuns.set(id, {
            ...run,
            status: 'failed',
            error_message:
              run.error_message || 'Worker lock expired before completion; recovered automatically.',
            finished_at: nowIso,
          });
          updatedRows.push({ external_id: String(run.external_id) });
        }
      }
      return { rows: updatedRows, rowCount: updatedRows.length };
    }

    if (upper.startsWith('INSERT INTO DISCOVERY_RUNS')) {
      const extId = String(params[0]);
      const workerId = String(params[1]);
      const status = String(params[4]);
      const idempotencyKey = String(params[3]);
      if (status === 'running') {
        const conflictRunning = Array.from(discoveryRuns.values()).find(
          (r) => r.status === 'running' && r.external_id !== extId,
        );
        if (conflictRunning) {
          throw new Error('duplicate key value violates unique constraint "idx_discovery_single_running_lock"');
        }
      }
      const conflictIdem = Array.from(discoveryRuns.values()).find(
        (r) => r.idempotency_key === idempotencyKey && r.external_id !== extId,
      );
      if (conflictIdem) {
        throw new Error('duplicate key value violates unique constraint "discovery_runs_idempotency_key_key"');
      }
      discoveryRuns.set(extId, {
        external_id: extId,
        worker_id: workerId,
        trigger_source: params[2],
        idempotency_key: idempotencyKey,
        status,
        lock_expires_at: params[5],
        categories_total: params[6],
        categories_completed: params[7],
        discovered_count: params[8],
        free_rwanda_count: params[9],
        rejected_shipping_count: params[10],
        imported_count: params[11],
        published_count: params[12],
        updated_count: params[13],
        unavailable_count: params[14],
        exception_count: params[15],
        duplicate_count: params[16],
        failed_count: params[17],
        error_message: params[18],
        logs_json: JSON.parse(String(params[19] ?? '[]')),
        started_at: params[20],
        finished_at: params[21],
      });
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM DISCOVERY_RUNS')) {
      const rows = Array.from(discoveryRuns.values()).sort((a, b) =>
        String(b.started_at).localeCompare(String(a.started_at)),
      );
      return { rows, rowCount: rows.length };
    }

    if (upper.startsWith('INSERT INTO DISCOVERY_CATEGORIES')) {
      const slug = String(params[1]);
      const idx = discoveryCategories.findIndex((c) => c.slug === slug);
      if (idx >= 0) {
        discoveryCategories[idx] = {
          ...discoveryCategories[idx],
          last_discovered_at: (params[8] as string | null) ?? discoveryCategories[idx].last_discovered_at,
          last_item_count: Number(params[9] ?? 0),
          last_free_rwanda_count: Number(params[10] ?? 0),
        };
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.startsWith('UPDATE SWEEP_SETTINGS SET')) {
      sweepSettings = {
        ...sweepSettings,
        default_markup_percent: params[0],
        rounding_mode: params[1],
        category_markup_overrides_json: JSON.parse(String(params[2] ?? '{}')),
        publishing_mode: params[3],
        auto_publish_require_free_rwanda: params[4],
        monitor_interval_minutes: params[5],
        max_requests_per_minute: params[6],
        engine_status: params[7],
        discovery_interval_minutes: params[8],
        products_per_run: params[9],
        destination_country: params[10],
        min_supplier_price_usd: params[11],
        max_supplier_price_usd: params[12],
        min_seller_rating: params[13],
        min_review_count: params[14],
        max_delivery_days: params[15],
        last_discovery_at: params[16],
        next_discovery_at: params[17],
        last_discovery_error: params[18],
        api_quota_remaining: params[19],
        api_quota_reset_at: params[20],
        scheduler_heartbeat_at: params[21],
        updated_by: params[22],
        products_per_category: params[23],
        daily_api_request_limit: params[24],
        daily_api_requests_used: params[25],
        daily_quota_reset_at: params[26],
        min_quality_score: params[27],
        max_imported_products: params[28],
        enable_duplicate_detection: params[29],
        max_retry_attempts: params[30],
        retry_backoff_minutes: params[31],
        updated_at: new Date().toISOString(),
      };
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM SWEEP_SETTINGS')) {
      return { rows: [sweepSettings], rowCount: 1 };
    }

    if (upper.includes('FROM DISCOVERY_CATEGORIES')) {
      return { rows: discoveryCategories, rowCount: discoveryCategories.length };
    }

    if (upper.startsWith('INSERT INTO SWEEP_IMPORTED_PRODUCTS')) {
      sweepItems.set(String(params[0]), {
        external_id: params[0],
        sweep_job_id: params[1],
        discovery_run_id: params[2],
        discovery_category_slug: params[3],
        supplier_id: params[4],
        supplier_platform: params[5],
        supplier_product_id: params[6],
        title: params[10],
        category_id: params[14],
        category_slug: params[15],
        category_name: params[16],
        supplier_price: params[20],
        displayed_price: params[24],
        rwanda_shipping_status: params[34],
        import_status: params[47],
        is_published: params[48],
        markethub_product_id: params[58],
        markethub_listing_id: params[59],
        published_product_id: params[69],
      });
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM SWEEP_IMPORTED_PRODUCTS')) {
      return { rows: Array.from(sweepItems.values()), rowCount: sweepItems.size };
    }

    if (upper.includes('FROM CURRENCIES')) {
      return {
        rows: TEST_CURRENCIES.map((c) => ({
          code: c.code,
          name: c.name,
          symbol: c.symbol,
          decimal_places: c.decimalPlaces,
          rate_from_rwf: c.rateFromRwf,
          source: c.source,
          updated_at: c.updatedAt,
        })),
        rowCount: TEST_CURRENCIES.length,
      };
    }

    if (upper.includes('FROM PRODUCT_CATEGORIES')) {
      if (params.length >= 1 && Array.isArray(params[0])) {
        const tokens = (params[0] as string[]).map((t) => String(t).toLowerCase());
        const hit = productCategories.find(
          (c) => tokens.includes(c.external_id.toLowerCase()) || tokens.includes(c.slug.toLowerCase()),
        );
        return hit ? { rows: [hit], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      const rows = productCategories.map((c) => ({
        ...c,
        ext_id: c.external_id,
      }));
      return { rows, rowCount: rows.length };
    }

    if (upper.startsWith('INSERT INTO MARKETPLACES')) {
      const slug = String(params[0]);
      const existing = pgMarketplaces.find((m) => m.slug === slug);
      if (existing) {
        existing.name = String(params[1]);
        return { rows: [{ id: existing.id }], rowCount: 1 };
      }
      const created = { id: nextMktId++, slug, name: String(params[1]) };
      pgMarketplaces.push(created);
      return { rows: [{ id: created.id }], rowCount: 1 };
    }

    if (upper.startsWith('INSERT INTO PRODUCTS')) {
      const extId = String(params[0]);
      const slug = String(params[1]);
      const existing = pgProducts.find((p) => p.external_id === extId || p.canonical_slug === slug);
      if (existing) {
        return { rows: [{ id: existing.id, external_id: existing.external_id }], rowCount: 1 };
      }
      const created = {
        id: nextProdId++,
        external_id: extId,
        canonical_slug: slug,
        name: String(params[2]),
        brand: String(params[3]),
        model_code: String(params[4]),
        normalized_specs_key: String(params[5]),
        category_id: Number(params[6]),
        description: String(params[7]),
        specs_json: JSON.parse(String(params[8] ?? '{}')),
        search_count: 0,
        view_count: 0,
        is_approved: Boolean(params[9]),
        deleted_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      pgProducts.push(created);
      return { rows: [{ id: created.id, external_id: created.external_id }], rowCount: 1 };
    }

    if (upper.startsWith('UPDATE PRODUCTS')) {
      const pid = Number(params[0]);
      const prod = pgProducts.find((p) => p.id === pid);
      if (prod) {
        prod.name = params[1];
        prod.description = params[2];
        prod.category_id = params[3];
        prod.specs_json = JSON.parse(String(params[4] ?? '{}'));
        prod.is_approved = Boolean(params[5]);
        prod.updated_at = new Date().toISOString();
      }
      return { rows: [], rowCount: prod ? 1 : 0 };
    }

    if (upper.startsWith('INSERT INTO PRODUCT_IMAGES')) {
      const pid = Number(params[0]);
      const imgUrl = String(params[1]);
      if (!pgProductImages.some((im) => im.product_id === pid && im.image_url === imgUrl)) {
        pgProductImages.push({ product_id: pid, image_url: imgUrl, is_primary: true, sort_order: 0 });
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.startsWith('INSERT INTO PRODUCT_LISTINGS')) {
      const extId = String(params[0]);
      const existing = pgListings.find((l) => l.external_id === extId);
      const row = {
        id: existing ? Number(existing.id) : nextLstId++,
        external_id: extId,
        product_id: Number(params[1]),
        marketplace_id: Number(params[2]),
        external_listing_id: params[3],
        seller_name: params[4],
        seller_location: 'International Direct (Ships to Rwanda)',
        country_code: 'RW',
        seller_country_code: 'RW',
        available_countries: JSON.parse(String(params[5] ?? '["RW"]')),
        delivery_destinations: JSON.parse(String(params[6] ?? '[]')),
        listing_type: 'international_import',
        raw_title: params[7],
        product_url: params[8],
        image_url: params[9],
        gtin: params[10],
        model_number: params[11],
        variants_json: JSON.parse(String(params[12] ?? '[]')),
        condition: 'new',
        availability: params[13],
        stock_quantity: params[14],
        current_price: Number(params[15]),
        original_price: Number(params[16]),
        currency_code: params[17],
        data_provenance: 'authorized_feed',
        purchase_channel: 'external_seller',
        is_sponsored: false,
        is_reported: false,
        report_reason: null,
        click_count: 0,
        search_appearances: 0,
        is_approved: Boolean(params[18]),
        free_shipping_eligible: Boolean(params[19]),
        rwanda_shipping_status: params[20],
        shipping_cost: params[21],
        shipping_currency: params[22],
        shipping_verified_at: params[23],
        affiliate_url: params[24],
        supplier_price: Number(params[25]),
        supplier_currency: params[26],
        markup_percent: Number(params[27]),
        affiliate_commission_rate: params[28],
        fx_rate_used: params[29],
        fx_converted_at: params[30],
        estimated_delivery_min_days: params[31],
        estimated_delivery_max_days: params[32],
        seller_rating: params[33],
        review_count: params[34],
        last_verified_at: params[35],
        last_scanned_at: params[35],
        deleted_at: null,
        created_at: existing?.created_at ?? new Date().toISOString(),
      };
      if (existing) {
        Object.assign(existing, row);
      } else {
        pgListings.unshift(row);
      }
      return { rows: [{ id: row.id }], rowCount: 1 };
    }

    if (upper.startsWith('INSERT INTO PRICE_HISTORY')) {
      pgPriceHistory.push({ external_id: params[0], listing_id: params[1], product_id: params[2], new_price: params[4] });
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM PRODUCT_LISTINGS')) {
      if (upper.includes('SELECT ID, COALESCE(EXTERNAL_ID')) {
        const extId = String(params[0]);
        const mktId = Number(params[1]);
        const extLstId = String(params[2] ?? '').toLowerCase();
        const hit = pgListings.find(
          (l) =>
            l.external_id === extId ||
            (l.marketplace_id === mktId &&
              String(l.external_listing_id ?? '').toLowerCase() === extLstId &&
              l.listing_type === 'international_import'),
        );
        return hit
          ? {
              rows: [
                {
                  id: hit.id,
                  external_id: hit.external_id,
                  current_price: String(hit.current_price),
                  availability: hit.availability,
                },
              ],
              rowCount: 1,
            }
          : { rows: [], rowCount: 0 };
      }
      if (upper.includes("WHERE L.LISTING_TYPE = 'INTERNATIONAL_IMPORT'")) {
        const rows = pgListings
          .filter((l) => l.listing_type === 'international_import' && Boolean(l.is_approved))
          .map((l) => {
            const prod = pgProducts.find((p) => p.id === l.product_id);
            const cat =
              productCategories.find((c) => c.id === prod?.category_id) ?? productCategories[0];
            const mkt = pgMarketplaces.find((m) => m.id === l.marketplace_id);
            const imgs = pgProductImages
              .filter((im) => im.product_id === l.product_id)
              .map((im) => im.image_url);
            return {
              ...l,
              listing_ext_id: l.external_id,
              product_ext_id: prod?.external_id ?? String(l.product_id),
              marketplace_slug: mkt?.slug ?? 'aliexpress-affiliate',
              marketplace_name: mkt?.name ?? 'AliExpress Global Free-RW',
              product_brand: prod?.brand ?? 'Global Direct',
              product_title: l.raw_title ?? prod?.name ?? '',
              product_description: prod?.description ?? '',
              product_images: imgs,
              listing_image_url: l.image_url ?? null,
              category_ext_id: cat.external_id,
              category_slug: cat.slug,
              category_name: cat.name,
              displayed_price: Number(l.current_price),
              displayed_currency: l.currency_code ?? 'USD',
              sw_external_id: null,
            };
          });
        return { rows, rowCount: rows.length };
      }
      const onlyApproved = upper.includes('L.IS_APPROVED = TRUE');
      const rows = pgListings
        .filter((l) => !onlyApproved || Boolean(l.is_approved))
        .map((l) => {
          const prod = pgProducts.find((p) => p.id === l.product_id);
          const mkt = pgMarketplaces.find((m) => m.id === l.marketplace_id);
          return {
            ...l,
            ext_id: l.external_id,
            product_ext_id: prod?.external_id ?? String(l.product_id),
            seller_ext_id: l.listing_type === 'local_stock' ? 'vnd-kigali-1' : null,
            marketplace_ext_id: mkt?.slug ?? 'mkt-vendor-portal',
            store_ext_id: l.listing_type === 'local_stock' ? 'str-kigali-1' : null,
          };
        });
      return { rows, rowCount: rows.length };
    }

    if (upper.includes('FROM PRODUCTS')) {
      if (params.length >= 1 && (upper.includes('WHERE (EXTERNAL_ID = $1') || upper.includes('WHERE EXTERNAL_ID = $1'))) {
        const extOrId = String(params[0]);
        const slug = params.length >= 2 ? String(params[1]) : null;
        const hit = pgProducts.find(
          (p) => p.external_id === extOrId || String(p.id) === extOrId || (slug && p.canonical_slug === slug),
        );
        return hit ? { rows: [{ id: hit.id, external_id: hit.external_id }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      const onlyApproved = upper.includes('P.IS_APPROVED = TRUE');
      const rows = pgProducts
        .filter((p) => !onlyApproved || Boolean(p.is_approved))
        .map((p) => {
          const cat = productCategories.find((c) => c.id === p.category_id) ?? productCategories[0];
          const imgs = pgProductImages.filter((im) => im.product_id === p.id).map((im) => im.image_url);
          return {
            ...p,
            ext_id: p.external_id,
            category_ext_id: cat.external_id,
            images: imgs,
          };
        });
      return { rows, rowCount: rows.length };
    }

    return { rows: [], rowCount: 0 };
  };

  const mockClient = {
    query: handleQuery,
    release: () => undefined,
  } as unknown as PoolClient;

  const mockPool = {
    query: handleQuery,
    connect: async () => mockClient,
    on: () => undefined,
    end: async () => undefined,
  } as unknown as Pool;

  return {
    mockPool,
    workerLocks,
    lockRenewals,
    discoveryRuns,
    discoveryRunLockExtensions,
    sweepItems,
    pgProducts,
    pgListings,
    pgPriceHistory,
    setSweepSettings: (patch: Record<string, unknown>) => {
      sweepSettings = { ...sweepSettings, ...patch };
    },
  };
}

test('Concurrent PG workers: lock prevents simultaneous execution across processes and parallel invocations', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh_test';
  const pgMock = createWorkerConcurrencyPgMock();
  setPoolForTest(pgMock.mockPool);
  const { db: devDb, cleanup } = createIsolatedDevDb();

  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        const storeA = new InternationalImportsStore(false);
        const storeB = new InternationalImportsStore(false);

        const lockA = await acquirePersistentWorkerLock({
          store: storeA,
          ownerId: 'worker-proc-A',
          ttlMs: 120_000,
        });
        assert.equal(lockA.acquired, true);
        assert.equal(lockA.lock.workerId, 'worker-proc-A');

        // Separate process storeB cannot acquire worker lock OR run discovery while A holds PG lock
        const lockB = await acquirePersistentWorkerLock({
          store: storeB,
          ownerId: 'worker-proc-B',
          ttlMs: 120_000,
        });
        assert.equal(lockB.acquired, false);
        assert.equal(lockB.lock.workerId, 'worker-proc-A');

        const blockedB = await runAutonomousDiscoveryCycle({
          store: storeB,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-proc-B',
          triggerSource: 'worker',
          force: true,
          explicitDevDb: devDb,
          fetchImpl: async () => {
            throw new Error('Blocked worker B must never call AliExpress API');
          },
        });
        assert.equal(blockedB.ok, false);
        assert.equal(blockedB.status, 'skipped_locked');

        // Release Worker A's lock cleanly
        await releasePersistentWorkerLock({ store: storeA, ownerId: 'worker-proc-A' });
        assert.equal(pgMock.workerLocks.size, 0);

        // Concurrent Promise.all race between A and B -> strictly 1 succeeds, 1 is skipped_locked
        let releaseSlowFetch!: () => void;
        const slowFetchGate = new Promise<void>((resolve) => {
          releaseSlowFetch = resolve;
        });

        const slowSuccessFetch: typeof safeFetchExternal = async (_url, init) => {
          await slowFetchGate;
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('method') === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            });
          }
          return makeFetchJson({});
        };

        const runA = runAutonomousDiscoveryCycle({
          store: storeA,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-race-A',
          triggerSource: 'worker',
          idempotencyKey: 'race-A',
          force: true,
          explicitDevDb: devDb,
          fetchImpl: slowSuccessFetch,
        });
        // Give Worker A one microtask tick to persist its PG lock before Worker B races
        await new Promise((r) => setTimeout(r, 25));
        const runB = runAutonomousDiscoveryCycle({
          store: storeB,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-race-B',
          triggerSource: 'worker',
          idempotencyKey: 'race-B',
          force: true,
          explicitDevDb: devDb,
          fetchImpl: slowSuccessFetch,
        });

        setTimeout(() => releaseSlowFetch(), 40);
        const [resA, resB] = await Promise.all([runA, runB]);
        assert.equal(resA.status, 'completed');
        assert.equal(resB.status, 'skipped_locked');
      },
    );
  } finally {
    setPoolForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    cleanup();
  }
});

test('Stale PG locks expire safely and recover crashed worker discovery runs', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh_test';
  const pgMock = createWorkerConcurrencyPgMock();
  setPoolForTest(pgMock.mockPool);
  const { db: devDb, cleanup } = createIsolatedDevDb();

  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        const pastIso = new Date(Date.now() - 45 * 60_000).toISOString();
        const expiredIso = new Date(Date.now() - 25 * 60_000).toISOString();

        // Simulate crashed worker-A leaving both an expired PG worker_lock and an expired 'running' discovery_run
        pgMock.workerLocks.set('autonomous_discovery_worker', {
          lock_name: 'autonomous_discovery_worker',
          worker_id: 'crashed-worker-A',
          acquired_at: pastIso,
          expires_at: expiredIso,
          metadata_json: { runId: 'drun-crashed-1' },
        });
        pgMock.discoveryRuns.set('drun-crashed-1', {
          external_id: 'drun-crashed-1',
          worker_id: 'crashed-worker-A',
          trigger_source: 'worker',
          idempotency_key: 'crashed-1',
          status: 'running',
          lock_expires_at: expiredIso,
          categories_total: 1,
          categories_completed: 0,
          discovered_count: 0,
          free_rwanda_count: 0,
          rejected_shipping_count: 0,
          imported_count: 0,
          published_count: 0,
          updated_count: 0,
          unavailable_count: 0,
          exception_count: 0,
          duplicate_count: 0,
          failed_count: 0,
          error_message: null,
          logs_json: [],
          started_at: pastIso,
          finished_at: null,
        });

        const freshStoreB = new InternationalImportsStore(false);
        // Worker B takes over expired PG lock and updates worker_id to worker-B
        const lockB = await acquirePersistentWorkerLock({
          store: freshStoreB,
          ownerId: 'worker-B',
          ttlMs: 120_000,
        });
        assert.equal(lockB.acquired, true);
        assert.equal(lockB.lock.workerId, 'worker-B');
        assert.equal(pgMock.workerLocks.get('autonomous_discovery_worker')?.worker_id, 'worker-B');

        // First recovery marks expired PG run as failed (finished_at = NOW()), so backoff waits
        const recovery = await recoverStaleRunsAndRetryFailedJobs({
          store: freshStoreB,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-B',
          explicitDevDb: devDb,
          fetchImpl: async () =>
            makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            }),
        });
        assert.equal(recovery.staleRecovered, 1);
        assert.equal(pgMock.discoveryRuns.get('drun-crashed-1')?.status, 'failed');

        // Advance finishedAt past 10m backoff -> next recovery pass executes automatic retry
        freshStoreB.updateDiscoveryRun('drun-crashed-1', {
          finishedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        });
        const recoveryRetry = await recoverStaleRunsAndRetryFailedJobs({
          store: freshStoreB,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-B',
          explicitDevDb: devDb,
          fetchImpl: async () =>
            makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            }),
        });
        assert.ok(recoveryRetry.retriedRun, 'Recovered stale run triggers retry cleanly after backoff');
        assert.equal(recoveryRetry.retriedRun.status, 'completed');
      },
    );
  } finally {
    setPoolForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    cleanup();
  }
});

test('Worker restart recovery via runWorkerCycle hydrates PG state, processes pending jobs, and recovers stale runs without losing state', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh_test';
  const pgMock = createWorkerConcurrencyPgMock();
  setPoolForTest(pgMock.mockPool);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-worker-restart-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  setRepositoryForTest(repo);

  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        // Future next_discovery_at prevents live network AliExpress fetch while verifying full hydration & recovery
        const futureIso = new Date(Date.now() + 3_600_000).toISOString();
        const pastIso = new Date(Date.now() - 45 * 60_000).toISOString();
        const expiredIso = new Date(Date.now() - 10 * 60_000).toISOString();

        pgMock.setSweepSettings({
          engine_status: 'PAUSED',
          default_markup_percent: 15,
          next_discovery_at: futureIso,
        });
        pgMock.discoveryRuns.set('drun-stale-restart', {
          external_id: 'drun-stale-restart',
          worker_id: 'old-worker-pid',
          trigger_source: 'worker',
          idempotency_key: 'stale-restart-1',
          status: 'running',
          lock_expires_at: expiredIso,
          categories_total: 1,
          categories_completed: 0,
          discovered_count: 0,
          free_rwanda_count: 0,
          rejected_shipping_count: 0,
          imported_count: 0,
          published_count: 0,
          updated_count: 0,
          unavailable_count: 0,
          exception_count: 0,
          duplicate_count: 0,
          failed_count: 0,
          error_message: null,
          logs_json: [],
          started_at: pastIso,
          finished_at: null,
        });

        // Queue a pending scan job before simulated worker restart
        const connectors = await repo.listConnectors();
        assert.ok(connectors.length > 0);
        await repo.createScanJob({
          connectorId: connectors[0].id,
          connectorName: connectors[0].name,
          triggerSource: 'scheduler',
          maxAttempts: 3,
          timeoutMs: 15_000,
        });

        // Brand-new store simulating fresh worker process after restart
        const restartedStore = new InternationalImportsStore(false);
        restartedStore.updateSweepConfig({ defaultMarkupPercent: 22, engineStatus: 'NEEDS_CONFIGURATION' }, 'local-default');
        setInternationalImportsStoreForTest(restartedStore);

        const processedCount = await runWorkerCycle({
          includeEnabledEvenIfRecent: false,
          workerId: 'restarted-worker-01',
        });

        assert.equal(processedCount, 1, 'Pending connector scan job survived restart and was executed');
        assert.equal(
          restartedStore.getSweepConfig().defaultMarkupPercent,
          15,
          'runWorkerCycle hydrated sweep_settings from PostgreSQL on startup',
        );
        assert.equal(
          restartedStore.getSweepConfig().engineStatus,
          'PAUSED',
          'runWorkerCycle hydrated PAUSED engine_status from PG',
        );
        assert.equal(
          pgMock.discoveryRuns.get('drun-stale-restart')?.status,
          'failed',
          'Stale running discovery run recovered cleanly after restart',
        );
        assert.equal(pgMock.workerLocks.size, 0, 'Worker lock released cleanly at end of cycle');
      },
    );
  } finally {
    setInternationalImportsStoreForTest(null);
    setRepositoryForTest(null);
    setPoolForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Failed job retries enforce persistent consecutive failure counts and bounded exponential backoff', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        const store = new InternationalImportsStore(false);
        store.updateSweepConfig(
          {
            engineStatus: 'RUNNING',
            retryBackoffMinutes: 10,
            maxRetryAttempts: 3,
          },
          'admin@markethub.rw',
        );

        const noopFetch: typeof safeFetchExternal = async () =>
          makeFetchJson({
            aliexpress_affiliate_product_query_response: {
              resp_result: { result: { products: { product: [] } } },
            },
          });

        // 1 failure finished 11 min ago (> 10m * 2^0 = 10m) -> retries
        const r1 = store.tryAcquireDiscoveryLock({
          workerId: 'w-backoff',
          triggerSource: 'worker',
          idempotencyKey: 'backoff-1',
          categoriesTotal: 1,
        });
        store.updateDiscoveryRun(r1.run!.id, {
          status: 'failed',
          finishedAt: new Date(Date.now() - 11 * 60_000).toISOString(),
        });
        const retry1 = await recoverStaleRunsAndRetryFailedJobs({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w-backoff',
          explicitDevDb: devDb,
          fetchImpl: noopFetch,
        });
        assert.ok(retry1.retriedRun, '1st failure past 10m base backoff triggers retry');
        assert.equal(retry1.retriedRun.status, 'completed');

        // 2 consecutive failures after last completed run -> backoff = 10m * 2^(2-1) = 20m
        const r2a = store.tryAcquireDiscoveryLock({
          workerId: 'w-backoff',
          triggerSource: 'worker',
          idempotencyKey: 'backoff-2a',
          categoriesTotal: 1,
        });
        store.updateDiscoveryRun(r2a.run!.id, {
          status: 'failed',
          finishedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
        });
        const r2b = store.tryAcquireDiscoveryLock({
          workerId: 'w-backoff',
          triggerSource: 'worker',
          idempotencyKey: 'backoff-2b',
          categoriesTotal: 1,
        });
        // 15 minutes < 20m exponential backoff -> must defer retry
        store.updateDiscoveryRun(r2b.run!.id, {
          status: 'failed',
          finishedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        });

        const deferred = await recoverStaleRunsAndRetryFailedJobs({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w-backoff',
          explicitDevDb: devDb,
          fetchImpl: noopFetch,
        });
        assert.equal(deferred.retriedRun, null, '2nd consecutive failure inside 20m exponential backoff must wait');

        // Advance r2b finishedAt to 22m ago (> 20m exponential backoff) -> retries
        store.updateDiscoveryRun(r2b.run!.id, {
          finishedAt: new Date(Date.now() - 22 * 60_000).toISOString(),
        });
        const retry2 = await recoverStaleRunsAndRetryFailedJobs({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w-backoff',
          explicitDevDb: devDb,
          fetchImpl: noopFetch,
        });
        assert.ok(retry2.retriedRun, '2nd failure past 20m exponential backoff triggers retry');

        // 3 consecutive failures >= maxRetryAttempts (3) -> never retries even after 180m
        for (const key of ['cap-1', 'cap-2', 'cap-3']) {
          const rk = store.tryAcquireDiscoveryLock({
            workerId: 'w-backoff',
            triggerSource: 'worker',
            idempotencyKey: key,
            categoriesTotal: 1,
          });
          store.updateDiscoveryRun(rk.run!.id, {
            status: 'failed',
            finishedAt: new Date(Date.now() - 180 * 60_000).toISOString(),
          });
        }
        const capped = await recoverStaleRunsAndRetryFailedJobs({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w-backoff',
          explicitDevDb: devDb,
          fetchImpl: noopFetch,
        });
        assert.equal(capped.retriedRun, null, 'Must stop automatic retries once maxRetryAttempts (3) reached');
      },
    );
  } finally {
    cleanup();
  }
});

test('Long-running PG discovery (>5 minutes) renews worker_locks and discovery_runs.lock_expires_at at every checkpoint, blocks competing workers, and aborts cleanly if ownership is lost', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh_test';
  const pgMock = createWorkerConcurrencyPgMock({
    categories: [
      {
        external_id: 'dcat-1',
        slug: 'phones-electronics',
        name: 'Phones & Electronics',
        aliexpress_category_id: '509',
        markethub_category_slug: 'smartphones',
        keywords: 'usb charger',
        is_enabled: true,
        sort_order: 1,
      },
      {
        external_id: 'dcat-2',
        slug: 'computers-accessories',
        name: 'Computers & Peripherals',
        aliexpress_category_id: '7',
        markethub_category_slug: 'laptops',
        keywords: 'usb hub',
        is_enabled: true,
        sort_order: 2,
      },
      {
        external_id: 'dcat-3',
        slug: 'audio-video',
        name: 'Audio & Video',
        aliexpress_category_id: '44',
        markethub_category_slug: 'smartphones',
        keywords: 'earbuds',
        is_enabled: true,
        sort_order: 3,
      },
    ],
  });
  setPoolForTest(pgMock.mockPool);
  const { db: devDb, cleanup } = createIsolatedDevDb();

  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        const storeA = new InternationalImportsStore(false);
        const storeB = new InternationalImportsStore(false);
        const threeSlugs = ['phones-electronics', 'computers-accessories', 'home-kitchen'];
        const startMs = Date.UTC(2026, 5, 1, 10, 0, 0);
        let simNowMs = startMs;
        let initialAcquiredAt = '';
        let competingBlockedAtFourMinutes = false;
        let competingBlockedAtSixMinutes = false;
        let categoryFetchCount = 0;

        const longRunFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('method') === 'aliexpress.affiliate.product.query') {
            categoryFetchCount += 1;
            if (!initialAcquiredAt) {
              initialAcquiredAt = pgMock.workerLocks.get('autonomous_discovery_worker')?.acquired_at ?? '';
            }
            // Advance simulated clock by 2m15s per category (total = 6m45s = 405s > 300s 5-min TTL!)
            simNowMs += 135_000;

            if (categoryFetchCount === 2) {
              // At t = 4m30s, verify competing worker B still cannot steal active PG lock
              const attemptB = await acquirePersistentWorkerLock({
                store: storeB,
                ownerId: 'worker-competing-B',
                ttlMs: 300_000,
                nowMs: simNowMs,
              });
              competingBlockedAtFourMinutes = attemptB.acquired === false && attemptB.lock.workerId === 'worker-long-A';
            }
            if (categoryFetchCount === 3) {
              // At t = 6m45s (> 5-minute initial TTL!), verify lock was renewed at checkpoints and STILL blocks worker B
              const attemptB = await runAutonomousDiscoveryCycle({
                store: storeB,
                currencies: TEST_CURRENCIES,
                workerId: 'worker-competing-B',
                triggerSource: 'worker',
                force: true,
                explicitDevDb: devDb,
                categorySlugs: threeSlugs,
                lockTtlMs: 300_000,
                now: () => simNowMs,
              });
              competingBlockedAtSixMinutes = attemptB.status === 'skipped_locked';
            }

            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            });
          }
          return makeFetchJson({});
        };

        const longRun = await runAutonomousDiscoveryCycle({
          store: storeA,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-long-A',
          triggerSource: 'worker',
          idempotencyKey: 'long-run-405s',
          force: true,
          categorySlugs: threeSlugs,
          explicitDevDb: devDb,
          lockTtlMs: 300_000,
          now: () => simNowMs,
          fetchImpl: longRunFetch,
        });

        assert.equal(longRun.status, 'completed');
        assert.equal(categoryFetchCount, 3);
        assert.equal(competingBlockedAtFourMinutes, true, 'Competing worker blocked at 4m30s');
        assert.equal(competingBlockedAtSixMinutes, true, 'Competing worker still blocked past 5-minute initial TTL');
        assert.equal(pgMock.lockRenewals.length, 3, 'PG worker_locks renewed after each category checkpoint');
        assert.equal(
          pgMock.discoveryRunLockExtensions.length,
          3,
          'PG discovery_runs.lock_expires_at extended at each category checkpoint',
        );
        assert.ok(initialAcquiredAt, 'Initial acquired_at recorded');
        assert.equal(pgMock.workerLocks.size, 0, 'Worker lock released cleanly on completion');

        // Verify ownership protection: if PG lock is transferred to another worker mid-run,
        // renewPersistentWorkerLock refuses to steal it and running worker aborts cleanly without deleting it.
        const stealStore = new InternationalImportsStore(false);
        let theftTriggered = false;
        const stolenFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('method') === 'aliexpress.affiliate.product.query' && !theftTriggered) {
            theftTriggered = true;
            pgMock.workerLocks.set('autonomous_discovery_worker', {
              lock_name: 'autonomous_discovery_worker',
              worker_id: 'external-takeover-Z',
              acquired_at: new Date(simNowMs).toISOString(),
              expires_at: new Date(simNowMs + 300_000).toISOString(),
              metadata_json: { runId: 'external-run' },
            });
          }
          return makeFetchJson({
            aliexpress_affiliate_product_query_response: {
              resp_result: { result: { products: { product: [] } } },
            },
          });
        };

        const lostOwnerCheck = await renewPersistentWorkerLock({
          store: storeA,
          ownerId: 'worker-A-not-owner',
          ttlMs: 300_000,
          nowMs: simNowMs,
        });
        assert.equal(lostOwnerCheck.renewed, false, 'renewPersistentWorkerLock must not steal foreign lock');

        const abortedRun = await runAutonomousDiscoveryCycle({
          store: stealStore,
          currencies: TEST_CURRENCIES,
          workerId: 'worker-victim-A',
          triggerSource: 'worker',
          idempotencyKey: 'lost-ownership-abort',
          force: true,
          categorySlugs: threeSlugs,
          explicitDevDb: devDb,
          lockTtlMs: 300_000,
          now: () => simNowMs,
          fetchImpl: stolenFetch,
        });
        assert.equal(abortedRun.ok, false);
        assert.equal(abortedRun.status, 'failed');
        assert.equal(
          pgMock.workerLocks.get('autonomous_discovery_worker')?.worker_id,
          'external-takeover-Z',
          'Aborted worker never deletes another worker lock',
        );

        // Crashed worker simulated: leave expired PG lock + expired running run with >5m elapsed,
        // confirm new worker recovers expired lock & expired run and completes.
        const crashBaseMs = simNowMs + 1_000_000;
        const expiredIso = new Date(crashBaseMs - 60_000).toISOString();
        pgMock.workerLocks.set('autonomous_discovery_worker', {
          lock_name: 'autonomous_discovery_worker',
          worker_id: 'crashed-no-renewal-worker',
          acquired_at: new Date(crashBaseMs - 400_000).toISOString(),
          expires_at: expiredIso,
          metadata_json: { runId: 'drun-crashed-5m' },
        });
        pgMock.discoveryRuns.set('drun-crashed-5m', {
          external_id: 'drun-crashed-5m',
          worker_id: 'crashed-no-renewal-worker',
          trigger_source: 'worker',
          idempotency_key: 'crashed-5m-key',
          status: 'running',
          lock_expires_at: expiredIso,
          categories_total: 3,
          categories_completed: 1,
          discovered_count: 0,
          free_rwanda_count: 0,
          rejected_shipping_count: 0,
          imported_count: 0,
          published_count: 0,
          updated_count: 0,
          unavailable_count: 0,
          exception_count: 0,
          duplicate_count: 0,
          failed_count: 0,
          error_message: null,
          logs_json: [],
          started_at: new Date(crashBaseMs - 400_000).toISOString(),
          finished_at: null,
        });

        const recoveryStore = new InternationalImportsStore(false);
        const recoveredRun = await runAutonomousDiscoveryCycle({
          store: recoveryStore,
          currencies: TEST_CURRENCIES,
          workerId: 'recovery-worker-B',
          triggerSource: 'worker',
          idempotencyKey: 'recovery-after-5m-crash',
          force: true,
          categorySlugs: threeSlugs,
          explicitDevDb: devDb,
          lockTtlMs: 300_000,
          now: () => crashBaseMs,
          fetchImpl: async () =>
            makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: { result: { products: { product: [] } } },
              },
            }),
        });
        assert.equal(recoveredRun.status, 'completed');
        assert.equal(pgMock.discoveryRuns.get('drun-crashed-5m')?.status, 'failed');
      },
    );
  } finally {
    setPoolForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    cleanup();
  }
});

test('AliExpress shipping API unavailability preserves SHIPPING_UNVERIFIED without inventing free shipping, and genuine connection test reports authorized/methods/missingPermissions', async () => {
  const { db: devDb, cleanup } = createIsolatedDevDb();
  try {
    // 1. Missing credentials -> passed: false, authorized: false, missingPermissions lists env vars
    await withAliExpressEnv(null, async () => {
      const missingDiag = await testAliExpressGatewayConnection({ destinationCountry: 'RW' });
      assert.equal(missingDiag.credentialsConfigured, false);
      assert.equal(missingDiag.authorized, false);
      assert.equal(missingDiag.passed, false);
      assert.deepEqual(missingDiag.missingEnvVars, [
        'ALIEXPRESS_APP_KEY',
        'ALIEXPRESS_APP_SECRET',
        'ALIEXPRESS_TRACKING_ID',
      ]);
      assert.equal(missingDiag.supportedMethods.length, 0);
    });

    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        // 2. Invalid signature IOP error -> authorized: false, passed: false, responseStatus: 200
        const badAuthDiag = await testAliExpressGatewayConnection({
          destinationCountry: 'RW',
          fetchImpl: async () =>
            makeFetchJson({
              error_response: { code: 'InvalidSignature', msg: 'Invalid signature parameter.' },
            }),
        });
        assert.equal(badAuthDiag.credentialsConfigured, true);
        assert.equal(badAuthDiag.authorized, false);
        assert.equal(badAuthDiag.passed, false);
        assert.equal(badAuthDiag.responseStatus, 200);
        assert.ok(badAuthDiag.missingPermissions.some((p) => p.startsWith('api_authorization')));

        // 3. product.query + category.get authorized, product.shipping.get unavailable (InvalidMethod)
        const partialDiagFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          const method = params.get('method');
          if (method === 'aliexpress.affiliate.category.get') {
            return makeFetchJson({
              aliexpress_affiliate_category_get_response: {
                resp_result: { result: { categories: { category: [{ category_id: '509', category_name: 'Electronics' }] } } },
              },
            });
          }
          if (method === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  result: {
                    products: {
                      product: [
                        {
                          product_id: '100500888999',
                          product_title: 'Anker GaN 65W USB-C Charger',
                          target_sale_price: '40.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500888999.html',
                          promotion_link: 'https://s.click.aliexpress.com/e/_unverified_ship',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/gan65w.jpg',
                          evaluate_rate: '96%',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.product.shipping.get') {
            return makeFetchJson({
              error_response: {
                code: 'InvalidMethod',
                sub_code: 'isp.invalid-method-permission',
                msg: 'aliexpress.affiliate.product.shipping.get is not enabled for this app tier',
              },
            });
          }
          return makeFetchJson({});
        };

        const partialDiag = await testAliExpressGatewayConnection({
          destinationCountry: 'RW',
          fetchImpl: partialDiagFetch,
        });
        assert.equal(partialDiag.authorized, true);
        assert.equal(partialDiag.passed, true);
        assert.equal(partialDiag.responseStatus, 200);
        assert.ok(partialDiag.supportedMethods.includes('aliexpress.affiliate.category.get'));
        assert.ok(partialDiag.supportedMethods.includes('aliexpress.affiliate.product.query'));
        assert.ok(partialDiag.missingPermissions.includes('aliexpress.affiliate.product.shipping.get'));

        // 4. queryAliExpressProductShipping preserves SHIPPING_UNVERIFIED (never free shipping, never SHIPPING_UNAVAILABLE)
        const shipProbe = await queryAliExpressProductShipping({
          productId: '100500888999',
          targetSalePrice: 25,
          destinationCountry: 'RW',
          fetchImpl: partialDiagFetch,
        });
        assert.equal(shipProbe.methodUnavailable, true);
        assert.equal(shipProbe.shippingApiStatus, 'method_unavailable');
        assert.equal(shipProbe.shippingOption.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
        assert.equal(shipProbe.shippingOption.freeShippingEligible, false);
        assert.equal(shipProbe.shippingOption.shippingCost, null);
        assert.equal(shipProbe.shippingOption.shipsToDestination, true);

        // 5. Autonomous discovery with unavailable shipping API holds item cleanly as SHIPPING_UNVERIFIED
        // under autoPublishRequireFreeRwanda=true (pending_review, isPublished=false), never inventing free shipping
        const store = new InternationalImportsStore(false);
        const runRes = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'w-ship-unv',
          triggerSource: 'admin_manual',
          force: true,
          categorySlugs: ['phones-electronics'],
          explicitDevDb: devDb,
          fetchImpl: partialDiagFetch,
        });
        assert.equal(runRes.status, 'completed');
        assert.equal(runRes.discoveredCount, 1);
        assert.equal(runRes.freeRwandaCount, 0);
        assert.equal(runRes.publishedCount, 0);
        const imported = store.getSweepItems().find((i) => i.supplierProductId === '100500888999');
        assert.ok(imported, 'Item with unverified shipping was persisted honestly instead of lost or faked');
        assert.equal(imported.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
        assert.equal(imported.freeShippingEligible, false);
        assert.equal(imported.shippingCost, null);
        assert.equal(imported.importStatus, 'pending_review');
        assert.equal(imported.isPublished, false);
      },
    );
  } finally {
    cleanup();
  }
});

test('E2E PostgreSQL publication: discovery -> shipping check -> category map -> 15% markup -> PG products/listings -> public /api/imports/products and /api/products (preserving local vendor & demo separation)', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh_test';
  const pgMock = createWorkerConcurrencyPgMock({ seedCatalog: true });
  setPoolForTest(pgMock.mockPool);

  const repo = new PostgresRepository();
  const store = new InternationalImportsStore(false);
  store.setDemoCatalogEnabled(false);
  setRepositoryForTest(repo);
  setInternationalImportsStoreForTest(store);

  const { app } = await createMarketHubApp({ repo, serveClientAssets: false });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    await withAliExpressEnv(
      { appKey: 'test-key', appSecret: 'test-secret', trackingId: 'test-rw-track' },
      async () => {
        const aeFetch: typeof safeFetchExternal = async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          const method = params.get('method');
          if (method === 'aliexpress.affiliate.product.query') {
            return makeFetchJson({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  result: {
                    products: {
                      product: [
                        {
                          product_id: '100500777111',
                          product_title: 'Xiaomi Watch S4 AMOLED Smartwatch GPS',
                          target_sale_price: '100.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500777111.html',
                          promotion_link: 'https://s.click.aliexpress.com/e/_e2e_watch',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/watchs4.jpg',
                          evaluate_rate: '98%',
                          lastest_volume: 420,
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.product.shipping.get') {
            return makeFetchJson({
              aliexpress_affiliate_product_shipping_get_response: {
                resp_result: {
                  result: {
                    freight_list: [
                      {
                        ship_to_country: 'RW',
                        service_name: 'AliExpress Selection Standard',
                        free_shipping: true,
                        freight: { amount: '0.00', currency: 'USD' },
                        estimated_delivery: '12-19',
                      },
                    ],
                  },
                },
              },
            });
          }
          return makeFetchJson({});
        };

        const runResult = await runAutonomousDiscoveryCycle({
          store,
          currencies: TEST_CURRENCIES,
          workerId: 'e2e-pg-worker-1',
          triggerSource: 'worker',
          idempotencyKey: 'e2e-pg-pub-1',
          force: true,
          categorySlugs: ['phones-electronics'],
          fetchImpl: aeFetch,
        });

        assert.equal(runResult.ok, true);
        assert.equal(runResult.status, 'completed');
        assert.equal(runResult.publishedCount, 1);

        // Verify PG tables received canonical product, international listing, and sweep item with 15% markup
        const sweepProd = pgMock.pgProducts.find((p) => String(p.external_id).startsWith('prd-sweep-'));
        assert.ok(sweepProd, 'Canonical product inserted into PG products table');
        assert.equal(sweepProd.is_approved, true);
        assert.equal(sweepProd.category_id, 1, 'Mapped cleanly to canonical Smartphones / Phones & Electronics category');

        const sweepLst = pgMock.pgListings.find((l) => l.listing_type === 'international_import');
        assert.ok(sweepLst, 'Approved international_import listing inserted into PG product_listings table');
        assert.equal(sweepLst.current_price, 115, '15% markup applied cleanly: $100 -> $115');
        assert.equal(sweepLst.supplier_price, 100);
        assert.equal(sweepLst.markup_percent, 15);
        assert.equal(sweepLst.free_shipping_eligible, true);
        assert.equal(sweepLst.rwanda_shipping_status, 'FREE_TO_RWANDA');

        // Confirm local Rwanda merchant product & listing price/stock were never modified
        const localLst = pgMock.pgListings.find((l) => l.external_id === 'lst-local-rw-1');
        assert.ok(localLst);
        assert.equal(localLst.current_price, 450000);
        assert.equal(localLst.stock_quantity, 12);
        assert.equal(localLst.listing_type, 'local_stock');

        // Verify actual public HTTP catalogue endpoints return the published AliExpress item
        const importsResp = await fetch(
          `http://127.0.0.1:${port}/api/imports/products?country=RW&currency=USD&shipping=free_to_rwanda`,
        );
        assert.equal(importsResp.status, 200);
        const importsJson = (await importsResp.json()) as {
          demoEnabled: boolean;
          items: Array<{
            product: {
              id: string;
              externalProductId: string;
              isDemo: boolean;
              supplierPrice: number;
              markupPercent: number;
              displayedPrice: number;
              rwandaShippingStatus: string;
            };
          }>;
        };
        assert.equal(importsJson.demoEnabled, false);
        assert.equal(importsJson.items.length, 1);
        assert.equal(importsJson.items[0].product.externalProductId, '100500777111');
        assert.equal(importsJson.items[0].product.isDemo, false);
        assert.equal(importsJson.items[0].product.supplierPrice, 100);
        assert.equal(importsJson.items[0].product.markupPercent, 15);
        assert.equal(importsJson.items[0].product.displayedPrice, 115);
        assert.equal(importsJson.items[0].product.rwandaShippingStatus, 'FREE_TO_RWANDA');

        const publicCatalogResp = await fetch(`http://127.0.0.1:${port}/api/products?currency=USD`);
        assert.equal(publicCatalogResp.status, 200);
        const publicCatalogJson = (await publicCatalogResp.json()) as {
          items: Array<{
            product: { id: string; name: string };
            listings: Array<{ id: string; productId: string; listingType: string; currentPrice: number; stockQuantity?: number }>;
          }>;
        };
        const localItem = publicCatalogJson.items.find((it) => it.product.id === 'prd-local-rw-1');
        assert.ok(localItem, 'Local Kigali product preserved in /api/products');
        const importedItem = publicCatalogJson.items.find((it) => it.product.id === String(sweepProd.external_id));
        assert.ok(importedItem, 'Published AliExpress item visible in /api/products');
        assert.equal(importedItem.listings[0]?.currentPrice, 115);
        const apiLocalLst = localItem.listings.find((l) => l.id === 'lst-local-rw-1');
        assert.equal(apiLocalLst?.currentPrice, 450000);
        assert.equal(apiLocalLst?.stockQuantity, 12);
      },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setRepositoryForTest(null);
    setInternationalImportsStoreForTest(null);
    setPoolForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});



