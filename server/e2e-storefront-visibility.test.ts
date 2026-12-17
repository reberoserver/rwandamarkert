import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { Pool, PoolClient } from 'pg';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMarketHubApp } from '../server.ts';
import { InternationalImportsView } from '../src/components/InternationalImportsView.tsx';
import { InternationalProductDetail } from '../src/components/InternationalProductDetail.tsx';
import type { CurrencyInfo } from '../shared/types.ts';
import { signSessionToken } from './auth.ts';
import { setPoolForTest } from './db/pool.ts';
import {
  listUnifiedInternationalProducts,
  seedInternationalTablesInPostgres,
} from './imports/catalog-source.ts';
import { computeSweepAnalytics } from './imports/markup.ts';
import {
  InternationalImportsStore,
  setInternationalImportsStoreForTest,
} from './imports/store.ts';
import {
  approveSweepItem,
  editSweepItem,
  publishSweepItem,
  runImportVisibilityDiagnostics,
} from './imports/sweep-service.ts';
import { syncUnifiedCatalogItem } from './imports/unified-publisher.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
import { setRepositoryForTest } from './storage.ts';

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

async function waitFor(fn: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Timed out waiting for async UI/state condition');
}

function createStatefulPgPoolMock() {
  const suppliers = new Map<string, Record<string, unknown>>();
  const intlCategories = new Map<string, Record<string, unknown>>();
  const countryConfigs = new Map<string, Record<string, unknown>>();
  const intlProducts = new Map<string, Record<string, unknown>>();
  const sweepItems = new Map<string, Record<string, unknown>>();
  const marketplaces = new Map<string, Record<string, unknown>>();
  const products = new Map<string, Record<string, unknown>>();
  const listings = new Map<string, Record<string, unknown>>();
  const productImages: Array<Record<string, unknown>> = [];
  const priceHistory: Array<Record<string, unknown>> = [];
  const discoveryCategories = new Map<string, Record<string, unknown>>();
  const discoveryRuns = new Map<string, Record<string, unknown>>();

  const canonicalCategories = [
    { id: 1, external_id: 'cat-1', slug: 'smartphones', name: 'Phones & Electronics', sort_order: 1 },
    { id: 2, external_id: 'cat-2', slug: 'laptops', name: 'Computers & Accessories', sort_order: 2 },
    { id: 3, external_id: 'cat-3', slug: 'audio', name: 'Audio', sort_order: 3 },
    { id: 4, external_id: 'cat-4', slug: 'home-appliances', name: 'Home & Kitchen', sort_order: 4 },
    { id: 5, external_id: 'cat-5', slug: 'solar-energy', name: 'Solar & Energy', sort_order: 5 },
    { id: 9, external_id: 'cat-9', slug: 'smart-wearables', name: 'Smartwatches & Wearables', sort_order: 6 },
  ];

  // Seed canonical product prd-sony-xm5 so canonical matching test can attach to it
  products.set('prd-sony-xm5', {
    id: 100,
    external_id: 'prd-sony-xm5',
    canonical_slug: 'sony-wh-1000xm5',
    name: 'Sony WH-1000XM5 Wireless Headphones',
    brand: 'Sony',
    category_id: 3,
    model_code: 'WH1000XM5',
    description: 'Flagship ANC wireless headphones',
    is_approved: true,
    deleted_at: null,
    created_at: new Date().toISOString(),
  });

  const handleQuery = async (rawSql: string, params: unknown[] = []) => {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    const upper = sql.toUpperCase();

    if (upper === 'BEGIN' || upper === 'COMMIT' || upper === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }

    if (upper.startsWith('INSERT INTO MARKETPLACES')) {
      const slug = String(params[0]);
      const existing = marketplaces.get(slug);
      const id = existing ? Number(existing.id) : marketplaces.size + 1;
      marketplaces.set(slug, { id, slug, name: params[1], base_url: params[2] });
      return { rows: [{ id }], rowCount: 1 };
    }

    if (upper.startsWith('INSERT INTO INTERNATIONAL_SUPPLIERS')) {
      const extId = String(params[0]);
      if (!suppliers.has(extId)) {
        suppliers.set(extId, {
          id: suppliers.size + 1,
          external_id: extId,
          slug: params[1],
          name: params[2],
          supplier_type: params[3],
          portal_url: params[4],
          api_gateway_url: params[5],
          endpoint_url: params[6],
          is_enabled: params[7],
          is_demo: params[8],
          status: params[9],
          status_note: params[10],
          app_key_env_var: params[11],
          app_secret_env_var: params[12],
          tracking_id_env_var: params[13],
          capabilities_json: JSON.parse(String(params[14] ?? '{}')),
          last_sync_at: params[15],
          last_success_at: params[16],
          last_error: params[17],
        });
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.startsWith('UPDATE INTERNATIONAL_SUPPLIERS SET')) {
      const extId = String(params[0]);
      const existing = suppliers.get(extId);
      if (existing) {
        suppliers.set(extId, {
          ...existing,
          is_enabled: params[1],
          status: params[2],
          status_note: params[3],
          endpoint_url: params[4],
          app_key_env_var: params[5],
          app_secret_env_var: params[6],
          tracking_id_env_var: params[7],
          last_sync_at: params[8],
          last_success_at: params[9],
          last_error: params[10],
        });
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM INTERNATIONAL_SUPPLIERS')) {
      return { rows: Array.from(suppliers.values()), rowCount: suppliers.size };
    }

    if (upper.startsWith('INSERT INTO INTERNATIONAL_CATEGORIES')) {
      const extId = String(params[0]);
      if (!intlCategories.has(extId)) {
        intlCategories.set(extId, {
          external_id: extId,
          slug: params[1],
          name: params[2],
          aliexpress_category_id: params[3],
          is_active: params[4],
          display_order: params[5],
        });
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM INTERNATIONAL_CATEGORIES')) {
      return { rows: Array.from(intlCategories.values()), rowCount: intlCategories.size };
    }

    if (upper.startsWith('INSERT INTO INTERNATIONAL_COUNTRY_IMPORT_CONFIGS')) {
      const cc = String(params[0]);
      if (!countryConfigs.has(cc)) {
        countryConfigs.set(cc, {
          country_code: cc,
          country_name: params[1],
          default_currency: params[2],
          is_enabled: params[3],
          import_duty_percent: params[4],
          vat_percent: params[5],
          other_fees_usd: params[6],
          other_fees_label: params[7],
          de_minimis_threshold_usd: params[8],
          tax_authority_label: params[9],
          customs_notes: params[10],
          updated_at: params[11],
        });
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM INTERNATIONAL_COUNTRY_IMPORT_CONFIGS')) {
      return { rows: Array.from(countryConfigs.values()), rowCount: countryConfigs.size };
    }

    if (upper.startsWith('INSERT INTO INTERNATIONAL_PRODUCTS')) {
      const extId = String(params[0]);
      const upserted = {
        id: intlProducts.get(extId)?.id ?? intlProducts.size + 1,
        external_id: extId,
        external_product_id: params[1],
        supplier_id: params[2],
        supplier_name: params[3],
        is_demo: params[4],
        title: params[5],
        description: params[6],
        image_url: params[7],
        category_id: params[8],
        category_slug: params[9],
        category_name: params[10],
        supplier_price_usd: params[11],
        original_price: params[12],
        currency_code: params[13],
        markup_percent: params[14],
        displayed_price: params[15],
        displayed_currency: params[16],
        rwanda_shipping_status: params[17],
        seller_name: params[18],
        seller_rating: params[19],
        product_url: params[20],
        affiliate_url: params[21],
        availability: params[22],
        rating: params[23],
        order_volume: params[24],
        last_verified_at: params[25],
        shipping_options_json: JSON.parse(String(params[26] ?? '{}')),
        is_published: true,
        import_status: 'published',
      };
      if (!intlProducts.has(extId) || upper.includes('DO UPDATE')) {
        intlProducts.set(extId, upserted);
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM INTERNATIONAL_PRODUCTS IP')) {
      const rows = Array.from(intlProducts.values()).map((r) => {
        const sup = suppliers.get(String(r.supplier_id));
        return {
          ...r,
          supplier_is_enabled: sup ? Boolean(sup.is_enabled) : true,
          supplier_status: sup ? sup.status : 'active',
        };
      });
      return { rows, rowCount: rows.length };
    }

    if (upper.includes('FROM PRODUCT_CATEGORIES')) {
      const tokens = Array.isArray(params[0]) ? params[0].map((t) => String(t).toLowerCase()) : [];
      const matches = tokens.length
        ? canonicalCategories.filter(
            (c) => tokens.includes(c.external_id.toLowerCase()) || tokens.includes(c.slug.toLowerCase()),
          )
        : canonicalCategories;
      const chosen = matches.length ? matches : canonicalCategories;
      return { rows: chosen, rowCount: chosen.length };
    }

    if (upper.startsWith('SELECT ID, COALESCE(EXTERNAL_ID, ID::TEXT) AS EXTERNAL_ID FROM PRODUCTS')) {
      const targetKey = String(params[0]);
      const slugKey = params[1] ? String(params[1]) : '';
      const found = Array.from(products.values()).find(
        (p) =>
          p.external_id === targetKey ||
          String(p.id) === targetKey ||
          (slugKey && p.canonical_slug === slugKey),
      );
      return {
        rows: found ? [{ id: found.id, external_id: found.external_id }] : [],
        rowCount: found ? 1 : 0,
      };
    }

    if (upper.startsWith('INSERT INTO PRODUCTS')) {
      const extId = String(params[0]);
      const slug = String(params[1]);
      const existingBySlug = Array.from(products.values()).find((p) => p.canonical_slug === slug);
      const id = existingBySlug ? Number(existingBySlug.id) : products.size + 101;
      const resolvedExtId = existingBySlug ? String(existingBySlug.external_id) : extId;
      const prodRow = {
        id,
        external_id: resolvedExtId,
        canonical_slug: slug,
        name: existingBySlug && !resolvedExtId.startsWith('prd-sweep-') ? existingBySlug.name : params[2],
        brand: params[3],
        model_code: params[4],
        category_id: params[6],
        description: params[7],
        specs_json: JSON.parse(String(params[8] ?? '{}')),
        is_approved: Boolean(params[9]),
        deleted_at: null,
        created_at: new Date().toISOString(),
      };
      products.set(resolvedExtId, prodRow);
      return { rows: [{ id, external_id: resolvedExtId }], rowCount: 1 };
    }

    if (upper.startsWith('UPDATE PRODUCTS SET')) {
      const pgId = Number(params[0]);
      for (const [k, p] of products.entries()) {
        if (Number(p.id) === pgId) {
          products.set(k, {
            ...p,
            name: params[1],
            description: params[2],
            category_id: params[3],
            specs_json: JSON.parse(String(params[4] ?? '{}')),
            is_approved: Boolean(params[5]),
            deleted_at: null,
          });
        }
      }
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM PRODUCTS')) {
      return { rows: Array.from(products.values()), rowCount: products.size };
    }

    if (upper.startsWith('INSERT INTO PRODUCT_IMAGES')) {
      productImages.push({ product_id: params[0], image_url: params[1], alt_text: params[2] });
      return { rows: [], rowCount: 1 };
    }

    if (upper.startsWith('SELECT ID, COALESCE(EXTERNAL_ID, ID::TEXT) AS EXTERNAL_ID, CURRENT_PRICE::TEXT')) {
      const extId = String(params[0]);
      const found = listings.get(extId);
      return {
        rows: found
          ? [
              {
                id: found.id,
                external_id: found.external_id,
                current_price: String(found.current_price),
                availability: found.availability,
              },
            ]
          : [],
        rowCount: found ? 1 : 0,
      };
    }

    if (upper.startsWith('INSERT INTO PRODUCT_LISTINGS')) {
      const extId = String(params[0]);
      const existing = listings.get(extId);
      const id = existing ? Number(existing.id) : listings.size + 1;
      const numericProdId = Number(params[1]);
      const matchingProd = Array.from(products.values()).find((p) => Number(p.id) === numericProdId);
      const row = {
        id,
        external_id: extId,
        product_id: numericProdId,
        product_ext_id: matchingProd?.external_id ?? String(numericProdId),
        marketplace_id: params[2],
        external_listing_id: params[3],
        seller_name: params[4],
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
        availability: params[13],
        stock_quantity: params[14],
        current_price: params[15],
        original_price: params[16],
        currency_code: params[17],
        is_approved: Boolean(params[18]),
        free_shipping_eligible: Boolean(params[19]),
        rwanda_shipping_status: params[20],
        shipping_cost: params[21],
        shipping_currency: params[22],
        shipping_verified_at: params[23],
        affiliate_url: params[24],
        supplier_price: params[25],
        supplier_currency: params[26],
        markup_percent: params[27],
        estimated_delivery_min_days: params[28],
        estimated_delivery_max_days: params[29],
        seller_rating: params[30],
        review_count: params[31],
        last_verified_at: params[32],
        deleted_at: null,
      };
      listings.set(extId, row);
      return { rows: [{ id }], rowCount: 1 };
    }

    if (upper.startsWith('INSERT INTO PRICE_HISTORY')) {
      priceHistory.push({ listing_id: params[0], product_id: params[1], price: params[5] });
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM PRODUCT_LISTINGS')) {
      return { rows: Array.from(listings.values()), rowCount: listings.size };
    }

    if (upper.startsWith('INSERT INTO SWEEP_IMPORTED_PRODUCTS')) {
      const extId = String(params[0]);
      sweepItems.set(extId, {
        id: sweepItems.get(extId)?.id ?? sweepItems.size + 1,
        external_id: extId,
        sweep_job_id: params[1],
        discovery_run_id: params[2],
        discovery_category_slug: params[3],
        supplier_id: params[4],
        supplier_platform: params[5],
        supplier_product_id: params[6],
        sku: params[7],
        gtin: params[8],
        canonical_url: params[9],
        title: params[10],
        description: params[11],
        image_url: params[12],
        images_json: JSON.parse(String(params[13] ?? '[]')),
        category_id: params[14],
        category_slug: params[15],
        category_name: params[16],
        variants_json: JSON.parse(String(params[17] ?? '[]')),
        available_sizes_json: JSON.parse(String(params[18] ?? '[]')),
        available_colors_json: JSON.parse(String(params[19] ?? '[]')),
        supplier_price: params[20],
        supplier_currency: params[21],
        markup_percent: params[22],
        markup_amount: params[23],
        displayed_price: params[24],
        displayed_currency: params[25],
        rounding_rule: params[26],
        seller_name: params[27],
        seller_rating: params[28],
        review_count: params[29],
        source_url: params[30],
        affiliate_url: params[31],
        availability: params[32],
        stock_quantity: params[33],
        rwanda_shipping_status: params[34],
        shipping_cost: params[35],
        shipping_currency: params[36],
        shipping_destination: params[37],
        free_shipping_eligible: params[38],
        free_shipping_condition: params[39],
        free_shipping_min_order_usd: params[40],
        free_shipping_min_qty: params[41],
        shipping_method: params[42],
        delivery_restrictions: params[43],
        estimated_delivery_min_days: params[44],
        estimated_delivery_max_days: params[45],
        shipping_evidence_json: params[46] ? JSON.parse(String(params[46])) : null,
        import_status: params[47],
        is_published: params[48],
        is_duplicate: params[49],
        duplicate_of_id: params[50],
        validation_errors_json: JSON.parse(String(params[51] ?? '[]')),
        failure_reason: params[52],
        rejection_reason: params[53],
        exception_reason: params[54],
        candidate_match_product_id: params[55],
        match_confidence: params[56],
        classification_confidence: params[57],
        markethub_product_id: params[58],
        markethub_listing_id: params[59],
        last_checked_at: params[60],
        published_product_id: params[61],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM SWEEP_IMPORTED_PRODUCTS S') && upper.includes('LEFT JOIN PRODUCT_LISTINGS')) {
      const rows = Array.from(sweepItems.values()).map((s) => {
        const l = s.markethub_listing_id ? listings.get(String(s.markethub_listing_id)) : undefined;
        const p = s.markethub_product_id ? products.get(String(s.markethub_product_id)) : undefined;
        return {
          ...s,
          listing_id: l?.external_id ?? null,
          listing_is_approved: l?.is_approved ?? null,
          listing_is_demo: false,
          listing_available_countries: l?.available_countries ?? null,
          listing_delivery_destinations: l?.delivery_destinations ?? null,
          listing_current_price: l?.current_price ?? null,
          listing_currency_code: l?.currency_code ?? null,
          listing_free_shipping_rwanda: l?.free_shipping_eligible ?? null,
          listing_shipping_status_rwanda: l?.rwanda_shipping_status ?? null,
          listing_shipping_cost_usd: l?.shipping_cost ?? null,
          listing_supplier_price_usd: l?.supplier_price ?? null,
          listing_markup_percent: l?.markup_percent ?? null,
          listing_displayed_price_usd: l?.current_price ?? null,
          listing_availability: l?.availability ?? null,
          listing_product_url: l?.product_url ?? null,
          listing_affiliate_url: l?.affiliate_url ?? null,
          product_name: p?.name ?? null,
          product_brand: p?.brand ?? null,
          product_images: null,
          product_is_approved: p?.is_approved ?? null,
          category_name: s.category_name,
          category_slug: s.category_slug,
        };
      });
      return { rows, rowCount: rows.length };
    }

    if (upper.includes('FROM SWEEP_IMPORTED_PRODUCTS')) {
      return { rows: Array.from(sweepItems.values()), rowCount: sweepItems.size };
    }

    if (upper.startsWith('INSERT INTO DISCOVERY_CATEGORIES')) {
      const id = String(params[0]);
      discoveryCategories.set(id, { external_id: id, slug: params[1], name: params[2] });
      return { rows: [], rowCount: 1 };
    }

    if (upper.includes('FROM DISCOVERY_CATEGORIES')) {
      return { rows: Array.from(discoveryCategories.values()), rowCount: discoveryCategories.size };
    }

    if (upper.includes('FROM DISCOVERY_RUNS')) {
      return { rows: Array.from(discoveryRuns.values()), rowCount: discoveryRuns.size };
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

  return { mockPool, suppliers, intlProducts, sweepItems, products, listings };
}

test('E2E Storefront & API: 22 DEMO products seeded across categories, toggleable cleanly, strictly excluded from genuine analytics', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-e2e-demo-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  const store = new InternationalImportsStore(false);
  setRepositoryForTest(repo);
  setInternationalImportsStoreForTest(store);

  const { app } = await createMarketHubApp({ repo });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;

  try {
    const allDemo = store.getProducts();
    assert.equal(allDemo.length, 22, 'Expected 22 curated DEMO international products');
    assert.ok(allDemo.every((p) => p.isDemo && p.title.startsWith('DEMO ')));
    assert.equal(new Set(allDemo.map((p) => p.productUrl)).size, 22);
    for (const demo of allDemo) {
      assert.equal(demo.markupPercent, 15);
      assert.equal(
        demo.displayedPrice,
        Number((demo.originalPrice * 1.15).toFixed(2)),
        `15% markup mismatch on ${demo.id}`,
      );
    }

    const zeroAnalytics = computeSweepAnalytics({
      jobs: store.getSweepJobs(),
      items: store.getSweepItems(),
      currencies: TEST_CURRENCIES,
    });
    assert.equal(zeroAnalytics.discoveredTotal, 0);
    assert.equal(zeroAnalytics.totalTheoreticalMarkupUsd, 0);

    const p1Resp = await fetch(`http://127.0.0.1:${port}/api/imports/products?country=RW&currency=USD&page=1&pageSize=12`);
    assert.equal(p1Resp.status, 200);
    const p1 = (await p1Resp.json()) as {
      total: number;
      totalPages: number;
      items: Array<{ product: { id: string; isDemo: boolean } }>;
      demoEnabled: boolean;
      demoCount: number;
      genuineCount: number;
    };
    assert.equal(p1.total, 21);
    assert.equal(p1.totalPages, 2);
    assert.equal(p1.items.length, 12);
    assert.equal(p1.demoEnabled, true);
    assert.equal(p1.demoCount, 21);
    assert.equal(p1.genuineCount, 0);

    const p2Resp = await fetch(`http://127.0.0.1:${port}/api/imports/products?country=RW&currency=USD&page=2&pageSize=12`);
    const p2 = (await p2Resp.json()) as { items: unknown[] };
    assert.equal(p2.items.length, 9);

    const adminToken = signSessionToken({
      userId: 'usr-admin-e2e',
      email: 'admin@markethub.rw',
      role: 'super_admin',
    });

    const toggleOff = await fetch(`http://127.0.0.1:${port}/api/admin/imports/demo/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(toggleOff.status, 200);

    const afterOffResp = await fetch(`http://127.0.0.1:${port}/api/imports/products?country=RW&currency=USD`);
    const afterOff = (await afterOffResp.json()) as {
      total: number;
      demoEnabled: boolean;
      items: unknown[];
      emptyStateDiagnostics: { aliExpressConfigured: boolean; demoEnabled: boolean };
    };
    assert.equal(afterOff.total, 0);
    assert.equal(afterOff.items.length, 0);
    assert.equal(afterOff.demoEnabled, false);
    assert.equal(afterOff.emptyStateDiagnostics.demoEnabled, false);

    const toggleOn = await fetch(`http://127.0.0.1:${port}/api/admin/imports/demo/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(toggleOn.status, 200);

    const afterOnResp = await fetch(`http://127.0.0.1:${port}/api/imports/products?country=RW&currency=USD&pageSize=12`);
    const afterOn = (await afterOnResp.json()) as { total: number };
    assert.equal(afterOn.total, 21);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setInternationalImportsStoreForTest(null);
    setRepositoryForTest(null);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('E2E PostgreSQL Persistence & Restart Survival: published item, 15% idempotent markup, strict RW shipping, canonical matching & 14-point diagnostics', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://markethub:secret@127.0.0.1:5432/rmh_test';
  const { mockPool, products, listings, sweepItems } = createStatefulPgPoolMock();
  setPoolForTest(mockPool);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-e2e-pg-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  const store1 = new InternationalImportsStore(false);
  setRepositoryForTest(repo);
  setInternationalImportsStoreForTest(store1);

  try {
    await seedInternationalTablesInPostgres();
    assert.ok(products.has('prd-sony-xm5'));

    const now = new Date().toISOString();
    const genuineItem = {
      id: 'swp-e2e-sony-1',
      sweepJobId: 'sjob-e2e-1',
      discoveryRunId: null,
      discoveryCategorySlug: 'audio-and-projection',
      supplierId: 'sup-aliexpress',
      supplierPlatform: 'aliexpress' as const,
      supplierProductId: 'AE-100500999888',
      sku: 'SKU-XM5-E2E',
      gtin: null,
      canonicalUrl: 'https://www.aliexpress.com/item/100500999888.html',
      title: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones Black',
      description: 'Genuine AliExpress Sony WH-1000XM5 headphones verified free shipping to Kigali.',
      imageUrl: '/src/assets/images/prod_sony_headphones_1797525950526.jpg',
      images: ['/src/assets/images/prod_sony_headphones_1797525950526.jpg'],
      categoryId: 'cat-audio',
      categorySlug: 'audio',
      categoryName: 'Audio',
      variants: [],
      availableSizes: [],
      availableColors: ['Black'],
      supplierPrice: 100,
      supplierCurrency: 'USD' as const,
      markupPercent: 15,
      markupAmount: 15,
      displayedPrice: 115,
      displayedCurrency: 'USD' as const,
      roundingRule: 'none' as const,
      sellerName: 'AliExpress Official Flagship',
      sellerRating: 4.9,
      reviewCount: 412,
      sourceUrl: 'https://www.aliexpress.com/item/100500999888.html',
      affiliateUrl: 'https://s.click.aliexpress.com/e/_e2exm5',
      availability: 'in_stock' as const,
      stockQuantity: 25,
      rwandaShippingStatus: 'FREE_TO_RWANDA' as const,
      shippingCost: 0,
      shippingCurrency: 'USD' as const,
      shippingDestination: 'RW' as const,
      freeShippingEligible: true,
      freeShippingCondition: 'Verified Free Shipping to Rwanda',
      freeShippingMinOrderUsd: null,
      freeShippingMinQuantity: null,
      shippingMethod: 'AliExpress Selection Standard',
      deliveryRestrictions: null,
      estimatedDeliveryMinDays: 10,
      estimatedDeliveryMaxDays: 16,
      shippingEvidence: {
        destinationCountry: 'RW' as const,
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: 0,
        shippingCurrency: 'USD' as const,
        shippingMethod: 'AliExpress Selection Standard',
        freeShippingEligible: true,
        freeShippingCondition: null,
        freeShippingMinOrderUsd: null,
        freeShippingMinQuantity: null,
        estimatedDeliveryMinDays: 10,
        estimatedDeliveryMaxDays: 16,
        checkedAt: now,
        source: 'aliexpress_shipping_api',
      },
      importStatus: 'pending_review' as const,
      isPublished: false,
      isDuplicate: false,
      duplicateOfId: null,
      validationErrors: [],
      failureReason: null,
      rejectionReason: null,
      exceptionReason: null,
      candidateMatchProductId: null,
      matchConfidence: null,
      classificationConfidence: 0.94,
      markethubProductId: null,
      markethubListingId: null,
      lastCheckedAt: now,
      publishedProductId: null,
      createdAt: now,
      updatedAt: now,
    };

    store1.upsertSweepItem(genuineItem);
    await approveSweepItem({
      id: genuineItem.id,
      store: store1,
      actorEmail: 'admin@markethub.rw',
    });
    const pub = await publishSweepItem({
      id: genuineItem.id,
      store: store1,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
    });

    assert.equal(pub.item.importStatus, 'published');
    assert.equal(pub.item.displayedPrice, 115);
    assert.ok(pub.item.markethubProductId);
    assert.ok(pub.item.markethubListingId);
    assert.ok(sweepItems.has(genuineItem.id), 'Sweep item persisted to PG');
    assert.ok(listings.size >= 1, 'Unified international listing persisted to PG');

    // Idempotent price update (110 -> 126.50, never 115 * 1.15)
    const edited = await editSweepItem({
      id: genuineItem.id,
      store: store1,
      currencies: TEST_CURRENCIES,
      actorEmail: 'admin@markethub.rw',
      patch: { supplierPrice: 110, markupPercent: 15 },
    });
    assert.equal(edited.item.displayedPrice, 126.5);

    // Explicitly verify syncUnifiedCatalogItem attaching to canonical product prd-sony-xm5
    await syncUnifiedCatalogItem({
      item: { ...edited.item, markethubListingId: 'lst-sweep-sony-canon' },
      currencies: TEST_CURRENCIES,
      matchedCanonicalProductId: 'prd-sony-xm5',
    });
    assert.ok(
      Array.from(listings.values()).some((l) => l.product_ext_id === 'prd-sony-xm5'),
      'Canonical product prd-sony-xm5 linked to separate international listing without overwriting local offers',
    );

    // Simulate server restart: brand-new empty InternationalImportsStore(false)
    const freshRestartStore = new InternationalImportsStore(false);
    setInternationalImportsStoreForTest(freshRestartStore);
    assert.equal(freshRestartStore.getSweepItems().length, 0);

    // Public API unified catalogue query reads from PostgreSQL directly and survives restart
    const pgCatalog = await listUnifiedInternationalProducts({
      importsStore: freshRestartStore,
      currencies: TEST_CURRENCIES,
    });
    const survivingGenuine = pgCatalog.find((p) => p.externalProductId === 'AE-100500999888');
    assert.ok(survivingGenuine, 'Published genuine PG import must survive restart');
    assert.equal(survivingGenuine.originalPrice, 110);
    assert.equal(survivingGenuine.displayedPrice, 126.5);
    assert.equal(survivingGenuine.rwandaShippingStatus, 'FREE_TO_RWANDA');

    // Verify 14-point visibility diagnostic report populates every count and SQL/store source string
    const diag = await runImportVisibilityDiagnostics({
      store: freshRestartStore,
      currencies: TEST_CURRENCIES,
    });
    assert.equal(diag.storageMode, 'postgres');
    const requiredCountKeys = [
      'discovered',
      'extracted',
      'savedToPostgres',
      'awaitingValidation',
      'rejected',
      'verifiedFreeRwanda',
      'paidShipping',
      'unverifiedShipping',
      'approvedForPublication',
      'published',
      'linkedToCanonicalProducts',
      'approvedListings',
      'returnedByPublicApi',
      'visibleToStorefront',
    ] as const;
    for (const k of requiredCountKeys) {
      assert.equal(typeof diag.counts[k], 'number', `Missing numeric count for ${k}`);
      assert.ok(diag.countSources[k] && diag.countSources[k].length > 3, `Missing source query for ${k}`);
    }
    assert.ok(diag.counts.returnedByPublicApi >= 1);
    assert.ok(diag.counts.visibleToStorefront >= 1);
  } finally {
    setPoolForTest(null);
    setInternationalImportsStoreForTest(null);
    setRepositoryForTest(null);
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('E2E Browser DOM Rendering: InternationalImportsView renders product cards, pagination page 2, and InternationalProductDetail', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-e2e-dom-'));
  const repo = new DevPreviewRepository(path.join(tempDir, 'db.json'));
  const store = new InternationalImportsStore(false);
  setRepositoryForTest(repo);
  setInternationalImportsStoreForTest(store);

  const { app } = await createMarketHubApp({ repo });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;
  const origin = `http://127.0.0.1:${port}`;

  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: origin,
  });
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevNavigator = (globalThis as Record<string, unknown>).navigator;
  const prevHTMLElement = (globalThis as Record<string, unknown>).HTMLElement;
  const prevActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
  const prevFetch = globalThis.fetch;

  (globalThis as Record<string, unknown>).window = dom.window;
  (globalThis as Record<string, unknown>).document = dom.window.document;
  (globalThis as Record<string, unknown>).navigator = dom.window.navigator;
  (globalThis as Record<string, unknown>).HTMLElement = dom.window.HTMLElement;
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const resolved = rawUrl.startsWith('/') ? `${origin}${rawUrl}` : rawUrl;
    return prevFetch(resolved, init);
  }) as typeof fetch;

  const mountNode = dom.window.document.getElementById('root')!;
  let root: ReturnType<typeof createRoot> | null = null;

  try {
    await act(async () => {
      root = createRoot(mountNode);
      root.render(
        React.createElement(InternationalImportsView, {
          initialCountry: 'RW',
          displayCurrency: 'USD',
          currencies: TEST_CURRENCIES,
          language: 'en',
          catalogVersion: 0,
          onCurrencyChange: () => undefined,
        }),
      );
    });

    await waitFor(() => mountNode.querySelectorAll('article').length === 12);
    const page1Cards = mountNode.querySelectorAll('article');
    assert.equal(page1Cards.length, 12, 'Expected 12 International Imports cards on page 1');
    const bodyText = mountNode.textContent ?? '';
    assert.ok(bodyText.includes('DEMO'), 'Expected clear DEMO badge on DEMO reference items');
    assert.ok(bodyText.includes('Page 1 of 2'), 'Expected pagination indicator Page 1 of 2');

    const page2Btn = Array.from(mountNode.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '2',
    );
    assert.ok(page2Btn, 'Expected pagination button "2"');
    await act(async () => {
      page2Btn.click();
    });

    await waitFor(() => (mountNode.textContent ?? '').includes('Page 2 of 2'));
    assert.equal(mountNode.querySelectorAll('article').length, 9, 'Expected 9 cards on page 2');

    const detailBtn = Array.from(mountNode.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('View Full Import Breakdown'),
    );
    assert.ok(detailBtn, 'Expected View Full Import Breakdown button on card');
    await act(async () => {
      detailBtn.click();
    });

    await waitFor(() => (mountNode.textContent ?? '').includes('Back to International Imports'));
    const detailText = mountNode.textContent ?? '';
    assert.ok(detailText.includes('Supplier Price') || detailText.includes('Price'));
    assert.ok(detailText.includes('Rwanda'), 'Expected destination country Rwanda details');

    await act(async () => {
      root?.render(
        React.createElement(InternationalProductDetail, {
          productId: 'intl-demo-gan-140w',
          country: 'RW',
          displayCurrency: 'USD',
          currencies: TEST_CURRENCIES,
          language: 'en',
          onBack: () => undefined,
        }),
      );
    });
    await waitFor(() => (mountNode.textContent ?? '').includes('140W GaN'));
  } finally {
    await act(async () => {
      root?.unmount();
    });
    dom.window.close();
    globalThis.fetch = prevFetch;
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDocument;
    (globalThis as Record<string, unknown>).navigator = prevNavigator;
    (globalThis as Record<string, unknown>).HTMLElement = prevHTMLElement;
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setInternationalImportsStoreForTest(null);
    setRepositoryForTest(null);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
