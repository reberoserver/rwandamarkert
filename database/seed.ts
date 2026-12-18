import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BusinessIntelligencePlan,
  Category,
  CountryRegion,
  CurrencyInfo,
  DeliveryDestination,
  FxProviderConfig,
  MarketplaceConnector,
  SubscriptionPlan,
  SystemSettings,
} from '../shared/types.ts';
import { buildRegionalConnectors } from '../server/connectors/regional-registry.ts';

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
    { id: 'cat-fashion', slug: 'fashion-clothing', name: 'Fashion & Clothing', sortOrder: 7 },
    { id: 'cat-shoes', slug: 'shoes-accessories', name: 'Shoes & Bags', sortOrder: 8 },
    { id: 'cat-beauty', slug: 'beauty-personal-care', name: 'Beauty & Personal Care', sortOrder: 9 },
    { id: 'cat-baby', slug: 'baby-childrens-products', name: "Baby & Children's Products", sortOrder: 10 },
    { id: 'cat-sports', slug: 'sports-outdoor', name: 'Sports & Outdoor', sortOrder: 11 },
    { id: 'cat-automotive', slug: 'automotive-accessories', name: 'Automotive Accessories', sortOrder: 12 },
    { id: 'cat-tools', slug: 'tools-hardware', name: 'Tools & Hardware', sortOrder: 13 },
    { id: 'cat-toys', slug: 'toys-hobbies', name: 'Toys & Hobbies', sortOrder: 14 },
    { id: 'cat-office', slug: 'office-supplies', name: 'Office Supplies', sortOrder: 15 },
    { id: 'cat-pets', slug: 'pet-supplies', name: 'Pet Supplies', sortOrder: 16 },
  ];

  const subscriptionPlans: SubscriptionPlan[] = [
    {
      id: 'plan-free-trial',
      name: 'Free Trial',
      targetAudience: '30-day East Africa merchant evaluation',
      monthlyPriceRwf: 0,
      maxListings: 20,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 4.5,
      tier: 'free_trial',
      listingVisibility: 'standard',
      trialDays: 30,
      feedIntegrationsEnabled: true,
      maxVariantsPerProduct: 5,
      isActive: true,
    },
    {
      id: 'plan-basic',
      name: 'Basic',
      targetAudience: 'For independent local shops & verified stores',
      monthlyPriceRwf: 18000,
      maxListings: 75,
      csvBulkImport: true,
      marketIntelAccess: false,
      commissionRatePercent: 4.0,
      tier: 'basic',
      listingVisibility: 'standard',
      trialDays: 0,
      feedIntegrationsEnabled: false,
      maxVariantsPerProduct: 10,
      isActive: true,
    },
    {
      id: 'plan-professional',
      name: 'Professional',
      targetAudience: 'For multi-channel East African retailers',
      monthlyPriceRwf: 48000,
      maxListings: 500,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 3.0,
      tier: 'professional',
      listingVisibility: 'priority',
      trialDays: 0,
      feedIntegrationsEnabled: true,
      maxVariantsPerProduct: 25,
      isActive: true,
    },
    {
      id: 'plan-enterprise',
      name: 'Enterprise',
      targetAudience: 'For cross-border distributors & retail chains',
      monthlyPriceRwf: 120000,
      maxListings: 5000,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 1.8,
      tier: 'enterprise',
      listingVisibility: 'featured',
      trialDays: 0,
      feedIntegrationsEnabled: true,
      maxVariantsPerProduct: 100,
      isActive: true,
    },
  ];

  const businessIntelligencePlans: BusinessIntelligencePlan[] = [
    {
      id: 'bi-free-preview',
      slug: 'bi-free-preview',
      name: 'Market Explorer',
      targetAudience: 'Public market overview & live price comparisons',
      monthlyPriceRwf: 0,
      monthlyPriceUsd: 0,
      reportsEnabled: false,
      csvExportEnabled: false,
      apiExportEnabled: false,
      maxCountries: 1,
      historyWindowDays: 14,
      features: [
        '10-pillar market intelligence overview',
        '14-day public trend window',
        'Data quality & freshness badges',
      ],
      isActive: true,
    },
    {
      id: 'bi-analyst-pro',
      slug: 'bi-analyst-pro',
      name: 'East Africa Retail Analyst',
      targetAudience: 'For brand managers, procurement teams, and market researchers',
      monthlyPriceRwf: 85000,
      monthlyPriceUsd: 62,
      reportsEnabled: true,
      csvExportEnabled: true,
      apiExportEnabled: false,
      maxCountries: 6,
      historyWindowDays: 180,
      features: [
        'All 8 executive business reports',
        'Unlimited CSV report downloads',
        '6 East African country comparisons',
        '180-day historical price movement',
        'Import arbitrage & shortage alerts',
      ],
      isActive: true,
    },
    {
      id: 'bi-enterprise-intel',
      slug: 'bi-enterprise-intel',
      name: 'Enterprise Market Intelligence',
      targetAudience: 'For retail chains, distributors, banks, and regional trade bodies',
      monthlyPriceRwf: 240000,
      monthlyPriceUsd: 175,
      reportsEnabled: true,
      csvExportEnabled: true,
      apiExportEnabled: true,
      maxCountries: 20,
      historyWindowDays: 365,
      features: [
        'All 8 executive business reports',
        'Unlimited CSV & structured JSON exports',
        'Full EAC + Great Lakes historical archive',
        'Seller pricing dispersion & rank benchmarks',
        'Dedicated regional analyst support',
      ],
      isActive: true,
    },
  ];

  const connectors: MarketplaceConnector[] = buildRegionalConnectors(now);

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
    businessIntelligencePlans,
    connectors,
    settings,
  };
}

// Standalone CLI execution when invoked via `npm run seed` or `node dist-server/seed.mjs`
function isDirectSeedRun(): boolean {
  if (process.env.RMH_BUNDLE_ENTRY && process.env.RMH_BUNDLE_ENTRY !== 'seed') {
    return false;
  }
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectSeedRun()) {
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
      businessIntelligencePlans,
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
          `INSERT INTO subscription_plans (
             id, name, target_audience, monthly_price_rwf, max_listings, csv_bulk_import,
             market_intel_access, commission_rate_percent, tier, listing_visibility,
             trial_days, feed_integrations_enabled, max_variants_per_product, is_active
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             target_audience = EXCLUDED.target_audience,
             monthly_price_rwf = EXCLUDED.monthly_price_rwf,
             max_listings = EXCLUDED.max_listings,
             csv_bulk_import = EXCLUDED.csv_bulk_import,
             market_intel_access = EXCLUDED.market_intel_access,
             commission_rate_percent = EXCLUDED.commission_rate_percent,
             tier = EXCLUDED.tier,
             listing_visibility = EXCLUDED.listing_visibility,
             trial_days = EXCLUDED.trial_days,
             feed_integrations_enabled = EXCLUDED.feed_integrations_enabled,
             max_variants_per_product = EXCLUDED.max_variants_per_product,
             is_active = EXCLUDED.is_active`,
          [
            plan.id,
            plan.name,
            plan.targetAudience,
            plan.monthlyPriceRwf,
            plan.maxListings,
            plan.csvBulkImport,
            plan.marketIntelAccess,
            plan.commissionRatePercent,
            plan.tier ?? 'basic',
            plan.listingVisibility ?? 'standard',
            plan.trialDays ?? 0,
            Boolean(plan.feedIntegrationsEnabled),
            plan.maxVariantsPerProduct ?? 10,
            plan.isActive !== false,
          ],
        );
      }

      for (const biPlan of businessIntelligencePlans) {
        await client.query(
          `INSERT INTO business_intelligence_plans (
             id, slug, name, target_audience, monthly_price_rwf, monthly_price_usd,
             reports_enabled, csv_export_enabled, api_export_enabled,
             max_countries, history_window_days, features_json, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             target_audience = EXCLUDED.target_audience,
             monthly_price_rwf = EXCLUDED.monthly_price_rwf,
             monthly_price_usd = EXCLUDED.monthly_price_usd,
             reports_enabled = EXCLUDED.reports_enabled,
             csv_export_enabled = EXCLUDED.csv_export_enabled,
             api_export_enabled = EXCLUDED.api_export_enabled,
             max_countries = EXCLUDED.max_countries,
             history_window_days = EXCLUDED.history_window_days,
             features_json = EXCLUDED.features_json,
             is_active = EXCLUDED.is_active`,
          [
            biPlan.id,
            biPlan.slug,
            biPlan.name,
            biPlan.targetAudience,
            biPlan.monthlyPriceRwf,
            biPlan.monthlyPriceUsd,
            biPlan.reportsEnabled,
            biPlan.csvExportEnabled,
            biPlan.apiExportEnabled,
            biPlan.maxCountries,
            biPlan.historyWindowDays,
            JSON.stringify(biPlan.features),
            biPlan.isActive,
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
             max_products_per_scan, max_requests_per_minute, auto_retry, max_retries, retry_backoff_seconds,
             is_enabled, is_demo_source, last_health_status, auth_config_json, extraction_config_json,
             compliance_json, last_tested_at, last_test_passed, last_error, consecutive_failures
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17, $18, $19, $20)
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
            con.maxRetries ?? 3,
            con.retryBackoffSeconds ?? 15,
            con.isEnabled,
            Boolean(con.isDemoSource),
            con.status,
            JSON.stringify(con.authConfig),
            JSON.stringify(con.extractionConfig),
            con.compliance ? JSON.stringify(con.compliance) : null,
            con.lastTestedAt ?? null,
            Boolean(con.lastTestPassed),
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

    const { seedInternationalTablesInPostgres } = await import('../server/imports/catalog-source.ts');
    await seedInternationalTablesInPostgres();

    await closePool();
    console.log('[Seed] Multi-country PostgreSQL reference data & international DEMO catalog seeded cleanly.');
  })().catch(async (err) => {
    console.error('[Seed] Failed:', err);
    const { closePool } = await import('../server/db/pool.ts');
    await closePool();
    process.exit(1);
  });
}
