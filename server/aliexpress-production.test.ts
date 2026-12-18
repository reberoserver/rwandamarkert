import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { CurrencyInfo } from '../shared/types.ts';
import {
  discoverAliExpressProductsForCategory,
  parseAliExpressProductQueryEnvelope,
  parseAliExpressShippingResponse,
  signAliExpressIopRequest,
  testAliExpressGatewayConnection,
} from './imports/aliexpress-adapter.ts';
import { calculateSweepPricing, THEORETICAL_MARKUP_DISCLAIMER } from './imports/markup.ts';
import { InternationalImportsStore } from './imports/store.ts';
import {
  reverifySweepItemRwandaShipping,
  runAutonomousDiscoveryCycle,
} from './imports/sweep-service.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
import { setRepositoryForTest } from './storage.ts';
import { safeFetchExternal } from './domain.ts';

/**
 * MOCKED TRANSPORT INTEGRATION TESTS
 * ----------------------------------
 * All tests in this file inject a synthetic `fetchImpl` to verify protocol signing,
 * error classification, pagination, Rwanda shipping verification, 15% markup pricing,
 * duplicate detection, deactivation, unified catalog visibility, and local merchant
 * isolation in automated CI WITHOUT real AliExpress credentials.
 *
 * Live AliExpress API verification is ONLY performed by the admin-controlled read-only
 * endpoint POST /api/admin/sweep/aliexpress/live-test when real server env credentials
 * are configured.
 */

const TEST_CURRENCIES: CurrencyInfo[] = [
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 1 / 1380, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 129 / 1380, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
];

function jsonResponse(payload: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...(headers ?? {}) },
  }) as Awaited<ReturnType<typeof safeFetchExternal>>;
}

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  const restore = () => {
    for (const k of Object.keys(vars)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).finally === 'function') {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('[MOCKED] IOP HMAC-SHA256 signing sorts parameters, omits sign and empty values, outputs uppercase hex', () => {
  const params = {
    method: 'aliexpress.affiliate.product.query',
    app_key: '123456',
    timestamp: '1700000000000',
    empty: '',
    sign: 'SHOULD_BE_IGNORED',
  };
  const secret = 'test-secret-key';
  const expected = crypto
    .createHmac('sha256', secret)
    .update('app_key123456methodaliexpress.affiliate.product.querytimestamp1700000000000', 'utf8')
    .digest('hex')
    .toUpperCase();
  assert.equal(signAliExpressIopRequest(params, secret), expected);
});

test('[MOCKED] Diagnostic: missing credentials returns missing_credentials with 0 methods supported and 0 published', async () => {
  await withEnv(
    { ALIEXPRESS_APP_KEY: undefined, ALIEXPRESS_APP_SECRET: undefined, ALIEXPRESS_TRACKING_ID: undefined },
    async () => {
      const diag = await testAliExpressGatewayConnection({ destinationCountry: 'RW' });
      assert.equal(diag.passed, false);
      assert.equal(diag.authorized, false);
      assert.equal(diag.credentialsConfigured, false);
      assert.equal(diag.diagnosticState, 'missing_credentials');
      assert.equal(diag.productsPublishedDuringTest, 0);
      assert.equal(diag.supportedMethods.length, 0);
      assert.equal(diag.methodChecks.length, 5);
      assert.ok(diag.missingEnvVars.includes('ALIEXPRESS_APP_KEY'));
      assert.ok(diag.missingEnvVars.includes('ALIEXPRESS_APP_SECRET'));
      assert.ok(diag.missingEnvVars.includes('ALIEXPRESS_TRACKING_ID'));
    },
  );
});

test('[MOCKED] Diagnostic: successful 5-method probe marks isLiveVerification=false on injected transport and publishes 0 items', async () => {
  await withEnv(
    { ALIEXPRESS_APP_KEY: 'mock-key', ALIEXPRESS_APP_SECRET: 'mock-secret-val', ALIEXPRESS_TRACKING_ID: 'mock-track' },
    async () => {
      const diag = await testAliExpressGatewayConnection({
        destinationCountry: 'RW',
        fetchImpl: async (_url, init) => {
          const method = new URLSearchParams(String(init?.body ?? '')).get('method');
          if (method === 'aliexpress.affiliate.category.get') {
            return jsonResponse({
              aliexpress_affiliate_category_get_response: {
                resp_result: { resp_code: 200, result: { categories: { category: [{ category_id: '509', category_name: 'Phones' }] } } },
              },
            });
          }
          if (method === 'aliexpress.affiliate.product.query') {
            return jsonResponse({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  resp_code: 200,
                  result: {
                    total_record_count: 1,
                    current_page_no: 1,
                    products: {
                      product: [
                        {
                          product_id: '100500111222',
                          product_title: 'USB-C 65W GaN Charger',
                          target_sale_price: '20.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500111222.html',
                          product_main_image_url: 'https://ae01.alicdn.com/kf/charger.jpg',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.productdetail.get') {
            return jsonResponse({
              aliexpress_affiliate_productdetail_get_response: {
                resp_result: {
                  resp_code: 200,
                  result: {
                    products: {
                      product: [
                        {
                          product_id: '100500111222',
                          product_title: 'USB-C 65W GaN Charger',
                          target_sale_price: '20.00',
                          target_sale_price_currency: 'USD',
                          product_detail_url: 'https://www.aliexpress.com/item/100500111222.html',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.link.generate') {
            return jsonResponse({
              aliexpress_affiliate_link_generate_response: {
                resp_result: {
                  resp_code: 200,
                  result: {
                    promotion_links: {
                      promotion_link: [
                        {
                          source_value: 'https://www.aliexpress.com/item/100500111222.html',
                          promotion_link: 'https://s.click.aliexpress.com/e/_mockPromo',
                        },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.product.shipping.get') {
            return jsonResponse({
              aliexpress_affiliate_product_shipping_get_response: {
                resp_result: {
                  resp_code: 200,
                  result: {
                    ae_freight_Result_list: [
                      {
                        ship_to_country: 'RW',
                        shipping_method: 'AliExpress Standard Shipping',
                        freight_value: '0.00',
                        currency: 'USD',
                        free_shipping: true,
                        estimated_delivery_time: 14,
                      },
                    ],
                  },
                },
              },
            });
          }
          return jsonResponse({});
        },
      });

      assert.equal(diag.passed, true);
      assert.equal(diag.authorized, true);
      assert.equal(diag.isLiveVerification, false, 'Mocked transport must never claim live verification');
      assert.equal(diag.diagnosticState, 'verified');
      assert.equal(diag.productQueryVerified, true);
      assert.equal(diag.affiliateLinkVerified, true);
      assert.equal(diag.rwandaShippingVerified, true);
      assert.equal(diag.sampleShippingStatus, 'FREE_TO_RWANDA');
      assert.equal(diag.productsPublishedDuringTest, 0);
      assert.equal(diag.supportedMethods.length, 5);
    },
  );
});

test('[MOCKED] Diagnostic: invalid credentials returns auth_failed and redacts secrets from message', async () => {
  await withEnv(
    { ALIEXPRESS_APP_KEY: 'bad-key-999', ALIEXPRESS_APP_SECRET: 'super-secret-xyz', ALIEXPRESS_TRACKING_ID: 'track-1' },
    async () => {
      const diag = await testAliExpressGatewayConnection({
        destinationCountry: 'RW',
        fetchImpl: async () =>
          jsonResponse({
            error_response: {
              code: 'InvalidSignature',
              msg: 'Invalid signature for appKey bad-key-999 using super-secret-xyz',
            },
          }),
      });
      assert.equal(diag.passed, false);
      assert.equal(diag.authorized, false);
      assert.equal(diag.diagnosticState, 'auth_failed');
      assert.equal(diag.message.includes('super-secret-xyz'), false);
      assert.equal(diag.methodChecks.find((m) => m.method === 'aliexpress.affiliate.product.query')?.status, 'auth_failed');
      assert.equal(diag.methodChecks.find((m) => m.method === 'aliexpress.affiliate.link.generate')?.status, 'not_probed');
    },
  );
});

test('[MOCKED] Diagnostic: distinguishes permission_denied vs method_unavailable vs rate_limited', async () => {
  await withEnv(
    { ALIEXPRESS_APP_KEY: 'valid-key', ALIEXPRESS_APP_SECRET: 'valid-secret', ALIEXPRESS_TRACKING_ID: 'valid-track' },
    async () => {
      // Missing permission on product.query + method unavailable on category.get
      const permDiag = await testAliExpressGatewayConnection({
        destinationCountry: 'RW',
        fetchImpl: async (_url, init) => {
          const method = new URLSearchParams(String(init?.body ?? '')).get('method');
          if (method === 'aliexpress.affiliate.category.get') {
            return jsonResponse({
              error_response: { code: 'InvalidMethod', msg: 'Method does not exist on this gateway' },
            });
          }
          return jsonResponse({
            aliexpress_affiliate_product_query_response: {
              resp_result: { resp_code: 403, resp_msg: 'Insufficient permissions for product.query' },
            },
          });
        },
      });
      assert.equal(permDiag.passed, false);
      assert.equal(permDiag.authorized, true);
      assert.equal(permDiag.diagnosticState, 'permission_denied');
      assert.equal(permDiag.methodChecks.find((m) => m.method === 'aliexpress.affiliate.category.get')?.status, 'unavailable');
      assert.equal(permDiag.methodChecks.find((m) => m.method === 'aliexpress.affiliate.product.query')?.status, 'permission_denied');

      // Rate limited
      const rlDiag = await testAliExpressGatewayConnection({
        destinationCountry: 'RW',
        fetchImpl: async () => jsonResponse({ error_response: { code: 'AppCallLimited', msg: 'Rate limit exceeded' } }, 429),
      });
      assert.equal(rlDiag.passed, false);
      assert.equal(rlDiag.rateLimited, true);
      assert.equal(rlDiag.diagnosticState, 'rate_limited');
    },
  );
});

test('[MOCKED] Shipping parser supports official ae_freight_Result_list, freight_value, paid shipping, and unverified fallback', () => {
  const paidShip = parseAliExpressShippingResponse(
    {
      aliexpress_affiliate_product_shipping_get_response: {
        resp_result: {
          resp_code: 200,
          result: {
            ae_freight_Result_list: [
              {
                ship_to_country: 'RW',
                shipping_method: 'DHL Express',
                freight_value: '21.40',
                currency: 'USD',
                estimated_delivery_time: 5,
              },
              {
                ship_to_country: 'RW',
                shipping_method: 'AliExpress Standard Shipping',
                freight_value: '4.50',
                currency: 'USD',
                estimated_delivery_time: 18,
              },
            ],
          },
        },
      },
    },
    'RW',
  );
  assert.equal(paidShip.shippingVerified, true);
  assert.equal(paidShip.shipsToDestination, true);
  assert.equal(paidShip.shippingCost, 4.5);
  assert.equal(paidShip.freeShippingEligible, false);
  assert.equal(paidShip.rwandaShippingStatus, 'PAID_SHIPPING');
  assert.equal(paidShip.estimatedDeliveryMinDays, 18);
  assert.equal(paidShip.estimatedDeliveryMaxDays, 18);

  const wrongDest = parseAliExpressShippingResponse(
    {
      aliexpress_affiliate_product_shipping_get_response: {
        resp_result: { result: { ship_to_country: 'US', freight_value: '0.00', free_shipping: true } },
      },
    },
    'RW',
  );
  assert.equal(wrongDest.shippingVerified, false);
  assert.equal(wrongDest.freeShippingEligible, false);
});

test('[MOCKED] Product query pagination fetches page 1 and page 2, deduplicates IDs, and generates missing affiliate links', async () => {
  await withEnv(
    { ALIEXPRESS_APP_KEY: 'pg-key', ALIEXPRESS_APP_SECRET: 'pg-secret', ALIEXPRESS_TRACKING_ID: 'pg-track' },
    async () => {
      const seenPages: string[] = [];
      let linkGenCalled = false;

      const res = await discoverAliExpressProductsForCategory({
        aliexpressCategoryId: '509',
        keywords: 'power bank',
        destinationCountry: 'RW',
        pageNo: 1,
        pageSize: 2,
        maxProducts: 3,
        fetchImpl: async (_url, init) => {
          const params = new URLSearchParams(String(init?.body ?? ''));
          const method = params.get('method');
          if (method === 'aliexpress.affiliate.product.query') {
            const pageNo = params.get('page_no') ?? '1';
            seenPages.push(pageNo);
            const items =
              pageNo === '1'
                ? [
                    { product_id: 'A1', product_title: 'Power Bank 1', target_sale_price: '25.00', target_sale_price_currency: 'USD', product_detail_url: 'https://www.aliexpress.com/item/A1.html', product_main_image_url: 'https://ae01.alicdn.com/kf/a1.jpg' },
                    { product_id: 'A2', product_title: 'Power Bank 2', target_sale_price: '30.00', target_sale_price_currency: 'USD', product_detail_url: 'https://www.aliexpress.com/item/A2.html', promotion_link: 'https://s.click.aliexpress.com/e/_a2', product_main_image_url: 'https://ae01.alicdn.com/kf/a2.jpg' },
                  ]
                : [
                    { product_id: 'A2', product_title: 'Power Bank 2 Dup', target_sale_price: '30.00', target_sale_price_currency: 'USD', product_detail_url: 'https://www.aliexpress.com/item/A2.html', product_main_image_url: 'https://ae01.alicdn.com/kf/a2.jpg' },
                    { product_id: 'A3', product_title: 'Power Bank 3', target_sale_price: '40.00', target_sale_price_currency: 'USD', product_detail_url: 'https://www.aliexpress.com/item/A3.html', product_main_image_url: 'https://ae01.alicdn.com/kf/a3.jpg' },
                  ];
            return jsonResponse({
              aliexpress_affiliate_product_query_response: {
                resp_result: {
                  resp_code: 200,
                  result: {
                    total_record_count: 10,
                    current_page_no: Number(pageNo),
                    current_record_count: items.length,
                    products: { product: items },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.link.generate') {
            linkGenCalled = true;
            return jsonResponse({
              aliexpress_affiliate_link_generate_response: {
                resp_result: {
                  resp_code: 200,
                  result: {
                    promotion_links: {
                      promotion_link: [
                        { source_value: 'https://www.aliexpress.com/item/A1.html', promotion_link: 'https://s.click.aliexpress.com/e/_genA1' },
                        { source_value: 'https://www.aliexpress.com/item/A3.html', promotion_link: 'https://s.click.aliexpress.com/e/_genA3' },
                      ],
                    },
                  },
                },
              },
            });
          }
          if (method === 'aliexpress.affiliate.product.shipping.get') {
            return jsonResponse({
              error_response: { code: 'InvalidMethod', msg: 'shipping API unavailable on this tier' },
            });
          }
          return jsonResponse({});
        },
      });

      assert.equal(res.ok, true);
      assert.deepEqual(seenPages, ['1', '2']);
      assert.equal(linkGenCalled, true);
      assert.equal(res.candidates.length, 3);
      assert.equal(res.pagination?.pagesFetched, 2);
      assert.equal(res.pagination?.totalRecordCount, 10);
      assert.equal(res.candidates.find((c) => c.product.externalProductId === 'A1')?.product.affiliateUrl, 'https://s.click.aliexpress.com/e/_genA1');
      assert.equal(res.candidates[0]?.shippingOption.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
      assert.equal(res.candidates[0]?.shippingOption.freeShippingEligible, false);
    },
  );
});

test('[MOCKED] parseAliExpressProductQueryEnvelope handles total_record_count and single-page end cleanly', () => {
  const env = parseAliExpressProductQueryEnvelope(
    {
      aliexpress_affiliate_product_query_response: {
        resp_result: {
          resp_code: 200,
          result: {
            total_record_count: 2,
            current_page_no: 1,
            current_record_count: 2,
            products: { product: [] },
          },
        },
      },
    },
    1,
    10,
  );
  assert.equal(env.totalRecordCount, 2);
  assert.equal(env.hasMorePages, false);
});

test('[MOCKED] Default 15% markup preserves separate supplier/markup/display amounts and disclaims net profit', () => {
  const priced = calculateSweepPricing({
    supplierPrice: 40,
    supplierCurrency: 'USD',
    currencies: TEST_CURRENCIES,
    roundingMode: 'none',
  });
  assert.equal(priced.supplierPrice, 40);
  assert.equal(priced.markupPercent, 15);
  assert.equal(priced.markupAmount, 6);
  assert.equal(priced.displayedPrice, 46);
  assert.match(THEORETICAL_MARKUP_DISCLAIMER, /not realized net profit/i);
});

test('[MOCKED] End-to-end discovery, price update, stock deactivation, shipping re-verify, unified visibility, and local merchant isolation', async () => {
  await withEnv(
    { ALIEXPRESS_APP_KEY: 'e2e-key', ALIEXPRESS_APP_SECRET: 'e2e-secret', ALIEXPRESS_TRACKING_ID: 'e2e-track' },
    async () => {
      const devRepo = new DevPreviewRepository();
      setRepositoryForTest(devRepo);
      const db = devRepo.getInternalDb();
      const localListingBefore = db.listings.find((l) => l.listingType === 'local_stock');
      assert.ok(localListingBefore, 'Local merchant listing fixture must exist');
      const localPriceBefore = localListingBefore.currentPrice;
      const localStockBefore = localListingBefore.stockQuantity;

      const store = new InternationalImportsStore(false);
      store.setDemoCatalogEnabled(false);
      store.updateSweepConfig({
        engineStatus: 'RUNNING',
        publishingMode: 'AUTO_PUBLISH',
        autoPublishRequireFreeRwanda: true,
        defaultMarkupPercent: 15,
        roundingMode: 'none',
        minQualityScore: 0.2,
      }, 'admin@test.rw');

      let currentSupplierPrice = '40.00';
      let currentStock = 12;
      let shipFree = true;

      const makeFetch = (): typeof safeFetchExternal => async (_url, init) => {
        const params = new URLSearchParams(String(init?.body ?? ''));
        const method = params.get('method');
        if (method === 'aliexpress.affiliate.product.query') {
          return jsonResponse({
            aliexpress_affiliate_product_query_response: {
              resp_result: {
                resp_code: 200,
                result: {
                  total_record_count: 1,
                  current_page_no: 1,
                  products: {
                    product: [
                      {
                        product_id: '100500777888',
                        product_title: 'Anker 65W GaN USB-C Wall Charger Free Shipping Title Claim',
                        target_sale_price: currentSupplierPrice,
                        target_sale_price_currency: 'USD',
                        product_detail_url: 'https://www.aliexpress.com/item/100500777888.html',
                        promotion_link: 'https://s.click.aliexpress.com/e/_anker65',
                        product_main_image_url: 'https://ae01.alicdn.com/kf/anker65.jpg',
                        available_stock: currentStock,
                        evaluate_rate: '98%',
                        lastest_volume: 450,
                      },
                    ],
                  },
                },
              },
            },
          });
        }
        if (method === 'aliexpress.affiliate.product.shipping.get') {
          return jsonResponse({
            aliexpress_affiliate_product_shipping_get_response: {
              resp_result: {
                resp_code: 200,
                result: {
                  ae_freight_Result_list: [
                    {
                      ship_to_country: 'RW',
                      shipping_method: 'AliExpress Standard Shipping',
                      freight_value: shipFree ? '0.00' : '6.50',
                      currency: 'USD',
                      free_shipping: shipFree,
                      estimated_delivery_time: 14,
                    },
                  ],
                },
              },
            },
          });
        }
        return jsonResponse({});
      };

      // Run 1: Discover and auto-publish at $40 -> $46 (15% markup)
      const run1 = await runAutonomousDiscoveryCycle({
        store,
        currencies: TEST_CURRENCIES,
        workerId: 'test-worker-1',
        triggerSource: 'worker',
        idempotencyKey: 'e2e-run-1',
        force: true,
        categorySlugs: ['phones-electronics'],
        explicitDevDb: db,
        fetchImpl: makeFetch(),
      });
      assert.equal(run1.publishedCount, 1);
      assert.equal(store.getSweepItems().length, 1);

      const importedItem = store.getSweepItems()[0];
      assert.equal(importedItem.supplierPrice, 40);
      assert.equal(importedItem.displayedPrice, 46);
      assert.equal(importedItem.rwandaShippingStatus, 'FREE_TO_RWANDA');

      // Unified public catalog visibility + local isolation
      const unifiedItems = await devRepo.searchProducts({ currency: 'USD' });
      const pubHit = unifiedItems.find((it) => it.product.name.includes('Anker 65W GaN'));
      assert.ok(pubHit, 'Published AliExpress item must appear in public search catalog');
      assert.equal(pubHit.listings[0].currentPrice, 46);
      const localAfter = devRepo.getInternalDb().listings.find((l) => l.id === localListingBefore.id);
      assert.equal(localAfter?.currentPrice, localPriceBefore);
      assert.equal(localAfter?.stockQuantity, localStockBefore);

      // Run 2: Duplicate detection + price update ($40 -> $50 -> $57.50)
      currentSupplierPrice = '50.00';
      const run2 = await runAutonomousDiscoveryCycle({
        store,
        currencies: TEST_CURRENCIES,
        workerId: 'test-worker-1',
        triggerSource: 'worker',
        idempotencyKey: 'e2e-run-2',
        force: true,
        categorySlugs: ['phones-electronics'],
        explicitDevDb: db,
        fetchImpl: makeFetch(),
      });
      assert.equal(run2.duplicateCount, 1);
      assert.equal(run2.updatedCount, 1);
      assert.equal(store.getSweepItems().length, 1, 'Duplicate must not create a second item');
      assert.equal(store.getSweepItems()[0].supplierPrice, 50);
      assert.equal(store.getSweepItems()[0].displayedPrice, 57.5);

      // Manual Rwanda shipping re-verification detects paid shipping and withdraws under strict free-RW policy
      shipFree = false;
      const reverify = await reverifySweepItemRwandaShipping({
        store,
        itemId: importedItem.id,
        currencies: TEST_CURRENCIES,
        actorEmail: 'admin@test.rw',
        explicitDevDb: db,
        fetchImpl: makeFetch(),
      });
      assert.equal(reverify.shippingApiStatus, 'verified');
      assert.equal(reverify.item.rwandaShippingStatus, 'PAID_SHIPPING');
      assert.equal(reverify.item.freeShippingEligible, false);
      assert.equal(reverify.item.isPublished, false);

      // Run 3: Out-of-stock marks item unavailable
      currentStock = 0;
      shipFree = true;
      await runAutonomousDiscoveryCycle({
        store,
        currencies: TEST_CURRENCIES,
        workerId: 'test-worker-1',
        triggerSource: 'worker',
        idempotencyKey: 'e2e-run-3',
        force: true,
        categorySlugs: ['phones-electronics'],
        explicitDevDb: db,
        fetchImpl: makeFetch(),
      });
      assert.equal(store.getSweepItems()[0].availability, 'out_of_stock');
      assert.equal(store.getSweepItems()[0].isPublished, false);

      setRepositoryForTest(null);
    },
  );
});
