import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { CurrencyInfo, Product, ProductListing } from '../shared/types.ts';
import { setPoolForTest } from './db/pool.ts';
import { safeFetchExternal } from './domain.ts';
import { classifyDiscoveredProduct, matchAgainstUnifiedCatalog } from './imports/categorizer.ts';
import { InternationalImportsStore } from './imports/store.ts';
import {
  resolveExceptionItem,
  runAutonomousDiscoveryCycle,
  runSweepMonitoringCycle,
} from './imports/sweep-service.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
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

