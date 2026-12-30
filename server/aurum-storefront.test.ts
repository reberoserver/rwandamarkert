import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchAliExpressAffiliateCategories,
  fetchAliExpressProductDetail,
  parseAliExpressShippingResponse,
  queryAliExpressProductShipping,
  searchAliExpressAffiliateProducts,
} from './imports/aliexpress-adapter.ts';

const product = {
  product_id: '1005001234567',
  product_title: 'Aurum test lamp',
  product_detail_url: 'https://www.aliexpress.com/item/1005001234567.html',
  promotion_link: 'https://s.click.aliexpress.com/e/aurumtest',
  product_main_image_url: 'https://ae01.alicdn.com/kf/test-image.jpg',
  target_sale_price: '12.50',
  target_sale_price_currency: 'USD',
  sku_info_list: [{ sku_id: '1005001234567001', sku_property: 'Standard', sku_sale_price: '12.50' }],
};

function mockResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

test('Aurum fetches official categories without exposing credentials', async () => {
  const original = { key: process.env.ALIEXPRESS_APP_KEY, secret: process.env.ALIEXPRESS_APP_SECRET, tracking: process.env.ALIEXPRESS_TRACKING_ID };
  process.env.ALIEXPRESS_APP_KEY = 'test-key'; process.env.ALIEXPRESS_APP_SECRET = 'test-secret'; process.env.ALIEXPRESS_TRACKING_ID = 'default';
  try {
    const result = await fetchAliExpressAffiliateCategories(async () => mockResponse({
      aliexpress_affiliate_category_get_response: { resp_result: { result: { categories: { category: [{ category_id: '1001', category_name: 'Home' }] } } } },
    }) as never);
    assert.equal(result.ok, true);
    assert.deepEqual(result.categories.map((c) => c.categoryName), ['Home']);
  } finally {
    if (original.key === undefined) delete process.env.ALIEXPRESS_APP_KEY; else process.env.ALIEXPRESS_APP_KEY = original.key;
    if (original.secret === undefined) delete process.env.ALIEXPRESS_APP_SECRET; else process.env.ALIEXPRESS_APP_SECRET = original.secret;
    if (original.tracking === undefined) delete process.env.ALIEXPRESS_TRACKING_ID; else process.env.ALIEXPRESS_TRACKING_ID = original.tracking;
  }
});

test('Aurum product query uses tracking id aurum and returns only affiliate-linked products', async () => {
  const original = { key: process.env.ALIEXPRESS_APP_KEY, secret: process.env.ALIEXPRESS_APP_SECRET, tracking: process.env.ALIEXPRESS_TRACKING_ID };
  process.env.ALIEXPRESS_APP_KEY = 'test-key'; process.env.ALIEXPRESS_APP_SECRET = 'test-secret'; process.env.ALIEXPRESS_TRACKING_ID = 'default';
  let params = new URLSearchParams();
  try {
    const result = await searchAliExpressAffiliateProducts({ keywords: 'lamp', minSalePrice: 5, maxSalePrice: 25, deliveryDays: 7, sort: 'SALE_PRICE_ASC', fetchImpl: (async (_url: string, init?: { body?: string | URLSearchParams }) => {
      params = new URLSearchParams(String(init?.body ?? ''));
      return mockResponse({ aliexpress_affiliate_product_query_response: { resp_result: { result: { products: { product: [product] }, total_record_count: 1 } } } });
    }) as never });
    assert.equal(params.get('tracking_id'), 'aurum');
    assert.equal(params.get('keywords'), 'lamp');
    assert.equal(params.get('min_sale_price'), '500');
    assert.equal(params.get('max_sale_price'), '2500');
    assert.equal(params.get('delivery_days'), '7');
    assert.equal(params.get('sort'), 'SALE_PRICE_ASC');
    assert.equal(result.ok, true);
    assert.equal(result.products.length, 1);
    assert.equal(result.products[0].affiliateUrl, product.promotion_link);
  } finally {
    if (original.key === undefined) delete process.env.ALIEXPRESS_APP_KEY; else process.env.ALIEXPRESS_APP_KEY = original.key;
    if (original.secret === undefined) delete process.env.ALIEXPRESS_APP_SECRET; else process.env.ALIEXPRESS_APP_SECRET = original.secret;
    if (original.tracking === undefined) delete process.env.ALIEXPRESS_TRACKING_ID; else process.env.ALIEXPRESS_TRACKING_ID = original.tracking;
  }
});

test('Aurum product detail uses its tracking id', async () => {
  const original = { key: process.env.ALIEXPRESS_APP_KEY, secret: process.env.ALIEXPRESS_APP_SECRET, tracking: process.env.ALIEXPRESS_TRACKING_ID };
  process.env.ALIEXPRESS_APP_KEY = 'test-key'; process.env.ALIEXPRESS_APP_SECRET = 'test-secret'; process.env.ALIEXPRESS_TRACKING_ID = 'default';
  let params = new URLSearchParams();
  try {
    const result = await fetchAliExpressProductDetail({ productIds: [product.product_id], trackingId: 'aurum', fetchImpl: (async (_url: string, init?: { body?: string | URLSearchParams }) => {
      params = new URLSearchParams(String(init?.body ?? ''));
      return mockResponse({ aliexpress_affiliate_productdetail_get_response: { resp_result: { result: { products: { product: [product] } } } } });
    }) as never });
    assert.equal(params.get('tracking_id'), 'aurum');
    assert.equal(result.products[0].externalProductId, product.product_id);
  } finally {
    if (original.key === undefined) delete process.env.ALIEXPRESS_APP_KEY; else process.env.ALIEXPRESS_APP_KEY = original.key;
    if (original.secret === undefined) delete process.env.ALIEXPRESS_APP_SECRET; else process.env.ALIEXPRESS_APP_SECRET = original.secret;
    if (original.tracking === undefined) delete process.env.ALIEXPRESS_TRACKING_ID; else process.env.ALIEXPRESS_TRACKING_ID = original.tracking;
  }
});

test('shipping request includes required price, SKU, and tax inputs and unavailable shipping stays unverified', async () => {
  const original = { key: process.env.ALIEXPRESS_APP_KEY, secret: process.env.ALIEXPRESS_APP_SECRET, tracking: process.env.ALIEXPRESS_TRACKING_ID };
  process.env.ALIEXPRESS_APP_KEY = 'test-key'; process.env.ALIEXPRESS_APP_SECRET = 'test-secret'; process.env.ALIEXPRESS_TRACKING_ID = 'default';
  let params = new URLSearchParams();
  try {
    const result = await queryAliExpressProductShipping({ productId: product.product_id, targetSalePrice: 12.5, destinationCountry: 'RW', skuId: '1005001234567001', fetchImpl: (async (_url: string, init?: { body?: string | URLSearchParams }) => {
      params = new URLSearchParams(String(init?.body ?? ''));
      return mockResponse({ error_response: { code: '403', msg: 'permission denied' } }, 403);
    }) as never });
    assert.equal(params.get('target_sale_price'), '12.5');
    assert.equal(params.get('sku_id'), '1005001234567001');
    assert.equal(params.get('tax_rate'), '0');
    assert.equal(result.shippingApiStatus, 'method_unavailable');
    assert.equal(result.shippingOption.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
    assert.equal(result.shippingOption.shippingVerified, false);
    assert.equal(result.shippingOption.freeShippingEligible, false);
  } finally {
    if (original.key === undefined) delete process.env.ALIEXPRESS_APP_KEY; else process.env.ALIEXPRESS_APP_KEY = original.key;
    if (original.secret === undefined) delete process.env.ALIEXPRESS_APP_SECRET; else process.env.ALIEXPRESS_APP_SECRET = original.secret;
    if (original.tracking === undefined) delete process.env.ALIEXPRESS_TRACKING_ID; else process.env.ALIEXPRESS_TRACKING_ID = original.tracking;
  }
});

test('missing shipping price does not call AliExpress and remains unverified', async () => {
  let called = false;
  const result = await queryAliExpressProductShipping({ productId: product.product_id, targetSalePrice: 0, fetchImpl: (async () => { called = true; return mockResponse({}); }) as never });
  assert.equal(called, false);
  assert.equal(result.shippingOption.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
});


test('missing product SKU does not call AliExpress and remains unverified', async () => {
  let called = false;
  const result = await queryAliExpressProductShipping({ productId: product.product_id, targetSalePrice: 12.5, fetchImpl: (async () => { called = true; return mockResponse({}); }) as never });
  assert.equal(called, false);
  assert.equal(result.shippingOption.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
  assert.equal(result.shippingOption.freeShippingEligible, false);
});
test('only an explicit empty shipping-method list verifies that Rwanda shipping is unavailable', () => {
  const noMethods = parseAliExpressShippingResponse({
    aliexpress_affiliate_product_shipping_get_response: {
      resp_result: { result: { ship_to_country: 'RW', ae_freight_Result_list: [] } },
    },
  }, 'RW');
  assert.equal(noMethods.shippingVerified, true);
  assert.equal(noMethods.rwandaShippingStatus, 'SHIPPING_UNAVAILABLE');
  assert.equal(noMethods.freeShippingEligible, false);

  const malformed = parseAliExpressShippingResponse({
    aliexpress_affiliate_product_shipping_get_response: { resp_result: { result: { ship_to_country: 'RW' } } },
  }, 'RW');
  assert.equal(malformed.shippingVerified, false);
  assert.equal(malformed.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
});
