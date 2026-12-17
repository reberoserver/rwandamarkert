import assert from 'node:assert/strict';
import test from 'node:test';
import type { CurrencyInfo, SweepMonitorAlert } from '../shared/types.ts';
import { filterAndSortInternationalCatalog } from './imports/estimator.ts';
import {
  DEFAULT_SWEEP_MARKUP_PERCENT,
  THEORETICAL_MARKUP_DISCLAIMER,
  applyRoundingRule,
  buildDefaultSweepConfig,
  calculateSweepPricing,
  computeSweepAnalytics,
  resolveEffectiveMarkupPercent,
} from './imports/markup.ts';
import { evaluateRwandaShipping } from './imports/shipping-verifier.ts';
import { InternationalImportsStore } from './imports/store.ts';
import {
  SweepRateLimiter,
  detectSweepSource,
  stripHtmlAndScripts,
  validateSafeImageUrl,
  validateSweepUrl,
  type SweepHttpTransport,
} from './imports/sweep-connectors.ts';
import {
  approveSweepItem,
  deleteSweepItem,
  editSweepItem,
  executeProductSweep,
  publishSweepItem,
  rejectSweepItem,
  runSweepMonitoringCycle,
  updateSweepConfiguration,
  validateAutoPublishEligibility,
} from './imports/sweep-service.ts';

const TEST_CURRENCIES: CurrencyInfo[] = [
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 0.000725, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 0.094, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', decimalPlaces: 0, rateFromRwf: 2.68, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TZS', decimalPlaces: 0, rateFromRwf: 1.92, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
];

function makeJsonResponse(data: unknown, status = 200) {
  const textBody = JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => textBody,
    json: async () => data,
  };
}

function makeTextResponse(textBody: string, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => textBody,
    json: async () => JSON.parse(textBody),
  };
}

function withClearedAliExpressEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevKey = process.env.ALIEXPRESS_APP_KEY;
  const prevSecret = process.env.ALIEXPRESS_APP_SECRET;
  const prevTracking = process.env.ALIEXPRESS_TRACKING_ID;
  delete process.env.ALIEXPRESS_APP_KEY;
  delete process.env.ALIEXPRESS_APP_SECRET;
  delete process.env.ALIEXPRESS_TRACKING_ID;
  return fn().finally(() => {
    if (prevKey !== undefined) process.env.ALIEXPRESS_APP_KEY = prevKey;
    if (prevSecret !== undefined) process.env.ALIEXPRESS_APP_SECRET = prevSecret;
    if (prevTracking !== undefined) process.env.ALIEXPRESS_TRACKING_ID = prevTracking;
  });
}

// 1 & 2. Source Detection + Unsupported & Malformed URLs
test('detectSweepSource identifies AliExpress product/store/category/collection, authorized feeds, and unsupported hosts', () => {
  const prod = detectSweepSource('https://www.aliexpress.com/item/1005006888999.html?spm=a2g0o');
  assert.equal(prod.platform, 'aliexpress');
  assert.equal(prod.sourceType, 'product');
  assert.equal(prod.externalProductId, '1005006888999');

  const store = detectSweepSource('https://www.aliexpress.com/store/1102345678?SearchText=charger');
  assert.equal(store.platform, 'aliexpress');
  assert.equal(store.sourceType, 'store');
  assert.equal(store.externalStoreId, '1102345678');

  const cat = detectSweepSource('https://www.aliexpress.com/category/509/power-banks.html');
  assert.equal(cat.platform, 'aliexpress');
  assert.equal(cat.sourceType, 'category');
  assert.equal(cat.externalCategoryId, '509');

  const col = detectSweepSource('https://www.aliexpress.com/w/wholesale-gan-charger.html');
  assert.equal(col.platform, 'aliexpress');
  assert.equal(col.sourceType, 'collection');

  const feed = detectSweepSource('https://feeds.partner-supplier.example/catalog.json');
  assert.equal(feed.platform, 'authorized_feed');
  assert.equal(feed.sourceType, 'feed');

  const customHost = detectSweepSource('https://api.authorized-wholesale.example/v2/catalog', ['api.authorized-wholesale.example']);
  assert.equal(customHost.platform, 'authorized_feed');
  assert.equal(customHost.sourceType, 'feed');

  const unsupported = detectSweepSource('https://unknown-random-shop.example/product/abc');
  assert.equal(unsupported.platform, 'unsupported');
  assert.ok(unsupported.reason?.includes('Unsupported supplier host'));

  const malformed = detectSweepSource('not-a-valid-url');
  assert.equal(malformed.platform, 'unsupported');
  assert.equal(malformed.reason, 'Malformed URL.');
});

// 3. Automatic 15% Markup & Currency Conversion & Rounding & Analytics
test('calculateSweepPricing defaults to 15% markup, applies category overrides, rounding rules, and currency conversion', () => {
  const defaultConfig = buildDefaultSweepConfig();
  assert.equal(DEFAULT_SWEEP_MARKUP_PERCENT, 15);
  assert.equal(defaultConfig.defaultMarkupPercent, 15);
  assert.equal(defaultConfig.publishingMode, 'AUTO_PUBLISH');
  assert.equal(defaultConfig.autoPublishRequireFreeRwanda, true);
  assert.equal(defaultConfig.engineStatus, 'NEEDS_CONFIGURATION');

  const basic = calculateSweepPricing({
    supplierPrice: 100,
    supplierCurrency: 'USD',
    targetDisplayCurrency: 'RWF',
    currencies: TEST_CURRENCIES,
  });
  assert.equal(basic.supplierPrice, 100);
  assert.equal(basic.markupPercent, 15);
  assert.equal(basic.markupAmount, 15);
  assert.equal(basic.displayedPrice, 115);
  // $100 -> 137,931 RWF; $115 -> 158,621 RWF
  assert.ok(basic.convertedSupplierPrice > 130_000);
  assert.ok(basic.convertedDisplayedPrice > basic.convertedSupplierPrice);
  assert.equal(
    basic.convertedMarkupAmount,
    basic.convertedDisplayedPrice - basic.convertedSupplierPrice,
  );

  // Category override resolution
  const overriddenConfig = {
    ...defaultConfig,
    categoryMarkupOverrides: { 'solar-and-backup-power': 22 },
  };
  assert.equal(
    resolveEffectiveMarkupPercent({
      config: overriddenConfig,
      categorySlug: 'solar-and-backup-power',
      categoryId: 'icat-solar',
    }),
    22,
  );
  assert.equal(
    resolveEffectiveMarkupPercent({
      config: overriddenConfig,
      categorySlug: 'power-and-charging',
      categoryId: 'icat-electronics',
    }),
    15,
  );

  // Rounding rules
  assert.equal(applyRoundingRule(114.6, 'USD', 'nearest_whole', TEST_CURRENCIES), 115);
  assert.equal(applyRoundingRule(114.2, 'USD', 'psychological_99', TEST_CURRENCIES), 114.99);
  assert.equal(applyRoundingRule(114.995, 'USD', 'psychological_99', TEST_CURRENCIES), 115.99);
  assert.equal(applyRoundingRule(15423, 'RWF', 'nearest_100', TEST_CURRENCIES), 15400);
  assert.equal(applyRoundingRule(15423, 'RWF', 'nearest_10', TEST_CURRENCIES), 15420);
});

// 4. Free Shipping to Rwanda & Unverified Shipping Rules
test('evaluateRwandaShipping strictly classifies FREE_TO_RWANDA, PAID_SHIPPING, SHIPPING_UNAVAILABLE, and SHIPPING_UNVERIFIED', () => {
  const freeRw = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: true,
    shippingVerified: true,
    shippingCost: 0,
    freeShippingEligible: true,
    freeShippingMinOrderUsd: 50,
    supplierPriceUsd: 60,
    quantity: 1,
    carrierOrMethod: 'AliExpress Direct RW',
    estimatedDeliveryMinDays: 9,
    estimatedDeliveryMaxDays: 14,
  });
  assert.equal(freeRw.status, 'FREE_TO_RWANDA');
  assert.equal(freeRw.freeShippingEligible, true);
  assert.equal(freeRw.shippingOption.shippingCost, 0);

  // Fails minimum order condition -> paid shipping when positive fallback cost is supplied
  const belowMinOrder = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: true,
    shippingVerified: true,
    shippingCost: 8.5,
    freeShippingEligible: true,
    freeShippingMinOrderUsd: 50,
    supplierPriceUsd: 25,
    quantity: 1,
  });
  assert.equal(belowMinOrder.status, 'PAID_SHIPPING');
  assert.equal(belowMinOrder.freeShippingEligible, false);
  assert.equal(belowMinOrder.shippingOption.shippingCost, 8.5);
  assert.ok(belowMinOrder.reason.includes('min order $50'));

  // Fails minimum quantity when quantity=1, passes when quantity=2
  const belowMinQty = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: true,
    shippingVerified: true,
    shippingCost: 0,
    freeShippingEligible: true,
    freeShippingMinQuantity: 2,
    quantity: 1,
  });
  assert.equal(belowMinQty.status, 'SHIPPING_UNVERIFIED');
  assert.equal(belowMinQty.freeShippingEligible, false);

  const meetsMinQty = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: true,
    shippingVerified: true,
    shippingCost: 0,
    freeShippingEligible: true,
    freeShippingMinQuantity: 2,
    quantity: 2,
  });
  assert.equal(meetsMinQty.status, 'FREE_TO_RWANDA');
  assert.equal(meetsMinQty.freeShippingEligible, true);

  // Unavailable to RW or variant unavailable
  const unavailable = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: false,
    shippingVerified: true,
    shippingCost: 0,
    freeShippingEligible: true,
  });
  assert.equal(unavailable.status, 'SHIPPING_UNAVAILABLE');
  assert.equal(unavailable.freeShippingEligible, false);

  const variantOut = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: true,
    shippingVerified: true,
    shippingCost: 0,
    freeShippingEligible: true,
    variantAvailable: false,
  });
  assert.equal(variantOut.status, 'SHIPPING_UNAVAILABLE');
  assert.equal(variantOut.freeShippingEligible, false);

  // Unverified shipping with $0 cost MUST NOT be labeled FREE_TO_RWANDA
  const unverifiedZero = evaluateRwandaShipping({
    destinationCountry: 'RW',
    shipsToDestination: true,
    shippingVerified: false,
    shippingCost: 0,
    freeShippingEligible: true,
  });
  assert.equal(unverifiedZero.status, 'SHIPPING_UNVERIFIED');
  assert.equal(unverifiedZero.freeShippingEligible, false);
  assert.equal(unverifiedZero.shippingOption.shippingCost, null);
});

// 5. SSRF Protection, URL & Image Validation, HTML/Script Sanitization
test('SSRF protection blocks private/loopback/metadata IPs, non-HTTPS URLs, unsafe images, and strips scripts', async () => {
  const localBlock = await validateSweepUrl('https://127.0.0.1/feed.json');
  assert.equal(localBlock.valid, false);

  const metadataBlock = await validateSweepUrl('http://169.254.169.254/latest/meta-data/');
  assert.equal(metadataBlock.valid, false);

  const privateBlock = await validateSweepUrl('https://10.0.0.15/catalog.json');
  assert.equal(privateBlock.valid, false);

  const httpBlock = await validateSweepUrl('http://example.com/feed.json', { requireHttps: true });
  assert.equal(httpBlock.valid, false);
  assert.ok(httpBlock.reason?.includes('HTTPS'));

  assert.equal(validateSafeImageUrl('http://cdn.example.com/a.jpg'), '');
  assert.equal(validateSafeImageUrl('javascript:alert(1)'), '');
  assert.equal(validateSafeImageUrl('https://192.168.1.5/img.jpg'), '');
  assert.equal(
    validateSafeImageUrl('https://ae01.alicdn.com/kf/charger.jpg'),
    'https://ae01.alicdn.com/kf/charger.jpg',
  );

  const clean = stripHtmlAndScripts('<b>GaN Charger</b><script>alert("xss")</script> &amp; Cable');
  assert.equal(clean, 'GaN Charger & Cable');
});

// 6. Single AliExpress Product URL Import (mocked IOP API)
test('executeProductSweep extracts single AliExpress product via IOP API with 15% markup and Rwanda free shipping check', async () => {
  const store = new InternationalImportsStore(false);
  store.updateSweepConfig({ publishingMode: 'MANUAL_APPROVAL' }, 'admin@markethub.rw');
  const limiter = new SweepRateLimiter();

  const transport: SweepHttpTransport = async (_url, init) => {
    const body = new URLSearchParams(String(init.body ?? ''));
    const method = body.get('method');
    if (method === 'aliexpress.affiliate.productdetail.get') {
      return makeJsonResponse({
        aliexpress_affiliate_productdetail_get_response: {
          resp_result: {
            result: {
              products: {
                product: [
                  {
                    product_id: '100500999888',
                    product_title: 'Baseus 100W GaN Fast Charger <script>bad()</script>',
                    product_description: '<p>Dual USB-C PD 3.0 travel adapter</p>',
                    product_main_image_url: 'https://ae01.alicdn.com/kf/gan100.jpg',
                    product_small_image_urls: { string: ['https://ae01.alicdn.com/kf/gan100-side.jpg'] },
                    first_level_category_name: 'Power & GaN Charging',
                    target_sale_price: '100.00',
                    target_sale_price_currency: 'USD',
                    product_detail_url: 'https://www.aliexpress.com/item/100500999888.html',
                    shop_title: 'Baseus Official Store',
                    shop_rating: '4.9',
                    sku: 'BS-GAN-100',
                    gtin: '0194252099998',
                    stock_quantity: 42,
                    available_colors: ['Black', 'White'],
                    available_sizes: ['EU Plug', 'UK Plug'],
                  },
                ],
              },
            },
          },
        },
      });
    }
    if (method === 'aliexpress.affiliate.link.generate') {
      return makeJsonResponse({
        aliexpress_affiliate_link_generate_response: {
          resp_result: {
            result: {
              promotion_links: {
                promotion_link: [{ promotion_link: 'https://s.click.aliexpress.com/e/_baseus100' }],
              },
            },
          },
        },
      });
    }
    if (method === 'aliexpress.affiliate.product.shipping.get') {
      return makeJsonResponse({
        aliexpress_affiliate_product_shipping_get_response: {
          resp_result: {
            result: {
              freight_list: [
                {
                  service_name: 'AliExpress Selection Standard',
                  free_shipping: true,
                  freight: { amount: '0.00', currency: 'USD' },
                  estimated_delivery: '8-12',
                },
              ],
            },
          },
        },
      });
    }
    throw new Error(`Unexpected IOP method: ${method}`);
  };

  const result = await executeProductSweep({
    urls: ['https://www.aliexpress.com/item/100500999888.html'],
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    transport,
    rateLimiter: limiter,
  });

  assert.equal(result.failedCount, 0);
  assert.equal(result.duplicatesSkipped, 0);
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].status, 'completed');
  assert.equal(result.jobs[0].freeRwandaCount, 1);
  assert.equal(result.importedItems.length, 1);

  const item = result.importedItems[0];
  assert.equal(item.supplierProductId, '100500999888');
  assert.equal(item.title, 'Baseus 100W GaN Fast Charger');
  assert.equal(item.supplierPrice, 100);
  assert.equal(item.markupPercent, 15);
  assert.equal(item.markupAmount, 15);
  assert.equal(item.displayedPrice, 115);
  assert.equal(item.rwandaShippingStatus, 'FREE_TO_RWANDA');
  assert.equal(item.freeShippingEligible, true);
  assert.equal(item.sellerName, 'Baseus Official Store');
  assert.equal(item.sellerRating, 4.9);
  assert.equal(item.affiliateUrl, 'https://s.click.aliexpress.com/e/_baseus100');
  assert.equal(item.estimatedDeliveryMinDays, 8);
  assert.equal(item.estimatedDeliveryMaxDays, 12);
  assert.deepEqual(item.availableColors, ['Black', 'White']);
  assert.deepEqual(item.availableSizes, ['EU Plug', 'UK Plug']);
  // Default MANUAL_APPROVAL keeps item in pending_review and off storefront
  assert.equal(item.importStatus, 'pending_review');
  assert.equal(item.isPublished, false);
  assert.equal(store.getProducts().some((p) => p.id === item.publishedProductId), false);
});

// 7. Bulk Sweep, XML Feed, Duplicate Detection (ID, Canonical URL, GTIN) & Unsupported URLs
test('executeProductSweep supports bulk JSON + XML feeds, rejects unsupported URLs, and blocks duplicates', async () => {
  const store = new InternationalImportsStore(false);
  const limiter = new SweepRateLimiter();

  const jsonFeed = {
    products: [
      {
        id: 'FEED-001',
        sku: 'SKU-001',
        gtin: '012345678905',
        title: 'Anker PowerCore 24K',
        price: 80,
        currency: 'USD',
        image_url: 'https://cdn.partner.example/anker.jpg',
        productUrl: 'https://partner.example/p/anker?utm_source=test',
        affiliateUrl: 'https://partner.example/aff/anker',
        ships_to_rwanda: true,
        shipping_verified: true,
        shipping_cost: 0,
        free_shipping_rwanda: true,
        delivery_days: '9-13',
      },
      {
        id: 'FEED-002',
        sku: 'SKU-002',
        title: 'Solar Camp Lantern',
        price: 40,
        currency: 'USD',
        image_url: 'https://cdn.partner.example/lantern.jpg',
        productUrl: 'https://partner.example/p/lantern',
        ships_to_rwanda: true,
        shipping_verified: true,
        shipping_cost: 6.5,
        free_shipping_rwanda: false,
      },
    ],
  };

  const xmlFeed = `<?xml version="1.0" encoding="UTF-8"?>
    <rss>
      <channel>
        <item>
          <id>FEED-003</id>
          <sku>SKU-003</sku>
          <gtin>012345678905</gtin>
          <title>Duplicate GTIN PowerCore</title>
          <price>82.00</price>
          <currency>USD</currency>
          <image_url>https://cdn.partner.example/anker2.jpg</image_url>
          <url>https://partner.example/p/anker-clone</url>
          <shipping_cost>0</shipping_cost>
          <shipping_verified>true</shipping_verified>
          <ships_to_rwanda>true</ships_to_rwanda>
          <free_shipping_rwanda>true</free_shipping_rwanda>
          <delivery_days>7-11</delivery_days>
        </item>
        <item>
          <id>FEED-004</id>
          <sku>SKU-004</sku>
          <title>Portable USB Monitor 15.6</title>
          <price>120.00</price>
          <currency>USD</currency>
          <image_url>https://cdn.partner.example/monitor.jpg</image_url>
          <url>https://partner.example/p/monitor</url>
          <shipping_cost></shipping_cost>
          <shipping_verified>false</shipping_verified>
          <ships_to_rwanda>true</ships_to_rwanda>
          <free_shipping_rwanda>false</free_shipping_rwanda>
        </item>
      </channel>
    </rss>`;

  const transport: SweepHttpTransport = async (url) => {
    if (url.endsWith('.json')) return makeJsonResponse(jsonFeed);
    if (url.endsWith('.xml')) return makeTextResponse(xmlFeed);
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await executeProductSweep({
    urls: [
      'https://feeds.partner.example/products.json',
      'https://feeds.partner.example/products.xml',
      'https://unapproved-site.example/product/123',
      'https://127.0.0.1/secret.json',
    ],
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    transport,
    rateLimiter: limiter,
  });

  assert.equal(res.jobs.length, 4);
  assert.equal(res.jobs[0].status, 'completed');
  assert.equal(res.jobs[1].status, 'completed');
  assert.equal(res.jobs[2].status, 'failed'); // unsupported host
  assert.equal(res.jobs[3].status, 'blocked'); // SSRF loopback blocked
  assert.equal(res.importedItems.length, 3); // FEED-001, FEED-002, FEED-004 (FEED-003 skipped via GTIN match)
  assert.equal(res.duplicatesSkipped, 1);
  assert.equal(res.failedCount, 2);

  const monitorItem = res.importedItems.find((i) => i.supplierProductId === 'FEED-004');
  assert.equal(monitorItem?.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
  assert.equal(monitorItem?.displayedPrice, 138); // 120 * 1.15

  // Re-sweeping the JSON feed detects duplicates by supplierProductId & canonical URL
  const secondRun = await executeProductSweep({
    urls: ['https://feeds.partner.example/products.json'],
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    transport,
    rateLimiter: limiter,
  });
  assert.equal(secondRun.importedItems.length, 0);
  assert.equal(secondRun.duplicatesSkipped, 2);
});

// 8. Manual Queue Actions (Approve, Edit, Publish, Reject, Delete) + Public Storefront Integration
test('Admin queue actions approve, edit, publish to International Imports catalog, reject, and delete items cleanly', async () => {
  const store = new InternationalImportsStore(false);
  store.updateSweepConfig({ publishingMode: 'MANUAL_APPROVAL' }, 'admin@markethub.rw');
  const limiter = new SweepRateLimiter();

  const transport: SweepHttpTransport = async () =>
    makeJsonResponse([
      {
        id: 'Q-100',
        title: 'Smart Solar Router Backup UPS',
        price: 50,
        currency: 'USD',
        image_url: 'https://cdn.partner.example/ups.jpg',
        productUrl: 'https://partner.example/ups',
        affiliateUrl: 'https://partner.example/aff/ups',
        ships_to_rwanda: true,
        shipping_verified: true,
        shipping_cost: 0,
        free_shipping_rwanda: true,
        delivery_days: '10-14',
      },
    ]);

  const sweep = await executeProductSweep({
    urls: ['https://feeds.partner.example/ups.json'],
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    transport,
    rateLimiter: limiter,
  });
  const item = sweep.importedItems[0];

  const approved = await approveSweepItem(store, item.id, TEST_CURRENCIES, 'admin@markethub.rw', false);
  assert.equal(approved?.importStatus, 'approved');
  assert.equal(approved?.isPublished, false);

  const edited = await editSweepItem(
    store,
    item.id,
    {
      title: 'Smart Mini DC UPS 12V (Edited)',
      supplierPrice: 60,
      markupPercent: 20,
      availability: 'low_stock',
    },
    TEST_CURRENCIES,
  );
  assert.equal(edited?.title, 'Smart Mini DC UPS 12V (Edited)');
  assert.equal(edited?.supplierPrice, 60);
  assert.equal(edited?.markupPercent, 20);
  assert.equal(edited?.displayedPrice, 72);
  assert.equal(edited?.availability, 'low_stock');

  const published = await publishSweepItem(store, item.id, TEST_CURRENCIES, 'admin@markethub.rw');
  assert.equal(published.importStatus, 'published');
  assert.equal(published.isPublished, true);
  assert.ok(published.publishedProductId);

  // Verify item appears in International Imports storefront query for Rwanda
  const catalogBefore = filterAndSortInternationalCatalog({
    products: store.getProducts(),
    suppliers: store.getSuppliers(),
    countryConfig: store.getCountryConfig('RW')!,
    currencies: TEST_CURRENCIES,
    query: {
      country: 'RW',
      currency: 'USD',
      q: 'Mini DC UPS',
      shippingFilter: 'free_shipping',
    },
  });
  assert.equal(catalogBefore.length, 1);
  assert.equal(catalogBefore[0].product.id, published.publishedProductId);
  assert.equal(catalogBefore[0].product.displayedPrice, 72);
  assert.equal(catalogBefore[0].product.isSweepImported, true);

  // Reject unpublishes from storefront
  const rejected = await rejectSweepItem(store, item.id);
  assert.equal(rejected?.importStatus, 'rejected');
  assert.equal(rejected?.isPublished, false);
  const catalogAfterReject = filterAndSortInternationalCatalog({
    products: store.getProducts(),
    suppliers: store.getSuppliers(),
    countryConfig: store.getCountryConfig('RW')!,
    currencies: TEST_CURRENCIES,
    query: {
      country: 'RW',
      currency: 'USD',
      q: 'Mini DC UPS',
    },
  });
  assert.equal(catalogAfterReject.length, 0);

  // Delete removes item completely
  const deleted = await deleteSweepItem(store, item.id);
  assert.equal(deleted?.id, item.id);
  assert.equal(store.getSweepItemById(item.id), undefined);
});

// 9. AUTO_PUBLISH Validation & Strict Policy Gates
test('AUTO_PUBLISH publishes valid items immediately and blocks unverified/invalid/non-free items per policy', async () => {
  const store = new InternationalImportsStore(false);
  const limiter = new SweepRateLimiter();

  await updateSweepConfiguration({
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    patch: {
      publishingMode: 'AUTO_PUBLISH',
      autoPublishRequireFreeRwanda: true,
    },
  });

  const transport: SweepHttpTransport = async () =>
    makeJsonResponse({
      items: [
        {
          id: 'AUTO-VALID-FREE',
          title: 'Valid Free RW Earbuds',
          price: 40,
          currency: 'USD',
          image_url: 'https://cdn.partner.example/earbuds.jpg',
          productUrl: 'https://partner.example/earbuds',
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 0,
          free_shipping_rwanda: true,
        },
        {
          id: 'AUTO-PAID-SHIP',
          title: 'Valid Paid Shipping Mouse',
          price: 30,
          currency: 'USD',
          image_url: 'https://cdn.partner.example/mouse.jpg',
          productUrl: 'https://partner.example/mouse',
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 5,
          free_shipping_rwanda: false,
        },
        {
          id: 'AUTO-NO-IMG',
          title: 'Missing Image Webcam',
          price: 35,
          currency: 'USD',
          image_url: '',
          productUrl: 'https://partner.example/webcam',
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 0,
          free_shipping_rwanda: true,
        },
        {
          id: 'AUTO-UNAVAIL',
          title: 'Out of Stock Tripod',
          price: 25,
          currency: 'USD',
          image_url: 'https://cdn.partner.example/tripod.jpg',
          productUrl: 'https://partner.example/tripod',
          availability: 'out_of_stock',
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 0,
          free_shipping_rwanda: true,
        },
      ],
    });

  const res = await executeProductSweep({
    urls: ['https://feeds.partner.example/auto.json'],
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    transport,
    rateLimiter: limiter,
  });

  assert.equal(res.importedItems.length, 4);
  const validFree = res.importedItems.find((i) => i.supplierProductId === 'AUTO-VALID-FREE')!;
  const paidShip = res.importedItems.find((i) => i.supplierProductId === 'AUTO-PAID-SHIP')!;
  const noImg = res.importedItems.find((i) => i.supplierProductId === 'AUTO-NO-IMG')!;
  const unavail = res.importedItems.find((i) => i.supplierProductId === 'AUTO-UNAVAIL')!;

  assert.equal(validFree.importStatus, 'published');
  assert.equal(validFree.isPublished, true);
  assert.ok(store.getProductById(validFree.publishedProductId!));

  assert.equal(paidShip.importStatus, 'pending_review');
  assert.equal(paidShip.isPublished, false);
  assert.ok(paidShip.validationErrors.some((e) => e.includes('FREE_TO_RWANDA')));

  assert.equal(noImg.importStatus, 'pending_review');
  assert.equal(noImg.isPublished, false);
  assert.ok(noImg.validationErrors.some((e) => e.includes('image')));

  assert.equal(unavail.importStatus, 'pending_review');
  assert.equal(unavail.isPublished, false);
  assert.ok(unavail.validationErrors.some((e) => e.includes('out_of_stock')));

  // Explicitly ensure unverified shipping item claiming free shipping is blocked by validator
  const misleadingCheck = validateAutoPublishEligibility(
    { ...validFree, rwandaShippingStatus: 'SHIPPING_UNVERIFIED', freeShippingEligible: true },
    store.getSweepConfig(),
  );
  assert.equal(misleadingCheck.eligible, false);
  assert.ok(misleadingCheck.reasons.some((r) => r.includes('strictly verified')));
});

// 10 & 11. Background Monitoring: Price Recalculation, Free-Shipping Withdrawal, Stock Unavailability
test('runSweepMonitoringCycle recalculates price changes, strips withdrawn free shipping with admin alert, and hides unavailable items', async () => {
  const store = new InternationalImportsStore(false);
  const limiter = new SweepRateLimiter();

  // Enable AUTO_PUBLISH for initial sweep
  await updateSweepConfiguration({
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    patch: { publishingMode: 'AUTO_PUBLISH' },
  });

  let feedVersion = 1;
  const transport: SweepHttpTransport = async () => {
    if (feedVersion === 1) {
      return makeJsonResponse([
        {
          id: 'MON-1',
          title: 'USB-C NVMe Enclosure',
          price: 40,
          currency: 'USD',
          image_url: 'https://cdn.partner.example/nvme.jpg',
          productUrl: 'https://partner.example/mon.json?id=1',
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 0,
          free_shipping_rwanda: true,
          stockQuantity: 20,
        },
        {
          id: 'MON-2',
          title: 'Wireless Presenter Clicker',
          price: 20,
          currency: 'USD',
          image_url: 'https://cdn.partner.example/clicker.jpg',
          productUrl: 'https://partner.example/mon.json?id=2',
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 0,
          free_shipping_rwanda: true,
          stockQuantity: 5,
        },
      ]);
    }
    // Version 2: MON-1 price jumped 40->60 & free shipping withdrawn -> $9.50; MON-2 out_of_stock
    return makeJsonResponse([
      {
        id: 'MON-1',
        title: 'USB-C NVMe Enclosure',
        price: 60,
        currency: 'USD',
        image_url: 'https://cdn.partner.example/nvme.jpg',
        productUrl: 'https://partner.example/mon.json?id=1',
        ships_to_rwanda: true,
        shipping_verified: true,
        shipping_cost: 9.5,
        free_shipping_rwanda: false,
        stockQuantity: 12,
      },
      {
        id: 'MON-2',
        title: 'Wireless Presenter Clicker',
        price: 20,
        currency: 'USD',
        image_url: 'https://cdn.partner.example/clicker.jpg',
        productUrl: 'https://partner.example/mon.json?id=2',
        availability: 'out_of_stock',
        stockQuantity: 0,
        ships_to_rwanda: true,
        shipping_verified: true,
        shipping_cost: 0,
        free_shipping_rwanda: true,
      },
    ]);
  };

  await executeProductSweep({
    urls: ['https://feeds.partner.example/mon.json'],
    store,
    currencies: TEST_CURRENCIES,
    actorEmail: 'admin@markethub.rw',
    transport,
    rateLimiter: limiter,
  });

  const mon1Before = store.getSweepItems().find((i) => i.supplierProductId === 'MON-1')!;
  const mon2Before = store.getSweepItems().find((i) => i.supplierProductId === 'MON-2')!;
  assert.equal(mon1Before.displayedPrice, 46); // 40 * 1.15
  assert.equal(mon1Before.rwandaShippingStatus, 'FREE_TO_RWANDA');
  assert.ok(store.getProductById(mon2Before.publishedProductId!));

  feedVersion = 2;
  const adminNotifs: SweepMonitorAlert[] = [];
  const monitor = await runSweepMonitoringCycle({
    store,
    currencies: TEST_CURRENCIES,
    transport,
    rateLimiter: limiter,
    force: true,
    onAdminNotification: (alert) => {
      adminNotifs.push(alert);
    },
  });

  assert.equal(monitor.checkedCount, 2);
  assert.equal(monitor.priceUpdates, 1);
  assert.equal(monitor.shippingWithdrawals, 1);
  assert.equal(monitor.unavailableCount, 1);

  const mon1After = store.getSweepItemById(mon1Before.id)!;
  assert.equal(mon1After.supplierPrice, 60);
  assert.equal(mon1After.displayedPrice, 69); // 60 * 1.15
  assert.equal(mon1After.rwandaShippingStatus, 'PAID_SHIPPING');
  assert.equal(mon1After.freeShippingEligible, false);
  const mon1Public = store.getProductById(mon1After.publishedProductId!)!;
  assert.equal(mon1Public.displayedPrice, 69);
  assert.equal(mon1Public.shippingOptions.RW?.freeShippingEligible, false);
  assert.equal(mon1Public.shippingOptions.RW?.shippingCost, 9.5);

  const mon2After = store.getSweepItemById(mon2Before.id)!;
  assert.equal(mon2After.availability, 'out_of_stock');
  assert.equal(mon2After.importStatus, 'unavailable');
  assert.equal(mon2After.isPublished, false);
  // Removed from public storefront while history is preserved
  assert.equal(store.getProductById(mon2Before.publishedProductId!), undefined);
  assert.ok(store.getSweepHistory(mon2Before.id).length >= 2);
  assert.ok(store.getSweepHistory(mon1Before.id).length >= 2);

  assert.ok(adminNotifs.some((a) => a.alertType === 'free_shipping_withdrawn'));
  assert.ok(adminNotifs.some((a) => a.alertType === 'became_unavailable'));
});

// 12, 13 & 14. Failed Supplier Requests, Missing Credentials, XXE Protection, Rate Limiting & Analytics Summary
test('Sweep handles HTTP 500 retries, missing AliExpress credentials, XXE blocking, rate limits, and accurate analytics', async () => {
  await withClearedAliExpressEnv(async () => {
    const store = new InternationalImportsStore(false);
    const limiter = new SweepRateLimiter();

    // Missing AliExpress credentials without custom transport -> awaiting_credentials, 0 items
    const credRes = await executeProductSweep({
      urls: ['https://www.aliexpress.com/item/100500123456.html'],
      store,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
      rateLimiter: limiter,
    });
    assert.equal(credRes.jobs[0].status, 'awaiting_credentials');
    assert.equal(credRes.importedItems.length, 0);
    assert.ok(credRes.jobs[0].errorMessage?.includes('ALIEXPRESS_APP_KEY'));

    // HTTP 500 retry then recover on attempt 2
    let attempts = 0;
    const retryTransport: SweepHttpTransport = async (url) => {
      if (url.includes('xxe')) {
        return makeTextResponse('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss><item><id>1</id><title>&xxe;</title><price>10</price></item></rss>');
      }
      attempts += 1;
      if (attempts === 1) {
        return makeTextResponse('Internal Error', 500);
      }
      const id = url.includes('one.json') ? 'RATE-ONE' : 'RETRY-OK';
      const pUrl = url.includes('one.json') ? 'https://partner.example/rate-one' : 'https://partner.example/rec';
      return makeJsonResponse([
        {
          id,
          title: id === 'RATE-ONE' ? 'Rate Test Item' : 'Recovered Item',
          price: 100,
          currency: 'USD',
          image_url: 'https://cdn.partner.example/rec.jpg',
          productUrl: pUrl,
          ships_to_rwanda: true,
          shipping_verified: true,
          shipping_cost: 0,
          free_shipping_rwanda: true,
        },
      ]);
    };

    const recovered = await executeProductSweep({
      urls: ['https://feeds.partner.example/retry.json'],
      store,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
      transport: retryTransport,
      rateLimiter: limiter,
    });
    assert.equal(attempts, 2);
    assert.equal(recovered.jobs[0].status, 'completed');
    assert.equal(recovered.importedItems.length, 1);

    // XXE XML feed is rejected safely
    const xxeRes = await executeProductSweep({
      urls: ['https://feeds.partner.example/xxe.xml'],
      store,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
      transport: retryTransport,
      rateLimiter: limiter,
    });
    assert.equal(xxeRes.jobs[0].status, 'failed');
    assert.ok(xxeRes.jobs[0].errorMessage?.includes('DOCTYPE or ENTITY'));

    // Rate limiting blocks requests exceeding maxRequestsPerMinute
    await updateSweepConfiguration({
      store,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
      patch: { maxRequestsPerMinute: 1 },
    });
    const tightLimiter = new SweepRateLimiter();
    const rateRes = await executeProductSweep({
      urls: [
        'https://feeds.partner.example/one.json',
        'https://feeds.partner.example/two.json',
      ],
      store,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
      transport: retryTransport,
      rateLimiter: tightLimiter,
    });
    assert.equal(rateRes.jobs[0].status, 'completed');
    assert.equal(rateRes.jobs[1].status, 'failed');
    assert.ok(rateRes.jobs[1].errorMessage?.includes('rate limit'));

    // Analytics summary accurately separates theoretical markup from net profit
    const analytics = computeSweepAnalytics({
      jobs: store.getSweepJobs(),
      items: store.getSweepItems(),
      currencies: TEST_CURRENCIES,
    });
    assert.ok(analytics.successfullyImported >= 2);
    assert.equal(analytics.freeToRwandaCount, analytics.successfullyImported);
    assert.equal(analytics.averageSupplierPriceUsd, 100);
    assert.equal(analytics.averageDisplayedPriceUsd, 115);
    assert.equal(analytics.totalTheoreticalMarkupUsd, 15 * analytics.successfullyImported);
    assert.equal(analytics.theoreticalMarkupDisclaimer, THEORETICAL_MARKUP_DISCLAIMER);
  });
});
