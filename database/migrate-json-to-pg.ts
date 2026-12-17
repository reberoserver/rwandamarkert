import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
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
        `INSERT INTO countries (code, name, default_currency, is_enabled, launch_phase)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (code) DO UPDATE SET is_enabled = EXCLUDED.is_enabled, launch_phase = EXCLUDED.launch_phase`,
        [country.code, country.name, country.defaultCurrency, country.isEnabled, country.launchPhase],
      );
    }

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
        `INSERT INTO vendors (external_id, owner_user_id, business_name, registration_number, contact_email, contact_phone, country_code, city, verification_status, internal_checkout_enabled, subscription_plan_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (external_id) DO UPDATE SET verification_status = EXCLUDED.verification_status
         RETURNING id`,
        [
          v.id,
          ownerPgId,
          v.businessName,
          v.registrationNumber,
          v.contactEmail,
          v.contactPhone,
          v.countryCode,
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
        `INSERT INTO stores (external_id, vendor_id, name, slug, description, website_url, location_label, country_code, is_active, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (slug) DO UPDATE SET external_id = COALESCE(stores.external_id, EXCLUDED.external_id)
         RETURNING id`,
        [s.id, vPgId, s.name, s.slug, s.description, s.websiteUrl, s.locationLabel, s.countryCode, s.isActive, s.createdAt],
      );
      storeMap.set(s.id, res.rows[0].id);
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

      const res = await client.query<{ id: number }>(
        `INSERT INTO product_listings (
           external_id, product_id, marketplace_id, store_id, external_listing_id,
           seller_name, seller_location, country_code, raw_title, product_url, image_url,
           condition, availability, stock_quantity, current_price, original_price, currency_code,
           data_provenance, purchase_channel, is_sponsored, is_approved, is_reported, report_reason,
           last_scanned_at, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
         ON CONFLICT (external_id) DO UPDATE SET current_price = EXCLUDED.current_price, last_scanned_at = EXCLUDED.last_scanned_at
         RETURNING id`,
        [
          l.id,
          prodPgId,
          mktPgId,
          storePgId,
          l.externalListingId ?? null,
          l.sellerName,
          l.sellerLocation,
          l.countryCode,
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
           external_id, listing_id, product_id, previous_price, new_price, price,
           original_currency, currency_code, normalized_currency, normalized_rwf, source,
           availability_before, availability_after, recorded_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          h.id,
          lstPgId,
          prodPgId,
          h.previousPrice ?? null,
          h.newPrice ?? h.price,
          h.price,
          h.originalCurrency ?? h.currencyCode,
          h.currencyCode,
          h.normalizedCurrency ?? 'RWF',
          h.normalizedRwf,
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

migrateJsonToPostgres().catch(async (err) => {
  console.error('[MigrateJSON] Failed:', err);
  await closePool();
  process.exit(1);
});
