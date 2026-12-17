import type { PoolClient } from 'pg';
import type {
  AdminCountryScope,
  AuditLogEntry,
  AvailabilityStatus,
  BiSubscriptionStatus,
  BusinessIntelAccessStatus,
  BusinessIntelligencePlan,
  BusinessIntelligenceSubscription,
  BusinessReportKey,
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  FavoriteItem,
  FxProviderConfig,
  FxRateHistoryEntry,
  IntelligenceReportExport,
  ListingType,
  MarketplaceConnector,
  NotificationItem,
  OrderRecord,
  PriceAlertItem,
  PriceHistoryEntry,
  Product,
  ProductListing,
  ProductMatchRecord,
  ProductVariantOption,
  ScanJob,
  ScanLogEntry,
  SearchRecord,
  Store,
  SubscriptionPlan,
  SystemSettings,
  UserAccount,
  UserRole,
  Vendor,
  VendorAnalyticsReport,
  VendorIntegration,
  VendorVerificationDocument,
} from '../../shared/types.ts';
import { toPublicUser } from '../auth.ts';
import { pgQuery, pingPostgres, withTransaction } from '../db/pool.ts';
import {
  computePriceAnalytics,
  computeProductMatchScore,
  convertCurrency,
  detectDuplicateListing,
  isListingAvailableInCountry,
  normalizeBrandName,
  parseCsvListings,
} from '../domain.ts';
import { getEquivalentCategoryTokens } from '../imports/unified-publisher.ts';
import {
  buildVendorAnalyticsReport,
  canonicalizeVerificationStatus,
  canVendorPublishProducts,
  normalizeMerchantIntegrationUrl,
  resolveVendorCountryAndCurrency,
  sanitizeProductVariants,
} from '../vendor-portal.ts';
import { buildCoreReferenceData } from '../../database/seed.ts';
import type {
  AdminOverviewData,
  BootstrapPayload,
  CountryConfigPatch,
  MarketHubRepository,
  ProductDetailResult,
  ProductSearchQuery,
  ProductSearchResultItem,
  TrendsResult,
} from './types.ts';

function iso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function mapPgVendorRow(r: Record<string, unknown>, ownerExtId: string): Vendor {
  const countryCode = String(r.country_code || 'RW') as CountryCode;
  return {
    id: String(r.external_id || r.id),
    ownerUserId: ownerExtId,
    businessName: String(r.business_name),
    registrationNumber: String(r.registration_number || ''),
    taxId: r.tax_id ? String(r.tax_id) : undefined,
    contactEmail: String(r.contact_email || ''),
    contactPhone: String(r.contact_phone || ''),
    countryCode,
    defaultCurrency: r.default_currency ? (String(r.default_currency) as CurrencyCode) : undefined,
    supportedCountries: Array.isArray(r.supported_countries)
      ? (r.supported_countries as CountryCode[])
      : [countryCode],
    crossBorderEnabled: Boolean(r.cross_border_enabled),
    city: String(r.city || ''),
    businessAddress: r.business_address ? String(r.business_address) : undefined,
    productCategoryIds: Array.isArray(r.product_categories_json)
      ? (r.product_categories_json as string[])
      : [],
    logoUrl: r.logo_url ? String(r.logo_url) : undefined,
    verificationDocuments: Array.isArray(r.verification_documents_json)
      ? (r.verification_documents_json as VendorVerificationDocument[])
      : [],
    verificationStatus: canonicalizeVerificationStatus(r.verification_status as Vendor['verificationStatus']),
    verificationNote: r.verification_note ? String(r.verification_note) : undefined,
    verifiedAt: r.verified_at ? iso(r.verified_at) : null,
    verifiedByEmail: r.verified_by_email ? String(r.verified_by_email) : null,
    internalCheckoutEnabled: Boolean(r.internal_checkout_enabled),
    subscriptionPlanId: String(r.subscription_plan_id || 'plan-free-trial'),
    subscriptionStatus: (r.subscription_status as Vendor['subscriptionStatus']) ?? 'active',
    trialEndsAt: r.trial_ends_at ? iso(r.trial_ends_at) : null,
    createdAt: iso(r.created_at),
  };
}

function mapPgStoreRow(r: Record<string, unknown>, vendorExtId: string): Store {
  return {
    id: String(r.external_id || r.id),
    vendorId: vendorExtId,
    name: String(r.name),
    slug: String(r.slug),
    description: String(r.description || ''),
    websiteUrl: String(r.website_url || ''),
    logoUrl: r.logo_url ? String(r.logo_url) : undefined,
    locationLabel: String(r.location_label || ''),
    businessAddress: r.business_address ? String(r.business_address) : undefined,
    contactEmail: r.contact_email ? String(r.contact_email) : undefined,
    contactPhone: r.contact_phone ? String(r.contact_phone) : undefined,
    countryCode: String(r.country_code || 'RW') as CountryCode,
    defaultCurrency: r.default_currency ? (String(r.default_currency) as CurrencyCode) : undefined,
    deliveryDestinations: Array.isArray(r.delivery_destinations) ? (r.delivery_destinations as string[]) : [],
    productCategoryIds: Array.isArray(r.product_categories_json) ? (r.product_categories_json as string[]) : [],
    isActive: Boolean(r.is_active),
    isApproved: r.is_approved === undefined ? true : Boolean(r.is_approved),
    approvedAt: r.approved_at ? iso(r.approved_at) : null,
    createdAt: iso(r.created_at),
  };
}

function mapPgPlanRow(r: Record<string, unknown>): SubscriptionPlan {
  return {
    id: String(r.id),
    tier: (r.tier as SubscriptionPlan['tier']) ?? 'basic',
    name: String(r.name),
    targetAudience: String(r.target_audience || ''),
    monthlyPriceRwf: Number(r.monthly_price_rwf ?? 0),
    maxListings: Number(r.max_listings ?? 25),
    listingVisibility: (r.listing_visibility as SubscriptionPlan['listingVisibility']) ?? 'standard',
    csvBulkImport: Boolean(r.csv_bulk_import),
    feedIntegrationsEnabled: r.feed_integrations_enabled === undefined ? false : Boolean(r.feed_integrations_enabled),
    marketIntelAccess: Boolean(r.market_intel_access),
    maxVariantsPerProduct: Number(r.max_variants_per_product ?? 5),
    trialDays: Number(r.trial_days ?? 0),
    commissionRatePercent: Number(r.commission_rate_percent ?? 4),
    isActive: r.is_active === undefined ? true : Boolean(r.is_active),
  };
}

export class PostgresRepository implements MarketHubRepository {
  readonly mode = 'postgresql' as const;

  async healthCheck() {
    const ping = await pingPostgres();
    return { ok: ping.ok, mode: this.mode, latencyMs: ping.latencyMs, error: ping.error };
  }

  private async getCurrenciesTx(client?: PoolClient): Promise<CurrencyInfo[]> {
    const sql = `
      SELECT c.code, c.name, c.symbol, c.decimal_places, COALESCE(e.rate, 1)::float8 AS rate,
             COALESCE(e.source, 'Reference') AS source, COALESCE(e.fetched_at, NOW()) AS updated_at
      FROM currencies c
      LEFT JOIN exchange_rates e ON e.base_currency = 'RWF' AND e.quote_currency = c.code
      WHERE c.is_active = TRUE
      ORDER BY CASE c.code WHEN 'RWF' THEN 1 WHEN 'USD' THEN 2 ELSE 3 END, c.code
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      code: r.code as CurrencyCode,
      name: String(r.name),
      symbol: String(r.symbol),
      decimalPlaces: Number(r.decimal_places),
      rateFromRwf: Number(r.rate),
      source: String(r.source),
      updatedAt: iso(r.updated_at),
    }));
  }

  private async getCountriesTx(client?: PoolClient): Promise<CountryRegion[]> {
    const sql = `
      SELECT code, name, default_currency, supported_currencies, is_enabled, launch_phase,
             COALESCE(dial_code, '+250') AS dial_code,
             COALESCE(sort_order, 10) AS sort_order,
             COALESCE(vat_rate_percent, 18)::float8 AS vat_rate_percent,
             COALESCE(import_duty_percent, 25)::float8 AS import_duty_percent,
             COALESCE(clearing_fee_usd, 15)::float8 AS clearing_fee_usd,
             COALESCE(tax_label, 'VAT') AS tax_label,
             COALESCE(delivery_notes, '') AS delivery_notes
      FROM countries
      ORDER BY COALESCE(sort_order, 10) ASC, CASE code WHEN 'RW' THEN 1 ELSE 2 END, code
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      code: r.code as CountryCode,
      name: String(r.name),
      defaultCurrency: r.default_currency as CurrencyCode,
      supportedCurrencies: Array.isArray(r.supported_currencies)
        ? (r.supported_currencies as CurrencyCode[])
        : [r.default_currency as CurrencyCode, 'USD'],
      isEnabled: Boolean(r.is_enabled),
      launchPhase: String(r.launch_phase),
      dialCode: String(r.dial_code),
      sortOrder: Number(r.sort_order),
      taxConfig: {
        vatRatePercent: Number(r.vat_rate_percent),
        importDutyPercent: Number(r.import_duty_percent),
        clearingFeeUsd: Number(r.clearing_fee_usd),
        taxLabel: String(r.tax_label),
      },
      deliveryNotes: String(r.delivery_notes),
    }));
  }

  private async getDeliveryDestinationsTx(client?: PoolClient): Promise<DeliveryDestination[]> {
    const sql = `
      SELECT COALESCE(external_id, id::text) AS ext_id, country_code, city_or_zone, region_type,
             base_shipping_fee::float8 AS base_shipping_fee, currency_code, estimated_days_min,
             estimated_days_max, carrier_name, cash_on_delivery, is_active
      FROM delivery_destinations
      ORDER BY country_code, region_type, id
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      id: String(r.ext_id),
      countryCode: r.country_code as CountryCode,
      cityOrZone: String(r.city_or_zone),
      regionType: r.region_type as DeliveryDestination['regionType'],
      baseShippingFee: Number(r.base_shipping_fee),
      currencyCode: r.currency_code as CurrencyCode,
      estimatedDaysMin: Number(r.estimated_days_min),
      estimatedDaysMax: Number(r.estimated_days_max),
      carrierName: String(r.carrier_name),
      cashOnDelivery: Boolean(r.cash_on_delivery),
      isActive: Boolean(r.is_active),
    }));
  }

  private async getFxProviderConfigTx(client?: PoolClient): Promise<FxProviderConfig> {
    const defaults = buildCoreReferenceData().fxProviderConfig;
    const sql = `SELECT * FROM fx_provider_configs WHERE id = 'primary-fx' LIMIT 1`;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    if (!res.rowCount) return defaults;
    const r = res.rows[0];
    return {
      id: String(r.id),
      providerName: String(r.provider_name),
      endpointUrl: String(r.endpoint_url),
      baseCurrency: String(r.base_currency) as CurrencyCode,
      refreshIntervalMinutes: Number(r.refresh_interval_minutes),
      authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : undefined,
      isEnabled: Boolean(r.is_enabled),
      lastSyncAt: r.last_sync_at ? iso(r.last_sync_at) : null,
      lastStatus: (r.last_status as FxProviderConfig['lastStatus']) ?? 'configured',
      lastError: r.last_error ? String(r.last_error) : null,
    };
  }

  private async getFxRateHistoryTx(client?: PoolClient): Promise<FxRateHistoryEntry[]> {
    const sql = `
      SELECT id::text AS id, base_currency, quote_currency, rate::float8 AS rate, provider_name, fetched_at
      FROM fx_rate_history
      ORDER BY fetched_at DESC
      LIMIT 140
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      id: String(r.id),
      baseCurrency: r.base_currency as CurrencyCode,
      quoteCurrency: r.quote_currency as CurrencyCode,
      rate: Number(r.rate),
      providerName: String(r.provider_name),
      fetchedAt: iso(r.fetched_at),
    }));
  }

  private async getUserCountryScopesMapTx(client?: PoolClient): Promise<Map<string, AdminCountryScope[]>> {
    const sql = `
      SELECT COALESCE(u.external_id, u.id::text) AS user_ext_id,
             acs.country_code, acs.can_manage_settings, acs.can_moderate_listings,
             acs.can_verify_vendors, acs.can_manage_connectors
      FROM admin_country_scopes acs
      JOIN users u ON u.id = acs.user_id
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    const map = new Map<string, AdminCountryScope[]>();
    for (const r of res.rows) {
      const uid = String(r.user_ext_id);
      const list = map.get(uid) ?? [];
      list.push({
        userId: uid,
        countryCode: String(r.country_code) as CountryCode | '*',
        canManageSettings: Boolean(r.can_manage_settings),
        canModerateListings: Boolean(r.can_moderate_listings),
        canVerifyVendors: Boolean(r.can_verify_vendors),
        canManageConnectors: Boolean(r.can_manage_connectors),
      });
      map.set(uid, list);
    }
    return map;
  }

  private async getCategoriesTx(client?: PoolClient): Promise<Category[]> {
    const sql = `SELECT COALESCE(external_id, id::text) AS ext_id, slug, name, sort_order FROM product_categories ORDER BY sort_order, id`;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      id: String(r.ext_id),
      slug: String(r.slug),
      name: String(r.name),
      sortOrder: Number(r.sort_order),
    }));
  }

  private async getSettingsTx(client?: PoolClient): Promise<SystemSettings> {
    const defaults = buildCoreReferenceData().settings;
    const sql = `SELECT setting_value FROM system_settings WHERE setting_key = 'platform_settings'`;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    if (res.rowCount && res.rows[0]?.setting_value) {
      return { ...defaults, ...(res.rows[0].setting_value as Partial<SystemSettings>) };
    }
    return defaults;
  }

  private async getConnectorsTx(client?: PoolClient): Promise<MarketplaceConnector[]> {
    const sql = `
      SELECT COALESCE(mc.external_id, mc.id::text) AS ext_id, m.slug, m.name, m.base_url,
             COALESCE(mc.endpoint_url, '') AS endpoint_url, m.country_code, m.access_mode,
             mc.last_health_status AS status, COALESCE(m.status_note, '') AS status_note,
             m.robots_txt_respected, mc.scan_interval_minutes, mc.max_products_per_scan,
             mc.max_requests_per_minute, mc.auto_retry,
             COALESCE(mc.max_retries, 3) AS max_retries,
             COALESCE(mc.retry_backoff_seconds, 15) AS retry_backoff_seconds,
             mc.is_enabled,
             COALESCE(mc.is_demo_source, FALSE) AS is_demo_source,
             mc.last_scan_at,
             mc.auth_config_json, mc.extraction_config_json, mc.compliance_json,
             mc.last_success_at, mc.last_tested_at, COALESCE(mc.last_test_passed, FALSE) AS last_test_passed,
             mc.last_error, mc.consecutive_failures,
             (
               SELECT COUNT(*)::int FROM product_listings pl
               WHERE pl.deleted_at IS NULL AND pl.marketplace_id = m.id
             ) AS imported_product_count
      FROM marketplace_connectors mc
      JOIN marketplaces m ON m.id = mc.marketplace_id
      ORDER BY mc.id
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => {
      const authConfig = (r.auth_config_json as MarketplaceConnector['authConfig']) ?? { type: 'none' };
      return {
        id: String(r.ext_id),
        slug: String(r.slug),
        name: String(r.name),
        baseUrl: String(r.base_url),
        endpointUrl: String(r.endpoint_url),
        countryCode: r.country_code as CountryCode,
        accessMode: r.access_mode,
        status: r.status,
        statusNote: String(r.status_note),
        robotsTxtRespected: Boolean(r.robots_txt_respected),
        scanIntervalMinutes: Number(r.scan_interval_minutes),
        maxProductsPerScan: Number(r.max_products_per_scan),
        maxRequestsPerMinute: Number(r.max_requests_per_minute),
        autoRetry: Boolean(r.auto_retry),
        maxRetries: Number(r.max_retries ?? 3),
        retryBackoffSeconds: Number(r.retry_backoff_seconds ?? 15),
        isEnabled: Boolean(r.is_enabled),
        isDemoSource: Boolean(r.is_demo_source),
        importedProductCount: Number(r.imported_product_count ?? 0),
        authConfig: {
          ...authConfig,
          configured:
            authConfig.type === 'none'
              ? true
              : Boolean(authConfig.envVarName && process.env[authConfig.envVarName]?.trim()),
        },
        extractionConfig: (r.extraction_config_json as MarketplaceConnector['extractionConfig']) ?? { format: 'json_feed' },
        compliance: (r.compliance_json as MarketplaceConnector['compliance']) ?? undefined,
        lastScanAt: r.last_scan_at ? iso(r.last_scan_at) : null,
        lastSuccessAt: r.last_success_at ? iso(r.last_success_at) : null,
        lastTestedAt: r.last_tested_at ? iso(r.last_tested_at) : null,
        lastTestPassed: Boolean(r.last_test_passed),
        lastError: r.last_error ? String(r.last_error) : null,
        consecutiveFailures: Number(r.consecutive_failures ?? 0),
      };
    });
  }

  private async getProductsTx(onlyApproved = false, client?: PoolClient): Promise<Product[]> {
    const sql = `
      SELECT COALESCE(p.external_id, p.id::text) AS ext_id, p.canonical_slug, p.name, p.brand,
             COALESCE(p.model_code, '') AS model_code, p.normalized_specs_key,
             COALESCE(c.external_id, c.id::text) AS category_ext_id, p.description,
             p.specs_json, p.search_count, p.view_count, p.is_approved, p.created_at, p.updated_at,
             COALESCE((
               SELECT json_agg(pi.image_url ORDER BY pi.is_primary DESC, pi.sort_order ASC)
               FROM product_images pi WHERE pi.product_id = p.id
             ), '[]'::json) AS images
      FROM products p
      JOIN product_categories c ON c.id = p.category_id
      WHERE p.deleted_at IS NULL ${onlyApproved ? 'AND p.is_approved = TRUE' : ''}
      ORDER BY p.search_count DESC, p.created_at DESC
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      id: String(r.ext_id),
      canonicalSlug: String(r.canonical_slug),
      name: String(r.name),
      brand: String(r.brand),
      modelCode: String(r.model_code),
      normalizedSpecsKey: String(r.normalized_specs_key),
      categoryId: String(r.category_ext_id),
      description: String(r.description),
      images: Array.isArray(r.images) ? (r.images as string[]) : [],
      specs: (r.specs_json as Record<string, string>) ?? {},
      searchCount: Number(r.search_count),
      viewCount: Number(r.view_count),
      isApproved: Boolean(r.is_approved),
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    }));
  }

  private async getListingsTx(onlyApproved = false, client?: PoolClient): Promise<ProductListing[]> {
    const sql = `
      SELECT COALESCE(l.external_id, l.id::text) AS ext_id,
             COALESCE(p.external_id, p.id::text) AS product_ext_id,
             COALESCE(v.external_id, v.id::text) AS seller_ext_id,
             COALESCE(mc.external_id, m.slug, 'mkt-vendor-portal') AS marketplace_ext_id,
             COALESCE(s.external_id, s.id::text) AS store_ext_id,
             l.external_listing_id, l.seller_name, l.seller_location, l.country_code,
             COALESCE(l.seller_country_code, l.country_code, 'RW') AS seller_country_code,
             l.available_countries, l.delivery_destinations, l.listing_type,
             l.raw_title, l.product_url, l.image_url, l.condition, l.availability,
             l.stock_quantity, l.current_price::float8 AS current_price,
             l.original_price::float8 AS original_price, l.currency_code, l.data_provenance,
             l.purchase_channel, l.is_sponsored, l.is_approved, l.is_reported, l.report_reason,
             COALESCE(l.click_count, 0) AS click_count,
             COALESCE(l.search_appearances, 0) AS search_appearances,
             COALESCE(l.variants_json, '[]'::jsonb) AS variants_json,
             l.gtin, l.model_number, l.color, l.size_label, l.packaging,
             COALESCE(l.free_shipping_eligible, FALSE) AS free_shipping_eligible,
             l.rwanda_shipping_status,
             l.shipping_cost::float8 AS shipping_cost,
             l.shipping_currency,
             l.shipping_verified_at,
             l.affiliate_url,
             l.supplier_price::float8 AS supplier_price,
             l.supplier_currency,
             l.markup_percent::float8 AS markup_percent,
             l.estimated_delivery_min_days,
             l.estimated_delivery_max_days,
             l.seller_rating::float8 AS seller_rating,
             l.review_count,
             COALESCE(l.last_verified_at, l.last_scanned_at) AS last_verified_at,
             l.last_scanned_at, l.created_at
      FROM product_listings l
      JOIN products p ON p.id = l.product_id
      LEFT JOIN marketplaces m ON m.id = l.marketplace_id
      LEFT JOIN marketplace_connectors mc ON mc.marketplace_id = m.id
      LEFT JOIN stores s ON s.id = l.store_id
      LEFT JOIN vendors v ON v.id = COALESCE(l.seller_id, s.vendor_id)
      WHERE l.deleted_at IS NULL ${onlyApproved ? 'AND l.is_approved = TRUE' : ''}
      ORDER BY l.created_at DESC
    `;
    const res = client ? await client.query(sql) : await pgQuery(sql);
    return res.rows.map((r) => ({
      id: String(r.ext_id),
      productId: String(r.product_ext_id),
      sellerId: r.seller_ext_id ? String(r.seller_ext_id) : undefined,
      marketplaceId: String(r.marketplace_ext_id),
      storeId: r.store_ext_id ? String(r.store_ext_id) : undefined,
      externalListingId: r.external_listing_id ? String(r.external_listing_id) : undefined,
      sellerName: String(r.seller_name),
      sellerLocation: String(r.seller_location),
      countryCode: r.country_code as CountryCode,
      sellerCountryCode: String(r.seller_country_code) as CountryCode,
      availableCountries: Array.isArray(r.available_countries) && r.available_countries.length
        ? (r.available_countries as CountryCode[])
        : [r.country_code as CountryCode],
      deliveryDestinations: Array.isArray(r.delivery_destinations) ? (r.delivery_destinations as string[]) : [],
      listingType: (r.listing_type as ListingType) || 'local_stock',
      rawTitle: String(r.raw_title),
      productUrl: String(r.product_url),
      imageUrl: r.image_url ? String(r.image_url) : undefined,
      gtin: r.gtin ? String(r.gtin) : undefined,
      modelNumber: r.model_number ? String(r.model_number) : undefined,
      color: r.color ? String(r.color) : undefined,
      sizeLabel: r.size_label ? String(r.size_label) : undefined,
      packaging: r.packaging ? String(r.packaging) : undefined,
      variants: Array.isArray(r.variants_json) ? (r.variants_json as ProductVariantOption[]) : [],
      freeShippingEligible: Boolean(r.free_shipping_eligible),
      rwandaShippingStatus: (r.rwanda_shipping_status as ProductListing['rwandaShippingStatus']) ?? undefined,
      shippingCost: r.shipping_cost !== null && r.shipping_cost !== undefined ? Number(r.shipping_cost) : null,
      shippingCurrency: (r.shipping_currency as CurrencyCode) ?? undefined,
      shippingVerifiedAt: r.shipping_verified_at ? iso(r.shipping_verified_at) : undefined,
      affiliateUrl: r.affiliate_url ? String(r.affiliate_url) : undefined,
      supplierPrice: r.supplier_price !== null && r.supplier_price !== undefined ? Number(r.supplier_price) : undefined,
      supplierCurrency: (r.supplier_currency as CurrencyCode) ?? undefined,
      markupPercent: r.markup_percent !== null && r.markup_percent !== undefined ? Number(r.markup_percent) : undefined,
      estimatedDeliveryMinDays:
        r.estimated_delivery_min_days !== null && r.estimated_delivery_min_days !== undefined
          ? Number(r.estimated_delivery_min_days)
          : null,
      estimatedDeliveryMaxDays:
        r.estimated_delivery_max_days !== null && r.estimated_delivery_max_days !== undefined
          ? Number(r.estimated_delivery_max_days)
          : null,
      sellerRating: r.seller_rating !== null && r.seller_rating !== undefined ? Number(r.seller_rating) : null,
      reviewCount: r.review_count !== null && r.review_count !== undefined ? Number(r.review_count) : null,
      condition: r.condition,
      availability: r.availability,
      stockQuantity: r.stock_quantity !== null ? Number(r.stock_quantity) : null,
      currentPrice: Number(r.current_price),
      originalPrice: r.original_price !== null ? Number(r.original_price) : null,
      currencyCode: r.currency_code as CurrencyCode,
      dataProvenance: r.data_provenance,
      purchaseChannel: r.purchase_channel,
      isSponsored: Boolean(r.is_sponsored),
      isApproved: Boolean(r.is_approved),
      isReported: Boolean(r.is_reported),
      reportReason: r.report_reason ? String(r.report_reason) : undefined,
      clickCount: Number(r.click_count ?? 0),
      searchAppearances: Number(r.search_appearances ?? 0),
      lastVerifiedAt: iso(r.last_verified_at),
      lastScannedAt: iso(r.last_scanned_at),
      createdAt: iso(r.created_at),
    }));
  }

  private async getPriceHistoryTx(productExtId?: string, client?: PoolClient): Promise<PriceHistoryEntry[]> {
    const sql = `
      SELECT COALESCE(ph.external_id, ph.id::text) AS ext_id,
             COALESCE(l.external_id, l.id::text) AS listing_ext_id,
             COALESCE(p.external_id, p.id::text) AS product_ext_id,
             COALESCE(ph.country_code, l.seller_country_code, l.country_code, 'RW') AS country_code,
             ph.previous_price::float8 AS previous_price,
             COALESCE(ph.new_price, ph.price)::float8 AS new_price,
             ph.price::float8 AS price,
             COALESCE(ph.original_currency, ph.currency_code) AS original_currency,
             ph.currency_code,
             COALESCE(ph.normalized_currency, 'RWF') AS normalized_currency,
             ph.normalized_rwf::float8 AS normalized_rwf,
             ph.normalized_usd::float8 AS normalized_usd,
             ph.fx_rate_snapshot::float8 AS fx_rate_snapshot,
             COALESCE(ph.source, l.seller_name) AS source,
             ph.availability_before,
             ph.availability_after,
             ph.recorded_at
      FROM price_history ph
      JOIN product_listings l ON l.id = ph.listing_id
      JOIN products p ON p.id = COALESCE(ph.product_id, l.product_id)
      ${productExtId ? 'WHERE p.external_id = $1 OR p.id::text = $1' : ''}
      ORDER BY ph.recorded_at ASC
    `;
    const params = productExtId ? [productExtId] : [];
    const res = client ? await client.query(sql, params) : await pgQuery(sql, params);
    return res.rows.map((r) => ({
      id: String(r.ext_id),
      listingId: String(r.listing_ext_id),
      productId: String(r.product_ext_id),
      countryCode: r.country_code as CountryCode,
      previousPrice: r.previous_price !== null ? Number(r.previous_price) : null,
      newPrice: Number(r.new_price),
      price: Number(r.price),
      originalCurrency: r.original_currency as CurrencyCode,
      currencyCode: r.currency_code as CurrencyCode,
      normalizedCurrency: r.normalized_currency as CurrencyCode,
      normalizedRwf: Number(r.normalized_rwf),
      normalizedUsd: r.normalized_usd !== null ? Number(r.normalized_usd) : undefined,
      fxRateSnapshot: r.fx_rate_snapshot !== null ? Number(r.fx_rate_snapshot) : undefined,
      source: String(r.source),
      availabilityBefore: (r.availability_before as AvailabilityStatus) ?? null,
      availabilityAfter: (r.availability_after as AvailabilityStatus) ?? null,
      recordedAt: iso(r.recorded_at),
    }));
  }

  private async insertAuditTx(
    client: PoolClient,
    actorEmail: string,
    action: string,
    targetType: string,
    targetId: string,
    details: string,
  ) {
    await client.query(
      `INSERT INTO audit_logs (external_id, actor_email, action, target_type, target_id, details_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [`aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, actorEmail, action, targetType, targetId, JSON.stringify({ details })],
    );
  }

  async getBootstrapData(): Promise<BootstrapPayload> {
    const [countries, currencies, deliveryDestinations, fxProviderConfig, categories, products, listings, connectors, settings, storesRes, vendorsRes, plansRes] =
      await Promise.all([
        this.getCountriesTx(),
        this.getCurrenciesTx(),
        this.getDeliveryDestinationsTx(),
        this.getFxProviderConfigTx(),
        this.getCategoriesTx(),
        this.getProductsTx(true),
        this.getListingsTx(true),
        this.getConnectorsTx(),
        this.getSettingsTx(),
        pgQuery(`
          SELECT s.*, COALESCE(s.external_id, s.id::text) AS ext_id, COALESCE(v.external_id, v.id::text) AS vendor_ext_id
          FROM stores s JOIN vendors v ON v.id = s.vendor_id WHERE s.is_active = TRUE AND COALESCE(s.is_approved, TRUE) = TRUE AND s.deleted_at IS NULL
        `),
        pgQuery(`
          SELECT COALESCE(external_id, id::text) AS ext_id, business_name, city, country_code, supported_countries,
                 COALESCE(cross_border_enabled, FALSE) AS cross_border_enabled, verification_status, internal_checkout_enabled
          FROM vendors WHERE verification_status IN ('verified', 'approved') AND deleted_at IS NULL
        `),
        pgQuery(`SELECT * FROM subscription_plans ORDER BY monthly_price_rwf ASC`),
      ]);

    const stores: Store[] = storesRes.rows.map((r) => mapPgStoreRow(r, String(r.vendor_ext_id)));

    const vendors = vendorsRes.rows.map((r) => ({
      id: String(r.ext_id),
      businessName: String(r.business_name),
      city: String(r.city),
      countryCode: r.country_code as CountryCode,
      supportedCountries: Array.isArray(r.supported_countries)
        ? (r.supported_countries as CountryCode[])
        : [r.country_code as CountryCode],
      crossBorderEnabled: Boolean(r.cross_border_enabled),
      verificationStatus: canonicalizeVerificationStatus(r.verification_status as Vendor['verificationStatus']),
      internalCheckoutEnabled: Boolean(r.internal_checkout_enabled),
    }));

    const subscriptionPlans: SubscriptionPlan[] = plansRes.rows.map((r) => mapPgPlanRow(r));

    return {
      countries,
      currencies,
      deliveryDestinations,
      fxProviderConfig,
      categories,
      products,
      listings,
      stores,
      vendors,
      connectors,
      subscriptionPlans,
      settings,
    };
  }

  async searchProducts(query: ProductSearchQuery): Promise<ProductSearchResultItem[]> {
    const [currencies, categories, products, allListings] = await Promise.all([
      this.getCurrenciesTx(),
      this.getCategoriesTx(),
      this.getProductsTx(true),
      this.getListingsTx(true),
    ]);

    const q = (query.q ?? '').trim().toLowerCase();
    const brand = (query.brand ?? '').trim().toLowerCase();
    const seller = (query.seller ?? '').trim().toLowerCase();
    const categoryTokens = query.categorySlug ? getEquivalentCategoryTokens(query.categorySlug) : [];
    const matchedCategoryIds = new Set(
      categoryTokens.length > 0
        ? categories
            .filter(
              (c) =>
                categoryTokens.includes(c.slug.toLowerCase()) ||
                categoryTokens.includes(c.id.toLowerCase()),
            )
            .map((c) => c.id)
        : [],
    );

    const results = products
      .map((product) => {
        const listings = allListings.filter((l) => {
          if (l.productId !== product.id) return false;
          if (query.country) {
            if (query.localOnly) {
              if ((l.sellerCountryCode || l.countryCode) !== query.country) return false;
            } else if (!isListingAvailableInCountry(l, query.country)) {
              return false;
            }
          }
          if (query.condition && l.condition !== query.condition) return false;
          if (query.availability && l.availability !== query.availability) return false;
          if (seller && !l.sellerName.toLowerCase().includes(seller)) return false;
          return true;
        });
        const analytics = computePriceAnalytics(listings, query.currency, currencies, query.country);
        return { product, listings, analytics };
      })
      .filter(({ product, listings, analytics }) => {
        if (query.categorySlug && !matchedCategoryIds.has(product.categoryId) && !categoryTokens.includes(product.categoryId.toLowerCase())) {
          return false;
        }
        if (brand && product.brand.toLowerCase() !== brand) return false;
        if (q) {
          const haystack = `${product.name} ${product.brand} ${product.modelCode} ${product.description}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        if ((query.country || query.condition || query.availability || seller) && listings.length === 0) return false;
        if (query.minPrice != null && Number.isFinite(query.minPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice < query.minPrice)) {
          return false;
        }
        if (query.maxPrice != null && Number.isFinite(query.maxPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice > query.maxPrice)) {
          return false;
        }
        return true;
      });

    if (q.length >= 2) {
      await pgQuery(
        `INSERT INTO searches (external_id, query_text, country_code, results_count) VALUES ($1, $2, $3, $4)`,
        [`src-${Date.now()}`, q.slice(0, 255), query.country || 'RW', results.length],
      );
      const topIds = results.slice(0, 5).map((r) => r.product.id);
      if (topIds.length > 0) {
        await pgQuery(
          `UPDATE products SET search_count = search_count + 1 WHERE external_id = ANY($1::text[]) OR id::text = ANY($1::text[])`,
          [topIds],
        );
      }
    }

    results.sort((a, b) => {
      if (query.sort === 'lowest_price') return (a.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER) - (b.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER);
      if (query.sort === 'highest_price') return (b.analytics.cheapestPrice ?? 0) - (a.analytics.cheapestPrice ?? 0);
      if (query.sort === 'newest') return b.product.createdAt.localeCompare(a.product.createdAt);
      return b.product.searchCount - a.product.searchCount;
    });

    return results;
  }

  async getProductDetail(
    idOrSlug: string,
    currency: CurrencyCode,
    country?: CountryCode | '',
  ): Promise<ProductDetailResult | null> {
    const products = await this.getProductsTx(false);
    const product = products.find((p) => p.id === idOrSlug || p.canonicalSlug === idOrSlug);
    if (!product) return null;

    await pgQuery(`UPDATE products SET view_count = view_count + 1 WHERE external_id = $1 OR canonical_slug = $1`, [idOrSlug]);
    const [countries, currencies, categories, listings, history, allDestinations] = await Promise.all([
      this.getCountriesTx(),
      this.getCurrenciesTx(),
      this.getCategoriesTx(),
      this.getListingsTx(true),
      this.getPriceHistoryTx(product.id),
      this.getDeliveryDestinationsTx(),
    ]);
    const allProductListings = listings.filter((l) => l.productId === product.id);
    const productListings = country
      ? allProductListings.filter((l) => isListingAvailableInCountry(l, country))
      : allProductListings;
    const analytics = computePriceAnalytics(productListings, currency, currencies, country);
    const filteredHistory = history.filter(
      (h) => !country || !h.countryCode || h.countryCode === country || productListings.some((l) => l.id === h.listingId),
    );
    const category = categories.find((c) => c.id === product.categoryId);
    const selectedCountry = country ? countries.find((c) => c.code === country) : countries.find((c) => c.code === 'RW');
    const deliveryDestinations = allDestinations.filter((d) => d.isActive && (!country || d.countryCode === country));
    return {
      product,
      category,
      listings: productListings,
      analytics,
      history: filteredHistory,
      deliveryDestinations,
      selectedCountry,
    };
  }

  async getTrends(currency: CurrencyCode, country?: CountryCode | ''): Promise<TrendsResult> {
    const [currencies, categories, products, listings, history, connectors, searchesRes] = await Promise.all([
      this.getCurrenciesTx(),
      this.getCategoriesTx(),
      this.getProductsTx(true),
      this.getListingsTx(true),
      this.getPriceHistoryTx(),
      this.getConnectorsTx(),
      pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, query_text, country_code, results_count, searched_at FROM searches ORDER BY searched_at DESC LIMIT 10`),
    ]);

    const productSummaries = products.map((p) => {
      const pListings = listings.filter((l) => l.productId === p.id && isListingAvailableInCountry(l, country));
      const analytics = computePriceAnalytics(pListings, currency, currencies, country);
      const pHist = history.filter(
        (h) => h.productId === p.id && (!country || h.countryCode === country || pListings.some((l) => l.id === h.listingId)),
      );
      let priceChangePercent = 0;
      if (pHist.length >= 2) {
        const oldest = pHist[0].normalizedRwf;
        const newest = pHist[pHist.length - 1].normalizedRwf;
        if (oldest > 0) priceChangePercent = Number((((newest - oldest) / oldest) * 100).toFixed(1));
      }
      return { product: p, sellerCount: pListings.length, analytics, priceChangePercent };
    });

    const categoryDistribution = categories.map((cat) => {
      const count = products.filter((p) => p.categoryId === cat.id).length;
      const listingsCount = listings.filter((l) => {
        const prod = products.find((p) => p.id === l.productId);
        return prod?.categoryId === cat.id && isListingAvailableInCountry(l, country);
      }).length;
      return { category: cat.name, slug: cat.slug, products: count, listings: listingsCount };
    });

    const recentSearches: SearchRecord[] = searchesRes.rows.map((r) => ({
      id: String(r.ext_id),
      queryText: String(r.query_text),
      countryCode: r.country_code as CountryCode,
      resultsCount: Number(r.results_count),
      searchedAt: iso(r.searched_at),
    }));

    return {
      mostSearched: [...productSummaries].sort((a, b) => b.product.searchCount - a.product.searchCount).slice(0, 6),
      decreasingPrices: [...productSummaries].filter((s) => s.priceChangePercent < 0).sort((a, b) => a.priceChangePercent - b.priceChangePercent),
      increasingPrices: [...productSummaries].filter((s) => s.priceChangePercent > 0).sort((a, b) => b.priceChangePercent - a.priceChangePercent),
      highCompetition: [...productSummaries].filter((s) => s.sellerCount >= 2).sort((a, b) => b.sellerCount - a.sellerCount),
      limitedAvailability: productSummaries.filter((s) => s.sellerCount === 1),
      newlyDiscovered: [...productSummaries].sort((a, b) => b.product.createdAt.localeCompare(a.product.createdAt)).slice(0, 5),
      categoryDistribution,
      recentSearches,
      totals: {
        products: products.length,
        listings: listings.filter((l) => isListingAvailableInCountry(l, country)).length,
        activeConnectors: connectors.filter((c) => c.status === 'active').length,
        totalSearches: products.reduce((acc, p) => acc + p.searchCount, 0),
      },
    };
  }

  private mapBiPlanRow(r: Record<string, unknown>): BusinessIntelligencePlan {
    return {
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name),
      targetAudience: String(r.target_audience),
      monthlyPriceRwf: Number(r.monthly_price_rwf),
      monthlyPriceUsd: Number(r.monthly_price_usd),
      reportsEnabled: Boolean(r.reports_enabled),
      csvExportEnabled: Boolean(r.csv_export_enabled),
      apiExportEnabled: Boolean(r.api_export_enabled),
      maxCountries: Number(r.max_countries),
      historyWindowDays: Number(r.history_window_days),
      features: Array.isArray(r.features_json) ? (r.features_json as string[]) : [],
      isActive: Boolean(r.is_active),
    };
  }

  private mapBiSubscriptionRow(r: Record<string, unknown>): BusinessIntelligenceSubscription {
    return {
      id: String(r.external_id || r.id),
      userId: String(r.user_ext_id ?? r.user_id),
      userEmail: r.user_email ? String(r.user_email) : undefined,
      userFullName: r.user_full_name ? String(r.user_full_name) : undefined,
      planId: String(r.plan_id),
      planName: r.plan_name ? String(r.plan_name) : undefined,
      organizationName: String(r.organization_name || ''),
      status: r.status as BiSubscriptionStatus,
      billingCycle: (r.billing_cycle === 'annual' ? 'annual' : 'monthly'),
      paymentProvider: String(r.payment_provider || 'MTN MoMo Rwanda'),
      paymentReference: r.payment_reference ? String(r.payment_reference) : null,
      startedAt: iso(r.started_at),
      expiresAt: r.expires_at ? iso(r.expires_at) : null,
      grantedByAdminEmail: r.granted_by_admin_email ? String(r.granted_by_admin_email) : null,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    };
  }

  async getIntelligenceContextData() {
    const [categories, countries, currencies, products, listings, priceHistory, searchesRes, vendorsRes] =
      await Promise.all([
        this.getCategoriesTx(),
        this.getCountriesTx(),
        this.getCurrenciesTx(),
        this.getProductsTx(false),
        this.getListingsTx(false),
        this.getPriceHistoryTx(),
        pgQuery(
          `SELECT COALESCE(external_id, id::text) AS ext_id, query_text, country_code, results_count, searched_at
           FROM searches ORDER BY searched_at DESC LIMIT 5000`,
        ),
        pgQuery(
          `SELECT v.*, COALESCE(u.external_id, u.id::text) AS owner_ext_id
           FROM vendors v JOIN users u ON u.id = v.owner_user_id WHERE v.deleted_at IS NULL`,
        ),
      ]);

    const searches: SearchRecord[] = searchesRes.rows.map((r) => ({
      id: String(r.ext_id),
      queryText: String(r.query_text),
      countryCode: (r.country_code || 'RW') as CountryCode,
      resultsCount: Number(r.results_count ?? 0),
      searchedAt: iso(r.searched_at),
    }));
    const vendors: Vendor[] = vendorsRes.rows.map((r) => mapPgVendorRow(r, String(r.owner_ext_id)));

    return { products, listings, priceHistory, categories, countries, currencies, searches, vendors };
  }

  async listBusinessIntelligencePlans(): Promise<BusinessIntelligencePlan[]> {
    const res = await pgQuery(
      `SELECT * FROM business_intelligence_plans WHERE is_active = TRUE ORDER BY monthly_price_rwf ASC`,
    );
    return res.rows.map((r) => this.mapBiPlanRow(r));
  }

  async getUserBusinessIntelAccess(userId: string, userRole: UserRole): Promise<BusinessIntelAccessStatus> {
    if (userRole === 'super_admin' || userRole === 'admin') {
      return {
        hasAccess: true,
        accessReason: 'admin',
        canExportCsv: true,
        planId: 'bi-enterprise-intel',
        planName: 'Administrator Governance Access',
        expiresAt: null,
        subscription: null,
        upgradeRequired: false,
      };
    }

    const subRes = await pgQuery(
      `SELECT s.*, COALESCE(u.external_id, u.id::text) AS user_ext_id, u.email AS user_email, u.full_name AS user_full_name,
              p.name AS plan_name, p.reports_enabled, p.csv_export_enabled
       FROM business_intelligence_subscriptions s
       JOIN users u ON u.id = s.user_id
       JOIN business_intelligence_plans p ON p.id = s.plan_id
       WHERE (u.external_id = $1 OR u.id::text = $1)
         AND s.status IN ('active', 'trialing')
         AND (s.expires_at IS NULL OR s.expires_at > NOW())
       ORDER BY s.updated_at DESC
       LIMIT 1`,
      [userId],
    );

    if (subRes.rowCount && subRes.rows[0].reports_enabled) {
      const row = subRes.rows[0];
      return {
        hasAccess: true,
        accessReason: 'bi_subscription',
        canExportCsv: Boolean(row.csv_export_enabled),
        planId: String(row.plan_id),
        planName: String(row.plan_name),
        expiresAt: row.expires_at ? iso(row.expires_at) : null,
        subscription: this.mapBiSubscriptionRow(row),
        upgradeRequired: false,
      };
    }

    const vndRes = await pgQuery(
      `SELECT sp.id AS plan_id, sp.name AS plan_name, sp.monthly_price_rwf, sp.market_intel_access
       FROM vendors v
       JOIN users u ON u.id = v.owner_user_id
       JOIN subscription_plans sp ON sp.id = v.subscription_plan_id
       WHERE (u.external_id = $1 OR u.id::text = $1)
         AND v.deleted_at IS NULL
         AND v.subscription_status = 'active'
         AND sp.monthly_price_rwf > 0
         AND sp.market_intel_access = TRUE
       LIMIT 1`,
      [userId],
    );

    if (vndRes.rowCount) {
      const row = vndRes.rows[0];
      return {
        hasAccess: true,
        accessReason: 'vendor_paid_plan',
        canExportCsv: true,
        planId: String(row.plan_id),
        planName: `${String(row.plan_name)} Merchant Plan`,
        expiresAt: null,
        subscription: null,
        upgradeRequired: false,
      };
    }

    return {
      hasAccess: false,
      accessReason: 'none',
      canExportCsv: false,
      planId: 'bi-free-preview',
      planName: 'Market Explorer (Free Preview)',
      expiresAt: null,
      subscription: null,
      upgradeRequired: true,
    };
  }

  async subscribeBusinessIntelligence(input: {
    userId: string;
    userEmail: string;
    planId: string;
    organizationName: string;
    billingCycle: 'monthly' | 'annual';
    paymentProvider: string;
    paymentReference?: string;
  }): Promise<BusinessIntelligenceSubscription> {
    return withTransaction(async (client) => {
      const planRes = await client.query(
        `SELECT * FROM business_intelligence_plans WHERE id = $1 AND is_active = TRUE`,
        [input.planId],
      );
      if (!planRes.rowCount) {
        throw new Error('Selected Business Intelligence plan was not found.');
      }
      const plan = planRes.rows[0];
      const userRes = await client.query(
        `SELECT id, external_id, email, full_name FROM users WHERE external_id = $1 OR id::text = $1 LIMIT 1`,
        [input.userId],
      );
      if (!userRes.rowCount) {
        throw new Error('User account not found.');
      }
      const userRow = userRes.rows[0];
      const orgName = input.organizationName.trim() || String(userRow.full_name);
      const durationDays = input.billingCycle === 'annual' ? 365 : 30;
      const expiresAt =
        Number(plan.monthly_price_rwf) > 0
          ? new Date(Date.now() + durationDays * 86400_000).toISOString()
          : null;
      const ref = input.paymentReference ?? `BI-${Date.now()}`;

      const existing = await client.query(
        `SELECT id FROM business_intelligence_subscriptions WHERE user_id = $1 LIMIT 1`,
        [userRow.id],
      );

      let subRow: Record<string, unknown>;
      if (existing.rowCount) {
        const upd = await client.query(
          `UPDATE business_intelligence_subscriptions
           SET plan_id = $2, organization_name = $3, status = 'active', billing_cycle = $4,
               payment_provider = $5, payment_reference = $6, started_at = NOW(), expires_at = $7, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [existing.rows[0].id, plan.id, orgName, input.billingCycle, input.paymentProvider, ref, expiresAt],
        );
        subRow = upd.rows[0];
      } else {
        const extId = `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const ins = await client.query(
          `INSERT INTO business_intelligence_subscriptions (
             external_id, user_id, plan_id, organization_name, status, billing_cycle,
             payment_provider, payment_reference, started_at, expires_at
           ) VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, NOW(), $8)
           RETURNING *`,
          [extId, userRow.id, plan.id, orgName, input.billingCycle, input.paymentProvider, ref, expiresAt],
        );
        subRow = ins.rows[0];
      }

      await this.insertAuditTx(
        client,
        input.userEmail,
        'SUBSCRIBE_BUSINESS_INTEL',
        'bi_subscription',
        String(subRow.external_id || subRow.id),
        `Subscribed to ${String(plan.name)} (${input.billingCycle}) for "${orgName}".`,
      );

      return this.mapBiSubscriptionRow({
        ...subRow,
        user_ext_id: String(userRow.external_id || userRow.id),
        user_email: String(userRow.email),
        user_full_name: String(userRow.full_name),
        plan_name: String(plan.name),
      });
    });
  }

  async adminListBusinessIntelligenceOverview() {
    const [plansRes, subsRes, exportsRes] = await Promise.all([
      pgQuery(`SELECT * FROM business_intelligence_plans ORDER BY monthly_price_rwf ASC`),
      pgQuery(
        `SELECT s.*, COALESCE(u.external_id, u.id::text) AS user_ext_id,
                u.email AS user_email, u.full_name AS user_full_name, p.name AS plan_name
         FROM business_intelligence_subscriptions s
         JOIN users u ON u.id = s.user_id
         JOIN business_intelligence_plans p ON p.id = s.plan_id
         ORDER BY s.updated_at DESC`,
      ),
      pgQuery(
        `SELECT e.*, COALESCE(u.external_id, u.id::text) AS user_ext_id
         FROM intelligence_report_exports e
         LEFT JOIN users u ON u.id = e.user_id
         ORDER BY e.exported_at DESC
         LIMIT 100`,
      ),
    ]);

    return {
      plans: plansRes.rows.map((r) => this.mapBiPlanRow(r)),
      subscriptions: subsRes.rows.map((r) => this.mapBiSubscriptionRow(r)),
      exports: exportsRes.rows.map((r) => ({
        id: String(r.external_id || r.id),
        userId: r.user_ext_id ? String(r.user_ext_id) : null,
        actorEmail: String(r.actor_email),
        reportType: r.report_type as BusinessReportKey | 'all',
        countryCode: (r.country_code || 'ALL') as CountryCode | 'ALL',
        currencyCode: (r.currency_code || 'RWF') as CurrencyCode,
        dateFrom: r.date_from ? iso(r.date_from) : null,
        dateTo: r.date_to ? iso(r.date_to) : null,
        rowCount: Number(r.row_count ?? 0),
        exportedAt: iso(r.exported_at),
      })),
    };
  }

  async adminUpdateBusinessIntelligenceSubscription(input: {
    userId: string;
    actorEmail: string;
    planId: string;
    status: BiSubscriptionStatus;
    organizationName?: string;
    billingCycle?: 'monthly' | 'annual';
    expiresAt?: string | null;
  }): Promise<BusinessIntelligenceSubscription> {
    return withTransaction(async (client) => {
      const userRes = await client.query(
        `SELECT id, external_id, email, full_name FROM users WHERE external_id = $1 OR id::text = $1 LIMIT 1`,
        [input.userId],
      );
      if (!userRes.rowCount) throw new Error('Target user not found.');
      const userRow = userRes.rows[0];

      const planRes = await client.query(`SELECT * FROM business_intelligence_plans WHERE id = $1`, [input.planId]);
      if (!planRes.rowCount) throw new Error('Business Intelligence plan not found.');
      const plan = planRes.rows[0];

      const existing = await client.query(
        `SELECT id, organization_name, billing_cycle, expires_at FROM business_intelligence_subscriptions WHERE user_id = $1 LIMIT 1`,
        [userRow.id],
      );

      let subRow: Record<string, unknown>;
      if (existing.rowCount) {
        const cur = existing.rows[0];
        const upd = await client.query(
          `UPDATE business_intelligence_subscriptions
           SET plan_id = $2, status = $3, organization_name = $4, billing_cycle = $5,
               expires_at = $6, granted_by_admin_email = $7, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            cur.id,
            plan.id,
            input.status,
            input.organizationName !== undefined ? input.organizationName.trim() : cur.organization_name,
            input.billingCycle ?? cur.billing_cycle,
            input.expiresAt !== undefined ? input.expiresAt : cur.expires_at,
            input.actorEmail,
          ],
        );
        subRow = upd.rows[0];
      } else {
        const extId = `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const defaultExp = new Date(Date.now() + 90 * 86400_000).toISOString();
        const ins = await client.query(
          `INSERT INTO business_intelligence_subscriptions (
             external_id, user_id, plan_id, organization_name, status, billing_cycle,
             payment_provider, expires_at, granted_by_admin_email
           ) VALUES ($1, $2, $3, $4, $5, $6, 'Admin Grant', $7, $8)
           RETURNING *`,
          [
            extId,
            userRow.id,
            plan.id,
            input.organizationName?.trim() || String(userRow.full_name),
            input.status,
            input.billingCycle ?? 'monthly',
            input.expiresAt !== undefined ? input.expiresAt : defaultExp,
            input.actorEmail,
          ],
        );
        subRow = ins.rows[0];
      }

      await this.insertAuditTx(
        client,
        input.actorEmail,
        'ADMIN_UPDATE_BI_SUBSCRIPTION',
        'bi_subscription',
        String(subRow.external_id || subRow.id),
        `Set user=${String(userRow.email)} plan=${plan.id} status=${input.status}.`,
      );

      return this.mapBiSubscriptionRow({
        ...subRow,
        user_ext_id: String(userRow.external_id || userRow.id),
        user_email: String(userRow.email),
        user_full_name: String(userRow.full_name),
        plan_name: String(plan.name),
      });
    });
  }

  async recordIntelligenceReportExport(input: {
    userId: string | null;
    actorEmail: string;
    reportType: BusinessReportKey | 'all';
    countryCode: CountryCode | 'ALL';
    currencyCode: CurrencyCode;
    dateFrom: string | null;
    dateTo: string | null;
    rowCount: number;
  }): Promise<IntelligenceReportExport> {
    return withTransaction(async (client) => {
      let pgUserId: number | null = null;
      if (input.userId) {
        const uRes = await client.query<{ id: number }>(
          `SELECT id FROM users WHERE external_id = $1 OR id::text = $1 LIMIT 1`,
          [input.userId],
        );
        pgUserId = uRes.rows[0]?.id ?? null;
      }
      const extId = `biexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const res = await client.query(
        `INSERT INTO intelligence_report_exports (
           external_id, user_id, actor_email, report_type, country_code, currency_code,
           date_from, date_to, row_count
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          extId,
          pgUserId,
          input.actorEmail,
          input.reportType,
          input.countryCode,
          input.currencyCode,
          input.dateFrom,
          input.dateTo,
          input.rowCount,
        ],
      );
      await this.insertAuditTx(
        client,
        input.actorEmail,
        'EXPORT_BI_REPORT_CSV',
        'intelligence_report',
        input.reportType,
        `Exported CSV report=${input.reportType}, country=${input.countryCode}, currency=${input.currencyCode}, rows=${input.rowCount}.`,
      );
      const r = res.rows[0];
      return {
        id: String(r.external_id || r.id),
        userId: input.userId,
        actorEmail: String(r.actor_email),
        reportType: r.report_type as BusinessReportKey | 'all',
        countryCode: (r.country_code || 'ALL') as CountryCode | 'ALL',
        currencyCode: (r.currency_code || 'RWF') as CurrencyCode,
        dateFrom: r.date_from ? iso(r.date_from) : null,
        dateTo: r.date_to ? iso(r.date_to) : null,
        rowCount: Number(r.row_count ?? 0),
        exportedAt: iso(r.exported_at),
      };
    });
  }

  async getAdminCredentialHash(): Promise<string | null> {
    const res = await pgQuery(`SELECT setting_value FROM system_settings WHERE setting_key = 'admin_credential_hash'`);
    if (!res.rowCount || !res.rows[0]?.setting_value) return null;
    return String(res.rows[0].setting_value);
  }

  async claimSuperAdmin(input: { email: string; passwordHash: string; fullName: string }): Promise<UserAccount> {
    return withTransaction(async (client) => {
      const existing = await client.query(`SELECT setting_value FROM system_settings WHERE setting_key = 'admin_credential_hash' FOR UPDATE`);
      if (existing.rowCount && existing.rows[0]?.setting_value) {
        throw new Error('Super Admin access has already been claimed.');
      }
      await client.query(
        `INSERT INTO system_settings (setting_key, setting_value) VALUES ('admin_credential_hash', $1::jsonb)`,
        [JSON.stringify(input.passwordHash)],
      );
      const roleRes = await client.query<{ id: number }>(`SELECT id FROM roles WHERE slug = 'super_admin'`);
      const roleId = roleRes.rows[0]?.id ?? 1;
      const extId = 'usr-super-admin';
      const uRes = await client.query(
        `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active)
         VALUES ($1, $2, $3, $4, $5, 'RW', 'RWF', TRUE)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role_id = EXCLUDED.role_id, full_name = EXCLUDED.full_name
         RETURNING *, 'super_admin' AS role_slug`,
        [extId, input.email.toLowerCase(), input.passwordHash, input.fullName, roleId],
      );
      const r = uRes.rows[0];
      const uId = String(r.external_id || r.id);
      await client.query(
        `INSERT INTO admin_country_scopes (user_id, country_code, can_manage_settings, can_moderate_listings, can_verify_vendors, can_manage_connectors)
         VALUES ($1, '*', TRUE, TRUE, TRUE, TRUE) ON CONFLICT (user_id, country_code) DO NOTHING`,
        [r.id],
      );
      await this.insertAuditTx(client, input.email, 'CLAIM_SUPER_ADMIN', 'user', extId, 'First-run Super Admin access claimed.');
      return {
        id: uId,
        email: String(r.email),
        passwordHash: String(r.password_hash),
        fullName: String(r.full_name),
        role: 'super_admin',
        countryCode: r.country_code as CountryCode,
        preferredCurrency: r.preferred_currency as CurrencyCode,
        countryScopes: [
          {
            userId: uId,
            countryCode: '*',
            canManageSettings: true,
            canModerateListings: true,
            canVerifyVendors: true,
            canManageConnectors: true,
          },
        ],
        isActive: Boolean(r.is_active),
        createdAt: iso(r.created_at),
      };
    });
  }

  async ensureEnvAdminUser(email: string, passwordHash: string): Promise<UserAccount> {
    return withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' LIMIT 1`,
      );
      if (existing.rowCount && existing.rows[0]) {
        const r = existing.rows[0];
        const uId = String(r.external_id || r.id);
        return {
          id: uId,
          email: String(r.email),
          passwordHash: String(r.password_hash),
          fullName: String(r.full_name),
          role: 'super_admin',
          countryCode: r.country_code as CountryCode,
          preferredCurrency: r.preferred_currency as CurrencyCode,
          countryScopes: [
            {
              userId: uId,
              countryCode: '*',
              canManageSettings: true,
              canModerateListings: true,
              canVerifyVendors: true,
              canManageConnectors: true,
            },
          ],
          isActive: Boolean(r.is_active),
          createdAt: iso(r.created_at),
        };
      }
      const roleRes = await client.query<{ id: number }>(`SELECT id FROM roles WHERE slug = 'super_admin'`);
      const roleId = roleRes.rows[0]?.id ?? 1;
      const res = await client.query(
        `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active)
         VALUES ('usr-super-admin', $1, $2, 'Platform Super Admin', $3, 'RW', 'RWF', TRUE)
         ON CONFLICT (email) DO UPDATE SET role_id = EXCLUDED.role_id
         RETURNING *`,
        [email.toLowerCase(), passwordHash, roleId],
      );
      const r = res.rows[0];
      const uId = String(r.external_id || r.id);
      return {
        id: uId,
        email: String(r.email),
        passwordHash: String(r.password_hash),
        fullName: String(r.full_name),
        role: 'super_admin',
        countryCode: r.country_code as CountryCode,
        preferredCurrency: r.preferred_currency as CurrencyCode,
        countryScopes: [
          {
            userId: uId,
            countryCode: '*',
            canManageSettings: true,
            canModerateListings: true,
            canVerifyVendors: true,
            canManageConnectors: true,
          },
        ],
        isActive: Boolean(r.is_active),
        createdAt: iso(r.created_at),
      };
    });
  }

  async getUserByEmail(email: string): Promise<UserAccount | null> {
    const res = await pgQuery(
      `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE LOWER(u.email) = LOWER($1) AND u.deleted_at IS NULL`,
      [email],
    );
    if (!res.rowCount) return null;
    const r = res.rows[0];
    const uId = String(r.external_id || r.id);
    const scopesMap = await this.getUserCountryScopesMapTx();
    return {
      id: uId,
      email: String(r.email),
      passwordHash: String(r.password_hash),
      fullName: String(r.full_name),
      role: r.role_slug as UserRole,
      countryCode: r.country_code as CountryCode,
      preferredCurrency: r.preferred_currency as CurrencyCode,
      countryScopes: scopesMap.get(uId) ?? [],
      isActive: Boolean(r.is_active),
      createdAt: iso(r.created_at),
    };
  }

  async getUserById(userId: string): Promise<UserAccount | null> {
    const res = await pgQuery(
      `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE (u.external_id = $1 OR u.id::text = $1) AND u.deleted_at IS NULL`,
      [userId],
    );
    if (!res.rowCount) return null;
    const r = res.rows[0];
    const uId = String(r.external_id || r.id);
    const scopesMap = await this.getUserCountryScopesMapTx();
    return {
      id: uId,
      email: String(r.email),
      passwordHash: String(r.password_hash),
      fullName: String(r.full_name),
      role: r.role_slug as UserRole,
      countryCode: r.country_code as CountryCode,
      preferredCurrency: r.preferred_currency as CurrencyCode,
      countryScopes: scopesMap.get(uId) ?? [],
      isActive: Boolean(r.is_active),
      createdAt: iso(r.created_at),
    };
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    role: UserRole;
    countryCode: CountryCode;
  }): Promise<UserAccount> {
    const extId = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const roleRes = await pgQuery<{ id: number }>(`SELECT id FROM roles WHERE slug = $1`, [input.role]);
    const roleId = roleRes.rows[0]?.id;
    if (!roleId) throw new Error(`Role "${input.role}" is missing in roles table.`);
    const countries = await this.getCountriesTx();
    const defaultCurr = countries.find((c) => c.code === input.countryCode)?.defaultCurrency ?? 'RWF';
    const res = await pgQuery(
      `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING *`,
      [extId, input.email.toLowerCase(), input.passwordHash, input.fullName, roleId, input.countryCode, defaultCurr],
    );
    const r = res.rows[0];
    return {
      id: String(r.external_id || r.id),
      email: String(r.email),
      passwordHash: String(r.password_hash),
      fullName: String(r.full_name),
      role: input.role,
      countryCode: r.country_code as CountryCode,
      preferredCurrency: r.preferred_currency as CurrencyCode,
      countryScopes: [],
      isActive: Boolean(r.is_active),
      createdAt: iso(r.created_at),
    };
  }

  async getUserProfileData(userId: string) {
    const userRes = await pgQuery(
      `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.external_id = $1 OR u.id::text = $1`,
      [userId],
    );
    if (!userRes.rowCount) return null;
    const uRow = userRes.rows[0];
    const pgUserId = Number(uRow.id);
    const uExtId = String(uRow.external_id || uRow.id);
    const scopesMap = await this.getUserCountryScopesMapTx();
    const user: UserAccount = {
      id: uExtId,
      email: String(uRow.email),
      passwordHash: String(uRow.password_hash),
      fullName: String(uRow.full_name),
      role: uRow.role_slug as UserRole,
      countryCode: uRow.country_code as CountryCode,
      preferredCurrency: uRow.preferred_currency as CurrencyCode,
      countryScopes: scopesMap.get(uExtId) ?? [],
      isActive: Boolean(uRow.is_active),
      createdAt: iso(uRow.created_at),
    };

    const [favRes, alertRes, notifRes, ordRes, vendorRes] = await Promise.all([
      pgQuery(`SELECT COALESCE(f.external_id, f.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, f.created_at FROM favorites f JOIN products p ON p.id = f.product_id WHERE f.user_id = $1 ORDER BY f.created_at DESC`, [pgUserId]),
      pgQuery(`SELECT COALESCE(pa.external_id, pa.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, pa.target_price::float8 AS target_price, pa.currency_code, pa.is_active, pa.last_triggered_at, pa.created_at FROM price_alerts pa JOIN products p ON p.id = pa.product_id WHERE pa.user_id = $1 ORDER BY pa.created_at DESC`, [pgUserId]),
      pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, title, body, notification_type, is_read, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, [pgUserId]),
      pgQuery(`SELECT COALESCE(o.external_id, o.id::text) AS ext_id, o.order_number, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, o.status, o.subtotal_amount::float8 AS subtotal_amount, o.commission_amount::float8 AS commission_amount, o.total_amount::float8 AS total_amount, o.currency_code, o.shipping_address, COALESCE(o.payment_provider, 'Platform') AS payment_provider, o.created_at FROM orders o JOIN vendors v ON v.id = o.vendor_id WHERE o.customer_user_id = $1 ORDER BY o.created_at DESC`, [pgUserId]),
      pgQuery(`SELECT * FROM vendors WHERE owner_user_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgUserId]),
    ]);

    const favorites: FavoriteItem[] = favRes.rows.map((r) => ({
      id: String(r.ext_id),
      userId: user.id,
      productId: String(r.prod_ext_id),
      createdAt: iso(r.created_at),
    }));
    const priceAlerts: PriceAlertItem[] = alertRes.rows.map((r) => ({
      id: String(r.ext_id),
      userId: user.id,
      productId: String(r.prod_ext_id),
      targetPrice: Number(r.target_price),
      currencyCode: r.currency_code as CurrencyCode,
      isActive: Boolean(r.is_active),
      lastTriggeredAt: r.last_triggered_at ? iso(r.last_triggered_at) : null,
      createdAt: iso(r.created_at),
    }));
    const notifications: NotificationItem[] = notifRes.rows.map((r) => ({
      id: String(r.ext_id),
      userId: user.id,
      title: String(r.title),
      body: String(r.body),
      notificationType: r.notification_type,
      isRead: Boolean(r.is_read),
      createdAt: iso(r.created_at),
    }));
    const orders: OrderRecord[] = ordRes.rows.map((r) => ({
      id: String(r.ext_id),
      orderNumber: String(r.order_number),
      customerUserId: user.id,
      vendorId: String(r.vendor_ext_id),
      status: r.status,
      subtotalAmount: Number(r.subtotal_amount),
      commissionAmount: Number(r.commission_amount),
      totalAmount: Number(r.total_amount),
      currencyCode: r.currency_code as CurrencyCode,
      shippingAddress: String(r.shipping_address),
      paymentProvider: String(r.payment_provider),
      items: [],
      createdAt: iso(r.created_at),
    }));

    let vendor: Vendor | null = null;
    let store: Store | null = null;
    let vendorOrders: OrderRecord[] = [];
    if (vendorRes.rowCount && vendorRes.rows[0]) {
      const vr = vendorRes.rows[0];
      const pgVendorId = Number(vr.id);
      vendor = mapPgVendorRow(vr, user.id);
      const storeRes = await pgQuery(`SELECT * FROM stores WHERE vendor_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgVendorId]);
      if (storeRes.rowCount && storeRes.rows[0]) {
        store = mapPgStoreRow(storeRes.rows[0], vendor.id);
      }
      const vOrdRes = await pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, order_number, status, subtotal_amount::float8 AS subtotal_amount, commission_amount::float8 AS commission_amount, total_amount::float8 AS total_amount, currency_code, shipping_address, COALESCE(payment_provider, 'Platform') AS payment_provider, created_at FROM orders WHERE vendor_id = $1 ORDER BY created_at DESC`, [pgVendorId]);
      vendorOrders = vOrdRes.rows.map((r) => ({
        id: String(r.ext_id),
        orderNumber: String(r.order_number),
        customerUserId: '',
        vendorId: vendor!.id,
        status: r.status,
        subtotalAmount: Number(r.subtotal_amount),
        commissionAmount: Number(r.commission_amount),
        totalAmount: Number(r.total_amount),
        currencyCode: r.currency_code as CurrencyCode,
        shippingAddress: String(r.shipping_address),
        paymentProvider: String(r.payment_provider),
        items: [],
        createdAt: iso(r.created_at),
      }));
    }

    return { user, favorites, priceAlerts, notifications, orders, vendor, store, vendorOrders };
  }

  async toggleFavorite(userId: string, productId: string) {
    return withTransaction(async (client) => {
      const uRes = await client.query<{ id: number }>(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [userId]);
      const pRes = await client.query<{ id: number }>(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [productId]);
      if (!uRes.rowCount || !pRes.rowCount) throw new Error('Product or user not found.');
      const pgUserId = uRes.rows[0].id;
      const pgProdId = pRes.rows[0].id;

      const existing = await client.query(`SELECT id FROM favorites WHERE user_id = $1 AND product_id = $2`, [pgUserId, pgProdId]);
      let saved = false;
      if (existing.rowCount && existing.rowCount > 0) {
        await client.query(`DELETE FROM favorites WHERE user_id = $1 AND product_id = $2`, [pgUserId, pgProdId]);
      } else {
        await client.query(`INSERT INTO favorites (external_id, user_id, product_id) VALUES ($1, $2, $3)`, [`fav-${Date.now()}`, pgUserId, pgProdId]);
        saved = true;
      }

      const listRes = await client.query(
        `SELECT COALESCE(f.external_id, f.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, f.created_at
         FROM favorites f JOIN products p ON p.id = f.product_id WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
        [pgUserId],
      );
      return {
        saved,
        favorites: listRes.rows.map((r) => ({
          id: String(r.ext_id),
          userId,
          productId: String(r.prod_ext_id),
          createdAt: iso(r.created_at),
        })),
      };
    });
  }

  async createPriceAlert(userId: string, productId: string, targetPrice: number, currencyCode: CurrencyCode) {
    return withTransaction(async (client) => {
      const uRes = await client.query<{ id: number }>(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [userId]);
      const pRes = await client.query<{ id: number }>(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [productId]);
      if (!uRes.rowCount || !pRes.rowCount) throw new Error('Product or user not found.');
      const pgUserId = uRes.rows[0].id;
      const pgProdId = pRes.rows[0].id;
      const extId = `alt-${Date.now()}`;

      await client.query(
        `INSERT INTO price_alerts (external_id, user_id, product_id, target_price, currency_code) VALUES ($1, $2, $3, $4, $5)`,
        [extId, pgUserId, pgProdId, targetPrice, currencyCode],
      );
      const listRes = await client.query(
        `SELECT COALESCE(pa.external_id, pa.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, pa.target_price::float8 AS target_price, pa.currency_code, pa.is_active, pa.last_triggered_at, pa.created_at
         FROM price_alerts pa JOIN products p ON p.id = pa.product_id WHERE pa.user_id = $1 ORDER BY pa.created_at DESC`,
        [pgUserId],
      );
      const priceAlerts: PriceAlertItem[] = listRes.rows.map((r) => ({
        id: String(r.ext_id),
        userId,
        productId: String(r.prod_ext_id),
        targetPrice: Number(r.target_price),
        currencyCode: r.currency_code as CurrencyCode,
        isActive: Boolean(r.is_active),
        lastTriggeredAt: r.last_triggered_at ? iso(r.last_triggered_at) : null,
        createdAt: iso(r.created_at),
      }));
      return { alert: priceAlerts[0], priceAlerts };
    });
  }

  async deletePriceAlert(userId: string, alertId: string): Promise<boolean> {
    const res = await pgQuery(
      `DELETE FROM price_alerts pa USING users u WHERE pa.user_id = u.id AND (u.external_id = $1 OR u.id::text = $1) AND (pa.external_id = $2 OR pa.id::text = $2)`,
      [userId, alertId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async markNotificationsRead(userId: string): Promise<void> {
    await pgQuery(
      `UPDATE notifications n SET is_read = TRUE FROM users u WHERE n.user_id = u.id AND (u.external_id = $1 OR u.id::text = $1)`,
      [userId],
    );
  }

  async createAdminNotification(title: string, message: string): Promise<void> {
    const admins = await pgQuery<{ id: number }>(
      `SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = TRUE`,
    );
    for (const row of admins.rows) {
      await pgQuery(
        `INSERT INTO notifications (external_id, user_id, title, body, notification_type) VALUES ($1, $2, $3, $4, 'system')`,
        [`notif-swp-${Date.now()}-${row.id}`, row.id, title.slice(0, 180), message.slice(0, 600)],
      );
    }
  }

  async createOrder(input: {
    customerUserId: string;
    items: { listingId: string; quantity: number }[];
    shippingAddress: string;
    paymentProvider: string;
    countryCode?: CountryCode;
  }): Promise<OrderRecord> {
    return withTransaction(async (client) => {
      const settings = await this.getSettingsTx(client);
      if (!settings.internalCheckoutEnabled) throw new Error('Internal marketplace checkout is currently disabled.');
      const currencies = await this.getCurrenciesTx(client);

      const uRes = await client.query<{ id: number }>(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [input.customerUserId]);
      if (!uRes.rowCount) throw new Error('Customer account not found.');
      const pgCustomerId = uRes.rows[0].id;

      let subtotalRwf = 0;
      let primaryVendorPgId: number | null = null;
      let primaryVendorExtId = '';
      let commissionRate = settings.defaultCommissionPercent;
      const lineItems: { pgListingId: number; listingExtId: string; productName: string; quantity: number; unitPrice: number; lineTotal: number }[] = [];

      for (const entry of input.items) {
        if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 50) {
          throw new Error('Invalid item quantity.');
        }
        const lRes = await client.query(
          `SELECT l.id, COALESCE(l.external_id, l.id::text) AS ext_id, l.raw_title, l.current_price::float8 AS current_price,
                  l.currency_code, l.purchase_channel, l.is_approved, s.vendor_id, COALESCE(v.external_id, v.id::text) AS vendor_ext_id,
                  v.subscription_plan_id, p.name AS product_name
           FROM product_listings l
           JOIN products p ON p.id = l.product_id
           LEFT JOIN stores s ON s.id = l.store_id
           LEFT JOIN vendors v ON v.id = s.vendor_id
           WHERE (l.external_id = $1 OR l.id::text = $1) AND l.deleted_at IS NULL`,
          [entry.listingId],
        );
        if (!lRes.rowCount) throw new Error(`Listing ${entry.listingId} not found.`);
        const l = lRes.rows[0];
        if (!l.is_approved) throw new Error(`Listing ${entry.listingId} is not active.`);
        if (l.purchase_channel !== 'internal_checkout') {
          throw new Error(`Listing "${l.raw_title}" is an external seller listing.`);
        }
        if (l.vendor_id && primaryVendorPgId === null) {
          primaryVendorPgId = Number(l.vendor_id);
          primaryVendorExtId = String(l.vendor_ext_id);
          if (l.subscription_plan_id) {
            const pRes = await client.query<{ commission_rate_percent: number }>(`SELECT commission_rate_percent::float8 FROM subscription_plans WHERE id = $1`, [l.subscription_plan_id]);
            if (pRes.rowCount) commissionRate = Number(pRes.rows[0].commission_rate_percent);
          }
        }
        const unitPrice = convertCurrency(Number(l.current_price), l.currency_code as CurrencyCode, 'RWF', currencies);
        const lineTotal = unitPrice * entry.quantity;
        subtotalRwf += lineTotal;
        lineItems.push({
          pgListingId: Number(l.id),
          listingExtId: String(l.ext_id),
          productName: String(l.product_name || l.raw_title),
          quantity: entry.quantity,
          unitPrice,
          lineTotal,
        });
      }

      if (primaryVendorPgId === null) {
        const vAny = await client.query<{ id: number; external_id: string }>(`SELECT id, COALESCE(external_id, id::text) AS external_id FROM vendors LIMIT 1`);
        if (!vAny.rowCount) throw new Error('No vendor assigned to order listings.');
        primaryVendorPgId = vAny.rows[0].id;
        primaryVendorExtId = vAny.rows[0].external_id;
      }

      const commissionAmount = Math.round((subtotalRwf * commissionRate) / 100);
      const orderExtId = `ord-${Date.now()}`;
      const orderNumber = `RMH-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

      const ordRes = await client.query<{ id: number; created_at: Date }>(
        `INSERT INTO orders (external_id, order_number, customer_user_id, vendor_id, status, subtotal_amount, commission_amount, total_amount, currency_code, shipping_address, payment_provider)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6, $5, 'RWF', $7, $8) RETURNING id, created_at`,
        [orderExtId, orderNumber, pgCustomerId, primaryVendorPgId, subtotalRwf, commissionAmount, input.shippingAddress, input.paymentProvider],
      );
      const pgOrderId = ordRes.rows[0].id;

      for (const item of lineItems) {
        await client.query(
          `INSERT INTO order_items (order_id, listing_id, product_name, quantity, unit_price, line_total) VALUES ($1, $2, $3, $4, $5, $6)`,
          [pgOrderId, item.pgListingId, item.productName, item.quantity, item.unitPrice, item.lineTotal],
        );
      }

      await client.query(
        `INSERT INTO commissions (order_id, vendor_id, rate_percent, amount, currency_code, status) VALUES ($1, $2, $3, $4, 'RWF', 'accrued')`,
        [pgOrderId, primaryVendorPgId, commissionRate, commissionAmount],
      );

      await client.query(
        `INSERT INTO notifications (external_id, user_id, title, body, notification_type) VALUES ($1, $2, $3, $4, 'order_update')`,
        [`ntf-${Date.now()}`, pgCustomerId, `Order ${orderNumber} Recorded`, `Total ${subtotalRwf.toLocaleString()} RWF via ${input.paymentProvider}.`],
      );

      return {
        id: orderExtId,
        orderNumber,
        customerUserId: input.customerUserId,
        vendorId: primaryVendorExtId,
        countryCode: input.countryCode,
        status: 'pending',
        subtotalAmount: subtotalRwf,
        commissionAmount,
        totalAmount: subtotalRwf,
        currencyCode: 'RWF',
        shippingAddress: input.shippingAddress,
        paymentProvider: input.paymentProvider,
        items: lineItems.map((i) => ({
          listingId: i.listingExtId,
          productName: i.productName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          lineTotal: i.lineTotal,
        })),
        createdAt: iso(ordRes.rows[0].created_at),
      };
    });
  }

  async reportListing(listingId: string, actorEmail: string, reason: string): Promise<boolean> {
    return withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE product_listings SET is_reported = TRUE, report_reason = $2 WHERE external_id = $1 OR id::text = $1`,
        [listingId, reason],
      );
      if (!res.rowCount) return false;
      await this.insertAuditTx(client, actorEmail, 'REPORT_LISTING', 'listing', listingId, reason);
      return true;
    });
  }

  async upsertVendorStore(input: Parameters<MarketHubRepository['upsertVendorStore']>[0]) {
    return withTransaction(async (client) => {
      const uRes = await client.query<{ id: number }>(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [input.ownerUserId]);
      if (!uRes.rowCount) throw new Error('User account not found.');
      const pgUserId = uRes.rows[0].id;
      const countries = await this.getCountriesTx(client);
      const { country, currency } = resolveVendorCountryAndCurrency(input.countryCode, input.defaultCurrency, countries);

      const supportedCountries =
        input.supportedCountries && input.supportedCountries.length
          ? Array.from(new Set([country.code, ...input.supportedCountries]))
          : input.crossBorderEnabled
            ? ([country.code, 'RW', 'KE', 'UG', 'TZ', 'BI', 'CD'].filter((v, i, a) => a.indexOf(v) === i) as CountryCode[])
            : [country.code];
      const deliveryDestinations = input.deliveryDestinations ?? [`${input.city}, ${country.code}`];
      const productCategoryIds = input.productCategoryIds ?? [];
      const verificationDocuments = input.verificationDocuments ?? [];

      const vExist = await client.query(`SELECT * FROM vendors WHERE owner_user_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgUserId]);
      let pgVendorId: number;
      let vendor: Vendor;

      if (!vExist.rowCount) {
        const extId = `vnd-${Date.now()}`;
        const trialEnds = new Date(Date.now() + 30 * 86400_000).toISOString();
        const ins = await client.query(
          `INSERT INTO vendors (
             external_id, owner_user_id, business_name, registration_number, tax_id,
             contact_email, contact_phone, country_code, default_currency, supported_countries,
             cross_border_enabled, city, business_address, product_categories_json, logo_url,
             verification_documents_json, verification_status, internal_checkout_enabled,
             subscription_plan_id, subscription_status, trial_ends_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14::jsonb, $15, $16::jsonb, 'pending', FALSE, 'plan-free-trial', 'trial', $17) RETURNING *`,
          [
            extId,
            pgUserId,
            input.businessName,
            input.registrationNumber || 'PENDING-REG',
            input.taxId || null,
            input.contactEmail || input.ownerEmail,
            input.contactPhone,
            country.code,
            currency,
            JSON.stringify(supportedCountries),
            Boolean(input.crossBorderEnabled),
            input.city,
            input.businessAddress || '',
            JSON.stringify(productCategoryIds),
            input.logoUrl || null,
            JSON.stringify(verificationDocuments),
            trialEnds,
          ],
        );
        const r = ins.rows[0];
        pgVendorId = Number(r.id);
        vendor = mapPgVendorRow(r, input.ownerUserId);
      } else {
        const cur = vExist.rows[0];
        pgVendorId = Number(cur.id);
        const upd = await client.query(
          `UPDATE vendors
           SET business_name = $2,
               registration_number = COALESCE(NULLIF($3, ''), registration_number),
               tax_id = COALESCE($4, tax_id),
               contact_email = COALESCE(NULLIF($5, ''), contact_email),
               contact_phone = COALESCE(NULLIF($6, ''), contact_phone),
               city = $7,
               business_address = COALESCE($8, business_address),
               country_code = $9,
               default_currency = $10,
               supported_countries = $11::jsonb,
               cross_border_enabled = COALESCE($12, cross_border_enabled),
               product_categories_json = COALESCE($13::jsonb, product_categories_json),
               logo_url = COALESCE($14, logo_url),
               verification_documents_json = COALESCE($15::jsonb, verification_documents_json),
               updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [
            pgVendorId,
            input.businessName,
            input.registrationNumber,
            input.taxId !== undefined ? input.taxId : null,
            input.contactEmail || '',
            input.contactPhone,
            input.city,
            input.businessAddress !== undefined ? input.businessAddress : null,
            country.code,
            currency,
            JSON.stringify(supportedCountries),
            typeof input.crossBorderEnabled === 'boolean' ? input.crossBorderEnabled : null,
            input.productCategoryIds !== undefined ? JSON.stringify(input.productCategoryIds) : null,
            input.logoUrl !== undefined ? input.logoUrl : null,
            input.verificationDocuments !== undefined ? JSON.stringify(input.verificationDocuments) : null,
          ],
        );
        vendor = mapPgVendorRow(upd.rows[0], input.ownerUserId);
      }

      const sExist = await client.query(`SELECT * FROM stores WHERE vendor_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgVendorId]);
      let store: Store;
      const storeApproved = canonicalizeVerificationStatus(vendor.verificationStatus) === 'verified';
      if (!sExist.rowCount) {
        const extId = `str-${Date.now()}`;
        const slug = `${input.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
        const ins = await client.query(
          `INSERT INTO stores (
             external_id, vendor_id, name, slug, description, website_url, logo_url,
             location_label, business_address, contact_email, contact_phone, country_code,
             default_currency, delivery_destinations, product_categories_json, is_active, is_approved
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, TRUE, $16) RETURNING *`,
          [
            extId,
            pgVendorId,
            input.storeName,
            slug,
            input.description,
            input.websiteUrl,
            input.logoUrl || vendor.logoUrl || null,
            `${input.city}, ${country.code}`,
            input.businessAddress || vendor.businessAddress || '',
            input.contactEmail || vendor.contactEmail,
            input.contactPhone || vendor.contactPhone,
            country.code,
            currency,
            JSON.stringify(deliveryDestinations),
            JSON.stringify(productCategoryIds),
            storeApproved,
          ],
        );
        store = mapPgStoreRow(ins.rows[0], vendor.id);
      } else {
        const cur = sExist.rows[0];
        const upd = await client.query(
          `UPDATE stores
           SET name = $2, description = $3, website_url = $4, logo_url = COALESCE($5, logo_url),
               location_label = $6, business_address = COALESCE($7, business_address),
               contact_email = COALESCE(NULLIF($8, ''), contact_email),
               contact_phone = COALESCE(NULLIF($9, ''), contact_phone),
               country_code = $10, default_currency = $11, delivery_destinations = $12::jsonb,
               product_categories_json = COALESCE($13::jsonb, product_categories_json), updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [
            cur.id,
            input.storeName,
            input.description,
            input.websiteUrl,
            input.logoUrl !== undefined ? input.logoUrl : null,
            `${input.city}, ${country.code}`,
            input.businessAddress !== undefined ? input.businessAddress : null,
            input.contactEmail || '',
            input.contactPhone || '',
            country.code,
            currency,
            JSON.stringify(deliveryDestinations),
            input.productCategoryIds !== undefined ? JSON.stringify(input.productCategoryIds) : null,
          ],
        );
        store = mapPgStoreRow(upd.rows[0], vendor.id);
      }

      return { vendor, store };
    });
  }

  async createVendorProduct(input: Parameters<MarketHubRepository['createVendorProduct']>[0]) {
    return withTransaction(async (client) => {
      const currencies = await this.getCurrenciesTx(client);
      const products = await this.getProductsTx(false, client);
      const uRes = await client.query<{ id: number }>(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [input.ownerUserId]);
      const pgUserId = uRes.rows[0]?.id;

      const vRes = pgUserId
        ? await client.query(`SELECT v.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, s.id AS store_pg_id, COALESCE(s.external_id, s.id::text) AS store_ext_id, s.name AS store_name, s.location_label, s.delivery_destinations AS store_delivery FROM vendors v LEFT JOIN stores s ON s.vendor_id = v.id WHERE v.owner_user_id = $1 LIMIT 1`, [pgUserId])
        : null;
      const vRow = vRes?.rows[0];

      let publishLiveImmediately = true;
      let maxVariants = 10;
      if (vRow) {
        const policy = canVendorPublishProducts(vRow.verification_status);
        if (!policy.allowed) throw new Error(`FORBIDDEN: ${policy.reason}`);
        publishLiveImmediately = policy.publishLiveImmediately;

        const planRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1 LIMIT 1`, [vRow.subscription_plan_id || 'plan-free-trial']);
        const plan = planRes.rows[0] ? mapPgPlanRow(planRes.rows[0]) : null;
        if (plan) {
          maxVariants = plan.maxVariantsPerProduct ?? 10;
          const cntRes = await client.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM product_listings WHERE (seller_id = $1 OR store_id = $2) AND deleted_at IS NULL`,
            [vRow.id, vRow.store_pg_id ?? -1],
          );
          if ((cntRes.rows[0]?.cnt ?? 0) >= plan.maxListings) {
            throw new Error(`PLAN_LIMIT: Your ${plan.name} plan allows up to ${plan.maxListings} products.`);
          }
        }
      }

      const sanitizedVariants = sanitizeProductVariants(input.variants, maxVariants);
      const catRes = await client.query<{ id: number }>(`SELECT id FROM product_categories WHERE external_id = $1 OR id::text = $1 OR slug = $1 LIMIT 1`, [input.categoryId]);
      const pgCatId = catRes.rows[0]?.id ?? (await client.query<{ id: number }>(`SELECT id FROM product_categories LIMIT 1`)).rows[0].id;

      const mktRes = await client.query<{ id: number }>(`SELECT id FROM marketplaces WHERE slug = 'kigali-vendor-portal' LIMIT 1`);
      const pgMktId = mktRes.rows[0]?.id ?? null;

      let bestUncertain: { product: Product; score: ReturnType<typeof computeProductMatchScore> } | null = null;
      let product = products.find((p) => {
        const m = computeProductMatchScore(p.name, input.name);
        if (m.compatible && !m.shouldGroup && m.needsHumanReview && !bestUncertain) bestUncertain = { product: p, score: m };
        return m.compatible && m.shouldGroup;
      });

      const now = new Date().toISOString();
      let pgProdId: number;
      if (!product) {
        const prodExtId = `prd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
        const brand = normalizeBrandName(input.brand, input.name) || input.brand;
        const specs: Record<string, string> = { Brand: brand, Condition: input.condition };
        if (input.color) specs.Color = input.color;
        if (input.sizeLabel) specs.Size = input.sizeLabel;
        if (input.packaging) specs.Packaging = input.packaging;
        const insP = await client.query<{ id: number }>(
          `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, search_count, view_count, is_approved)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 1, 1, TRUE) RETURNING id`,
          [prodExtId, slug, input.name, brand, input.modelCode || 'VENDOR-SKU', input.name.toLowerCase(), pgCatId, input.description, JSON.stringify(specs)],
        );
        pgProdId = insP.rows[0].id;
        if (input.imageUrl) {
          await client.query(
            `INSERT INTO product_images (product_id, image_url, is_primary, sort_order) VALUES ($1, $2, TRUE, 0)`,
            [pgProdId, input.imageUrl],
          );
        }
        product = {
          id: prodExtId,
          canonicalSlug: slug,
          name: input.name,
          brand,
          modelCode: input.modelCode || 'VENDOR-SKU',
          gtin: input.gtin,
          color: input.color,
          sizeLabel: input.sizeLabel,
          packaging: input.packaging,
          normalizedSpecsKey: input.name.toLowerCase(),
          categoryId: input.categoryId,
          description: input.description,
          images: input.imageUrl ? [input.imageUrl] : [],
          specs,
          searchCount: 1,
          viewCount: 1,
          isApproved: true,
          createdAt: now,
          updatedAt: now,
        };
      } else {
        const pLookup = await client.query<{ id: number }>(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [product.id]);
        pgProdId = pLookup.rows[0].id;
      }

      const lstExtId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const availability: AvailabilityStatus = input.stockQuantity > 0 ? (input.stockQuantity <= 3 ? 'low_stock' : 'in_stock') : 'out_of_stock';
      const sellerName = String(vRow?.store_name || vRow?.business_name || input.ownerEmail);
      const sellerLocation = String(vRow?.location_label || 'Kigali, Rwanda');
      const countryCode = (vRow?.country_code || 'RW') as CountryCode;
      const purchaseChannel = vRow?.internal_checkout_enabled ? 'internal_checkout' : 'external_seller';
      const availableCountries =
        input.availableCountries && input.availableCountries.length
          ? input.availableCountries
          : Array.isArray(vRow?.supported_countries) && vRow.supported_countries.length
            ? (vRow.supported_countries as CountryCode[])
            : [countryCode];
      const deliveryDestinations =
        input.deliveryDestinations && input.deliveryDestinations.length
          ? input.deliveryDestinations
          : Array.isArray(vRow?.store_delivery)
            ? (vRow.store_delivery as string[])
            : [sellerLocation];
      const listingType: ListingType = input.listingType ?? (availableCountries.length > 1 ? 'cross_border' : 'local_stock');

      const insL = await client.query<{ id: number }>(
        `INSERT INTO product_listings (
           external_id, product_id, marketplace_id, store_id, seller_id, seller_country_code,
           available_countries, delivery_destinations, listing_type, seller_name, seller_location,
           country_code, raw_title, product_url, image_url, gtin, model_number, color, size_label,
           packaging, variants_json, condition, availability, stock_quantity, current_price,
           currency_code, data_provenance, purchase_channel, is_approved, last_verified_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $6, $12, $13, $14, $15, $16, $17, $18, $19, $20::jsonb, $21, $22, $23, $24, $25, 'verified_vendor', $26, $27, NOW()) RETURNING id`,
        [
          lstExtId,
          pgProdId,
          pgMktId,
          vRow?.store_pg_id ?? null,
          vRow?.id ?? null,
          countryCode,
          JSON.stringify(availableCountries),
          JSON.stringify(deliveryDestinations),
          listingType,
          sellerName,
          sellerLocation,
          input.name,
          input.productUrl,
          input.imageUrl || null,
          input.gtin || null,
          input.modelCode || null,
          input.color || null,
          input.sizeLabel || null,
          input.packaging || null,
          JSON.stringify(sanitizedVariants),
          input.condition,
          availability,
          Math.max(0, Math.floor(input.stockQuantity)),
          input.price,
          input.currencyCode,
          purchaseChannel,
          publishLiveImmediately,
        ],
      );
      const pgListingId = insL.rows[0].id;

      await client.query(
        `INSERT INTO price_history (external_id, listing_id, product_id, country_code, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_after)
         VALUES ($1, $2, $3, $4, NULL, $5, $5, $6, $6, 'RWF', $7, $8, $9)`,
        [`ph-${Date.now()}`, pgListingId, pgProdId, countryCode, input.price, input.currencyCode, convertCurrency(input.price, input.currencyCode, 'RWF', currencies), `${sellerName} (Vendor Portal)`, availability],
      );

      let matchQueued = false;
      if (bestUncertain) {
        const rev = bestUncertain as { product: Product; score: ReturnType<typeof computeProductMatchScore> };
        const pCand = await client.query<{ id: number }>(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [rev.product.id]);
        if (pCand.rowCount) {
          await client.query(
            `INSERT INTO product_matches (external_id, canonical_product_id, listing_id, candidate_title, confidence_score, image_similarity, match_method, status, rationale)
             VALUES ($1, $2, $3, $4, $5, $6, 'deterministic_spec', 'pending_review', $7) ON CONFLICT DO NOTHING`,
            [`mat-${Date.now()}`, pCand.rows[0].id, pgListingId, input.name, rev.score.confidence, rev.score.imageSimilarity, `Moderate confidence (${Math.round(rev.score.confidence * 100)}%) vs "${rev.product.name}".`],
          );
          matchQueued = true;
        }
      }

      const listing: ProductListing = {
        id: lstExtId,
        productId: product.id,
        sellerId: vRow?.vendor_ext_id ? String(vRow.vendor_ext_id) : undefined,
        marketplaceId: 'con-vendor-portal',
        storeId: vRow?.store_ext_id ? String(vRow.store_ext_id) : undefined,
        sellerName,
        sellerLocation,
        countryCode,
        sellerCountryCode: countryCode,
        availableCountries,
        deliveryDestinations,
        listingType,
        rawTitle: input.name,
        productUrl: input.productUrl,
        imageUrl: input.imageUrl,
        gtin: input.gtin,
        modelNumber: input.modelCode,
        color: input.color,
        sizeLabel: input.sizeLabel,
        packaging: input.packaging,
        variants: sanitizedVariants,
        condition: input.condition,
        availability,
        stockQuantity: Math.max(0, Math.floor(input.stockQuantity)),
        currentPrice: input.price,
        originalPrice: null,
        currencyCode: input.currencyCode,
        dataProvenance: 'verified_vendor',
        purchaseChannel,
        isSponsored: false,
        isApproved: publishLiveImmediately,
        clickCount: 0,
        searchAppearances: 0,
        lastVerifiedAt: now,
        lastScannedAt: now,
        createdAt: now,
      };
      return { product, listing, matchQueued };
    });
  }

  async importVendorCsv(input: { ownerUserId: string; ownerEmail: string; csvText: string }) {
    const parsed = parseCsvListings(input.csvText);
    if (parsed.rows.length === 0) throw new Error(parsed.errors[0] || 'No valid rows found in CSV.');

    const existingListings = await this.getListingsTx(false);
    let importedCount = 0;
    let duplicatesSkipped = 0;
    const errors = [...parsed.errors];

    for (const row of parsed.rows) {
      const dup = detectDuplicateListing(
        { marketplaceId: 'con-vendor-portal', productUrl: row.productUrl, sellerName: input.ownerEmail, rawTitle: row.title },
        existingListings,
      );
      if (dup) {
        duplicatesSkipped += 1;
        continue;
      }
      try {
        await this.createVendorProduct({
          ownerUserId: input.ownerUserId,
          ownerEmail: input.ownerEmail,
          name: row.title,
          brand: row.brand,
          categoryId: row.categorySlug,
          description: row.description,
          price: row.price,
          currencyCode: row.currencyCode,
          condition: row.condition,
          stockQuantity: row.stockQuantity,
          productUrl: row.productUrl,
          listingType: row.listingType,
          availableCountries: row.availableCountries,
          deliveryDestinations: row.deliveryDestinations,
        });
        importedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Row import error';
        if (msg.startsWith('PLAN_LIMIT:')) {
          errors.push(msg.replace(/^PLAN_LIMIT:\s*/, ''));
          break;
        }
        throw err;
      }
    }
    return { importedCount, duplicatesSkipped, errors };
  }

  async updateVendorListing(input: Parameters<MarketHubRepository['updateVendorListing']>[0]): Promise<ProductListing> {
    return withTransaction(async (client) => {
      const currencies = await this.getCurrenciesTx(client);
      const lRes = await client.query(
        `SELECT l.*, COALESCE(l.external_id, l.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id,
                s.vendor_id, v.owner_user_id, v.verification_status, COALESCE(u.external_id, u.id::text) AS owner_ext_id
         FROM product_listings l
         JOIN products p ON p.id = l.product_id
         LEFT JOIN stores s ON s.id = l.store_id
         LEFT JOIN vendors v ON v.id = COALESCE(l.seller_id, s.vendor_id)
         LEFT JOIN users u ON u.id = v.owner_user_id
         WHERE (l.external_id = $1 OR l.id::text = $1) AND l.deleted_at IS NULL FOR UPDATE OF l`,
        [input.listingId],
      );
      if (!lRes.rowCount) throw new Error('Listing not found.');
      const l = lRes.rows[0];
      if (!input.isAdmin) {
        if (String(l.owner_ext_id) !== input.actorUserId && String(l.owner_user_id) !== input.actorUserId) {
          throw new Error('FORBIDDEN: You can only modify your own store listings.');
        }
        if (l.verification_status) {
          const policy = canVendorPublishProducts(l.verification_status);
          if (!policy.allowed) throw new Error(`FORBIDDEN: ${policy.reason}`);
        }
      }

      const prevPrice = Number(l.current_price);
      const prevAvail = l.availability as AvailabilityStatus;
      let nextQty = l.stock_quantity !== null ? Number(l.stock_quantity) : 10;
      let nextAvail = prevAvail;
      if (input.stockQuantity !== undefined) {
        nextQty = Math.max(0, Math.floor(input.stockQuantity));
        nextAvail = nextQty === 0 ? 'out_of_stock' : nextQty <= 3 ? 'low_stock' : 'in_stock';
      }

      const priceChanged = input.currentPrice !== undefined && input.currentPrice !== prevPrice;
      const nextPrice = input.currentPrice ?? prevPrice;
      const sanitizedVariants = input.variants !== undefined ? sanitizeProductVariants(input.variants, 20) : null;

      await client.query(
        `UPDATE product_listings
         SET current_price = $2,
             original_price = CASE WHEN $3 THEN current_price ELSE original_price END,
             stock_quantity = $4,
             availability = $5,
             image_url = COALESCE($6, image_url),
             variants_json = COALESCE($7::jsonb, variants_json),
             last_scanned_at = NOW(),
             last_verified_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [
          l.id,
          nextPrice,
          priceChanged,
          nextQty,
          nextAvail,
          input.imageUrl !== undefined ? input.imageUrl : null,
          sanitizedVariants !== null ? JSON.stringify(sanitizedVariants) : null,
        ],
      );

      if (priceChanged || nextAvail !== prevAvail) {
        await client.query(
          `INSERT INTO price_history (external_id, listing_id, product_id, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_before, availability_after)
           VALUES ($1, $2, $3, $4, $5, $5, $6, $6, 'RWF', $7, $8, $9, $10)`,
          [`ph-${Date.now()}`, l.id, l.product_id, prevPrice, nextPrice, l.currency_code, convertCurrency(nextPrice, l.currency_code as CurrencyCode, 'RWF', currencies), `${l.seller_name} (Vendor Update)`, prevAvail, nextAvail],
        );
      }

      const updatedList = (await this.getListingsTx(false, client)).find((item) => item.id === String(l.ext_id));
      return updatedList!;
    });
  }

  async listVendorIntegrations(ownerUserId: string, isAdmin = false): Promise<VendorIntegration[]> {
    const res = isAdmin
      ? await pgQuery(
          `SELECT vi.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, COALESCE(s.external_id, s.id::text) AS store_ext_id
           FROM vendor_integrations vi
           JOIN vendors v ON v.id = vi.vendor_id
           JOIN stores s ON s.id = vi.store_id
           ORDER BY vi.created_at DESC`,
        )
      : await pgQuery(
          `SELECT vi.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, COALESCE(s.external_id, s.id::text) AS store_ext_id
           FROM vendor_integrations vi
           JOIN vendors v ON v.id = vi.vendor_id
           JOIN stores s ON s.id = vi.store_id
           JOIN users u ON u.id = v.owner_user_id
           WHERE u.external_id = $1 OR u.id::text = $1
           ORDER BY vi.created_at DESC`,
          [ownerUserId],
        );
    return res.rows.map((r) => ({
      id: String(r.external_id || r.id),
      vendorId: String(r.vendor_ext_id),
      storeId: String(r.store_ext_id),
      platform: r.platform,
      label: String(r.label),
      endpointUrl: String(r.endpoint_url),
      authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : undefined,
      syncFrequencyMinutes: Number(r.sync_frequency_minutes ?? 720),
      isEnabled: Boolean(r.is_enabled),
      lastSyncAt: r.last_sync_at ? iso(r.last_sync_at) : null,
      lastStatus: r.last_status,
      lastError: r.last_error ? String(r.last_error) : null,
      importedCount: Number(r.imported_count ?? 0),
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    }));
  }

  async upsertVendorIntegration(
    input: Parameters<MarketHubRepository['upsertVendorIntegration']>[0],
  ): Promise<VendorIntegration> {
    return withTransaction(async (client) => {
      const vRes = await client.query(
        `SELECT v.*, s.id AS store_pg_id, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, COALESCE(s.external_id, s.id::text) AS store_ext_id
         FROM vendors v
         JOIN users u ON u.id = v.owner_user_id
         JOIN stores s ON s.vendor_id = v.id
         WHERE (u.external_id = $1 OR u.id::text = $1) AND v.deleted_at IS NULL LIMIT 1`,
        [input.ownerUserId],
      );
      if (!vRes.rowCount) throw new Error('Register your merchant profile before connecting a store feed.');
      const vRow = vRes.rows[0];
      const policy = canVendorPublishProducts(vRow.verification_status);
      if (!policy.allowed) throw new Error(`FORBIDDEN: ${policy.reason}`);

      const normalizedUrl = normalizeMerchantIntegrationUrl(input.platform, input.endpointUrl);
      const freq = Math.max(30, Math.min(10080, Number(input.syncFrequencyMinutes ?? 720)));

      if (input.id) {
        const upd = await client.query(
          `UPDATE vendor_integrations
           SET platform = $2, label = $3, endpoint_url = $4, auth_header_env = $5, sync_frequency_minutes = $6, is_enabled = COALESCE($7, is_enabled), updated_at = NOW()
           WHERE (external_id = $1 OR id::text = $1) AND vendor_id = $8 RETURNING *`,
          [input.id, input.platform, input.label.trim().slice(0, 120), normalizedUrl, input.authHeaderEnv?.trim() || null, freq, input.isEnabled ?? null, vRow.id],
        );
        if (upd.rowCount) {
          const r = upd.rows[0];
          return {
            id: String(r.external_id || r.id),
            vendorId: String(vRow.vendor_ext_id),
            storeId: String(vRow.store_ext_id),
            platform: r.platform,
            label: String(r.label),
            endpointUrl: String(r.endpoint_url),
            authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : undefined,
            syncFrequencyMinutes: Number(r.sync_frequency_minutes),
            isEnabled: Boolean(r.is_enabled),
            lastSyncAt: r.last_sync_at ? iso(r.last_sync_at) : null,
            lastStatus: r.last_status,
            lastError: r.last_error ? String(r.last_error) : null,
            importedCount: Number(r.imported_count ?? 0),
            createdAt: iso(r.created_at),
            updatedAt: iso(r.updated_at),
          };
        }
      }

      const extId = `vint-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const ins = await client.query(
        `INSERT INTO vendor_integrations (external_id, vendor_id, store_id, platform, label, endpoint_url, auth_header_env, sync_frequency_minutes, is_enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [extId, vRow.id, vRow.store_pg_id, input.platform, input.label.trim().slice(0, 120), normalizedUrl, input.authHeaderEnv?.trim() || null, freq, input.isEnabled ?? true],
      );
      const r = ins.rows[0];
      await this.insertAuditTx(client, input.ownerEmail, 'UPSERT_VENDOR_INTEGRATION', 'vendor_integration', extId, `Configured ${input.platform} feed.`);
      return {
        id: extId,
        vendorId: String(vRow.vendor_ext_id),
        storeId: String(vRow.store_ext_id),
        platform: r.platform,
        label: String(r.label),
        endpointUrl: String(r.endpoint_url),
        authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : undefined,
        syncFrequencyMinutes: Number(r.sync_frequency_minutes),
        isEnabled: Boolean(r.is_enabled),
        lastSyncAt: null,
        lastStatus: 'never_synced',
        lastError: null,
        importedCount: 0,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      };
    });
  }

  async deleteVendorIntegration(integrationId: string, actorUserId: string, isAdmin: boolean): Promise<boolean> {
    return withTransaction(async (client) => {
      const res = isAdmin
        ? await client.query(`DELETE FROM vendor_integrations WHERE external_id = $1 OR id::text = $1`, [integrationId])
        : await client.query(
            `DELETE FROM vendor_integrations vi USING vendors v, users u
             WHERE vi.vendor_id = v.id AND v.owner_user_id = u.id
               AND (vi.external_id = $1 OR vi.id::text = $1)
               AND (u.external_id = $2 OR u.id::text = $2)`,
            [integrationId, actorUserId],
          );
      return Boolean(res.rowCount);
    });
  }

  async recordVendorIntegrationSync(input: Parameters<MarketHubRepository['recordVendorIntegrationSync']>[0]) {
    const existingList = await this.listVendorIntegrations(input.ownerUserId, Boolean(input.isAdmin));
    const integration = existingList.find((i) => i.id === input.integrationId);
    if (!integration) throw new Error('Store integration not found.');

    if (input.errorMessage) {
      await pgQuery(
        `UPDATE vendor_integrations SET last_sync_at = NOW(), last_status = 'error', last_error = $2, updated_at = NOW() WHERE external_id = $1 OR id::text = $1`,
        [integration.id, input.errorMessage],
      );
      return {
        integration: { ...integration, lastStatus: 'error' as const, lastError: input.errorMessage, lastSyncAt: new Date().toISOString() },
        importedCount: 0,
        duplicatesSkipped: 0,
        errors: [input.errorMessage],
      };
    }

    const existingListings = await this.getListingsTx(false);
    let importedCount = 0;
    let duplicatesSkipped = 0;
    const errors: string[] = [];

    for (const item of input.items) {
      const dup = detectDuplicateListing(
        { marketplaceId: `vendor-${integration.platform}`, productUrl: item.productUrl, sellerName: input.ownerEmail, rawTitle: item.title },
        existingListings,
      );
      if (dup) {
        duplicatesSkipped += 1;
        continue;
      }
      try {
        await this.createVendorProduct({
          ownerUserId: input.ownerUserId,
          ownerEmail: input.ownerEmail,
          name: item.title,
          brand: item.brand,
          categoryId: item.categorySlug,
          description: item.description,
          price: item.price,
          currencyCode: item.currency,
          condition: item.condition,
          stockQuantity: item.stockQuantity,
          productUrl: item.productUrl,
          imageUrl: item.imageUrl,
          variants: item.variants,
          listingType: 'authorized_feed',
        });
        importedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Feed sync item failed';
        errors.push(msg.replace(/^PLAN_LIMIT:\s*/, ''));
        if (msg.startsWith('PLAN_LIMIT:')) break;
      }
    }

    await pgQuery(
      `UPDATE vendor_integrations SET last_sync_at = NOW(), last_status = 'ok', last_error = $2, imported_count = imported_count + $3, updated_at = NOW() WHERE external_id = $1 OR id::text = $1`,
      [integration.id, errors[0] ?? null, importedCount],
    );

    const refreshed = (await this.listVendorIntegrations(input.ownerUserId, Boolean(input.isAdmin))).find((i) => i.id === integration.id) ?? integration;
    return { integration: refreshed, importedCount, duplicatesSkipped, errors };
  }

  async updateVendorSubscriptionPlan(ownerUserId: string, planId: string): Promise<Vendor> {
    return withTransaction(async (client) => {
      const pRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1 AND COALESCE(is_active, TRUE) = TRUE LIMIT 1`, [planId]);
      if (!pRes.rowCount) throw new Error('Subscription plan not found or inactive.');
      const plan = mapPgPlanRow(pRes.rows[0]);
      const nextStatus = plan.tier === 'free_trial' ? 'trial' : 'active';

      const upd = await client.query(
        `UPDATE vendors v
         SET subscription_plan_id = $2, subscription_status = $3, updated_at = NOW()
         FROM users u
         WHERE v.owner_user_id = u.id AND (u.external_id = $1 OR u.id::text = $1) AND v.deleted_at IS NULL
         RETURNING v.*`,
        [ownerUserId, plan.id, nextStatus],
      );
      if (!upd.rowCount) throw new Error('Register your business profile before selecting a subscription plan.');
      return mapPgVendorRow(upd.rows[0], ownerUserId);
    });
  }

  async getVendorAnalytics(ownerUserId: string): Promise<VendorAnalyticsReport | null> {
    const profile = await this.getUserProfileData(ownerUserId);
    if (!profile?.vendor) return null;
    const [products, allListings, currencies, plansRes] = await Promise.all([
      this.getProductsTx(false),
      this.getListingsTx(false),
      this.getCurrenciesTx(),
      pgQuery(`SELECT * FROM subscription_plans WHERE id = $1 LIMIT 1`, [profile.vendor.subscriptionPlanId]),
    ]);
    const plan = plansRes.rows[0] ? mapPgPlanRow(plansRes.rows[0]) : null;
    return buildVendorAnalyticsReport({
      vendor: profile.vendor,
      store: profile.store,
      plan,
      products,
      allListings,
      currencies,
    });
  }

  async recordListingClick(listingId: string): Promise<boolean> {
    const res = await pgQuery(
      `UPDATE product_listings SET click_count = COALESCE(click_count, 0) + 1 WHERE external_id = $1 OR id::text = $1`,
      [listingId],
    );
    return Boolean(res.rowCount);
  }

  async listConnectors() {
    return this.getConnectorsTx();
  }

  async getConnector(connectorId: string) {
    const all = await this.getConnectorsTx();
    return all.find((c) => c.id === connectorId || c.slug === connectorId) ?? null;
  }

  async createConnector(input: Parameters<MarketHubRepository['createConnector']>[0]): Promise<MarketplaceConnector> {
    return withTransaction(async (client) => {
      const extId = `con-${Date.now()}`;
      const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
      const isPortal = input.accessMode === 'vendor_portal';
      const status = isPortal ? 'active' : input.endpointUrl ? 'paused' : 'unavailable';
      const statusNote = isPortal
        ? 'Direct merchant portal active.'
        : input.endpointUrl
          ? 'Configured by administrator. Test with authorised data before enabling.'
          : 'Awaiting written authorisation and feed/API endpoint.';
      const mRes = await client.query<{ id: number }>(
        `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) RETURNING id`,
        [slug, input.name, input.baseUrl, input.countryCode, input.accessMode, status, statusNote],
      );
      await client.query(
        `INSERT INTO marketplace_connectors (
           external_id, marketplace_id, connector_key, endpoint_url, scan_interval_minutes,
           max_products_per_scan, max_requests_per_minute, auto_retry, max_retries, retry_backoff_seconds,
           is_enabled, is_demo_source, last_health_status, auth_config_json, extraction_config_json,
           compliance_json, last_test_passed
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17)`,
        [
          extId,
          mRes.rows[0].id,
          slug,
          input.endpointUrl,
          input.scanIntervalMinutes ?? 1440,
          input.maxProductsPerScan ?? 100,
          input.maxRequestsPerMinute ?? 10,
          input.autoRetry ?? true,
          input.maxRetries ?? 3,
          input.retryBackoffSeconds ?? 15,
          isPortal,
          Boolean(input.isDemoSource),
          status,
          JSON.stringify(input.authConfig ?? { type: 'none' }),
          JSON.stringify(input.extractionConfig ?? { format: 'json_feed' }),
          input.compliance ? JSON.stringify(input.compliance) : null,
          isPortal,
        ],
      );
      await this.insertAuditTx(client, input.actorEmail, 'ADD_CONNECTOR', 'connector', extId, `Added marketplace connector "${input.name}".`);
      const created = (await this.getConnectorsTx(client)).find((c) => c.id === extId);
      return created!;
    });
  }

  async updateConnector(connectorId: string, actorEmail: string, patch: Parameters<MarketHubRepository['updateConnector']>[2]) {
    return withTransaction(async (client) => {
      const cRes = await client.query(
        `SELECT mc.*, m.slug, m.id AS mkt_id FROM marketplace_connectors mc JOIN marketplaces m ON m.id = mc.marketplace_id WHERE mc.external_id = $1 OR mc.id::text = $1`,
        [connectorId],
      );
      if (!cRes.rowCount) return null;
      const cur = cRes.rows[0];
      const nextEndpoint = patch.endpointUrl !== undefined && cur.slug !== 'rwanda-partner-feed' ? patch.endpointUrl : cur.endpoint_url;
      const nextCompliance = patch.compliance
        ? { ...(cur.compliance_json || {}), ...patch.compliance, lastReviewedAt: new Date().toISOString() }
        : null;
      await client.query(
        `UPDATE marketplace_connectors
         SET endpoint_url = $2,
             is_enabled = COALESCE($3, is_enabled),
             last_health_status = COALESCE($4, last_health_status),
             scan_interval_minutes = COALESCE($5, scan_interval_minutes),
             max_products_per_scan = COALESCE($6, max_products_per_scan),
             max_requests_per_minute = COALESCE($7, max_requests_per_minute),
             auto_retry = COALESCE($8, auto_retry),
             max_retries = COALESCE($9, max_retries),
             retry_backoff_seconds = COALESCE($10, retry_backoff_seconds),
             is_demo_source = COALESCE($11, is_demo_source),
             auth_config_json = COALESCE($12::jsonb, auth_config_json),
             extraction_config_json = COALESCE($13::jsonb, extraction_config_json),
             compliance_json = COALESCE($14::jsonb, compliance_json),
             last_tested_at = COALESCE($15, last_tested_at),
             last_test_passed = COALESCE($16, last_test_passed),
             last_error = CASE WHEN $17::boolean THEN $18 ELSE last_error END,
             updated_at = NOW()
         WHERE id = $1`,
        [
          cur.id,
          nextEndpoint,
          patch.isEnabled ?? null,
          patch.status ?? null,
          patch.scanIntervalMinutes ?? null,
          patch.maxProductsPerScan ?? null,
          patch.maxRequestsPerMinute ?? null,
          patch.autoRetry ?? null,
          patch.maxRetries ?? null,
          patch.retryBackoffSeconds ?? null,
          patch.isDemoSource ?? null,
          patch.authConfig ? JSON.stringify(patch.authConfig) : null,
          patch.extractionConfig ? JSON.stringify(patch.extractionConfig) : null,
          nextCompliance ? JSON.stringify(nextCompliance) : null,
          patch.lastTestedAt ?? null,
          patch.lastTestPassed ?? null,
          patch.lastError !== undefined,
          patch.lastError ?? null,
        ],
      );
      if (patch.statusNote !== undefined || patch.status !== undefined) {
        await client.query(
          `UPDATE marketplaces SET status = COALESCE($2, status), status_note = COALESCE($3, status_note), updated_at = NOW() WHERE id = $1`,
          [cur.mkt_id, patch.status ?? null, patch.statusNote ?? null],
        );
      }
      if (!actorEmail.startsWith('system:')) {
        await this.insertAuditTx(client, actorEmail, 'UPDATE_CONNECTOR', 'connector', connectorId, `Updated connector configuration.`);
      }
      return (await this.getConnectorsTx(client)).find((c) => c.id === connectorId) ?? null;
    });
  }

  private async getScanJobsTx(limit = 60, client?: PoolClient): Promise<ScanJob[]> {
    const sql = `
      SELECT sj.*, COALESCE(sj.external_id, sj.id::text) AS ext_id,
             COALESCE(mc.external_id, mc.id::text) AS con_ext_id, m.name AS connector_name
      FROM scan_jobs sj
      JOIN marketplace_connectors mc ON mc.id = sj.connector_id
      JOIN marketplaces m ON m.id = mc.marketplace_id
      ORDER BY sj.started_at DESC LIMIT $1
    `;
    const res = client ? await client.query(sql, [limit]) : await pgQuery(sql, [limit]);
    const jobIds = res.rows.map((r) => Number(r.id));
    const logsMap = new Map<number, ScanLogEntry[]>();
    if (jobIds.length > 0) {
      const lRes = client
        ? await client.query(`SELECT * FROM scan_logs WHERE scan_job_id = ANY($1::int[]) ORDER BY created_at ASC`, [jobIds])
        : await pgQuery(`SELECT * FROM scan_logs WHERE scan_job_id = ANY($1::int[]) ORDER BY created_at ASC`, [jobIds]);
      for (const lr of lRes.rows) {
        const list = logsMap.get(Number(lr.scan_job_id)) ?? [];
        list.push({
          id: String(lr.id),
          scanJobId: String(lr.scan_job_id),
          level: lr.level,
          message: String(lr.message),
          createdAt: iso(lr.created_at),
        });
        logsMap.set(Number(lr.scan_job_id), list);
      }
    }
    return res.rows.map((r) => ({
      id: String(r.ext_id),
      connectorId: String(r.con_ext_id),
      connectorName: String(r.connector_name),
      status: r.status,
      triggerSource: r.trigger_source || 'manual',
      attemptCount: Number(r.attempt_count ?? 1),
      maxAttempts: Number(r.max_attempts ?? 3),
      nextRetryAt: r.next_retry_at ? iso(r.next_retry_at) : null,
      timeoutMs: Number(r.timeout_ms ?? 15000),
      cancelRequested: Boolean(r.cancel_requested),
      productsDiscovered: Number(r.products_discovered),
      productsUpdated: Number(r.products_updated),
      priceChangesDetected: Number(r.price_changes_detected),
      stockChangesDetected: Number(r.stock_changes_detected ?? 0),
      duplicatesSkipped: Number(r.duplicates_skipped ?? 0),
      unavailableMarked: Number(r.unavailable_marked),
      startedAt: iso(r.started_at),
      finishedAt: r.finished_at ? iso(r.finished_at) : null,
      logs: logsMap.get(Number(r.id)) ?? [],
    }));
  }

  async createScanJob(input: Parameters<MarketHubRepository['createScanJob']>[0]): Promise<ScanJob> {
    const extId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const cRes = await pgQuery<{ id: number }>(`SELECT id FROM marketplace_connectors WHERE external_id = $1 OR id::text = $1`, [input.connectorId]);
    if (!cRes.rowCount) throw new Error('Marketplace connector not found.');
    const pgConnId = cRes.rows[0].id;
    const now = new Date().toISOString();
    await pgQuery(
      `INSERT INTO scan_jobs (external_id, connector_id, status, trigger_source, attempt_count, max_attempts, timeout_ms, cancel_requested, started_at)
       VALUES ($1, $2, 'queued', $3, 0, $4, $5, FALSE, $6)`,
      [extId, pgConnId, input.triggerSource, input.maxAttempts, input.timeoutMs, now],
    );
    return (await this.getScanJob(extId))!;
  }

  async getScanJob(jobId: string) {
    const all = await this.getScanJobsTx(100);
    return all.find((j) => j.id === jobId) ?? null;
  }

  async listDueScanJobs() {
    const all = await this.getScanJobsTx(100);
    const now = Date.now();
    return all.filter((j) => j.status === 'queued' && (!j.nextRetryAt || new Date(j.nextRetryAt).getTime() <= now));
  }

  async claimQueuedScanJob(jobId: string): Promise<ScanJob | null> {
    return withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE scan_jobs SET status = 'running', attempt_count = attempt_count + 1, started_at = NOW()
         WHERE (external_id = $1 OR id::text = $1) AND status = 'queued' RETURNING id`,
        [jobId],
      );
      if (!res.rowCount) return null;
      return (await this.getScanJobsTx(100, client)).find((j) => j.id === jobId) ?? null;
    });
  }

  async requestCancelScanJob(jobId: string, actorEmail: string): Promise<ScanJob | null> {
    return withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE scan_jobs SET cancel_requested = TRUE,
                status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
                finished_at = CASE WHEN status = 'queued' THEN NOW() ELSE finished_at END
         WHERE external_id = $1 OR id::text = $1 RETURNING id`,
        [jobId],
      );
      if (!res.rowCount) return null;
      await this.insertAuditTx(client, actorEmail, 'CANCEL_SCAN_JOB', 'scan_job', jobId, `Requested cancellation for job ${jobId}.`);
      return (await this.getScanJobsTx(100, client)).find((j) => j.id === jobId) ?? null;
    });
  }

  async saveScanJobOutcome(input: Parameters<MarketHubRepository['saveScanJobOutcome']>[0]): Promise<ScanJob> {
    return withTransaction(async (client) => {
      const jRes = await client.query<{ id: number; connector_id: number }>(
        `UPDATE scan_jobs
         SET status = $2, attempt_count = $3, next_retry_at = $4,
             products_discovered = $5, products_updated = $6, price_changes_detected = $7,
             stock_changes_detected = $8, duplicates_skipped = $9, unavailable_marked = $10,
             finished_at = $11
         WHERE external_id = $1 OR id::text = $1
         RETURNING id, connector_id`,
        [
          input.job.id,
          input.job.status,
          input.job.attemptCount,
          input.job.nextRetryAt,
          input.job.productsDiscovered,
          input.job.productsUpdated,
          input.job.priceChangesDetected,
          input.job.stockChangesDetected,
          input.job.duplicatesSkipped,
          input.job.unavailableMarked,
          input.job.finishedAt,
        ],
      );
      if (jRes.rowCount) {
        const pgJobId = jRes.rows[0].id;
        const pgConnId = jRes.rows[0].connector_id;
        await client.query(`DELETE FROM scan_logs WHERE scan_job_id = $1`, [pgJobId]);
        for (const l of input.job.logs) {
          await client.query(`INSERT INTO scan_logs (scan_job_id, level, message, created_at) VALUES ($1, $2, $3, $4)`, [
            pgJobId,
            l.level,
            l.message,
            l.createdAt,
          ]);
        }
        await client.query(
          `UPDATE marketplace_connectors SET last_health_status = $2, last_scan_at = NOW(), last_error = $3, last_success_at = COALESCE($4, last_success_at), consecutive_failures = $5, updated_at = NOW() WHERE id = $1`,
          [pgConnId, input.connectorStatus, input.lastError, input.lastSuccessAt, input.consecutiveFailures],
        );
        await client.query(
          `UPDATE marketplaces m SET status = $2, status_note = $3, updated_at = NOW() FROM marketplace_connectors mc WHERE mc.id = $1 AND mc.marketplace_id = m.id`,
          [pgConnId, input.connectorStatus, input.connectorStatusNote],
        );
      }
      return (await this.getScanJobsTx(100, client)).find((j) => j.id === input.job.id) ?? input.job;
    });
  }

  async applyScannedListingsBatch(input: Parameters<MarketHubRepository['applyScannedListingsBatch']>[0]) {
    return withTransaction(async (client) => {
      const currencies = await this.getCurrenciesTx(client);
      const existingProducts = await this.getProductsTx(false, client);
      const existingListings = await this.getListingsTx(false, client);
      const cRes = await client.query<{ marketplace_id: number }>(`SELECT marketplace_id FROM marketplace_connectors WHERE external_id = $1 OR id::text = $1`, [input.connector.id]);
      const pgMarketplaceId = cRes.rows[0]?.marketplace_id ?? null;

      const now = new Date().toISOString();
      const limit = Math.min(input.items.length, input.connector.maxProductsPerScan);
      let productsDiscovered = 0;
      let productsUpdated = 0;
      let priceChangesDetected = 0;
      let stockChangesDetected = 0;
      let duplicatesSkipped = 0;
      const logs: ScanLogEntry[] = [];
      const seenExtIds = new Set<string>();

      for (let i = 0; i < limit; i++) {
        const item = input.items[i];
        if (seenExtIds.has(item.externalId)) {
          duplicatesSkipped += 1;
          continue;
        }
        seenExtIds.add(item.externalId);

        const existingListing = existingListings.find(
          (l) => l.marketplaceId === input.connector.id && l.externalListingId === item.externalId,
        );
        if (existingListing) {
          const prevPrice = existingListing.currentPrice;
          const prevAvail = existingListing.availability;
          const priceChanged = prevPrice !== item.price;
          const stockChanged = prevAvail !== item.availability;
          await client.query(
            `UPDATE product_listings SET current_price = $2, original_price = CASE WHEN $3 THEN current_price ELSE original_price END, availability = $4, image_url = COALESCE($5, image_url), last_verified_at = NOW(), last_scanned_at = NOW(), updated_at = NOW() WHERE external_id = $1 OR id::text = $1`,
            [existingListing.id, item.price, priceChanged, item.availability, item.imageUrl ?? null],
          );
          if (priceChanged) priceChangesDetected += 1;
          if (stockChanged) stockChangesDetected += 1;
          if (priceChanged || stockChanged) {
            const lPg = await client.query<{ id: number; product_id: number }>(`SELECT id, product_id FROM product_listings WHERE external_id = $1 OR id::text = $1`, [existingListing.id]);
            if (lPg.rowCount) {
              await client.query(
                `INSERT INTO price_history (external_id, listing_id, product_id, country_code, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_before, availability_after)
                 VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$7,'RWF',$8,$9,$10,$11)`,
                [`ph-${Date.now()}-${i}`, lPg.rows[0].id, lPg.rows[0].product_id, existingListing.sellerCountryCode || item.countryCode, prevPrice, item.price, item.currency, convertCurrency(item.price, item.currency, 'RWF', currencies), input.connector.name, prevAvail, item.availability],
              );
            }
          }
          productsUpdated += 1;
          continue;
        }

        const dup = detectDuplicateListing(
          { marketplaceId: input.connector.id, externalListingId: item.externalId, productUrl: item.productUrl, sellerName: item.sellerName, rawTitle: item.title },
          existingListings,
        );
        if (dup) {
          duplicatesSkipped += 1;
          continue;
        }

        let matchedProduct = existingProducts.find((p) => {
          const score = computeProductMatchScore(p.name, item.title, { imageUrlA: p.images[0], imageUrlB: item.imageUrl });
          return score.compatible && score.shouldGroup;
        });

        let pgProdId: number;
        if (!matchedProduct) {
          const catRes = await client.query<{ id: number }>(`SELECT id FROM product_categories WHERE slug = $1 LIMIT 1`, [item.categorySlug]);
          const catPgId = catRes.rows[0]?.id ?? (await client.query<{ id: number }>(`SELECT id FROM product_categories LIMIT 1`)).rows[0].id;
          const prodExtId = `prd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const slug = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
          const brand = normalizeBrandName(item.brand, item.title) || item.brand;
          const pIns = await client.query<{ id: number }>(
            `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, search_count, view_count, is_approved)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,1,1,TRUE) RETURNING id`,
            [prodExtId, slug, item.title, brand, item.externalId, item.title.toLowerCase(), catPgId, item.description, JSON.stringify({ Source: input.connector.name })],
          );
          pgProdId = pIns.rows[0].id;
          if (item.imageUrl) {
            await client.query(`INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES ($1,$2,$3,TRUE,0)`, [pgProdId, item.imageUrl, item.title]);
          }
          productsDiscovered += 1;
        } else {
          const pLookup = await client.query<{ id: number }>(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [matchedProduct.id]);
          pgProdId = pLookup.rows[0].id;
          productsUpdated += 1;
        }

        const lstExtId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const availableCountries = item.availableCountries?.length ? item.availableCountries : [item.countryCode];
        const deliveryDestinations = item.deliveryDestinations ?? [];
        const listingType: ListingType = item.listingType ?? 'authorized_feed';

        const lIns = await client.query<{ id: number }>(
          `INSERT INTO product_listings (external_id, product_id, marketplace_id, external_listing_id, seller_name, seller_location, country_code, seller_country_code, available_countries, delivery_destinations, listing_type, raw_title, product_url, image_url, condition, availability, current_price, currency_code, data_provenance, purchase_channel, is_approved, last_verified_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,'authorized_feed','external_seller',TRUE,NOW()) RETURNING id`,
          [lstExtId, pgProdId, pgMarketplaceId, item.externalId, item.sellerName, item.sellerLocation, item.countryCode, JSON.stringify(availableCountries), JSON.stringify(deliveryDestinations), listingType, item.title, item.productUrl, item.imageUrl ?? null, item.condition, item.availability, item.price, item.currency],
        );
        await client.query(
          `INSERT INTO price_history (external_id, listing_id, product_id, country_code, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_after)
           VALUES ($1,$2,$3,$4,NULL,$5,$5,$6,$6,'RWF',$7,$8,$9)`,
          [`ph-${Date.now()}-${i}`, lIns.rows[0].id, pgProdId, item.countryCode, item.price, item.currency, convertCurrency(item.price, item.currency, 'RWF', currencies), input.connector.name, item.availability],
        );
      }

      return { productsDiscovered, productsUpdated, priceChangesDetected, stockChangesDetected, duplicatesSkipped, unavailableMarked: 0, logs };
    });
  }

  async getMarketBriefStats(country: string) {
    const trends = await this.getTrends('RWF', country as CountryCode);
    return {
      country,
      totalProducts: trends.totals.products,
      totalListings: trends.totals.listings,
      topSearched: trends.mostSearched.slice(0, 4).map((m) => ({ name: m.product.name, searches: m.product.searchCount })),
      priceDrops: trends.decreasingPrices.map((d) => ({ name: d.product.name, dropPercent: Math.abs(d.priceChangePercent) })),
    };
  }

  async getAdminOverview(): Promise<AdminOverviewData> {
    const [
      usersRes,
      scopesMap,
      vendorsRes,
      storesRes,
      products,
      listings,
      connectors,
      scanJobs,
      matchesRes,
      ordersRes,
      auditRes,
      categories,
      currencies,
      countries,
      deliveryDestinations,
      fxProviderConfig,
      fxRateHistory,
      plansRes,
      settings,
    ] = await Promise.all([
      pgQuery(`SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.deleted_at IS NULL ORDER BY u.created_at DESC`),
      this.getUserCountryScopesMapTx(),
      pgQuery(`SELECT v.*, COALESCE(u.external_id, u.id::text) AS owner_ext_id FROM vendors v JOIN users u ON u.id = v.owner_user_id WHERE v.deleted_at IS NULL ORDER BY v.created_at DESC`),
      pgQuery(`SELECT s.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id FROM stores s JOIN vendors v ON v.id = s.vendor_id WHERE s.deleted_at IS NULL`),
      this.getProductsTx(false),
      this.getListingsTx(false),
      this.getConnectorsTx(),
      this.getScanJobsTx(60),
      pgQuery(`SELECT pm.*, COALESCE(pm.external_id, pm.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, COALESCE(l.external_id, l.id::text) AS lst_ext_id, COALESCE(pm.candidate_title, l.raw_title) AS title FROM product_matches pm JOIN products p ON p.id = pm.canonical_product_id JOIN product_listings l ON l.id = pm.listing_id ORDER BY pm.created_at DESC`),
      pgQuery(`SELECT o.*, COALESCE(o.external_id, o.id::text) AS ext_id, COALESCE(u.external_id, u.id::text) AS cust_ext_id, COALESCE(v.external_id, v.id::text) AS vnd_ext_id FROM orders o JOIN users u ON u.id = o.customer_user_id JOIN vendors v ON v.id = o.vendor_id ORDER BY o.created_at DESC`),
      pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, actor_email, action, target_type, target_id, details_json, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 200`),
      this.getCategoriesTx(),
      this.getCurrenciesTx(),
      this.getCountriesTx(),
      this.getDeliveryDestinationsTx(),
      this.getFxProviderConfigTx(),
      this.getFxRateHistoryTx(),
      pgQuery(`SELECT * FROM subscription_plans ORDER BY monthly_price_rwf ASC`),
      this.getSettingsTx(),
    ]);

    const users = usersRes.rows.map((r) => {
      const uid = String(r.external_id || r.id);
      return toPublicUser({
        id: uid,
        email: String(r.email),
        passwordHash: '',
        fullName: String(r.full_name),
        role: r.role_slug as UserRole,
        countryCode: r.country_code as CountryCode,
        preferredCurrency: r.preferred_currency as CurrencyCode,
        countryScopes: scopesMap.get(uid) ?? [],
        isActive: Boolean(r.is_active),
        createdAt: iso(r.created_at),
      });
    });

    const vendors: Vendor[] = vendorsRes.rows.map((r) => mapPgVendorRow(r, String(r.owner_ext_id)));

    const stores: Store[] = storesRes.rows.map((r) => mapPgStoreRow(r, String(r.vendor_ext_id)));

    const productMatches: ProductMatchRecord[] = matchesRes.rows.map((r) => ({
      id: String(r.ext_id),
      canonicalProductId: String(r.prod_ext_id),
      listingId: String(r.lst_ext_id),
      candidateTitle: String(r.title),
      confidenceScore: Number(r.confidence_score),
      imageSimilarity: r.image_similarity !== null ? Number(r.image_similarity) : null,
      matchMethod: r.match_method,
      status: r.status,
      rationale: String(r.rationale || ''),
      reviewedByEmail: r.reviewed_by_email ? String(r.reviewed_by_email) : null,
      reviewedAt: r.reviewed_at ? iso(r.reviewed_at) : null,
      createdAt: iso(r.created_at),
    }));

    const orders: OrderRecord[] = ordersRes.rows.map((r) => ({
      id: String(r.ext_id),
      orderNumber: String(r.order_number),
      customerUserId: String(r.cust_ext_id),
      vendorId: String(r.vnd_ext_id),
      status: r.status,
      subtotalAmount: Number(r.subtotal_amount),
      commissionAmount: Number(r.commission_amount),
      totalAmount: Number(r.total_amount),
      currencyCode: r.currency_code as CurrencyCode,
      shippingAddress: String(r.shipping_address),
      paymentProvider: String(r.payment_provider || 'Platform'),
      items: [],
      createdAt: iso(r.created_at),
    }));

    const auditLogs: AuditLogEntry[] = auditRes.rows.map((r) => ({
      id: String(r.ext_id),
      actorEmail: String(r.actor_email || 'system'),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      details: String((r.details_json as { details?: string })?.details ?? JSON.stringify(r.details_json)),
      createdAt: iso(r.created_at),
    }));

    const subscriptionPlans: SubscriptionPlan[] = plansRes.rows.map((r) => mapPgPlanRow(r));

    return {
      users,
      vendors,
      stores,
      products,
      listings,
      connectors,
      scanJobs,
      productMatches,
      orders,
      auditLogs,
      categories,
      currencies,
      countries,
      deliveryDestinations,
      fxProviderConfig,
      fxRateHistory,
      subscriptionPlans: plansRes.rows.map((r) => mapPgPlanRow(r)),
      ...(await (async () => {
        const bi = await this.adminListBusinessIntelligenceOverview();
        return {
          businessIntelligencePlans: bi.plans,
          businessIntelligenceSubscriptions: bi.subscriptions,
          intelligenceReportExports: bi.exports,
        };
      })()),
      settings,
    };
  }

  async getVendorById(vendorId: string): Promise<Vendor | null> {
    const res = await pgQuery(
      `SELECT v.*, COALESCE(u.external_id, u.id::text) AS owner_ext_id FROM vendors v JOIN users u ON u.id = v.owner_user_id WHERE (v.external_id = $1 OR v.id::text = $1) AND v.deleted_at IS NULL LIMIT 1`,
      [vendorId],
    );
    if (!res.rowCount) return null;
    return mapPgVendorRow(res.rows[0], String(res.rows[0].owner_ext_id));
  }

  async getListingById(listingId: string): Promise<ProductListing | null> {
    const listings = await this.getListingsTx(false);
    return listings.find((l) => l.id === listingId) ?? null;
  }

  async updateVendorStatus(
    vendorId: string,
    actorEmail: string,
    status: Vendor['verificationStatus'],
    internalCheckoutEnabled?: boolean,
    options?: {
      verificationNote?: string;
      storeApproved?: boolean;
      subscriptionPlanId?: string;
    },
  ) {
    return withTransaction(async (client) => {
      const canonicalStatus = canonicalizeVerificationStatus(status);
      const res = await client.query(
        `UPDATE vendors
         SET verification_status = $2,
             internal_checkout_enabled = COALESCE($3, internal_checkout_enabled),
             verification_note = COALESCE($4, verification_note),
             verified_by_email = $5,
             verified_at = CASE WHEN $2 = 'verified' THEN NOW() ELSE verified_at END,
             subscription_plan_id = COALESCE($6, subscription_plan_id),
             updated_at = NOW()
         WHERE external_id = $1 OR id::text = $1
         RETURNING *, (SELECT COALESCE(external_id, id::text) FROM users WHERE id = owner_user_id) AS owner_ext_id`,
        [
          vendorId,
          canonicalStatus,
          internalCheckoutEnabled ?? null,
          options?.verificationNote !== undefined ? options.verificationNote.trim() : null,
          actorEmail,
          options?.subscriptionPlanId ?? null,
        ],
      );
      if (!res.rowCount) return null;
      const r = res.rows[0];
      const nextStoreApproved =
        typeof options?.storeApproved === 'boolean' ? options.storeApproved : canonicalStatus === 'verified';
      await client.query(
        `UPDATE stores SET is_approved = $2, approved_at = CASE WHEN $2 THEN COALESCE(approved_at, NOW()) ELSE approved_at END, updated_at = NOW() WHERE vendor_id = $1`,
        [r.id, nextStoreApproved],
      );
      if (canonicalStatus === 'verified') {
        await client.query(`UPDATE product_listings SET is_approved = TRUE, updated_at = NOW() WHERE seller_id = $1`, [r.id]);
      } else if (canonicalStatus === 'suspended' || canonicalStatus === 'rejected') {
        await client.query(`UPDATE product_listings SET is_approved = FALSE, updated_at = NOW() WHERE seller_id = $1`, [r.id]);
      }
      await this.insertAuditTx(client, actorEmail, 'UPDATE_VENDOR_STATUS', 'vendor', vendorId, `Set vendor status=${canonicalStatus}.`);
      return mapPgVendorRow(r, String(r.owner_ext_id));
    });
  }

  async updateSubscriptionPlanConfig(
    planId: string,
    actorEmail: string,
    patch: Parameters<MarketHubRepository['updateSubscriptionPlanConfig']>[2],
  ): Promise<SubscriptionPlan | null> {
    return withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE subscription_plans
         SET name = COALESCE($2, name),
             target_audience = COALESCE($3, target_audience),
             monthly_price_rwf = COALESCE($4, monthly_price_rwf),
             max_listings = COALESCE($5, max_listings),
             listing_visibility = COALESCE($6, listing_visibility),
             csv_bulk_import = COALESCE($7, csv_bulk_import),
             feed_integrations_enabled = COALESCE($8, feed_integrations_enabled),
             market_intel_access = COALESCE($9, market_intel_access),
             max_variants_per_product = COALESCE($10, max_variants_per_product),
             trial_days = COALESCE($11, trial_days),
             commission_rate_percent = COALESCE($12, commission_rate_percent),
             is_active = COALESCE($13, is_active)
         WHERE id = $1 RETURNING *`,
        [
          planId,
          patch.name ?? null,
          patch.targetAudience ?? null,
          patch.monthlyPriceRwf ?? null,
          patch.maxListings ?? null,
          patch.listingVisibility ?? null,
          patch.csvBulkImport ?? null,
          patch.feedIntegrationsEnabled ?? null,
          patch.marketIntelAccess ?? null,
          patch.maxVariantsPerProduct ?? null,
          patch.trialDays ?? null,
          patch.commissionRatePercent ?? null,
          patch.isActive ?? null,
        ],
      );
      if (!res.rowCount) return null;
      await this.insertAuditTx(client, actorEmail, 'UPDATE_SUBSCRIPTION_PLAN', 'subscription_plan', planId, `Updated subscription plan configuration.`);
      return mapPgPlanRow(res.rows[0]);
    });
  }

  async updateUserAccount(userId: string, actorEmail: string, patch: { isActive?: boolean; role?: UserRole }) {
    return withTransaction(async (client) => {
      let roleId: number | null = null;
      if (patch.role && ['customer', 'vendor', 'market_researcher', 'admin'].includes(patch.role)) {
        const rRes = await client.query<{ id: number }>(`SELECT id FROM roles WHERE slug = $1`, [patch.role]);
        roleId = rRes.rows[0]?.id ?? null;
      }
      const res = await client.query(
        `UPDATE users SET is_active = COALESCE($2, is_active), role_id = COALESCE($3, role_id), updated_at = NOW() WHERE external_id = $1 OR id::text = $1 RETURNING *`,
        [userId, patch.isActive ?? null, roleId],
      );
      if (!res.rowCount) return null;
      await this.insertAuditTx(client, actorEmail, 'UPDATE_USER', 'user', userId, `Updated user account.`);
      const user = await this.getUserById(userId);
      return user ? toPublicUser(user) : null;
    });
  }

  async moderateListing(listingId: string, actorEmail: string, patch: { isApproved?: boolean; isSponsored?: boolean; isReported?: boolean }) {
    return withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE product_listings SET is_approved = COALESCE($2, is_approved), is_sponsored = COALESCE($3, is_sponsored), is_reported = COALESCE($4, is_reported), updated_at = NOW() WHERE external_id = $1 OR id::text = $1 RETURNING COALESCE(external_id, id::text) AS ext_id`,
        [listingId, patch.isApproved ?? null, patch.isSponsored ?? null, patch.isReported ?? null],
      );
      if (!res.rowCount) return null;
      await this.insertAuditTx(client, actorEmail, 'MODERATE_LISTING', 'listing', listingId, `Updated listing moderation flags.`);
      return (await this.getListingsTx(false, client)).find((l) => l.id === String(res.rows[0].ext_id)) ?? null;
    });
  }

  async decideProductMatch(matchId: string, actorEmail: string, status: 'approved' | 'rejected') {
    return withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE product_matches SET status = $2, reviewed_by_email = $3, reviewed_at = NOW() WHERE external_id = $1 OR id::text = $1 RETURNING *`,
        [matchId, status, actorEmail],
      );
      if (!res.rowCount) return null;
      const r = res.rows[0];
      if (status === 'approved') {
        await client.query(`UPDATE product_listings SET product_id = $2 WHERE id = $1`, [r.listing_id, r.canonical_product_id]);
      }
      await this.insertAuditTx(client, actorEmail, 'REVIEW_PRODUCT_MATCH', 'product_match', matchId, `Marked match ${status}.`);
      return {
        id: String(r.external_id || r.id),
        canonicalProductId: String(r.canonical_product_id),
        listingId: String(r.listing_id),
        candidateTitle: String(r.candidate_title || ''),
        confidenceScore: Number(r.confidence_score),
        matchMethod: r.match_method,
        status: r.status,
        rationale: String(r.rationale || ''),
        reviewedByEmail: actorEmail,
        reviewedAt: iso(r.reviewed_at),
        createdAt: iso(r.created_at),
      };
    });
  }

  async setUserCountryScopes(
    userId: string,
    actorEmail: string,
    scopes: Omit<AdminCountryScope, 'userId'>[],
  ) {
    return withTransaction(async (client) => {
      const uRes = await client.query<{ id: number; external_id: string }>(`SELECT id, COALESCE(external_id, id::text) AS external_id FROM users WHERE external_id = $1 OR id::text = $1`, [userId]);
      if (!uRes.rowCount) return null;
      const pgUserId = uRes.rows[0].id;
      const uExtId = uRes.rows[0].external_id;

      await client.query(`DELETE FROM admin_country_scopes WHERE user_id = $1`, [pgUserId]);
      for (const s of scopes) {
        const code = s.countryCode === '*' ? '*' : String(s.countryCode).toUpperCase();
        await client.query(
          `INSERT INTO admin_country_scopes (user_id, country_code, can_manage_settings, can_moderate_listings, can_verify_vendors, can_manage_connectors)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [pgUserId, code, Boolean(s.canManageSettings), Boolean(s.canModerateListings), Boolean(s.canVerifyVendors), Boolean(s.canManageConnectors)],
        );
      }
      await this.insertAuditTx(client, actorEmail, 'UPDATE_ADMIN_COUNTRY_SCOPES', 'user', uExtId, `Assigned country scopes: ${scopes.map((s) => s.countryCode).join(', ') || 'none'}.`);
      const user = await this.getUserById(uExtId);
      return user ? toPublicUser(user) : null;
    });
  }

  async createCategory(actorEmail: string, name: string): Promise<Category> {
    return withTransaction(async (client) => {
      const extId = `cat-${Date.now()}`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const countRes = await client.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM product_categories`);
      const sortOrder = (countRes.rows[0]?.cnt ?? 0) + 1;
      await client.query(`INSERT INTO product_categories (external_id, slug, name, sort_order) VALUES ($1,$2,$3,$4)`, [extId, slug, name, sortOrder]);
      await this.insertAuditTx(client, actorEmail, 'CREATE_CATEGORY', 'category', extId, `Created category "${name}".`);
      return { id: extId, slug, name, sortOrder };
    });
  }

  async updateCountryConfig(
    actorEmail: string,
    countryCode: CountryCode,
    patch: CountryConfigPatch,
  ): Promise<CountryRegion> {
    return withTransaction(async (client) => {
      const code = String(countryCode).toUpperCase() as CountryCode;
      const existingList = await this.getCountriesTx(client);
      const existing = existingList.find((c) => c.code === code);
      const nextDefaultCurr = patch.defaultCurrency ?? existing?.defaultCurrency ?? 'USD';
      const nextSupported = patch.supportedCurrencies?.length
        ? patch.supportedCurrencies
        : existing?.supportedCurrencies?.length
          ? existing.supportedCurrencies
          : [nextDefaultCurr, 'USD'];
      if (!nextSupported.includes(nextDefaultCurr)) {
        nextSupported.unshift(nextDefaultCurr);
      }

      // Ensure currency exists in currencies table if FK is present
      await client.query(
        `INSERT INTO currencies (code, name, symbol, decimal_places, is_active) VALUES ($1, $1, $1, 2, TRUE) ON CONFLICT (code) DO NOTHING`,
        [nextDefaultCurr],
      );

      if (!existing) {
        await client.query(
          `INSERT INTO countries (code, name, default_currency, supported_currencies, is_enabled, launch_phase, dial_code, sort_order, vat_rate_percent, import_duty_percent, clearing_fee_usd, tax_label, delivery_notes)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            code,
            patch.name?.trim() || code,
            nextDefaultCurr,
            JSON.stringify(nextSupported),
            patch.isEnabled ?? true,
            patch.launchPhase?.trim() || 'Africa Market Expansion',
            patch.dialCode?.trim() || '+250',
            existingList.length + 1,
            patch.taxConfig?.vatRatePercent ?? 18,
            patch.taxConfig?.importDutyPercent ?? 25,
            patch.taxConfig?.clearingFeeUsd ?? 15,
            patch.taxConfig?.taxLabel ?? 'VAT',
            patch.deliveryNotes ?? '',
          ],
        );
        await this.insertAuditTx(client, actorEmail, 'CREATE_COUNTRY', 'country', code, `Added new market ${patch.name || code} (${nextDefaultCurr}).`);
      } else {
        const nextEnabled = code === 'RW' ? true : (patch.isEnabled ?? existing.isEnabled);
        await client.query(
          `UPDATE countries
           SET name = $2, default_currency = $3, supported_currencies = $4::jsonb, is_enabled = $5,
               launch_phase = $6, dial_code = $7, vat_rate_percent = $8, import_duty_percent = $9,
               clearing_fee_usd = $10, tax_label = $11, delivery_notes = $12
           WHERE code = $1`,
          [
            code,
            patch.name?.trim() || existing.name,
            nextDefaultCurr,
            JSON.stringify(nextSupported),
            nextEnabled,
            patch.launchPhase?.trim() || existing.launchPhase,
            patch.dialCode?.trim() || existing.dialCode,
            patch.taxConfig?.vatRatePercent ?? existing.taxConfig.vatRatePercent,
            patch.taxConfig?.importDutyPercent ?? existing.taxConfig.importDutyPercent,
            patch.taxConfig?.clearingFeeUsd ?? existing.taxConfig.clearingFeeUsd,
            patch.taxConfig?.taxLabel ?? existing.taxConfig.taxLabel,
            typeof patch.deliveryNotes === 'string' ? patch.deliveryNotes : existing.deliveryNotes,
          ],
        );
        await this.insertAuditTx(client, actorEmail, 'UPDATE_COUNTRY', 'country', code, `Updated market ${patch.name || existing.name}.`);
      }

      await client.query(`DELETE FROM country_currencies WHERE country_code = $1`, [code]);
      for (const currCode of nextSupported) {
        await client.query(
          `INSERT INTO currencies (code, name, symbol, decimal_places, is_active) VALUES ($1, $1, $1, 2, TRUE) ON CONFLICT (code) DO NOTHING`,
          [currCode],
        );
        await client.query(
          `INSERT INTO country_currencies (country_code, currency_code, is_default, is_active) VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (country_code, currency_code) DO UPDATE SET is_default = EXCLUDED.is_default, is_active = TRUE`,
          [code, currCode, currCode === nextDefaultCurr],
        );
      }

      return (await this.getCountriesTx(client)).find((c) => c.code === code)!;
    });
  }

  async upsertDeliveryDestination(
    actorEmail: string,
    input: Partial<DeliveryDestination> & { countryCode: CountryCode; cityOrZone: string },
  ): Promise<DeliveryDestination> {
    return withTransaction(async (client) => {
      const existing = input.id
        ? await client.query(`SELECT id, external_id FROM delivery_destinations WHERE external_id = $1 OR id::text = $1`, [input.id])
        : null;

      if (!existing || !existing.rowCount) {
        const extId = `dst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const countries = await this.getCountriesTx(client);
        const curr = input.currencyCode ?? countries.find((c) => c.code === input.countryCode)?.defaultCurrency ?? 'USD';
        await client.query(
          `INSERT INTO delivery_destinations (external_id, country_code, city_or_zone, region_type, base_shipping_fee, currency_code, estimated_days_min, estimated_days_max, carrier_name, cash_on_delivery, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            extId,
            input.countryCode,
            input.cityOrZone.trim(),
            input.regionType ?? 'domestic',
            Number.isFinite(input.baseShippingFee) ? Number(input.baseShippingFee) : 0,
            curr,
            Number.isFinite(input.estimatedDaysMin) ? Number(input.estimatedDaysMin) : 1,
            Number.isFinite(input.estimatedDaysMax) ? Number(input.estimatedDaysMax) : 3,
            input.carrierName?.trim() || 'Regional Express Logistics',
            Boolean(input.cashOnDelivery),
            input.isActive ?? true,
          ],
        );
        await this.insertAuditTx(client, actorEmail, 'CREATE_DELIVERY_DESTINATION', 'delivery_destination', extId, `Added zone "${input.cityOrZone}" (${input.countryCode}).`);
        return (await this.getDeliveryDestinationsTx(client)).find((d) => d.id === extId)!;
      }

      const pgId = existing.rows[0].id;
      const extId = String(existing.rows[0].external_id || pgId);
      await client.query(
        `UPDATE delivery_destinations
         SET country_code = COALESCE($2, country_code),
             city_or_zone = COALESCE($3, city_or_zone),
             region_type = COALESCE($4, region_type),
             base_shipping_fee = COALESCE($5, base_shipping_fee),
             currency_code = COALESCE($6, currency_code),
             estimated_days_min = COALESCE($7, estimated_days_min),
             estimated_days_max = COALESCE($8, estimated_days_max),
             carrier_name = COALESCE($9, carrier_name),
             cash_on_delivery = COALESCE($10, cash_on_delivery),
             is_active = COALESCE($11, is_active),
             updated_at = NOW()
         WHERE id = $1`,
        [
          pgId,
          input.countryCode ?? null,
          input.cityOrZone?.trim() || null,
          input.regionType ?? null,
          input.baseShippingFee !== undefined ? Number(input.baseShippingFee) : null,
          input.currencyCode ?? null,
          input.estimatedDaysMin !== undefined ? Number(input.estimatedDaysMin) : null,
          input.estimatedDaysMax !== undefined ? Number(input.estimatedDaysMax) : null,
          input.carrierName !== undefined ? input.carrierName.trim() : null,
          typeof input.cashOnDelivery === 'boolean' ? input.cashOnDelivery : null,
          typeof input.isActive === 'boolean' ? input.isActive : null,
        ],
      );
      await this.insertAuditTx(client, actorEmail, 'UPDATE_DELIVERY_DESTINATION', 'delivery_destination', extId, `Updated zone "${input.cityOrZone}".`);
      return (await this.getDeliveryDestinationsTx(client)).find((d) => d.id === extId)!;
    });
  }

  async deleteDeliveryDestination(actorEmail: string, destinationId: string): Promise<boolean> {
    return withTransaction(async (client) => {
      const res = await client.query(
        `DELETE FROM delivery_destinations WHERE external_id = $1 OR id::text = $1 RETURNING city_or_zone`,
        [destinationId],
      );
      if (!res.rowCount) return false;
      await this.insertAuditTx(client, actorEmail, 'DELETE_DELIVERY_DESTINATION', 'delivery_destination', destinationId, `Removed zone "${res.rows[0].city_or_zone}".`);
      return true;
    });
  }

  async getFxState() {
    const [fxProviderConfig, currencies, fxRateHistory] = await Promise.all([
      this.getFxProviderConfigTx(),
      this.getCurrenciesTx(),
      this.getFxRateHistoryTx(),
    ]);
    return { fxProviderConfig, currencies, fxRateHistory };
  }

  async updateFxProviderConfig(
    actorEmail: string,
    patch: Parameters<MarketHubRepository['updateFxProviderConfig']>[1],
  ): Promise<FxProviderConfig> {
    return withTransaction(async (client) => {
      const cur = await this.getFxProviderConfigTx(client);
      const next: FxProviderConfig = {
        ...cur,
        providerName: patch.providerName?.trim() || cur.providerName,
        endpointUrl: patch.endpointUrl?.trim() || cur.endpointUrl,
        baseCurrency: patch.baseCurrency ?? cur.baseCurrency,
        refreshIntervalMinutes:
          patch.refreshIntervalMinutes !== undefined && Number.isFinite(patch.refreshIntervalMinutes)
            ? Math.max(5, Math.floor(patch.refreshIntervalMinutes))
            : cur.refreshIntervalMinutes,
        authHeaderEnv: patch.authHeaderEnv !== undefined ? (patch.authHeaderEnv.trim() || undefined) : cur.authHeaderEnv,
        isEnabled: typeof patch.isEnabled === 'boolean' ? patch.isEnabled : cur.isEnabled,
      };
      await client.query(
        `INSERT INTO fx_provider_configs (id, provider_name, endpoint_url, base_currency, refresh_interval_minutes, auth_header_env, is_enabled, last_sync_at, last_status, last_error, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           provider_name = EXCLUDED.provider_name,
           endpoint_url = EXCLUDED.endpoint_url,
           base_currency = EXCLUDED.base_currency,
           refresh_interval_minutes = EXCLUDED.refresh_interval_minutes,
           auth_header_env = EXCLUDED.auth_header_env,
           is_enabled = EXCLUDED.is_enabled,
           updated_at = NOW()`,
        [
          next.id,
          next.providerName,
          next.endpointUrl,
          next.baseCurrency,
          next.refreshIntervalMinutes,
          next.authHeaderEnv ?? null,
          next.isEnabled,
          next.lastSyncAt,
          next.lastStatus,
          next.lastError,
        ],
      );
      await this.insertAuditTx(client, actorEmail, 'UPDATE_FX_PROVIDER', 'fx_provider', next.id, `Configured FX provider "${next.providerName}".`);
      return this.getFxProviderConfigTx(client);
    });
  }

  async applySyncedFxRates(
    actorEmail: string,
    input: Parameters<MarketHubRepository['applySyncedFxRates']>[1],
  ) {
    return withTransaction(async (client) => {
      if (input.currencies?.length) {
        for (const c of input.currencies) {
          await client.query(
            `INSERT INTO exchange_rates (base_currency, quote_currency, rate, source, fetched_at)
             VALUES ('RWF', $1, $2, $3, $4)
             ON CONFLICT (base_currency, quote_currency) DO UPDATE
             SET rate = EXCLUDED.rate, source = EXCLUDED.source, fetched_at = EXCLUDED.fetched_at`,
            [c.code, c.rateFromRwf, c.source || 'Live FX Provider', c.updatedAt || new Date().toISOString()],
          );
        }
      }
      if (input.historyEntries?.length) {
        for (const h of input.historyEntries) {
          await client.query(
            `INSERT INTO fx_rate_history (base_currency, quote_currency, rate, provider_name, fetched_at) VALUES ($1, $2, $3, $4, $5)`,
            [h.baseCurrency, h.quoteCurrency, h.rate, h.providerName, h.fetchedAt],
          );
        }
      }
      const cur = await this.getFxProviderConfigTx(client);
      await client.query(
        `INSERT INTO fx_provider_configs (id, provider_name, endpoint_url, base_currency, refresh_interval_minutes, auth_header_env, is_enabled, last_sync_at, last_status, last_error, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           last_status = EXCLUDED.last_status,
           last_error = EXCLUDED.last_error,
           last_sync_at = COALESCE(EXCLUDED.last_sync_at, fx_provider_configs.last_sync_at),
           updated_at = NOW()`,
        [
          cur.id,
          cur.providerName,
          cur.endpointUrl,
          cur.baseCurrency,
          cur.refreshIntervalMinutes,
          cur.authHeaderEnv ?? null,
          cur.isEnabled,
          input.syncedAt ?? cur.lastSyncAt,
          input.status,
          input.error,
        ],
      );
      await this.insertAuditTx(
        client,
        actorEmail,
        'SYNC_FX_RATES',
        'fx_provider',
        cur.id,
        input.error ? `FX sync failed: ${input.error}` : `Synced ${input.historyEntries?.length ?? 0} FX rates.`,
      );
      const [fxProviderConfig, currencies, fxRateHistory] = await Promise.all([
        this.getFxProviderConfigTx(client),
        this.getCurrenciesTx(client),
        this.getFxRateHistoryTx(client),
      ]);
      return { fxProviderConfig, currencies, fxRateHistory };
    });
  }

  async updateSystemSettings(actorEmail: string, patch: Parameters<MarketHubRepository['updateSystemSettings']>[1]) {
    return withTransaction(async (client) => {
      const current = await this.getSettingsTx(client);
      if (patch.defaultCommissionPercent !== undefined) current.defaultCommissionPercent = patch.defaultCommissionPercent;
      if (typeof patch.internalCheckoutEnabled === 'boolean') current.internalCheckoutEnabled = patch.internalCheckoutEnabled;
      if (typeof patch.sponsoredPlacementEnabled === 'boolean') current.sponsoredPlacementEnabled = patch.sponsoredPlacementEnabled;
      if (typeof patch.schedulerEnabled === 'boolean') current.schedulerEnabled = patch.schedulerEnabled;
      if (typeof patch.activeAdBannerText === 'string') current.activeAdBannerText = patch.activeAdBannerText.slice(0, 220);

      await client.query(
        `INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ('platform_settings', $1::jsonb, NOW())
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
        [JSON.stringify(current)],
      );

      if (patch.toggleCountryCode && patch.toggleCountryCode !== 'RW') {
        await client.query(`UPDATE countries SET is_enabled = NOT is_enabled WHERE code = $1`, [patch.toggleCountryCode]);
      }
      if (patch.currencyRateUpdate && Number.isFinite(patch.currencyRateUpdate.rateFromRwf) && patch.currencyRateUpdate.rateFromRwf > 0) {
        await client.query(
          `UPDATE exchange_rates SET rate = $2, source = 'Admin Override', fetched_at = NOW() WHERE base_currency = 'RWF' AND quote_currency = $1`,
          [patch.currencyRateUpdate.code, patch.currencyRateUpdate.rateFromRwf],
        );
      }
      await this.insertAuditTx(client, actorEmail, 'UPDATE_SYSTEM_SETTINGS', 'system', 'settings', 'Updated platform governance settings.');
      const [countries, currencies] = await Promise.all([this.getCountriesTx(client), this.getCurrenciesTx(client)]);
      return { settings: current, countries, currencies };
    });
  }

  async getPriceHistory(productId?: string): Promise<PriceHistoryEntry[]> {
    const res = productId
      ? await pgQuery(
          `SELECT ph.*, COALESCE(ph.external_id, ph.id::text) AS ext_id,
                  COALESCE(l.external_id, l.id::text) AS lst_ext_id,
                  COALESCE(p.external_id, p.id::text) AS prod_ext_id
           FROM price_history ph
           JOIN product_listings l ON l.id = ph.listing_id
           JOIN products p ON p.id = ph.product_id
           WHERE p.external_id = $1 OR p.id::text = $1
           ORDER BY ph.recorded_at ASC`,
          [productId],
        )
      : await pgQuery(
          `SELECT ph.*, COALESCE(ph.external_id, ph.id::text) AS ext_id,
                  COALESCE(l.external_id, l.id::text) AS lst_ext_id,
                  COALESCE(p.external_id, p.id::text) AS prod_ext_id
           FROM price_history ph
           JOIN product_listings l ON l.id = ph.listing_id
           JOIN products p ON p.id = ph.product_id
           ORDER BY ph.recorded_at ASC`,
        );

    return res.rows.map((r) => ({
      id: String(r.ext_id),
      listingId: String(r.lst_ext_id),
      productId: String(r.prod_ext_id),
      countryCode: (r.country_code || 'RW') as CountryCode,
      previousPrice: r.previous_price !== null ? Number(r.previous_price) : null,
      newPrice: Number(r.new_price ?? r.price),
      price: Number(r.price),
      originalCurrency: (r.original_currency || r.currency_code || 'RWF') as CurrencyCode,
      currencyCode: (r.currency_code || 'RWF') as CurrencyCode,
      normalizedCurrency: (r.normalized_currency || 'RWF') as CurrencyCode,
      normalizedRwf: Number(r.normalized_rwf ?? r.price),
      source: String(r.source || 'Catalog snapshot'),
      availabilityBefore: r.availability_before ?? null,
      availabilityAfter: r.availability_after ?? null,
      recordedAt: iso(r.recorded_at),
    }));
  }

  async appendAuditLog(actorEmail: string, action: string, targetType: string, targetId: string, details: string) {
    await pgQuery(
      `INSERT INTO audit_logs (external_id, actor_email, action, target_type, target_id, details_json) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [`aud-${Date.now()}`, actorEmail, action, targetType, targetId, JSON.stringify({ details })],
    );
  }
}
