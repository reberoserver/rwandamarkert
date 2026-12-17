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
import { classifyDiscoveredProduct, matchAgainstUnifiedCatalog } from './imports/categorizer.ts';
import { InternationalImportsStore, setInternationalImportsStoreForTest } from './imports/store.ts';
import {
  acquirePersistentWorkerLock,
  publishSweepItem,
  recoverStaleRunsAndRetryFailedJobs,
  releasePersistentWorkerLock,
  resolveExceptionItem,
  retryFailedDiscoveryRun,
  runAutonomousDiscoveryCycle,
  runSweepMonitoringCycle,
} from './imports/sweep-service.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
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


