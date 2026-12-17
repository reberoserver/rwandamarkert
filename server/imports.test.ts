import assert from 'node:assert/strict';
import test from 'node:test';
import type { CurrencyInfo, EastAfricaImportCountry } from '../shared/types.ts';
import {
  ALIEXPRESS_OFFICIAL_GATEWAY,
  parseAliExpressProductQueryResponse,
  parseAliExpressShippingResponse,
  runAliExpressAdapterSelfTest,
  signAliExpressIopRequest,
  syncAliExpressProductsForCountry,
} from './imports/aliexpress-adapter.ts';
import {
  EAST_AFRICA_IMPORT_COUNTRIES,
  LANDED_COST_DISCLAIMER,
  calculateInternationalLandedCost,
  filterAndSortInternationalCatalog,
  isFreeShippingVerifiedForDestination,
} from './imports/estimator.ts';
import { InternationalImportsStore } from './imports/store.ts';

const TEST_CURRENCIES: CurrencyInfo[] = [
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 0.000725, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 0.094, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', decimalPlaces: 0, rateFromRwf: 2.68, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TZS', decimalPlaces: 0, rateFromRwf: 1.92, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'BIF', name: 'Burundian Franc', symbol: 'BIF', decimalPlaces: 0, rateFromRwf: 2.12, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
  { code: 'CDF', name: 'Congolese Franc', symbol: 'CDF', decimalPlaces: 0, rateFromRwf: 2.08, source: 'test', updatedAt: '2026-01-01T00:00:00Z' },
];

test('AliExpress IOP signer produces deterministic uppercase 64-char HMAC-SHA256 hex independent of key order', () => {
  const sigA = signAliExpressIopRequest(
    {
      timestamp: '1700000000000',
      app_key: '123456',
      method: 'aliexpress.affiliate.product.query',
      ship_to_country: 'RW',
      sign: 'SHOULD_BE_IGNORED',
      empty_param: '',
    },
    'test_secret_key',
  );
  const sigB = signAliExpressIopRequest(
    {
      app_key: '123456',
      method: 'aliexpress.affiliate.product.query',
      ship_to_country: 'RW',
      timestamp: '1700000000000',
    },
    'test_secret_key',
  );

  assert.equal(sigA, sigB);
  assert.match(sigA, /^[0-9A-F]{64}$/);
  assert.equal(ALIEXPRESS_OFFICIAL_GATEWAY, 'https://api-sg.aliexpress.com/sync');
});

test('AliExpress product query parser accepts valid HTTPS listings and drops unsafe URLs', () => {
  const raw = {
    aliexpress_affiliate_product_query_response: {
      resp_result: {
        result: {
          products: {
            product: [
              {
                product_id: '100500111',
                product_title: 'Valid USB-C GaN Hub',
                product_detail_url: 'https://www.aliexpress.com/item/100500111.html',
                promotion_link: 'https://s.click.aliexpress.com/e/_validLink',
                product_main_image_url: 'https://ae01.alicdn.com/kf/valid.jpg',
                target_sale_price: '29.99',
                target_sale_price_currency: 'USD',
                evaluate_rate: '94.0%',
                lastest_volume: 350,
              },
              {
                product_id: '100500222',
                product_title: 'Malicious JS Scheme Item',
                product_detail_url: 'javascript:alert(1)',
                promotion_link: 'https://s.click.aliexpress.com/e/_ignored',
                target_sale_price: '10.00',
              },
              {
                product_id: '100500333',
                product_title: 'Localhost SSRF Item',
                product_detail_url: 'https://www.aliexpress.com/item/100500333.html',
                promotion_link: 'http://127.0.0.1:8080/internal',
                target_sale_price: '12.00',
              },
            ],
          },
        },
      },
    },
  };

  const parsed = parseAliExpressProductQueryResponse(raw);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].externalProductId, '100500111');
  assert.equal(parsed[0].originalPrice, 29.99);
  assert.equal(parsed[0].originalCurrency, 'USD');
  assert.equal(parsed[0].rating, 4.7);
  assert.equal(parsed[0].orderVolume, 350);
});

test('AliExpress shipping parser handles free shipping, paid shipping, and unavailable destinations accurately', () => {
  const freeResp = {
    aliexpress_affiliate_product_shipping_get_response: {
      resp_result: {
        result: {
          freight_list: [
            {
              service_name: 'Express Paid',
              free_shipping: false,
              freight: { amount: '14.50', currency: 'USD' },
              estimated_delivery: '7-10',
            },
            {
              service_name: 'AliExpress Standard Shipping',
              free_shipping: true,
              freight: { amount: '0.00', currency: 'USD' },
              estimated_delivery: '10-12',
            },
          ],
        },
      },
    },
  };
  const parsedFree = parseAliExpressShippingResponse(freeResp, 'KE');
  assert.equal(parsedFree.shipsToDestination, true);
  assert.equal(parsedFree.shippingVerified, true);
  assert.equal(parsedFree.freeShippingEligible, true);
  assert.equal(parsedFree.shippingCost, 0);
  assert.equal(parsedFree.isFastDelivery, true);

  const unavailableResp = {
    aliexpress_affiliate_product_shipping_get_response: {
      resp_result: { result: { freight_list: [] } },
    },
  };
  const parsedUnavailable = parseAliExpressShippingResponse(unavailableResp, 'BI');
  assert.equal(parsedUnavailable.shipsToDestination, false);
  assert.equal(parsedUnavailable.freeShippingEligible, false);
});

test('AliExpress live sync strictly halts with missing_credentials and never simulates live products when env vars are unset', async () => {
  const savedKey = process.env.ALIEXPRESS_APP_KEY;
  const savedSecret = process.env.ALIEXPRESS_APP_SECRET;
  const savedTracking = process.env.ALIEXPRESS_TRACKING_ID;
  delete process.env.ALIEXPRESS_APP_KEY;
  delete process.env.ALIEXPRESS_APP_SECRET;
  delete process.env.ALIEXPRESS_TRACKING_ID;

  try {
    const store = new InternationalImportsStore(false);
    const aeSupplier = store.getSupplierById('sup-aliexpress');
    assert.ok(aeSupplier);
    assert.equal(aeSupplier.isEnabled, false);
    assert.equal(aeSupplier.status, 'awaiting_credentials');
    assert.equal(aeSupplier.productCount, 0);

    // Enabling without credentials must throw
    assert.throws(
      () => store.updateSupplier('sup-aliexpress', { isEnabled: true }),
      /ALIEXPRESS_APP_KEY/,
    );

    const syncRes = await syncAliExpressProductsForCountry({
      supplier: aeSupplier,
      destinationCountry: 'RW',
      keywords: 'usb charger',
      categoryId: 'icat-electronics',
      categorySlug: 'power-and-charging',
      categoryName: 'Power & GaN Charging',
    });

    assert.equal(syncRes.ok, false);
    assert.equal(syncRes.status, 'missing_credentials');
    assert.equal(syncRes.products.length, 0);
    assert.deepEqual(syncRes.missingEnvVars, [
      'ALIEXPRESS_APP_KEY',
      'ALIEXPRESS_APP_SECRET',
      'ALIEXPRESS_TRACKING_ID',
    ]);
  } finally {
    if (savedKey !== undefined) process.env.ALIEXPRESS_APP_KEY = savedKey;
    if (savedSecret !== undefined) process.env.ALIEXPRESS_APP_SECRET = savedSecret;
    if (savedTracking !== undefined) process.env.ALIEXPRESS_TRACKING_ID = savedTracking;
  }
});

test('Country selection strictly excludes items without a shipping option for the chosen East African country', () => {
  const store = new InternationalImportsStore(false);
  const products = store.getProducts();
  const suppliers = store.getSuppliers();

  const idsFor = (country: EastAfricaImportCountry) => {
    const cfg = store.getCountryConfig(country)!;
    return filterAndSortInternationalCatalog({
      products,
      suppliers,
      countryConfig: cfg,
      currencies: TEST_CURRENCIES,
      query: { country, currency: cfg.defaultCurrency },
    }).map((item) => item.product.id);
  };

  // Every East African import country is supported
  assert.deepEqual([...EAST_AFRICA_IMPORT_COUNTRIES], ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD']);

  const rwIds = idsFor('RW');
  const keIds = idsFor('KE');
  const tzIds = idsFor('TZ');
  const biIds = idsFor('BI');
  const cdIds = idsFor('CD');

  // LiFePO4 battery station does NOT ship to RW or BI
  assert.equal(rwIds.includes('intl-demo-lifepo4-pack'), false);
  assert.equal(biIds.includes('intl-demo-lifepo4-pack'), false);
  assert.equal(keIds.includes('intl-demo-lifepo4-pack'), true);
  assert.equal(cdIds.includes('intl-demo-lifepo4-pack'), true);

  // Titanium smartwatch does NOT ship to BI or CD
  assert.equal(biIds.includes('intl-demo-smartwatch-ti'), false);
  assert.equal(cdIds.includes('intl-demo-smartwatch-ti'), false);
  assert.equal(rwIds.includes('intl-demo-smartwatch-ti'), true);

  // Smartphone gimbal does NOT ship to TZ or CD
  assert.equal(tzIds.includes('intl-demo-phone-gimbal'), false);
  assert.equal(cdIds.includes('intl-demo-phone-gimbal'), false);
  assert.equal(rwIds.includes('intl-demo-phone-gimbal'), true);
});

test('Free shipping filter returns only verified destination free shipping meeting minimum-order rules and excludes unverified delivery', () => {
  const store = new InternationalImportsStore(false);
  const products = store.getProducts();
  const suppliers = store.getSuppliers();

  // Conditional minimum order check
  const conditionalOption = store.getProductById('intl-demo-phone-gimbal')!.shippingOptions.RW!;
  assert.equal(isFreeShippingVerifiedForDestination(conditionalOption, 67), true);
  assert.equal(isFreeShippingVerifiedForDestination(conditionalOption, 40), false);

  // Unverified shipping in CD must NEVER appear in free_shipping filter
  const cdConfig = store.getCountryConfig('CD')!;
  const cdFree = filterAndSortInternationalCatalog({
    products,
    suppliers,
    countryConfig: cdConfig,
    currencies: TEST_CURRENCIES,
    query: { country: 'CD', currency: 'USD', shippingFilter: 'free_shipping' },
  });
  assert.ok(cdFree.length >= 1);
  assert.equal(cdFree.some((i) => i.product.id === 'intl-demo-anc-headphones'), false);
  for (const item of cdFree) {
    assert.equal(item.shipping.shippingVerified, true);
    assert.equal(item.shipping.freeShippingEligible, true);
  }

  // Paid shipping & fast delivery filters in KE
  const keConfig = store.getCountryConfig('KE')!;
  const kePaid = filterAndSortInternationalCatalog({
    products,
    suppliers,
    countryConfig: keConfig,
    currencies: TEST_CURRENCIES,
    query: { country: 'KE', currency: 'USD', shippingFilter: 'paid_shipping', sort: 'lowest_total' },
  });
  assert.ok(kePaid.length > 0);
  for (let i = 0; i < kePaid.length; i++) {
    assert.equal(kePaid[i].shipping.shippingVerified, true);
    assert.ok((kePaid[i].shipping.shippingCost ?? 0) > 0);
    if (i > 0) {
      assert.ok(
        kePaid[i - 1].landedCost.totalIndicativeCostConverted <=
          kePaid[i].landedCost.totalIndicativeCostConverted,
      );
    }
  }

  const keFast = filterAndSortInternationalCatalog({
    products,
    suppliers,
    countryConfig: keConfig,
    currencies: TEST_CURRENCIES,
    query: { country: 'KE', currency: 'USD', shippingFilter: 'fast_delivery', sort: 'fast_delivery' },
  });
  assert.ok(keFast.length > 0);
  for (const item of keFast) {
    assert.equal(item.shipping.shippingVerified, true);
    assert.equal(item.shipping.isFastDelivery, true);
  }
});

test('Landed cost estimator calculates item + shipping + duty + VAT (on CIF + duty) + fees with de minimis & disclaimer', () => {
  const store = new InternationalImportsStore(false);
  const product = store.getProductById('intl-demo-projector-hd')!; // $168 USD
  const shipping = product.shippingOptions.RW!; // $16 USD shipping
  const rwConfig = store.getCountryConfig('RW')!; // 25% duty, 18% VAT, $12 other fees, de minimis 0

  const est = calculateInternationalLandedCost({
    product,
    shipping,
    countryConfig: rwConfig,
    displayCurrency: 'USD',
    currencies: TEST_CURRENCIES,
  });

  // CIF = 168 + 16 = 184; duty = 25% of 184 = 46; VAT = 18% of (184 + 46 = 230) = 41.40; fees = 12
  // Total = 168 + 16 + 46 + 41.40 + 12 = 283.40
  assert.equal(est.productPriceConverted, 168);
  assert.equal(est.shippingCostConverted, 16);
  assert.equal(est.estimatedDutyConverted, 46);
  assert.equal(est.estimatedTaxConverted, 41.4);
  assert.equal(est.otherFeesConverted, 12);
  assert.equal(est.totalIndicativeCostConverted, 283.4);
  assert.equal(est.disclaimer, LANDED_COST_DISCLAIMER);

  // De minimis threshold above CIF waives import duty
  const waivedConfig = { ...rwConfig, deMinimisThresholdUsd: 250 };
  const waivedEst = calculateInternationalLandedCost({
    product,
    shipping,
    countryConfig: waivedConfig,
    displayCurrency: 'USD',
    currencies: TEST_CURRENCIES,
  });
  assert.equal(waivedEst.dutyRatePercent, 0);
  assert.equal(waivedEst.estimatedDutyConverted, 0);
  assert.equal(waivedEst.estimatedTaxConverted, Number((184 * 0.18).toFixed(2)));
});

test('Admin store mutations update country assumptions, categories, and run non-mutating AliExpress adapter self-test', async () => {
  const store = new InternationalImportsStore(false);

  const updatedRw = store.updateCountryConfig('RW', {
    importDutyPercent: 15,
    vatPercent: 18,
    otherFeesUsd: 15,
    deMinimisThresholdUsd: 50,
  });
  assert.ok(updatedRw);
  assert.equal(updatedRw.importDutyPercent, 15);
  assert.equal(updatedRw.otherFeesUsd, 15);
  assert.equal(updatedRw.deMinimisThresholdUsd, 50);

  const createdCat = store.createCategory({ name: 'Smart Home Sensors', aliexpressCategoryId: '200001' });
  assert.equal(createdCat.slug, 'smart-home-sensors');
  assert.equal(createdCat.isActive, true);

  const toggledCat = store.updateCategory(createdCat.id, { isActive: false });
  assert.ok(toggledCat);
  assert.equal(toggledCat.isActive, false);

  const productCountBefore = store.getProducts().length;
  const selfTest = runAliExpressAdapterSelfTest('RW');
  assert.equal(selfTest.passed, true);
  assert.equal(selfTest.signatureSampleLength, 64);

  const testResult = await store.testSupplierAdapter('sup-aliexpress', 'RW', 'admin@rwandamarkethub.rw');
  assert.equal(testResult.passed, true);
  assert.equal(testResult.log.status, 'dry_run');
  assert.equal(store.getProducts().length, productCountBefore);
});
