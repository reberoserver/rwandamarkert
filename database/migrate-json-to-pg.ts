import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MarketHubDatabase } from '../server/repositories/types.ts';
import { closePool, isPostgresConfigured, withTransaction } from '../server/db/pool.ts';
import { buildCoreReferenceData } from './seed.ts';

const DEMO_EMAILS = new Set([
  'customer@markethub.rw',
  'vendor@kigalitech.rw',
  'hello@kivuroasters.rw',
  'analyst@markethub.rw',
]);

async function migrateJsonToPostgres() {
  if (!isPostgresConfigured()) {
    throw new Error('PostgreSQL must be configured before running JSON-to-PostgreSQL migration.');
  }

  const jsonPath = path.resolve(process.cwd(), process.env.JSON_DB_PATH || 'data/markethub-db.json');
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Legacy JSON file not found at ${jsonPath}`);
  }

  const skipDemo = process.argv.includes('--skip-demo') || process.env.NODE_ENV === 'production';
  const raw = fs.readFileSync(jsonPath, 'utf8');
  const legacy = JSON.parse(raw) as MarketHubDatabase;
  const defaults = buildCoreReferenceData();

  console.log(`[MigrateJSON] Importing ${jsonPath} into PostgreSQL (skipDemo=${skipDemo})...`);

  await withTransaction(async (client) => {
    for (const role of [
      { slug: 'super_admin', name: 'Super Admin', description: 'Full platform governance' },
      { slug: 'admin', name: 'Administrator', description: 'Marketplace & vendor moderation' },
      { slug: 'vendor', name: 'Vendor', description: 'Verified merchant storefront' },
      { slug: 'customer', name: 'Customer', description: 'Buyer watchlist and alerts' },
      { slug: 'market_researcher', name: 'Market Researcher', description: 'Intelligence analyst' },
    ]) {
      await client.query(
        `INSERT INTO roles (slug, name, description) VALUES ($1, $2, $3) ON CONFLICT (slug) DO NOTHING`,
        [role.slug, role.name, role.description],
      );
    }

    const currencies = legacy.currencies?.length ? legacy.currencies : defaults.currencies;
    for (const curr of currencies) {
      await client.query(
        `INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, symbol = EXCLUDED.symbol, decimal_places = EXCLUDED.decimal_places`,
        [curr.code, curr.name, curr.symbol, curr.decimalPlaces],
      );
      await client.query(
        `INSERT INTO exchange_rates (base_currency, quote_currency, rate, source, fetched_at)
         VALUES ('RWF', $1, $2, $3, $4)
         ON CONFLICT (base_currency, quote_currency) DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source`,
        [curr.code, curr.rateFromRwf, curr.source, curr.updatedAt || new Date().toISOString()],
      );
    }

    for (const country of legacy.countries?.length ? legacy.countries : defaults.countries) {
      await client.query(
        `INSERT INTO countries (
           code, name, default_currency, is_enabled, launch_phase,
           supported_currencies, vat_rate_percent, import_duty_percent, clearing_fee_usd,
           tax_label, delivery_notes, dial_code, sort_order
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (code) DO UPDATE SET
           is_enabled = EXCLUDED.is_enabled,
           launch_phase = EXCLUDED.launch_phase,
           default_currency = EXCLUDED.default_currency,
           supported_currencies = EXCLUDED.supported_currencies,
           vat_rate_percent = EXCLUDED.vat_rate_percent,
           import_duty_percent = EXCLUDED.import_duty_percent,
           clearing_fee_usd = EXCLUDED.clearing_fee_usd`,
        [
          country.code,
          country.name,
          country.defaultCurrency,
          country.isEnabled,
          country.launchPhase,
          JSON.stringify(country.supportedCurrencies ?? [country.defaultCurrency, 'USD']),
          country.taxConfig?.vatRatePercent ?? 18,
          country.taxConfig?.importDutyPercent ?? 25,
          country.taxConfig?.clearingFeeUsd ?? 15,
          country.taxConfig?.taxLabel ?? 'VAT',
          country.deliveryNotes ?? '',
          country.dialCode ?? '+250',
          country.sortOrder ?? 10,
        ],
      );
    }

    for (const dest of legacy.deliveryDestinations?.length ? legacy.deliveryDestinations : defaults.deliveryDestinations) {
      await client.query(
        `INSERT INTO delivery_destinations (
           external_id, country_code, city_or_zone, region_type, base_shipping_fee,
           currency_code, estimated_days_min, estimated_days_max, carrier_name, cash_on_delivery, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (country_code, city_or_zone) DO NOTHING`,
        [
          dest.id,
          dest.countryCode,
          dest.cityOrZone,
          dest.regionType,
          dest.baseShippingFee,
          dest.currencyCode,
          dest.estimatedDaysMin,
          dest.estimatedDaysMax,
          dest.carrierName,
          dest.cashOnDelivery,
          dest.isActive,
        ],
      );
    }

    const fxCfg = legacy.fxProviderConfig ?? defaults.fxProviderConfig;
    await client.query(
      `INSERT INTO fx_provider_configs (
         id, provider_name, endpoint_url, base_currency, refresh_interval_minutes,
         auth_header_env, is_enabled, last_sync_at, last_status, last_error
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO NOTHING`,
      [
        fxCfg.id,
        fxCfg.providerName,
        fxCfg.endpointUrl,
        fxCfg.baseCurrency,
        fxCfg.refreshIntervalMinutes,
        fxCfg.authHeaderEnv ?? null,
        fxCfg.isEnabled,
        fxCfg.lastSyncAt,
        fxCfg.lastStatus,
        fxCfg.lastError,
      ],
    );

    for (const plan of legacy.subscriptionPlans?.length ? legacy.subscriptionPlans : defaults.subscriptionPlans) {
      await client.query(
        `INSERT INTO subscription_plans (id, name, target_audience, monthly_price_rwf, max_listings, csv_bulk_import, market_intel_access, commission_rate_percent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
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

    if (legacy.adminCredentialHash) {
      await client.query(
        `INSERT INTO system_settings (setting_key, setting_value)
         VALUES ('admin_credential_hash', $1::jsonb)
         ON CONFLICT (setting_key) DO NOTHING`,
        [JSON.stringify(legacy.adminCredentialHash)],
      );
    }

    if (legacy.settings) {
      await client.query(
        `INSERT INTO system_settings (setting_key, setting_value)
         VALUES ('platform_settings', $1::jsonb)
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
        [JSON.stringify(legacy.settings)],
      );
    }

    const userMap = new Map<string, number>();
    for (const u of legacy.users || []) {
      if (skipDemo && DEMO_EMAILS.has(u.email.toLowerCase())) continue;
      const roleRes = await client.query<{ id: number }>('SELECT id FROM roles WHERE slug = $1', [u.role]);
      const roleId = roleRes.rows[0]?.id;
      if (!roleId) continue;

      const res = await client.query<{ id: number }>(
        `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (email) DO UPDATE SET external_id = COALESCE(users.external_id, EXCLUDED.external_id)
         RETURNING id`,
        [
          u.id,
          u.email.toLowerCase(),
          u.passwordHash,
          u.fullName,
          roleId,
          u.countryCode || 'RW',
          u.preferredCurrency || 'RWF',
          u.isActive,
          u.createdAt || new Date().toISOString(),
        ],
      );
      userMap.set(u.id, res.rows[0].id);
    }

    const categoryMap = new Map<string, number>();
    for (const cat of legacy.categories || defaults.categories) {
      const res = await client.query<{ id: number }>(
        `INSERT INTO product_categories (external_id, slug, name, sort_order)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO UPDATE SET external_id = COALESCE(product_categories.external_id, EXCLUDED.external_id)
         RETURNING id`,
        [cat.id, cat.slug, cat.name, cat.sortOrder],
      );
      categoryMap.set(cat.id, res.rows[0].id);
    }

    const vendorMap = new Map<string, number>();
    for (const v of legacy.vendors || []) {
      const ownerPgId = userMap.get(v.ownerUserId);
      if (!ownerPgId) continue;
      const res = await client.query<{ id: number }>(
        `INSERT INTO vendors (
           external_id, owner_user_id, business_name, registration_number, tax_id, contact_email, contact_phone,
           country_code, supported_countries, cross_border_enabled, city, verification_status,
           internal_checkout_enabled, subscription_plan_id, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (external_id) DO UPDATE SET
           verification_status = EXCLUDED.verification_status,
           supported_countries = EXCLUDED.supported_countries,
           cross_border_enabled = EXCLUDED.cross_border_enabled
         RETURNING id`,
        [
          v.id,
          ownerPgId,
          v.businessName,
          v.registrationNumber,
          v.taxId ?? null,
          v.contactEmail,
          v.contactPhone,
          v.countryCode,
          JSON.stringify(v.supportedCountries ?? [v.countryCode]),
          Boolean(v.crossBorderEnabled),
          v.city,
          v.verificationStatus,
          v.internalCheckoutEnabled,
          v.subscriptionPlanId || 'plan-starter',
          v.createdAt,
        ],
      );
      vendorMap.set(v.id, res.rows[0].id);
    }

    const storeMap = new Map<string, number>();
    for (const s of legacy.stores || []) {
      const vPgId = vendorMap.get(s.vendorId);
      if (!vPgId) continue;
      const res = await client.query<{ id: number }>(
        `INSERT INTO stores (
           external_id, vendor_id, name, slug, description, website_url, location_label,
           country_code, default_currency, delivery_destinations, is_active, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
         ON CONFLICT (slug) DO UPDATE SET
           external_id = COALESCE(stores.external_id, EXCLUDED.external_id),
           delivery_destinations = EXCLUDED.delivery_destinations,
           default_currency = COALESCE(EXCLUDED.default_currency, stores.default_currency)
         RETURNING id`,
        [
          s.id,
          vPgId,
          s.name,
          s.slug,
          s.description,
          s.websiteUrl,
          s.locationLabel,
          s.countryCode,
          s.defaultCurrency ?? null,
          JSON.stringify(s.deliveryDestinations ?? []),
          s.isActive,
          s.createdAt,
        ],
      );
      storeMap.set(s.id, res.rows[0].id);
    }

    for (const scope of legacy.adminCountryScopes || []) {
      const targetUserId = userMap.get(scope.userId);
      if (!targetUserId) continue;
      await client.query(
        `INSERT INTO admin_country_scopes (
           user_id, country_code, can_manage_settings, can_moderate_listings, can_verify_vendors, can_manage_connectors
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id, country_code) DO UPDATE SET
           can_manage_settings = EXCLUDED.can_manage_settings,
           can_moderate_listings = EXCLUDED.can_moderate_listings,
           can_verify_vendors = EXCLUDED.can_verify_vendors,
           can_manage_connectors = EXCLUDED.can_manage_connectors`,
        [
          targetUserId,
          scope.countryCode,
          scope.canManageSettings,
          scope.canModerateListings,
          scope.canVerifyVendors,
          scope.canManageConnectors,
        ],
      );
    }

    const marketplaceMap = new Map<string, number>();
    const connectorMap = new Map<string, number>();
    for (const c of legacy.connectors || defaults.connectors) {
      const mRes = await client.query<{ id: number }>(
        `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (slug) DO UPDATE SET status = EXCLUDED.status, status_note = EXCLUDED.status_note
         RETURNING id`,
        [c.slug, c.name, c.baseUrl, c.countryCode, c.accessMode, c.status, c.statusNote, c.robotsTxtRespected],
      );
      const mktId = mRes.rows[0].id;
      marketplaceMap.set(c.id, mktId);

      const cRes = await client.query<{ id: number }>(
        `INSERT INTO marketplace_connectors (
           external_id, marketplace_id, connector_key, endpoint_url, scan_interval_minutes,
           max_products_per_scan, max_requests_per_minute, auto_retry, is_enabled, last_scan_at,
           last_health_status, auth_config_json, extraction_config_json, last_success_at, last_error, consecutive_failures
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16)
         ON CONFLICT (connector_key) DO UPDATE SET external_id = COALESCE(marketplace_connectors.external_id, EXCLUDED.external_id)
         RETURNING id`,
        [
          c.id,
          mktId,
          c.slug,
          c.endpointUrl,
          c.scanIntervalMinutes,
          c.maxProductsPerScan,
          c.maxRequestsPerMinute,
          c.autoRetry,
          c.isEnabled,
          c.lastScanAt,
          c.status,
          JSON.stringify(c.authConfig || { type: 'none' }),
          JSON.stringify(c.extractionConfig || { format: 'json_feed' }),
          c.lastSuccessAt || null,
          c.lastError || null,
          c.consecutiveFailures || 0,
        ],
      );
      connectorMap.set(c.id, cRes.rows[0].id);
    }

    const productMap = new Map<string, number>();
    for (const p of legacy.products || []) {
      const catId = categoryMap.get(p.categoryId) ?? [...categoryMap.values()][0];
      if (!catId) continue;
      const res = await client.query<{ id: number }>(
        `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, search_count, view_count, is_approved, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14)
         ON CONFLICT (canonical_slug) DO UPDATE SET external_id = COALESCE(products.external_id, EXCLUDED.external_id)
         RETURNING id`,
        [
          p.id,
          p.canonicalSlug,
          p.name,
          p.brand,
          p.modelCode,
          p.normalizedSpecsKey,
          catId,
          p.description,
          JSON.stringify(p.specs || {}),
          p.searchCount || 0,
          p.viewCount || 0,
          p.isApproved,
          p.createdAt,
          p.updatedAt,
        ],
      );
      const prodPgId = res.rows[0].id;
      productMap.set(p.id, prodPgId);

      for (let i = 0; i < (p.images || []).length; i++) {
        await client.query(
          `INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order)
           SELECT $1, $2, $3, $4, $5
           WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_id = $1 AND image_url = $2)`,
          [prodPgId, p.images[i], p.name, i === 0, i],
        );
      }
    }

    const listingMap = new Map<string, number>();
    for (const l of legacy.listings || []) {
      const prodPgId = productMap.get(l.productId);
      if (!prodPgId) continue;
      const mktPgId = marketplaceMap.get(l.marketplaceId) ?? null;
      const storePgId = l.storeId ? storeMap.get(l.storeId) ?? null : null;
      const sellerPgId = l.sellerId ? vendorMap.get(l.sellerId) ?? null : null;
      const sellerCountry = l.sellerCountryCode || l.countryCode || 'RW';
      const availableCountries = l.availableCountries?.length ? l.availableCountries : [sellerCountry];
      const deliveryDestinations = l.deliveryDestinations ?? [];

      const res = await client.query<{ id: number }>(
        `INSERT INTO product_listings (
           external_id, product_id, marketplace_id, store_id, seller_id, external_listing_id,
           seller_name, seller_location, country_code, seller_country_code,
           available_countries, delivery_destinations, listing_type,
           raw_title, product_url, image_url, condition, availability, stock_quantity,
           current_price, original_price, currency_code, data_provenance, purchase_channel,
           is_sponsored, is_approved, is_reported, report_reason,
           last_verified_at, last_scanned_at, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)
         ON CONFLICT (external_id) DO UPDATE SET
           current_price = EXCLUDED.current_price,
           last_verified_at = EXCLUDED.last_verified_at,
           last_scanned_at = EXCLUDED.last_scanned_at,
           available_countries = EXCLUDED.available_countries,
           delivery_destinations = EXCLUDED.delivery_destinations,
           listing_type = EXCLUDED.listing_type
         RETURNING id`,
        [
          l.id,
          prodPgId,
          mktPgId,
          storePgId,
          sellerPgId,
          l.externalListingId ?? null,
          l.sellerName,
          l.sellerLocation,
          l.countryCode,
          sellerCountry,
          JSON.stringify(availableCountries),
          JSON.stringify(deliveryDestinations),
          l.listingType ?? 'local_stock',
          l.rawTitle,
          l.productUrl,
          l.imageUrl ?? null,
          l.condition,
          l.availability,
          l.stockQuantity,
          l.currentPrice,
          l.originalPrice,
          l.currencyCode,
          l.dataProvenance,
          l.purchaseChannel,
          l.isSponsored,
          l.isApproved,
          Boolean(l.isReported),
          l.reportReason ?? null,
          l.lastVerifiedAt ?? l.lastScannedAt,
          l.lastScannedAt,
          l.createdAt,
        ],
      );
      listingMap.set(l.id, res.rows[0].id);
    }

    for (const h of legacy.priceHistory || []) {
      const lstPgId = listingMap.get(h.listingId);
      const prodPgId = productMap.get(h.productId);
      if (!lstPgId || !prodPgId) continue;
      await client.query(
        `INSERT INTO price_history (
           external_id, listing_id, product_id, country_code, previous_price, new_price, price,
           original_currency, currency_code, normalized_currency, normalized_rwf, normalized_usd, fx_rate_snapshot, source,
           availability_before, availability_after, recorded_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          h.id,
          lstPgId,
          prodPgId,
          h.countryCode ?? 'RW',
          h.previousPrice ?? null,
          h.newPrice ?? h.price,
          h.price,
          h.originalCurrency ?? h.currencyCode,
          h.currencyCode,
          h.normalizedCurrency ?? 'RWF',
          h.normalizedRwf,
          h.normalizedUsd ?? null,
          h.fxRateSnapshot ?? null,
          h.source ?? 'legacy_json_migration',
          h.availabilityBefore ?? null,
          h.availabilityAfter ?? null,
          h.recordedAt,
        ],
      );
    }

    for (const a of legacy.auditLogs || []) {
      await client.query(
        `INSERT INTO audit_logs (external_id, actor_email, action, target_type, target_id, details_json, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
         ON CONFLICT DO NOTHING`,
        [a.id, a.actorEmail, a.action, a.targetType, a.targetId, JSON.stringify({ details: a.details }), a.createdAt],
      );
    }
  });

  await closePool();
  console.log('[MigrateJSON] Safely migrated legacy JSON data into PostgreSQL.');
}

function isDirectJsonMigrateRun(): boolean {
  if (process.env.RMH_BUNDLE_ENTRY && process.env.RMH_BUNDLE_ENTRY !== 'migrate-json-to-pg') {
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

if (isDirectJsonMigrateRun()) {
  migrateJsonToPostgres().catch(async (err) => {
    console.error('[MigrateJSON] Failed:', err);
    await closePool();
    process.exit(1);
  });
}
