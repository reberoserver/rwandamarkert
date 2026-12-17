import type {
  Category,
  CurrencyInfo,
  PriceHistoryEntry,
  Product,
  ProductListing,
  ProductVariantOption,
  SweepImportedProduct,
} from '../../shared/types.ts';
import { buildCoreReferenceData } from '../../database/seed.ts';
import { isPostgresConfigured, pgQuery, withTransaction } from '../db/pool.ts';
import { convertCurrency } from '../domain.ts';
import { DevPreviewRepository } from '../repositories/dev-preview.ts';
import type { MarketHubDatabase } from '../repositories/types.ts';
import { getRepository } from '../storage.ts';

function slugifyProduct(title: string, suffix: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return `${base || 'product'}-${suffix.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
}

function extractBrand(title: string, sellerName: string | null): string {
  const known = [
    'Samsung',
    'Apple',
    'Sony',
    'Xiaomi',
    'Redmi',
    'Huawei',
    'Lenovo',
    'HP',
    'Dell',
    'Asus',
    'Anker',
    'Ugreen',
    'Baseus',
    'Logitech',
    'EcoFlow',
    'JBL',
    'Philips',
    'Bosch',
    'Makita',
  ];
  const lower = title.toLowerCase();
  const hit = known.find((b) => lower.includes(b.toLowerCase()));
  if (hit) return hit;
  if (sellerName && sellerName.trim()) {
    return sellerName.trim().slice(0, 40);
  }
  return 'Global Direct';
}

function toProductVariants(item: SweepImportedProduct): ProductVariantOption[] {
  return (item.variants ?? []).map((v, idx) => {
    const sku = v.sku || `${item.supplierProductId}-VAR-${idx + 1}`;
    const label = [v.color, v.size, v.sku].filter(Boolean).join(' · ') || `Option ${idx + 1}`;
    const variantPrice =
      v.supplierPrice && v.supplierPrice > 0
        ? Number((v.supplierPrice * (1 + item.markupPercent / 100)).toFixed(2))
        : item.displayedPrice;
    return {
      id: `var-${sku}`,
      sku,
      label,
      color: v.color,
      size: v.size,
      price: variantPrice,
      stockQuantity: v.stockQuantity ?? 10,
      imageUrl: v.imageUrl || item.imageUrl || undefined,
    };
  });
}

const CATEGORY_EQUIVALENT_GROUPS: string[][] = [
  ['cat-smartphones', 'smartphones', 'icat-smartphones', 'icat-electronics', 'power-and-charging', 'electronics', 'icat-wearables', 'smart-wearables'],
  ['cat-laptops', 'laptops', 'icat-computing', 'computing-peripherals'],
  ['cat-audio', 'audio', 'icat-audio-video', 'audio-and-projection'],
  ['cat-energy', 'solar-energy', 'cat-solar', 'icat-solar', 'solar-and-backup-power'],
  ['cat-coffee', 'rwanda-origin', 'cat-agro'],
  ['cat-appliances', 'home-appliances', 'icat-appliances'],
  ['cat-fashion', 'fashion-clothing', 'icat-fashion'],
  ['cat-shoes', 'shoes-accessories', 'icat-shoes'],
  ['cat-beauty', 'beauty-personal-care', 'icat-beauty'],
  ['cat-baby', 'baby-childrens-products', 'icat-baby'],
  ['cat-sports', 'sports-outdoor', 'icat-sports'],
  ['cat-automotive', 'automotive-accessories', 'icat-automotive'],
  ['cat-tools', 'tools-hardware', 'icat-tools'],
  ['cat-toys', 'toys-hobbies', 'icat-toys'],
  ['cat-office', 'office-supplies', 'icat-office'],
  ['cat-pets', 'pet-supplies', 'icat-pets'],
];

export function getEquivalentCategoryTokens(token: string): string[] {
  const clean = token.trim().toLowerCase();
  if (!clean) return [];
  const tokens = new Set<string>([clean]);
  for (const group of CATEGORY_EQUIVALENT_GROUPS) {
    if (group.includes(clean)) {
      for (const item of group) tokens.add(item);
    }
  }
  return Array.from(tokens);
}

export function resolveCanonicalCategoryIdAndSlug(
  idOrSlug: string,
  categories: Category[],
): Category | undefined {
  const clean = idOrSlug.trim().toLowerCase();
  if (!clean) return undefined;
  const direct = categories.find(
    (c) => c.id.toLowerCase() === clean || c.slug.toLowerCase() === clean,
  );
  if (direct) return direct;
  const equivalents = getEquivalentCategoryTokens(clean);
  return categories.find(
    (c) => equivalents.includes(c.id.toLowerCase()) || equivalents.includes(c.slug.toLowerCase()),
  );
}

export function resolveActiveDevDb(explicitDevDb?: MarketHubDatabase | null): {
  db: MarketHubDatabase | null;
  save: () => void;
} {
  if (explicitDevDb) {
    return { db: explicitDevDb, save: () => undefined };
  }
  if (isPostgresConfigured()) {
    return { db: null, save: () => undefined };
  }
  const repo = getRepository();
  if (repo.mode === 'dev_preview') {
    const devRepo = repo as DevPreviewRepository;
    const db = devRepo.getInternalDb();
    return { db, save: () => devRepo.saveInternalDb(db) };
  }
  return { db: null, save: () => undefined };
}

/**
 * Loads canonical MarketHub categories (preserving single unified taxonomy across DB & preview).
 */
export async function listCanonicalCategories(explicitDevDb?: MarketHubDatabase | null): Promise<Category[]> {
  if (isPostgresConfigured()) {
    const res = await pgQuery<{ external_id: string | null; id: number; slug: string; name: string; sort_order: number }>(
      `SELECT external_id, id, slug, name, sort_order FROM product_categories ORDER BY sort_order, id`,
    );
    if (res.rowCount && res.rowCount > 0) {
      return res.rows.map((r) => ({
        id: String(r.external_id || r.id),
        slug: String(r.slug),
        name: String(r.name),
        sortOrder: Number(r.sort_order),
      }));
    }
  }
  const { db } = resolveActiveDevDb(explicitDevDb);
  if (db?.categories?.length) {
    return [...db.categories];
  }
  return buildCoreReferenceData().categories;
}

/**
 * Loads existing approved canonical products for duplicate & canonical match evaluation.
 */
export async function listCanonicalProductsForMatching(explicitDevDb?: MarketHubDatabase | null): Promise<Product[]> {
  if (isPostgresConfigured()) {
    const res = await pgQuery(
      `SELECT COALESCE(p.external_id, p.id::text) AS ext_id, p.canonical_slug, p.name, p.brand,
              COALESCE(p.model_code, '') AS model_code, p.normalized_specs_key,
              COALESCE(c.external_id, c.id::text) AS category_ext_id, p.description,
              p.specs_json, p.search_count, p.view_count, p.is_approved, p.created_at, p.updated_at,
              COALESCE((
                SELECT json_agg(pi.image_url ORDER BY pi.is_primary DESC, pi.sort_order ASC)
                FROM product_images pi WHERE pi.product_id = p.id
              ), '[]'::json) AS images
       FROM products p
       JOIN product_categories c ON c.id = p.category_id
       WHERE p.deleted_at IS NULL AND p.is_approved = TRUE
       ORDER BY p.search_count DESC, p.created_at DESC
       LIMIT 1000`,
    );
    return res.rows.map((r) => {
      const specs = (r.specs_json as Record<string, string>) ?? {};
      return {
        id: String(r.ext_id),
        canonicalSlug: String(r.canonical_slug),
        name: String(r.name),
        brand: String(r.brand),
        modelCode: String(r.model_code),
        gtin: specs.GTIN || undefined,
        normalizedSpecsKey: String(r.normalized_specs_key),
        categoryId: String(r.category_ext_id),
        description: String(r.description),
        images: Array.isArray(r.images) ? (r.images as string[]) : [],
        specs,
        searchCount: Number(r.search_count ?? 0),
        viewCount: Number(r.view_count ?? 0),
        isApproved: Boolean(r.is_approved),
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString(),
      };
    });
  }

  const { db } = resolveActiveDevDb(explicitDevDb);
  return db ? [...db.products] : [];
}

/**
 * Publishes or refreshes a verified AliExpress/Sweep item into the unified MarketHub catalog:
 * - Creates or updates ONLY MarketHub's separate `ProductListing` (`listingType: 'international_import'`).
 * - Never overwrites or mutates local vendor listings or prices when attached to a canonical product.
 * - Keeps Home, Search, Categories, Product Detail, Price Comparison, and International Imports unified.
 */
export async function syncUnifiedCatalogItem(input: {
  item: SweepImportedProduct;
  currencies: CurrencyInfo[];
  matchedCanonicalProductId?: string | null;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<{ productId: string; listingId: string }> {
  const { item, currencies, matchedCanonicalProductId } = input;
  const now = item.lastCheckedAt || new Date().toISOString();
  const isLive =
    item.isPublished &&
    item.importStatus === 'published' &&
    item.availability !== 'unavailable' &&
    item.availability !== 'out_of_stock';

  const freeShippingVerified =
    item.freeShippingEligible && item.rwandaShippingStatus === 'FREE_TO_RWANDA';
  const listingExtId = item.markethubListingId || `lst-sweep-${item.id}`;
  const targetProductExtId =
    matchedCanonicalProductId ||
    item.markethubProductId ||
    `prd-sweep-${item.id}`;

  const deliveryDestinations = freeShippingVerified
    ? ['Rwanda (Free Shipping Verified)', 'Kigali City Pickup & Home Delivery']
    : [`${item.shippingDestination} International Courier`];

  const brand = extractBrand(item.title, item.sellerName);
  const specs: Record<string, string> = {
    Brand: brand,
    Supplier: item.sellerName || (item.supplierPlatform === 'aliexpress' ? 'AliExpress Official Seller' : 'International Partner'),
    ShippingToRwanda: freeShippingVerified ? 'FREE SHIPPING TO RWANDA' : item.rwandaShippingStatus,
    ShippingMethod: item.shippingMethod || 'International Standard',
    ...(item.gtin ? { GTIN: item.gtin } : {}),
    ...(item.sku ? { SKU: item.sku } : {}),
  };

  if (isPostgresConfigured()) {
    return withTransaction(async (client) => {
      // 1. Ensure marketplace row exists for AliExpress Affiliate International Imports
      const mktSlug = item.supplierPlatform === 'aliexpress' ? 'aliexpress-affiliate' : 'intl-partner-feed';
      const mktName = item.supplierPlatform === 'aliexpress' ? 'AliExpress Global Free-RW' : 'Authorized Import Feed';
      const mktRes = await client.query<{ id: number }>(
        `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
         VALUES ($1, $2, $3, 'RW', 'official_api', 'active', 'Authorized affiliate / partner API integration', TRUE)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [
          mktSlug,
          mktName,
          item.supplierPlatform === 'aliexpress' ? 'https://www.aliexpress.com' : 'https://markethub.rw',
        ],
      );
      const pgMarketplaceId = mktRes.rows[0].id;

      // 2. Resolve canonical PG product_categories.id cleanly (including icat-* -> cat-* mapping)
      const catTokens = Array.from(
        new Set([
          ...getEquivalentCategoryTokens(item.categoryId),
          ...getEquivalentCategoryTokens(item.categorySlug),
        ]),
      );
      const catRes = await client.query<{ id: number }>(
        `SELECT id FROM product_categories
         WHERE LOWER(COALESCE(external_id, '')) = ANY($1::text[])
            OR LOWER(slug) = ANY($1::text[])
         ORDER BY CASE
           WHEN LOWER(COALESCE(external_id, '')) = LOWER($2) OR LOWER(slug) = LOWER($3) THEN 0
           ELSE 1
         END, sort_order, id
         LIMIT 1`,
        [catTokens, item.categoryId, item.categorySlug],
      );
      let pgCategoryId: number;
      if (catRes.rowCount && catRes.rows[0]) {
        pgCategoryId = catRes.rows[0].id;
      } else {
        const fallbackCat = await client.query<{ id: number }>(`SELECT id FROM product_categories ORDER BY sort_order, id LIMIT 1`);
        if (!fallbackCat.rowCount) {
          throw new Error('Cannot publish to unified PG catalog: no rows in product_categories.');
        }
        pgCategoryId = fallbackCat.rows[0].id;
      }

      // 3. Resolve existing canonical product OR create a new canonical product (deduplicated by external_id or canonical_slug)
      let pgProductId: number;
      let resolvedProductExtId = targetProductExtId;
      const candidateSlug = slugifyProduct(item.title, item.supplierProductId);
      const existingProdRes = await client.query<{ id: number; external_id: string | null }>(
        matchedCanonicalProductId
          ? `SELECT id, COALESCE(external_id, id::text) AS external_id FROM products
             WHERE (external_id = $1 OR id::text = $1) AND deleted_at IS NULL LIMIT 1`
          : `SELECT id, COALESCE(external_id, id::text) AS external_id FROM products
             WHERE (external_id = $1 OR id::text = $1 OR canonical_slug = $2) LIMIT 1`,
        matchedCanonicalProductId ? [targetProductExtId] : [targetProductExtId, candidateSlug],
      );

      if (existingProdRes.rowCount && existingProdRes.rows[0]) {
        pgProductId = existingProdRes.rows[0].id;
        resolvedProductExtId = String(existingProdRes.rows[0].external_id);
        // Only update own sweep-created canonical product metadata (never mutate vendor/seeded canonical products!)
        if (resolvedProductExtId.startsWith('prd-sweep-')) {
          await client.query(
            `UPDATE products
             SET name = $2, description = $3, category_id = $4, specs_json = $5::jsonb,
                 is_approved = $6, deleted_at = NULL, updated_at = NOW()
             WHERE id = $1`,
            [pgProductId, item.title, item.description || item.title, pgCategoryId, JSON.stringify(specs), isLive],
          );
        }
      } else {
        const insProd = await client.query<{ id: number; external_id: string | null }>(
          `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, is_approved)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
           ON CONFLICT (canonical_slug) DO UPDATE SET
             name = CASE WHEN COALESCE(products.external_id, '') LIKE 'prd-sweep-%' THEN EXCLUDED.name ELSE products.name END,
             description = CASE WHEN COALESCE(products.external_id, '') LIKE 'prd-sweep-%' THEN EXCLUDED.description ELSE products.description END,
             is_approved = CASE WHEN COALESCE(products.external_id, '') LIKE 'prd-sweep-%' THEN EXCLUDED.is_approved ELSE products.is_approved END,
             deleted_at = NULL,
             updated_at = NOW()
           RETURNING id, COALESCE(external_id, id::text) AS external_id`,
          [
            targetProductExtId,
            candidateSlug,
            item.title,
            brand,
            item.sku || item.supplierProductId,
            `${brand.toLowerCase()}|${item.supplierProductId.toLowerCase()}`,
            pgCategoryId,
            item.description || item.title,
            JSON.stringify(specs),
            isLive,
          ],
        );
        pgProductId = insProd.rows[0].id;
        resolvedProductExtId = String(insProd.rows[0].external_id || targetProductExtId);
      }

      if (item.imageUrl && (!matchedCanonicalProductId || resolvedProductExtId.startsWith('prd-sweep-'))) {
        await client.query(
          `INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order)
           SELECT $1, $2, $3, TRUE, 0
           WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_id = $1 AND image_url = $2)`,
          [pgProductId, item.imageUrl, item.title.slice(0, 200)],
        );
      }

      // 4. Upsert separate MarketHub ProductListing (deduplicated by external_id OR (marketplace_id, external_listing_id))
      const prevLstRes = await client.query<{
        id: number;
        external_id: string | null;
        current_price: string;
        availability: string;
      }>(
        `SELECT id, COALESCE(external_id, id::text) AS external_id, current_price::text, availability
         FROM product_listings
         WHERE external_id = $1
            OR (marketplace_id = $2 AND LOWER(COALESCE(external_listing_id, '')) = LOWER($3) AND listing_type = 'international_import')
         ORDER BY CASE WHEN external_id = $1 THEN 0 ELSE 1 END, id ASC
         LIMIT 1`,
        [listingExtId, pgMarketplaceId, item.supplierProductId],
      );
      const resolvedListingExtId = prevLstRes.rowCount && prevLstRes.rows[0].external_id
        ? String(prevLstRes.rows[0].external_id)
        : listingExtId;
      const prevPrice = prevLstRes.rowCount ? Number(prevLstRes.rows[0].current_price) : null;
      const prevAvail = prevLstRes.rowCount ? (prevLstRes.rows[0].availability as ProductListing['availability']) : null;

      const insLst = await client.query<{ id: number }>(
        `INSERT INTO product_listings (
           external_id, product_id, marketplace_id, external_listing_id,
           seller_name, seller_location, country_code, seller_country_code,
           available_countries, delivery_destinations, listing_type, raw_title,
           product_url, image_url, gtin, model_number, variants_json,
           condition, availability, stock_quantity, current_price, original_price,
           currency_code, data_provenance, purchase_channel, is_sponsored, is_approved,
           free_shipping_eligible, rwanda_shipping_status, shipping_cost, shipping_currency,
           shipping_verified_at, affiliate_url, supplier_price, supplier_currency, markup_percent,
           affiliate_commission_rate, fx_rate_used, fx_converted_at,
           estimated_delivery_min_days, estimated_delivery_max_days, seller_rating, review_count,
           last_verified_at, last_scanned_at, deleted_at
         ) VALUES (
           $1, $2, $3, $4,
           $5, 'International Direct (Ships to Rwanda)', 'RW', 'RW',
           $6::jsonb, $7::jsonb, 'international_import', $8,
           $9, $10, $11, $12, $13::jsonb,
           'new', $14, $15, $16, $17,
           $18, 'authorized_feed', 'external_seller', FALSE, $19,
           $20, $21, $22, $23,
           $24, $25, $26, $27, $28,
           $29, $30, $31,
           $32, $33, $34, $35,
           $36, $36, NULL
         )
         ON CONFLICT (external_id) DO UPDATE SET
           product_id = EXCLUDED.product_id,
           raw_title = EXCLUDED.raw_title,
           product_url = EXCLUDED.product_url,
           image_url = EXCLUDED.image_url,
           variants_json = EXCLUDED.variants_json,
           availability = EXCLUDED.availability,
           stock_quantity = EXCLUDED.stock_quantity,
           current_price = EXCLUDED.current_price,
           original_price = EXCLUDED.original_price,
           currency_code = EXCLUDED.currency_code,
           is_approved = EXCLUDED.is_approved,
           delivery_destinations = EXCLUDED.delivery_destinations,
           free_shipping_eligible = EXCLUDED.free_shipping_eligible,
           rwanda_shipping_status = EXCLUDED.rwanda_shipping_status,
           shipping_cost = EXCLUDED.shipping_cost,
           shipping_currency = EXCLUDED.shipping_currency,
           shipping_verified_at = EXCLUDED.shipping_verified_at,
           affiliate_url = EXCLUDED.affiliate_url,
           supplier_price = EXCLUDED.supplier_price,
           supplier_currency = EXCLUDED.supplier_currency,
           markup_percent = EXCLUDED.markup_percent,
           affiliate_commission_rate = EXCLUDED.affiliate_commission_rate,
           fx_rate_used = EXCLUDED.fx_rate_used,
           fx_converted_at = EXCLUDED.fx_converted_at,
           estimated_delivery_min_days = EXCLUDED.estimated_delivery_min_days,
           estimated_delivery_max_days = EXCLUDED.estimated_delivery_max_days,
           seller_rating = EXCLUDED.seller_rating,
           review_count = EXCLUDED.review_count,
           last_verified_at = EXCLUDED.last_verified_at,
           last_scanned_at = EXCLUDED.last_scanned_at,
           deleted_at = NULL,
           updated_at = NOW()
         RETURNING id`,
        [
          resolvedListingExtId,
          pgProductId,
          pgMarketplaceId,
          item.supplierProductId,
          item.sellerName || 'AliExpress Verified Seller',
          JSON.stringify(['RW']),
          JSON.stringify(deliveryDestinations),
          item.title,
          item.sourceUrl,
          item.imageUrl || null,
          item.gtin,
          item.sku || item.supplierProductId,
          JSON.stringify(toProductVariants(item)),
          item.availability,
          item.stockQuantity,
          item.displayedPrice,
          item.supplierPrice,
          item.displayedCurrency,
          isLive,
          freeShippingVerified,
          item.rwandaShippingStatus,
          item.shippingCost,
          item.shippingCurrency,
          now,
          item.affiliateUrl,
          item.supplierPrice,
          item.supplierCurrency,
          item.markupPercent,
          item.affiliateCommissionRate ?? null,
          item.fxRateUsed ?? null,
          item.fxConvertedAt ?? now,
          item.estimatedDeliveryMinDays,
          item.estimatedDeliveryMaxDays,
          item.sellerRating,
          item.reviewCount ?? null,
          now,
        ],
      );
      const pgListingId = insLst.rows[0].id;

      // 5. Append price_history on creation or price/availability transition
      if (prevPrice === null || Math.abs(prevPrice - item.displayedPrice) >= 0.01 || prevAvail !== item.availability) {
        const normalizedRwf = Math.round(convertCurrency(item.displayedPrice, item.displayedCurrency, 'RWF', currencies));
        const normalizedUsd = Number(convertCurrency(item.displayedPrice, item.displayedCurrency, 'USD', currencies).toFixed(4));
        await client.query(
          `INSERT INTO price_history (
             external_id, listing_id, product_id, country_code, previous_price, new_price, price,
             original_currency, currency_code, normalized_currency, normalized_rwf, normalized_usd,
             source, availability_before, availability_after, recorded_at
           ) VALUES ($1,$2,$3,'RW',$4,$5,$5,$6,$6,'RWF',$7,$8,$9,$10,$11,$12)`,
          [
            `ph-sweep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pgListingId,
            pgProductId,
            prevPrice,
            item.displayedPrice,
            item.displayedCurrency,
            normalizedRwf,
            normalizedUsd,
            `${item.sellerName || 'AliExpress'} (+${item.markupPercent}% markup)`,
            prevAvail,
            item.availability,
            now,
          ],
        );
      }

      return { productId: resolvedProductExtId, listingId: resolvedListingExtId };
    });
  }

  // DevPreviewRepository mode
  const { db, save } = resolveActiveDevDb(input.explicitDevDb);
  if (!db) {
    return { productId: targetProductExtId, listingId: listingExtId };
  }

  const canonicalCategory =
    resolveCanonicalCategoryIdAndSlug(item.categoryId, db.categories) ??
    resolveCanonicalCategoryIdAndSlug(item.categorySlug, db.categories);
  const resolvedCategoryId = canonicalCategory?.id ?? item.categoryId;

  const candidateSlug = slugifyProduct(item.title, item.supplierProductId);
  const existingProductIdx = matchedCanonicalProductId
    ? db.products.findIndex((p) => p.id === targetProductExtId)
    : db.products.findIndex((p) => p.id === targetProductExtId || p.canonicalSlug === candidateSlug);
  const resolvedProductId =
    existingProductIdx >= 0 ? db.products[existingProductIdx].id : targetProductExtId;

  if (existingProductIdx === -1) {
    const newProduct: Product = {
      id: resolvedProductId,
      canonicalSlug: candidateSlug,
      name: item.title,
      brand,
      modelCode: item.sku || item.supplierProductId,
      gtin: item.gtin ?? undefined,
      normalizedSpecsKey: `${brand.toLowerCase()}|${item.supplierProductId.toLowerCase()}`,
      categoryId: resolvedCategoryId,
      description: item.description || item.title,
      images: item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : [],
      specs,
      searchCount: 0,
      viewCount: 0,
      isApproved: isLive,
      createdAt: now,
      updatedAt: now,
    };
    db.products.unshift(newProduct);
  } else if (resolvedProductId.startsWith('prd-sweep-')) {
    const cur = db.products[existingProductIdx];
    db.products[existingProductIdx] = {
      ...cur,
      name: item.title,
      brand,
      categoryId: resolvedCategoryId,
      description: item.description || cur.description,
      images: item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : cur.images,
      specs,
      isApproved: isLive,
      updatedAt: now,
    };
  }

  const devMarketplaceId = item.supplierPlatform === 'aliexpress' ? 'con-aliexpress-intl' : 'con-partner-feed';
  const existingLstIdx = db.listings.findIndex(
    (l) =>
      l.id === listingExtId ||
      (l.listingType === 'international_import' &&
        l.marketplaceId === devMarketplaceId &&
        Boolean(l.externalListingId) &&
        l.externalListingId!.toLowerCase() === item.supplierProductId.toLowerCase()),
  );
  const resolvedListingId = existingLstIdx >= 0 ? db.listings[existingLstIdx].id : listingExtId;
  const prevLst = existingLstIdx >= 0 ? db.listings[existingLstIdx] : null;
  const nextListing: ProductListing = {
    id: resolvedListingId,
    productId: resolvedProductId,
    marketplaceId: devMarketplaceId,
    externalListingId: item.supplierProductId,
    sellerName: item.sellerName || 'AliExpress Verified Seller',
    sellerLocation: 'International Direct (Ships to Rwanda)',
    countryCode: 'RW',
    sellerCountryCode: 'RW',
    availableCountries: ['RW'],
    deliveryDestinations,
    listingType: 'international_import',
    rawTitle: item.title,
    gtin: item.gtin ?? undefined,
    modelNumber: item.sku ?? item.supplierProductId,
    productUrl: item.sourceUrl,
    affiliateUrl: item.affiliateUrl,
    imageUrl: item.imageUrl || undefined,
    condition: 'new',
    availability: item.availability,
    stockQuantity: item.stockQuantity,
    currentPrice: item.displayedPrice,
    originalPrice: item.supplierPrice,
    currencyCode: item.displayedCurrency,
    dataProvenance: 'authorized_feed',
    purchaseChannel: 'external_seller',
    isSponsored: false,
    isApproved: isLive,
    variants: toProductVariants(item),
    freeShippingEligible: freeShippingVerified,
    rwandaShippingStatus: item.rwandaShippingStatus,
    shippingCost: item.shippingCost,
    shippingCurrency: item.shippingCurrency,
    shippingVerifiedAt: now,
    supplierPrice: item.supplierPrice,
    supplierCurrency: item.supplierCurrency,
    markupPercent: item.markupPercent,
    affiliateCommissionRate: item.affiliateCommissionRate ?? null,
    fxRateUsed: item.fxRateUsed ?? null,
    fxConvertedAt: item.fxConvertedAt ?? now,
    estimatedDeliveryMinDays: item.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: item.estimatedDeliveryMaxDays,
    sellerRating: item.sellerRating,
    reviewCount: item.reviewCount ?? null,
    lastVerifiedAt: now,
    lastScannedAt: now,
    createdAt: prevLst?.createdAt ?? now,
  };

  if (existingLstIdx >= 0) {
    db.listings[existingLstIdx] = nextListing;
  } else {
    db.listings.unshift(nextListing);
  }

  if (
    !prevLst ||
    Math.abs(prevLst.currentPrice - nextListing.currentPrice) >= 0.01 ||
    prevLst.availability !== nextListing.availability
  ) {
    const normalizedRwf = Math.round(
      convertCurrency(item.displayedPrice, item.displayedCurrency, 'RWF', currencies),
    );
    const histEntry: PriceHistoryEntry = {
      id: `ph-sweep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      listingId: resolvedListingId,
      productId: resolvedProductId,
      countryCode: 'RW',
      previousPrice: prevLst?.currentPrice ?? null,
      newPrice: nextListing.currentPrice,
      price: nextListing.currentPrice,
      originalCurrency: nextListing.currencyCode,
      currencyCode: nextListing.currencyCode,
      normalizedCurrency: 'RWF',
      normalizedRwf,
      source: `${nextListing.sellerName} (+${item.markupPercent}% markup)`,
      availabilityBefore: prevLst?.availability ?? null,
      availabilityAfter: nextListing.availability,
      recordedAt: now,
    };
    db.priceHistory.push(histEntry);
  }

  save();
  return { productId: resolvedProductId, listingId: resolvedListingId };
}

/**
 * Deactivates or hides an AliExpress / swept listing in the unified catalog without deleting price history.
 */
export async function deactivateUnifiedCatalogItem(input: {
  item: SweepImportedProduct;
  reason?: string;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<void> {
  const { item } = input;
  const listingExtId = item.markethubListingId || `lst-sweep-${item.id}`;
  const productExtId = item.markethubProductId || `prd-sweep-${item.id}`;

  if (isPostgresConfigured()) {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE product_listings
         SET availability = $2,
             is_approved = FALSE,
             free_shipping_eligible = $3,
             rwanda_shipping_status = $4,
             updated_at = NOW()
         WHERE external_id = $1`,
        [
          listingExtId,
          item.availability,
          Boolean(item.freeShippingEligible && item.rwandaShippingStatus === 'FREE_TO_RWANDA'),
          item.rwandaShippingStatus,
        ],
      );
      if (productExtId.startsWith('prd-sweep-')) {
        await client.query(
          `UPDATE products SET is_approved = FALSE, updated_at = NOW() WHERE external_id = $1`,
          [productExtId],
        );
      }
    });
    return;
  }

  const { db, save } = resolveActiveDevDb(input.explicitDevDb);
  if (!db) return;

  const lstIdx = db.listings.findIndex((l) => l.id === listingExtId);
  if (lstIdx >= 0) {
    db.listings[lstIdx] = {
      ...db.listings[lstIdx],
      availability: item.availability,
      isApproved: false,
      freeShippingEligible: Boolean(item.freeShippingEligible && item.rwandaShippingStatus === 'FREE_TO_RWANDA'),
      rwandaShippingStatus: item.rwandaShippingStatus,
      lastVerifiedAt: item.lastCheckedAt,
    };
  }
  if (productExtId.startsWith('prd-sweep-')) {
    const prodIdx = db.products.findIndex((p) => p.id === productExtId);
    if (prodIdx >= 0) {
      const hasOtherActiveListings = db.listings.some(
        (l) => l.productId === productExtId && l.id !== listingExtId && l.isApproved,
      );
      if (!hasOtherActiveListings) {
        db.products[prodIdx] = {
          ...db.products[prodIdx],
          isApproved: false,
          updatedAt: item.lastCheckedAt,
        };
      }
    }
  }
  save();
}
