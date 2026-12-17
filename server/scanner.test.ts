import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
import { buildRegionalConnectors } from './connectors/regional-registry.ts';
import { extractItemsWithAdapter } from './connectors/parsers.ts';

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

test('extractItemsWithAdapter parses XML feeds (Google Shopping RSS & generic XML) safely without XXE expansion', () => {
  const xmlConn = makeConnector({
    countryCode: 'KE',
    accessMode: 'xml_feed',
    extractionConfig: { format: 'xml_feed' },
  });

  const xxeAttemptXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE foo [
  <!ENTITY secret SYSTEM "file:///etc/passwd">
]>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <item>
      <g:id>KE-XML-01</g:id>
      <g:title>Samsung Galaxy A55 5G 256GB &amp; Charger</g:title>
      <g:description><![CDATA[<b>Official</b> Kenya stock &secret;]]></g:description>
      <g:brand>Samsung</g:brand>
      <g:product_type>Smartphones</g:product_type>
      <g:price>56500 KES</g:price>
      <g:availability>in_stock</g:availability>
      <g:condition>new</g:condition>
      <g:link>https://authorized-partner.co.ke/products/a55-5g</g:link>
      <g:image_link>https://cdn.authorized-partner.co.ke/a55.jpg</g:image_link>
    </item>
  </channel>
</rss>`;

  const { adapter, items } = extractItemsWithAdapter(xmlConn, xxeAttemptXml, 'application/xml');
  assert.equal(adapter.id, 'xml_feed');
  assert.equal(items.length, 1);
  assert.equal(items[0].externalId, 'KE-XML-01');
  assert.equal(items[0].title, 'Samsung Galaxy A55 5G 256GB & Charger');
  assert.equal(items[0].price, 56500);
  assert.equal(items[0].currency, 'KES');
  assert.equal(items[0].countryCode, 'KE');
  assert.ok(!items[0].description.includes('root:x:0:0'));
});

test('merchantFeedAdapter auto-detects JSON, XML, and CSV merchant-submitted payloads', () => {
  const merchantConn = makeConnector({
    countryCode: 'TZ',
    accessMode: 'merchant_feed',
    extractionConfig: { format: 'merchant_feed' },
  });

  const xmlRes = extractItemsWithAdapter(
    merchantConn,
    `<products><product><id>TZ-1</id><title>Inverter 3kVA</title><price>950000</price><currency>TZS</currency><url>https://dar-solar.co.tz/inv-3kva</url></product></products>`,
    'text/plain',
  );
  assert.equal(xmlRes.adapter.id, 'merchant_feed');
  assert.equal(xmlRes.items.length, 1);
  assert.equal(xmlRes.items[0].currency, 'TZS');

  const jsonRes = extractItemsWithAdapter(
    merchantConn,
    JSON.stringify({
      items: [
        {
          id: 'TZ-2',
          title: 'HP EliteBook 840 G8',
          price: 1450000,
          currency: 'TZS',
          url: 'https://dar-tech.co.tz/elitebook',
        },
      ],
    }),
    'text/plain',
  );
  assert.equal(jsonRes.items.length, 1);
  assert.equal(jsonRes.items[0].externalId, 'TZ-2');

  const csvRes = extractItemsWithAdapter(
    merchantConn,
    'title,brand,category,price,currency,condition,stock,url\nTecno Camon 30,Tecno,smartphones,640000,TZS,new,9,https://dar-mobile.co.tz/camon30',
    'text/plain',
  );
  assert.equal(csvRes.items.length, 1);
  assert.equal(csvRes.items[0].price, 640000);
});

test('every East African regional connector passes authorised test-fixture verification without fabricating listings', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-scannertest-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  setRepositoryForTest(repo);

  try {
    const bootBefore = await repo.getBootstrapData();
    const initialListingCount = bootBefore.listings.length;
    const expectedRegistry = buildRegionalConnectors();
    assert.equal(bootBefore.connectors.length, expectedRegistry.length);

    // Ensure all 6 East African markets are represented
    const coveredCountries = new Set(bootBefore.connectors.map((c) => c.countryCode));
    for (const cc of ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD']) {
      assert.ok(coveredCountries.has(cc), `Expected connectors for country ${cc}`);
    }

    // Verify every single connector with authorised test data before activation
    for (const con of bootBefore.connectors) {
      assert.ok(con.compliance, `Connector ${con.id} must have an 8-point compliance audit`);
      const res = await testConnector(con.id, { useAuthorizedFixture: true, actorEmail: 'test@audit.rw' });
      assert.equal(res.testMode, 'authorized_sample_payload');
      assert.equal(res.reachable, true, `Fixture test failed for ${con.id}: ${res.message}`);
      assert.ok(res.extractedCount >= 1, `Connector ${con.id} should parse >=1 test item`);
      assert.ok(res.sampleItems[0].title.includes('DEMO'), `Test fixture for ${con.id} must be visibly marked DEMO`);
    }

    // Dry-run tests must never mutate or fabricate listings in the catalog
    const bootAfter = await repo.getBootstrapData();
    assert.equal(bootAfter.listings.length, initialListingCount);

    // Restricted / awaiting-authorisation third-party marketplaces must stay disabled and produce zero listings
    const restrictedOrAwaitingIds = [
      'con-ke-jumia',
      'con-ke-kilimall',
      'con-ke-jiji',
      'con-ug-jiji',
      'con-ug-jumia',
      'con-tz-jiji',
      'con-gurisha',
      'con-vubavuba',
      'con-carisoko',
      'con-kikuu',
    ];

    for (const id of restrictedOrAwaitingIds) {
      const con = await repo.getConnector(id);
      assert.ok(con, `Missing regional connector ${id}`);
      assert.equal(con.isEnabled, false, `${id} must remain disabled until written authorisation`);
      assert.equal(con.importedProductCount ?? 0, 0, `${id} must not have fabricated listings`);

      const liveTest = await testConnector(id);
      assert.equal(liveTest.reachable, false, `${id} live test must report unavailable without endpoint`);
      assert.equal(liveTest.extractedCount, 0);

      const scanJob = await runConnectorScan(id, 'cli');
      assert.equal(scanJob.status, 'unavailable', `${id} scan must halt cleanly at compliance gate`);
      assert.equal(scanJob.productsDiscovered, 0);
    }

    // DEMO partner feed and direct merchant portals remain healthy and visibly separated
    const partnerTest = await testConnector('con-partner-feed');
    assert.equal(partnerTest.reachable, true);
    assert.equal(partnerTest.extractedCount, 2);
    assert.ok(partnerTest.connectorName.includes('DEMO'));

    const biTest = await testConnector('con-bi-merchants');
    assert.equal(biTest.reachable, true);
    const cdTest = await testConnector('con-cd-merchants');
    assert.equal(cdTest.reachable, true);
  } finally {
    setRepositoryForTest(null);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

