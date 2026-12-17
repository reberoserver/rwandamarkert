import type {
  AvailabilityStatus,
  Category,
  CountryCode,
  CurrencyCode,
  CurrencyInfo,
  DiscoveryCategoryConfig,
  DiscoveryRunRecord,
  DiscoveryWorkflowStage,
  EastAfricaImportCountry,
  InternationalCategory,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalShippingOption,
  InternationalSupplier,
  ProductVariantOption,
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
  SweepPublishMode,
  SweepRoundingMode,
  WorkerLockRecord,
} from '../../shared/types.ts';
import { isPostgresConfigured, pgQuery, withTransaction } from '../db/pool.ts';
import { canonicalizeProductUrl, convertCurrency } from '../domain.ts';
import type { MarketHubDatabase } from '../repositories/types.ts';
import { evaluateRwandaShipping } from './shipping-verifier.ts';
import {
  buildDefaultCategories,
  buildDefaultCountryConfigs,
  buildDefaultSuppliers,
  buildDemoInternationalProducts,
  type InternationalImportsStore,
} from './store.ts';
import {
  listCanonicalCategories,
  resolveActiveDevDb,
} from './unified-publisher.ts';

function iso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function optIso(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function mapPgSweepItemRow(r: Record<string, unknown>): SweepImportedProduct {
  const created = iso(r.created_at);
  const updated = iso(r.updated_at);
  return {
    id: String(r.external_id),
    sweepJobId: String(r.sweep_job_id),
    discoveryRunId: r.discovery_run_id ? String(r.discovery_run_id) : null,
    discoveryCategorySlug: r.discovery_category_slug ? String(r.discovery_category_slug) : null,
    supplierId: String(r.supplier_id),
    supplierPlatform: r.supplier_platform as SweepImportedProduct['supplierPlatform'],
    supplierProductId: String(r.supplier_product_id),
    sku: r.sku ? String(r.sku) : null,
    gtin: r.gtin ? String(r.gtin) : null,
    canonicalUrl: String(r.canonical_url),
    title: String(r.title),
    description: String(r.description ?? ''),
    imageUrl: String(r.image_url ?? ''),
    images: Array.isArray(r.images_json) ? (r.images_json as string[]) : [],
    categoryId: String(r.category_id),
    categorySlug: String(r.category_slug),
    categoryName: String(r.category_name),
    variants: Array.isArray(r.variants_json) ? (r.variants_json as SweepImportedProduct['variants']) : [],
    availableSizes: Array.isArray(r.available_sizes_json) ? (r.available_sizes_json as string[]) : [],
    availableColors: Array.isArray(r.available_colors_json) ? (r.available_colors_json as string[]) : [],
    supplierPrice: Number(r.supplier_price),
    supplierCurrency: String(r.supplier_currency || 'USD') as CurrencyCode,
    markupPercent: Number(r.markup_percent ?? 15),
    markupAmount: Number(r.markup_amount ?? 0),
    displayedPrice: Number(r.displayed_price),
    displayedCurrency: String(r.displayed_currency || 'USD') as CurrencyCode,
    roundingRule: String(r.rounding_rule || 'none') as SweepRoundingMode,
    sellerName: r.seller_name ? String(r.seller_name) : null,
    sellerRating: r.seller_rating !== null && r.seller_rating !== undefined ? Number(r.seller_rating) : null,
    reviewCount: r.review_count !== null && r.review_count !== undefined ? Number(r.review_count) : null,
    sourceUrl: String(r.source_url),
    affiliateUrl: String(r.affiliate_url),
    availability: String(r.availability || 'in_stock') as AvailabilityStatus,
    stockQuantity: r.stock_quantity !== null && r.stock_quantity !== undefined ? Number(r.stock_quantity) : null,
    rwandaShippingStatus: String(r.rwanda_shipping_status || 'SHIPPING_UNVERIFIED') as RwandaShippingStatus,
    shippingCost: r.shipping_cost !== null && r.shipping_cost !== undefined ? Number(r.shipping_cost) : null,
    shippingCurrency: String(r.shipping_currency || 'USD') as CurrencyCode,
    shippingDestination: String(r.shipping_destination || 'RW') as EastAfricaImportCountry,
    freeShippingEligible: Boolean(r.free_shipping_eligible),
    freeShippingCondition: r.free_shipping_condition ? String(r.free_shipping_condition) : null,
    freeShippingMinOrderUsd:
      r.free_shipping_min_order_usd !== null && r.free_shipping_min_order_usd !== undefined
        ? Number(r.free_shipping_min_order_usd)
        : null,
    freeShippingMinQuantity:
      r.free_shipping_min_qty !== null && r.free_shipping_min_qty !== undefined
        ? Number(r.free_shipping_min_qty)
        : null,
    shippingMethod: String(r.shipping_method ?? ''),
    deliveryRestrictions: r.delivery_restrictions ? String(r.delivery_restrictions) : null,
    estimatedDeliveryMinDays:
      r.estimated_delivery_min_days !== null && r.estimated_delivery_min_days !== undefined
        ? Number(r.estimated_delivery_min_days)
        : null,
    estimatedDeliveryMaxDays:
      r.estimated_delivery_max_days !== null && r.estimated_delivery_max_days !== undefined
        ? Number(r.estimated_delivery_max_days)
        : null,
    shippingEvidence: (r.shipping_evidence_json as RwandaShippingEvidence | null) ?? null,
    importStatus: String(r.import_status || 'pending_review') as SweepImportedProduct['importStatus'],
    isPublished: Boolean(r.is_published),
    isDuplicate: Boolean(r.is_duplicate),
    duplicateOfId: r.duplicate_of_id ? String(r.duplicate_of_id) : null,
    validationErrors: Array.isArray(r.validation_errors_json) ? (r.validation_errors_json as string[]) : [],
    failureReason: r.failure_reason ? String(r.failure_reason) : null,
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
    exceptionReason: r.exception_reason ? String(r.exception_reason) : null,
    candidateMatchProductId: r.candidate_match_product_id ? String(r.candidate_match_product_id) : null,
    matchConfidence:
      r.match_confidence !== null && r.match_confidence !== undefined ? Number(r.match_confidence) : null,
    classificationConfidence:
      r.classification_confidence !== null && r.classification_confidence !== undefined
        ? Number(r.classification_confidence)
        : null,
    markethubProductId: r.markethub_product_id ? String(r.markethub_product_id) : null,
    markethubListingId: r.markethub_listing_id ? String(r.markethub_listing_id) : null,
    workflowStage: r.workflow_stage ? (String(r.workflow_stage) as DiscoveryWorkflowStage) : undefined,
    qualityScore:
      r.quality_score !== null && r.quality_score !== undefined ? Number(r.quality_score) : null,
    affiliateCommissionRate:
      r.affiliate_commission_rate !== null && r.affiliate_commission_rate !== undefined
        ? Number(r.affiliate_commission_rate)
        : null,
    affiliateCommissionAmount:
      r.affiliate_commission_amount !== null && r.affiliate_commission_amount !== undefined
        ? Number(r.affiliate_commission_amount)
        : null,
    fxRateUsed: r.fx_rate_used !== null && r.fx_rate_used !== undefined ? Number(r.fx_rate_used) : null,
    fxConvertedAt: optIso(r.fx_converted_at),
    estimatedLandedCostUsd:
      r.estimated_landed_cost_usd !== null && r.estimated_landed_cost_usd !== undefined
        ? Number(r.estimated_landed_cost_usd)
        : null,
    retryCount: r.retry_count !== null && r.retry_count !== undefined ? Number(r.retry_count) : 0,
    lastCheckedAt: iso(r.last_checked_at),
    publishedProductId: r.published_product_id ? String(r.published_product_id) : null,
    createdAt: created,
    updatedAt: updated,
  };
}

export async function seedInternationalTablesInPostgres(now = new Date().toISOString()): Promise<void> {
  if (!isPostgresConfigured()) return;

  const suppliers = buildDefaultSuppliers(now);
  const categories = buildDefaultCategories();
  const countries = buildDefaultCountryConfigs(now);
  const demoProducts = buildDemoInternationalProducts(now);

  await withTransaction(async (client) => {
    for (const sup of suppliers) {
      await client.query(
        `INSERT INTO international_suppliers (
           external_id, slug, name, supplier_type, portal_url, api_gateway_url, endpoint_url,
           is_enabled, is_demo, status, status_note, app_key_env_var, app_secret_env_var,
           tracking_id_env_var, capabilities_json, last_sync_at, last_success_at, last_error
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          sup.id,
          sup.slug,
          sup.name,
          sup.supplierType,
          sup.portalUrl,
          sup.apiGatewayUrl,
          sup.endpointUrl,
          sup.isEnabled,
          sup.isDemo,
          sup.status,
          sup.statusNote,
          sup.credentialConfig.appKeyEnvVar,
          sup.credentialConfig.appSecretEnvVar,
          sup.credentialConfig.trackingIdEnvVar,
          JSON.stringify(sup.capabilities),
          sup.lastSyncAt,
          sup.lastSuccessAt,
          sup.lastError,
        ],
      );
    }

    for (const cat of categories) {
      await client.query(
        `INSERT INTO international_categories (external_id, slug, name, aliexpress_category_id, is_active, display_order)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (external_id) DO UPDATE SET
           slug = EXCLUDED.slug,
           name = EXCLUDED.name,
           display_order = EXCLUDED.display_order`,
        [cat.id, cat.slug, cat.name, cat.aliexpressCategoryId, cat.isActive, cat.displayOrder],
      );
    }

    for (const cc of countries) {
      await client.query(
        `INSERT INTO international_country_import_configs (
           country_code, country_name, default_currency, is_enabled, import_duty_percent,
           vat_percent, other_fees_usd, other_fees_label, de_minimis_threshold_usd,
           tax_authority_label, customs_notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (country_code) DO NOTHING`,
        [
          cc.countryCode,
          cc.countryName,
          cc.defaultCurrency,
          cc.isEnabled,
          cc.importDutyPercent,
          cc.vatPercent,
          cc.otherFeesUsd,
          cc.otherFeesLabel,
          cc.deMinimisThresholdUsd,
          cc.taxAuthorityLabel,
          cc.customsNotes,
        ],
      );
    }

    const demoCountRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM international_products WHERE is_demo = TRUE`,
    ).catch(() => ({ rows: [{ cnt: '0' }] }));
    const existingDemoCount = Number(demoCountRes.rows[0]?.cnt ?? 0);

    if (existingDemoCount < demoProducts.length) {
      for (const dp of demoProducts) {
        await client.query(
          `INSERT INTO international_products (
             external_id, external_product_id, supplier_external_id, is_demo, title, description,
             image_url, category_external_id, original_price, original_currency, product_url,
             affiliate_url, availability, rating, order_volume, last_verified_at
           ) VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (external_id) DO UPDATE SET
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             image_url = EXCLUDED.image_url,
             category_external_id = EXCLUDED.category_external_id,
             original_price = EXCLUDED.original_price,
             product_url = EXCLUDED.product_url,
             affiliate_url = EXCLUDED.affiliate_url,
             availability = EXCLUDED.availability,
             rating = EXCLUDED.rating,
             order_volume = EXCLUDED.order_volume,
             last_verified_at = EXCLUDED.last_verified_at,
             updated_at = NOW()`,
          [
            dp.id,
            dp.externalProductId,
            dp.supplierId,
            dp.title,
            dp.description,
            dp.imageUrl,
            dp.categoryId,
            dp.originalPrice,
            dp.originalCurrency,
            dp.productUrl,
            dp.affiliateUrl,
            dp.availability,
            dp.rating,
            dp.orderVolume,
            dp.lastVerifiedAt,
          ],
        );

        for (const opt of Object.values(dp.shippingOptions)) {
          if (!opt) continue;
          await client.query(
            `INSERT INTO international_product_shipping (
               product_external_id, destination_country, ships_to_destination, shipping_verified,
               shipping_cost, shipping_currency, free_shipping_eligible, free_shipping_condition,
               free_shipping_min_order_usd, estimated_delivery_min_days, estimated_delivery_max_days,
               carrier_or_method, is_fast_delivery, last_verified_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
             ON CONFLICT (product_external_id, destination_country) DO UPDATE SET
               ships_to_destination = EXCLUDED.ships_to_destination,
               shipping_verified = EXCLUDED.shipping_verified,
               shipping_cost = EXCLUDED.shipping_cost,
               free_shipping_eligible = EXCLUDED.free_shipping_eligible,
               free_shipping_condition = EXCLUDED.free_shipping_condition,
               free_shipping_min_order_usd = EXCLUDED.free_shipping_min_order_usd,
               estimated_delivery_min_days = EXCLUDED.estimated_delivery_min_days,
               estimated_delivery_max_days = EXCLUDED.estimated_delivery_max_days,
               carrier_or_method = EXCLUDED.carrier_or_method,
               is_fast_delivery = EXCLUDED.is_fast_delivery,
               last_verified_at = EXCLUDED.last_verified_at`,
            [
              dp.id,
              opt.destinationCountry,
              opt.shipsToDestination,
              opt.shippingVerified,
              opt.shippingCost,
              opt.shippingCurrency,
              opt.freeShippingEligible,
              opt.freeShippingCondition,
              opt.freeShippingMinOrderUsd,
              opt.estimatedDeliveryMinDays,
              opt.estimatedDeliveryMaxDays,
              opt.carrierOrMethod,
              opt.isFastDelivery,
              opt.lastVerifiedAt,
            ],
          );
        }
      }
    }
  }).catch(() => undefined);
}

export async function persistSupplierStateToPostgres(supplier: InternationalSupplier): Promise<void> {
  if (!isPostgresConfigured()) return;
  await pgQuery(
    `UPDATE international_suppliers
     SET is_enabled = $2,
         status = $3,
         status_note = $4,
         endpoint_url = $5,
         last_error = $6,
         updated_at = NOW()
     WHERE external_id = $1`,
    [
      supplier.id,
      supplier.isEnabled,
      supplier.status,
      supplier.statusNote,
      supplier.endpointUrl,
      supplier.lastError,
    ],
  ).catch(() => undefined);
}

/**
 * Loads authoritative sweep settings, discovery categories, runs, jobs, swept products,
 * monitoring alerts, suppliers, and country configs from PostgreSQL into memory on startup or refresh.
 */
export async function hydrateSweepStoreFromPostgres(store: InternationalImportsStore): Promise<boolean> {
  if (!isPostgresConfigured()) return false;

  // Ensure international reference suppliers, categories, country configs & DEMO catalog exist in PG on startup
  await seedInternationalTablesInPostgres().catch(() => undefined);

  const [
    settingsRes,
    dcatRes,
    runsRes,
    jobsRes,
    itemsRes,
    alertsRes,
    historyRes,
    countryCfgRes,
    suppliersRes,
    pubHistoryRes,
    supStatusHistoryRes,
    workerLockRes,
  ] = await Promise.all([
    pgQuery(`SELECT * FROM sweep_settings WHERE id = 'default' LIMIT 1`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM discovery_categories ORDER BY sort_order ASC, id ASC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM discovery_runs ORDER BY started_at DESC LIMIT 60`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_jobs ORDER BY created_at DESC LIMIT 60`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_imported_products ORDER BY updated_at DESC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_monitor_alerts ORDER BY created_at DESC LIMIT 100`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_price_history ORDER BY recorded_at DESC LIMIT 300`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM international_country_import_configs ORDER BY country_code ASC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT external_id, is_enabled, status, status_note, last_error FROM international_suppliers ORDER BY id ASC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM publication_history ORDER BY created_at DESC LIMIT 200`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM supplier_status_history ORDER BY recorded_at DESC LIMIT 200`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM worker_locks WHERE lock_name = 'autonomous_discovery_worker' LIMIT 1`).catch(() => ({ rowCount: 0, rows: [] })),
  ]);

  let sweepConfig: SweepConfig | undefined;
  if (settingsRes.rowCount && settingsRes.rows[0]) {
    const s = settingsRes.rows[0] as Record<string, unknown>;
    const existing = store.getSweepConfig();
    sweepConfig = {
      ...existing,
      defaultMarkupPercent: Number(s.default_markup_percent ?? existing.defaultMarkupPercent),
      roundingMode: String(s.rounding_mode || existing.roundingMode) as SweepRoundingMode,
      categoryMarkupOverrides:
        (s.category_markup_overrides_json as Record<string, number>) ?? existing.categoryMarkupOverrides,
      publishingMode: String(s.publishing_mode || existing.publishingMode) as SweepPublishMode,
      autoPublishRequireFreeRwanda:
        s.auto_publish_require_free_rwanda !== undefined
          ? Boolean(s.auto_publish_require_free_rwanda)
          : existing.autoPublishRequireFreeRwanda,
      monitorIntervalMinutes: Number(s.monitor_interval_minutes ?? existing.monitorIntervalMinutes),
      maxRequestsPerMinute: Number(s.max_requests_per_minute ?? existing.maxRequestsPerMinute),
      engineStatus: (s.engine_status ? String(s.engine_status) : existing.engineStatus) as SweepConfig['engineStatus'],
      discoveryIntervalMinutes: Number(s.discovery_interval_minutes ?? existing.discoveryIntervalMinutes),
      productsPerRun: Number(s.products_per_run ?? existing.productsPerRun),
      productsPerCategory: Number(s.products_per_category ?? existing.productsPerCategory),
      dailyApiRequestLimit: Number(s.daily_api_request_limit ?? existing.dailyApiRequestLimit),
      dailyApiRequestsUsed: Number(s.daily_api_requests_used ?? existing.dailyApiRequestsUsed),
      dailyQuotaResetAt: s.daily_quota_reset_at ? optIso(s.daily_quota_reset_at) : existing.dailyQuotaResetAt,
      minQualityScore: Number(s.min_quality_score ?? existing.minQualityScore),
      maxImportedProducts: Number(s.max_imported_products ?? existing.maxImportedProducts),
      enableDuplicateDetection:
        s.enable_duplicate_detection !== undefined
          ? Boolean(s.enable_duplicate_detection)
          : existing.enableDuplicateDetection,
      maxRetryAttempts: Number(s.max_retry_attempts ?? existing.maxRetryAttempts),
      retryBackoffMinutes: Number(s.retry_backoff_minutes ?? existing.retryBackoffMinutes),
      destinationCountry: (s.destination_country ? String(s.destination_country) : 'RW') as 'RW',
      minSupplierPriceUsd:
        s.min_supplier_price_usd !== null && s.min_supplier_price_usd !== undefined
          ? Number(s.min_supplier_price_usd)
          : null,
      maxSupplierPriceUsd:
        s.max_supplier_price_usd !== null && s.max_supplier_price_usd !== undefined
          ? Number(s.max_supplier_price_usd)
          : null,
      minSellerRating:
        s.min_seller_rating !== null && s.min_seller_rating !== undefined ? Number(s.min_seller_rating) : null,
      minReviewCount:
        s.min_review_count !== null && s.min_review_count !== undefined ? Number(s.min_review_count) : null,
      maxDeliveryDays:
        s.max_delivery_days !== null && s.max_delivery_days !== undefined ? Number(s.max_delivery_days) : null,
      lastDiscoveryAt: optIso(s.last_discovery_at),
      nextDiscoveryAt: optIso(s.next_discovery_at),
      lastDiscoveryError: s.last_discovery_error ? String(s.last_discovery_error) : null,
      apiQuotaRemaining:
        s.api_quota_remaining !== null && s.api_quota_remaining !== undefined
          ? Number(s.api_quota_remaining)
          : null,
      apiQuotaResetAt: optIso(s.api_quota_reset_at),
      schedulerHeartbeatAt: optIso(s.scheduler_heartbeat_at),
      updatedBy: s.updated_by ? String(s.updated_by) : existing.updatedBy,
      updatedAt: s.updated_at ? iso(s.updated_at) : existing.updatedAt,
    };
  }

  const discoveryCategories: DiscoveryCategoryConfig[] | undefined =
    dcatRes.rowCount && dcatRes.rows.length > 0
      ? dcatRes.rows.map((r: Record<string, unknown>) => ({
          id: String(r.external_id),
          slug: String(r.slug),
          name: String(r.name),
          aliexpressCategoryId: String(r.aliexpress_category_id),
          markethubCategorySlug: String(r.markethub_category_slug),
          keywords: String(r.keywords ?? ''),
          isEnabled: Boolean(r.is_enabled),
          sortOrder: Number(r.sort_order ?? 0),
          lastDiscoveredAt: optIso(r.last_discovered_at),
          lastItemCount: Number(r.last_item_count ?? 0),
          lastFreeRwandaCount: Number(r.last_free_rwanda_count ?? 0),
        }))
      : undefined;

  const discoveryRuns: DiscoveryRunRecord[] | undefined =
    runsRes.rowCount && runsRes.rows.length > 0
      ? runsRes.rows.map((r: Record<string, unknown>) => ({
          id: String(r.external_id),
          workerId: String(r.worker_id),
          triggerSource: String(r.trigger_source) as DiscoveryRunRecord['triggerSource'],
          idempotencyKey: String(r.idempotency_key),
          status: String(r.status) as DiscoveryRunRecord['status'],
          lockExpiresAt: iso(r.lock_expires_at),
          categoriesTotal: Number(r.categories_total ?? 0),
          categoriesCompleted: Number(r.categories_completed ?? 0),
          discoveredCount: Number(r.discovered_count ?? 0),
          freeRwandaCount: Number(r.free_rwanda_count ?? 0),
          rejectedShippingCount: Number(r.rejected_shipping_count ?? 0),
          importedCount: Number(r.imported_count ?? 0),
          publishedCount: Number(r.published_count ?? 0),
          updatedCount: Number(r.updated_count ?? 0),
          unavailableCount: Number(r.unavailable_count ?? 0),
          exceptionCount: Number(r.exception_count ?? 0),
          duplicateCount: Number(r.duplicate_count ?? 0),
          failedCount: Number(r.failed_count ?? 0),
          errorMessage: r.error_message ? String(r.error_message) : null,
          logs: Array.isArray(r.logs_json) ? (r.logs_json as SweepJobLogEntry[]) : [],
          startedAt: iso(r.started_at),
          finishedAt: optIso(r.finished_at),
        }))
      : undefined;

  const sweepJobs: SweepJob[] | undefined =
    jobsRes.rowCount && jobsRes.rows.length > 0
      ? jobsRes.rows.map((r: Record<string, unknown>) => ({
          id: String(r.external_id),
          sourceUrl: String(r.source_url),
          sourcePlatform: String(r.source_platform) as SweepJob['sourcePlatform'],
          sourceType: String(r.source_type) as SweepJob['sourceType'],
          status: String(r.status) as SweepJob['status'],
          connectorKey: String(r.connector_key ?? ''),
          publishMode: String(r.publish_mode || 'AUTO_PUBLISH') as SweepPublishMode,
          targetCountry: String(r.target_country || 'RW') as EastAfricaImportCountry,
          markupPercent: Number(r.markup_percent ?? 15),
          itemsFound: Number(r.items_found ?? 0),
          itemsImported: Number(r.items_imported ?? 0),
          duplicatesDetected: Number(r.duplicates_detected ?? 0),
          freeRwandaCount: Number(r.free_rwanda_count ?? 0),
          paidShippingCount: Number(r.paid_shipping_count ?? 0),
          failedCount: Number(r.failed_count ?? 0),
          errorMessage: r.error_message ? String(r.error_message) : null,
          logs: Array.isArray(r.logs_json) ? (r.logs_json as SweepJobLogEntry[]) : [],
          actorEmail: String(r.actor_email ?? 'system'),
          createdAt: iso(r.created_at),
          finishedAt: optIso(r.finished_at),
        }))
      : undefined;

  const sweepItems: SweepImportedProduct[] = itemsRes.rows.map((r) =>
    mapPgSweepItemRow(r as Record<string, unknown>),
  );

  const sweepAlerts: SweepMonitorAlert[] = alertsRes.rows.map((r: Record<string, unknown>) => ({
    id: String(r.external_id),
    importedProductId: String(r.imported_product_id),
    productTitle: String(r.product_title),
    alertType: String(r.alert_type) as SweepMonitorAlert['alertType'],
    previousValue: String(r.previous_value ?? ''),
    nextValue: String(r.next_value ?? ''),
    message: String(r.message ?? ''),
    resolved: Boolean(r.resolved),
    createdAt: iso(r.created_at),
  }));

  const sweepHistory: SweepPriceHistoryEntry[] = historyRes.rows.map((r: Record<string, unknown>) => ({
    id: String(r.external_id),
    importedProductId: String(r.imported_product_id),
    supplierPrice: Number(r.supplier_price),
    displayedPrice: Number(r.displayed_price),
    currencyCode: String(r.currency_code || 'USD') as CurrencyCode,
    rwandaShippingStatus: String(r.rwanda_shipping_status) as RwandaShippingStatus,
    shippingCost: r.shipping_cost !== null && r.shipping_cost !== undefined ? Number(r.shipping_cost) : null,
    availability: String(r.availability || 'in_stock') as AvailabilityStatus,
    note: String(r.note ?? ''),
    recordedAt: iso(r.recorded_at),
  }));

  const countryConfigs: InternationalCountryImportConfig[] | undefined =
    countryCfgRes.rowCount && countryCfgRes.rows.length > 0
      ? countryCfgRes.rows.map((r: Record<string, unknown>) => ({
          countryCode: String(r.country_code) as EastAfricaImportCountry,
          countryName: String(r.country_name),
          defaultCurrency: String(r.default_currency) as CurrencyCode,
          isEnabled: Boolean(r.is_enabled),
          importDutyPercent: Number(r.import_duty_percent ?? 25),
          vatPercent: Number(r.vat_percent ?? 18),
          otherFeesUsd: Number(r.other_fees_usd ?? 12),
          otherFeesLabel: String(r.other_fees_label ?? ''),
          deMinimisThresholdUsd: Number(r.de_minimis_threshold_usd ?? 0),
          taxAuthorityLabel: String(r.tax_authority_label ?? ''),
          customsNotes: String(r.customs_notes ?? ''),
          updatedAt: iso(r.updated_at),
        }))
      : undefined;

  const suppliersSnapshot =
    suppliersRes.rowCount && suppliersRes.rows.length > 0
      ? suppliersRes.rows.map((r: Record<string, unknown>) => ({
          externalId: String(r.external_id),
          isEnabled: Boolean(r.is_enabled),
          status: r.status ? (String(r.status) as InternationalSupplier['status']) : undefined,
          statusNote: r.status_note !== undefined ? String(r.status_note) : undefined,
          lastError: r.last_error !== undefined ? (r.last_error ? String(r.last_error) : null) : undefined,
        }))
      : undefined;

  const publicationHistory: PublicationHistoryEntry[] | undefined =
    pubHistoryRes.rowCount && pubHistoryRes.rows.length > 0
      ? pubHistoryRes.rows.map((r: Record<string, unknown>) => ({
          id: String(r.external_id),
          sweepItemId: String(r.sweep_item_id),
          markethubProductId: r.markethub_product_id ? String(r.markethub_product_id) : null,
          markethubListingId: r.markethub_listing_id ? String(r.markethub_listing_id) : null,
          action: String(r.action),
          reason: r.reason ? String(r.reason) : null,
          actor: String(r.actor ?? 'system'),
          createdAt: iso(r.created_at),
        }))
      : undefined;

  const supplierStatusHistory: SupplierStatusHistoryEntry[] | undefined =
    supStatusHistoryRes.rowCount && supStatusHistoryRes.rows.length > 0
      ? supStatusHistoryRes.rows.map((r: Record<string, unknown>) => ({
          id: String(r.external_id),
          supplierId: String(r.supplier_id),
          sweepItemId: String(r.sweep_item_id),
          previousStatus: r.previous_status ? String(r.previous_status) : null,
          nextStatus: String(r.next_status),
          previousShippingStatus: r.previous_shipping_status ? String(r.previous_shipping_status) : null,
          nextShippingStatus: r.next_shipping_status ? String(r.next_shipping_status) : null,
          note: r.note ? String(r.note) : null,
          recordedAt: iso(r.recorded_at),
        }))
      : undefined;

  const workerLockRow =
    workerLockRes.rowCount && workerLockRes.rows[0]
      ? (workerLockRes.rows[0] as Record<string, unknown>)
      : null;
  const workerLockMeta =
    workerLockRow && workerLockRow.metadata_json && typeof workerLockRow.metadata_json === 'object'
      ? (workerLockRow.metadata_json as Record<string, unknown>)
      : null;
  const workerLock: WorkerLockRecord | null | undefined = workerLockRow
    ? {
        lockName: String(workerLockRow.lock_name),
        workerId: String(workerLockRow.worker_id),
        acquiredAt: iso(workerLockRow.acquired_at),
        expiresAt: iso(workerLockRow.expires_at),
        runId: workerLockMeta?.runId ? String(workerLockMeta.runId) : null,
      }
    : undefined;

  store.hydrateFromPostgresSnapshot({
    suppliers: suppliersSnapshot,
    sweepConfig,
    discoveryCategories,
    discoveryRuns,
    sweepJobs,
    sweepItems,
    sweepAlerts,
    sweepHistory,
    publicationHistory,
    supplierStatusHistory,
    workerLock,
    countryConfigs,
  });

  return true;
}

function buildVerifiedShippingMapFromListing(input: {
  destinationCountries: CountryCode[];
  rwandaShippingStatus?: RwandaShippingStatus | null;
  shippingVerifiedAt?: string | null;
  freeShippingEligible: boolean;
  shippingCost: number | null;
  shippingCurrency: CurrencyCode;
  supplierPriceUsd: number;
  carrierOrMethod: string;
  minDays: number | null;
  maxDays: number | null;
  freeShippingCondition?: string | null;
  freeShippingMinOrderUsd?: number | null;
  freeShippingMinQty?: number | null;
  deliveryRestrictions?: string | null;
  lastVerifiedAt: string;
}): Partial<Record<EastAfricaImportCountry, InternationalShippingOption>> {
  const options: Partial<Record<EastAfricaImportCountry, InternationalShippingOption>> = {};
  const rwStatus = input.rwandaShippingStatus;

  // Determine destination shipping verification strictly from stored evidence.
  // Never assume free shipping when unverified, paid, or unavailable.
  for (const rawDest of input.destinationCountries) {
    const dest = String(rawDest).toUpperCase() as EastAfricaImportCountry;
    if (!['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'].includes(dest)) continue;

    if (dest === 'RW') {
      if (rwStatus === 'SHIPPING_UNAVAILABLE') {
        continue;
      }
      const isVerifiedStatus = rwStatus === 'FREE_TO_RWANDA' || rwStatus === 'PAID_SHIPPING';
      const evalRes = evaluateRwandaShipping({
        destinationCountry: 'RW',
        shipsToDestination: true,
        shippingVerified: isVerifiedStatus,
        shippingCost: isVerifiedStatus ? input.shippingCost : null,
        shippingCurrency: input.shippingCurrency,
        freeShippingEligible: rwStatus === 'FREE_TO_RWANDA' && input.freeShippingEligible,
        freeShippingCondition: input.freeShippingCondition ?? null,
        freeShippingMinOrderUsd: input.freeShippingMinOrderUsd ?? null,
        freeShippingMinQuantity: input.freeShippingMinQty ?? null,
        supplierPriceUsd: input.supplierPriceUsd,
        carrierOrMethod: input.carrierOrMethod || 'International Direct Shipping',
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        estimatedDeliveryMinDays: input.minDays,
        estimatedDeliveryMaxDays: input.maxDays,
        lastVerifiedAt: input.shippingVerifiedAt || input.lastVerifiedAt,
      });
      if (evalRes.shippingOption.shipsToDestination) {
        options.RW = evalRes.shippingOption;
      }
    } else if (input.shippingVerifiedAt || rwStatus) {
      const shippingVerified = rwStatus === 'FREE_TO_RWANDA' || rwStatus === 'PAID_SHIPPING';
      const evalRes = evaluateRwandaShipping({
        destinationCountry: dest,
        shipsToDestination: true,
        shippingVerified,
        shippingCost: shippingVerified ? input.shippingCost : null,
        shippingCurrency: input.shippingCurrency,
        freeShippingEligible: false,
        supplierPriceUsd: input.supplierPriceUsd,
        carrierOrMethod: input.carrierOrMethod || 'International Courier',
        estimatedDeliveryMinDays: input.minDays,
        estimatedDeliveryMaxDays: input.maxDays,
        lastVerifiedAt: input.shippingVerifiedAt || input.lastVerifiedAt,
      });
      if (evalRes.shippingOption.shipsToDestination) {
        options[dest] = evalRes.shippingOption;
      }
    }
  }
  return options;
}

function resolveSupplierIdFromMarketplace(slugOrId: string, sellerUrl: string, affiliateUrl: string): string {
  const clean = slugOrId.toLowerCase();
  if (
    clean.includes('aliexpress') ||
    /aliexpress\.com|s\.click\.aliexpress\.com/i.test(`${sellerUrl} ${affiliateUrl}`)
  ) {
    return 'sup-aliexpress';
  }
  if (clean.includes('demo')) return 'sup-demo-intl';
  return 'sup-intl-partner';
}

function mapUnifiedListingToInternationalProduct(input: {
  listingId: string;
  productId: string;
  marketplaceSlug: string;
  marketplaceName: string;
  externalListingId?: string | null;
  sellerName: string;
  sellerRating?: number | null;
  reviewCount?: number | null;
  productBrand?: string;
  productTitle: string;
  productDescription: string;
  productImages: string[];
  listingImageUrl?: string | null;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  displayedPrice: number;
  displayedCurrency: CurrencyCode;
  supplierPrice?: number | null;
  supplierCurrency?: CurrencyCode | null;
  markupPercent?: number | null;
  affiliateCommissionRate?: number | null;
  fxRateUsed?: number | null;
  fxConvertedAt?: string | null;
  productUrl: string;
  affiliateUrl?: string | null;
  gtin?: string | null;
  modelNumber?: string | null;
  variants?: ProductVariantOption[];
  availability: AvailabilityStatus;
  stockQuantity: number | null;
  availableCountries: CountryCode[];
  freeShippingEligible: boolean;
  rwandaShippingStatus?: RwandaShippingStatus | null;
  shippingCost: number | null;
  shippingCurrency?: CurrencyCode | null;
  shippingVerifiedAt?: string | null;
  estimatedDeliveryMinDays: number | null;
  estimatedDeliveryMaxDays: number | null;
  shippingMethod?: string;
  lastVerifiedAt: string;
  sweep?: SweepImportedProduct | null;
  currencies: CurrencyInfo[];
  suppliers: InternationalSupplier[];
}): InternationalImportProduct | null {
  const { sweep, currencies, suppliers } = input;

  // Exclude if linked sweep record explicitly rejected/unpublished/marked duplicate
  if (sweep && (!sweep.isPublished || sweep.importStatus !== 'published' || sweep.isDuplicate)) {
    return null;
  }
  if (input.availability === 'unavailable' || input.availability === 'out_of_stock') {
    return null;
  }

  // Only include unified international listings that have verified/explicit destination shipping metadata
  const hasDestinationShippingRecord = Boolean(
    input.rwandaShippingStatus || input.shippingVerifiedAt || sweep,
  );
  if (!hasDestinationShippingRecord) {
    return null;
  }

  const supplierId =
    sweep?.supplierId ??
    resolveSupplierIdFromMarketplace(
      input.marketplaceSlug,
      input.productUrl,
      input.affiliateUrl ?? '',
    );
  const supplierMeta = suppliers.find((s) => s.id === supplierId);
  const supplierName =
    sweep?.sellerName ||
    input.sellerName ||
    supplierMeta?.name ||
    input.marketplaceName ||
    'International Partner';

  const displayedPrice = Number(input.displayedPrice);
  const displayedCurrency = (input.displayedCurrency || 'USD') as CurrencyCode;
  const supplierPrice = Number(
    input.supplierPrice ??
      sweep?.supplierPrice ??
      (input.markupPercent != null && input.markupPercent >= 0
        ? Number((displayedPrice / (1 + input.markupPercent / 100)).toFixed(2))
        : displayedPrice),
  );
  const supplierCurrency = (input.supplierCurrency || sweep?.supplierCurrency || displayedCurrency) as CurrencyCode;
  const markupPercent = Number(
    input.markupPercent ??
      sweep?.markupPercent ??
      (supplierPrice > 0 && displayedPrice > supplierPrice
        ? Number((((displayedPrice - supplierPrice) / supplierPrice) * 100).toFixed(2))
        : 0),
  );
  const markupAmount = Number(
    sweep?.markupAmount ?? Math.max(0, displayedPrice - supplierPrice).toFixed(2),
  );

  const supplierPriceUsd = convertCurrency(supplierPrice, supplierCurrency, 'USD', currencies);
  const effectiveRwStatus: RwandaShippingStatus =
    input.rwandaShippingStatus ?? sweep?.rwandaShippingStatus ?? 'SHIPPING_UNVERIFIED';

  const shippingOptions = buildVerifiedShippingMapFromListing({
    destinationCountries: input.availableCountries.length ? input.availableCountries : ['RW'],
    rwandaShippingStatus: effectiveRwStatus,
    shippingVerifiedAt: input.shippingVerifiedAt ?? sweep?.lastCheckedAt ?? input.lastVerifiedAt,
    freeShippingEligible: Boolean(input.freeShippingEligible && effectiveRwStatus === 'FREE_TO_RWANDA'),
    shippingCost: input.shippingCost ?? sweep?.shippingCost ?? null,
    shippingCurrency: (input.shippingCurrency || sweep?.shippingCurrency || 'USD') as CurrencyCode,
    supplierPriceUsd,
    carrierOrMethod: input.shippingMethod || sweep?.shippingMethod || 'International Standard',
    minDays: input.estimatedDeliveryMinDays ?? sweep?.estimatedDeliveryMinDays ?? null,
    maxDays: input.estimatedDeliveryMaxDays ?? sweep?.estimatedDeliveryMaxDays ?? null,
    freeShippingCondition: sweep?.freeShippingCondition ?? null,
    freeShippingMinOrderUsd: sweep?.freeShippingMinOrderUsd ?? null,
    freeShippingMinQty: sweep?.freeShippingMinQuantity ?? null,
    deliveryRestrictions: sweep?.deliveryRestrictions ?? null,
    lastVerifiedAt: input.lastVerifiedAt,
  });

  if (Object.keys(shippingOptions).length === 0) {
    return null;
  }

  const images =
    sweep?.images?.length
      ? sweep.images
      : input.productImages.length
        ? input.productImages
        : input.listingImageUrl
          ? [input.listingImageUrl]
          : [];

  return {
    id: sweep?.publishedProductId || `intl-${input.listingId}`,
    externalProductId: input.externalListingId || sweep?.supplierProductId || input.listingId,
    supplierId,
    supplierName,
    brand: input.productBrand || undefined,
    isDemo: false,
    title: sweep?.title || input.productTitle,
    description: sweep?.description || input.productDescription,
    imageUrl: input.listingImageUrl || sweep?.imageUrl || images[0] || '',
    images,
    categoryId: sweep?.categoryId || input.categoryId,
    categorySlug: sweep?.categorySlug || input.categorySlug,
    categoryName: sweep?.categoryName || input.categoryName,
    originalPrice: displayedPrice,
    originalCurrency: displayedCurrency,
    supplierPrice,
    supplierCurrency,
    markupPercent,
    markupAmount,
    displayedPrice,
    affiliateCommissionRate:
      input.affiliateCommissionRate ?? sweep?.affiliateCommissionRate ?? null,
    affiliateCommissionAmount: sweep?.affiliateCommissionAmount ?? null,
    fxRateUsed: input.fxRateUsed ?? sweep?.fxRateUsed ?? null,
    fxConvertedAt: input.fxConvertedAt ?? sweep?.fxConvertedAt ?? input.lastVerifiedAt,
    qualityScore: sweep?.qualityScore ?? null,
    estimatedLandedCostUsd: sweep?.estimatedLandedCostUsd ?? null,
    rwandaShippingStatus: effectiveRwStatus,
    sellerName: input.sellerName || supplierName,
    sellerRating: input.sellerRating ?? sweep?.sellerRating ?? null,
    sku: sweep?.sku ?? input.modelNumber ?? null,
    gtin: sweep?.gtin ?? input.gtin ?? null,
    variants:
      sweep?.variants ??
      (input.variants ?? []).map((v) => ({
        sku: v.sku,
        color: v.color,
        size: v.size,
        stockQuantity: v.stockQuantity,
        imageUrl: v.imageUrl,
        supplierPrice: v.price,
      })),
    availableSizes: sweep?.availableSizes ?? [],
    availableColors: sweep?.availableColors ?? [],
    stockQuantity: input.stockQuantity,
    isSweepImported: true,
    isPublished: true,
    markethubProductId: input.productId,
    markethubListingId: input.listingId,
    sweepItemId: sweep?.id ?? null,
    productUrl: input.productUrl,
    affiliateUrl: input.affiliateUrl || sweep?.affiliateUrl || input.productUrl,
    availability: input.availability,
    rating: input.sellerRating ?? sweep?.sellerRating ?? null,
    orderVolume: input.reviewCount ?? sweep?.reviewCount ?? null,
    lastVerifiedAt: input.lastVerifiedAt,
    shippingOptions,
  };
}

function deduplicateInternationalProducts(items: InternationalImportProduct[]): InternationalImportProduct[] {
  const seenIds = new Set<string>();
  const seenListingIds = new Set<string>();
  const seenSupplierKeys = new Set<string>();
  const seenCanonicalUrls = new Set<string>();
  const result: InternationalImportProduct[] = [];

  for (const item of items) {
    const idKey = item.id.toLowerCase();
    const lstKey = item.markethubListingId?.toLowerCase();
    const supKey =
      item.supplierId && item.externalProductId
        ? `${item.supplierId.toLowerCase()}:${item.externalProductId.toLowerCase()}`
        : null;
    const urlKey = item.productUrl
      ? item.isDemo
        ? `${canonicalizeProductUrl(item.productUrl)}#${idKey}`
        : canonicalizeProductUrl(item.productUrl)
      : '';

    if (seenIds.has(idKey)) continue;
    if (lstKey && seenListingIds.has(lstKey)) continue;
    if (supKey && seenSupplierKeys.has(supKey)) continue;
    if (urlKey && seenCanonicalUrls.has(urlKey)) continue;

    seenIds.add(idKey);
    if (lstKey) seenListingIds.add(lstKey);
    if (supKey) seenSupplierKeys.add(supKey);
    if (urlKey) seenCanonicalUrls.add(urlKey);
    result.push(item);
  }
  return result;
}

/**
 * Single authoritative source of published International Imports for all public APIs:
 * - In PostgreSQL mode: reads live unified `product_listings` (`listing_type = 'international_import'`),
 *   `products`, `product_categories`, `marketplaces`, and `sweep_imported_products`, plus active
 *   `international_products`, and preserves legacy/demo entries cleanly without duplicating records.
 * - In DevPreview mode: reads live `db.listings` + `db.products` + `db.categories` + `sweepItems`,
 *   plus non-sweep demo/legacy products.
 */
export async function listUnifiedInternationalProducts(input: {
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<InternationalImportProduct[]> {
  const { store, currencies } = input;
  const suppliers = store.getSuppliers();
  const unifiedItems: InternationalImportProduct[] = [];

  if (isPostgresConfigured()) {
    // 1. Primary unified catalogue rows from PostgreSQL
    const unifiedRes = await pgQuery<Record<string, unknown>>(
      `SELECT
         COALESCE(l.external_id, l.id::text) AS listing_ext_id,
         COALESCE(p.external_id, p.id::text) AS product_ext_id,
         COALESCE(m.slug, 'intl-partner-feed') AS marketplace_slug,
         COALESCE(m.name, l.seller_name) AS marketplace_name,
         l.external_listing_id,
         l.seller_name,
         l.seller_rating::float8 AS seller_rating,
         l.review_count,
         p.brand AS product_brand,
         COALESCE(NULLIF(l.raw_title, ''), p.name) AS product_title,
         p.description AS product_description,
         COALESCE((
           SELECT json_agg(pi.image_url ORDER BY pi.is_primary DESC, pi.sort_order ASC)
           FROM product_images pi WHERE pi.product_id = p.id
         ), '[]'::json) AS product_images,
         l.image_url AS listing_image_url,
         COALESCE(c.external_id, c.id::text) AS category_ext_id,
         c.slug AS category_slug,
         c.name AS category_name,
         l.current_price::float8 AS displayed_price,
         l.currency_code AS displayed_currency,
         l.supplier_price::float8 AS supplier_price,
         l.supplier_currency,
         l.markup_percent::float8 AS markup_percent,
         l.affiliate_commission_rate::float8 AS affiliate_commission_rate,
         l.fx_rate_used::float8 AS fx_rate_used,
         l.fx_converted_at,
         l.product_url,
         l.affiliate_url,
         l.gtin,
         l.model_number,
         COALESCE(l.variants_json, '[]'::jsonb) AS variants_json,
         l.availability,
         l.stock_quantity,
         l.available_countries,
         COALESCE(l.free_shipping_eligible, FALSE) AS free_shipping_eligible,
         l.rwanda_shipping_status,
         l.shipping_cost::float8 AS shipping_cost,
         l.shipping_currency,
         l.shipping_verified_at,
         l.estimated_delivery_min_days,
         l.estimated_delivery_max_days,
         COALESCE(l.last_verified_at, l.last_scanned_at, l.updated_at) AS last_verified_at,
         sw.external_id AS sw_external_id,
         sw.sweep_job_id AS sw_sweep_job_id,
         sw.discovery_run_id AS sw_discovery_run_id,
         sw.discovery_category_slug AS sw_discovery_category_slug,
         sw.supplier_id AS sw_supplier_id,
         sw.supplier_platform AS sw_supplier_platform,
         sw.supplier_product_id AS sw_supplier_product_id,
         sw.sku AS sw_sku,
         sw.gtin AS sw_gtin,
         sw.canonical_url AS sw_canonical_url,
         sw.title AS sw_title,
         sw.description AS sw_description,
         sw.image_url AS sw_image_url,
         sw.images_json AS sw_images_json,
         sw.category_id AS sw_category_id,
         sw.category_slug AS sw_category_slug,
         sw.category_name AS sw_category_name,
         sw.variants_json AS sw_variants_json,
         sw.available_sizes_json AS sw_available_sizes_json,
         sw.available_colors_json AS sw_available_colors_json,
         sw.supplier_price::float8 AS sw_supplier_price,
         sw.supplier_currency AS sw_supplier_currency,
         sw.markup_percent::float8 AS sw_markup_percent,
         sw.markup_amount::float8 AS sw_markup_amount,
         sw.displayed_price::float8 AS sw_displayed_price,
         sw.displayed_currency AS sw_displayed_currency,
         sw.rounding_rule AS sw_rounding_rule,
         sw.seller_name AS sw_seller_name,
         sw.seller_rating::float8 AS sw_seller_rating,
         sw.review_count AS sw_review_count,
         sw.source_url AS sw_source_url,
         sw.affiliate_url AS sw_affiliate_url,
         sw.availability AS sw_availability,
         sw.stock_quantity AS sw_stock_quantity,
         sw.rwanda_shipping_status AS sw_rwanda_shipping_status,
         sw.shipping_cost::float8 AS sw_shipping_cost,
         sw.shipping_currency AS sw_shipping_currency,
         sw.shipping_destination AS sw_shipping_destination,
         sw.free_shipping_eligible AS sw_free_shipping_eligible,
         sw.free_shipping_condition AS sw_free_shipping_condition,
         sw.free_shipping_min_order_usd::float8 AS sw_free_shipping_min_order_usd,
         sw.free_shipping_min_qty AS sw_free_shipping_min_qty,
         sw.shipping_method AS sw_shipping_method,
         sw.delivery_restrictions AS sw_delivery_restrictions,
         sw.estimated_delivery_min_days AS sw_estimated_delivery_min_days,
         sw.estimated_delivery_max_days AS sw_estimated_delivery_max_days,
         sw.shipping_evidence_json AS sw_shipping_evidence_json,
         sw.import_status AS sw_import_status,
         sw.is_published AS sw_is_published,
         sw.is_duplicate AS sw_is_duplicate,
         sw.duplicate_of_id AS sw_duplicate_of_id,
         sw.validation_errors_json AS sw_validation_errors_json,
         sw.failure_reason AS sw_failure_reason,
         sw.rejection_reason AS sw_rejection_reason,
         sw.exception_reason AS sw_exception_reason,
         sw.candidate_match_product_id AS sw_candidate_match_product_id,
         sw.match_confidence::float8 AS sw_match_confidence,
         sw.classification_confidence::float8 AS sw_classification_confidence,
         sw.markethub_product_id AS sw_markethub_product_id,
         sw.markethub_listing_id AS sw_markethub_listing_id,
         sw.workflow_stage AS sw_workflow_stage,
         sw.quality_score::float8 AS sw_quality_score,
         sw.affiliate_commission_rate::float8 AS sw_affiliate_commission_rate,
         sw.affiliate_commission_amount::float8 AS sw_affiliate_commission_amount,
         sw.fx_rate_used::float8 AS sw_fx_rate_used,
         sw.fx_converted_at AS sw_fx_converted_at,
         sw.estimated_landed_cost_usd::float8 AS sw_estimated_landed_cost_usd,
         sw.retry_count AS sw_retry_count,
         sw.last_checked_at AS sw_last_checked_at,
         sw.published_product_id AS sw_published_product_id,
         sw.created_at AS sw_created_at,
         sw.updated_at AS sw_updated_at
       FROM product_listings l
       JOIN products p ON p.id = l.product_id
       JOIN product_categories c ON c.id = p.category_id
       LEFT JOIN marketplaces m ON m.id = l.marketplace_id
       LEFT JOIN sweep_imported_products sw
         ON sw.markethub_listing_id = COALESCE(l.external_id, l.id::text)
         OR (sw.published_product_id IS NOT NULL AND COALESCE(l.external_id, l.id::text) = ('lst-sweep-' || sw.external_id))
       WHERE l.listing_type = 'international_import'
         AND l.is_approved = TRUE
         AND l.deleted_at IS NULL
         AND p.is_approved = TRUE
         AND p.deleted_at IS NULL
         AND l.availability IN ('in_stock', 'low_stock')
       ORDER BY COALESCE(l.last_verified_at, l.updated_at, l.created_at) DESC`,
    );

    for (const r of unifiedRes.rows) {
      const sweep: SweepImportedProduct | null = r.sw_external_id
        ? mapPgSweepItemRow({
            external_id: r.sw_external_id,
            sweep_job_id: r.sw_sweep_job_id,
            discovery_run_id: r.sw_discovery_run_id,
            discovery_category_slug: r.sw_discovery_category_slug,
            supplier_id: r.sw_supplier_id,
            supplier_platform: r.sw_supplier_platform,
            supplier_product_id: r.sw_supplier_product_id,
            sku: r.sw_sku,
            gtin: r.sw_gtin,
            canonical_url: r.sw_canonical_url,
            title: r.sw_title,
            description: r.sw_description,
            image_url: r.sw_image_url,
            images_json: r.sw_images_json,
            category_id: r.sw_category_id,
            category_slug: r.sw_category_slug,
            category_name: r.sw_category_name,
            variants_json: r.sw_variants_json,
            available_sizes_json: r.sw_available_sizes_json,
            available_colors_json: r.sw_available_colors_json,
            supplier_price: r.sw_supplier_price,
            supplier_currency: r.sw_supplier_currency,
            markup_percent: r.sw_markup_percent,
            markup_amount: r.sw_markup_amount,
            displayed_price: r.sw_displayed_price,
            displayed_currency: r.sw_displayed_currency,
            rounding_rule: r.sw_rounding_rule,
            seller_name: r.sw_seller_name,
            seller_rating: r.sw_seller_rating,
            review_count: r.sw_review_count,
            source_url: r.sw_source_url,
            affiliate_url: r.sw_affiliate_url,
            availability: r.sw_availability,
            stock_quantity: r.sw_stock_quantity,
            rwanda_shipping_status: r.sw_rwanda_shipping_status,
            shipping_cost: r.sw_shipping_cost,
            shipping_currency: r.sw_shipping_currency,
            shipping_destination: r.sw_shipping_destination,
            free_shipping_eligible: r.sw_free_shipping_eligible,
            free_shipping_condition: r.sw_free_shipping_condition,
            free_shipping_min_order_usd: r.sw_free_shipping_min_order_usd,
            free_shipping_min_qty: r.sw_free_shipping_min_qty,
            shipping_method: r.sw_shipping_method,
            delivery_restrictions: r.sw_delivery_restrictions,
            estimated_delivery_min_days: r.sw_estimated_delivery_min_days,
            estimated_delivery_max_days: r.sw_estimated_delivery_max_days,
            shipping_evidence_json: r.sw_shipping_evidence_json,
            import_status: r.sw_import_status,
            is_published: r.sw_is_published,
            is_duplicate: r.sw_is_duplicate,
            duplicate_of_id: r.sw_duplicate_of_id,
            validation_errors_json: r.sw_validation_errors_json,
            failure_reason: r.sw_failure_reason,
            rejection_reason: r.sw_rejection_reason,
            exception_reason: r.sw_exception_reason,
            candidate_match_product_id: r.sw_candidate_match_product_id,
            match_confidence: r.sw_match_confidence,
            classification_confidence: r.sw_classification_confidence,
            markethub_product_id: r.sw_markethub_product_id,
            markethub_listing_id: r.sw_markethub_listing_id,
            workflow_stage: r.sw_workflow_stage,
            quality_score: r.sw_quality_score,
            affiliate_commission_rate: r.sw_affiliate_commission_rate,
            affiliate_commission_amount: r.sw_affiliate_commission_amount,
            fx_rate_used: r.sw_fx_rate_used,
            fx_converted_at: r.sw_fx_converted_at,
            estimated_landed_cost_usd: r.sw_estimated_landed_cost_usd,
            retry_count: r.sw_retry_count,
            last_checked_at: r.sw_last_checked_at,
            published_product_id: r.sw_published_product_id,
            created_at: r.sw_created_at,
            updated_at: r.sw_updated_at,
          })
        : null;

      const mapped = mapUnifiedListingToInternationalProduct({
        listingId: String(r.listing_ext_id),
        productId: String(r.product_ext_id),
        marketplaceSlug: String(r.marketplace_slug),
        marketplaceName: String(r.marketplace_name),
        externalListingId: r.external_listing_id ? String(r.external_listing_id) : null,
        sellerName: String(r.seller_name),
        sellerRating: r.seller_rating !== null && r.seller_rating !== undefined ? Number(r.seller_rating) : null,
        reviewCount: r.review_count !== null && r.review_count !== undefined ? Number(r.review_count) : null,
        productBrand: r.product_brand ? String(r.product_brand) : undefined,
        productTitle: String(r.product_title),
        productDescription: String(r.product_description ?? ''),
        productImages: Array.isArray(r.product_images) ? (r.product_images as string[]) : [],
        listingImageUrl: r.listing_image_url ? String(r.listing_image_url) : null,
        categoryId: String(r.category_ext_id),
        categorySlug: String(r.category_slug),
        categoryName: String(r.category_name),
        displayedPrice: Number(r.displayed_price),
        displayedCurrency: String(r.displayed_currency || 'USD') as CurrencyCode,
        supplierPrice: r.supplier_price !== null && r.supplier_price !== undefined ? Number(r.supplier_price) : null,
        supplierCurrency: r.supplier_currency ? (String(r.supplier_currency) as CurrencyCode) : null,
        markupPercent: r.markup_percent !== null && r.markup_percent !== undefined ? Number(r.markup_percent) : null,
        affiliateCommissionRate:
          r.affiliate_commission_rate !== null && r.affiliate_commission_rate !== undefined
            ? Number(r.affiliate_commission_rate)
            : null,
        fxRateUsed: r.fx_rate_used !== null && r.fx_rate_used !== undefined ? Number(r.fx_rate_used) : null,
        fxConvertedAt: optIso(r.fx_converted_at),
        productUrl: String(r.product_url),
        affiliateUrl: r.affiliate_url ? String(r.affiliate_url) : null,
        gtin: r.gtin ? String(r.gtin) : null,
        modelNumber: r.model_number ? String(r.model_number) : null,
        variants: Array.isArray(r.variants_json) ? (r.variants_json as ProductVariantOption[]) : [],
        availability: String(r.availability) as AvailabilityStatus,
        stockQuantity: r.stock_quantity !== null && r.stock_quantity !== undefined ? Number(r.stock_quantity) : null,
        availableCountries: Array.isArray(r.available_countries)
          ? (r.available_countries as CountryCode[])
          : ['RW'],
        freeShippingEligible: Boolean(r.free_shipping_eligible),
        rwandaShippingStatus: r.rwanda_shipping_status
          ? (String(r.rwanda_shipping_status) as RwandaShippingStatus)
          : null,
        shippingCost: r.shipping_cost !== null && r.shipping_cost !== undefined ? Number(r.shipping_cost) : null,
        shippingCurrency: r.shipping_currency ? (String(r.shipping_currency) as CurrencyCode) : null,
        shippingVerifiedAt: optIso(r.shipping_verified_at),
        estimatedDeliveryMinDays:
          r.estimated_delivery_min_days !== null && r.estimated_delivery_min_days !== undefined
            ? Number(r.estimated_delivery_min_days)
            : null,
        estimatedDeliveryMaxDays:
          r.estimated_delivery_max_days !== null && r.estimated_delivery_max_days !== undefined
            ? Number(r.estimated_delivery_max_days)
            : null,
        shippingMethod: sweep?.shippingMethod,
        lastVerifiedAt: iso(r.last_verified_at),
        sweep,
        currencies,
        suppliers,
      });
      if (mapped) unifiedItems.push(mapped);
    }

    // 2. Also load any active PG international_products rows (legacy international catalog & seeded DEMO table)
    const intlPgRes = await pgQuery<Record<string, unknown>>(
      `SELECT ip.*, s.name AS supplier_name, s.is_enabled AS supplier_is_enabled, s.status AS supplier_status,
              c.slug AS category_slug, c.name AS category_name
       FROM international_products ip
       JOIN international_suppliers s ON s.external_id = ip.supplier_external_id
       JOIN international_categories c ON c.external_id = ip.category_external_id
       WHERE ip.availability IN ('in_stock', 'low_stock')
       ORDER BY ip.last_verified_at DESC`,
    ).catch(() => ({ rowCount: 0, rows: [] as Record<string, unknown>[] }));

    if (intlPgRes.rows.length > 0) {
      const extIds = intlPgRes.rows.map((r) => String(r.external_id));
      const shipRes = await pgQuery<Record<string, unknown>>(
        `SELECT * FROM international_product_shipping
         WHERE product_external_id = ANY($1::text[]) AND ships_to_destination = TRUE`,
        [extIds],
      ).catch(() => ({ rowCount: 0, rows: [] as Record<string, unknown>[] }));

      const shipMap = new Map<string, Partial<Record<EastAfricaImportCountry, InternationalShippingOption>>>();
      for (const sr of shipRes.rows) {
        const pid = String(sr.product_external_id);
        const dest = String(sr.destination_country) as EastAfricaImportCountry;
        const map = shipMap.get(pid) ?? {};
        map[dest] = {
          destinationCountry: dest,
          shipsToDestination: Boolean(sr.ships_to_destination),
          shippingVerified: Boolean(sr.shipping_verified),
          shippingCost: sr.shipping_cost !== null && sr.shipping_cost !== undefined ? Number(sr.shipping_cost) : null,
          shippingCurrency: String(sr.shipping_currency || 'USD') as CurrencyCode,
          freeShippingEligible: Boolean(sr.shipping_verified && sr.free_shipping_eligible && Number(sr.shipping_cost ?? 0) === 0),
          freeShippingCondition: sr.free_shipping_condition ? String(sr.free_shipping_condition) : null,
          freeShippingMinOrderUsd:
            sr.free_shipping_min_order_usd !== null && sr.free_shipping_min_order_usd !== undefined
              ? Number(sr.free_shipping_min_order_usd)
              : null,
          estimatedDeliveryMinDays:
            sr.estimated_delivery_min_days !== null && sr.estimated_delivery_min_days !== undefined
              ? Number(sr.estimated_delivery_min_days)
              : null,
          estimatedDeliveryMaxDays:
            sr.estimated_delivery_max_days !== null && sr.estimated_delivery_max_days !== undefined
              ? Number(sr.estimated_delivery_max_days)
              : null,
          carrierOrMethod: String(sr.carrier_or_method ?? ''),
          isFastDelivery: Boolean(sr.is_fast_delivery),
          lastVerifiedAt: iso(sr.last_verified_at),
        };
        shipMap.set(pid, map);
      }

      for (const r of intlPgRes.rows) {
        if (r.is_published === false) continue;
        if (r.import_status && String(r.import_status) !== 'published') continue;
        if (Boolean(r.is_demo) && (r.supplier_is_enabled === false || String(r.supplier_status) === 'paused')) continue;
        const extId = String(r.external_id);
        const shippingOptions = shipMap.get(extId) ?? {};
        if (Object.keys(shippingOptions).length === 0) continue;
        const displayedPrice = Number(r.displayed_price ?? r.original_price);
        const supplierPrice =
          r.supplier_price !== null && r.supplier_price !== undefined
            ? Number(r.supplier_price)
            : Number((displayedPrice / 1.15).toFixed(2));
        unifiedItems.push({
          id: extId,
          externalProductId: String(r.external_product_id),
          supplierId: String(r.supplier_external_id),
          supplierName: String(r.supplier_name),
          isDemo: Boolean(r.is_demo),
          title: String(r.title),
          description: String(r.description ?? ''),
          imageUrl: String(r.image_url ?? ''),
          categoryId: String(r.category_external_id),
          categorySlug: String(r.category_slug),
          categoryName: String(r.category_name),
          originalPrice: displayedPrice,
          originalCurrency: String(r.original_currency || 'USD') as CurrencyCode,
          supplierPrice,
          supplierCurrency: String(r.supplier_currency || r.original_currency || 'USD') as CurrencyCode,
          markupPercent:
            r.markup_percent !== null && r.markup_percent !== undefined ? Number(r.markup_percent) : 15,
          markupAmount:
            r.markup_amount !== null && r.markup_amount !== undefined
              ? Number(r.markup_amount)
              : Number(Math.max(0, displayedPrice - supplierPrice).toFixed(2)),
          displayedPrice,
          rwandaShippingStatus: r.rwanda_shipping_status
            ? (String(r.rwanda_shipping_status) as RwandaShippingStatus)
            : undefined,
          sellerName: r.seller_name ? String(r.seller_name) : null,
          sellerRating: r.seller_rating !== null && r.seller_rating !== undefined ? Number(r.seller_rating) : null,
          sku: r.sku ? String(r.sku) : null,
          gtin: r.gtin ? String(r.gtin) : null,
          variants: Array.isArray(r.variants_json) ? (r.variants_json as SweepImportedProduct['variants']) : undefined,
          stockQuantity: r.stock_quantity !== null && r.stock_quantity !== undefined ? Number(r.stock_quantity) : null,
          isSweepImported: false,
          isPublished: true,
          productUrl: String(r.product_url),
          affiliateUrl: String(r.affiliate_url),
          availability: String(r.availability) as AvailabilityStatus,
          rating: r.rating !== null && r.rating !== undefined ? Number(r.rating) : null,
          orderVolume: r.order_volume !== null && r.order_volume !== undefined ? Number(r.order_volume) : null,
          lastVerifiedAt: iso(r.last_verified_at),
          shippingOptions,
        });
      }
    }
  } else {
    // DevPreview mode: read directly from unified db.listings + db.products + store.getSweepItems()
    const { db } = resolveActiveDevDb(input.explicitDevDb);
    if (db) {
      const productsById = new Map(db.products.map((p) => [p.id, p]));
      const categoriesById = new Map(db.categories.map((c) => [c.id, c]));
      const sweepItems = store.getSweepItems();
      const sweepByListingId = new Map<string, SweepImportedProduct>();
      for (const sw of sweepItems) {
        if (sw.markethubListingId) sweepByListingId.set(sw.markethubListingId, sw);
        sweepByListingId.set(`lst-sweep-${sw.id}`, sw);
      }

      for (const l of db.listings) {
        if (l.listingType !== 'international_import' || !l.isApproved) continue;
        if (l.availability === 'unavailable' || l.availability === 'out_of_stock') continue;
        const prod = productsById.get(l.productId);
        if (!prod || !prod.isApproved) continue;
        const cat = categoriesById.get(prod.categoryId);
        const sweep = sweepByListingId.get(l.id) ?? null;

        const mapped = mapUnifiedListingToInternationalProduct({
          listingId: l.id,
          productId: prod.id,
          marketplaceSlug: l.marketplaceId,
          marketplaceName: l.sellerName,
          externalListingId: l.externalListingId ?? null,
          sellerName: l.sellerName,
          sellerRating: l.sellerRating ?? null,
          reviewCount: l.reviewCount ?? null,
          productBrand: prod.brand,
          productTitle: l.rawTitle || prod.name,
          productDescription: prod.description,
          productImages: prod.images,
          listingImageUrl: l.imageUrl ?? null,
          categoryId: cat?.id ?? prod.categoryId,
          categorySlug: cat?.slug ?? 'electronics',
          categoryName: cat?.name ?? 'International Imports',
          displayedPrice: l.currentPrice,
          displayedCurrency: l.currencyCode,
          supplierPrice: l.supplierPrice ?? l.originalPrice ?? null,
          supplierCurrency: l.supplierCurrency ?? l.currencyCode,
          markupPercent: l.markupPercent ?? null,
          affiliateCommissionRate: l.affiliateCommissionRate ?? null,
          fxRateUsed: l.fxRateUsed ?? null,
          fxConvertedAt: l.fxConvertedAt ?? null,
          productUrl: l.productUrl,
          affiliateUrl: l.affiliateUrl ?? null,
          gtin: l.gtin ?? null,
          modelNumber: l.modelNumber ?? null,
          variants: l.variants,
          availability: l.availability,
          stockQuantity: l.stockQuantity,
          availableCountries: l.availableCountries,
          freeShippingEligible: Boolean(l.freeShippingEligible),
          rwandaShippingStatus: l.rwandaShippingStatus ?? null,
          shippingCost: l.shippingCost ?? null,
          shippingCurrency: l.shippingCurrency ?? 'USD',
          shippingVerifiedAt: l.shippingVerifiedAt ?? null,
          estimatedDeliveryMinDays: l.estimatedDeliveryMinDays ?? null,
          estimatedDeliveryMaxDays: l.estimatedDeliveryMaxDays ?? null,
          shippingMethod: sweep?.shippingMethod,
          lastVerifiedAt: l.lastVerifiedAt || l.lastScannedAt,
          sweep,
          currencies,
          suppliers,
        });
        if (mapped) unifiedItems.push(mapped);
      }
    }
  }

  // Preserve legacy & DEMO reference items cleanly without resurrecting broken/unpublished sweep items
  const demoSup = suppliers.find((s) => s.id === 'sup-demo-intl');
  const demoEnabled = demoSup ? demoSup.isEnabled && demoSup.status !== 'paused' : true;
  const legacyAndDemoItems = store
    .getProducts()
    .filter(
      (p) =>
        !p.isSweepImported &&
        p.isPublished !== false &&
        p.availability !== 'unavailable' &&
        p.availability !== 'out_of_stock' &&
        (!p.isDemo || demoEnabled),
    );

  return deduplicateInternationalProducts([...unifiedItems, ...legacyAndDemoItems]);
}

export async function getUnifiedInternationalProductById(input: {
  id: string;
  store: InternationalImportsStore;
  currencies: CurrencyInfo[];
  explicitDevDb?: MarketHubDatabase | null;
}): Promise<InternationalImportProduct | undefined> {
  const clean = input.id.trim();
  const all = await listUnifiedInternationalProducts(input);
  return all.find(
    (p) =>
      p.id === clean ||
      p.markethubProductId === clean ||
      p.markethubListingId === clean ||
      p.externalProductId === clean,
  );
}

/**
 * Merges active International Import categories with canonical MarketHub categories
 * so any category assigned during autonomous discovery or manual sweep can be filtered.
 */
export async function listUnifiedInternationalCategories(
  store: InternationalImportsStore,
  explicitDevDb?: MarketHubDatabase | null,
): Promise<InternationalCategory[]> {
  const baseIntl = store.getCategories().filter((c) => c.isActive);
  const canonical = await listCanonicalCategories(explicitDevDb);
  const existingSlugs = new Set(baseIntl.map((c) => c.slug.toLowerCase()));
  const merged = [...baseIntl];

  for (const cat of canonical) {
    if (existingSlugs.has(cat.slug.toLowerCase())) continue;
    existingSlugs.add(cat.slug.toLowerCase());
    merged.push({
      id: cat.id,
      slug: cat.slug,
      name: cat.name,
      aliexpressCategoryId: null,
      isActive: true,
      displayOrder: merged.length + 1,
    });
  }
  return merged;
}

/**
 * Computes live supplier counts from the authoritative unified catalog.
 */
export function listUnifiedSuppliers(
  store: InternationalImportsStore,
  unifiedProducts: InternationalImportProduct[],
): InternationalSupplier[] {
  const countsBySupplier = new Map<string, number>();
  for (const p of unifiedProducts) {
    countsBySupplier.set(p.supplierId, (countsBySupplier.get(p.supplierId) ?? 0) + 1);
  }
  return store.getSuppliers().map((sup) => {
    const count = countsBySupplier.get(sup.id) ?? 0;
    return {
      ...sup,
      productCount: count,
      isEnabled: sup.isEnabled || (count > 0 && sup.status !== 'paused'),
    };
  });
}
