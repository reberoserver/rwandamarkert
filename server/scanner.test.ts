import test from 'node:test';
import assert from 'node:assert/strict';
import type { MarketplaceConnector } from '../shared/types.ts';
import {
  computeBackoffMs,
  extractItemsFromPayload,
  runConnectorScan,
  testConnector,
} from './scanner.ts';
import { setRepositoryForTest } from './storage.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';

function makeConnector(overrides: Partial<MarketplaceConnector> = {}): MarketplaceConnector {
  return {
    id: 'con-test',
    slug: 'test-store',
    name: 'Test Kigali Store',
    baseUrl: 'https://teststore.rw',
    endpointUrl: 'https://teststore.rw/feed.json',
    countryCode: 'RW',
    accessMode: 'authorized_feed',
    status: 'paused',
    statusNote: 'Testing',
    robotsTxtRespected: true,
    scanIntervalMinutes: 60,
    maxProductsPerScan: 50,
    maxRequestsPerMinute: 10,
    autoRetry: true,
    isEnabled: true,
    authConfig: { type: 'none' },
    extractionConfig: { format: 'json_feed' },
    lastScanAt: null,
    lastSuccessAt: null,
    lastError: null,
    consecutiveFailures: 0,
    ...overrides,
  };
}

test('extractItemsFromPayload parses custom JSON feed paths and field mappings', () => {
  const connector = makeConnector({
    extractionConfig: {
      format: 'json_feed',
      itemsPath: 'data.catalog',
      idField: 'sku',
      titleField: 'label',
      priceField: 'amount',
      urlField: 'link',
      availabilityField: 'stockState',
    },
  });

  const payload = JSON.stringify({
    data: {
      catalog: [
        {
          sku: 'RW-101',
          label: 'EcoFlow River 2 256Wh Power Station',
          amount: 465000,
          currency: 'RWF',
          link: 'https://teststore.rw/items/river-2',
          stockState: 'in_stock',
        },
      ],
    },
  });

  const items = extractItemsFromPayload(connector, payload, 'application/json');
  assert.equal(items.length, 1);
  assert.equal(items[0].externalId, 'RW-101');
  assert.equal(items[0].price, 465000);
  assert.equal(items[0].currency, 'RWF');
});

test('extractItemsFromPayload parses Shopify, WooCommerce Store API, JSON-LD HTML, and CSV', () => {
  const shopify = makeConnector({ extractionConfig: { format: 'shopify_json' } });
  const shopifyItems = extractItemsFromPayload(
    shopify,
    JSON.stringify({
      products: [
        {
          id: 901,
          title: 'Kigali Roast Ground Coffee 500g',
          vendor: 'Kivu Coffee',
          product_type: 'groceries',
          handle: 'kigali-roast-500g',
          variants: [{ price: '16500', available: true }],
          images: [{ src: 'https://cdn.teststore.rw/coffee.jpg' }],
        },
      ],
    }),
    'application/json',
  );
  assert.equal(shopifyItems.length, 1);
  assert.equal(shopifyItems[0].productUrl, 'https://teststore.rw/products/kigali-roast-500g');

  const woo = makeConnector({ extractionConfig: { format: 'woocommerce_store' } });
  const wooItems = extractItemsFromPayload(
    woo,
    JSON.stringify([
      {
        id: 55,
        name: 'Apple MacBook Air M3 16GB 512GB',
        permalink: 'https://teststore.rw/product/m3-air',
        is_in_stock: true,
        prices: { price: '155000', currency_minor_unit: 2, currency_code: 'USD' },
      },
    ]),
    'application/json',
  );
  assert.equal(wooItems.length, 1);
  assert.equal(wooItems[0].price, 1550);
  assert.equal(wooItems[0].currency, 'USD');

  const ld = makeConnector({ extractionConfig: { format: 'json_ld' } });
  const html = `
    <html><head>
      <script type="application/ld+json">
      {
        "@type": "Product",
        "name": "Logitech MX Master 3S",
        "sku": "MX-3S",
        "brand": { "name": "Logitech" },
        "offers": {
          "price": 145000,
          "priceCurrency": "RWF",
          "availability": "https://schema.org/InStock",
          "url": "https://teststore.rw/mx3s"
        }
      }
      </script>
    </head></html>
  `;
  const ldItems = extractItemsFromPayload(ld, html, 'text/html');
  assert.equal(ldItems.length, 1);
  assert.equal(ldItems[0].brand, 'Logitech');
  assert.equal(ldItems[0].price, 145000);

  const csvConn = makeConnector({ extractionConfig: { format: 'csv_url' } });
  const csvItems = extractItemsFromPayload(
    csvConn,
    'title,brand,category,price,currency,condition,stock,url\nSony WH-1000XM5,Sony,electronics,480000,RWF,new,4,https://teststore.rw/xm5',
    'text/csv',
  );
  assert.equal(csvItems.length, 1);
  assert.equal(csvItems[0].price, 480000);
});

test('computeBackoffMs applies capped exponential backoff', () => {
  assert.equal(computeBackoffMs(1, 15_000, 60_000), 15_000);
  assert.equal(computeBackoffMs(2, 15_000, 60_000), 30_000);
  assert.equal(computeBackoffMs(3, 15_000, 60_000), 60_000);
  assert.equal(computeBackoffMs(5, 15_000, 60_000), 60_000);
});

test('testConnector dry-run and runConnectorScan behave truthfully for active and unavailable sources', async () => {
  const repo = new DevPreviewRepository();
  setRepositoryForTest(repo);

  try {
    const okTest = await testConnector('con-partner-feed');
    assert.equal(okTest.reachable, true);
    assert.equal(okTest.healthStatus, 'active');
    assert.equal(okTest.extractedCount, 2);

    const kikuuTest = await testConnector('con-kikuu');
    assert.equal(kikuuTest.reachable, false);
    assert.equal(kikuuTest.healthStatus, 'unavailable');
    assert.equal(kikuuTest.extractedCount, 0);

    const kikuuJob = await runConnectorScan('con-kikuu', 'cli');
    assert.equal(kikuuJob.status, 'unavailable');
    assert.equal(kikuuJob.productsDiscovered, 0);
  } finally {
    setRepositoryForTest(null);
  }
});
