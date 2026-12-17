import type {
  Category,
  CountryRegion,
  CurrencyInfo,
  DeliveryDestination,
  FxProviderConfig,
  MarketplaceConnector,
  SubscriptionPlan,
  SystemSettings,
} from '../shared/types.ts';

export function buildCoreReferenceData() {
  const now = new Date().toISOString();

  const countries: CountryRegion[] = [
    {
      code: 'RW',
      name: 'Rwanda',
      defaultCurrency: 'RWF',
      supportedCurrencies: ['RWF', 'USD'],
      isEnabled: true,
      launchPhase: 'Phase 1 (Primary Launch Market)',
      dialCode: '+250',
      sortOrder: 1,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 15,
        taxLabel: 'RRA VAT',
      },
      deliveryNotes: 'Same-day courier in Kigali; 24–48h intercity to Rubavu, Musanze, Huye, and Rusizi.',
    },
    {
      code: 'KE',
      name: 'Kenya',
      defaultCurrency: 'KES',
      supportedCurrencies: ['KES', 'USD'],
      isEnabled: true,
      launchPhase: 'East Africa Expansion',
      dialCode: '+254',
      sortOrder: 2,
      taxConfig: {
        vatRatePercent: 16,
        importDutyPercent: 25,
        clearingFeeUsd: 18,
        taxLabel: 'KRA VAT',
      },
      deliveryNotes: 'Domestic dispatch across Nairobi & Mombasa; EAC corridor transit 2–4 days to Kigali & Kampala.',
    },
    {
      code: 'UG',
      name: 'Uganda',
      defaultCurrency: 'UGX',
      supportedCurrencies: ['UGX', 'USD'],
      isEnabled: true,
      launchPhase: 'East Africa Expansion',
      dialCode: '+256',
      sortOrder: 3,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 14,
        taxLabel: 'URA VAT',
      },
      deliveryNotes: 'Kampala metro courier and Northern Corridor freight via Gatuna / Cyanika border posts.',
    },
    {
      code: 'TZ',
      name: 'Tanzania',
      defaultCurrency: 'TZS',
      supportedCurrencies: ['TZS', 'USD'],
      isEnabled: true,
      launchPhase: 'East Africa Expansion',
      dialCode: '+255',
      sortOrder: 4,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 20,
        taxLabel: 'TRA VAT',
      },
      deliveryNotes: 'Dar es Salaam port hub & Arusha regional dispatch via Rusumo One-Stop Border Post.',
    },
    {
      code: 'BI',
      name: 'Burundi',
      defaultCurrency: 'BIF',
      supportedCurrencies: ['BIF', 'USD'],
      isEnabled: true,
      launchPhase: 'Great Lakes Expansion',
      dialCode: '+257',
      sortOrder: 5,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 16,
        taxLabel: 'OBR TVA',
      },
      deliveryNotes: 'Bujumbura & Gitega local delivery plus cross-border corridor via Nemba / Ruhwa.',
    },
    {
      code: 'CD',
      name: 'Democratic Republic of Congo',
      defaultCurrency: 'CDF',
      supportedCurrencies: ['CDF', 'USD'],
      isEnabled: true,
      launchPhase: 'Great Lakes Expansion',
      dialCode: '+243',
      sortOrder: 6,
      taxConfig: {
        vatRatePercent: 16,
        importDutyPercent: 20,
        clearingFeeUsd: 22,
        taxLabel: 'DGI TVA',
      },
      deliveryNotes: 'Supports dual CDF & USD pricing across Goma, Bukavu, Lubumbashi, and Kinshasa via Rubavu/Ruzizi hubs.',
    },
  ];

  // Initial bootstrap currency rows (replaced dynamically whenever FX provider sync runs)
  const currencies: CurrencyInfo[] = [
    { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'Bootstrap Reference Base', updatedAt: now },
    { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 1 / 1380, source: 'Bootstrap Reference (Sync Provider)', updatedAt: now },
    { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 129 / 1380, source: 'Bootstrap Reference (Sync Provider)', updatedAt: now },
    { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', decimalPlaces: 0, rateFromRwf: 3680 / 1380, source: 'Bootstrap Reference (Sync Provider)', updatedAt: now },
    { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TZS', decimalPlaces: 0, rateFromRwf: 2640 / 1380, source: 'Bootstrap Reference (Sync Provider)', updatedAt: now },
    { code: 'BIF', name: 'Burundian Franc', symbol: 'BIF', decimalPlaces: 0, rateFromRwf: 2920 / 1380, source: 'Bootstrap Reference (Sync Provider)', updatedAt: now },
    { code: 'CDF', name: 'Congolese Franc', symbol: 'CDF', decimalPlaces: 0, rateFromRwf: 2850 / 1380, source: 'Bootstrap Reference (Sync Provider)', updatedAt: now },
  ];

  const fxProviderConfig: FxProviderConfig = {
    id: 'primary-fx',
    providerName: process.env.FX_PROVIDER_NAME || 'Open Exchange Rates (Configurable)',
    endpointUrl: process.env.FX_PROVIDER_URL || 'https://open.er-api.com/v6/latest/USD',
    baseCurrency: 'USD',
    refreshIntervalMinutes: Number(process.env.FX_REFRESH_MINUTES || 360),
    authHeaderEnv: process.env.FX_PROVIDER_AUTH_ENV || undefined,
    isEnabled: process.env.FX_PROVIDER_ENABLED !== 'false',
    lastSyncAt: null,
    lastStatus: 'configured',
    lastError: null,
  };

  const deliveryDestinations: DeliveryDestination[] = [
    {
      id: 'dst-rw-kigali',
      countryCode: 'RW',
      cityOrZone: 'Kigali City (Gasabo, Kicukiro, Nyarugenge)',
      regionType: 'domestic',
      baseShippingFee: 2500,
      currencyCode: 'RWF',
      estimatedDaysMin: 0,
      estimatedDaysMax: 1,
      carrierName: 'Kigali Express Rider',
      cashOnDelivery: true,
      isActive: true,
    },
    {
      id: 'dst-rw-rubavu',
      countryCode: 'RW',
      cityOrZone: 'Rubavu & Western Corridor',
      regionType: 'domestic',
      baseShippingFee: 5000,
      currencyCode: 'RWF',
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: 'Rwanda Intercity Parcel',
      cashOnDelivery: true,
      isActive: true,
    },
    {
      id: 'dst-ke-nairobi',
      countryCode: 'KE',
      cityOrZone: 'Nairobi Metro & Westlands',
      regionType: 'domestic',
      baseShippingFee: 450,
      currencyCode: 'KES',
      estimatedDaysMin: 0,
      estimatedDaysMax: 1,
      carrierName: 'Nairobi Same-Day Dispatch',
      cashOnDelivery: true,
      isActive: true,
    },
    {
      id: 'dst-ke-mombasa',
      countryCode: 'KE',
      cityOrZone: 'Mombasa Port & Coast Hub',
      regionType: 'cross_border',
      baseShippingFee: 1100,
      currencyCode: 'KES',
      estimatedDaysMin: 1,
      estimatedDaysMax: 3,
      carrierName: 'Coast Corridor Express',
      cashOnDelivery: false,
      isActive: true,
    },
    {
      id: 'dst-ug-kampala',
      countryCode: 'UG',
      cityOrZone: 'Kampala Central & Entebbe',
      regionType: 'domestic',
      baseShippingFee: 15000,
      currencyCode: 'UGX',
      estimatedDaysMin: 0,
      estimatedDaysMax: 2,
      carrierName: 'Kampala Metro Courier',
      cashOnDelivery: true,
      isActive: true,
    },
    {
      id: 'dst-tz-dar',
      countryCode: 'TZ',
      cityOrZone: 'Dar es Salaam & Kariakoo Hub',
      regionType: 'domestic',
      baseShippingFee: 12000,
      currencyCode: 'TZS',
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: 'Tanzania Coastal Logistics',
      cashOnDelivery: true,
      isActive: true,
    },
    {
      id: 'dst-bi-bujumbura',
      countryCode: 'BI',
      cityOrZone: 'Bujumbura Mairie',
      regionType: 'domestic',
      baseShippingFee: 18000,
      currencyCode: 'BIF',
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: 'Tanganyika Courier',
      cashOnDelivery: true,
      isActive: true,
    },
    {
      id: 'dst-cd-goma',
      countryCode: 'CD',
      cityOrZone: 'Goma & Nord-Kivu Border Hub',
      regionType: 'cross_border',
      baseShippingFee: 28000,
      currencyCode: 'CDF',
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: 'Great Lakes Border Express',
      cashOnDelivery: false,
      isActive: true,
    },
    {
      id: 'dst-cd-kinshasa',
      countryCode: 'CD',
      cityOrZone: 'Kinshasa Metro Air Cargo',
      regionType: 'domestic',
      baseShippingFee: 25,
      currencyCode: 'USD',
      estimatedDaysMin: 2,
      estimatedDaysMax: 5,
      carrierName: 'Congo Air Freight',
      cashOnDelivery: false,
      isActive: true,
    },
  ];

  const categories: Category[] = [
    { id: 'cat-smartphones', slug: 'smartphones', name: 'Smartphones & Tablets', sortOrder: 1 },
    { id: 'cat-laptops', slug: 'laptops', name: 'Laptops & Computing', sortOrder: 2 },
    { id: 'cat-audio', slug: 'audio', name: 'Audio & Accessories', sortOrder: 3 },
    { id: 'cat-energy', slug: 'solar-energy', name: 'Solar & Backup Power', sortOrder: 4 },
    { id: 'cat-coffee', slug: 'rwanda-origin', name: 'Rwanda Origin & Food', sortOrder: 5 },
    { id: 'cat-appliances', slug: 'home-appliances', name: 'Home & Display Tech', sortOrder: 6 },
  ];

  const subscriptionPlans: SubscriptionPlan[] = [
    {
      id: 'plan-starter',
      name: 'Starter Merchant',
      targetAudience: 'For independent local shops',
      monthlyPriceRwf: 0,
      maxListings: 25,
      csvBulkImport: false,
      marketIntelAccess: false,
      commissionRatePercent: 5.0,
    },
    {
      id: 'plan-growth',
      name: 'Growth Commerce',
      targetAudience: 'For multi-store regional retailers',
      monthlyPriceRwf: 35000,
      maxListings: 250,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 3.5,
    },
    {
      id: 'plan-pro',
      name: 'Market Intelligence Pro',
      targetAudience: 'For cross-border East & Central Africa distributors',
      monthlyPriceRwf: 95000,
      maxListings: 2500,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 2.0,
    },
  ];

  const connectors: MarketplaceConnector[] = [
    {
      id: 'con-partner-feed',
      slug: 'rwanda-partner-feed',
      name: 'Rwanda Authorized Partner JSON Feed',
      baseUrl: 'https://feeds.rwandamarkethub.rw',
      endpointUrl: '/api/feeds/demo-rwanda-partner',
      countryCode: 'RW',
      accessMode: 'authorized_feed',
      status: 'active',
      statusNote: 'Authorized structured JSON partner feed active for live discovery and price-delta verification.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 360,
      maxProductsPerScan: 100,
      maxRequestsPerMinute: 30,
      autoRetry: true,
      isEnabled: true,
      authConfig: { type: 'none', configured: true },
      extractionConfig: { format: 'json_feed', itemsPath: 'items' },
      lastScanAt: now,
      lastSuccessAt: now,
      lastError: null,
      consecutiveFailures: 0,
    },
    {
      id: 'con-vendor-portal',
      slug: 'kigali-vendor-portal',
      name: 'Regional Verified Stores (Vendor Portal & CSV)',
      baseUrl: 'https://rwandamarkethub.rw',
      endpointUrl: '/api/vendor/import-csv',
      countryCode: 'RW',
      accessMode: 'vendor_portal',
      status: 'active',
      statusNote: 'Direct multi-country merchant onboarding and bulk CSV inventory ingestion active.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 60,
      maxProductsPerScan: 500,
      maxRequestsPerMinute: 60,
      autoRetry: false,
      isEnabled: true,
      authConfig: { type: 'none', configured: true },
      extractionConfig: { format: 'vendor_portal' },
      lastScanAt: now,
      lastSuccessAt: now,
      lastError: null,
      consecutiveFailures: 0,
    },
    {
      id: 'con-kikuu',
      slug: 'kikuu-rwanda',
      name: 'Kikuu Rwanda',
      baseUrl: 'https://www.kikuu.com',
      endpointUrl: '',
      countryCode: 'RW',
      accessMode: 'authorized_feed',
      status: 'unavailable',
      statusNote: 'Source unavailable: kikuu.com/robots.txt declares "User-agent: * Disallow: /". Requires official partner API or authorized feed.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 100,
      maxRequestsPerMinute: 6,
      autoRetry: true,
      isEnabled: false,
      authConfig: { type: 'bearer_env', envVarName: 'KIKUU_PARTNER_TOKEN', configured: false },
      extractionConfig: { format: 'json_feed', itemsPath: 'items' },
      lastScanAt: null,
      lastSuccessAt: null,
      lastError: 'robots.txt Disallow: / for automated agents without partner API access.',
      consecutiveFailures: 0,
    },
    {
      id: 'con-gurisha',
      slug: 'gurisha-rwanda',
      name: 'Gurisha Marketplace',
      baseUrl: 'https://gurisha.rw',
      endpointUrl: '',
      countryCode: 'RW',
      accessMode: 'authorized_feed',
      status: 'unavailable',
      statusNote: 'Source unavailable: gurisha.rw endpoint unreachable during verification. Use merchant CSV or authorized JSON feed.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 100,
      maxRequestsPerMinute: 6,
      autoRetry: true,
      isEnabled: false,
      authConfig: { type: 'none', configured: false },
      extractionConfig: { format: 'json_feed', itemsPath: 'items' },
      lastScanAt: null,
      lastSuccessAt: null,
      lastError: 'Host unreachable during source verification.',
      consecutiveFailures: 0,
    },
    {
      id: 'con-vubavuba',
      slug: 'vuba-vuba',
      name: 'Vuba Vuba',
      baseUrl: 'https://vubavuba.rw',
      endpointUrl: '',
      countryCode: 'RW',
      accessMode: 'official_api',
      status: 'unavailable',
      statusNote: 'Source unavailable: public site contains landing pages only (no public product JSON-LD); partner API key required for catalog sync.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 720,
      maxProductsPerScan: 150,
      maxRequestsPerMinute: 10,
      autoRetry: true,
      isEnabled: false,
      authConfig: { type: 'header_env', headerName: 'X-API-Key', envVarName: 'VUBAVUBA_API_KEY', configured: false },
      extractionConfig: { format: 'json_feed', itemsPath: 'data.products' },
      lastScanAt: null,
      lastSuccessAt: null,
      lastError: 'Official partner API endpoint and credentials not configured.',
      consecutiveFailures: 0,
    },
    {
      id: 'con-carisoko',
      slug: 'carisoko-rwanda',
      name: 'Carisoko Rwanda',
      baseUrl: 'https://carisoko.com',
      endpointUrl: '',
      countryCode: 'RW',
      accessMode: 'authorized_public',
      status: 'unavailable',
      statusNote: 'Source unavailable: protected by HTTP 403 anti-bot challenge. Anti-bot bypass is disabled; requires authorized feed.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 80,
      maxRequestsPerMinute: 5,
      autoRetry: true,
      isEnabled: false,
      authConfig: { type: 'none', configured: false },
      extractionConfig: { format: 'json_ld' },
      lastScanAt: null,
      lastSuccessAt: null,
      lastError: 'HTTP 403 anti-bot challenge on carisoko.com.',
      consecutiveFailures: 0,
    },
  ];

  const settings: SystemSettings = {
    platformName: 'Rwanda MarketHub',
    tagline: 'Every Marketplace. One Search.',
    defaultCommissionPercent: 3.5,
    sponsoredPlacementEnabled: true,
    internalCheckoutEnabled: true,
    schedulerEnabled: false,
    activeAdBannerText: 'Multi-country East & Central Africa discovery active — compare local store prices, indicative FX rates, and cross-border delivery.',
  };

  return {
    countries,
    currencies,
    fxProviderConfig,
    deliveryDestinations,
    categories,
    subscriptionPlans,
    connectors,
    settings,
  };
}

// Standalone CLI execution when invoked via `npm run seed`
const isMain = process.argv[1]?.endsWith('seed.ts');
if (isMain) {
  (async () => {
    await import('dotenv/config');
    const { closePool, isPostgresConfigured, withTransaction } = await import('../server/db/pool.ts');
    if (!isPostgresConfigured()) {
      throw new Error('PostgreSQL environment variables must be configured to run database/seed.ts.');
    }
    const {
      countries,
      currencies,
      fxProviderConfig,
      deliveryDestinations,
      categories,
      subscriptionPlans,
      connectors,
      settings,
    } = buildCoreReferenceData();

    await withTransaction(async (client) => {
      for (const role of [
        { slug: 'super_admin', name: 'Super Admin', description: 'Full platform governance' },
        { slug: 'admin', name: 'Administrator', description: 'Country-scoped marketplace & vendor moderation' },
        { slug: 'vendor', name: 'Vendor', description: 'Verified merchant storefront' },
        { slug: 'customer', name: 'Customer', description: 'Buyer watchlist and alerts' },
        { slug: 'market_researcher', name: 'Market Researcher', description: 'Intelligence analyst' },
      ]) {
        await client.query(
          `INSERT INTO roles (slug, name, description) VALUES ($1, $2, $3)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name`,
          [role.slug, role.name, role.description],
        );
      }

      for (const curr of currencies) {
        await client.query(
          `INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
           VALUES ($1, $2, $3, $4, TRUE)
           ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, symbol = EXCLUDED.symbol, decimal_places = EXCLUDED.decimal_places`,
          [curr.code, curr.name, curr.symbol, curr.decimalPlaces],
        );
        await client.query(
          `INSERT INTO exchange_rates (base_currency, quote_currency, rate, source, fetched_at)
           VALUES ('RWF', $1, $2, $3, NOW())
           ON CONFLICT (base_currency, quote_currency) DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source, fetched_at = NOW()`,
          [curr.code, curr.rateFromRwf, curr.source],
        );
      }

      for (const c of countries) {
        await client.query(
          `INSERT INTO countries (
             code, name, default_currency, is_enabled, launch_phase,
             supported_currencies, vat_rate_percent, import_duty_percent, clearing_fee_usd,
             tax_label, delivery_notes, dial_code, sort_order
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (code) DO UPDATE SET
             name = EXCLUDED.name,
             default_currency = EXCLUDED.default_currency,
             supported_currencies = EXCLUDED.supported_currencies,
             vat_rate_percent = EXCLUDED.vat_rate_percent,
             import_duty_percent = EXCLUDED.import_duty_percent,
             clearing_fee_usd = EXCLUDED.clearing_fee_usd,
             tax_label = EXCLUDED.tax_label,
             delivery_notes = EXCLUDED.delivery_notes,
             dial_code = EXCLUDED.dial_code,
             sort_order = EXCLUDED.sort_order`,
          [
            c.code,
            c.name,
            c.defaultCurrency,
            c.isEnabled,
            c.launchPhase,
            JSON.stringify(c.supportedCurrencies),
            c.taxConfig.vatRatePercent,
            c.taxConfig.importDutyPercent,
            c.taxConfig.clearingFeeUsd,
            c.taxConfig.taxLabel,
            c.deliveryNotes,
            c.dialCode,
            c.sortOrder,
          ],
        );

        for (const sc of c.supportedCurrencies) {
          await client.query(
            `INSERT INTO country_currencies (country_code, currency_code, is_default, is_active)
             VALUES ($1, $2, $3, TRUE)
             ON CONFLICT (country_code, currency_code) DO UPDATE SET is_default = EXCLUDED.is_default`,
            [c.code, sc, sc === c.defaultCurrency],
          );
        }
      }

      for (const d of deliveryDestinations) {
        await client.query(
          `INSERT INTO delivery_destinations (
             external_id, country_code, city_or_zone, region_type, base_shipping_fee,
             currency_code, estimated_days_min, estimated_days_max, carrier_name, cash_on_delivery, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (country_code, city_or_zone) DO UPDATE SET
             base_shipping_fee = EXCLUDED.base_shipping_fee,
             currency_code = EXCLUDED.currency_code,
             carrier_name = EXCLUDED.carrier_name`,
          [
            d.id,
            d.countryCode,
            d.cityOrZone,
            d.regionType,
            d.baseShippingFee,
            d.currencyCode,
            d.estimatedDaysMin,
            d.estimatedDaysMax,
            d.carrierName,
            d.cashOnDelivery,
            d.isActive,
          ],
        );
      }

      await client.query(
        `INSERT INTO fx_provider_configs (
           id, provider_name, endpoint_url, base_currency, refresh_interval_minutes,
           auth_header_env, is_enabled, last_status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [
          fxProviderConfig.id,
          fxProviderConfig.providerName,
          fxProviderConfig.endpointUrl,
          fxProviderConfig.baseCurrency,
          fxProviderConfig.refreshIntervalMinutes,
          fxProviderConfig.authHeaderEnv ?? null,
          fxProviderConfig.isEnabled,
          fxProviderConfig.lastStatus,
        ],
      );

      for (const cat of categories) {
        await client.query(
          `INSERT INTO product_categories (external_id, slug, name, sort_order)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, external_id = COALESCE(product_categories.external_id, EXCLUDED.external_id)`,
          [cat.id, cat.slug, cat.name, cat.sortOrder],
        );
      }

      for (const plan of subscriptionPlans) {
        await client.query(
          `INSERT INTO subscription_plans (id, name, target_audience, monthly_price_rwf, max_listings, csv_bulk_import, market_intel_access, commission_rate_percent)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, monthly_price_rwf = EXCLUDED.monthly_price_rwf`,
          [
            plan.id,
            plan.name,
            plan.targetAudience,
            plan.monthlyPriceRwf,
            plan.maxListings,
            plan.csvBulkImport,
            plan.marketIntelAccess,
            plan.commissionRatePercent,
          ],
        );
      }

      for (const con of connectors) {
        const mktRes = await client.query<{ id: number }>(
          `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, base_url = EXCLUDED.base_url
           RETURNING id`,
          [
            con.slug,
            con.name,
            con.baseUrl,
            con.countryCode,
            con.accessMode,
            con.status,
            con.statusNote,
            con.robotsTxtRespected,
          ],
        );
        const marketplaceId = mktRes.rows[0].id;
        await client.query(
          `INSERT INTO marketplace_connectors (
             external_id, marketplace_id, connector_key, endpoint_url, scan_interval_minutes,
             max_products_per_scan, max_requests_per_minute, auto_retry, is_enabled,
             last_health_status, auth_config_json, extraction_config_json, last_error, consecutive_failures
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14)
           ON CONFLICT (connector_key) DO NOTHING`,
          [
            con.id,
            marketplaceId,
            con.slug,
            con.endpointUrl,
            con.scanIntervalMinutes,
            con.maxProductsPerScan,
            con.maxRequestsPerMinute,
            con.autoRetry,
            con.isEnabled,
            con.status,
            JSON.stringify(con.authConfig),
            JSON.stringify(con.extractionConfig),
            con.lastError,
            con.consecutiveFailures,
          ],
        );
      }

      await client.query(
        `INSERT INTO system_settings (setting_key, setting_value)
         VALUES ('platform_settings', $1::jsonb)
         ON CONFLICT (setting_key) DO NOTHING`,
        [JSON.stringify(settings)],
      );
    });

    await closePool();
    console.log('[Seed] Multi-country PostgreSQL reference data seeded cleanly.');
  })().catch(async (err) => {
    console.error('[Seed] Failed:', err);
    const { closePool } = await import('../server/db/pool.ts');
    await closePool();
    process.exit(1);
  });
}
