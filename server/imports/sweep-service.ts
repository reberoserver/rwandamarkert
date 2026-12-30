import type {
  AvailabilityStatus,
  Category,
  CurrencyCode,
  CurrencyInfo,
  DiscoveryCategoryConfig,
  DiscoveryRunRecord,
  DiscoveryRunTrigger,
  DiscoveryWorkflowStage,
  EastAfricaImportCountry,
  ImportVisibilityDiagnosticItem,
  ImportVisibilityDiagnosticReport,
  ImportVisibilityRepairResult,
  InternationalCategory,
  InternationalImportProduct,
  PublicationHistoryEntry,
  RwandaShippingEvidence,
  RwandaShippingStatus,
  SupplierStatusHistoryEntry,
  SweepConfig,
  SweepImportedProduct,
  SweepJob,
  SweepJobLogEntry,
  SweepMonitorAlert,
  SweepPriceHistoryEntry,
  SweepRoundingMode,
  WorkerLockRecord,
} from '../../shared/types.ts';
import { isPostgresConfigured, pgQuery, withTransaction } from '../db/pool.ts';
import {
  canonicalizeProductUrl,
  convertCurrency,
  safeFetchExternal,
  validateGtin,
  validateSafeExternalUrl,
} from '../domain.ts';
import type { MarketHubDatabase } from '../repositories/types.ts';
import {
  buildRwandaShippingEvidence,
  discoverAliExpressProductsForCategory,
  fetchAliExpressProductDetail,
  inspectAliExpressAutonomousCredentials,
  queryAliExpressProductShipping,
  verifyExternalAssetReachable,
} from './aliexpress-adapter.ts';
import {
  classifyDiscoveredProduct,
  matchAgainstUnifiedCatalog,
} from './categorizer.ts';
import { hydrateSweepStoreFromPostgres, listUnifiedInternationalProducts } from './catalog-source.ts';
import { calculateInternationalLandedCost, filterAndSortInternationalCatalog } from './estimator.ts';
import {
  calculateSweepPricing,
  computeProductQualityScore,
  computeSweepAnalytics,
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
import {
  deactivateUnifiedCatalogItem,
  listCanonicalCategories,
  listCanonicalProductsForMatching,
  resolveActiveDevDb,
  syncUnifiedCatalogItem,
} from './unified-publisher.ts';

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
  if (item.rwandaShippingStatus === 'SHIPPING_UNAVAILABLE') {
    reasons.push('Supplier does not ship this product to Rwanda.');
  }
  if (config.autoPublishRequireFreeRwanda && item.rwandaShippingStatus !== 'FREE_TO_RWANDA') {
    reasons.push('Auto-publish requires verified FREE_TO_RWANDA shipping under current policy.');
  }
  if (
    typeof config.minQualityScore === 'number' &&
    config.minQualityScore > 0 &&
    typeof item.qualityScore === 'number' &&
    item.qualityScore < config.minQualityScore
  ) {
    reasons.push(`Quality score (${item.qualityScore}) is below minimum threshold (${config.minQualityScore}).`);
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
    originalPrice: item.displayedPrice,
    originalCurrency: item.displayedCurrency,
    supplierPrice: item.supplierPrice,
    supplierCurrency: item.supplierCurrency,
    markupPercent: item.markupPercent,
    markupAmount: item.markupAmount,
    displayedPrice: item.displayedPrice,
    affiliateCommissionRate: item.affiliateCommissionRate ?? null,
    affiliateCommissionAmount: item.affiliateCommissionAmount ?? null,
    fxRateUsed: item.fxRateUsed ?? null,
    fxConvertedAt: item.fxConvertedAt ?? item.lastCheckedAt,
    qualityScore: item.qualityScore ?? null,
    estimatedLandedCostUsd: item.estimatedLandedCostUsd ?? null,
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
    orderVolume: item.reviewCount ?? null,
    lastVerifiedAt: item.lastCheckedAt,
    shippingOptions: {
      [item.shippingDestination]: shippingEval.shippingOption,
    },
  };
}

/**
 * Persists sweep & autonomous discovery records into PostgreSQL whenever PostgreSQL is configured.
 * Never silently swallows PostgreSQL write failures in configured PG mode!
 */
export async function persistSweepStateToPostgres(input: {
  config?: SweepConfig;
  discoveryCategory?: DiscoveryCategoryConfig;
  discoveryRun?: DiscoveryRunRecord;
  job?: SweepJob;
  item?: SweepImportedProduct;
  alert?: SweepMonitorAlert;
  historyEntry?: SweepPriceHistoryEntry;
  publicationHistoryEntry?: PublicationHistoryEntry;
  supplierStatusHistoryEntry?: SupplierStatusHistoryEntry;
  workerLock?: { action: 'upsert' | 'renew' | 'release'; lock: WorkerLockRecord };
  deletedItemId?: string;
}): Promise<void> {
  if (!isPostgresConfigured()) return;

  await withTransaction(async (client) => {
    if (input.config) {
      const c = input.config;
      await client.query(
        `UPDATE sweep_settings
         SET default_markup_percent = $1,
             rounding_mode = $2,
             category_markup_overrides_json = $3::jsonb,
             publishing_mode = $4,
             auto_publish_require_free_rwanda = $5,
             monitor_interval_minutes = $6,
             max_requests_per_minute = $7,
             engine_status = $8,
             discovery_interval_minutes = $9,
             products_per_run = $10,
             destination_country = $11,
             min_supplier_price_usd = $12,
             max_supplier_price_usd = $13,
             min_seller_rating = $14,
             min_review_count = $15,
             max_delivery_days = $16,
             last_discovery_at = $17,
             next_discovery_at = $18,
             last_discovery_error = $19,
             api_quota_remaining = $20,
             api_quota_reset_at = $21,
             scheduler_heartbeat_at = $22,
             updated_by = $23,
             products_per_category = $24,
             daily_api_request_limit = $25,
             daily_api_requests_used = $26,
             daily_quota_reset_at = $27,
             min_quality_score = $28,
             max_imported_products = $29,
             enable_duplicate_detection = $30,
             max_retry_attempts = $31,
             retry_backoff_minutes = $32,
             updated_at = NOW()
         WHERE id = 'default'`,
        [
          c.defaultMarkupPercent,
          c.roundingMode,
          JSON.stringify(c.categoryMarkupOverrides),
          c.publishingMode,
          c.autoPublishRequireFreeRwanda,
          c.monitorIntervalMinutes,
          c.maxRequestsPerMinute,
          c.engineStatus,
          c.discoveryIntervalMinutes,
          c.productsPerRun,
          c.destinationCountry,
          c.minSupplierPriceUsd,
          c.maxSupplierPriceUsd,
          c.minSellerRating,
          c.minReviewCount,
          c.maxDeliveryDays,
          c.lastDiscoveryAt,
          c.nextDiscoveryAt,
          c.lastDiscoveryError,
          c.apiQuotaRemaining,
          c.apiQuotaResetAt,
          c.schedulerHeartbeatAt,
          c.updatedBy,
          c.productsPerCategory,
          c.dailyApiRequestLimit,
          c.dailyApiRequestsUsed,
          c.dailyQuotaResetAt,
          c.minQualityScore,
          c.maxImportedProducts,
          c.enableDuplicateDetection,
          c.maxRetryAttempts,
          c.retryBackoffMinutes,
        ],
      );
    }

    if (input.discoveryCategory) {
      const d = input.discoveryCategory;
      await client.query(
        `INSERT INTO discovery_categories (
           external_id, slug, name, aliexpress_category_id, markethub_category_slug,
           keywords, is_enabled, sort_order, last_discovered_at, last_item_count, last_free_rwanda_count
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (slug) DO UPDATE SET
           name = EXCLUDED.name,
           aliexpress_category_id = EXCLUDED.aliexpress_category_id,
           markethub_category_slug = EXCLUDED.markethub_category_slug,
           keywords = EXCLUDED.keywords,
           is_enabled = EXCLUDED.is_enabled,
           sort_order = EXCLUDED.sort_order,
           last_discovered_at = COALESCE(EXCLUDED.last_discovered_at, discovery_categories.last_discovered_at),
           last_item_count = EXCLUDED.last_item_count,
           last_free_rwanda_count = EXCLUDED.last_free_rwanda_count,
           updated_at = NOW()`,
        [
          d.id,
          d.slug,
          d.name,
          d.aliexpressCategoryId,
          d.markethubCategorySlug,
          d.keywords,
          d.isEnabled,
          d.sortOrder,
          d.lastDiscoveredAt,
          d.lastItemCount,
          d.lastFreeRwandaCount,
        ],
      );
    }

    if (input.discoveryRun) {
      const r = input.discoveryRun;
      await client.query(
        `INSERT INTO discovery_runs (
           external_id, worker_id, trigger_source, idempotency_key, status, lock_expires_at,
           categories_total, categories_completed, discovered_count, free_rwanda_count,
           rejected_shipping_count, imported_count, published_count, updated_count,
           unavailable_count, exception_count, duplicate_count, failed_count,
           error_message, logs_json, started_at, finished_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22)
         ON CONFLICT (external_id) DO UPDATE SET
           status = EXCLUDED.status,
           lock_expires_at = EXCLUDED.lock_expires_at,
           categories_completed = EXCLUDED.categories_completed,
           discovered_count = EXCLUDED.discovered_count,
           free_rwanda_count = EXCLUDED.free_rwanda_count,
           rejected_shipping_count = EXCLUDED.rejected_shipping_count,
           imported_count = EXCLUDED.imported_count,
           published_count = EXCLUDED.published_count,
           updated_count = EXCLUDED.updated_count,
           unavailable_count = EXCLUDED.unavailable_count,
           exception_count = EXCLUDED.exception_count,
           duplicate_count = EXCLUDED.duplicate_count,
           failed_count = EXCLUDED.failed_count,
           error_message = EXCLUDED.error_message,
           logs_json = EXCLUDED.logs_json,
           finished_at = EXCLUDED.finished_at`,
        [
          r.id,
          r.workerId,
          r.triggerSource,
          r.idempotencyKey,
          r.status,
          r.lockExpiresAt,
          r.categoriesTotal,
          r.categoriesCompleted,
          r.discoveredCount,
          r.freeRwandaCount,
          r.rejectedShippingCount,
          r.importedCount,
          r.publishedCount,
          r.updatedCount,
          r.unavailableCount,
          r.exceptionCount,
          r.duplicateCount,
          r.failedCount,
          r.errorMessage,
          JSON.stringify(r.logs),
          r.startedAt,
          r.finishedAt,
        ],
      );
    }

    if (input.job) {
      const j = input.job;
      await client.query(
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
      await client.query(
        `INSERT INTO sweep_imported_products (
           external_id, sweep_job_id, discovery_run_id, discovery_category_slug,
           supplier_id, supplier_platform, supplier_product_id, sku, gtin, canonical_url,
           title, description, image_url, images_json, category_id, category_slug, category_name,
           variants_json, available_sizes_json, available_colors_json,
           supplier_price, supplier_currency, markup_percent, markup_amount, displayed_price, displayed_currency, rounding_rule,
           seller_name, seller_rating, review_count, source_url, affiliate_url,
           availability, stock_quantity, rwanda_shipping_status, shipping_cost, shipping_currency, shipping_destination,
           free_shipping_eligible, free_shipping_condition, free_shipping_min_order_usd, free_shipping_min_qty,
           shipping_method, delivery_restrictions, estimated_delivery_min_days, estimated_delivery_max_days,
           shipping_evidence_json, import_status, is_published, is_duplicate, duplicate_of_id,
           validation_errors_json, failure_reason, rejection_reason, exception_reason,
           candidate_match_product_id, match_confidence, classification_confidence,
           markethub_product_id, markethub_listing_id,
           workflow_stage, quality_score, affiliate_commission_rate, affiliate_commission_amount,
           fx_rate_used, fx_converted_at, estimated_landed_cost_usd, retry_count,
           last_checked_at, published_product_id, created_at, updated_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18::jsonb,$19::jsonb,$20::jsonb,
           $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,
           $47::jsonb,$48,$49,$50,$51,$52::jsonb,$53,$54,$55,$56,$57,$58,$59,$60,
           $61,$62,$63,$64,$65,$66,$67,$68,
           $69,$70,$71,$72
         )
         ON CONFLICT (external_id) DO UPDATE SET
           title = EXCLUDED.title,
           description = EXCLUDED.description,
           category_id = EXCLUDED.category_id,
           category_slug = EXCLUDED.category_slug,
           category_name = EXCLUDED.category_name,
           supplier_price = EXCLUDED.supplier_price,
           markup_percent = EXCLUDED.markup_percent,
           markup_amount = EXCLUDED.markup_amount,
           displayed_price = EXCLUDED.displayed_price,
           availability = EXCLUDED.availability,
           stock_quantity = EXCLUDED.stock_quantity,
           rwanda_shipping_status = EXCLUDED.rwanda_shipping_status,
           shipping_cost = EXCLUDED.shipping_cost,
           free_shipping_eligible = EXCLUDED.free_shipping_eligible,
           shipping_evidence_json = EXCLUDED.shipping_evidence_json,
           import_status = EXCLUDED.import_status,
           is_published = EXCLUDED.is_published,
           validation_errors_json = EXCLUDED.validation_errors_json,
           rejection_reason = EXCLUDED.rejection_reason,
           exception_reason = EXCLUDED.exception_reason,
           candidate_match_product_id = EXCLUDED.candidate_match_product_id,
           match_confidence = EXCLUDED.match_confidence,
           classification_confidence = EXCLUDED.classification_confidence,
           markethub_product_id = EXCLUDED.markethub_product_id,
           markethub_listing_id = EXCLUDED.markethub_listing_id,
           workflow_stage = EXCLUDED.workflow_stage,
           quality_score = EXCLUDED.quality_score,
           affiliate_commission_rate = EXCLUDED.affiliate_commission_rate,
           affiliate_commission_amount = EXCLUDED.affiliate_commission_amount,
           fx_rate_used = EXCLUDED.fx_rate_used,
           fx_converted_at = EXCLUDED.fx_converted_at,
           estimated_landed_cost_usd = EXCLUDED.estimated_landed_cost_usd,
           retry_count = EXCLUDED.retry_count,
           last_checked_at = EXCLUDED.last_checked_at,
           published_product_id = EXCLUDED.published_product_id,
           updated_at = EXCLUDED.updated_at`,
        [
          it.id,
          it.sweepJobId,
          it.discoveryRunId ?? null,
          it.discoveryCategorySlug ?? null,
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
          it.reviewCount ?? null,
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
          it.shippingEvidence ? JSON.stringify(it.shippingEvidence) : null,
          it.importStatus,
          it.isPublished,
          it.isDuplicate,
          it.duplicateOfId,
          JSON.stringify(it.validationErrors),
          it.failureReason,
          it.rejectionReason ?? null,
          it.exceptionReason ?? null,
          it.candidateMatchProductId ?? null,
          it.matchConfidence ?? null,
          it.classificationConfidence ?? null,
          it.markethubProductId ?? null,
          it.markethubListingId ?? null,
          it.workflowStage ?? null,
          it.qualityScore ?? null,
          it.affiliateCommissionRate ?? null,
          it.affiliateCommissionAmount ?? null,
          it.fxRateUsed ?? null,
          it.fxConvertedAt ?? null,
          it.estimatedLandedCostUsd ?? null,
          it.retryCount ?? 0,
          it.lastCheckedAt,
          it.publishedProductId,
          it.createdAt,
          it.updatedAt,
        ],
      );
    }

    if (input.alert) {
      const a = input.alert;
      await client.query(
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

    if (input.historyEntry) {
      const h = input.historyEntry;
      await client.query(
        `INSERT INTO sweep_price_history (external_id, imported_product_id, supplier_price, displayed_price, currency_code, rwanda_shipping_status, shipping_cost, availability, note, recorded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          h.id,
          h.importedProductId,
          h.supplierPrice,
          h.displayedPrice,
          h.currencyCode,
          h.rwandaShippingStatus,
          h.shippingCost,
          h.availability,
          h.note,
          h.recordedAt,
        ],
      );
    }

    if (input.publicationHistoryEntry) {
      const ph = input.publicationHistoryEntry;
      await client.query(
        `INSERT INTO publication_history (external_id, sweep_item_id, markethub_product_id, markethub_listing_id, action, reason, actor, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          ph.id,
          ph.sweepItemId,
          ph.markethubProductId,
          ph.markethubListingId,
          ph.action,
          ph.reason,
          ph.actor,
          ph.createdAt,
        ],
      );
    }

    if (input.supplierStatusHistoryEntry) {
      const sh = input.supplierStatusHistoryEntry;
      await client.query(
        `INSERT INTO supplier_status_history (external_id, supplier_id, sweep_item_id, previous_status, next_status, previous_shipping_status, next_shipping_status, note, recorded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          sh.id,
          sh.supplierId,
          sh.sweepItemId,
          sh.previousStatus,
          sh.nextStatus,
          sh.previousShippingStatus,
          sh.nextShippingStatus,
          sh.note,
          sh.recordedAt,
        ],
      );
    }

    if (input.workerLock) {
      const { action, lock } = input.workerLock;
      if (action === 'release') {
        await client.query(
          `DELETE FROM worker_locks WHERE lock_name = $1 AND worker_id = $2`,
          [lock.lockName, lock.workerId],
        );
      } else if (action === 'renew') {
        await client.query(
          `UPDATE worker_locks
           SET expires_at = $3,
               metadata_json = $4::jsonb
           WHERE lock_name = $1
             AND worker_id = $2`,
          [
            lock.lockName,
            lock.workerId,
            lock.expiresAt,
            JSON.stringify({ runId: lock.runId ?? null }),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO worker_locks (lock_name, worker_id, acquired_at, expires_at, metadata_json)
           VALUES ($1,$2,$3,$4,$5::jsonb)
           ON CONFLICT (lock_name) DO UPDATE SET
             worker_id = EXCLUDED.worker_id,
             acquired_at = EXCLUDED.acquired_at,
             expires_at = EXCLUDED.expires_at,
             metadata_json = EXCLUDED.metadata_json
           WHERE worker_locks.worker_id = EXCLUDED.worker_id OR worker_locks.expires_at <= NOW()`,
          [
            lock.lockName,
            lock.workerId,
            lock.acquiredAt,
            lock.expiresAt,
            JSON.stringify({ runId: lock.runId ?? null }),
          ],
        );
      }
    }

    if (input.deletedItemId) {
      await client.query(`DELETE FROM sweep_imported_products WHERE external_id = $1`, [input.deletedItemId]);
    }
  });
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
    fxRateUsed: pricing.fxRateUsed,
    fxConvertedAt: pricing.fxConvertedAt,
    qualityScore: computeProductQualityScore({
      title: raw.title,
      description: raw.description,
      imageUrl: raw.imageUrl,
      rating: raw.sellerRating,
      availability: raw.availability,
      variantsCount: raw.variants.length,
    }),
    estimatedLandedCostUsd: Number(
      (
        convertCurrency(pricing.displayedPrice, pricing.displayedCurrency, 'USD', currencies) +
        (shipEval.freeShippingEligible
          ? 0
          : convertCurrency(shipEval.shippingOption.shippingCost ?? 0, shipEval.shippingOption.shippingCurrency, 'USD', currencies))
      ).toFixed(2),
    ),
    workflowStage: 'DISCOVERED',
    retryCount: 0,
    sellerName: raw.sellerName,
    sellerRating: raw.sellerRating,
    reviewCount: null,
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
      item.workflowStage = 'PUBLISHED';
      item.isPublished = true;
      item.publishedProductId = `intl-sweep-${item.id}`;
    } else {
      item.importStatus = 'pending_review';
      item.workflowStage = 'REVIEW_REQUIRED';
      item.isPublished = false;
      item.validationErrors = check.reasons;
    }
  } else {
    const check = validateAutoPublishEligibility(item, { ...config, autoPublishRequireFreeRwanda: false });
    item.workflowStage = 'REVIEW_REQUIRED';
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
  explicitDevDb?: MarketHubDatabase | null;
}

export interface ExecuteProductSweepResult {
  jobs: SweepJob[];
  importedItems: SweepImportedProduct[];
  duplicatesSkipped: number;
  failedCount: number;
}

/**
 * Secondary Manual URL Sweep tool (preserved for optional ad-hoc imports alongside autonomous discovery).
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
      await persistSweepStateToPostgres({ job: blockedJob });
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
      await persistSweepStateToPostgres({ job: unsupportedJob });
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
    const jobFailed = extractResult.ok ? 0 : 1;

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

        if (built.isPublished && built.importStatus === 'published') {
          const catalogProduct = toInternationalImportProduct(
            built,
            supplier?.name ?? (detected.platform === 'aliexpress' ? 'AliExpress Affiliate' : 'Authorized Partner Feed'),
            currencies,
          );
          store.upsertPublishedSweepProduct(catalogProduct);
          const unified = await syncUnifiedCatalogItem({
            item: built,
            currencies,
            explicitDevDb: input.explicitDevDb,
          });
          built.markethubProductId = unified.productId;
          built.markethubListingId = unified.listingId;
        }

        store.upsertSweepItem(built);
        const initialHistory: SweepPriceHistoryEntry = {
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
        };
        store.appendSweepHistory(initialHistory);

        await persistSweepStateToPostgres({ item: built, historyEntry: initialHistory });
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
    await persistSweepStateToPostgres({ job });
    jobs.push(job);
  }

  return {
    jobs,
    importedItems,
    duplicatesSkipped,
    failedCount,
  };
}

export interface AutonomousDiscoveryCycleResult {
  ok: boolean;
  status: DiscoveryRunRecord['status'] | 'skipped_locked';
  run: DiscoveryRunRecord | null;
  discoveredCount: number;
  freeRwandaCount: number;
  rejectedShippingCount: number;
  importedCount: number;
  publishedCount: number;
  updatedCount: number;
  exceptionCount: number;
  duplicateCount: number;
  failedCount: number;
  missingEnvVars: string[];
  message: string;
}

/**
 * Autonomous AliExpress Discovery & Auto-Publishing Engine.
 * Runs category-scoped AliExpress Affiliate API searches for Rwanda (`RW`),
 * strictly verifies FREE_TO_RWANDA shipping, applies 15% markup, classifies into
 * MarketHub's unified categories, performs canonical product matching,
 * publishes passing products automatically, and queues uncertain/ambiguous items.
 */
export async function runAutonomousDiscoveryCycle(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  workerId: string;
  triggerSource: DiscoveryRunTrigger;
  idempotencyKey?: string;
  force?: boolean;
  categorySlugs?: string[];
  lockTtlMs?: number;
  now?: () => number;
  fetchImpl?: typeof safeFetchExternal;
  explicitDevDb?: MarketHubDatabase | null;
  onAdminNotification?: (alert: SweepMonitorAlert) => Promise<void> | void;
}): Promise<AutonomousDiscoveryCycleResult> {
  const { store, currencies, workerId, triggerSource } = input;
  const getNowMs = input.now ?? (() => Date.now());
  const lockTtlMs = Math.max(30_000, input.lockTtlMs ?? 300_000);
  const nowIso = new Date(getNowMs()).toISOString();
  const creds = inspectAliExpressAutonomousCredentials();

  // Strictly block any discovery simulation if official AliExpress Affiliate credentials are missing
  if (!creds.allCredentialsConfigured) {
    const errMsg = `AliExpress Affiliate API credentials missing (${creds.missingEnvVars.join(', ')}). Autonomous discovery halted without fabricating products.`;
    const nextConfig = store.updateSweepConfig(
      {
        engineStatus: 'NEEDS_CONFIGURATION',
        lastDiscoveryError: errMsg,
        schedulerHeartbeatAt: nowIso,
      },
      workerId,
    );
    await persistSweepStateToPostgres({ config: nextConfig });

    return {
      ok: false,
      status: 'awaiting_credentials',
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: creds.missingEnvVars,
      message: errMsg,
    };
  }

  const currentConfig = store.getSweepConfig();
  if (currentConfig.engineStatus === 'PAUSED' && !input.force) {
    return {
      ok: true,
      status: 'paused',
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: 'Autonomous discovery engine is currently paused.',
    };
  }

  const allDiscoveryCategories = store.getDiscoveryCategories().filter((c) => c.isEnabled);
  const selectedCategories =
    input.categorySlugs && input.categorySlugs.length > 0
      ? allDiscoveryCategories.filter(
          (c) => input.categorySlugs!.includes(c.slug) || input.categorySlugs!.includes(c.id),
        )
      : allDiscoveryCategories;

  if (selectedCategories.length === 0) {
    return {
      ok: true,
      status: 'completed',
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: 'No enabled discovery categories configured.',
    };
  }

  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    `auto-${triggerSource}-${Math.floor(getNowMs() / 60_000)}-${selectedCategories.length}`;

  // Daily API request quota window check & 24h auto-reset
  const nowMs = getNowMs();
  const quotaResetMs = currentConfig.dailyQuotaResetAt ? Date.parse(currentConfig.dailyQuotaResetAt) : 0;
  const dailyApiLimit = currentConfig.dailyApiRequestLimit ?? 2000;
  let dailyRequestsUsed =
    quotaResetMs && quotaResetMs > nowMs ? (currentConfig.dailyApiRequestsUsed ?? 0) : 0;
  const dailyQuotaResetAt =
    quotaResetMs && quotaResetMs > nowMs
      ? currentConfig.dailyQuotaResetAt!
      : new Date(nowMs + 86_400_000).toISOString();

  if (dailyRequestsUsed >= dailyApiLimit) {
    const quotaErr = `Daily AliExpress API request limit reached (${dailyRequestsUsed}/${dailyApiLimit}). Waiting until ${dailyQuotaResetAt}.`;
    const cfg = store.updateSweepConfig(
      {
        dailyApiRequestsUsed: dailyRequestsUsed,
        dailyQuotaResetAt,
        lastDiscoveryError: quotaErr,
        schedulerHeartbeatAt: nowIso,
      },
      workerId,
    );
    await persistSweepStateToPostgres({ config: cfg });
    return {
      ok: false,
      status: 'rate_limited',
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: quotaErr,
    };
  }

  // Distributed lock acquisition (PG atomic lock when configured + in-memory/file lock)
  const localLockBefore = store.getWorkerLock('autonomous_discovery_worker', nowMs);
  const callerHeldLock = Boolean(localLockBefore && localLockBefore.workerId === workerId);

  if (isPostgresConfigured()) {
    const nowPgIso = new Date(nowMs).toISOString();
    await withTransaction(async (client) => {
      // Recover expired stale locks in PostgreSQL before attempting acquisition
      await client.query(
        `UPDATE discovery_runs
         SET status = 'failed',
             error_message = COALESCE(error_message, 'Worker lock expired before completion; recovered automatically.'),
             finished_at = NOW()
         WHERE status = 'running' AND lock_expires_at <= $1`,
        [nowPgIso],
      );
      await client.query(`DELETE FROM worker_locks WHERE expires_at <= $1`, [nowPgIso]).catch(() => undefined);
    });

    const pgLockAcquire = await acquirePersistentWorkerLock({
      store,
      ownerId: workerId,
      ttlMs: lockTtlMs,
      nowMs,
    });
    if (!pgLockAcquire.acquired) {
      return {
        ok: false,
        status: 'skipped_locked',
        run: null,
        discoveredCount: 0,
        freeRwandaCount: 0,
        rejectedShippingCount: 0,
        importedCount: 0,
        publishedCount: 0,
        updatedCount: 0,
        exceptionCount: 0,
        duplicateCount: 0,
        failedCount: 0,
        missingEnvVars: [],
        message: `Another worker holds the PostgreSQL discovery lock (${pgLockAcquire.lock.workerId}).`,
      };
    }
  }

  const lockRes = store.tryAcquireDiscoveryLock({
    workerId,
    triggerSource,
    idempotencyKey,
    categoriesTotal: selectedCategories.length,
    lockTtlMs,
    nowMs,
  });

  if (!lockRes.acquired || !lockRes.run) {
    if (isPostgresConfigured() && !callerHeldLock) {
      await releasePersistentWorkerLock({ store, ownerId: workerId }).catch(() => undefined);
    }
    return {
      ok: false,
      status: 'skipped_locked',
      run: lockRes.existingRun ?? null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: `Skipped overlapping run: lock already held (${lockRes.existingRun?.id ?? 'duplicate idempotencyKey'}).`,
    };
  }

  const run = lockRes.run;
  const workerLockRes = store.acquireWorkerLock({
    ownerId: workerId,
    ttlMs: lockTtlMs,
    runId: run.id,
    nowMs,
  });
  try {
    await persistSweepStateToPostgres({
      discoveryRun: run,
      workerLock: workerLockRes.acquired ? { action: 'upsert', lock: workerLockRes.lock } : undefined,
    });
  } catch (pgLockErr) {
    // Release local/PG lock if PostgreSQL unique index rejected concurrent insert
    store.updateDiscoveryRun(run.id, {
      status: 'failed',
      errorMessage: pgLockErr instanceof Error ? pgLockErr.message : 'PostgreSQL lock conflict.',
      finishedAt: new Date(getNowMs()).toISOString(),
    });
    if (!callerHeldLock) {
      await releasePersistentWorkerLock({ store, ownerId: workerId }).catch(() => undefined);
    }
    return {
      ok: false,
      status: 'skipped_locked',
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: 'Another worker holds the PostgreSQL discovery lock.',
    };
  }

  const logs: SweepJobLogEntry[] = [...run.logs];
  const canonicalCategories: Category[] = await listCanonicalCategories(input.explicitDevDb);
  let canonicalProducts = await listCanonicalProductsForMatching(input.explicitDevDb);
  const aliExpressSupplier = store.getSupplierById('sup-aliexpress');
  const rwCountryConfig = store.getCountryConfig('RW');

  let categoriesCompleted = 0;
  let discoveredCount = 0;
  let freeRwandaCount = 0;
  let rejectedShippingCount = 0;
  let importedCount = 0;
  let publishedCount = 0;
  let updatedCount = 0;
  const unavailableCount = 0;
  let exceptionCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;
  let quotaRemaining: number | null = currentConfig.apiQuotaRemaining;
  let rateLimitedHit = false;
  let lockLost = false;
  let lastError: string | null = null;

  const checkpointCategoryProgress = async (updatedDcat?: DiscoveryCategoryConfig | null): Promise<boolean> => {
    const checkpointNowMs = getNowMs();
    const renewal = await renewPersistentWorkerLock({
      store,
      ownerId: workerId,
      ttlMs: lockTtlMs,
      runId: run.id,
      nowMs: checkpointNowMs,
    });

    if (!renewal.renewed || !renewal.lock) {
      lockLost = true;
      failedCount += 1;
      lastError = renewal.reason || `Worker "${workerId}" lost discovery lock ownership at checkpoint; aborting safely.`;
      logs.push({
        timestamp: new Date(checkpointNowMs).toISOString(),
        level: 'error',
        message: lastError,
      });
      return false;
    }

    const checkpointRun = store.updateDiscoveryRun(run.id, {
      lockExpiresAt: renewal.lock.expiresAt,
      categoriesCompleted,
      discoveredCount,
      freeRwandaCount,
      rejectedShippingCount,
      importedCount,
      publishedCount,
      updatedCount,
      unavailableCount,
      exceptionCount,
      duplicateCount,
      failedCount,
      logs,
    });

    if (updatedDcat || checkpointRun) {
      await persistSweepStateToPostgres({
        discoveryCategory: updatedDcat ?? undefined,
        discoveryRun: checkpointRun ?? undefined,
      });
    }
    return true;
  };

  const activeGenuineImportsCount = () =>
    store
      .getSweepItems()
      .filter(
        (i) =>
          !i.isDuplicate &&
          i.supplierId !== 'sup-demo-intl' &&
          i.importStatus !== 'rejected' &&
          i.importStatus !== 'rejected_shipping',
      ).length;

  const perCategoryLimit = Math.max(
    1,
    Math.min(
      50,
      currentConfig.productsPerCategory ||
        Math.ceil(currentConfig.productsPerRun / Math.max(1, selectedCategories.length)),
    ),
  );

  const maxImportedProducts = currentConfig.maxImportedProducts ?? 500;
  const minQualityScore = currentConfig.minQualityScore ?? 0.45;

  try {
  for (const dcat of selectedCategories) {
    if (discoveredCount >= currentConfig.productsPerRun) {
      break;
    }
    const remainingApiBudget = Math.max(0, dailyApiLimit - dailyRequestsUsed);
    if (remainingApiBudget <= 0) {
      rateLimitedHit = true;
      lastError = `Daily AliExpress API request limit (${dailyApiLimit}) reached mid-run.`;
      logs.push({
        timestamp: new Date(getNowMs()).toISOString(),
        level: 'warn',
        message: lastError,
      });
      break;
    }

    const catCheckIso = new Date(getNowMs()).toISOString();
    const runBudgetLeft = Math.max(1, currentConfig.productsPerRun - discoveredCount);
    const categoryTargetCount = Math.min(perCategoryLimit, runBudgetLeft);
    const discoveryRes = await discoverAliExpressProductsForCategory({
      aliexpressCategoryId: dcat.aliexpressCategoryId,
      keywords: dcat.keywords,
      destinationCountry: currentConfig.destinationCountry ?? 'RW',
      pageNo: 1,
      pageSize: Math.min(50, categoryTargetCount),
      maxProducts: categoryTargetCount,
      minSupplierPriceUsd: currentConfig.minSupplierPriceUsd,
      maxSupplierPriceUsd: currentConfig.maxSupplierPriceUsd,
      remainingApiBudget,
      fetchImpl: input.fetchImpl,
    });

    dailyRequestsUsed += discoveryRes.apiCallsMade;

    if (discoveryRes.quotaRemaining !== null) {
      quotaRemaining = discoveryRes.quotaRemaining;
    }

    if (!discoveryRes.ok) {
      failedCount += 1;
      lastError = discoveryRes.message;
      logs.push({
        timestamp: catCheckIso,
        level: discoveryRes.rateLimited ? 'warn' : 'error',
        message: `[${dcat.name}] ${discoveryRes.message}`,
      });
      if (discoveryRes.rateLimited) {
        rateLimitedHit = true;
        break;
      }
      categoriesCompleted += 1;
      const lockKept = await checkpointCategoryProgress(null);
      if (!lockKept) break;
      continue;
    }

    let catFreeCount = 0;
    const catTotal = discoveryRes.candidates.length;
    discoveredCount += catTotal;

    for (const candidate of discoveryRes.candidates) {
      const p = candidate.product;
      const itemNow = new Date().toISOString();
      const canonicalUrl = canonicalizeProductUrl(p.productUrl);

      // Apply optional seller/review quality filters
      if (
        currentConfig.minSellerRating !== null &&
        p.rating !== null &&
        p.rating < currentConfig.minSellerRating
      ) {
        continue;
      }
      if (
        currentConfig.minReviewCount !== null &&
        p.reviewCount !== null &&
        p.reviewCount < currentConfig.minReviewCount
      ) {
        continue;
      }

      const existingItems = store.getSweepItems();
      const duplicateMatch =
        currentConfig.enableDuplicateDetection !== false
          ? findDuplicateSweepItem(existingItems, {
              supplierId: 'sup-aliexpress',
              supplierProductId: p.externalProductId,
              canonicalUrl,
              gtin: p.gtin,
            })
          : undefined;

      const supplierPriceUsd = convertCurrency(p.originalPrice, p.originalCurrency, 'USD', currencies);
      const shipEval = evaluateRwandaShipping({
        destinationCountry: currentConfig.destinationCountry ?? 'RW',
        shipsToDestination: candidate.shippingOption.shipsToDestination,
        shippingVerified: candidate.shippingOption.shippingVerified,
        shippingCost: candidate.shippingOption.shippingCost,
        shippingCurrency: candidate.shippingOption.shippingCurrency,
        freeShippingEligible: candidate.shippingOption.freeShippingEligible,
        freeShippingCondition: candidate.shippingOption.freeShippingCondition,
        freeShippingMinOrderUsd: candidate.shippingOption.freeShippingMinOrderUsd,
        freeShippingMinQuantity: candidate.shippingOption.freeShippingMinQuantity,
        supplierPriceUsd,
        carrierOrMethod: candidate.shippingOption.carrierOrMethod,
        deliveryRestrictions: candidate.shippingOption.deliveryRestrictions,
        estimatedDeliveryMinDays: candidate.shippingOption.estimatedDeliveryMinDays,
        estimatedDeliveryMaxDays: candidate.shippingOption.estimatedDeliveryMaxDays,
        lastVerifiedAt: itemNow,
      });

      const computedQuality = computeProductQualityScore({
        title: p.title,
        description: p.description,
        imageUrl: p.imageUrl,
        rating: p.rating,
        reviewCount: p.reviewCount,
        orderVolume: p.orderVolume,
        availability: p.availability,
        variantsCount: p.variants.length,
      });

      // Handle already-known product cleanly without creating duplicates
      if (duplicateMatch) {
        duplicateCount += 1;
        const nextMarkup = resolveEffectiveMarkupPercent({
          config: currentConfig,
          categorySlug: duplicateMatch.categorySlug,
          categoryId: duplicateMatch.categoryId,
        });
        const nextPricing = calculateSweepPricing({
          supplierPrice: p.originalPrice,
          supplierCurrency: p.originalCurrency,
          currencies,
          markupPercent: nextMarkup,
          roundingMode: currentConfig.roundingMode,
        });
        const priceMoved = Math.abs(nextPricing.supplierPrice - duplicateMatch.supplierPrice) >= 0.01;
        const shipChanged = shipEval.status !== duplicateMatch.rwandaShippingStatus;
        if (priceMoved || shipChanged || p.availability !== duplicateMatch.availability) {
          updatedCount += 1;
          const nextPublished =
            duplicateMatch.isPublished &&
            p.availability !== 'out_of_stock' &&
            p.availability !== 'unavailable' &&
            shipEval.status !== 'SHIPPING_UNAVAILABLE' &&
            (!currentConfig.autoPublishRequireFreeRwanda || shipEval.status === 'FREE_TO_RWANDA');

          const commRate = p.affiliateCommissionRate ?? duplicateMatch.affiliateCommissionRate ?? null;
          const commAmount =
            commRate !== null ? Number(((nextPricing.supplierPrice * commRate) / 100).toFixed(2)) : null;

          const updatedExisting: SweepImportedProduct = {
            ...duplicateMatch,
            supplierPrice: nextPricing.supplierPrice,
            supplierCurrency: nextPricing.supplierCurrency,
            markupAmount: nextPricing.markupAmount,
            displayedPrice: nextPricing.displayedPrice,
            fxRateUsed: nextPricing.fxRateUsed,
            fxConvertedAt: nextPricing.fxConvertedAt,
            qualityScore: computedQuality,
            affiliateCommissionRate: commRate,
            affiliateCommissionAmount: commAmount,
            availability: p.availability,
            stockQuantity: p.stockQuantity,
            rwandaShippingStatus: shipEval.status,
            shippingCost: shipEval.shippingOption.shippingCost,
            shippingCurrency: shipEval.shippingOption.shippingCurrency,
            freeShippingEligible: shipEval.freeShippingEligible,
            shippingEvidence: candidate.shippingEvidence,
            isPublished: nextPublished,
            workflowStage: nextPublished
              ? 'PUBLISHED'
              : shipEval.status === 'SHIPPING_UNAVAILABLE' || (shipEval.status !== 'FREE_TO_RWANDA' && currentConfig.autoPublishRequireFreeRwanda)
                ? 'REJECTED'
                : duplicateMatch.workflowStage,
            importStatus: nextPublished
              ? 'published'
              : shipEval.status !== 'FREE_TO_RWANDA' && currentConfig.autoPublishRequireFreeRwanda
                ? 'rejected_shipping'
                : duplicateMatch.importStatus,
            rejectionReason:
              shipEval.status !== 'FREE_TO_RWANDA' && currentConfig.autoPublishRequireFreeRwanda
                ? shipEval.reason
                : null,
            lastCheckedAt: itemNow,
            updatedAt: itemNow,
          };

          if (updatedExisting.isPublished && updatedExisting.importStatus === 'published') {
            const unified = await syncUnifiedCatalogItem({
              item: updatedExisting,
              currencies,
              matchedCanonicalProductId: updatedExisting.markethubProductId,
              explicitDevDb: input.explicitDevDb,
            });
            updatedExisting.markethubProductId = unified.productId;
            updatedExisting.markethubListingId = unified.listingId;
            store.upsertPublishedSweepProduct(
              toInternationalImportProduct(
                updatedExisting,
                aliExpressSupplier?.name ?? 'AliExpress Affiliate (Official IOP API)',
                currencies,
              ),
            );
          } else if (duplicateMatch.isPublished) {
            if (updatedExisting.publishedProductId) {
              store.removePublishedSweepProduct(updatedExisting.publishedProductId);
            }
            await deactivateUnifiedCatalogItem({
              item: updatedExisting,
              reason: shipEval.reason,
              explicitDevDb: input.explicitDevDb,
            });
          }

          const statusHist: SupplierStatusHistoryEntry = {
            id: uid('sst'),
            supplierId: updatedExisting.supplierId,
            sweepItemId: updatedExisting.id,
            previousStatus: duplicateMatch.availability,
            nextStatus: updatedExisting.availability,
            previousShippingStatus: duplicateMatch.rwandaShippingStatus,
            nextShippingStatus: updatedExisting.rwandaShippingStatus,
            note: `Discovery refresh: price ${duplicateMatch.supplierPrice} -> ${updatedExisting.supplierPrice} ${updatedExisting.supplierCurrency}`,
            recordedAt: itemNow,
          };
          store.appendSupplierStatusHistory(statusHist);
          store.upsertSweepItem(updatedExisting);
          await persistSweepStateToPostgres({ item: updatedExisting, supplierStatusHistoryEntry: statusHist });
        }
        continue;
      }

      // Respect global imported product limit
      if (activeGenuineImportsCount() >= maxImportedProducts) {
        logs.push({
          timestamp: itemNow,
          level: 'warn',
          message: `Reached maxImportedProducts cap (${maxImportedProducts}); skipping additional new products.`,
        });
        break;
      }

      // Check delivery window filter
      if (
        currentConfig.maxDeliveryDays !== null &&
        shipEval.shippingOption.estimatedDeliveryMaxDays !== null &&
        shipEval.shippingOption.estimatedDeliveryMaxDays > currentConfig.maxDeliveryDays
      ) {
        rejectedShippingCount += 1;
        continue;
      }

      // Classify into MarketHub canonical taxonomy
      const classification = await classifyDiscoveredProduct({
        title: p.title,
        description: p.description,
        supplierCategoryHint: candidate.categoryNameHint,
        mappedMarketHubCategorySlug: dcat.markethubCategorySlug,
        categories: canonicalCategories,
      });

      const markupPercent = resolveEffectiveMarkupPercent({
        config: currentConfig,
        categorySlug: classification.categorySlug,
        categoryId: classification.categoryId,
      });
      const pricing = calculateSweepPricing({
        supplierPrice: p.originalPrice,
        supplierCurrency: p.originalCurrency,
        currencies,
        markupPercent,
        roundingMode: currentConfig.roundingMode,
      });

      const isFreeRwanda = shipEval.status === 'FREE_TO_RWANDA';
      const isCommercialShippingAllowed =
        isFreeRwanda ||
        (!currentConfig.autoPublishRequireFreeRwanda &&
          (shipEval.status === 'PAID_SHIPPING' || shipEval.status === 'SHIPPING_UNVERIFIED'));

      if (isFreeRwanda) {
        freeRwandaCount += 1;
        catFreeCount += 1;
      } else {
        rejectedShippingCount += 1;
      }

      // Canonical match evaluation against existing MarketHub products
      const matchOutcome = isCommercialShippingAllowed
        ? matchAgainstUnifiedCatalog({
            title: p.title,
            gtin: p.gtin,
            imageUrl: p.imageUrl,
            existingProducts: canonicalProducts,
          })
        : { kind: 'no_match' as const, matchedProduct: null, confidence: 0, reason: '' };

      const commRate = p.affiliateCommissionRate ?? null;
      const commAmount =
        commRate !== null ? Number(((pricing.supplierPrice * commRate) / 100).toFixed(2)) : null;

      const newItemId = uid('swp');
      const built: SweepImportedProduct = {
        id: newItemId,
        sweepJobId: run.id,
        discoveryRunId: run.id,
        discoveryCategorySlug: dcat.slug,
        supplierId: 'sup-aliexpress',
        supplierPlatform: 'aliexpress',
        supplierProductId: p.externalProductId,
        sku: p.sku,
        gtin: p.gtin,
        canonicalUrl,
        title: p.title,
        description: p.description,
        imageUrl: p.imageUrl,
        images: p.images,
        categoryId: classification.categoryId,
        categorySlug: classification.categorySlug,
        categoryName: classification.categoryName,
        variants: p.variants,
        availableSizes: [],
        availableColors: [],
        supplierPrice: pricing.supplierPrice,
        supplierCurrency: pricing.supplierCurrency,
        markupPercent: pricing.markupPercent,
        markupAmount: pricing.markupAmount,
        displayedPrice: pricing.displayedPrice,
        displayedCurrency: pricing.displayedCurrency,
        roundingRule: pricing.roundingRule,
        fxRateUsed: pricing.fxRateUsed,
        fxConvertedAt: pricing.fxConvertedAt,
        qualityScore: computedQuality,
        affiliateCommissionRate: commRate,
        affiliateCommissionAmount: commAmount,
        estimatedLandedCostUsd: null,
        workflowStage: 'DISCOVERED',
        retryCount: 0,
        sellerName: p.sellerName || 'AliExpress Verified Seller',
        sellerRating: p.rating,
        reviewCount: p.reviewCount,
        sourceUrl: p.productUrl,
        affiliateUrl: p.affiliateUrl,
        availability: p.availability,
        stockQuantity: p.stockQuantity,
        rwandaShippingStatus: shipEval.status,
        shippingCost: shipEval.shippingOption.shippingCost,
        shippingCurrency: shipEval.shippingOption.shippingCurrency,
        shippingDestination: currentConfig.destinationCountry ?? 'RW',
        freeShippingEligible: shipEval.freeShippingEligible,
        freeShippingCondition: shipEval.shippingOption.freeShippingCondition,
        freeShippingMinOrderUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
        freeShippingMinQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
        shippingMethod: shipEval.shippingOption.carrierOrMethod,
        deliveryRestrictions: shipEval.shippingOption.deliveryRestrictions ?? null,
        estimatedDeliveryMinDays: shipEval.shippingOption.estimatedDeliveryMinDays,
        estimatedDeliveryMaxDays: shipEval.shippingOption.estimatedDeliveryMaxDays,
        shippingEvidence: candidate.shippingEvidence,
        importStatus: 'pending_review',
        isPublished: false,
        isDuplicate: false,
        duplicateOfId: null,
        validationErrors: [],
        failureReason: null,
        rejectionReason: null,
        exceptionReason: null,
        candidateMatchProductId: matchOutcome.matchedProduct?.id ?? null,
        matchConfidence: matchOutcome.confidence > 0 ? matchOutcome.confidence : null,
        classificationConfidence: classification.confidence,
        markethubProductId: matchOutcome.kind === 'exact_match' ? matchOutcome.matchedProduct?.id ?? null : null,
        markethubListingId: null,
        lastCheckedAt: itemNow,
        publishedProductId: null,
        createdAt: itemNow,
        updatedAt: itemNow,
      };

      // Populate indicative landed cost estimate in USD cleanly
      if (rwCountryConfig) {
        const previewProduct = toInternationalImportProduct(
          built,
          aliExpressSupplier?.name ?? 'AliExpress Affiliate (Official IOP API)',
          currencies,
        );
        const rwShip = previewProduct.shippingOptions.RW;
        if (rwShip) {
          const landed = calculateInternationalLandedCost({
            product: previewProduct,
            shipping: rwShip,
            countryConfig: rwCountryConfig,
            displayCurrency: 'USD',
            currencies,
          });
          built.estimatedLandedCostUsd = landed.totalIndicativeCostConverted;
        }
      }

      // Decision Gate 1: Reject unavailable shipping OR paid shipping under strict free-RW policy;
      // preserve SHIPPING_UNVERIFIED items in manual review without inventing free shipping or rejecting as unavailable.
      if (
        shipEval.status === 'SHIPPING_UNAVAILABLE' ||
        (shipEval.status === 'PAID_SHIPPING' && currentConfig.autoPublishRequireFreeRwanda)
      ) {
        built.importStatus = 'rejected_shipping';
        built.workflowStage = 'REJECTED';
        built.isPublished = false;
        built.rejectionReason = candidate.shippingEvidence.reason;
        built.validationErrors = [candidate.shippingEvidence.reason];
        const rejPubHist: PublicationHistoryEntry = {
          id: uid('pubh'),
          sweepItemId: built.id,
          markethubProductId: built.markethubProductId ?? null,
          markethubListingId: built.markethubListingId ?? null,
          action: 'rejected',
          reason: candidate.shippingEvidence.reason,
          actor: workerId,
          createdAt: itemNow,
        };
        store.upsertSweepItem(built);
        store.appendPublicationHistory(rejPubHist);
        await persistSweepStateToPostgres({ item: built, publicationHistoryEntry: rejPubHist });
        continue;
      }

      importedCount += 1;

      if (shipEval.status === 'SHIPPING_UNVERIFIED' && currentConfig.autoPublishRequireFreeRwanda) {
        built.importStatus = 'pending_review';
        built.workflowStage = 'REVIEW_REQUIRED';
        built.isPublished = false;
        built.freeShippingEligible = false;
        built.validationErrors = [candidate.shippingEvidence.reason];
        built.exceptionReason =
          'Rwanda shipping could not be verified by supplier API (shipping method unavailable or unconfirmed); held out of auto-publish without claiming free shipping.';
        const unvPubHist: PublicationHistoryEntry = {
          id: uid('pubh'),
          sweepItemId: built.id,
          markethubProductId: built.markethubProductId ?? null,
          markethubListingId: built.markethubListingId ?? null,
          action: 'held_shipping_unverified',
          reason: built.exceptionReason,
          actor: workerId,
          createdAt: itemNow,
        };
        store.upsertSweepItem(built);
        store.appendPublicationHistory(unvPubHist);
        await persistSweepStateToPostgres({ item: built, publicationHistoryEntry: unvPubHist });
        continue;
      }

      // Decision Gate 2: Route low quality score, uncertain categorization, OR ambiguous canonical matches to Exception Review queue
      if (
        computedQuality < minQualityScore ||
        classification.uncertain ||
        matchOutcome.kind === 'ambiguous_match'
      ) {
        built.importStatus = 'exception_review';
        built.workflowStage = 'REVIEW_REQUIRED';
        built.isPublished = false;
        built.exceptionReason =
          computedQuality < minQualityScore
            ? `Product quality score (${computedQuality}) below threshold (${minQualityScore}).`
            : classification.uncertain
              ? classification.reason
              : matchOutcome.reason;
        const excPubHist: PublicationHistoryEntry = {
          id: uid('pubh'),
          sweepItemId: built.id,
          markethubProductId: built.markethubProductId ?? null,
          markethubListingId: built.markethubListingId ?? null,
          action: 'exception_queued',
          reason: built.exceptionReason,
          actor: workerId,
          createdAt: itemNow,
        };
        exceptionCount += 1;
        store.upsertSweepItem(built);
        store.appendPublicationHistory(excPubHist);
        await persistSweepStateToPostgres({ item: built, publicationHistoryEntry: excPubHist });
        continue;
      }

      // Decision Gate 3: Auto-publish if mode is AUTO_PUBLISH and eligibility passes
      let pubHistEntry: PublicationHistoryEntry | undefined;
      if (currentConfig.publishingMode === 'AUTO_PUBLISH') {
        const elig = validateAutoPublishEligibility(built, currentConfig);
        if (elig.eligible) {
          built.importStatus = 'published';
          built.workflowStage = 'PUBLISHED';
          built.isPublished = true;
          built.publishedProductId = `intl-sweep-${built.id}`;

          const unified = await syncUnifiedCatalogItem({
            item: built,
            currencies,
            matchedCanonicalProductId: built.markethubProductId,
            explicitDevDb: input.explicitDevDb,
          });
          built.markethubProductId = unified.productId;
          built.markethubListingId = unified.listingId;

          store.upsertPublishedSweepProduct(
            toInternationalImportProduct(
              built,
              aliExpressSupplier?.name ?? 'AliExpress Affiliate (Official IOP API)',
              currencies,
            ),
          );
          publishedCount += 1;
          canonicalProducts = await listCanonicalProductsForMatching(input.explicitDevDb);
          pubHistEntry = {
            id: uid('pubh'),
            sweepItemId: built.id,
            markethubProductId: built.markethubProductId ?? null,
            markethubListingId: built.markethubListingId ?? null,
            action: 'auto_published',
            reason: `Auto-published in ${classification.categoryName} (${built.rwandaShippingStatus}, quality=${computedQuality})`,
            actor: workerId,
            createdAt: itemNow,
          };
        } else {
          built.importStatus = 'exception_review';
          built.workflowStage = 'REVIEW_REQUIRED';
          built.isPublished = false;
          built.validationErrors = elig.reasons;
          built.exceptionReason = elig.reasons.join(' ');
          exceptionCount += 1;
          pubHistEntry = {
            id: uid('pubh'),
            sweepItemId: built.id,
            markethubProductId: built.markethubProductId ?? null,
            markethubListingId: built.markethubListingId ?? null,
            action: 'exception_queued',
            reason: built.exceptionReason,
            actor: workerId,
            createdAt: itemNow,
          };
        }
      } else {
        built.importStatus = 'pending_review';
        built.workflowStage = 'VALIDATED';
        built.isPublished = false;
      }

      store.upsertSweepItem(built);
      if (pubHistEntry) store.appendPublicationHistory(pubHistEntry);
      const histEntry: SweepPriceHistoryEntry = {
        id: uid('shist'),
        importedProductId: built.id,
        supplierPrice: built.supplierPrice,
        displayedPrice: built.displayedPrice,
        currencyCode: built.displayedCurrency,
        rwandaShippingStatus: built.rwandaShippingStatus,
        shippingCost: built.shippingCost,
        availability: built.availability,
        note: `Autonomous discovery import (${dcat.name}, +${built.markupPercent}% markup)`,
        recordedAt: itemNow,
      };
      store.appendSweepHistory(histEntry);
      await persistSweepStateToPostgres({
        item: built,
        historyEntry: histEntry,
        publicationHistoryEntry: pubHistEntry,
      });
    }

    categoriesCompleted += 1;
    const updatedDcat = store.updateDiscoveryCategory(dcat.id, {
      lastDiscoveredAt: catCheckIso,
      lastItemCount: catTotal,
      lastFreeRwandaCount: catFreeCount,
    });
    logs.push({
      timestamp: catCheckIso,
      level: 'info',
      message: `[${dcat.name}] Discovered ${catTotal} item(s), ${catFreeCount} verified FREE_TO_RWANDA.`,
    });

    // Checkpoint discovery run progress + extend persistent PostgreSQL & in-memory lock TTL
    const lockKept = await checkpointCategoryProgress(updatedDcat);
    if (!lockKept) {
      break;
    }
  }
  } catch (unexpectedErr) {
    failedCount += 1;
    lastError = unexpectedErr instanceof Error ? unexpectedErr.message : 'Unexpected discovery runtime error.';
    logs.push({
      timestamp: new Date(getNowMs()).toISOString(),
      level: 'error',
      message: lastError,
    });
  }

  const finishedNowMs = getNowMs();
  const finishedIso = new Date(finishedNowMs).toISOString();
  const finalStatus: DiscoveryRunRecord['status'] = lockLost
    ? 'failed'
    : rateLimitedHit
      ? 'rate_limited'
      : failedCount > 0 && categoriesCompleted > 0
        ? 'partial'
        : failedCount > 0 && categoriesCompleted === 0
          ? 'failed'
          : 'completed';

  const nextDiscoveryAt = new Date(
    finishedNowMs + Math.max(15, currentConfig.discoveryIntervalMinutes) * 60_000,
  ).toISOString();

  const completedRun = store.updateDiscoveryRun(run.id, {
    status: finalStatus,
    categoriesCompleted,
    discoveredCount,
    freeRwandaCount,
    rejectedShippingCount,
    importedCount,
    publishedCount,
    updatedCount,
    unavailableCount,
    exceptionCount,
    duplicateCount,
    failedCount,
    errorMessage: lastError,
    logs,
    finishedAt: finishedIso,
  });

  const nextConfig = store.updateSweepConfig(
    {
      lastDiscoveryAt: finishedIso,
      nextDiscoveryAt,
      lastDiscoveryError: lastError,
      apiQuotaRemaining: quotaRemaining,
      dailyApiRequestsUsed: dailyRequestsUsed,
      dailyQuotaResetAt,
      schedulerHeartbeatAt: finishedIso,
    },
    workerId,
  );

  const lockToRelease = !callerHeldLock && !lockLost ? store.getWorkerLock('autonomous_discovery_worker', finishedNowMs) : null;
  if (!callerHeldLock && !lockLost) {
    store.releaseWorkerLock('autonomous_discovery_worker', workerId);
  }
  await persistSweepStateToPostgres({
    config: nextConfig,
    discoveryRun: completedRun ?? undefined,
    workerLock: lockToRelease ? { action: 'release', lock: lockToRelease } : undefined,
  });

  return {
    ok: finalStatus === 'completed' || finalStatus === 'partial',
    status: finalStatus,
    run: completedRun,
    discoveredCount,
    freeRwandaCount,
    rejectedShippingCount,
    importedCount,
    publishedCount,
    updatedCount,
    exceptionCount,
    duplicateCount,
    failedCount,
    missingEnvVars: [],
    message:
      lastError ||
      `Discovery run completed: ${discoveredCount} discovered, ${freeRwandaCount} free to Rwanda, ${publishedCount} published, ${exceptionCount} queued for exception review.`,
  };
}

/**
 * Resolves an Exception Review queue item (ambiguous product match or uncertain category).
 */
export async function resolveExceptionItem(input: {
  store: InternationalImportsStore;
  id: string;
  action: 'approve_publish' | 'reject';
  categoryId?: string;
  matchProductId?: string | 'new';
  currencies: CurrencyInfo[];
  actorEmail: string;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<SweepImportedProduct | null> {
  const existing = input.store.getSweepItemById(input.id);
  if (!existing) return null;

  if (input.action === 'reject') {
    return rejectSweepItem(input.store, input.id, input.explicitDevDb);
  }

  const now = new Date().toISOString();
  const categories = await listCanonicalCategories(input.explicitDevDb);
  const chosenCategory = input.categoryId
    ? categories.find((c) => c.id === input.categoryId || c.slug === input.categoryId)
    : undefined;

  const targetMatchId =
    input.matchProductId === 'new'
      ? null
      : input.matchProductId || existing.candidateMatchProductId || null;

  const updated: SweepImportedProduct = {
    ...existing,
    categoryId: chosenCategory?.id ?? existing.categoryId,
    categorySlug: chosenCategory?.slug ?? existing.categorySlug,
    categoryName: chosenCategory?.name ?? existing.categoryName,
    markethubProductId: targetMatchId,
    exceptionReason: null,
    validationErrors: [],
    workflowStage: 'PUBLISHED',
    importStatus: 'published',
    isPublished: true,
    publishedProductId: existing.publishedProductId || `intl-sweep-${existing.id}`,
    updatedAt: now,
  };

  const check = validateAutoPublishEligibility(
    updated,
    { ...input.store.getSweepConfig(), minQualityScore: 0 },
    { allowMissingImage: true },
  );
  if (!check.eligible) {
    throw new Error(`Cannot approve exception item: ${check.reasons.join(' ')}`);
  }

  const unified = await syncUnifiedCatalogItem({
    item: updated,
    currencies: input.currencies,
    matchedCanonicalProductId: targetMatchId,
    explicitDevDb: input.explicitDevDb,
  });
  updated.markethubProductId = unified.productId;
  updated.markethubListingId = unified.listingId;

  const supplier = input.store.getSupplierById(updated.supplierId);
  input.store.upsertPublishedSweepProduct(
    toInternationalImportProduct(updated, supplier?.name ?? 'AliExpress Affiliate', input.currencies),
  );
  const pubHist: PublicationHistoryEntry = {
    id: uid('pubh'),
    sweepItemId: updated.id,
    markethubProductId: updated.markethubProductId ?? null,
    markethubListingId: updated.markethubListingId ?? null,
    action: 'exception_resolved',
    reason: 'Admin resolved exception and published item',
    actor: input.actorEmail,
    createdAt: now,
  };
  input.store.appendPublicationHistory(pubHist);
  input.store.upsertSweepItem(updated);
  await persistSweepStateToPostgres({ item: updated, publicationHistoryEntry: pubHist });
  return updated;
}

export async function approveSweepItem(
  store: InternationalImportsStore,
  id: string,
  currencies: CurrencyInfo[],
  actorEmail: string,
  autoPublishNow = false,
  explicitDevDb?: MarketHubDatabase | null,
): Promise<SweepImportedProduct | null> {
  const existing = store.getSweepItemById(id);
  if (!existing) return null;
  const now = new Date().toISOString();

  if (autoPublishNow) {
    return publishSweepItem(store, id, currencies, actorEmail, explicitDevDb);
  }

  const updated: SweepImportedProduct = {
    ...existing,
    importStatus: 'approved',
    workflowStage: 'VALIDATED',
    updatedAt: now,
  };
  const pubHist: PublicationHistoryEntry = {
    id: uid('pubh'),
    sweepItemId: updated.id,
    markethubProductId: updated.markethubProductId ?? null,
    markethubListingId: updated.markethubListingId ?? null,
    action: 'approved',
    reason: 'Admin approved item',
    actor: actorEmail,
    createdAt: now,
  };
  store.appendPublicationHistory(pubHist);
  store.upsertSweepItem(updated);
  await persistSweepStateToPostgres({ item: updated, publicationHistoryEntry: pubHist });
  return updated;
}

export async function rejectSweepItem(
  store: InternationalImportsStore,
  id: string,
  explicitDevDb?: MarketHubDatabase | null,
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
    workflowStage: 'REJECTED',
    isPublished: false,
    updatedAt: now,
  };
  await deactivateUnifiedCatalogItem({
    item: updated,
    reason: 'Rejected by admin',
    explicitDevDb,
  });
  const pubHist: PublicationHistoryEntry = {
    id: uid('pubh'),
    sweepItemId: updated.id,
    markethubProductId: updated.markethubProductId ?? null,
    markethubListingId: updated.markethubListingId ?? null,
    action: 'rejected',
    reason: 'Rejected by admin',
    actor: 'admin',
    createdAt: now,
  };
  store.appendPublicationHistory(pubHist);
  store.upsertSweepItem(updated);
  await persistSweepStateToPostgres({ item: updated, publicationHistoryEntry: pubHist });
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
  explicitDevDb?: MarketHubDatabase | null,
): Promise<SweepImportedProduct | null> {
  const existing = store.getSweepItemById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const categories = await listCanonicalCategories(explicitDevDb);
  const intlCats = store.getCategories();
  const nextCat = patch.categoryId
    ? categories.find((c) => c.id === patch.categoryId || c.slug === patch.categoryId) ??
      intlCats.find((c) => c.id === patch.categoryId || c.slug === patch.categoryId) ?? {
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
    await deactivateUnifiedCatalogItem({ item: updated, explicitDevDb });
  } else if (updated.isPublished && updated.importStatus === 'published') {
    const supplier = store.getSupplierById(updated.supplierId);
    store.upsertPublishedSweepProduct(
      toInternationalImportProduct(updated, supplier?.name ?? 'Authorized Partner', currencies),
    );
    const unified = await syncUnifiedCatalogItem({
      item: updated,
      currencies,
      matchedCanonicalProductId: updated.markethubProductId,
      explicitDevDb,
    });
    updated.markethubProductId = unified.productId;
    updated.markethubListingId = unified.listingId;
  }

  const check = validateAutoPublishEligibility(updated, store.getSweepConfig());
  updated.validationErrors = check.reasons;

  store.upsertSweepItem(updated);
  await persistSweepStateToPostgres({ item: updated });
  return updated;
}

export async function publishSweepItem(
  store: InternationalImportsStore,
  id: string,
  currencies: CurrencyInfo[],
  _actorEmail: string,
  explicitDevDb?: MarketHubDatabase | null,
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
      minQualityScore: 0,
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
    workflowStage: 'PUBLISHED',
    isPublished: true,
    publishedProductId,
    validationErrors: [],
    updatedAt: now,
  };

  const unified = await syncUnifiedCatalogItem({
    item: updated,
    currencies,
    matchedCanonicalProductId: updated.markethubProductId,
    explicitDevDb,
  });
  updated.markethubProductId = unified.productId;
  updated.markethubListingId = unified.listingId;

  const supplier = store.getSupplierById(updated.supplierId);
  const catalogProduct = toInternationalImportProduct(
    updated,
    supplier?.name ?? (updated.supplierPlatform === 'aliexpress' ? 'AliExpress Affiliate' : 'Authorized Partner Feed'),
    currencies,
  );
  const pubHist: PublicationHistoryEntry = {
    id: uid('pubh'),
    sweepItemId: updated.id,
    markethubProductId: updated.markethubProductId ?? null,
    markethubListingId: updated.markethubListingId ?? null,
    action: 'manual_published',
    reason: 'Manually published by administrator',
    actor: _actorEmail || 'admin',
    createdAt: now,
  };
  store.appendPublicationHistory(pubHist);
  store.upsertSweepItem(updated);
  store.upsertPublishedSweepProduct(catalogProduct);
  await persistSweepStateToPostgres({ item: updated, publicationHistoryEntry: pubHist });
  return updated;
}

export async function deleteSweepItem(
  store: InternationalImportsStore,
  id: string,
  explicitDevDb?: MarketHubDatabase | null,
): Promise<SweepImportedProduct | null> {
  const removed = store.removeSweepItem(id);
  if (removed) {
    await deactivateUnifiedCatalogItem({
      item: { ...removed, availability: 'unavailable', isPublished: false },
      reason: 'Deleted by admin',
      explicitDevDb,
    });
    await persistSweepStateToPostgres({ deletedItemId: id });
  }
  return removed;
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
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<{ config: SweepConfig; recalculatedCount: number }> {
  const config = input.store.updateSweepConfig(input.patch, input.actorEmail);
  await persistSweepStateToPostgres({ config });

  let recalculatedCount = 0;
  if (input.recalculateExisting) {
    const items = input.store.getSweepItems();
    for (const item of items) {
      if (item.importStatus === 'rejected' || item.importStatus === 'rejected_shipping') continue;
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
      if (updated.isPublished && updated.importStatus === 'published') {
        const sup = input.store.getSupplierById(updated.supplierId);
        input.store.upsertPublishedSweepProduct(
          toInternationalImportProduct(updated, sup?.name ?? 'Authorized Partner', input.currencies),
        );
        const unified = await syncUnifiedCatalogItem({
          item: updated,
          currencies: input.currencies,
          matchedCanonicalProductId: updated.markethubProductId,
          explicitDevDb: input.explicitDevDb,
        });
        updated.markethubProductId = unified.productId;
        updated.markethubListingId = unified.listingId;
      }
      input.store.upsertSweepItem(updated);
      await persistSweepStateToPostgres({ item: updated });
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
 * hides items that become unavailable across both International Imports and Unified Marketplace Listings,
 * and removes free-shipping claims + raises immediate admin alerts if FREE_TO_RWANDA is withdrawn.
 */
export async function runSweepMonitoringCycle(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  registry?: SweepConnectorRegistry;
  transport?: SweepHttpTransport;
  aliExpressFetch?: typeof safeFetchExternal;
  rateLimiter?: SweepRateLimiter;
  force?: boolean;
  explicitDevDb?: MarketHubDatabase | null;
  onAdminNotification?: (alert: SweepMonitorAlert) => Promise<void> | void;
}): Promise<SweepMonitorSummary> {
  const { store, currencies } = input;
  const registry = input.registry ?? defaultSweepConnectorRegistry;
  const rateLimiter = input.rateLimiter ?? defaultSweepRateLimiter;
  const config = store.getSweepConfig();
  const aeCreds = inspectAliExpressAutonomousCredentials();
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

  const authorizedHosts: string[] = [];
  for (const sup of store.getSuppliers()) {
    if (sup.endpointUrl) {
      try {
        authorizedHosts.push(new URL(sup.endpointUrl).hostname);
      } catch {
        // ignore invalid url
      }
    }
  }

  for (const item of candidates) {
    const lastMs = Date.parse(item.lastCheckedAt || item.updatedAt);
    if (!input.force && Number.isFinite(lastMs) && nowMs - lastMs < intervalMs) {
      continue;
    }

    const detected = detectSweepSource(item.sourceUrl, authorizedHosts);
    const supplier = store.getSupplierById(item.supplierId);
    const useDirectAliExpressApi =
      !input.transport &&
      item.supplierPlatform === 'aliexpress' &&
      detected.platform !== 'authorized_feed' &&
      (Boolean(input.aliExpressFetch) || aeCreds.allCredentialsConfigured);

    let matchedRaw: RawExtractedSweepItem | undefined;
    let checkOk = true;
    let checkError: string | null = null;
    let imageDeadReason: string | null = null;

    if (useDirectAliExpressApi) {
      const detailRes = await fetchAliExpressProductDetail({
        productIds: [item.supplierProductId],
        country: item.shippingDestination,
        fetchImpl: input.aliExpressFetch,
      });
      if (!detailRes.ok) {
        checkOk = false;
        checkError = detailRes.message;
      } else {
        const foundProd = detailRes.products.find(
          (p) => p.externalProductId.toLowerCase() === item.supplierProductId.toLowerCase(),
        );
        if (!foundProd) {
          matchedRaw = {
            supplierProductId: item.supplierProductId,
            title: item.title,
            description: item.description,
            imageUrl: item.imageUrl,
            images: item.images,
            categoryNameHint: item.categoryName,
            supplierPrice: item.supplierPrice,
            supplierCurrency: item.supplierCurrency,
            sourceUrl: item.sourceUrl,
            affiliateUrl: item.affiliateUrl,
            sellerName: item.sellerName,
            sellerRating: item.sellerRating,
            availability: 'unavailable',
            stockQuantity: 0,
            sku: item.sku,
            gtin: item.gtin,
            variants: item.variants,
            availableSizes: item.availableSizes,
            availableColors: item.availableColors,
            shipsToRwanda: false,
            shippingVerified: false,
            shippingCost: null,
            shippingCurrency: item.shippingCurrency,
            freeShippingEligible: false,
            freeShippingCondition: null,
            freeShippingMinOrderUsd: null,
            freeShippingMinQuantity: null,
            shippingMethod: item.shippingMethod,
            deliveryRestrictions: item.deliveryRestrictions,
            estimatedDeliveryMinDays: null,
            estimatedDeliveryMaxDays: null,
            orderVolume: null,
          };
        } else {
          const primarySku = foundProd.variants.find((v) => v.sku)?.sku ?? item.sku ?? null;
          const shipRes = await queryAliExpressProductShipping({
            productId: foundProd.externalProductId,
            targetSalePrice: foundProd.originalPrice,
            destinationCountry: item.shippingDestination,
            skuId: primarySku,
            fetchImpl: input.aliExpressFetch,
          });
          if (foundProd.imageUrl) {
            const imgCheck = await verifyExternalAssetReachable(foundProd.imageUrl, input.aliExpressFetch);
            if (!imgCheck.reachable && (imgCheck.status === 404 || imgCheck.status === 410)) {
              imageDeadReason = `Supplier product image unreachable (${imgCheck.reason})`;
            }
          }
          const rwOpt = shipRes.shippingOption;
          matchedRaw = {
            supplierProductId: foundProd.externalProductId,
            title: foundProd.title,
            description: foundProd.description,
            imageUrl: foundProd.imageUrl || item.imageUrl,
            images: foundProd.images.length ? foundProd.images : item.images,
            categoryNameHint: item.categoryName,
            supplierPrice: foundProd.originalPrice,
            supplierCurrency: foundProd.originalCurrency,
            sourceUrl: foundProd.productUrl || item.sourceUrl,
            affiliateUrl: foundProd.affiliateUrl || item.affiliateUrl,
            sellerName: foundProd.sellerName || item.sellerName,
            sellerRating: foundProd.rating ?? item.sellerRating,
            availability: imageDeadReason ? 'unavailable' : foundProd.availability,
            stockQuantity: foundProd.stockQuantity,
            sku: foundProd.sku,
            gtin: foundProd.gtin,
            variants: foundProd.variants,
            availableSizes: item.availableSizes,
            availableColors: item.availableColors,
            shipsToRwanda: rwOpt.shipsToDestination,
            shippingVerified: rwOpt.shippingVerified,
            shippingCost: rwOpt.shippingCost,
            shippingCurrency: rwOpt.shippingCurrency,
            freeShippingEligible: rwOpt.freeShippingEligible,
            freeShippingCondition: rwOpt.freeShippingCondition,
            freeShippingMinOrderUsd: rwOpt.freeShippingMinOrderUsd,
            freeShippingMinQuantity: rwOpt.freeShippingMinQuantity ?? null,
            shippingMethod: rwOpt.carrierOrMethod,
            deliveryRestrictions: rwOpt.deliveryRestrictions ?? null,
            estimatedDeliveryMinDays: rwOpt.estimatedDeliveryMinDays,
            estimatedDeliveryMaxDays: rwOpt.estimatedDeliveryMaxDays,
            orderVolume: foundProd.reviewCount ?? null,
          };
        }
      }
    } else {
      const connector = registry.resolve(detected);
      if (!connector) {
        continue;
      }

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
      checkOk = result.ok;
      checkError = result.errorMessage;
      if (result.ok) {
        matchedRaw = result.items.find(
          (r) =>
            r.supplierProductId.toLowerCase() === item.supplierProductId.toLowerCase() ||
            canonicalizeProductUrl(r.sourceUrl) === item.canonicalUrl,
        );
      }
    }

    checkedCount += 1;
    const checkIso = new Date().toISOString();

    if (!checkOk) {
      failedCount += 1;
      const updatedFail: SweepImportedProduct = {
        ...item,
        failureReason: checkError,
        retryCount: (item.retryCount ?? 0) + 1,
        lastCheckedAt: checkIso,
        updatedAt: checkIso,
      };
      store.upsertSweepItem(updatedFail);
      await persistSweepStateToPostgres({ item: updatedFail });
      continue;
    }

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
        workflowStage: 'REJECTED',
        isPublished: false,
        failureReason:
          imageDeadReason ||
          (matchedRaw
            ? `Supplier marked stock status as ${nextAvail}.`
            : 'Product no longer returned by supplier source.'),
        lastCheckedAt: checkIso,
        updatedAt: checkIso,
      };
      await deactivateUnifiedCatalogItem({
        item: becameUnavailable,
        reason: becameUnavailable.failureReason ?? 'Unavailable',
        explicitDevDb: input.explicitDevDb,
      });
      store.upsertSweepItem(becameUnavailable);
      const unavailHistory: SweepPriceHistoryEntry = {
        id: uid('shist'),
        importedProductId: item.id,
        supplierPrice: item.supplierPrice,
        displayedPrice: item.displayedPrice,
        currencyCode: item.displayedCurrency,
        rwandaShippingStatus: item.rwandaShippingStatus,
        shippingCost: item.shippingCost,
        availability: nextAvail,
        note: imageDeadReason || 'Monitoring detected product unavailable â€” hidden from active storefront.',
        recordedAt: checkIso,
      };
      store.appendSweepHistory(unavailHistory);
      const statusHist: SupplierStatusHistoryEntry = {
        id: uid('sst'),
        supplierId: item.supplierId,
        sweepItemId: item.id,
        previousStatus: item.availability,
        nextStatus: nextAvail,
        previousShippingStatus: item.rwandaShippingStatus,
        nextShippingStatus: item.rwandaShippingStatus,
        note: becameUnavailable.failureReason ?? 'Became unavailable during monitoring',
        recordedAt: checkIso,
      };
      store.appendSupplierStatusHistory(statusHist);
      const pubHist: PublicationHistoryEntry = {
        id: uid('pubh'),
        sweepItemId: item.id,
        markethubProductId: item.markethubProductId ?? null,
        markethubListingId: item.markethubListingId ?? null,
        action: 'deactivated',
        reason: becameUnavailable.failureReason,
        actor: 'monitor-worker',
        createdAt: checkIso,
      };
      store.appendPublicationHistory(pubHist);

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
      await persistSweepStateToPostgres({
        item: becameUnavailable,
        alert,
        historyEntry: unavailHistory,
        supplierStatusHistoryEntry: statusHist,
        publicationHistoryEntry: pubHist,
      });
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
      fxRateUsed: pricing.fxRateUsed,
      fxConvertedAt: pricing.fxConvertedAt,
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
      retryCount: 0,
      lastCheckedAt: checkIso,
      updatedAt: checkIso,
    };

    const validationCheck = validateAutoPublishEligibility(refreshed, config);
    refreshed.validationErrors = validationCheck.reasons;

    if (refreshed.isPublished && refreshed.importStatus === 'published') {
      if (nextShippingStatus === 'SHIPPING_UNAVAILABLE') {
        refreshed.isPublished = false;
        refreshed.importStatus = 'rejected_shipping';
        refreshed.workflowStage = 'REJECTED';
        if (refreshed.publishedProductId) {
          store.removePublishedSweepProduct(refreshed.publishedProductId);
        }
        await deactivateUnifiedCatalogItem({
          item: refreshed,
          reason: 'Rwanda shipping no longer available',
          explicitDevDb: input.explicitDevDb,
        });
      } else {
        store.upsertPublishedSweepProduct(
          toInternationalImportProduct(refreshed, supplier?.name ?? 'Authorized Partner', currencies),
        );
        const unified = await syncUnifiedCatalogItem({
          item: refreshed,
          currencies,
          matchedCanonicalProductId: refreshed.markethubProductId,
          explicitDevDb: input.explicitDevDb,
        });
        refreshed.markethubProductId = unified.productId;
        refreshed.markethubListingId = unified.listingId;
      }
    }

    store.upsertSweepItem(refreshed);

    let changeHistory: SweepPriceHistoryEntry | undefined;
    let statusHistory: SupplierStatusHistoryEntry | undefined;
    if (priceChanged || freeShippingWithdrawn || refreshed.availability !== item.availability || nextShippingStatus !== prevShippingStatus) {
      changeHistory = {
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
      };
      store.appendSweepHistory(changeHistory);

      statusHistory = {
        id: uid('sst'),
        supplierId: refreshed.supplierId,
        sweepItemId: refreshed.id,
        previousStatus: item.availability,
        nextStatus: refreshed.availability,
        previousShippingStatus: prevShippingStatus,
        nextShippingStatus,
        note: changeHistory.note || `Supplier check updated (${refreshed.supplierPrice} ${refreshed.supplierCurrency})`,
        recordedAt: checkIso,
      };
      store.appendSupplierStatusHistory(statusHistory);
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
      await persistSweepStateToPostgres({ alert });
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
      await persistSweepStateToPostgres({ alert });
      if (input.onAdminNotification) await input.onAdminNotification(alert);
    }

    await persistSweepStateToPostgres({
      item: refreshed,
      historyEntry: changeHistory,
      supplierStatusHistoryEntry: statusHistory,
    });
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

/**
 * Acquires the distributed persistent worker lock (PG `worker_locks` when configured, plus file/memory lock).
 */
export async function acquirePersistentWorkerLock(input: {
  store: InternationalImportsStore;
  ownerId: string;
  lockKey?: string;
  ttlMs?: number;
  runId?: string | null;
  nowMs?: number;
}): Promise<{ acquired: boolean; lock: WorkerLockRecord }> {
  const lockName = input.lockKey || 'autonomous_discovery_worker';
  const ttlMs = Math.max(30_000, input.ttlMs ?? 300_000);
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (isPostgresConfigured()) {
    const expiresAtIso = new Date(nowMs + ttlMs).toISOString();
    const res = await withTransaction(async (client) => {
      await client.query(`DELETE FROM worker_locks WHERE lock_name = $1 AND expires_at <= $2`, [lockName, nowIso]);
      const up = await client.query<{
        lock_name: string;
        worker_id: string;
        acquired_at: Date | string;
        expires_at: Date | string;
        metadata_json: Record<string, unknown> | null;
      }>(
        `INSERT INTO worker_locks (lock_name, worker_id, acquired_at, expires_at, metadata_json)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (lock_name) DO UPDATE SET
           worker_id = EXCLUDED.worker_id,
           acquired_at = CASE
             WHEN worker_locks.worker_id = EXCLUDED.worker_id AND worker_locks.expires_at > $3
               THEN worker_locks.acquired_at
             ELSE EXCLUDED.acquired_at
           END,
           expires_at = EXCLUDED.expires_at,
           metadata_json = EXCLUDED.metadata_json
         WHERE worker_locks.worker_id = EXCLUDED.worker_id OR worker_locks.expires_at <= $3
         RETURNING lock_name, worker_id, acquired_at, expires_at, metadata_json`,
        [lockName, input.ownerId, nowIso, expiresAtIso, JSON.stringify({ runId: input.runId ?? null })],
      );
      if (up.rowCount && up.rows[0]) {
        const r = up.rows[0];
        const meta = r.metadata_json && typeof r.metadata_json === 'object' ? r.metadata_json : null;
        return {
          acquired: true,
          lock: {
            lockName: String(r.lock_name),
            workerId: String(r.worker_id),
            acquiredAt: r.acquired_at instanceof Date ? r.acquired_at.toISOString() : String(r.acquired_at),
            expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
            runId: meta?.runId ? String(meta.runId) : null,
          } as WorkerLockRecord,
        };
      }
      const existing = await client.query<{
        lock_name: string;
        worker_id: string;
        acquired_at: Date | string;
        expires_at: Date | string;
        metadata_json: Record<string, unknown> | null;
      }>(
        `SELECT lock_name, worker_id, acquired_at, expires_at, metadata_json FROM worker_locks WHERE lock_name = $1 LIMIT 1`,
        [lockName],
      );
      const er = existing.rows[0];
      const existingMeta = er && er.metadata_json && typeof er.metadata_json === 'object' ? er.metadata_json : null;
      const fallbackLock: WorkerLockRecord = er
        ? {
            lockName: String(er.lock_name),
            workerId: String(er.worker_id),
            acquiredAt: er.acquired_at instanceof Date ? er.acquired_at.toISOString() : String(er.acquired_at),
            expiresAt: er.expires_at instanceof Date ? er.expires_at.toISOString() : String(er.expires_at),
            runId: existingMeta?.runId ? String(existingMeta.runId) : null,
          }
        : input.store.acquireWorkerLock({ lockName, workerId: input.ownerId, ttlMs, runId: input.runId, nowMs }).lock;
      return {
        acquired: false,
        lock: fallbackLock,
      };
    });
    if (res.acquired) {
      input.store.acquireWorkerLock({ lockName, workerId: input.ownerId, ttlMs, runId: res.lock.runId ?? null, nowMs });
    }
    return res;
  }

  return input.store.acquireWorkerLock({ lockName, workerId: input.ownerId, ttlMs, runId: input.runId, nowMs });
}

/**
 * Extends the expiry of an active worker lock ONLY when `worker_id` still matches the current owner.
 * Never steals or overwrites a lock owned by another worker.
 */
export async function renewPersistentWorkerLock(input: {
  store: InternationalImportsStore;
  ownerId: string;
  lockKey?: string;
  ttlMs?: number;
  runId?: string | null;
  nowMs?: number;
}): Promise<{ renewed: boolean; lock: WorkerLockRecord | null; reason?: string }> {
  const lockName = input.lockKey || 'autonomous_discovery_worker';
  const ttlMs = Math.max(30_000, input.ttlMs ?? 300_000);
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + ttlMs).toISOString();

  if (isPostgresConfigured()) {
    const res = await withTransaction(async (client) => {
      const up = await client.query<{
        lock_name: string;
        worker_id: string;
        acquired_at: Date | string;
        expires_at: Date | string;
        metadata_json: Record<string, unknown> | null;
      }>(
        `UPDATE worker_locks
         SET expires_at = $3,
             metadata_json = $4::jsonb
         WHERE lock_name = $1
           AND worker_id = $2
           AND expires_at > $5
         RETURNING lock_name, worker_id, acquired_at, expires_at, metadata_json`,
        [lockName, input.ownerId, expiresAtIso, JSON.stringify({ runId: input.runId ?? null }), nowIso],
      );

      if (up.rowCount && up.rows[0]) {
        if (input.runId) {
          await client.query(
            `UPDATE discovery_runs
             SET lock_expires_at = $3
             WHERE external_id = $1
               AND worker_id = $2
               AND status = 'running'`,
            [input.runId, input.ownerId, expiresAtIso],
          );
        }
        const r = up.rows[0];
        const meta = r.metadata_json && typeof r.metadata_json === 'object' ? r.metadata_json : null;
        return {
          renewed: true,
          lock: {
            lockName: String(r.lock_name),
            workerId: String(r.worker_id),
            acquiredAt: r.acquired_at instanceof Date ? r.acquired_at.toISOString() : String(r.acquired_at),
            expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
            runId: meta?.runId ? String(meta.runId) : null,
          } as WorkerLockRecord,
        };
      }

      const existing = await client.query<{
        lock_name: string;
        worker_id: string;
        acquired_at: Date | string;
        expires_at: Date | string;
        metadata_json: Record<string, unknown> | null;
      }>(
        `SELECT lock_name, worker_id, acquired_at, expires_at, metadata_json
         FROM worker_locks
         WHERE lock_name = $1
         LIMIT 1`,
        [lockName],
      );
      const er = existing.rows[0];
      const existingMeta = er && er.metadata_json && typeof er.metadata_json === 'object' ? er.metadata_json : null;
      const existingLock: WorkerLockRecord | null = er
        ? {
            lockName: String(er.lock_name),
            workerId: String(er.worker_id),
            acquiredAt: er.acquired_at instanceof Date ? er.acquired_at.toISOString() : String(er.acquired_at),
            expiresAt: er.expires_at instanceof Date ? er.expires_at.toISOString() : String(er.expires_at),
            runId: existingMeta?.runId ? String(existingMeta.runId) : null,
          }
        : null;
      return {
        renewed: false,
        lock: existingLock,
        reason: existingLock
          ? `Lock ownership held by "${existingLock.workerId}" until ${existingLock.expiresAt}.`
          : 'PostgreSQL worker lock expired or was released before checkpoint renewal.',
      };
    });

    if (res.renewed && res.lock) {
      input.store.acquireWorkerLock({
        lockName,
        workerId: input.ownerId,
        ttlMs,
        runId: res.lock.runId ?? input.runId ?? null,
        nowMs,
      });
    }
    return res;
  }

  const cur = input.store.getWorkerLock(lockName, nowMs);
  if (!cur || cur.workerId !== input.ownerId) {
    return {
      renewed: false,
      lock: cur,
      reason: cur
        ? `Lock ownership held by "${cur.workerId}" until ${cur.expiresAt}.`
        : 'Worker lock expired or released before checkpoint renewal.',
    };
  }
  const renewedLock = input.store.acquireWorkerLock({
    lockName,
    workerId: input.ownerId,
    ttlMs,
    runId: input.runId ?? cur.runId ?? null,
    nowMs,
  });
  return {
    renewed: renewedLock.acquired,
    lock: renewedLock.lock,
  };
}

export async function releasePersistentWorkerLock(input: {
  store: InternationalImportsStore;
  ownerId?: string;
  lockKey?: string;
}): Promise<boolean> {
  const lockName = input.lockKey || 'autonomous_discovery_worker';
  const cur = input.store.getWorkerLock(lockName);
  const releasedLocal = input.store.releaseWorkerLock(lockName, input.ownerId);
  if (isPostgresConfigured()) {
    await pgQuery(
      input.ownerId
        ? `DELETE FROM worker_locks WHERE lock_name = $1 AND worker_id = $2`
        : `DELETE FROM worker_locks WHERE lock_name = $1`,
      input.ownerId ? [lockName, input.ownerId] : [lockName],
    );
    return true;
  }
  return releasedLocal || Boolean(cur);
}

/**
 * Recovers stale discovery runs & retries transient failed runs within configured `maxRetryAttempts`
 * and `retryBackoffMinutes` bounds.
 */
export async function recoverStaleRunsAndRetryFailedJobs(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  workerId: string;
  fetchImpl?: typeof safeFetchExternal;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<{
  staleRecovered: number;
  retriedRun: DiscoveryRunRecord | null;
}> {
  const nowMs = Date.now();
  const localRecovered = input.store.recoverStaleDiscoveryRuns(nowMs);
  let pgRecovered = 0;
  if (isPostgresConfigured()) {
    const pgStale = await pgQuery<{ external_id?: string }>(
      `UPDATE discovery_runs
       SET status = 'failed',
           error_message = COALESCE(error_message, 'Worker lock expired before completion; recovered automatically.'),
           finished_at = NOW()
       WHERE status = 'running' AND lock_expires_at <= NOW()
       RETURNING external_id`,
    ).catch(() => ({ rows: [], rowCount: 0 }));
    pgRecovered = pgStale.rowCount ?? pgStale.rows.length;
    if (pgRecovered > 0) {
      await hydrateSweepStoreFromPostgres(input.store);
    }
  }
  const staleRecovered = Math.max(localRecovered, pgRecovered);

  const config = input.store.getSweepConfig();
  if (config.engineStatus !== 'RUNNING') {
    return { staleRecovered, retriedRun: null };
  }

  const allRuns = input.store.getDiscoveryRuns();
  const latestRun = allRuns[0];
  if (!latestRun || (latestRun.status !== 'failed' && latestRun.status !== 'rate_limited')) {
    return { staleRecovered, retriedRun: null };
  }

  const maxRetryAttempts = config.maxRetryAttempts ?? 3;
  const retryBackoffMinutes = config.retryBackoffMinutes ?? 15;
  let consecutiveFailures = 0;
  for (const run of allRuns) {
    if (run.status === 'failed' || run.status === 'rate_limited') {
      consecutiveFailures += 1;
    } else if (run.status === 'completed' || run.status === 'partial') {
      break;
    }
  }

  if (consecutiveFailures >= maxRetryAttempts) {
    return { staleRecovered, retriedRun: null };
  }

  const baseBackoffMs = Math.max(1, retryBackoffMinutes) * 60_000;
  // Bounded exponential backoff: base * 2^(failures - 1), capped at 24 hours
  const backoffMs = Math.min(
    24 * 60 * 60_000,
    baseBackoffMs * Math.pow(2, Math.max(0, consecutiveFailures - 1)),
  );
  const finishedMs = Date.parse(latestRun.finishedAt || latestRun.startedAt);
  if (Number.isFinite(finishedMs) && nowMs - finishedMs < backoffMs) {
    return { staleRecovered, retriedRun: null };
  }

  const retryRes = await runAutonomousDiscoveryCycle({
    store: input.store,
    currencies: input.currencies,
    workerId: input.workerId,
    triggerSource: 'worker',
    idempotencyKey: `retry-${latestRun.id}-${consecutiveFailures}`,
    force: false,
    fetchImpl: input.fetchImpl,
    explicitDevDb: input.explicitDevDb,
  });

  return { staleRecovered, retriedRun: retryRes.run };
}

/**
 * Manually retries a failed, partial, or rate-limited discovery run by ID.
 */
export async function retryFailedDiscoveryRun(input: {
  store: InternationalImportsStore;
  runId: string;
  currencies: CurrencyInfo[];
  actorEmail: string;
  fetchImpl?: typeof safeFetchExternal;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<AutonomousDiscoveryCycleResult> {
  const existing = input.store.getDiscoveryRunById(input.runId);
  if (!existing) {
    throw new Error('Discovery run not found.');
  }
  if (existing.status === 'running') {
    throw new Error('Discovery run is currently active.');
  }
  return runAutonomousDiscoveryCycle({
    store: input.store,
    currencies: input.currencies,
    workerId: `retry-${input.actorEmail}`,
    triggerSource: 'admin_manual',
    idempotencyKey: `manual-retry-${existing.id}-${Date.now()}`,
    force: true,
    fetchImpl: input.fetchImpl,
    explicitDevDb: input.explicitDevDb,
  });
}

/**
 * Checks every published sweep product to verify:
 * 1. An approved canonical Product exists in unified storage (`products` / `db.products`).
 * 2. An approved, available `international_import` ProductListing exists (`product_listings` / `db.listings`).
 * 3. The public International Imports catalogue query actually returns the item.
 */
export async function runImportVisibilityDiagnostics(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<ImportVisibilityDiagnosticReport> {
  const { store, currencies, explicitDevDb } = input;
  const checkedAt = new Date().toISOString();

  if (isPostgresConfigured()) {
    await hydrateSweepStoreFromPostgres(store);
  }

  const storageMode: 'postgres' | 'dev_preview' = isPostgresConfigured() ? 'postgres' : 'dev_preview';
  const allItems = store.getSweepItems();
  const jobs = store.getSweepJobs();
  const discoveryRuns = store.getDiscoveryRuns();

  const publishedItems = allItems.filter(
    (item) =>
      !item.isDuplicate &&
      item.isPublished &&
      item.importStatus === 'published' &&
      item.availability !== 'unavailable' &&
      item.availability !== 'out_of_stock',
  );

  // Query unified catalogue state directly from PG or DevPreview
  const productStateById = new Map<string, { exists: boolean; approved: boolean }>();
  const listingStateById = new Map<string, { exists: boolean; approved: boolean; productId: string | null }>();

  let pgSavedSweepCount = 0;
  let pgApprovedListingsCount = 0;

  if (isPostgresConfigured()) {
    const [prodRes, lstRes, savedSweepRes] = await Promise.all([
      pgQuery<{ ext_id: string; is_approved: boolean }>(
        `SELECT COALESCE(external_id, id::text) AS ext_id, is_approved
         FROM products
         WHERE deleted_at IS NULL`,
      ),
      pgQuery<{ ext_id: string; prod_ext_id: string; is_approved: boolean; availability: string }>(
        `SELECT COALESCE(l.external_id, l.id::text) AS ext_id,
                COALESCE(p.external_id, p.id::text) AS prod_ext_id,
                l.is_approved,
                l.availability
         FROM product_listings l
         JOIN products p ON p.id = l.product_id
         WHERE l.deleted_at IS NULL AND p.deleted_at IS NULL AND l.listing_type = 'international_import'`,
      ),
      pgQuery<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM sweep_imported_products`).catch(() => ({
        rows: [{ cnt: '0' }],
      })),
    ]);

    pgSavedSweepCount = Number(savedSweepRes.rows[0]?.cnt ?? allItems.length);

    for (const r of prodRes.rows) {
      productStateById.set(String(r.ext_id), { exists: true, approved: Boolean(r.is_approved) });
    }
    for (const r of lstRes.rows) {
      const avail = String(r.availability);
      const isAvailApproved = Boolean(r.is_approved) && (avail === 'in_stock' || avail === 'low_stock');
      if (isAvailApproved) pgApprovedListingsCount += 1;
      listingStateById.set(String(r.ext_id), {
        exists: true,
        approved: isAvailApproved,
        productId: String(r.prod_ext_id),
      });
    }
  } else {
    const { db } = resolveActiveDevDb(explicitDevDb);
    if (db) {
      for (const p of db.products) {
        productStateById.set(p.id, { exists: true, approved: p.isApproved });
      }
      for (const l of db.listings) {
        if (l.listingType !== 'international_import') continue;
        const isAvailApproved = l.isApproved && (l.availability === 'in_stock' || l.availability === 'low_stock');
        if (isAvailApproved) pgApprovedListingsCount += 1;
        listingStateById.set(l.id, {
          exists: true,
          approved: isAvailApproved,
          productId: l.productId,
        });
      }
    }
  }

  // Verify what the actual public International Imports catalog pipeline returns
  const publicUnifiedProducts = await listUnifiedInternationalProducts({
    store,
    currencies,
    explicitDevDb,
  });
  const suppliers = store.getSuppliers();
  const rwCountryConfig = store.getCountryConfig('RW');
  const publicVisibleKeys = new Set<string>();
  let visibleToStorefrontCount = 0;
  let demoStorefrontCount = 0;
  let genuineStorefrontCount = 0;

  if (rwCountryConfig) {
    // Pass live supplier flags for actual storefront count visible to visitors right now
    const actualStorefrontItems = filterAndSortInternationalCatalog({
      products: publicUnifiedProducts,
      suppliers,
      countryConfig: rwCountryConfig,
      currencies,
      query: { country: 'RW', currency: 'USD', shippingFilter: 'all', sort: 'best_value' },
    });
    visibleToStorefrontCount = actualStorefrontItems.length;
    demoStorefrontCount = actualStorefrontItems.filter((i) => i.product.isDemo).length;
    genuineStorefrontCount = actualStorefrontItems.filter((i) => !i.product.isDemo).length;

    // Also evaluate sweep linkage regardless of supplier toggle state
    const visibleItemsAllSuppliers = filterAndSortInternationalCatalog({
      products: publicUnifiedProducts,
      suppliers: suppliers.map((s) => ({ ...s, isEnabled: true })),
      countryConfig: rwCountryConfig,
      currencies,
      query: { country: 'RW', currency: 'USD', shippingFilter: 'all', sort: 'best_value' },
    });
    for (const entry of visibleItemsAllSuppliers) {
      publicVisibleKeys.add(entry.product.id.toLowerCase());
      if (entry.product.markethubListingId) {
        publicVisibleKeys.add(entry.product.markethubListingId.toLowerCase());
      }
      if (entry.product.sweepItemId) {
        publicVisibleKeys.add(entry.product.sweepItemId.toLowerCase());
      }
    }
  }

  const diagnosticItems: ImportVisibilityDiagnosticItem[] = [];
  let visibleInPublicCatalogCount = 0;
  let missingFromPublicCatalogCount = 0;

  for (const item of publishedItems) {
    const expectedProductId = item.markethubProductId || `prd-sweep-${item.id}`;
    const expectedListingId = item.markethubListingId || `lst-sweep-${item.id}`;
    const prodState = productStateById.get(expectedProductId);
    const lstState = listingStateById.get(expectedListingId);

    const hasCanonicalProduct = Boolean(prodState?.exists);
    const canonicalProductApproved = Boolean(prodState?.exists && prodState.approved);
    const hasInternationalListing = Boolean(lstState?.exists);
    const listingApproved = Boolean(lstState?.exists && lstState.approved);
    const visibleInImportsApi =
      publicVisibleKeys.has(item.id.toLowerCase()) ||
      publicVisibleKeys.has((item.publishedProductId || `intl-sweep-${item.id}`).toLowerCase()) ||
      publicVisibleKeys.has(expectedListingId.toLowerCase());
    const visibleInMarketplaceApi = canonicalProductApproved && listingApproved;

    const reasons: string[] = [];
    if (!hasCanonicalProduct) {
      reasons.push(`Missing canonical product (${expectedProductId}) in unified catalogue.`);
    } else if (!canonicalProductApproved) {
      reasons.push(`Canonical product (${expectedProductId}) is not approved.`);
    }
    if (!hasInternationalListing) {
      reasons.push(`Missing international listing (${expectedListingId}) in product_listings.`);
    } else if (!listingApproved) {
      reasons.push(`International listing (${expectedListingId}) is inactive or unapproved.`);
    }
    if (!visibleInImportsApi) {
      reasons.push('Item is not returned by public /api/imports/products for Rwanda.');
    }

    if (canonicalProductApproved && listingApproved && visibleInImportsApi) {
      visibleInPublicCatalogCount += 1;
    } else {
      missingFromPublicCatalogCount += 1;
    }

    diagnosticItems.push({
      sweepItemId: item.id,
      title: item.title,
      supplierId: item.supplierId,
      supplierProductId: item.supplierProductId,
      importStatus: item.importStatus,
      isPublished: item.isPublished,
      rwandaShippingStatus: item.rwandaShippingStatus,
      availability: item.availability,
      markethubProductId: item.markethubProductId ?? null,
      markethubListingId: item.markethubListingId ?? null,
      publishedProductId: item.publishedProductId ?? null,
      hasCanonicalProduct,
      canonicalProductApproved,
      hasInternationalListing,
      listingApproved,
      visibleInImportsApi,
      visibleInMarketplaceApi,
      reasons,
      repairable: item.availability === 'in_stock' || item.availability === 'low_stock',
    });
  }

  const summary = computeSweepAnalytics({
    jobs,
    items: allItems,
    currencies,
    discoveryRuns,
    visibleInPublicCatalogCount,
    missingFromPublicCatalogCount,
  });

  const activeGenuineItems = allItems.filter((item) => !item.isDuplicate && item.supplierId !== 'sup-demo-intl');
  const extractedCount = activeGenuineItems.filter((item) => !item.failureReason).length;
  const awaitingValidationCount = activeGenuineItems.filter(
    (item) => item.importStatus === 'pending_review' || item.importStatus === 'exception_review',
  ).length;
  const rejectedCount = activeGenuineItems.filter(
    (item) => item.importStatus === 'rejected' || item.importStatus === 'rejected_shipping',
  ).length;
  const approvedForPublicationCount = activeGenuineItems.filter(
    (item) => item.importStatus === 'approved' || item.importStatus === 'published',
  ).length;
  const linkedToCanonicalProductsCount = diagnosticItems.filter(
    (d) => d.hasCanonicalProduct && d.canonicalProductApproved,
  ).length;

  const sweepConfig = store.getSweepConfig();
  const aeCreds = inspectAliExpressAutonomousCredentials();
  const demoSupplier = suppliers.find((s) => s.id === 'sup-demo-intl');
  const demoEnabled = Boolean(demoSupplier && demoSupplier.isEnabled && demoSupplier.status !== 'paused');

  const lastSuccessfulDiscovery = discoveryRuns.find(
    (r) => r.status === 'completed' || (r.status === 'partial' && r.discoveredCount > 0),
  );
  const latestPublishedItem = [...publishedItems].sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  )[0];

  const lastDiscoveryAttemptAt = sweepConfig.lastDiscoveryAt || discoveryRuns[0]?.startedAt || null;
  const lastDiscoveryError =
    sweepConfig.lastDiscoveryError || discoveryRuns.find((r) => r.errorMessage)?.errorMessage || null;

  const actionableErrors: string[] = [];
  if (!aeCreds.allCredentialsConfigured) {
    actionableErrors.push(
      `AliExpress Affiliate API not configured: set ${aeCreds.missingEnvVars.join(', ')} in server environment to enable live product discovery.`,
    );
  }
  if (lastDiscoveryError) {
    actionableErrors.push(`Last discovery issue: ${lastDiscoveryError}`);
  }
  if (missingFromPublicCatalogCount > 0) {
    actionableErrors.push(
      `${missingFromPublicCatalogCount} published sweep product(s) are disconnected from unified products/product_listings â€” run "Repair Visibility Links".`,
    );
  }
  if (awaitingValidationCount > 0) {
    actionableErrors.push(
      `${awaitingValidationCount} discovered product(s) await admin validation or exception review before publication.`,
    );
  }
  if (visibleToStorefrontCount === 0) {
    actionableErrors.push(
      'Rwanda International Imports storefront currently displays 0 products (DEMO sample catalog is paused and 0 genuine imports are published).',
    );
  }

  const issues = diagnosticItems.filter(
    (d) => !d.canonicalProductApproved || !d.listingApproved || !d.visibleInImportsApi,
  );

  const srcPrefix = storageMode === 'postgres' ? 'PostgreSQL' : 'DevPreview Store (PG inactive)';
  const countSources: ImportVisibilityDiagnosticReport['countSources'] = {
    discovered:
      storageMode === 'postgres'
        ? `${srcPrefix}: GREATEST(COALESCE(SUM(discovery_runs.discovered_count),0), COALESCE(SUM(sweep_jobs.items_found),0), COUNT(sweep_imported_products))`
        : `${srcPrefix}: max(discoveryRuns.discoveredCount, sweepJobs.itemsFound, sweepItems.length)`,
    extracted:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND failure_reason IS NULL`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && !i.failureReason)`,
    savedToPostgres:
      storageMode === 'postgres'
        ? 'PostgreSQL: SELECT COUNT(*) FROM sweep_imported_products'
        : 'DevPreview JSON mode (PostgreSQL inactive â€” persisted in data/markethub-imports.json)',
    awaitingValidation:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND import_status IN ('pending_review','exception_review')`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && ['pending_review','exception_review'].includes(i.importStatus))`,
    rejected:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND import_status IN ('rejected','rejected_shipping')`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && ['rejected','rejected_shipping'].includes(i.importStatus))`,
    verifiedFreeRwanda:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND rwanda_shipping_status = 'FREE_TO_RWANDA'`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && i.rwandaShippingStatus === 'FREE_TO_RWANDA')`,
    paidShipping:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND rwanda_shipping_status = 'PAID_SHIPPING'`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && i.rwandaShippingStatus === 'PAID_SHIPPING')`,
    unverifiedShipping:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND rwanda_shipping_status = 'SHIPPING_UNVERIFIED'`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && i.rwandaShippingStatus === 'SHIPPING_UNVERIFIED')`,
    approvedForPublication:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND import_status IN ('approved','published')`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && ['approved','published'].includes(i.importStatus))`,
    published:
      storageMode === 'postgres'
        ? `${srcPrefix}: SELECT COUNT(*) FROM sweep_imported_products WHERE is_duplicate = FALSE AND is_published = TRUE AND import_status = 'published' AND availability IN ('in_stock','low_stock')`
        : `${srcPrefix}: sweepItems.filter(i => !i.isDuplicate && i.isPublished && i.importStatus === 'published')`,
    linkedToCanonicalProducts:
      storageMode === 'postgres'
        ? 'PostgreSQL: COUNT(products WHERE is_approved = TRUE AND deleted_at IS NULL matched by markethub_product_id)'
        : 'DevPreview: db.products matched by markethubProductId (isApproved === true)',
    approvedListings:
      storageMode === 'postgres'
        ? "PostgreSQL: SELECT COUNT(*) FROM product_listings WHERE listing_type = 'international_import' AND is_approved = TRUE AND deleted_at IS NULL AND availability IN ('in_stock','low_stock')"
        : "DevPreview: db.listings.filter(l => l.listingType === 'international_import' && l.isApproved)",
    returnedByPublicApi: 'listUnifiedInternationalProducts() (GET /api/imports/products unified source across PG/DevPreview + active DEMO)',
    visibleToStorefront: 'filterAndSortInternationalCatalog(country=RW, live supplier enablement flags) rendered by InternationalImportsView',
    awaitingApproval: `${srcPrefix}: pending_review + approved + exception_review`,
    visibleInPublicCatalog: 'Published genuine sweep items verified present in canonical products + approved listings + /api/imports/products',
    missingFromPublicCatalog: 'Published genuine sweep items missing canonical product, approved listing, or /api/imports/products entry',
    rejectedNotFreeShipping: `${srcPrefix}: rejected_shipping items`,
    unavailable: `${srcPrefix}: out_of_stock or unavailable sweep items`,
    duplicate: `${srcPrefix}: duplicate sweep records detected`,
    failedImports: `${srcPrefix}: jobs + runs + item extraction failures`,
  };

  return {
    checkedAt,
    storageMode,
    healthy: missingFromPublicCatalogCount === 0,
    publishedCount: publishedItems.length,
    visibleInPublicCatalogCount,
    missingFromPublicCatalogCount,
    aliExpressConfigured: aeCreds.allCredentialsConfigured,
    demoEnabled,
    demoCount: demoStorefrontCount,
    genuineCount: genuineStorefrontCount,
    lastDiscoveryAttemptAt,
    lastDiscoveryError,
    lastSuccessfulDiscoveryRun: lastSuccessfulDiscovery
      ? {
          id: lastSuccessfulDiscovery.id,
          startedAt: lastSuccessfulDiscovery.startedAt,
          finishedAt: lastSuccessfulDiscovery.finishedAt,
          discoveredCount: lastSuccessfulDiscovery.discoveredCount,
          publishedCount: lastSuccessfulDiscovery.publishedCount,
          status: lastSuccessfulDiscovery.status,
        }
      : null,
    lastSuccessfulPublication: latestPublishedItem
      ? {
          sweepItemId: latestPublishedItem.id,
          title: latestPublishedItem.title,
          publishedAt: latestPublishedItem.updatedAt || latestPublishedItem.createdAt,
          markethubProductId: latestPublishedItem.markethubProductId ?? null,
          markethubListingId: latestPublishedItem.markethubListingId ?? null,
        }
      : null,
    actionableErrors,
    counts: {
      discovered: summary.discoveredTotal,
      extracted: extractedCount,
      savedToPostgres: storageMode === 'postgres' ? pgSavedSweepCount : 0,
      awaitingValidation: awaitingValidationCount,
      rejected: rejectedCount,
      verifiedFreeRwanda: summary.freeToRwandaCount,
      paidShipping: summary.paidShippingCount,
      unverifiedShipping: summary.shippingUnverifiedCount,
      approvedForPublication: approvedForPublicationCount,
      published: publishedItems.length,
      linkedToCanonicalProducts: linkedToCanonicalProductsCount,
      approvedListings: pgApprovedListingsCount,
      returnedByPublicApi: publicUnifiedProducts.length,
      visibleToStorefront: visibleToStorefrontCount,
      awaitingApproval: summary.awaitingApproval,
      visibleInPublicCatalog: visibleInPublicCatalogCount,
      missingFromPublicCatalog: missingFromPublicCatalogCount,
      rejectedNotFreeShipping: summary.rejectedShippingCount,
      unavailable: summary.unavailableCount,
      duplicate: summary.duplicatesDetected,
      failedImports: summary.failedImportsCount,
    },
    countSources,
    issues,
    items: diagnosticItems,
  };
}

/**
 * Safely and idempotently repairs missing unified catalogue links (products / product_listings)
 * for published swept items without duplicating existing records.
 */
export async function repairMissingImportCatalogLinks(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  actorEmail: string;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<ImportVisibilityRepairResult> {
  const { store, currencies, explicitDevDb } = input;
  const beforeReport = await runImportVisibilityDiagnostics({
    store,
    currencies,
    explicitDevDb,
  });

  const brokenById = new Map(beforeReport.issues.map((issue) => [issue.sweepItemId, issue]));
  const publishedItems = store
    .getSweepItems()
    .filter(
      (item) =>
        !item.isDuplicate &&
        item.isPublished &&
        item.importStatus === 'published' &&
        (item.availability === 'in_stock' || item.availability === 'low_stock'),
    );

  const canonicalProducts = await listCanonicalProductsForMatching(explicitDevDb);
  const canonicalProdIds = new Set(canonicalProducts.map((p) => p.id));

  let repairedCount = 0;
  let alreadyHealthyCount = 0;
  let skippedCount = 0;
  const repairedItemIds: string[] = [];
  const errors: Array<{ sweepItemId: string; error: string }> = [];

  for (const item of publishedItems) {
    const issue = brokenById.get(item.id);
    if (!issue) {
      alreadyHealthyCount += 1;
      continue;
    }

    try {
      const existingMatchedId =
        item.markethubProductId &&
        !item.markethubProductId.startsWith('prd-sweep-') &&
        canonicalProdIds.has(item.markethubProductId)
          ? item.markethubProductId
          : null;

      const unified = await syncUnifiedCatalogItem({
        item,
        currencies,
        matchedCanonicalProductId: existingMatchedId,
        explicitDevDb,
      });

      const supplier = store.getSupplierById(item.supplierId);
      const updatedItem: SweepImportedProduct = {
        ...item,
        publishedProductId: item.publishedProductId || `intl-sweep-${item.id}`,
        markethubProductId: unified.productId,
        markethubListingId: unified.listingId,
        updatedAt: new Date().toISOString(),
      };

      store.upsertSweepItem(updatedItem);
      store.upsertPublishedSweepProduct(
        toInternationalImportProduct(
          updatedItem,
          supplier?.name ?? (updatedItem.supplierPlatform === 'aliexpress' ? 'AliExpress Affiliate' : 'Authorized Partner Feed'),
          currencies,
        ),
      );
      await persistSweepStateToPostgres({ item: updatedItem });

      repairedCount += 1;
      repairedItemIds.push(updatedItem.id);
    } catch (err) {
      skippedCount += 1;
      errors.push({
        sweepItemId: item.id,
        error: err instanceof Error ? err.message : 'Unable to repair link.',
      });
    }
  }

  const reportAfter = await runImportVisibilityDiagnostics({
    store,
    currencies,
    explicitDevDb,
  });

  return {
    repairedAt: new Date().toISOString(),
    checkedCount: publishedItems.length,
    repairedCount,
    alreadyHealthyCount,
    skippedCount,
    repairedItemIds,
    errors,
    report: reportAfter,
  };
}

/**
 * Re-verifies Rwanda (or configured EA destination) shipping eligibility for a single sweep item
 * using the official AliExpress `aliexpress.affiliate.product.shipping.get` endpoint.
 * Never invents free shipping; preserves SHIPPING_UNVERIFIED when unconfirmed or unavailable.
 */
export async function reverifySweepItemRwandaShipping(input: {
  store: InternationalImportsStore;
  itemId: string;
  currencies: CurrencyInfo[];
  actorEmail: string;
  destinationCountry?: EastAfricaImportCountry;
  skuId?: string | null;
  fetchImpl?: typeof safeFetchExternal;
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<{
  item: SweepImportedProduct;
  shippingApiStatus: 'verified' | 'method_unavailable' | 'missing_credentials' | 'error';
  message: string;
}> {
  const { store, itemId, currencies, actorEmail } = input;
  const existing = store.getSweepItemById(itemId);
  if (!existing) {
    throw new Error('Sweep item not found.');
  }

  const destinationCountry = input.destinationCountry ?? existing.shippingDestination ?? 'RW';
  const now = new Date().toISOString();
  const primarySku =
    input.skuId ??
    existing.variants.find((v) => v.available !== false && v.sku)?.sku ??
    existing.sku ??
    null;
  const supplierPriceUsd = convertCurrency(
    existing.supplierPrice,
    existing.supplierCurrency,
    'USD',
    currencies,
  );

  const shipRes = await queryAliExpressProductShipping({
    productId: existing.supplierProductId,
    targetSalePrice: supplierPriceUsd,
    destinationCountry,
    skuId: primarySku,
    targetCurrency: 'USD',
    quantity: 1,
    fetchImpl: input.fetchImpl,
  });

  const shipEval = evaluateRwandaShipping({
    destinationCountry,
    shipsToDestination: shipRes.shippingOption.shipsToDestination,
    shippingVerified: shipRes.shippingOption.shippingVerified,
    shippingCost: shipRes.shippingOption.shippingCost,
    shippingCurrency: shipRes.shippingOption.shippingCurrency,
    freeShippingEligible: shipRes.shippingOption.freeShippingEligible,
    freeShippingCondition: shipRes.shippingOption.freeShippingCondition,
    freeShippingMinOrderUsd: shipRes.shippingOption.freeShippingMinOrderUsd,
    freeShippingMinQuantity: shipRes.shippingOption.freeShippingMinQuantity,
    supplierPriceUsd,
    carrierOrMethod: shipRes.shippingOption.carrierOrMethod,
    deliveryRestrictions: shipRes.shippingOption.deliveryRestrictions,
    estimatedDeliveryMinDays: shipRes.shippingOption.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: shipRes.shippingOption.estimatedDeliveryMaxDays,
    lastVerifiedAt: now,
  });

  const evidence = buildRwandaShippingEvidence({
    option: shipEval.shippingOption,
    minOrderAmountUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
    minQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
    variantEligible: shipEval.status !== 'SHIPPING_UNAVAILABLE',
    restrictions: shipEval.shippingOption.deliveryRestrictions ?? null,
    verificationSource:
      shipRes.shippingApiStatus === 'verified' ? 'aliexpress_shipping_api' : 'aliexpress_product_api',
  });

  const cfg = store.getSweepConfig();
  const keepPublished =
    existing.isPublished &&
    shipEval.status !== 'SHIPPING_UNAVAILABLE' &&
    (!cfg.autoPublishRequireFreeRwanda || shipEval.status === 'FREE_TO_RWANDA');

  const updated: SweepImportedProduct = {
    ...existing,
    shippingDestination: destinationCountry,
    rwandaShippingStatus: shipEval.status,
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
    shippingEvidence: evidence,
    isPublished: keepPublished,
    importStatus: keepPublished
      ? 'published'
      : shipEval.status === 'SHIPPING_UNAVAILABLE'
        ? 'rejected_shipping'
        : existing.isPublished && cfg.autoPublishRequireFreeRwanda && shipEval.status !== 'FREE_TO_RWANDA'
          ? 'rejected_shipping'
          : existing.importStatus,
    rejectionReason:
      shipEval.status === 'SHIPPING_UNAVAILABLE' ||
      (cfg.autoPublishRequireFreeRwanda && shipEval.status === 'PAID_SHIPPING')
        ? shipEval.reason
        : null,
    exceptionReason:
      shipEval.status === 'SHIPPING_UNVERIFIED'
        ? shipRes.errorMessage || evidence.reason
        : null,
    lastCheckedAt: now,
    updatedAt: now,
  };

  if (updated.isPublished && updated.importStatus === 'published') {
    const unified = await syncUnifiedCatalogItem({
      item: updated,
      currencies,
      matchedCanonicalProductId: updated.markethubProductId,
      explicitDevDb: input.explicitDevDb,
    });
    updated.markethubProductId = unified.productId;
    updated.markethubListingId = unified.listingId;
    const sup = store.getSupplierById(updated.supplierId);
    store.upsertPublishedSweepProduct(
      toInternationalImportProduct(updated, sup?.name ?? 'AliExpress Affiliate', currencies),
    );
  } else if (existing.isPublished && !updated.isPublished) {
    if (updated.publishedProductId) {
      store.removePublishedSweepProduct(updated.publishedProductId);
    }
    await deactivateUnifiedCatalogItem({
      item: updated,
      reason: shipEval.reason,
      explicitDevDb: input.explicitDevDb,
    });
  }

  const statusHist: SupplierStatusHistoryEntry = {
    id: uid('sst'),
    supplierId: updated.supplierId,
    sweepItemId: updated.id,
    previousStatus: existing.availability,
    nextStatus: updated.availability,
    previousShippingStatus: existing.rwandaShippingStatus,
    nextShippingStatus: updated.rwandaShippingStatus,
    note: `Manual shipping re-verification (${actorEmail}): ${existing.rwandaShippingStatus} -> ${updated.rwandaShippingStatus}`,
    recordedAt: now,
  };
  store.upsertSweepItem(updated);
  store.appendSupplierStatusHistory(statusHist);
  await persistSweepStateToPostgres({ item: updated, supplierStatusHistoryEntry: statusHist });

  const message =
    shipRes.shippingApiStatus === 'missing_credentials'
      ? `AliExpress API credentials missing; shipping remains ${updated.rwandaShippingStatus}.`
      : shipRes.shippingApiStatus === 'method_unavailable'
        ? `Shipping API method unavailable (${shipRes.apiErrorCode || 'permission'}); shipping remains ${updated.rwandaShippingStatus} for manual review.`
        : shipRes.shippingApiStatus === 'error'
          ? `Shipping API error: ${shipRes.errorMessage || 'unverified response'}. Status remains ${updated.rwandaShippingStatus}.`
          : `Rwanda shipping verified: ${updated.rwandaShippingStatus} (${updated.shippingMethod}).`;

  return {
    item: updated,
    shippingApiStatus: shipRes.shippingApiStatus,
    message,
  };
}



