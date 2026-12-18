import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { Pool, PoolClient } from 'pg';
import { buildCoreReferenceData } from '../database/seed.ts';
import type { SweepImportedProduct } from '../shared/types.ts';
import { signSessionToken } from './auth.ts';
import { setPoolForTest } from './db/pool.ts';
import type { safeFetchExternal } from './domain.ts';
import {
  getInternationalImportsStore,
  InternationalImportsStore,
  setInternationalImportsStoreForTest,
} from './imports/store.ts';
import {
  publishSweepItem,
  runAutonomousDiscoveryCycle,
  runImportVisibilityDiagnostics,
  repairMissingImportCatalogLinks,
} from './imports/sweep-service.ts';
import { buildDevPreviewDatabase } from './repositories/dev-preview.ts';
import { PostgresRepository } from './repositories/postgres.ts';
import { setRepositoryForTest } from './storage.ts';
import { createMarketHubApp } from '../server.ts';

interface PgProductRow {
  id: number;
  external_id: string;
  canonical_slug: string;
  name: string;
  brand: string;
  model_code: string;
  normalized_specs_key: string;
  category_id: number;
  description: string;
  specs_json: Record<string, string>;
  search_count: number;
  view_count: number;
  is_approved: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PgListingRow {
  id: number;
  external_id: string;
  product_id: number;
  marketplace_id: number;
  external_listing_id: string | null;
  seller_name: string;
  seller_location: string;
  country_code: string;
  seller_country_code: string;
  available_countries: string[];
  delivery_destinations: string[];
  listing_type: string;
  raw_title: string;
  product_url: string;
  image_url: string | null;
  gtin: string | null;
  model_number: string | null;
  variants_json: unknown[];
  condition: string;
  availability: string;
  stock_quantity: number | null;
  current_price: number;
  original_price: number | null;
  currency_code: string;
  data_provenance: string;
  purchase_channel: string;
  is_sponsored: boolean;
  is_approved: boolean;
  free_shipping_eligible: boolean;
  rwanda_shipping_status: string | null;
  shipping_cost: number | null;
  shipping_currency: string | null;
  shipping_verified_at: string | null;
  affiliate_url: string | null;
  supplier_price: number | null;
  supplier_currency: string | null;
  markup_percent: number | null;
  affiliate_commission_rate?: number | null;
  fx_rate_used?: number | null;
  fx_converted_at?: string | null;
  estimated_delivery_min_days: number | null;
  estimated_delivery_max_days: number | null;
  seller_rating: number | null;
  review_count: number | null;
  last_verified_at: string;
  last_scanned_at: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function createStatefulPgMockPool() {
  const seed = buildCoreReferenceData();
  const catExtToNum = new Map<string, number>();
  const categories = seed.categories.map((c, idx) => {
    const id = idx + 1;
    catExtToNum.set(c.id, id);
    return {
      id,
      external_id: c.id,
      slug: c.slug,
      name: c.name,
      sort_order: c.sortOrder,
    };
  });

  const mktExtToNum = new Map<string, number>();
  const marketplaces: Array<{
    id: number;
    slug: string;
    name: string;
    base_url: string;
    country_code: string;
    access_mode: string;
    status: string;
    status_note: string;
    robots_txt_respected: boolean;
  }> = seed.connectors.map((c, idx) => {
    const id = idx + 1;
    mktExtToNum.set(c.id, id);
    return {
      id,
      slug: c.slug,
      name: c.name,
      base_url: c.baseUrl,
      country_code: c.countryCode,
      access_mode: c.accessMode,
      status: c.status,
      status_note: c.statusNote,
      robots_txt_respected: c.robotsTxtRespected,
    };
  });

  const seedDb = buildDevPreviewDatabase();
  const prodExtToNum = new Map<string, number>();
  const products: PgProductRow[] = seedDb.products.map((p, idx) => {
    const id = idx + 1;
    prodExtToNum.set(p.id, id);
    return {
      id,
      external_id: p.id,
      canonical_slug: p.canonicalSlug,
      name: p.name,
      brand: p.brand,
      model_code: p.modelCode,
      normalized_specs_key: p.normalizedSpecsKey,
      category_id: catExtToNum.get(p.categoryId) ?? 1,
      description: p.description,
      specs_json: p.specs,
      search_count: p.searchCount,
      view_count: p.viewCount,
      is_approved: p.isApproved,
      deleted_at: null,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
    };
  });

  const productImages: Array<{ product_id: number; image_url: string; is_primary: boolean; sort_order: number }> = [];
  for (const p of seedDb.products) {
    const pid = prodExtToNum.get(p.id)!;
    p.images.forEach((img, idx) => {
      productImages.push({ product_id: pid, image_url: img, is_primary: idx === 0, sort_order: idx });
    });
  }

  const listings: PgListingRow[] = seedDb.listings.map((l, idx) => ({
    id: idx + 1,
    external_id: l.id,
    product_id: prodExtToNum.get(l.productId) ?? 1,
    marketplace_id: mktExtToNum.get(l.marketplaceId) ?? 1,
    external_listing_id: l.externalListingId ?? null,
    seller_name: l.sellerName,
    seller_location: l.sellerLocation,
    country_code: l.countryCode,
    seller_country_code: l.sellerCountryCode,
    available_countries: l.availableCountries,
    delivery_destinations: l.deliveryDestinations,
    listing_type: l.listingType,
    raw_title: l.rawTitle,
    product_url: l.productUrl,
    image_url: l.imageUrl ?? null,
    gtin: l.gtin ?? null,
    model_number: l.modelNumber ?? null,
    variants_json: l.variants ?? [],
    condition: l.condition,
    availability: l.availability,
    stock_quantity: l.stockQuantity,
    current_price: l.currentPrice,
    original_price: l.originalPrice,
    currency_code: l.currencyCode,
    data_provenance: l.dataProvenance,
    purchase_channel: l.purchaseChannel,
    is_sponsored: l.isSponsored,
    is_approved: l.isApproved,
    free_shipping_eligible: Boolean(l.freeShippingEligible),
    rwanda_shipping_status: l.rwandaShippingStatus ?? null,
    shipping_cost: l.shippingCost ?? null,
    shipping_currency: l.shippingCurrency ?? null,
    shipping_verified_at: l.shippingVerifiedAt ?? null,
    affiliate_url: l.affiliateUrl ?? null,
    supplier_price: l.supplierPrice ?? null,
    supplier_currency: l.supplierCurrency ?? null,
    markup_percent: l.markupPercent ?? null,
    estimated_delivery_min_days: l.estimatedDeliveryMinDays ?? null,
    estimated_delivery_max_days: l.estimatedDeliveryMaxDays ?? null,
    seller_rating: l.sellerRating ?? null,
    review_count: l.reviewCount ?? null,
    last_verified_at: l.lastVerifiedAt,
    last_scanned_at: l.lastScannedAt,
    deleted_at: null,
    created_at: l.createdAt,
    updated_at: l.lastScannedAt,
  }));

  const priceHistory: Array<Record<string, unknown>> = [];
  const sweepItems: Array<Record<string, unknown>> = [];
  const discoveryRuns: Array<Record<string, unknown>> = [];
  const discoveryCategories: Array<Record<string, unknown>> = [];
  const sweepJobs: Array<Record<string, unknown>> = [];
  const sweepAlerts: Array<Record<string, unknown>> = [];
  const sweepHistory: Array<Record<string, unknown>> = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  const workerLocks = new Map<string, { lock_name: string; worker_id: string; acquired_at: string; expires_at: string; metadata_json: Record<string, unknown> }>();
  let sweepSettingsRow: Record<string, unknown> | null = null;

  let nextProductSeq = products.length + 10;
  let nextListingSeq = listings.length + 10;
  let nextMktSeq = marketplaces.length + 10;

  async function runQuery(sql: string, params: unknown[] = []) {
    const q = sql.trim();

    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(q)) {
      return { rows: [], rowCount: 0 };
    }
    if (/SELECT 1 AS ok/i.test(q)) {
      return { rows: [{ ok: 1 }], rowCount: 1 };
    }

    // fx / currencies / countries / delivery_destinations / settings / stores / vendors / plans / connectors
    if (/FROM currencies c/i.test(q)) {
      return {
        rows: seed.currencies.map((c) => ({
          code: c.code,
          name: c.name,
          symbol: c.symbol,
          decimal_places: c.decimalPlaces,
          rate: c.rateFromRwf,
          source: c.source,
          updated_at: c.updatedAt,
        })),
        rowCount: seed.currencies.length,
      };
    }
    if (/FROM countries/i.test(q)) {
      return {
        rows: seed.countries.map((c) => ({
          code: c.code,
          name: c.name,
          default_currency: c.defaultCurrency,
          supported_currencies: c.supportedCurrencies,
          is_enabled: c.isEnabled,
          launch_phase: c.launchPhase,
          dial_code: c.dialCode,
          sort_order: c.sortOrder,
          vat_rate_percent: c.taxConfig.vatRatePercent,
          import_duty_percent: c.taxConfig.importDutyPercent,
          clearing_fee_usd: c.taxConfig.clearingFeeUsd,
          tax_label: c.taxConfig.taxLabel,
          delivery_notes: c.deliveryNotes,
        })),
        rowCount: seed.countries.length,
      };
    }
    if (/FROM delivery_destinations/i.test(q)) {
      return {
        rows: seed.deliveryDestinations.map((d) => ({
          ext_id: d.id,
          country_code: d.countryCode,
          city_or_zone: d.cityOrZone,
          region_type: d.regionType,
          base_shipping_fee: d.baseShippingFee,
          currency_code: d.currencyCode,
          estimated_days_min: d.estimatedDaysMin,
          estimated_days_max: d.estimatedDaysMax,
          carrier_name: d.carrierName,
          cash_on_delivery: d.cashOnDelivery,
          is_active: d.isActive,
        })),
        rowCount: seed.deliveryDestinations.length,
      };
    }
    if (/FROM fx_provider_configs|FROM fx_rate_history|FROM system_settings|FROM stores|FROM vendors|FROM subscription_plans|FROM marketplace_connectors|FROM international_products|FROM international_country_import_configs|FROM admin_country_scopes/i.test(q)) {
      return { rows: [], rowCount: 0 };
    }

    // Categories
    if (/FROM product_categories/i.test(q)) {
      if (/WHERE LOWER/i.test(q)) {
        const tokens = (params[0] as string[]) ?? [];
        const match = categories.find(
          (c) =>
            tokens.includes(c.external_id.toLowerCase()) ||
            tokens.includes(c.slug.toLowerCase()),
        );
        return match ? { rows: [{ id: match.id }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (/LIMIT 1/i.test(q)) {
        return categories[0] ? { rows: [{ id: categories[0].id }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      return {
        rows: categories.map((c) => ({ ...c, ext_id: c.external_id })),
        rowCount: categories.length,
      };
    }

    // Marketplaces
    if (/INSERT INTO marketplaces/i.test(q)) {
      const [slug, name, baseUrl] = params as [string, string, string];
      let mkt = marketplaces.find((m) => m.slug === slug);
      if (!mkt) {
        mkt = {
          id: ++nextMktSeq,
          slug,
          name,
          base_url: baseUrl,
          country_code: 'RW',
          access_mode: 'official_api',
          status: 'active',
          status_note: 'Authorized affiliate API',
          robots_txt_respected: true,
        };
        marketplaces.push(mkt);
      } else {
        mkt.name = name;
      }
      return { rows: [{ id: mkt.id }], rowCount: 1 };
    }

    // Products queries & writes
    if (/INSERT INTO products/i.test(q)) {
      const [
        extId,
        slug,
        name,
        brand,
        modelCode,
        normKey,
        catId,
        desc,
        specsJson,
        isApproved,
      ] = params as [string, string, string, string, string, string, number, string, string, boolean];
      let prod = products.find((p) => p.canonical_slug === slug || p.external_id === extId);
      const now = new Date().toISOString();
      if (!prod) {
        prod = {
          id: ++nextProductSeq,
          external_id: extId,
          canonical_slug: slug,
          name,
          brand,
          model_code: modelCode,
          normalized_specs_key: normKey,
          category_id: catId,
          description: desc,
          specs_json: JSON.parse(specsJson),
          search_count: 0,
          view_count: 0,
          is_approved: isApproved,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        };
        products.push(prod);
      } else {
        if (prod.external_id.startsWith('prd-sweep-')) {
          prod.name = name;
          prod.description = desc;
          prod.is_approved = isApproved;
        }
        prod.deleted_at = null;
        prod.updated_at = now;
      }
      return { rows: [{ id: prod.id, external_id: prod.external_id }], rowCount: 1 };
    }
    if (/UPDATE products/i.test(q)) {
      if (/search_count = search_count \+ 1/i.test(q)) {
        const ids = (params[0] as string[]) ?? [];
        for (const p of products) {
          if (ids.includes(p.external_id)) p.search_count += 1;
        }
        return { rows: [], rowCount: 0 };
      }
      if (/view_count = view_count \+ 1/i.test(q)) {
        const idOrSlug = String(params[0]);
        for (const p of products) {
          if (p.external_id === idOrSlug || p.canonical_slug === idOrSlug) p.view_count += 1;
        }
        return { rows: [], rowCount: 0 };
      }
      if (/WHERE id = \$1/i.test(q)) {
        const [pid, name, desc, catId, specsJson, isApproved] = params as [
          number,
          string,
          string,
          number,
          string,
          boolean,
        ];
        const p = products.find((x) => x.id === pid);
        if (p) {
          p.name = name;
          p.description = desc;
          p.category_id = catId;
          p.specs_json = JSON.parse(specsJson);
          p.is_approved = isApproved;
          p.deleted_at = null;
          p.updated_at = new Date().toISOString();
        }
        return { rows: [], rowCount: p ? 1 : 0 };
      }
      if (/SET is_approved = FALSE/i.test(q)) {
        const ext = String(params[0]);
        const p = products.find((x) => x.external_id === ext);
        if (p) p.is_approved = false;
        return { rows: [], rowCount: p ? 1 : 0 };
      }
    }
    if (/INSERT INTO product_images/i.test(q)) {
      const [pid, imageUrl] = params as [number, string];
      if (!productImages.some((i) => i.product_id === pid && i.image_url === imageUrl)) {
        productImages.push({ product_id: pid, image_url: imageUrl, is_primary: true, sort_order: 0 });
      }
      return { rows: [], rowCount: 1 };
    }
    if (/FROM products p/i.test(q)) {
      const onlyApproved = /AND p\.is_approved = TRUE/i.test(q);
      const rows = products
        .filter((p) => !p.deleted_at && (!onlyApproved || p.is_approved))
        .map((p) => {
          const cat = categories.find((c) => c.id === p.category_id);
          const imgs = productImages
            .filter((i) => i.product_id === p.id)
            .map((i) => i.image_url);
          return {
            ext_id: p.external_id,
            canonical_slug: p.canonical_slug,
            name: p.name,
            brand: p.brand,
            model_code: p.model_code,
            normalized_specs_key: p.normalized_specs_key,
            category_ext_id: cat?.external_id ?? 'cat-smartphones',
            description: p.description,
            specs_json: p.specs_json,
            search_count: p.search_count,
            view_count: p.view_count,
            is_approved: p.is_approved,
            created_at: p.created_at,
            updated_at: p.updated_at,
            images: imgs,
          };
        });
      return { rows, rowCount: rows.length };
    }
    if (/FROM products/i.test(q)) {
      if (/WHERE.*external_id = \$1/i.test(q) && params.length > 0) {
        const key = String(params[0]);
        const slug = params[1] ? String(params[1]) : null;
        const p = products.find(
          (x) => !x.deleted_at && (x.external_id === key || String(x.id) === key || (slug && x.canonical_slug === slug)),
        );
        return p ? { rows: [{ id: p.id, external_id: p.external_id }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      const rows = products
        .filter((p) => !p.deleted_at)
        .map((p) => ({ ext_id: p.external_id, is_approved: p.is_approved }));
      return { rows, rowCount: rows.length };
    }

    // Listings queries & writes
    if (/SELECT id, COALESCE\(external_id.*FROM product_listings/i.test(q)) {
      const [extId, mktId, supplierProdId] = params as [string, number, string];
      const hit = listings.find(
        (l) =>
          l.external_id === extId ||
          (l.marketplace_id === mktId &&
            (l.external_listing_id || '').toLowerCase() === String(supplierProdId).toLowerCase() &&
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
    if (/INSERT INTO product_listings/i.test(q)) {
      const [
        extId,
        pgProdId,
        pgMktId,
        extListingId,
        sellerName,
        availCountriesJson,
        deliveryDestJson,
        rawTitle,
        prodUrl,
        imageUrl,
        gtin,
        modelNum,
        variantsJson,
        availability,
        stockQty,
        currentPrice,
        originalPrice,
        currencyCode,
        isApproved,
        freeShippingEligible,
        rwStatus,
        shipCost,
        shipCurr,
        shipVerifiedAt,
        affiliateUrl,
        supplierPrice,
        supplierCurr,
        markupPercent,
        commRate,
        fxRateUsed,
        fxConvertedAt,
        estMin,
        estMax,
        sellerRating,
        reviewCount,
        now,
      ] = params as [
        string,
        number,
        number,
        string,
        string,
        string,
        string,
        string,
        string,
        string | null,
        string | null,
        string | null,
        string,
        string,
        number | null,
        number,
        number,
        string,
        boolean,
        boolean,
        string,
        number | null,
        string,
        string,
        string,
        number,
        string,
        number,
        number | null,
        number | null,
        string | null,
        number | null,
        number | null,
        number | null,
        number | null,
        string,
      ];

      let lst = listings.find((l) => l.external_id === extId);
      const rowData: Omit<PgListingRow, 'id' | 'created_at'> = {
        external_id: extId,
        product_id: pgProdId,
        marketplace_id: pgMktId,
        external_listing_id: extListingId,
        seller_name: sellerName,
        seller_location: 'International Direct (Ships to Rwanda)',
        country_code: 'RW',
        seller_country_code: 'RW',
        available_countries: JSON.parse(availCountriesJson),
        delivery_destinations: JSON.parse(deliveryDestJson),
        listing_type: 'international_import',
        raw_title: rawTitle,
        product_url: prodUrl,
        image_url: imageUrl,
        gtin,
        model_number: modelNum,
        variants_json: JSON.parse(variantsJson),
        condition: 'new',
        availability,
        stock_quantity: stockQty,
        current_price: currentPrice,
        original_price: originalPrice,
        currency_code: currencyCode,
        data_provenance: 'authorized_feed',
        purchase_channel: 'external_seller',
        is_sponsored: false,
        is_approved: isApproved,
        free_shipping_eligible: freeShippingEligible,
        rwanda_shipping_status: rwStatus,
        shipping_cost: shipCost,
        shipping_currency: shipCurr,
        shipping_verified_at: shipVerifiedAt,
        affiliate_url: affiliateUrl,
        supplier_price: supplierPrice,
        supplier_currency: supplierCurr,
        markup_percent: markupPercent,
        affiliate_commission_rate: commRate,
        fx_rate_used: fxRateUsed,
        fx_converted_at: fxConvertedAt,
        estimated_delivery_min_days: estMin,
        estimated_delivery_max_days: estMax,
        seller_rating: sellerRating,
        review_count: reviewCount,
        last_verified_at: now,
        last_scanned_at: now,
        deleted_at: null,
        updated_at: now,
      };
      if (!lst) {
        lst = { ...rowData, id: ++nextListingSeq, created_at: now };
        listings.unshift(lst);
      } else {
        Object.assign(lst, rowData);
      }
      return { rows: [{ id: lst.id }], rowCount: 1 };
    }
    if (/UPDATE product_listings/i.test(q)) {
      const [extId, avail, freeEligible, rwStatus] = params as [string, string, boolean, string];
      const lst = listings.find((l) => l.external_id === extId);
      if (lst) {
        lst.availability = avail;
        lst.is_approved = false;
        lst.free_shipping_eligible = freeEligible;
        lst.rwanda_shipping_status = rwStatus;
      }
      return { rows: [], rowCount: lst ? 1 : 0 };
    }

    // Unified catalog international_import query (catalog-source.ts)
    if (/FROM product_listings l\s+JOIN products p ON p\.id = l\.product_id\s+JOIN product_categories c/i.test(q)) {
      const rows = listings
        .filter((l) => {
          if (l.deleted_at || !l.is_approved || l.listing_type !== 'international_import') return false;
          if (!['in_stock', 'low_stock'].includes(l.availability)) return false;
          const p = products.find((x) => x.id === l.product_id && !x.deleted_at && x.is_approved);
          return Boolean(p);
        })
        .map((l) => {
          const p = products.find((x) => x.id === l.product_id)!;
          const c = categories.find((x) => x.id === p.category_id)!;
          const m = marketplaces.find((x) => x.id === l.marketplace_id);
          const imgs = productImages.filter((i) => i.product_id === p.id).map((i) => i.image_url);
          const sw = sweepItems.find(
            (s) =>
              s.markethub_listing_id === l.external_id ||
              (s.published_product_id && l.external_id === `lst-sweep-${s.external_id}`),
          );
          return {
            listing_ext_id: l.external_id,
            product_ext_id: p.external_id,
            marketplace_slug: m?.slug ?? 'aliexpress-affiliate',
            marketplace_name: m?.name ?? l.seller_name,
            external_listing_id: l.external_listing_id,
            seller_name: l.seller_name,
            seller_rating: l.seller_rating,
            review_count: l.review_count,
            product_brand: p.brand,
            product_title: l.raw_title || p.name,
            product_description: p.description,
            product_images: imgs,
            listing_image_url: l.image_url,
            category_ext_id: c.external_id,
            category_slug: c.slug,
            category_name: c.name,
            displayed_price: l.current_price,
            displayed_currency: l.currency_code,
            supplier_price: l.supplier_price,
            supplier_currency: l.supplier_currency,
            markup_percent: l.markup_percent,
            product_url: l.product_url,
            affiliate_url: l.affiliate_url,
            gtin: l.gtin,
            model_number: l.model_number,
            variants_json: l.variants_json,
            availability: l.availability,
            stock_quantity: l.stock_quantity,
            available_countries: l.available_countries,
            free_shipping_eligible: l.free_shipping_eligible,
            rwanda_shipping_status: l.rwanda_shipping_status,
            shipping_cost: l.shipping_cost,
            shipping_currency: l.shipping_currency,
            shipping_verified_at: l.shipping_verified_at,
            estimated_delivery_min_days: l.estimated_delivery_min_days,
            estimated_delivery_max_days: l.estimated_delivery_max_days,
            affiliate_commission_rate: l.affiliate_commission_rate ?? null,
            fx_rate_used: l.fx_rate_used ?? null,
            fx_converted_at: l.fx_converted_at ?? null,
            last_verified_at: l.last_verified_at,
            ...(sw
              ? {
                  sw_external_id: sw.external_id,
                  sw_sweep_job_id: sw.sweep_job_id,
                  sw_discovery_run_id: sw.discovery_run_id,
                  sw_discovery_category_slug: sw.discovery_category_slug,
                  sw_supplier_id: sw.supplier_id,
                  sw_supplier_platform: sw.supplier_platform,
                  sw_supplier_product_id: sw.supplier_product_id,
                  sw_sku: sw.sku,
                  sw_gtin: sw.gtin,
                  sw_canonical_url: sw.canonical_url,
                  sw_title: sw.title,
                  sw_description: sw.description,
                  sw_image_url: sw.image_url,
                  sw_images_json: sw.images_json,
                  sw_category_id: sw.category_id,
                  sw_category_slug: sw.category_slug,
                  sw_category_name: sw.category_name,
                  sw_variants_json: sw.variants_json,
                  sw_available_sizes_json: sw.available_sizes_json,
                  sw_available_colors_json: sw.available_colors_json,
                  sw_supplier_price: sw.supplier_price,
                  sw_supplier_currency: sw.supplier_currency,
                  sw_markup_percent: sw.markup_percent,
                  sw_markup_amount: sw.markup_amount,
                  sw_displayed_price: sw.displayed_price,
                  sw_displayed_currency: sw.displayed_currency,
                  sw_rounding_rule: sw.rounding_rule,
                  sw_seller_name: sw.seller_name,
                  sw_seller_rating: sw.seller_rating,
                  sw_review_count: sw.review_count,
                  sw_source_url: sw.source_url,
                  sw_affiliate_url: sw.affiliate_url,
                  sw_availability: sw.availability,
                  sw_stock_quantity: sw.stock_quantity,
                  sw_rwanda_shipping_status: sw.rwanda_shipping_status,
                  sw_shipping_cost: sw.shipping_cost,
                  sw_shipping_currency: sw.shipping_currency,
                  sw_shipping_destination: sw.shipping_destination,
                  sw_free_shipping_eligible: sw.free_shipping_eligible,
                  sw_free_shipping_condition: sw.free_shipping_condition,
                  sw_free_shipping_min_order_usd: sw.free_shipping_min_order_usd,
                  sw_free_shipping_min_qty: sw.free_shipping_min_qty,
                  sw_shipping_method: sw.shipping_method,
                  sw_delivery_restrictions: sw.delivery_restrictions,
                  sw_estimated_delivery_min_days: sw.estimated_delivery_min_days,
                  sw_estimated_delivery_max_days: sw.estimated_delivery_max_days,
                  sw_shipping_evidence_json: sw.shipping_evidence_json,
                  sw_import_status: sw.import_status,
                  sw_is_published: sw.is_published,
                  sw_is_duplicate: sw.is_duplicate,
                  sw_duplicate_of_id: sw.duplicate_of_id,
                  sw_validation_errors_json: sw.validation_errors_json,
                  sw_failure_reason: sw.failure_reason,
                  sw_rejection_reason: sw.rejection_reason,
                  sw_exception_reason: sw.exception_reason,
                  sw_candidate_match_product_id: sw.candidate_match_product_id,
                  sw_match_confidence: sw.match_confidence,
                  sw_classification_confidence: sw.classification_confidence,
                  sw_markethub_product_id: sw.markethub_product_id,
                  sw_markethub_listing_id: sw.markethub_listing_id,
                  sw_workflow_stage: sw.workflow_stage,
                  sw_quality_score: sw.quality_score,
                  sw_affiliate_commission_rate: sw.affiliate_commission_rate,
                  sw_affiliate_commission_amount: sw.affiliate_commission_amount,
                  sw_fx_rate_used: sw.fx_rate_used,
                  sw_fx_converted_at: sw.fx_converted_at,
                  sw_estimated_landed_cost_usd: sw.estimated_landed_cost_usd,
                  sw_retry_count: sw.retry_count,
                  sw_last_checked_at: sw.last_checked_at,
                  sw_published_product_id: sw.published_product_id,
                  sw_created_at: sw.created_at,
                  sw_updated_at: sw.updated_at,
                }
              : {}),
          };
        });
      return { rows, rowCount: rows.length };
    }

    // Diagnostic product_listings check
    if (/SELECT COALESCE\(l\.external_id.*FROM product_listings l\s+JOIN products p ON p\.id = l\.product_id\s+WHERE l\.deleted_at IS NULL AND p\.deleted_at IS NULL AND l\.listing_type = 'international_import'/i.test(q)) {
      const rows = listings
        .filter((l) => !l.deleted_at && l.listing_type === 'international_import')
        .map((l) => {
          const p = products.find((x) => x.id === l.product_id && !x.deleted_at);
          if (!p) return null;
          return {
            ext_id: l.external_id,
            prod_ext_id: p.external_id,
            is_approved: l.is_approved,
            availability: l.availability,
          };
        })
        .filter(Boolean);
      return { rows, rowCount: rows.length };
    }

    // PostgresRepository.getListingsTx
    if (/FROM product_listings l/i.test(q)) {
      const onlyApproved = /AND l\.is_approved = TRUE/i.test(q);
      const rows = listings
        .filter((l) => !l.deleted_at && (!onlyApproved || l.is_approved))
        .map((l) => {
          const p = products.find((x) => x.id === l.product_id);
          const m = marketplaces.find((x) => x.id === l.marketplace_id);
          return {
            ...l,
            ext_id: l.external_id,
            product_ext_id: p?.external_id ?? String(l.product_id),
            seller_ext_id: null,
            marketplace_ext_id: m?.slug ?? 'mkt-vendor-portal',
            store_ext_id: null,
            is_reported: false,
            report_reason: null,
            click_count: 0,
            search_appearances: 0,
          };
        });
      return { rows, rowCount: rows.length };
    }

    // Price history & searches & audit_logs
    if (/INSERT INTO price_history/i.test(q)) {
      const [extId, listingId, prodId, prevPrice, newPrice, currency, normRwf, normUsd, source, avBefore, avAfter, recAt] =
        params;
      priceHistory.push({
        ext_id: extId,
        listing_id: listingId,
        product_id: prodId,
        country_code: 'RW',
        previous_price: prevPrice,
        new_price: newPrice,
        price: newPrice,
        original_currency: currency,
        currency_code: currency,
        normalized_currency: 'RWF',
        normalized_rwf: normRwf,
        normalized_usd: normUsd,
        source,
        availability_before: avBefore,
        availability_after: avAfter,
        recorded_at: recAt,
      });
      return { rows: [], rowCount: 1 };
    }
    if (/FROM price_history ph/i.test(q)) {
      const prodFilter = params[0] ? String(params[0]) : null;
      const rows = priceHistory
        .map((ph) => {
          const l = listings.find((x) => x.id === ph.listing_id);
          const p = products.find((x) => x.id === ph.product_id);
          if (!l || !p) return null;
          if (prodFilter && p.external_id !== prodFilter && String(p.id) !== prodFilter) return null;
          return { ...ph, listing_ext_id: l.external_id, product_ext_id: p.external_id };
        })
        .filter(Boolean);
      return { rows, rowCount: rows.length };
    }
    if (/INSERT INTO searches/i.test(q)) {
      return { rows: [], rowCount: 1 };
    }
    if (/INSERT INTO audit_logs/i.test(q)) {
      auditLogs.push({ params });
      return { rows: [], rowCount: 1 };
    }

    // Sweep tables
    if (/UPDATE sweep_settings/i.test(q)) {
      sweepSettingsRow = {
        default_markup_percent: params[0],
        rounding_mode: params[1],
        category_markup_overrides_json: JSON.parse(String(params[2])),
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
        updated_at: new Date().toISOString(),
      };
      return { rows: [], rowCount: 1 };
    }
    if (/FROM sweep_settings/i.test(q)) {
      return sweepSettingsRow ? { rows: [sweepSettingsRow], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (/INSERT INTO discovery_categories/i.test(q)) {
      const idx = discoveryCategories.findIndex((c) => c.slug === params[1]);
      const row = {
        external_id: params[0],
        slug: params[1],
        name: params[2],
        aliexpress_category_id: params[3],
        markethub_category_slug: params[4],
        keywords: params[5],
        is_enabled: params[6],
        sort_order: params[7],
        last_discovered_at: params[8],
        last_item_count: params[9],
        last_free_rwanda_count: params[10],
      };
      if (idx >= 0) discoveryCategories[idx] = row;
      else discoveryCategories.push(row);
      return { rows: [], rowCount: 1 };
    }
    if (/FROM discovery_categories/i.test(q)) {
      return { rows: discoveryCategories, rowCount: discoveryCategories.length };
    }
    if (/INSERT INTO discovery_runs/i.test(q)) {
      const idx = discoveryRuns.findIndex((r) => r.external_id === params[0]);
      const row = {
        external_id: params[0],
        worker_id: params[1],
        trigger_source: params[2],
        idempotency_key: params[3],
        status: params[4],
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
        logs_json: JSON.parse(String(params[19])),
        started_at: params[20],
        finished_at: params[21],
      };
      if (idx >= 0) discoveryRuns[idx] = row;
      else discoveryRuns.unshift(row);
      return { rows: [], rowCount: 1 };
    }
    if (/UPDATE discovery_runs/i.test(q)) {
      if (/SET lock_expires_at\s*=/i.test(q)) {
        const run = discoveryRuns.find(
          (r) => r.external_id === String(params[0]) && r.worker_id === String(params[1]) && r.status === 'running',
        );
        if (run) {
          run.lock_expires_at = params[2];
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (/SET status\s*=\s*'failed'/i.test(q)) {
        const cutoffMs = params.length >= 1 ? Date.parse(String(params[0])) : Date.now();
        const updatedRows: Array<{ external_id: unknown }> = [];
        for (const run of discoveryRuns) {
          if (run.status === 'running' && Date.parse(String(run.lock_expires_at)) <= cutoffMs) {
            run.status = 'failed';
            run.finished_at = new Date().toISOString();
            updatedRows.push({ external_id: run.external_id });
          }
        }
        return { rows: updatedRows, rowCount: updatedRows.length };
      }
      return { rows: [], rowCount: 0 };
    }
    if (/FROM discovery_runs/i.test(q)) {
      return { rows: discoveryRuns, rowCount: discoveryRuns.length };
    }
    if (/DELETE FROM worker_locks/i.test(q)) {
      if (/WHERE lock_name\s*=\s*\$1\s+AND\s+expires_at\s*<=/i.test(q)) {
        const lock = workerLocks.get(String(params[0]));
        const cutoffMs = params.length >= 2 ? Date.parse(String(params[1])) : Date.now();
        if (lock && Date.parse(lock.expires_at) <= cutoffMs) {
          workerLocks.delete(String(params[0]));
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (/WHERE lock_name\s*=\s*\$1\s+AND\s+worker_id\s*=\s*\$2/i.test(q)) {
        const lock = workerLocks.get(String(params[0]));
        if (lock && lock.worker_id === String(params[1])) {
          workerLocks.delete(String(params[0]));
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (/WHERE expires_at\s*<=/i.test(q)) {
        const cutoffMs = params.length >= 1 ? Date.parse(String(params[0])) : Date.now();
        let del = 0;
        for (const [k, v] of workerLocks.entries()) {
          if (Date.parse(v.expires_at) <= cutoffMs) {
            workerLocks.delete(k);
            del += 1;
          }
        }
        return { rows: [], rowCount: del };
      }
      if (/WHERE lock_name\s*=\s*\$1/i.test(q) && params.length >= 1) {
        const had = workerLocks.delete(String(params[0]));
        return { rows: [], rowCount: had ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (/UPDATE worker_locks/i.test(q)) {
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
      return { rows: [next], rowCount: 1 };
    }
    if (/INSERT INTO worker_locks/i.test(q)) {
      const fiveParams = params.length >= 5;
      const lockName = String(params[0]);
      const workerId = String(params[1]);
      const nowIso = fiveParams ? String(params[2]) : new Date().toISOString();
      const nowCompareMs = fiveParams ? Date.parse(nowIso) : Date.now();
      const expiresAt = String(fiveParams ? params[3] : params[2]);
      const metaRaw = fiveParams ? params[4] : params[3];
      const existing = workerLocks.get(lockName);
      if (existing && existing.worker_id !== workerId && Date.parse(existing.expires_at) > nowCompareMs) {
        return { rows: [], rowCount: 0 };
      }
      const preserveAcquired =
        existing && existing.worker_id === workerId && Date.parse(existing.expires_at) > nowCompareMs;
      const next = {
        lock_name: lockName,
        worker_id: workerId,
        acquired_at: preserveAcquired ? existing.acquired_at : nowIso,
        expires_at: expiresAt,
        metadata_json: metaRaw ? JSON.parse(String(metaRaw)) : {},
      };
      workerLocks.set(lockName, next);
      return { rows: [next], rowCount: 1 };
    }
    if (/FROM worker_locks/i.test(q)) {
      if (params.length >= 1) {
        const lock = workerLocks.get(String(params[0]));
        return lock ? { rows: [lock], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      const rows = Array.from(workerLocks.values()).filter((l) => Date.parse(l.expires_at) > Date.now());
      return { rows, rowCount: rows.length };
    }
    if (/INSERT INTO sweep_jobs/i.test(q)) {
      const idx = sweepJobs.findIndex((j) => j.external_id === params[0]);
      const row = {
        external_id: params[0],
        source_url: params[1],
        source_platform: params[2],
        source_type: params[3],
        status: params[4],
        connector_key: params[5],
        publish_mode: params[6],
        target_country: params[7],
        markup_percent: params[8],
        items_found: params[9],
        items_imported: params[10],
        duplicates_detected: params[11],
        free_rwanda_count: params[12],
        paid_shipping_count: params[13],
        failed_count: params[14],
        error_message: params[15],
        logs_json: JSON.parse(String(params[16])),
        actor_email: params[17],
        created_at: params[18],
        finished_at: params[19],
      };
      if (idx >= 0) sweepJobs[idx] = row;
      else sweepJobs.unshift(row);
      return { rows: [], rowCount: 1 };
    }
    if (/FROM sweep_jobs/i.test(q)) {
      return { rows: sweepJobs, rowCount: sweepJobs.length };
    }
    if (/INSERT INTO sweep_imported_products/i.test(q)) {
      const row = {
        external_id: params[0],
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
        images_json: JSON.parse(String(params[13])),
        category_id: params[14],
        category_slug: params[15],
        category_name: params[16],
        variants_json: JSON.parse(String(params[17])),
        available_sizes_json: JSON.parse(String(params[18])),
        available_colors_json: JSON.parse(String(params[19])),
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
        validation_errors_json: JSON.parse(String(params[51])),
        failure_reason: params[52],
        rejection_reason: params[53],
        exception_reason: params[54],
        candidate_match_product_id: params[55],
        match_confidence: params[56],
        classification_confidence: params[57],
        markethub_product_id: params[58],
        markethub_listing_id: params[59],
        workflow_stage: params[60],
        quality_score: params[61],
        affiliate_commission_rate: params[62],
        affiliate_commission_amount: params[63],
        fx_rate_used: params[64],
        fx_converted_at: params[65],
        estimated_landed_cost_usd: params[66],
        retry_count: params[67],
        last_checked_at: params[68],
        published_product_id: params[69],
        created_at: params[70],
        updated_at: params[71],
      };
      const idx = sweepItems.findIndex((i) => i.external_id === row.external_id);
      if (idx >= 0) sweepItems[idx] = row;
      else sweepItems.unshift(row);
      return { rows: [], rowCount: 1 };
    }
    if (/DELETE FROM sweep_imported_products/i.test(q)) {
      const id = String(params[0]);
      const idx = sweepItems.findIndex((i) => i.external_id === id);
      if (idx >= 0) sweepItems.splice(idx, 1);
      return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
    }
    if (/FROM sweep_imported_products/i.test(q)) {
      return { rows: sweepItems, rowCount: sweepItems.length };
    }
    if (/INSERT INTO sweep_monitor_alerts/i.test(q)) {
      sweepAlerts.unshift({
        external_id: params[0],
        imported_product_id: params[1],
        product_title: params[2],
        alert_type: params[3],
        previous_value: params[4],
        next_value: params[5],
        message: params[6],
        resolved: params[7],
        created_at: params[8],
      });
      return { rows: [], rowCount: 1 };
    }
    if (/FROM sweep_monitor_alerts/i.test(q)) {
      return { rows: sweepAlerts, rowCount: sweepAlerts.length };
    }
    if (/INSERT INTO sweep_price_history/i.test(q)) {
      sweepHistory.unshift({
        external_id: params[0],
        imported_product_id: params[1],
        supplier_price: params[2],
        displayed_price: params[3],
        currency_code: params[4],
        rwanda_shipping_status: params[5],
        shipping_cost: params[6],
        availability: params[7],
        note: params[8],
        recorded_at: params[9],
      });
      return { rows: [], rowCount: 1 };
    }
    if (/FROM sweep_price_history/i.test(q)) {
      return { rows: sweepHistory, rowCount: sweepHistory.length };
    }

    return { rows: [], rowCount: 0 };
  }

  const client: PoolClient = {
    query: (async (sql: string, params?: unknown[]) => runQuery(sql, params)) as PoolClient['query'],
    release: () => undefined,
  } as PoolClient;

  const pool: Pool = {
    query: (async (sql: string, params?: unknown[]) => runQuery(sql, params)) as Pool['query'],
    connect: async () => client,
    end: async () => undefined,
    on: () => pool,
  } as unknown as Pool;

  return {
    pool,
    tables: {
      products,
      listings,
      sweepItems,
      marketplaces,
      auditLogs,
    },
  };
}

function makeAliExpressMockFetch(input: {
  basePriceUsd?: string;
  includeSonyMatch?: boolean;
  includeUnverifiedAndPaid?: boolean;
}): typeof safeFetchExternal {
  const price = input.basePriceUsd ?? '100.00';
  return async (_url, init) => {
    const params = new URLSearchParams(String(init?.body ?? ''));
    const method = params.get('method');

    if (method === 'aliexpress.affiliate.product.query') {
      const productsList: Array<Record<string, unknown>> = [
        {
          product_id: 'AE-UNIFIED-1001',
          product_title: 'Anker 737 140W GaN USB-C Charger Fast Charging Hub',
          product_description: '140W GaN III fast charger with dual USB-C PD ports.',
          product_main_image_url: 'https://ae01.alicdn.com/kf/anker737.jpg',
          target_sale_price: price,
          target_sale_price_currency: 'USD',
          promotion_link: 'https://s.click.aliexpress.com/e/_unified1001',
          product_detail_url: 'https://www.aliexpress.com/item/1005009001001.html',
          shop_title: 'Anker Official Store',
          evaluate_rate: '4.9',
          evaluate_count: 840,
          lastest_volume: 840,
        },
      ];

      if (input.includeSonyMatch) {
        productsList.push({
          product_id: 'AE-SONY-XM5-2002',
          product_title: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones',
          product_description: 'Original Sony WH-1000XM5 ANC wireless Bluetooth headphones',
          product_main_image_url: 'https://ae01.alicdn.com/kf/sonyxm5.jpg',
          target_sale_price: '300.00',
          target_sale_price_currency: 'USD',
          promotion_link: 'https://s.click.aliexpress.com/e/_sonyxm5aff',
          product_detail_url: 'https://www.aliexpress.com/item/1005009002002.html',
          shop_title: 'Sony Audio Global Direct',
          evaluate_rate: '4.9',
          evaluate_count: 520,
          lastest_volume: 520,
        });
      }

      if (input.includeUnverifiedAndPaid) {
        productsList.push(
          {
            product_id: 'AE-PAID-3003',
            product_title: 'Baseus Paid Freight Power Bank 20000mAh',
            product_description: 'Portable powerbank with paid shipping to Rwanda.',
            product_main_image_url: 'https://ae01.alicdn.com/kf/baseuspaid.jpg',
            target_sale_price: '30.00',
            target_sale_price_currency: 'USD',
            promotion_link: 'https://s.click.aliexpress.com/e/_paid3003',
            product_detail_url: 'https://www.aliexpress.com/item/1005009003003.html',
            shop_title: 'Baseus Global Store',
            evaluate_rate: '4.8',
            evaluate_count: 200,
            lastest_volume: 200,
          },
          {
            product_id: 'AE-UNVERIFIED-4004',
            product_title: 'Ugreen Unverified Shipping USB Hub',
            product_description: 'Shipping quote unverified for Rwanda.',
            product_main_image_url: 'https://ae01.alicdn.com/kf/ugreenunv.jpg',
            target_sale_price: '20.00',
            target_sale_price_currency: 'USD',
            promotion_link: 'https://s.click.aliexpress.com/e/_unv4004',
            product_detail_url: 'https://www.aliexpress.com/item/1005009004004.html',
            shop_title: 'Ugreen Store',
            evaluate_rate: '4.7',
            evaluate_count: 150,
            lastest_volume: 150,
          },
        );
      }

      return new Response(
        JSON.stringify({
          aliexpress_affiliate_product_query_response: {
            resp_result: {
              result: {
                products: { product: productsList },
              },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '95' } },
      );
    }

    if (method === 'aliexpress.affiliate.product.shipping.get') {
      const pid = params.get('product_id');
      if (pid === 'AE-PAID-3003') {
        return new Response(
          JSON.stringify({
            aliexpress_affiliate_product_shipping_get_response: {
              resp_result: {
                result: {
                  freight_list: [
                    {
                      ship_to_country: 'RW',
                      service_name: 'DHL Express',
                      free_shipping: false,
                      freight: { amount: '18.50', currency: 'USD' },
                      estimated_delivery: '7-12',
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (pid === 'AE-UNVERIFIED-4004') {
        return new Response(
          JSON.stringify({
            aliexpress_affiliate_product_shipping_get_response: {
              resp_result: {
                result: {
                  freight_list: [
                    {
                      ship_to_country: 'RW',
                      service_name: 'Carrier quote pending',
                      free_shipping: true,
                      freight: null,
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          aliexpress_affiliate_product_shipping_get_response: {
            resp_result: {
              result: {
                freight_list: [
                  {
                    ship_to_country: 'RW',
                    service_name: 'AliExpress Selection Standard (Free to Rwanda)',
                    free_shipping: true,
                    freight: { amount: '0.00', currency: 'USD' },
                    estimated_delivery: '10-16',
                  },
                ],
              },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({}), { status: 404 });
  };
}

async function withPgHttpHarness(
  fn: (ctx: {
    baseUrl: string;
    adminToken: string;
    tables: ReturnType<typeof createStatefulPgMockPool>['tables'];
    repo: PostgresRepository;
    restartServer: () => Promise<string>;
  }) => Promise<void>,
) {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevKey = process.env.ALIEXPRESS_APP_KEY;
  const prevSecret = process.env.ALIEXPRESS_APP_SECRET;
  const prevTrack = process.env.ALIEXPRESS_TRACKING_ID;
  const prevSessionSecret = process.env.SESSION_SECRET;

  process.env.DATABASE_URL = 'postgres://markethub:test@127.0.0.1:5432/rwandamarkethub_test';
  process.env.ALIEXPRESS_APP_KEY = 'ae-test-key';
  process.env.ALIEXPRESS_APP_SECRET = 'ae-test-secret';
  process.env.ALIEXPRESS_TRACKING_ID = 'ae-test-rw-track';
  process.env.SESSION_SECRET = 'integration-test-session-secret-0123456789abcdef';

  const { pool, tables } = createStatefulPgMockPool();
  setPoolForTest(pool);

  let store = new InternationalImportsStore(false);
  setInternationalImportsStoreForTest(store);

  let repo = new PostgresRepository();
  setRepositoryForTest(repo);

  let server: http.Server | null = null;
  const startHttp = async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    const { app } = await createMarketHubApp({ repo, serveClientAssets: false });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
    return `http://127.0.0.1:${addr.port}`;
  };

  const baseUrl = await startHttp();
  const adminToken = signSessionToken({
    id: 'usr-admin-test',
    email: 'admin@markethub.rw',
    role: 'super_admin',
    countryScopes: [
      {
        userId: 'usr-admin-test',
        countryCode: '*',
        canManageSettings: true,
        canModerateListings: true,
        canVerifyVendors: true,
        canManageConnectors: true,
      },
    ],
  });

  const restartServer = async () => {
    // Wipe in-memory imports store completely and create a fresh PostgresRepository to simulate process restart
    store = new InternationalImportsStore(false);
    setInternationalImportsStoreForTest(store);
    repo = new PostgresRepository();
    setRepositoryForTest(repo);
    return startHttp();
  };

  try {
    await fn({ baseUrl, adminToken, tables, repo, restartServer });
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    setPoolForTest(null);
    setRepositoryForTest(null);
    setInternationalImportsStoreForTest(null);

    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevKey === undefined) delete process.env.ALIEXPRESS_APP_KEY;
    else process.env.ALIEXPRESS_APP_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.ALIEXPRESS_APP_SECRET;
    else process.env.ALIEXPRESS_APP_SECRET = prevSecret;
    if (prevTrack === undefined) delete process.env.ALIEXPRESS_TRACKING_ID;
    else process.env.ALIEXPRESS_TRACKING_ID = prevTrack;
    if (prevSessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSessionSecret;
  }
}

test('Unified PostgreSQL Catalog Integration: Requirements 1-12 + Admin Visibility Diagnostic & Idempotent Repair', async () => {
  await withPgHttpHarness(async ({ baseUrl, adminToken, tables, repo, restartServer }) => {
    const fx = await repo.getFxState();
    const store = getInternationalImportsStore();

    // Verify canonical Sony WH-1000XM5 starts with local RW vendor listings intact
    const initialSonyRes = await fetch(`${baseUrl}/api/products/prd-sony-xm5?currency=USD&country=RW`);
    assert.equal(initialSonyRes.status, 200);
    const initialSony = (await initialSonyRes.json()) as {
      listings: Array<{ id: string; listingType: string; currentPrice: number }>;
    };
    const localSonyListingCount = initialSony.listings.filter((l) => l.listingType !== 'international_import').length;
    assert.ok(localSonyListingCount >= 1, 'Expected existing local vendor listings on prd-sony-xm5');

    // Run autonomous discovery cycle (includes: 1 new product Anker 737, 1 exact canonical match Sony WH-1000XM5, 1 paid shipping, 1 unverified shipping)
    const discoveryRes = await runAutonomousDiscoveryCycle({
      store,
      currencies: fx.currencies,
      workerId: 'test-worker-pg',
      triggerSource: 'admin_manual',
      force: true,
      categorySlugs: ['phones-electronics'],
      fetchImpl: makeAliExpressMockFetch({
        basePriceUsd: '100.00',
        includeSonyMatch: true,
        includeUnverifiedAndPaid: true,
      }),
    });

    assert.equal(discoveryRes.ok, true);
    assert.equal(discoveryRes.publishedCount, 2, 'Anker 737 and Sony WH-1000XM5 should both auto-publish');

    // Requirement 1 & 11: Newly published products appear immediately in /api/imports/products without server restart
    const intlResp = await fetch(`${baseUrl}/api/imports/products?country=RW&currency=USD`);
    assert.equal(intlResp.status, 200);
    const intlData = (await intlResp.json()) as {
      items: Array<{
        product: {
          id: string;
          title: string;
          supplierPrice?: number;
          displayedPrice?: number;
          markupPercent?: number;
          productUrl: string;
          affiliateUrl: string;
          rwandaShippingStatus?: string;
          markethubProductId?: string | null;
          markethubListingId?: string | null;
        };
        shipping: { freeShippingEligible: boolean; shippingVerified: boolean };
      }>;
    };

    const ankerIntl = intlData.items.find((i) => i.product.title.includes('Anker 737'));
    assert.ok(ankerIntl, '1. Published Anker 737 must appear in /api/imports/products immediately');

    // Requirement 5 & 6: Supplier URL, affiliate URL, 15% markup, supplier vs MarketHub price separated
    assert.equal(ankerIntl.product.productUrl, 'https://www.aliexpress.com/item/1005009001001.html');
    assert.equal(ankerIntl.product.affiliateUrl, 'https://s.click.aliexpress.com/e/_unified1001');
    assert.equal(ankerIntl.product.supplierPrice, 100);
    assert.equal(ankerIntl.product.displayedPrice, 115);
    assert.equal(ankerIntl.product.markupPercent, 15);

    // Requirement 7: Verified FREE_TO_RWANDA is displayed accurately & passes free_shipping filter
    assert.equal(ankerIntl.product.rwandaShippingStatus, 'FREE_TO_RWANDA');
    assert.equal(ankerIntl.shipping.freeShippingEligible, true);
    assert.equal(ankerIntl.shipping.shippingVerified, true);

    const freeOnlyResp = await fetch(`${baseUrl}/api/imports/products?country=RW&currency=USD&shipping=free_shipping`);
    const freeOnlyData = (await freeOnlyResp.json()) as { items: typeof intlData.items };
    assert.ok(freeOnlyData.items.some((i) => i.product.title.includes('Anker 737')));

    // Requirement 8: Paid / unverified shipping items are NOT published as free
    assert.equal(
      freeOnlyData.items.some((i) => i.product.title.includes('Paid Freight') || i.product.title.includes('Unverified')),
      false,
      '8. Paid/unverified shipping items must never appear under free_shipping',
    );
    const paidOrUnverifiedSweep = store
      .getSweepItems()
      .filter((s) => s.title.includes('Unverified') || s.title.includes('Paid Freight'));
    assert.equal(paidOrUnverifiedSweep.length, 2);
    for (const s of paidOrUnverifiedSweep) {
      assert.equal(s.freeShippingEligible, false);
    }

    // Also explicitly test publishing an unverified-shipping item directly: publishSweepItem must NEVER mark freeShippingEligible=true
    const unverifiedItem = store.getSweepItems().find((s) => s.title.includes('Unverified'))!;
    const manualPublishedUnverified: SweepImportedProduct = await publishSweepItem(
      store,
      unverifiedItem.id,
      fx.currencies,
      'admin@markethub.rw',
    );
    assert.equal(manualPublishedUnverified.freeShippingEligible, false);
    assert.equal(manualPublishedUnverified.rwandaShippingStatus, 'SHIPPING_UNVERIFIED');
    const afterManualFreeOnly = await (
      await fetch(`${baseUrl}/api/imports/products?country=RW&currency=USD&shipping=free_shipping`)
    ).json() as { items: typeof intlData.items };
    assert.equal(
      afterManualFreeOnly.items.some((i) => i.product.title.includes('Unverified')),
      false,
      '8b. Manually published unverified-shipping item must NOT appear in free_shipping filter',
    );

    // Requirement 2 & 3: Appears in /api/products & /api/bootstrap & assigned category filter (both cat-smartphones slug & icat-* alias)
    const searchAllRes = await fetch(`${baseUrl}/api/products?q=Anker%20737&currency=USD&country=RW`);
    const searchAll = (await searchAllRes.json()) as {
      items: Array<{ product: { id: string; name: string }; listings: Array<{ currentPrice: number; affiliateUrl?: string }> }>;
    };
    assert.equal(searchAll.items.length, 1, '2. Anker 737 must appear in /api/products search results');
    assert.equal(searchAll.items[0].listings[0].currentPrice, 115);
    assert.equal(searchAll.items[0].listings[0].affiliateUrl, 'https://s.click.aliexpress.com/e/_unified1001');

    const catSearchRes = await fetch(`${baseUrl}/api/products?category=smartphones&q=Anker%20737&currency=USD&country=RW`);
    const catSearch = (await catSearchRes.json()) as { items: typeof searchAll.items };
    assert.equal(catSearch.items.length, 1, '3. Anker 737 must appear under assigned smartphones category');

    const intlCatRes = await fetch(`${baseUrl}/api/imports/products?country=RW&currency=USD&category=smartphones`);
    const intlCat = (await intlCatRes.json()) as { items: typeof intlData.items };
    assert.ok(
      intlCat.items.some((i) => i.product.title.includes('Anker 737')),
      '3b. Anker 737 must appear in /api/imports/products under category filter',
    );

    const bootstrapRes = await fetch(`${baseUrl}/api/bootstrap`);
    const bootstrapData = (await bootstrapRes.json()) as { products: Array<{ id: string; name: string }> };
    assert.ok(
      bootstrapData.products.some((p) => p.name.includes('Anker 737')),
      '2b. Anker 737 must be included in /api/bootstrap',
    );

    // Requirement 4: Product detail endpoints (/api/imports/products/:id and /api/products/:id) work consistently
    const intlDetailRes = await fetch(`${baseUrl}/api/imports/products/${encodeURIComponent(ankerIntl.product.id)}?country=RW&currency=USD`);
    assert.equal(intlDetailRes.status, 200);
    const intlDetail = (await intlDetailRes.json()) as {
      product: { id: string; supplierPrice?: number; displayedPrice?: number; affiliateUrl: string; productUrl: string };
    };
    assert.equal(intlDetail.product.displayedPrice, 115);
    assert.equal(intlDetail.product.supplierPrice, 100);
    assert.equal(intlDetail.product.affiliateUrl, 'https://s.click.aliexpress.com/e/_unified1001');

    const mktDetailRes = await fetch(
      `${baseUrl}/api/products/${encodeURIComponent(ankerIntl.product.markethubProductId!)}?currency=USD&country=RW`,
    );
    assert.equal(mktDetailRes.status, 200);
    const mktDetail = (await mktDetailRes.json()) as {
      product: { name: string };
      listings: Array<{ currentPrice: number; affiliateUrl?: string }>;
    };
    assert.ok(mktDetail.product.name.includes('Anker 737'));
    assert.equal(mktDetail.listings[0].currentPrice, 115);

    // Requirement 9: Matched canonical product (Sony WH-1000XM5) retains existing local vendor listings untouched
    const sonyAfterRes = await fetch(`${baseUrl}/api/products/prd-sony-xm5/comparison?destination=RW&currency=USD`);
    assert.equal(sonyAfterRes.status, 200);
    const sonyComp = (await sonyAfterRes.json()) as {
      comparison: { offers: Array<{ id: string; listingType: string; marketBucket: string; affiliateUrl?: string }> };
    };
    const localAfterCount = sonyComp.comparison.offers.filter(
      (o) => o.listingType !== 'international_import',
    ).length;
    const intlSonyOffers = sonyComp.comparison.offers.filter(
      (o) => o.listingType === 'international_import' && o.affiliateUrl === 'https://s.click.aliexpress.com/e/_sonyxm5aff',
    );
    assert.ok(localAfterCount >= localSonyListingCount, '9. Local vendor listings must remain intact');
    assert.equal(intlSonyOffers.length, 1, '9b. International import listing must attach once without duplicating comparison offer');

    // Requirement 10: Repeated discovery does NOT create duplicate products or listings
    const prodCountBeforeRepeat = tables.products.length;
    const lstCountBeforeRepeat = tables.listings.length;

    const repeatRes = await runAutonomousDiscoveryCycle({
      store,
      currencies: fx.currencies,
      workerId: 'test-worker-pg-2',
      triggerSource: 'admin_manual',
      idempotencyKey: 'test-pg-repeat-cycle-2',
      force: true,
      categorySlugs: ['phones-electronics'],
      fetchImpl: makeAliExpressMockFetch({
        basePriceUsd: '110.00',
        includeSonyMatch: true,
        includeUnverifiedAndPaid: false,
      }),
    });
    assert.equal(repeatRes.ok, true);
    assert.equal(tables.products.length, prodCountBeforeRepeat, '10. Repeated discovery must not insert duplicate products');
    assert.equal(tables.listings.length, lstCountBeforeRepeat, '10b. Repeated discovery must not insert duplicate listings');

    // Verify price update from repeated discovery propagated to live public endpoint ($110 * 1.15 = $126.50)
    const afterRepeatIntl = (await (await fetch(`${baseUrl}/api/imports/products?country=RW&currency=USD`)).json()) as {
      items: typeof intlData.items;
    };
    const ankerMatches = afterRepeatIntl.items.filter((i) => i.product.title.includes('Anker 737'));
    assert.equal(ankerMatches.length, 1);
    assert.equal(ankerMatches[0].product.displayedPrice, 126.5);

    // Requirement 5 (Admin Diagnostic & Idempotent Repair): Simulate a broken/missing listing link and verify check + repair
    const ankerListingIdx = tables.listings.findIndex(
      (l) => l.external_id === ankerMatches[0].product.markethubListingId,
    );
    assert.ok(ankerListingIdx >= 0);
    const [removedListing] = tables.listings.splice(ankerListingIdx, 1);

    const checkResp = await fetch(`${baseUrl}/api/admin/sweep/diagnostics/check`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(checkResp.status, 200);
    const checkJson = (await checkResp.json()) as {
      report: {
        publishedCount: number;
        visibleInPublicCatalogCount: number;
        missingFromPublicCatalogCount: number;
        healthy: boolean;
        issues: Array<{ sweepItemId: string }>;
      };
    };
    assert.equal(checkJson.report.healthy, false);
    assert.equal(checkJson.report.missingFromPublicCatalogCount, 1);

    // Run repair twice to confirm idempotency and zero duplicates
    const repairResp1 = await fetch(`${baseUrl}/api/admin/sweep/diagnostics/repair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(repairResp1.status, 200);
    const repairJson1 = (await repairResp1.json()) as {
      repairedCount: number;
      report: { healthy: boolean; missingFromPublicCatalogCount: number };
    };
    assert.equal(repairJson1.repairedCount, 1);
    assert.equal(repairJson1.report.healthy, true);
    assert.equal(repairJson1.report.missingFromPublicCatalogCount, 0);

    const listingsCountAfterRepair1 = tables.listings.length;
    const repairResp2 = await fetch(`${baseUrl}/api/admin/sweep/diagnostics/repair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const repairJson2 = (await repairResp2.json()) as { repairedCount: number };
    assert.equal(repairJson2.repairedCount, 0, 'Second repair pass must be a clean no-op');
    assert.equal(tables.listings.length, listingsCountAfterRepair1, 'Repair must not duplicate listings');
    assert.ok(tables.listings.some((l) => l.external_listing_id === removedListing.external_listing_id));

    // Requirement 12: PostgreSQL-backed data remains visible after application restart (fresh store + fresh repo + fresh app)
    const restartedBaseUrl = await restartServer();
    const afterRestartIntlResp = await fetch(`${restartedBaseUrl}/api/imports/products?country=RW&currency=USD`);
    assert.equal(afterRestartIntlResp.status, 200);
    const afterRestartIntl = (await afterRestartIntlResp.json()) as { items: typeof intlData.items };
    assert.ok(
      afterRestartIntl.items.some((i) => i.product.title.includes('Anker 737') && i.product.displayedPrice === 126.5),
      '12. PostgreSQL-backed published import must remain visible in /api/imports/products after restart',
    );

    const afterRestartProductsResp = await fetch(`${restartedBaseUrl}/api/products?q=Anker%20737&currency=USD&country=RW`);
    const afterRestartProducts = (await afterRestartProductsResp.json()) as { items: typeof searchAll.items };
    assert.equal(
      afterRestartProducts.items.length,
      1,
      '12b. PostgreSQL-backed published import must remain visible in /api/products after restart',
    );

    // Confirm diagnostic check also reads hydrated PG state cleanly after restart
    const postRestartDiag = await runImportVisibilityDiagnostics({
      store: getInternationalImportsStore(),
      currencies: fx.currencies,
    });
    assert.equal(postRestartDiag.healthy, true);
    assert.ok(postRestartDiag.visibleInPublicCatalogCount >= 2);
    assert.equal(postRestartDiag.missingFromPublicCatalogCount, 0);
  });
});

test('Manual repair utility works cleanly in DevPreview fallback as well', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  setPoolForTest(null);
  const store = new InternationalImportsStore(false);
  const fx = [
    {
      code: 'RWF' as const,
      name: 'Rwandan Franc',
      symbol: 'RWF',
      decimalPlaces: 0,
      rateFromRwf: 1,
      source: 'Test',
      updatedAt: new Date().toISOString(),
    },
    {
      code: 'USD' as const,
      name: 'US Dollar',
      symbol: '$',
      decimalPlaces: 2,
      rateFromRwf: 1 / 1380,
      source: 'Test',
      updatedAt: new Date().toISOString(),
    },
  ];
  try {
    const diag = await runImportVisibilityDiagnostics({ store, currencies: fx });
    assert.equal(diag.storageMode, 'dev_preview');
    assert.equal(diag.healthy, true);
    const repair = await repairMissingImportCatalogLinks({
      store,
      currencies: fx,
      actorEmail: 'admin@markethub.rw',
    });
    assert.equal(repair.repairedCount, 0);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
  }
});
