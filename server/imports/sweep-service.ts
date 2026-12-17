import type {
  AvailabilityStatus,
  CurrencyCode,
  CurrencyInfo,
  EastAfricaImportCountry,
  InternationalCategory,
  InternationalImportProduct,
  RwandaShippingStatus,
  SweepConfig,
  SweepImportedProduct,
  SweepJob,
  SweepMonitorAlert,
  SweepPublishMode,
  SweepRoundingMode,
} from '../../shared/types.ts';
import {
  canonicalizeProductUrl,
  convertCurrency,
  validateGtin,
  validateSafeExternalUrl,
} from '../domain.ts';
import { isPostgresConfigured, pgQuery } from '../db/pool.ts';
import {
  calculateSweepPricing,
  resolveEffectiveMarkupPercent,
} from './markup.ts';
import { evaluateRwandaShipping } from './shipping-verifier.ts';
import type { InternationalImportsStore } from './store.ts';
import {
  defaultSweepConnectorRegistry,
  defaultSweepRateLimiter,
  detectSweepSource,
  stripHtmlAndScripts,
  validateSafeImageUrl,
  validateSweepUrl,
  type RawExtractedSweepItem,
  type SweepConnectorRegistry,
  type SweepHttpTransport,
  type SweepRateLimiter,
} from './sweep-connectors.ts';

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function resolveCategoryMatch(
  categories: InternationalCategory[],
  categoryIdOverride?: string,
  hint?: string,
): InternationalCategory {
  if (categoryIdOverride) {
    const found = categories.find((c) => c.id === categoryIdOverride || c.slug === categoryIdOverride);
    if (found) return found;
  }
  const cleanHint = (hint ?? '').trim().toLowerCase();
  if (cleanHint) {
    const exact = categories.find(
      (c) => c.name.toLowerCase().includes(cleanHint) || cleanHint.includes(c.slug.replace(/-/g, ' ')),
    );
    if (exact) return exact;
    if (/watch|wearable|band|ring/.test(cleanHint)) {
      const cat = categories.find((c) => c.slug === 'smart-wearables');
      if (cat) return cat;
    }
    if (/audio|speaker|headphone|projector|earbud/.test(cleanHint)) {
      const cat = categories.find((c) => c.slug === 'audio-and-projection');
      if (cat) return cat;
    }
    if (/solar|inverter|battery|panel/.test(cleanHint)) {
      const cat = categories.find((c) => c.slug === 'solar-and-backup-power');
      if (cat) return cat;
    }
    if (/laptop|keyboard|mouse|usb|hub|monitor|comput/.test(cleanHint)) {
      const cat = categories.find((c) => c.slug === 'computing-peripherals');
      if (cat) return cat;
    }
  }
  return categories[0] ?? {
    id: 'icat-electronics',
    slug: 'power-and-charging',
    name: 'Power & GaN Charging',
    aliexpressCategoryId: '509',
    isActive: true,
    displayOrder: 1,
  };
}

/**
 * Validates whether a swept product passes strict AUTO_PUBLISH eligibility rules:
 * - Complete, valid info (title >= 3 chars, valid supplier & displayed price > 0, valid HTTPS product URL)
 * - Available status (in_stock or low_stock)
 * - No duplicates
 * - Valid image URL (if supplied, must be valid HTTPS)
 * - Verified shipping if advertised free (`freeShippingEligible === true` requires `rwandaShippingStatus === 'FREE_TO_RWANDA'`)
 * - Optional admin gate: require verified FREE_TO_RWANDA for auto-publishing
 */
export function validateAutoPublishEligibility(
  item: SweepImportedProduct,
  config: SweepConfig,
  options: { allowMissingImage?: boolean } = {},
): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (item.isDuplicate) {
    reasons.push('Duplicate source product detected; cannot auto-publish duplicate.');
  }
  if (!item.title || item.title.trim().length < 3) {
    reasons.push('Product title is missing or too short.');
  }
  if (!validateSafeExternalUrl(item.sourceUrl, { allowLocalhost: false }).valid) {
    reasons.push('Product source URL failed security validation.');
  }
  if (!Number.isFinite(item.supplierPrice) || item.supplierPrice <= 0) {
    reasons.push('Supplier price must be greater than zero.');
  }
  if (!Number.isFinite(item.displayedPrice) || item.displayedPrice < item.supplierPrice) {
    reasons.push('MarketHub displayed price must equal or exceed supplier price.');
  }
  if (item.availability === 'out_of_stock' || item.availability === 'unavailable') {
    reasons.push(`Product availability is "${item.availability}".`);
  }
  if (item.imageUrl && !validateSafeImageUrl(item.imageUrl)) {
    reasons.push('Product image URL failed HTTPS safety validation.');
  } else if (!options.allowMissingImage && !item.imageUrl) {
    reasons.push('Verified HTTPS product image URL is required for automatic publishing.');
  }
  if (item.freeShippingEligible && item.rwandaShippingStatus !== 'FREE_TO_RWANDA') {
    reasons.push('Free shipping cannot be advertised unless strictly verified for Rwanda.');
  }
  if (config.autoPublishRequireFreeRwanda && item.rwandaShippingStatus !== 'FREE_TO_RWANDA') {
    reasons.push('Auto-publish requires verified FREE_TO_RWANDA shipping under current policy.');
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

export function findDuplicateSweepItem(
  existingItems: SweepImportedProduct[],
  candidate: {
    supplierId: string;
    supplierProductId: string;
    canonicalUrl: string;
    gtin: string | null;
  },
): SweepImportedProduct | undefined {
  const validGtin = validateGtin(candidate.gtin ?? undefined);
  return existingItems.find((existing) => {
    if (existing.isDuplicate) return false;
    if (
      existing.supplierId === candidate.supplierId &&
      existing.supplierProductId.toLowerCase() === candidate.supplierProductId.toLowerCase()
    ) {
      return true;
    }
    if (existing.canonicalUrl && candidate.canonicalUrl && existing.canonicalUrl === candidate.canonicalUrl) {
      return true;
    }
    if (validGtin && existing.gtin && validateGtin(existing.gtin) === validGtin) {
      return true;
    }
    return false;
  });
}

export function toInternationalImportProduct(
  item: SweepImportedProduct,
  supplierName: string,
  currencies: CurrencyInfo[],
): InternationalImportProduct {
  const supplierPriceUsd = convertCurrency(item.supplierPrice, item.supplierCurrency, 'USD', currencies);
  const shippingEval = evaluateRwandaShipping({
    destinationCountry: item.shippingDestination,
    shipsToDestination: item.rwandaShippingStatus !== 'SHIPPING_UNAVAILABLE',
    shippingVerified:
      item.rwandaShippingStatus === 'FREE_TO_RWANDA' || item.rwandaShippingStatus === 'PAID_SHIPPING',
    shippingCost: item.shippingCost,
    shippingCurrency: item.shippingCurrency,
    freeShippingEligible: item.freeShippingEligible,
    freeShippingCondition: item.freeShippingCondition,
    freeShippingMinOrderUsd: item.freeShippingMinOrderUsd,
    freeShippingMinQuantity: item.freeShippingMinQuantity,
    supplierPriceUsd,
    carrierOrMethod: item.shippingMethod,
    deliveryRestrictions: item.deliveryRestrictions,
    estimatedDeliveryMinDays: item.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: item.estimatedDeliveryMaxDays,
    lastVerifiedAt: item.lastCheckedAt,
  });

  return {
    id: item.publishedProductId || `intl-sweep-${item.id}`,
    externalProductId: item.supplierProductId,
    supplierId: item.supplierId,
    supplierName,
    isDemo: false,
    title: item.title,
    description: item.description,
    imageUrl: item.imageUrl,
    images: item.images,
    categoryId: item.categoryId,
    categorySlug: item.categorySlug,
    categoryName: item.categoryName,
    // Storefront base price equals MarketHub displayed price (supplier price + automatic markup)
    originalPrice: item.displayedPrice,
    originalCurrency: item.displayedCurrency,
    supplierPrice: item.supplierPrice,
    supplierCurrency: item.supplierCurrency,
    markupPercent: item.markupPercent,
    markupAmount: item.markupAmount,
    displayedPrice: item.displayedPrice,
    rwandaShippingStatus: item.rwandaShippingStatus,
    sellerName: item.sellerName,
    sellerRating: item.sellerRating,
    sku: item.sku,
    gtin: item.gtin,
    variants: item.variants,
    availableSizes: item.availableSizes,
    availableColors: item.availableColors,
    stockQuantity: item.stockQuantity,
    isSweepImported: true,
    isPublished: item.isPublished && item.importStatus === 'published',
    productUrl: item.sourceUrl,
    affiliateUrl: item.affiliateUrl,
    availability: item.availability,
    rating: item.sellerRating,
    orderVolume: null,
    lastVerifiedAt: item.lastCheckedAt,
    shippingOptions: {
      [item.shippingDestination]: shippingEval.shippingOption,
    },
  };
}

async function bestEffortSyncSweepToPostgres(input: {
  config?: SweepConfig;
  job?: SweepJob;
  item?: SweepImportedProduct;
  alert?: SweepMonitorAlert;
}): Promise<void> {
  if (!isPostgresConfigured()) return;
  try {
    if (input.config) {
      await pgQuery(
        `UPDATE sweep_settings SET default_markup_percent = $1, rounding_mode = $2, category_markup_overrides_json = $3::jsonb, publishing_mode = $4, auto_publish_require_free_rwanda = $5, monitor_interval_minutes = $6, max_requests_per_minute = $7, updated_by = $8, updated_at = NOW() WHERE id = 'default'`,
        [
          input.config.defaultMarkupPercent,
          input.config.roundingMode,
          JSON.stringify(input.config.categoryMarkupOverrides),
          input.config.publishingMode,
          input.config.autoPublishRequireFreeRwanda,
          input.config.monitorIntervalMinutes,
          input.config.maxRequestsPerMinute,
          input.config.updatedBy,
        ],
      );
    }
    if (input.job) {
      const j = input.job;
      await pgQuery(
        `INSERT INTO sweep_jobs (external_id, source_url, source_platform, source_type, status, connector_key, publish_mode, target_country, markup_percent, items_found, items_imported, duplicates_detected, free_rwanda_count, paid_shipping_count, failed_count, error_message, logs_json, actor_email, created_at, finished_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20)
         ON CONFLICT (external_id) DO UPDATE SET status = EXCLUDED.status, items_found = EXCLUDED.items_found, items_imported = EXCLUDED.items_imported, duplicates_detected = EXCLUDED.duplicates_detected, free_rwanda_count = EXCLUDED.free_rwanda_count, paid_shipping_count = EXCLUDED.paid_shipping_count, failed_count = EXCLUDED.failed_count, error_message = EXCLUDED.error_message, logs_json = EXCLUDED.logs_json, finished_at = EXCLUDED.finished_at`,
        [
          j.id,
          j.sourceUrl,
          j.sourcePlatform,
          j.sourceType,
          j.status,
          j.connectorKey,
          j.publishMode,
          j.targetCountry,
          j.markupPercent,
          j.itemsFound,
          j.itemsImported,
          j.duplicatesDetected,
          j.freeRwandaCount,
          j.paidShippingCount,
          j.failedCount,
          j.errorMessage,
          JSON.stringify(j.logs),
          j.actorEmail,
          j.createdAt,
          j.finishedAt,
        ],
      );
    }
    if (input.item) {
      const it = input.item;
      await pgQuery(
        `INSERT INTO sweep_imported_products (external_id, sweep_job_id, supplier_id, supplier_platform, supplier_product_id, sku, gtin, canonical_url, title, description, image_url, images_json, category_id, category_slug, category_name, variants_json, available_sizes_json, available_colors_json, supplier_price, supplier_currency, markup_percent, markup_amount, displayed_price, displayed_currency, rounding_rule, seller_name, seller_rating, source_url, affiliate_url, availability, stock_quantity, rwanda_shipping_status, shipping_cost, shipping_currency, shipping_destination, free_shipping_eligible, free_shipping_condition, free_shipping_min_order_usd, free_shipping_min_qty, shipping_method, delivery_restrictions, estimated_delivery_min_days, estimated_delivery_max_days, import_status, is_published, is_duplicate, duplicate_of_id, validation_errors_json, failure_reason, last_checked_at, published_product_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16::jsonb,$17::jsonb,$18::jsonb,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48::jsonb,$49,$50,$51,$52,$53)
         ON CONFLICT (external_id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, supplier_price = EXCLUDED.supplier_price, markup_percent = EXCLUDED.markup_percent, markup_amount = EXCLUDED.markup_amount, displayed_price = EXCLUDED.displayed_price, availability = EXCLUDED.availability, stock_quantity = EXCLUDED.stock_quantity, rwanda_shipping_status = EXCLUDED.rwanda_shipping_status, shipping_cost = EXCLUDED.shipping_cost, free_shipping_eligible = EXCLUDED.free_shipping_eligible, import_status = EXCLUDED.import_status, is_published = EXCLUDED.is_published, validation_errors_json = EXCLUDED.validation_errors_json, last_checked_at = EXCLUDED.last_checked_at, published_product_id = EXCLUDED.published_product_id, updated_at = EXCLUDED.updated_at`,
        [
          it.id,
          it.sweepJobId,
          it.supplierId,
          it.supplierPlatform,
          it.supplierProductId,
          it.sku,
          it.gtin,
          it.canonicalUrl,
          it.title,
          it.description,
          it.imageUrl,
          JSON.stringify(it.images),
          it.categoryId,
          it.categorySlug,
          it.categoryName,
          JSON.stringify(it.variants),
          JSON.stringify(it.availableSizes),
          JSON.stringify(it.availableColors),
          it.supplierPrice,
          it.supplierCurrency,
          it.markupPercent,
          it.markupAmount,
          it.displayedPrice,
          it.displayedCurrency,
          it.roundingRule,
          it.sellerName,
          it.sellerRating,
          it.sourceUrl,
          it.affiliateUrl,
          it.availability,
          it.stockQuantity,
          it.rwandaShippingStatus,
          it.shippingCost,
          it.shippingCurrency,
          it.shippingDestination,
          it.freeShippingEligible,
          it.freeShippingCondition,
          it.freeShippingMinOrderUsd,
          it.freeShippingMinQuantity,
          it.shippingMethod,
          it.deliveryRestrictions,
          it.estimatedDeliveryMinDays,
          it.estimatedDeliveryMaxDays,
          it.importStatus,
          it.isPublished,
          it.isDuplicate,
          it.duplicateOfId,
          JSON.stringify(it.validationErrors),
          it.failureReason,
          it.lastCheckedAt,
          it.publishedProductId,
          it.createdAt,
          it.updatedAt,
        ],
      );
    }
    if (input.alert) {
      const a = input.alert;
      await pgQuery(
        `INSERT INTO sweep_monitor_alerts (external_id, imported_product_id, product_title, alert_type, previous_value, next_value, message, resolved, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          a.id,
          a.importedProductId,
          a.productTitle,
          a.alertType,
          a.previousValue,
          a.nextValue,
          a.message,
          a.resolved,
          a.createdAt,
        ],
      );
    }
  } catch {
    // Non-fatal in preview/disconnected environments
  }
}

function buildSweepItemFromRaw(input: {
  raw: RawExtractedSweepItem;
  sweepJobId: string;
  supplierId: string;
  supplierPlatform: SweepJob['sourcePlatform'];
  categories: InternationalCategory[];
  categoryIdOverride?: string;
  config: SweepConfig;
  currencies: CurrencyInfo[];
  targetCountry: EastAfricaImportCountry;
  quantity: number;
  overrideMarkupPercent?: number | null;
  existingItems: SweepImportedProduct[];
  nowIso: string;
}): SweepImportedProduct {
  const { raw, config, currencies, targetCountry } = input;
  const cat = resolveCategoryMatch(input.categories, input.categoryIdOverride, raw.categoryNameHint);
  const markupPercent = resolveEffectiveMarkupPercent({
    config,
    categorySlug: cat.slug,
    categoryId: cat.id,
    explicitOverridePercent: input.overrideMarkupPercent,
  });

  const pricing = calculateSweepPricing({
    supplierPrice: raw.supplierPrice,
    supplierCurrency: raw.supplierCurrency,
    currencies,
    markupPercent,
    roundingMode: config.roundingMode,
  });

  const supplierPriceUsd = convertCurrency(raw.supplierPrice, raw.supplierCurrency, 'USD', currencies);
  const shipEval = evaluateRwandaShipping({
    destinationCountry: targetCountry,
    shipsToDestination: raw.shipsToRwanda,
    shippingVerified: raw.shippingVerified,
    shippingCost: raw.shippingCost,
    shippingCurrency: raw.shippingCurrency,
    freeShippingEligible: raw.freeShippingEligible,
    freeShippingCondition: raw.freeShippingCondition,
    freeShippingMinOrderUsd: raw.freeShippingMinOrderUsd,
    freeShippingMinQuantity: raw.freeShippingMinQuantity,
    quantity: input.quantity,
    supplierPriceUsd,
    carrierOrMethod: raw.shippingMethod,
    deliveryRestrictions: raw.deliveryRestrictions,
    estimatedDeliveryMinDays: raw.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: raw.estimatedDeliveryMaxDays,
    lastVerifiedAt: input.nowIso,
  });

  const canonicalUrl = canonicalizeProductUrl(raw.sourceUrl);
  const duplicateMatch = findDuplicateSweepItem(input.existingItems, {
    supplierId: input.supplierId,
    supplierProductId: raw.supplierProductId,
    canonicalUrl,
    gtin: raw.gtin,
  });

  const itemId = uid('swp');
  const item: SweepImportedProduct = {
    id: itemId,
    sweepJobId: input.sweepJobId,
    supplierId: input.supplierId,
    supplierPlatform: input.supplierPlatform,
    supplierProductId: raw.supplierProductId,
    sku: raw.sku,
    gtin: raw.gtin,
    canonicalUrl,
    title: raw.title,
    description: raw.description,
    imageUrl: raw.imageUrl,
    images: raw.images,
    categoryId: cat.id,
    categorySlug: cat.slug,
    categoryName: cat.name,
    variants: raw.variants,
    availableSizes: raw.availableSizes,
    availableColors: raw.availableColors,
    supplierPrice: pricing.supplierPrice,
    supplierCurrency: pricing.supplierCurrency,
    markupPercent: pricing.markupPercent,
    markupAmount: pricing.markupAmount,
    displayedPrice: pricing.displayedPrice,
    displayedCurrency: pricing.displayedCurrency,
    roundingRule: pricing.roundingRule,
    sellerName: raw.sellerName,
    sellerRating: raw.sellerRating,
    sourceUrl: raw.sourceUrl,
    affiliateUrl: raw.affiliateUrl,
    availability: raw.availability,
    stockQuantity: raw.stockQuantity,
    rwandaShippingStatus: shipEval.status,
    shippingCost: shipEval.shippingOption.shippingCost,
    shippingCurrency: shipEval.shippingOption.shippingCurrency,
    shippingDestination: targetCountry,
    freeShippingEligible: shipEval.freeShippingEligible,
    freeShippingCondition: shipEval.shippingOption.freeShippingCondition,
    freeShippingMinOrderUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
    freeShippingMinQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
    shippingMethod: shipEval.shippingOption.carrierOrMethod,
    deliveryRestrictions: shipEval.shippingOption.deliveryRestrictions ?? null,
    estimatedDeliveryMinDays: shipEval.shippingOption.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: shipEval.shippingOption.estimatedDeliveryMaxDays,
    importStatus: 'pending_review',
    isPublished: false,
    isDuplicate: Boolean(duplicateMatch),
    duplicateOfId: duplicateMatch?.id ?? null,
    validationErrors: [],
    failureReason: null,
    lastCheckedAt: input.nowIso,
    publishedProductId: null,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };

  if (config.publishingMode === 'AUTO_PUBLISH') {
    const check = validateAutoPublishEligibility(item, config);
    if (check.eligible) {
      item.importStatus = 'published';
      item.isPublished = true;
      item.publishedProductId = `intl-sweep-${item.id}`;
    } else {
      item.importStatus = 'pending_review';
      item.isPublished = false;
      item.validationErrors = check.reasons;
    }
  } else {
    // Still populate validation hints so admins see any issues before manual approval
    const check = validateAutoPublishEligibility(item, { ...config, autoPublishRequireFreeRwanda: false });
    item.validationErrors = check.reasons;
  }

  return item;
}

export interface ExecuteProductSweepInput {
  urls: string[];
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  actorEmail: string;
  targetCountry?: EastAfricaImportCountry;
  categoryIdOverride?: string;
  overrideMarkupPercent?: number | null;
  quantity?: number;
  maxItemsPerUrl?: number;
  registry?: SweepConnectorRegistry;
  transport?: SweepHttpTransport;
  rateLimiter?: SweepRateLimiter;
  allowLocalhostForTest?: boolean;
  requireHttps?: boolean;
}

export interface ExecuteProductSweepResult {
  jobs: SweepJob[];
  importedItems: SweepImportedProduct[];
  duplicatesSkipped: number;
  failedCount: number;
}

/**
 * Executes a Product Sweep for one or more URLs (product, store, category, collection, or authorized feed).
 */
export async function executeProductSweep(input: ExecuteProductSweepInput): Promise<ExecuteProductSweepResult> {
  const {
    urls,
    store,
    currencies,
    actorEmail,
    categoryIdOverride,
    overrideMarkupPercent,
  } = input;

  const targetCountry = input.targetCountry ?? 'RW';
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1));
  const registry = input.registry ?? defaultSweepConnectorRegistry;
  const rateLimiter = input.rateLimiter ?? defaultSweepRateLimiter;
  const config = store.getSweepConfig();
  const categories = store.getCategories();
  const suppliers = store.getSuppliers();

  const authorizedHosts: string[] = [];
  for (const sup of suppliers) {
    if (sup.endpointUrl) {
      try {
        authorizedHosts.push(new URL(sup.endpointUrl).hostname);
      } catch {
        // ignore invalid url
      }
    }
  }

  const jobs: SweepJob[] = [];
  const importedItems: SweepImportedProduct[] = [];
  let duplicatesSkipped = 0;
  let failedCount = 0;

  for (const rawUrlInput of urls) {
    const cleanUrl = rawUrlInput.trim();
    if (!cleanUrl) continue;

    const nowIso = new Date().toISOString();
    const jobId = uid('job');
    const urlCheck = await validateSweepUrl(cleanUrl, {
      allowLocalhost: Boolean(input.allowLocalhostForTest),
      requireHttps: input.requireHttps,
    });

    if (!urlCheck.valid) {
      failedCount += 1;
      const blockedJob: SweepJob = {
        id: jobId,
        sourceUrl: cleanUrl,
        sourcePlatform: 'unsupported',
        sourceType: 'product',
        status: 'blocked',
        connectorKey: 'security_guard',
        publishMode: config.publishingMode,
        targetCountry,
        markupPercent: resolveEffectiveMarkupPercent({
          config,
          explicitOverridePercent: overrideMarkupPercent,
        }),
        itemsFound: 0,
        itemsImported: 0,
        duplicatesDetected: 0,
        freeRwandaCount: 0,
        paidShippingCount: 0,
        failedCount: 1,
        errorMessage: urlCheck.reason ?? 'URL blocked by security policy.',
        logs: [{ timestamp: nowIso, level: 'error', message: urlCheck.reason ?? 'URL rejected.' }],
        actorEmail,
        createdAt: nowIso,
        finishedAt: nowIso,
      };
      store.addSweepJob(blockedJob);
      await bestEffortSyncSweepToPostgres({ job: blockedJob });
      jobs.push(blockedJob);
      continue;
    }

    const detected = detectSweepSource(cleanUrl, authorizedHosts);
    const connector = registry.resolve(detected);

    if (!connector || detected.platform === 'unsupported') {
      failedCount += 1;
      const reason =
        detected.reason ??
        'Unsupported supplier URL. Supported: AliExpress Affiliate URLs or authorized HTTPS JSON/XML supplier feeds.';
      const unsupportedJob: SweepJob = {
        id: jobId,
        sourceUrl: cleanUrl,
        sourcePlatform: 'unsupported',
        sourceType: detected.sourceType,
        status: 'failed',
        connectorKey: detected.connectorKey,
        publishMode: config.publishingMode,
        targetCountry,
        markupPercent: resolveEffectiveMarkupPercent({
          config,
          explicitOverridePercent: overrideMarkupPercent,
        }),
        itemsFound: 0,
        itemsImported: 0,
        duplicatesDetected: 0,
        freeRwandaCount: 0,
        paidShippingCount: 0,
        failedCount: 1,
        errorMessage: reason,
        logs: [{ timestamp: nowIso, level: 'error', message: reason }],
        actorEmail,
        createdAt: nowIso,
        finishedAt: nowIso,
      };
      store.addSweepJob(unsupportedJob);
      await bestEffortSyncSweepToPostgres({ job: unsupportedJob });
      jobs.push(unsupportedJob);
      continue;
    }

    const supplierId = detected.platform === 'aliexpress' ? 'sup-aliexpress' : 'sup-intl-partner';
    const supplier = store.getSupplierById(supplierId);

    const extractResult = await connector.extract(detected, {
      targetCountry,
      supplier,
      quantity,
      maxItems: input.maxItemsPerUrl ?? 20,
      maxRequestsPerMinute: config.maxRequestsPerMinute,
      maxRetries: 2,
      transport: input.transport,
      rateLimiter,
    });

    const finishedIso = new Date().toISOString();
    let jobImported = 0;
    let jobDuplicates = 0;
    let jobFreeRw = 0;
    let jobPaid = 0;
    let jobFailed = extractResult.ok ? 0 : 1;

    if (extractResult.ok) {
      for (const raw of extractResult.items) {
        const existingItems = store.getSweepItems();
        const built = buildSweepItemFromRaw({
          raw,
          sweepJobId: jobId,
          supplierId,
          supplierPlatform: detected.platform,
          categories,
          categoryIdOverride,
          config,
          currencies,
          targetCountry,
          quantity,
          overrideMarkupPercent,
          existingItems,
          nowIso: finishedIso,
        });

        if (built.isDuplicate) {
          jobDuplicates += 1;
          duplicatesSkipped += 1;
          extractResult.logs.push({
            timestamp: finishedIso,
            level: 'info',
            message: `Skipped duplicate source product "${built.title}" (${built.supplierProductId}, matches ${built.duplicateOfId}).`,
          });
          continue;
        }

        store.upsertSweepItem(built);
        store.appendSweepHistory({
          id: uid('shist'),
          importedProductId: built.id,
          supplierPrice: built.supplierPrice,
          displayedPrice: built.displayedPrice,
          currencyCode: built.displayedCurrency,
          rwandaShippingStatus: built.rwandaShippingStatus,
          shippingCost: built.shippingCost,
          availability: built.availability,
          note: `Initial sweep import (${built.markupPercent}% markup)`,
          recordedAt: finishedIso,
        });

        if (built.isPublished && built.importStatus === 'published') {
          const catalogProduct = toInternationalImportProduct(
            built,
            supplier?.name ?? (detected.platform === 'aliexpress' ? 'AliExpress Affiliate' : 'Authorized Partner Feed'),
            currencies,
          );
          store.upsertPublishedSweepProduct(catalogProduct);
        }

        await bestEffortSyncSweepToPostgres({ item: built });
        importedItems.push(built);
        jobImported += 1;
        if (built.rwandaShippingStatus === 'FREE_TO_RWANDA') jobFreeRw += 1;
        else if (built.rwandaShippingStatus === 'PAID_SHIPPING') jobPaid += 1;
      }
    } else {
      failedCount += 1;
    }

    const effectiveMarkup = resolveEffectiveMarkupPercent({
      config,
      categoryId: categoryIdOverride,
      explicitOverridePercent: overrideMarkupPercent,
    });

    const job: SweepJob = {
      id: jobId,
      sourceUrl: cleanUrl,
      sourcePlatform: detected.platform,
      sourceType: detected.sourceType,
      status: extractResult.status,
      connectorKey: connector.id,
      publishMode: config.publishingMode,
      targetCountry,
      markupPercent: effectiveMarkup,
      itemsFound: extractResult.items.length,
      itemsImported: jobImported,
      duplicatesDetected: jobDuplicates,
      freeRwandaCount: jobFreeRw,
      paidShippingCount: jobPaid,
      failedCount: jobFailed,
      errorMessage: extractResult.errorMessage,
      logs: extractResult.logs,
      actorEmail,
      createdAt: nowIso,
      finishedAt: finishedIso,
    };

    store.addSweepJob(job);
    await bestEffortSyncSweepToPostgres({ job });
    jobs.push(job);
  }

  return {
    jobs,
    importedItems,
    duplicatesSkipped,
    failedCount,
  };
}

export async function approveSweepItem(
  store: InternationalImportsStore,
  id: string,
  currencies: CurrencyInfo[],
  actorEmail: string,
  autoPublishNow = false,
): Promise<SweepImportedProduct | null> {
  const existing = store.getSweepItemById(id);
  if (!existing) return null;
  const now = new Date().toISOString();

  if (autoPublishNow) {
    return publishSweepItem(store, id, currencies, actorEmail);
  }

  const updated: SweepImportedProduct = {
    ...existing,
    importStatus: 'approved',
    updatedAt: now,
  };
  store.upsertSweepItem(updated);
  await bestEffortSyncSweepToPostgres({ item: updated });
  return updated;
}

export async function rejectSweepItem(
  store: InternationalImportsStore,
  id: string,
): Promise<SweepImportedProduct | null> {
  const existing = store.getSweepItemById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  if (existing.publishedProductId) {
    store.removePublishedSweepProduct(existing.publishedProductId);
  }
  const updated: SweepImportedProduct = {
    ...existing,
    importStatus: 'rejected',
    isPublished: false,
    updatedAt: now,
  };
  store.upsertSweepItem(updated);
  await bestEffortSyncSweepToPostgres({ item: updated });
  return updated;
}

export async function editSweepItem(
  store: InternationalImportsStore,
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    imageUrl: string;
    categoryId: string;
    supplierPrice: number;
    supplierCurrency: CurrencyCode;
    markupPercent: number;
    roundingRule: SweepRoundingMode;
    availability: AvailabilityStatus;
    stockQuantity: number | null;
    shippingCost: number | null;
    freeShippingEligible: boolean;
    shippingVerified: boolean;
    shipsToRwanda: boolean;
    shippingMethod: string;
    freeShippingCondition: string | null;
    freeShippingMinOrderUsd: number | null;
    freeShippingMinQuantity: number | null;
    estimatedDeliveryMinDays: number | null;
    estimatedDeliveryMaxDays: number | null;
    affiliateUrl: string;
  }>,
  currencies: CurrencyInfo[],
): Promise<SweepImportedProduct | null> {
  const existing = store.getSweepItemById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const categories = store.getCategories();
  const nextCat = patch.categoryId
    ? categories.find((c) => c.id === patch.categoryId || c.slug === patch.categoryId) ?? {
        id: existing.categoryId,
        slug: existing.categorySlug,
        name: existing.categoryName,
      }
    : { id: existing.categoryId, slug: existing.categorySlug, name: existing.categoryName };

  const nextSupplierPrice =
    patch.supplierPrice !== undefined && Number.isFinite(patch.supplierPrice) && patch.supplierPrice > 0
      ? Number(patch.supplierPrice)
      : existing.supplierPrice;
  const nextSupplierCurrency = patch.supplierCurrency ?? existing.supplierCurrency;
  const nextMarkupPercent =
    patch.markupPercent !== undefined && Number.isFinite(patch.markupPercent) && patch.markupPercent >= 0
      ? Number(patch.markupPercent)
      : existing.markupPercent;
  const nextRounding = patch.roundingRule ?? existing.roundingRule;

  const pricing = calculateSweepPricing({
    supplierPrice: nextSupplierPrice,
    supplierCurrency: nextSupplierCurrency,
    currencies,
    markupPercent: nextMarkupPercent,
    roundingMode: nextRounding,
  });

  const nextShippingVerified =
    patch.shippingVerified !== undefined
      ? patch.shippingVerified
      : existing.rwandaShippingStatus === 'FREE_TO_RWANDA' || existing.rwandaShippingStatus === 'PAID_SHIPPING';
  const nextShipsToRwanda =
    patch.shipsToRwanda !== undefined
      ? patch.shipsToRwanda
      : existing.rwandaShippingStatus !== 'SHIPPING_UNAVAILABLE';
  const nextShippingCost = patch.shippingCost !== undefined ? patch.shippingCost : existing.shippingCost;
  const nextFreeEligible =
    patch.freeShippingEligible !== undefined ? patch.freeShippingEligible : existing.freeShippingEligible;

  const supplierPriceUsd = convertCurrency(pricing.supplierPrice, pricing.supplierCurrency, 'USD', currencies);
  const shipEval = evaluateRwandaShipping({
    destinationCountry: existing.shippingDestination,
    shipsToDestination: nextShipsToRwanda,
    shippingVerified: nextShippingVerified,
    shippingCost: nextShippingCost,
    shippingCurrency: existing.shippingCurrency,
    freeShippingEligible: nextFreeEligible,
    freeShippingCondition:
      patch.freeShippingCondition !== undefined ? patch.freeShippingCondition : existing.freeShippingCondition,
    freeShippingMinOrderUsd:
      patch.freeShippingMinOrderUsd !== undefined ? patch.freeShippingMinOrderUsd : existing.freeShippingMinOrderUsd,
    freeShippingMinQuantity:
      patch.freeShippingMinQuantity !== undefined ? patch.freeShippingMinQuantity : existing.freeShippingMinQuantity,
    supplierPriceUsd,
    carrierOrMethod: patch.shippingMethod ?? existing.shippingMethod,
    deliveryRestrictions: existing.deliveryRestrictions,
    estimatedDeliveryMinDays:
      patch.estimatedDeliveryMinDays !== undefined
        ? patch.estimatedDeliveryMinDays
        : existing.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays:
      patch.estimatedDeliveryMaxDays !== undefined
        ? patch.estimatedDeliveryMaxDays
        : existing.estimatedDeliveryMaxDays,
    lastVerifiedAt: now,
  });

  const nextTitle = patch.title !== undefined ? stripHtmlAndScripts(patch.title, 220) : existing.title;
  const nextDesc = patch.description !== undefined ? stripHtmlAndScripts(patch.description, 1500) : existing.description;
  const nextImage = patch.imageUrl !== undefined ? validateSafeImageUrl(patch.imageUrl) : existing.imageUrl;
  const nextAffiliate =
    patch.affiliateUrl !== undefined && validateSafeExternalUrl(patch.affiliateUrl, { allowLocalhost: false }).valid
      ? patch.affiliateUrl.trim()
      : existing.affiliateUrl;

  const nextAvailability = patch.availability ?? existing.availability;
  const updated: SweepImportedProduct = {
    ...existing,
    title: nextTitle || existing.title,
    description: nextDesc,
    imageUrl: nextImage,
    categoryId: nextCat.id,
    categorySlug: nextCat.slug,
    categoryName: nextCat.name,
    supplierPrice: pricing.supplierPrice,
    supplierCurrency: pricing.supplierCurrency,
    markupPercent: pricing.markupPercent,
    markupAmount: pricing.markupAmount,
    displayedPrice: pricing.displayedPrice,
    displayedCurrency: pricing.displayedCurrency,
    roundingRule: pricing.roundingRule,
    availability: nextAvailability,
    stockQuantity: patch.stockQuantity !== undefined ? patch.stockQuantity : existing.stockQuantity,
    rwandaShippingStatus: shipEval.status,
    shippingCost: shipEval.shippingOption.shippingCost,
    freeShippingEligible: shipEval.freeShippingEligible,
    freeShippingCondition: shipEval.shippingOption.freeShippingCondition,
    freeShippingMinOrderUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
    freeShippingMinQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
    shippingMethod: shipEval.shippingOption.carrierOrMethod,
    estimatedDeliveryMinDays: shipEval.shippingOption.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: shipEval.shippingOption.estimatedDeliveryMaxDays,
    affiliateUrl: nextAffiliate,
    lastCheckedAt: now,
    updatedAt: now,
  };

  if (nextAvailability === 'out_of_stock' || nextAvailability === 'unavailable') {
    updated.importStatus = 'unavailable';
    updated.isPublished = false;
    if (updated.publishedProductId) {
      store.removePublishedSweepProduct(updated.publishedProductId);
    }
  } else if (updated.isPublished && updated.importStatus === 'published') {
    const supplier = store.getSupplierById(updated.supplierId);
    store.upsertPublishedSweepProduct(
      toInternationalImportProduct(updated, supplier?.name ?? 'Authorized Partner', currencies),
    );
  }

  const check = validateAutoPublishEligibility(updated, store.getSweepConfig());
  updated.validationErrors = check.reasons;

  store.upsertSweepItem(updated);
  await bestEffortSyncSweepToPostgres({ item: updated });
  return updated;
}

export async function publishSweepItem(
  store: InternationalImportsStore,
  id: string,
  currencies: CurrencyInfo[],
  _actorEmail: string,
): Promise<SweepImportedProduct> {
  const existing = store.getSweepItemById(id);
  if (!existing) {
    throw new Error('Swept product record not found.');
  }

  const check = validateAutoPublishEligibility(
    existing,
    {
      ...store.getSweepConfig(),
      autoPublishRequireFreeRwanda: false,
    },
    { allowMissingImage: true },
  );
  if (!check.eligible) {
    throw new Error(`Cannot publish item: ${check.reasons.join(' ')}`);
  }

  const now = new Date().toISOString();
  const publishedProductId = existing.publishedProductId || `intl-sweep-${existing.id}`;
  const updated: SweepImportedProduct = {
    ...existing,
    importStatus: 'published',
    isPublished: true,
    publishedProductId,
    validationErrors: [],
    updatedAt: now,
  };

  const supplier = store.getSupplierById(updated.supplierId);
  const catalogProduct = toInternationalImportProduct(
    updated,
    supplier?.name ?? (updated.supplierPlatform === 'aliexpress' ? 'AliExpress Affiliate' : 'Authorized Partner Feed'),
    currencies,
  );
  store.upsertSweepItem(updated);
  store.upsertPublishedSweepProduct(catalogProduct);
  await bestEffortSyncSweepToPostgres({ item: updated });
  return updated;
}

export async function deleteSweepItem(
  store: InternationalImportsStore,
  id: string,
): Promise<SweepImportedProduct | null> {
  return store.removeSweepItem(id);
}

/**
 * Updates Sweep Configuration and optionally recalculates pricing across non-rejected sweep items.
 */
export async function updateSweepConfiguration(input: {
  store: InternationalImportsStore;
  patch: Partial<SweepConfig>;
  currencies: CurrencyInfo[];
  actorEmail: string;
  recalculateExisting?: boolean;
}): Promise<{ config: SweepConfig; recalculatedCount: number }> {
  const config = input.store.updateSweepConfig(input.patch, input.actorEmail);
  await bestEffortSyncSweepToPostgres({ config });

  let recalculatedCount = 0;
  if (input.recalculateExisting) {
    const items = input.store.getSweepItems();
    for (const item of items) {
      if (item.importStatus === 'rejected') continue;
      const nextMarkup = resolveEffectiveMarkupPercent({
        config,
        categorySlug: item.categorySlug,
        categoryId: item.categoryId,
      });
      const pricing = calculateSweepPricing({
        supplierPrice: item.supplierPrice,
        supplierCurrency: item.supplierCurrency,
        currencies: input.currencies,
        markupPercent: nextMarkup,
        roundingMode: config.roundingMode,
      });
      const updated: SweepImportedProduct = {
        ...item,
        markupPercent: pricing.markupPercent,
        markupAmount: pricing.markupAmount,
        displayedPrice: pricing.displayedPrice,
        roundingRule: pricing.roundingRule,
        updatedAt: new Date().toISOString(),
      };
      input.store.upsertSweepItem(updated);
      if (updated.isPublished && updated.importStatus === 'published') {
        const sup = input.store.getSupplierById(updated.supplierId);
        input.store.upsertPublishedSweepProduct(
          toInternationalImportProduct(updated, sup?.name ?? 'Authorized Partner', input.currencies),
        );
      }
      recalculatedCount += 1;
    }
  }

  return { config, recalculatedCount };
}

export interface SweepMonitorSummary {
  checkedCount: number;
  priceUpdates: number;
  shippingWithdrawals: number;
  unavailableCount: number;
  failedCount: number;
  alertsCreated: SweepMonitorAlert[];
}

/**
 * Background Product Monitoring Worker Cycle.
 * Refreshes active/approved swept products, recalculates MarketHub displayed prices when supplier prices move,
 * hides items that become unavailable while keeping history, and raises immediate admin alerts if
 * FREE_TO_RWANDA shipping eligibility is withdrawn.
 */
export async function runSweepMonitoringCycle(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  registry?: SweepConnectorRegistry;
  transport?: SweepHttpTransport;
  rateLimiter?: SweepRateLimiter;
  force?: boolean;
  onAdminNotification?: (alert: SweepMonitorAlert) => Promise<void> | void;
}): Promise<SweepMonitorSummary> {
  const { store, currencies } = input;
  const registry = input.registry ?? defaultSweepConnectorRegistry;
  const rateLimiter = input.rateLimiter ?? defaultSweepRateLimiter;
  const config = store.getSweepConfig();
  const nowMs = Date.now();
  const intervalMs = Math.max(15, config.monitorIntervalMinutes) * 60_000;

  const candidates = store
    .getSweepItems()
    .filter(
      (item) =>
        !item.isDuplicate &&
        (item.importStatus === 'published' || item.importStatus === 'approved' || item.importStatus === 'pending_review'),
    );

  let checkedCount = 0;
  let priceUpdates = 0;
  let shippingWithdrawals = 0;
  let unavailableCount = 0;
  let failedCount = 0;
  const alertsCreated: SweepMonitorAlert[] = [];

  for (const item of candidates) {
    const lastMs = Date.parse(item.lastCheckedAt || item.updatedAt);
    if (!input.force && Number.isFinite(lastMs) && nowMs - lastMs < intervalMs) {
      continue;
    }

    const detected = detectSweepSource(item.sourceUrl);
    const connector = registry.resolve(detected);
    if (!connector) {
      continue;
    }

    const supplier = store.getSupplierById(item.supplierId);
    const result = await connector.extract(detected, {
      targetCountry: item.shippingDestination,
      supplier,
      quantity: 1,
      maxItems: 50,
      maxRequestsPerMinute: config.maxRequestsPerMinute,
      maxRetries: 2,
      transport: input.transport,
      rateLimiter,
    });

    checkedCount += 1;
    const checkIso = new Date().toISOString();

    if (!result.ok) {
      failedCount += 1;
      const updatedFail: SweepImportedProduct = {
        ...item,
        failureReason: result.errorMessage,
        lastCheckedAt: checkIso,
        updatedAt: checkIso,
      };
      store.upsertSweepItem(updatedFail);
      continue;
    }

    const matchedRaw = result.items.find(
      (r) =>
        r.supplierProductId.toLowerCase() === item.supplierProductId.toLowerCase() ||
        canonicalizeProductUrl(r.sourceUrl) === item.canonicalUrl,
    );

    // If supplier deleted/delisted item or marked unavailable/out_of_stock -> hide from active search cleanly
    if (!matchedRaw || matchedRaw.availability === 'unavailable' || matchedRaw.availability === 'out_of_stock') {
      unavailableCount += 1;
      if (item.publishedProductId) {
        store.removePublishedSweepProduct(item.publishedProductId);
      }
      const nextAvail: AvailabilityStatus = matchedRaw?.availability ?? 'unavailable';
      const becameUnavailable: SweepImportedProduct = {
        ...item,
        availability: nextAvail,
        stockQuantity: matchedRaw?.stockQuantity ?? 0,
        importStatus: 'unavailable',
        isPublished: false,
        failureReason: matchedRaw
          ? `Supplier marked stock status as ${nextAvail}.`
          : 'Product no longer returned by supplier source.',
        lastCheckedAt: checkIso,
        updatedAt: checkIso,
      };
      store.upsertSweepItem(becameUnavailable);
      store.appendSweepHistory({
        id: uid('shist'),
        importedProductId: item.id,
        supplierPrice: item.supplierPrice,
        displayedPrice: item.displayedPrice,
        currencyCode: item.displayedCurrency,
        rwandaShippingStatus: item.rwandaShippingStatus,
        shippingCost: item.shippingCost,
        availability: nextAvail,
        note: 'Monitoring detected product unavailable — hidden from active storefront.',
        recordedAt: checkIso,
      });

      const alert: SweepMonitorAlert = {
        id: uid('salert'),
        importedProductId: item.id,
        productTitle: item.title,
        alertType: 'became_unavailable',
        previousValue: item.availability,
        nextValue: nextAvail,
        message: `"${item.title}" became ${nextAvail} at supplier source and was automatically removed from active listings.`,
        resolved: false,
        createdAt: checkIso,
      };
      store.addSweepAlert(alert);
      alertsCreated.push(alert);
      await bestEffortSyncSweepToPostgres({ item: becameUnavailable, alert });
      if (input.onAdminNotification) await input.onAdminNotification(alert);
      continue;
    }

    const pricing = calculateSweepPricing({
      supplierPrice: matchedRaw.supplierPrice,
      supplierCurrency: matchedRaw.supplierCurrency,
      currencies,
      markupPercent: item.markupPercent,
      roundingMode: item.roundingRule,
    });

    const supplierPriceUsd = convertCurrency(matchedRaw.supplierPrice, matchedRaw.supplierCurrency, 'USD', currencies);
    const shipEval = evaluateRwandaShipping({
      destinationCountry: item.shippingDestination,
      shipsToDestination: matchedRaw.shipsToRwanda,
      shippingVerified: matchedRaw.shippingVerified,
      shippingCost: matchedRaw.shippingCost,
      shippingCurrency: matchedRaw.shippingCurrency,
      freeShippingEligible: matchedRaw.freeShippingEligible,
      freeShippingCondition: matchedRaw.freeShippingCondition,
      freeShippingMinOrderUsd: matchedRaw.freeShippingMinOrderUsd,
      freeShippingMinQuantity: matchedRaw.freeShippingMinQuantity,
      quantity: 1,
      supplierPriceUsd,
      carrierOrMethod: matchedRaw.shippingMethod,
      deliveryRestrictions: matchedRaw.deliveryRestrictions,
      estimatedDeliveryMinDays: matchedRaw.estimatedDeliveryMinDays,
      estimatedDeliveryMaxDays: matchedRaw.estimatedDeliveryMaxDays,
      lastVerifiedAt: checkIso,
    });

    const priceChanged = Math.abs(pricing.supplierPrice - item.supplierPrice) >= 0.01;
    const prevShippingStatus: RwandaShippingStatus = item.rwandaShippingStatus;
    const nextShippingStatus: RwandaShippingStatus = shipEval.status;
    const freeShippingWithdrawn =
      prevShippingStatus === 'FREE_TO_RWANDA' && nextShippingStatus !== 'FREE_TO_RWANDA';

    if (priceChanged) priceUpdates += 1;
    if (freeShippingWithdrawn) shippingWithdrawals += 1;

    const refreshed: SweepImportedProduct = {
      ...item,
      supplierPrice: pricing.supplierPrice,
      supplierCurrency: pricing.supplierCurrency,
      markupAmount: pricing.markupAmount,
      displayedPrice: pricing.displayedPrice,
      availability: matchedRaw.availability,
      stockQuantity: matchedRaw.stockQuantity,
      rwandaShippingStatus: nextShippingStatus,
      shippingCost: shipEval.shippingOption.shippingCost,
      shippingCurrency: shipEval.shippingOption.shippingCurrency,
      freeShippingEligible: shipEval.freeShippingEligible,
      freeShippingCondition: shipEval.shippingOption.freeShippingCondition,
      freeShippingMinOrderUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
      freeShippingMinQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
      shippingMethod: shipEval.shippingOption.carrierOrMethod,
      deliveryRestrictions: shipEval.shippingOption.deliveryRestrictions ?? null,
      estimatedDeliveryMinDays: shipEval.shippingOption.estimatedDeliveryMinDays,
      estimatedDeliveryMaxDays: shipEval.shippingOption.estimatedDeliveryMaxDays,
      failureReason: null,
      lastCheckedAt: checkIso,
      updatedAt: checkIso,
    };

    store.upsertSweepItem(refreshed);

    if (refreshed.isPublished && refreshed.importStatus === 'published') {
      store.upsertPublishedSweepProduct(
        toInternationalImportProduct(refreshed, supplier?.name ?? 'Authorized Partner', currencies),
      );
    }

    if (priceChanged || freeShippingWithdrawn || refreshed.availability !== item.availability) {
      store.appendSweepHistory({
        id: uid('shist'),
        importedProductId: refreshed.id,
        supplierPrice: refreshed.supplierPrice,
        displayedPrice: refreshed.displayedPrice,
        currencyCode: refreshed.displayedCurrency,
        rwandaShippingStatus: refreshed.rwandaShippingStatus,
        shippingCost: refreshed.shippingCost,
        availability: refreshed.availability,
        note: [
          priceChanged ? `Supplier price updated (${item.supplierPrice} -> ${refreshed.supplierPrice})` : '',
          freeShippingWithdrawn ? `Free shipping to RW withdrawn -> ${nextShippingStatus}` : '',
        ]
          .filter(Boolean)
          .join('; '),
        recordedAt: checkIso,
      });
    }

    if (priceChanged) {
      const alert: SweepMonitorAlert = {
        id: uid('salert'),
        importedProductId: refreshed.id,
        productTitle: refreshed.title,
        alertType: 'price_changed',
        previousValue: `${item.supplierPrice} ${item.supplierCurrency} (Display ${item.displayedPrice})`,
        nextValue: `${refreshed.supplierPrice} ${refreshed.supplierCurrency} (Display ${refreshed.displayedPrice})`,
        message: `Supplier price changed for "${refreshed.title}". Recalculated MarketHub price to ${refreshed.displayedPrice} ${refreshed.displayedCurrency} (+${refreshed.markupPercent}%).`,
        resolved: false,
        createdAt: checkIso,
      };
      store.addSweepAlert(alert);
      alertsCreated.push(alert);
      await bestEffortSyncSweepToPostgres({ alert });
    }

    if (freeShippingWithdrawn) {
      const alert: SweepMonitorAlert = {
        id: uid('salert'),
        importedProductId: refreshed.id,
        productTitle: refreshed.title,
        alertType: 'free_shipping_withdrawn',
        previousValue: 'FREE_TO_RWANDA',
        nextValue: nextShippingStatus,
        message: `Free Shipping to Rwanda withdrawn for "${refreshed.title}" (now ${nextShippingStatus}${refreshed.shippingCost ? `: ${refreshed.shippingCost} ${refreshed.shippingCurrency}` : ''}). Free shipping label removed automatically.`,
        resolved: false,
        createdAt: checkIso,
      };
      store.addSweepAlert(alert);
      alertsCreated.push(alert);
      await bestEffortSyncSweepToPostgres({ alert });
      if (input.onAdminNotification) await input.onAdminNotification(alert);
    }

    await bestEffortSyncSweepToPostgres({ item: refreshed });
  }

  return {
    checkedCount,
    priceUpdates,
    shippingWithdrawals,
    unavailableCount,
    failedCount,
    alertsCreated,
  };
}
