import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BiSubscriptionStatus,
  BusinessIntelAccessStatus,
  BusinessReportKey,
  ConnectorAuthConfig,
  ConnectorExtractionConfig,
  CountryCode,
  CurrencyCode,
  DiscoveryCategoryConfig,
  EastAfricaImportCountry,
  ListingType,
  MarketplaceConnector,
  ProductCondition,
  ProductVariantOption,
  RwandaShippingStatus,
  SubscriptionPlan,
  SweepImportStatus,
  SweepPublishMode,
  SweepRoundingMode,
  UserRole,
  VendorIntegrationPlatform,
  VendorVerificationDocument,
} from './shared/types.ts';
import {
  areDemoAccountsEnabled,
  assertProductionSecurityConfig,
  hasCountryPermission,
  hashPassword,
  loginGuard,
  requireAuth,
  requireRoles,
  signSessionToken,
  toPublicUser,
  verifyPassword,
  verifySessionToken,
  type AuthedRequest,
} from './server/auth.ts';
import {
  computeProductMatchScore,
  normalizeProductTitle,
  resolveAndValidateExternalUrl,
} from './server/domain.ts';
import {
  buildMarketIntelligence,
  buildPriceHistorySummary,
  buildRegionalProductComparison,
} from './server/comparison-engine.ts';
import {
  buildBusinessReports,
  buildIntelligenceDashboard,
  exportBusinessReportCsv,
} from './server/intelligence-engine.ts';
import { evaluateProductMatch, generateMarketIntelligenceBrief } from './server/ai.ts';
import {
  getDemoRwandaPartnerFeed,
  runConnectorScan,
  testConnector,
  validateConnectorAuthEnvName,
} from './server/scanner.ts';
import { fetchExchangeRatesFromProvider, isFxStale } from './server/services/fx.ts';
import { DevPreviewRepository } from './server/repositories/dev-preview.ts';
import { isPostgresConfigured } from './server/db/pool.ts';
import { getRepository, setRepositoryForTest, type MarketHubRepository } from './server/storage.ts';
import {
  calculateInternationalLandedCost,
  filterAndSortInternationalCatalog,
  isEastAfricaImportCountry,
} from './server/imports/estimator.ts';
import {
  fetchAliExpressProductDetail,
  fetchAliExpressAffiliateCategories,
  generateAliExpressAffiliateLink,
  inspectAliExpressAutonomousCredentials,
  queryAliExpressProductShipping,
  searchAliExpressAffiliateProducts,
  testAliExpressGatewayConnection,
} from './server/imports/aliexpress-adapter.ts';
import {
  getUnifiedInternationalProductById,
  hydrateSweepStoreFromPostgres,
  listUnifiedInternationalCategories,
  listUnifiedInternationalProducts,
  listUnifiedSuppliers,
  persistSupplierStateToPostgres,
} from './server/imports/catalog-source.ts';
import { computeSweepAnalytics } from './server/imports/markup.ts';
import { getInternationalImportsStore } from './server/imports/store.ts';
import {
  acquirePersistentWorkerLock,
  approveSweepItem,
  deleteSweepItem,
  editSweepItem,
  executeProductSweep,
  persistSweepStateToPostgres,
  publishSweepItem,
  recoverStaleRunsAndRetryFailedJobs,
  rejectSweepItem,
  releasePersistentWorkerLock,
  repairMissingImportCatalogLinks,
  resolveExceptionItem,
  retryFailedDiscoveryRun,
  reverifySweepItemRwandaShipping,
  runAutonomousDiscoveryCycle,
  runImportVisibilityDiagnostics,
  runSweepMonitoringCycle,
  updateSweepConfiguration,
} from './server/imports/sweep-service.ts';
import {
  listCanonicalCategories,
  listCanonicalProductsForMatching,
} from './server/imports/unified-publisher.ts';
import {
  fetchAuthorizedMerchantFeed,
  parseMerchantIntegrationPayload,
  resolveSafeUploadFile,
  saveValidatedVendorUpload,
} from './server/vendor-portal.ts';

const VALID_LISTING_TYPES: ListingType[] = [
  'local_stock',
  'cross_border',
  'international_import',
  'authorized_feed',
];

const VALID_VENDOR_INTEGRATION_PLATFORMS: VendorIntegrationPlatform[] = [
  'woocommerce',
  'shopify',
  'authorized_json_feed',
];

const SAFE_INTERNAL_UPLOAD_PATH_RE = /^\/api\/uploads\/[a-z0-9][a-z0-9._-]{3,120}\.(png|jpg|jpeg|webp|pdf)$/i;

async function validateMediaOrUploadUrl(rawUrl: string): Promise<{ valid: boolean; reason?: string }> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true };
  if (SAFE_INTERNAL_UPLOAD_PATH_RE.test(trimmed)) return { valid: true };
  return resolveAndValidateExternalUrl(trimmed, { allowLocalhost: false });
}

async function syncFxIfStale(repo: MarketHubRepository): Promise<void> {
  try {
    const state = await repo.getFxState();
    const { fxProviderConfig, currencies } = state;
    if (!fxProviderConfig.isEnabled || !fxProviderConfig.endpointUrl) return;
    if (!isFxStale(fxProviderConfig.lastSyncAt, fxProviderConfig.refreshIntervalMinutes)) return;

    const result = await fetchExchangeRatesFromProvider(fxProviderConfig, currencies);
    await repo.applySyncedFxRates('system:fx-scheduler', {
      currencies: result.updatedCurrencies,
      historyEntries: result.historyEntries,
      status: 'healthy',
      error: null,
      syncedAt: result.syncedAt,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'FX provider sync unavailable.';
    try {
      await repo.applySyncedFxRates('system:fx-scheduler', {
        status: 'stale',
        error: msg,
      });
    } catch {
      // Ignore secondary persistence failure on startup
    }
  }
}

function sanitizeErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message || fallback;
  if (/password|postgres:|postgresql:|database_url|econnrefused/i.test(msg)) {
    return fallback;
  }
  return msg;
}

const VALID_ACCESS_MODES: MarketplaceConnector['accessMode'][] = [
  'official_api',
  'authorized_feed',
  'xml_feed',
  'authorized_public',
  'csv_import',
  'shopify_integration',
  'woocommerce_integration',
  'merchant_feed',
  'vendor_portal',
];

const VALID_EXTRACTION_FORMATS: ConnectorExtractionConfig['format'][] = [
  'official_api_json',
  'json_feed',
  'xml_feed',
  'json_ld',
  'shopify_json',
  'woocommerce_store',
  'csv_url',
  'merchant_feed',
  'vendor_portal',
];

const VALID_AUTH_STATUSES = ['authorized', 'awaiting_authorization', 'restricted', 'demo_only'] as const;

const VALID_AUTH_TYPES: ConnectorAuthConfig['type'][] = [
  'none',
  'bearer_env',
  'header_env',
  'query_env',
  'basic_env',
];

function parseConnectorAuthConfig(raw: unknown): { ok: true; value?: ConnectorAuthConfig } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== 'object') return { ok: false, error: 'Invalid authConfig payload.' };

  const obj = raw as Record<string, unknown>;
  const type = String(obj.type ?? 'none') as ConnectorAuthConfig['type'];
  if (!VALID_AUTH_TYPES.includes(type)) {
    return { ok: false, error: 'Unsupported connector authentication type.' };
  }

  const envVarName = obj.envVarName ? String(obj.envVarName).trim() : undefined;
  const envCheck = validateConnectorAuthEnvName(envVarName);
  if (!envCheck.valid) {
    return { ok: false, error: envCheck.reason ?? 'Invalid credential environment variable name.' };
  }

  if (type !== 'none' && !envVarName) {
    return { ok: false, error: 'envVarName is required when connector authentication is enabled.' };
  }

  return {
    ok: true,
    value: {
      type,
      envVarName,
      headerName: obj.headerName ? String(obj.headerName).trim().slice(0, 64) : undefined,
      queryParamName: obj.queryParamName ? String(obj.queryParamName).trim().slice(0, 64) : undefined,
      configured: Boolean(envVarName && process.env[envVarName]?.trim()),
    },
  };
}

function parseConnectorExtractionConfig(
  raw: unknown,
): { ok: true; value?: ConnectorExtractionConfig } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== 'object') return { ok: false, error: 'Invalid extractionConfig payload.' };

  const obj = raw as Record<string, unknown>;
  const format = String(obj.format ?? 'json_feed') as ConnectorExtractionConfig['format'];
  if (!VALID_EXTRACTION_FORMATS.includes(format)) {
    return { ok: false, error: 'Unsupported connector extraction format.' };
  }

  const pickStr = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : undefined);

  return {
    ok: true,
    value: {
      format,
      itemsPath: pickStr(obj.itemsPath),
      titleField: pickStr(obj.titleField),
      priceField: pickStr(obj.priceField),
      currencyField: pickStr(obj.currencyField),
      urlField: pickStr(obj.urlField),
      idField: pickStr(obj.idField),
      imageField: pickStr(obj.imageField),
      availabilityField: pickStr(obj.availabilityField),
      descriptionField: pickStr(obj.descriptionField),
      brandField: pickStr(obj.brandField),
      categoryField: pickStr(obj.categoryField),
      conditionField: pickStr(obj.conditionField),
      sellerField: pickStr(obj.sellerField),
    },
  };
}

export async function createMarketHubApp(options: {
  repo?: MarketHubRepository;
  serveClientAssets?: boolean;
} = {}): Promise<{ app: express.Express; repo: MarketHubRepository }> {
  try {
    assertProductionSecurityConfig();
  } catch (err) {
    console.warn(
      '[AI Studio] SESSION_SECRET not configured — generating ephemeral runtime secret:',
      err instanceof Error ? err.message : err,
    );
    process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  }

  let repo: MarketHubRepository;
  if (options.repo) {
    repo = options.repo;
  } else {
    try {
      repo = getRepository();
    } catch (err) {
      console.warn(
        '[AI Studio] PostgreSQL not configured — falling back to in-memory DevPreviewRepository:',
        err instanceof Error ? err.message : err,
      );
      repo = new DevPreviewRepository();
      setRepositoryForTest(repo);
    }

    if (repo.mode === 'postgresql') {
      const health = await repo.healthCheck();
      if (!health.ok) {
        console.warn(
          '[AI Studio] PostgreSQL is unreachable — falling back to in-memory DevPreviewRepository:',
          health.error ?? 'connection failed',
        );
        repo = new DevPreviewRepository();
        setRepositoryForTest(repo);
      }
    }
  }

  let pgImportsHydrated = false;
  async function ensureImportsHydrated(force = false): Promise<void> {
    if (repo.mode !== 'postgresql' || !isPostgresConfigured()) return;
    if (force || !pgImportsHydrated) {
      await hydrateSweepStoreFromPostgres(getInternationalImportsStore());
      pgImportsHydrated = true;
    }
  }

  await ensureImportsHydrated();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  const asyncHandler =
    (fn: (req: AuthedRequest, res: express.Response, next: express.NextFunction) => Promise<void>) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      Promise.resolve(fn(req as AuthedRequest, res, next)).catch((err) => {
        console.error('[API Error]', err);
        const message = sanitizeErrorMessage(err, 'Internal server error.');
        const isDbFailure = err instanceof Error && /econnrefused|postgres|timeout|pool/i.test(err.message);
        res.status(isDbFailure ? 503 : 500).json({ error: message });
      });
    };

  // In-memory rate limiter for auth & sensitive endpoints
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const rateLimit =
    (maxRequests: number, windowMs: number) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = req.ip || 'unknown';
      const now = Date.now();
      const bucket = rateBuckets.get(ip);
      if (!bucket || bucket.resetAt < now) {
        rateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }
      if (bucket.count >= maxRequests) {
        res.status(429).json({ error: 'Too many requests. Please pause briefly and try again.' });
        return;
      }
      bucket.count += 1;
      next();
    };

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const health = await repo.healthCheck();
      if (!health.ok) {
        res.status(503).json({
          ok: false,
          service: 'Rwanda MarketHub API',
          storageMode: health.mode,
          error: 'Database connection unavailable.',
        });
        return;
      }
      res.json({
        ok: true,
        service: 'Rwanda MarketHub API',
        storageMode: health.mode,
        latencyMs: health.latencyMs ?? 0,
      });
    }),
  );

  // Authorized local partner JSON feed endpoint for live scanner testing
  app.get('/api/feeds/demo-rwanda-partner', (_req, res) => {
    res.json({
      source: 'Rwanda Authorized Partner JSON Feed',
      updatedAt: new Date().toISOString(),
      items: getDemoRwandaPartnerFeed(),
    });
  });

  // Public bootstrap payload (no credentials or private PII)
  app.get(
    '/api/bootstrap',
    asyncHandler(async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const payload = await repo.getBootstrapData();
      res.json(payload);
    }),
  );

  // Public product search & filtering
  app.get(
    '/api/products',
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const q = String(req.query.q ?? '').trim();
      const categorySlug = String(req.query.category ?? '').trim();
      const brand = String(req.query.brand ?? '').trim();
      const country = String(req.query.country ?? '').trim().toUpperCase() as CountryCode | '';
      const localOnly = String(req.query.localOnly ?? '') === 'true';
      const condition = String(req.query.condition ?? '').trim() as ProductCondition | '';
      const availability = String(req.query.availability ?? '').trim();
      const seller = String(req.query.seller ?? '').trim();
      const currency = (String(req.query.currency ?? 'RWF').toUpperCase() as CurrencyCode) || 'RWF';
      const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
      const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
      const sort = String(req.query.sort ?? 'popular');

      const items = await repo.searchProducts({
        q,
        categorySlug,
        brand,
        country,
        localOnly,
        condition,
        availability,
        seller,
        currency,
        minPrice,
        maxPrice,
        sort,
      });
      res.json({ items });
    }),
  );

  app.get(
    '/api/products/:id',
    asyncHandler(async (req, res) => {
      const currency = (String(req.query.currency ?? 'RWF').toUpperCase() as CurrencyCode) || 'RWF';
      const country = String(req.query.country ?? '').trim().toUpperCase() as CountryCode | '';
      const detail = await repo.getProductDetail(String(req.params.id), currency, country);
      if (!detail) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const bootstrap = await repo.getBootstrapData();
      const allProductListings = bootstrap.listings.filter(
        (l) => l.productId === detail.product.id && l.isApproved,
      );
      const allProductHistory = await repo.getPriceHistory(detail.product.id);
      const destCode: CountryCode = country || 'RW';
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const intlCountryCfg = isEastAfricaImportCountry(String(destCode))
        ? importsStore.getCountryConfig(String(destCode) as 'RW' | 'KE' | 'UG' | 'TZ' | 'BI' | 'CD')
        : undefined;
      const unifiedIntlProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: bootstrap.currencies,
      });
      const unifiedIntlSuppliers = listUnifiedSuppliers(importsStore, unifiedIntlProducts);

      const regionalComparison = buildRegionalProductComparison({
        product: detail.product,
        listings: allProductListings,
        history: allProductHistory,
        destinationCountry: destCode,
        displayCurrency: currency,
        countries: bootstrap.countries,
        currencies: bootstrap.currencies,
        deliveryDestinations: bootstrap.deliveryDestinations,
        internationalProducts: unifiedIntlProducts,
        internationalSuppliers: unifiedIntlSuppliers,
        internationalCountryConfig: intlCountryCfg,
      });

      const historySummary = buildPriceHistorySummary(
        detail.history,
        detail.listings,
        currency,
        bootstrap.currencies,
      );

      res.json({
        ...detail,
        regionalComparison,
        historySummary,
      });
    }),
  );

  // Regional Comparison API (RW, KE, UG, TZ, International Imports + Comparability Guard)
  app.get(
    '/api/products/:id/comparison',
    asyncHandler(async (req, res) => {
      const currency = (String(req.query.currency ?? 'RWF').toUpperCase() as CurrencyCode) || 'RWF';
      const destination = (String(req.query.destination ?? req.query.country ?? 'RW')
        .trim()
        .toUpperCase() || 'RW') as CountryCode;

      const bootstrap = await repo.getBootstrapData();
      const idOrSlug = String(req.params.id);
      const product = bootstrap.products.find(
        (p) => p.id === idOrSlug || p.canonicalSlug === idOrSlug,
      );
      if (!product) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const allProductListings = bootstrap.listings.filter(
        (l) => l.productId === product.id && l.isApproved,
      );
      const allProductHistory = await repo.getPriceHistory(product.id);
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const intlCountryCfg = isEastAfricaImportCountry(String(destination))
        ? importsStore.getCountryConfig(String(destination) as 'RW' | 'KE' | 'UG' | 'TZ' | 'BI' | 'CD')
        : undefined;
      const unifiedIntlProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: bootstrap.currencies,
      });
      const unifiedIntlSuppliers = listUnifiedSuppliers(importsStore, unifiedIntlProducts);

      const comparison = buildRegionalProductComparison({
        product,
        listings: allProductListings,
        history: allProductHistory,
        destinationCountry: destination,
        displayCurrency: currency,
        countries: bootstrap.countries,
        currencies: bootstrap.currencies,
        deliveryDestinations: bootstrap.deliveryDestinations,
        internationalProducts: unifiedIntlProducts,
        internationalSuppliers: unifiedIntlSuppliers,
        internationalCountryConfig: intlCountryCfg,
      });

      res.json({
        comparison,
        history: allProductHistory,
      });
    }),
  );

  // Market Intelligence Overview (cheapest/highest verified sellers, trends, rising demand, limited stock)
  app.get(
    '/api/intelligence/overview',
    asyncHandler(async (req, res) => {
      const currency = (String(req.query.currency ?? 'RWF').toUpperCase() as CurrencyCode) || 'RWF';
      const country = String(req.query.country ?? '').trim().toUpperCase() as CountryCode | '';
      const [bootstrap, allHistory] = await Promise.all([
        repo.getBootstrapData(),
        repo.getPriceHistory(),
      ]);

      const overview = buildMarketIntelligence({
        products: bootstrap.products,
        listings: bootstrap.listings,
        priceHistory: allHistory,
        countryCode: country,
        displayCurrency: currency,
        currencies: bootstrap.currencies,
      });

      res.json(overview);
    }),
  );

  const VALID_REPORT_KEYS: BusinessReportKey[] = [
    'price_distribution',
    'average_selling_prices',
    'country_comparisons',
    'seller_rankings',
    'category_performance',
    'import_price_opportunities',
    'product_shortages',
    'price_movement_over_time',
  ];

  const parseIntelligenceFilterQuery = (req: express.Request) => {
    const rawCountry = String(req.query.country ?? 'ALL').trim().toUpperCase();
    const countryCode = (rawCountry === '' || rawCountry === 'ALL' ? 'ALL' : rawCountry) as CountryCode | 'ALL';
    const displayCurrency = (String(req.query.currency ?? 'RWF').trim().toUpperCase() || 'RWF') as CurrencyCode;
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom).trim() : null;
    const dateTo = req.query.dateTo ? String(req.query.dateTo).trim() : null;
    const verifiedOnly = String(req.query.verifiedOnly ?? 'false').toLowerCase() === 'true';
    return { countryCode, displayCurrency, dateFrom, dateTo, verifiedOnly };
  };

  // 10-Pillar East African Retail Market-Intelligence Dashboard (Public)
  app.get(
    '/api/intelligence/dashboard',
    asyncHandler(async (req, res) => {
      const filters = parseIntelligenceFilterQuery(req);
      const ctx = await repo.getIntelligenceContextData();
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const unifiedIntlProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: ctx.currencies,
      });

      const dashboard = buildIntelligenceDashboard(
        {
          ...ctx,
          internationalProducts: unifiedIntlProducts,
          internationalSuppliers: listUnifiedSuppliers(importsStore, unifiedIntlProducts),
          internationalCountryConfigs: importsStore.getCountryConfigs(),
        },
        filters,
      );
      res.json(dashboard);
    }),
  );

  // Business Intelligence Subscription Plans & Caller Access Status
  app.get(
    '/api/intelligence/plans',
    asyncHandler(async (req, res) => {
      const plans = await repo.listBusinessIntelligencePlans();
      const authHeader = req.headers.authorization;
      let access: BusinessIntelAccessStatus = {
        hasAccess: false,
        accessReason: 'none',
        canExportCsv: false,
        planId: 'bi-free-preview',
        planName: 'Market Explorer (Free Preview)',
        expiresAt: null,
        subscription: null,
        upgradeRequired: true,
      };
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const session = verifySessionToken(authHeader.slice('Bearer '.length).trim());
        if (session) {
          access = await repo.getUserBusinessIntelAccess(session.userId, session.role);
        }
      }
      res.json({ plans, access });
    }),
  );

  // Subscribe to Paid Business Intelligence Plan
  app.post(
    '/api/intelligence/subscribe',
    requireAuth,
    rateLimit(15, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      const planId = String(req.body?.planId ?? '').trim();
      const organizationName = String(req.body?.organizationName ?? '').trim().slice(0, 180);
      const billingCycle = req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';
      const paymentProvider = String(req.body?.paymentProvider ?? 'MTN MoMo Rwanda').trim().slice(0, 80);
      const paymentReference = req.body?.paymentReference
        ? String(req.body.paymentReference).trim().slice(0, 140)
        : undefined;

      if (!planId) {
        res.status(400).json({ error: 'Please select a Business Intelligence subscription plan.' });
        return;
      }

      try {
        const subscription = await repo.subscribeBusinessIntelligence({
          userId: req.auth!.userId,
          userEmail: req.auth!.email,
          planId,
          organizationName,
          billingCycle,
          paymentProvider,
          paymentReference,
        });
        const access = await repo.getUserBusinessIntelAccess(req.auth!.userId, req.auth!.role);
        res.status(201).json({ subscription, access });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to activate subscription.',
        });
      }
    }),
  );

  // 8 Paid Business Reports (Restricted to Admins & Paid Business Subscribers)
  app.get(
    '/api/intelligence/reports',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const access = await repo.getUserBusinessIntelAccess(req.auth!.userId, req.auth!.role);
      if (!access.hasAccess) {
        const plans = await repo.listBusinessIntelligencePlans();
        res.status(403).json({
          error: 'An active Business Intelligence subscription or administrator role is required to view executive business reports.',
          upgradeRequired: true,
          access,
          plans,
        });
        return;
      }

      const filters = parseIntelligenceFilterQuery(req);
      const ctx = await repo.getIntelligenceContextData();
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const unifiedIntlProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: ctx.currencies,
      });

      const reports = buildBusinessReports(
        {
          ...ctx,
          internationalProducts: unifiedIntlProducts,
          internationalSuppliers: listUnifiedSuppliers(importsStore, unifiedIntlProducts),
          internationalCountryConfigs: importsStore.getCountryConfigs(),
        },
        filters,
      );

      res.json({ access, reports });
    }),
  );

  // Secure Downloadable CSV Reports (Restricted to Admins & Paid Business Subscribers)
  app.get(
    '/api/intelligence/reports/export.csv',
    requireAuth,
    rateLimit(30, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      const access = await repo.getUserBusinessIntelAccess(req.auth!.userId, req.auth!.role);
      if (!access.hasAccess || !access.canExportCsv) {
        res.status(403).json({
          error: 'An active paid Business Intelligence subscription is required to export CSV reports.',
          upgradeRequired: true,
        });
        return;
      }

      const reportKey = String(req.query.report ?? 'price_distribution').trim() as BusinessReportKey;
      if (!VALID_REPORT_KEYS.includes(reportKey)) {
        res.status(400).json({ error: `Unsupported report type "${reportKey}".` });
        return;
      }

      const filters = parseIntelligenceFilterQuery(req);
      const ctx = await repo.getIntelligenceContextData();
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const unifiedIntlProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: ctx.currencies,
      });

      const reports = buildBusinessReports(
        {
          ...ctx,
          internationalProducts: unifiedIntlProducts,
          internationalSuppliers: listUnifiedSuppliers(importsStore, unifiedIntlProducts),
          internationalCountryConfigs: importsStore.getCountryConfigs(),
        },
        filters,
      );

      const exported = exportBusinessReportCsv(reports, reportKey);
      await repo.recordIntelligenceReportExport({
        userId: req.auth!.userId,
        actorEmail: req.auth!.email,
        reportType: reportKey,
        countryCode: filters.countryCode,
        currencyCode: filters.displayCurrency,
        dateFrom: reports.filters.dateFrom,
        dateTo: reports.filters.dateTo,
        rowCount: exported.rowCount,
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      res.status(200).send(exported.csv);
    }),
  );

  // Admin BI Subscription & Export Governance
  app.get(
    '/api/admin/intelligence/subscriptions',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (_req, res) => {
      const data = await repo.adminListBusinessIntelligenceOverview();
      res.json(data);
    }),
  );

  app.patch(
    '/api/admin/intelligence/subscriptions/:userId',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({
          error: 'Global settings permission is required to manage Business Intelligence subscriptions.',
        });
        return;
      }
      const userId = String(req.params.userId);
      const planId = String(req.body?.planId ?? '').trim();
      const status = String(req.body?.status ?? 'active').trim() as BiSubscriptionStatus;
      const validStatuses: BiSubscriptionStatus[] = ['trialing', 'active', 'past_due', 'canceled', 'pending_payment'];
      if (!planId || !validStatuses.includes(status)) {
        res.status(400).json({ error: 'Valid planId and subscription status are required.' });
        return;
      }

      try {
        const subscription = await repo.adminUpdateBusinessIntelligenceSubscription({
          userId,
          actorEmail: req.auth!.email,
          planId,
          status,
          organizationName:
            req.body?.organizationName !== undefined ? String(req.body.organizationName) : undefined,
          billingCycle: req.body?.billingCycle === 'annual' ? 'annual' : 'monthly',
          expiresAt: req.body?.expiresAt !== undefined ? (req.body.expiresAt ? String(req.body.expiresAt) : null) : undefined,
        });
        res.json({ subscription });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to update BI subscription.',
        });
      }
    }),
  );

  // Deterministic Product Matching & Variant Compatibility Evaluator
  app.post(
    '/api/matching/evaluate',
    rateLimit(60, 60_000),
    asyncHandler(async (req, res) => {
      const titleA = String(req.body?.titleA ?? '').trim().slice(0, 260);
      const titleB = String(req.body?.titleB ?? '').trim().slice(0, 260);
      if (titleA.length < 2 || titleB.length < 2) {
        res.status(400).json({ error: 'Provide both titleA and titleB (at least 2 characters each).' });
        return;
      }

      const metaA = req.body?.metaA && typeof req.body.metaA === 'object' ? req.body.metaA : undefined;
      const metaB = req.body?.metaB && typeof req.body.metaB === 'object' ? req.body.metaB : undefined;

      const evaluation = computeProductMatchScore(titleA, titleB, { metaA, metaB });
      res.json({
        evaluation,
        extractedA: normalizeProductTitle(titleA),
        extractedB: normalizeProductTitle(titleB),
      });
    }),
  );

  // Market Trends & Research Analytics
  app.get(
    '/api/trends',
    asyncHandler(async (req, res) => {
      const currency = (String(req.query.currency ?? 'RWF') as CurrencyCode) || 'RWF';
      const country = String(req.query.country ?? '') as CountryCode | '';
      const trends = await repo.getTrends(currency, country);
      res.json(trends);
    }),
  );

  // --- Authentication & Secure Admin Bootstrap ---
  app.get(
    '/api/auth/admin-status',
    asyncHandler(async (_req, res) => {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      const claimedHash = await repo.getAdminCredentialHash();
      res.json({
        hasEnvPasscode: Boolean(envPasscode),
        hasClaimedPassword: Boolean(claimedHash),
        canClaim: !envPasscode && !claimedHash,
        demoAccountsEnabled: areDemoAccountsEnabled(),
      });
    }),
  );

  app.post(
    '/api/auth/claim-admin',
    rateLimit(10, 60_000),
    asyncHandler(async (req, res) => {
      if (process.env.ADMIN_PASSCODE?.trim()) {
        res.status(403).json({ error: 'ADMIN_PASSCODE is configured on the server. Use Admin Sign In instead.' });
        return;
      }
      const claimedHash = await repo.getAdminCredentialHash();
      if (claimedHash) {
        res.status(409).json({ error: 'Super Admin access has already been claimed.' });
        return;
      }

      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const fullName = String(req.body?.fullName ?? 'Platform Super Admin').trim();

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid administrator email is required.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
        return;
      }

      const adminUser = await repo.claimSuperAdmin({
        email,
        passwordHash: hashPassword(password),
        fullName,
      });

      const token = signSessionToken(adminUser);
      res.status(201).json({ token, user: toPublicUser(adminUser) });
    }),
  );

  app.post(
    '/api/auth/admin-login',
    rateLimit(15, 60_000),
    asyncHandler(async (req, res) => {
      const passcode = String(req.body?.password ?? '');
      const email = String(req.body?.email ?? 'admin@rwandamarkethub.rw').trim().toLowerCase();
      const guardKey = `admin:${req.ip || 'unknown'}:${email}`;
      const gate = loginGuard.checkAllowed(guardKey);
      if (!gate.allowed) {
        res.setHeader('Retry-After', String(gate.retryAfterSeconds));
        res.status(429).json({
          error: `Too many failed administrator sign-in attempts. Try again in ${gate.retryAfterSeconds}s.`,
        });
        return;
      }

      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      const claimedHash = await repo.getAdminCredentialHash();

      let authorized = false;
      if (envPasscode) {
        authorized = passcode.length > 0 && passcode === envPasscode;
      } else if (claimedHash) {
        authorized = verifyPassword(passcode, claimedHash);
      } else {
        res.status(400).json({ error: 'Super Admin password has not been configured yet. Use First-Run Setup.' });
        return;
      }

      if (!authorized) {
        loginGuard.recordFailure(guardKey);
        await repo.appendAuditLog(
          email || 'unknown',
          'ADMIN_LOGIN_FAILED',
          'auth',
          'admin-login',
          `Failed admin authentication attempt from ${req.ip || 'unknown'}.`,
        );
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }

      loginGuard.recordSuccess(guardKey);
      const adminUser = await repo.ensureEnvAdminUser(email, hashPassword(passcode));
      const token = signSessionToken(adminUser);
      res.json({ token, user: toPublicUser(adminUser) });
    }),
  );

  app.post(
    '/api/auth/register',
    rateLimit(20, 60_000),
    asyncHandler(async (req, res) => {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const fullName = String(req.body?.fullName ?? '').trim();
      const requestedRole = String(req.body?.role ?? 'customer') as UserRole;
      const countryCode = (String(req.body?.countryCode ?? 'RW') as CountryCode) || 'RW';

      const allowedRegistrationRoles: UserRole[] = ['customer', 'vendor', 'market_researcher'];
      const role: UserRole = allowedRegistrationRoles.includes(requestedRole) ? requestedRole : 'customer';

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (fullName.length < 2) {
        res.status(400).json({ error: 'Full name must be at least 2 characters.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }

      const existing = await repo.getUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const newUser = await repo.createUser({
        email,
        passwordHash: hashPassword(password),
        fullName,
        role,
        countryCode,
      });

      const token = signSessionToken(newUser);
      res.status(201).json({ token, user: toPublicUser(newUser) });
    }),
  );

  app.post(
    '/api/auth/login',
    rateLimit(20, 60_000),
    asyncHandler(async (req, res) => {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const guardKey = `user:${req.ip || 'unknown'}:${email}`;
      const gate = loginGuard.checkAllowed(guardKey);
      if (!gate.allowed) {
        res.setHeader('Retry-After', String(gate.retryAfterSeconds));
        res.status(429).json({
          error: `Account sign-in temporarily locked due to repeated failures. Retry in ${gate.retryAfterSeconds}s.`,
        });
        return;
      }

      const user = await repo.getUserByEmail(email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        loginGuard.recordFailure(guardKey);
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      if (!user.isActive) {
        res.status(403).json({ error: 'This account is suspended. Contact platform support.' });
        return;
      }

      loginGuard.recordSuccess(guardKey);
      const token = signSessionToken(user);
      res.json({ token, user: toPublicUser(user) });
    }),
  );

  // Non-privileged evaluation switcher (strictly disabled in NODE_ENV=production)
  app.post(
    '/api/auth/demo-session',
    asyncHandler(async (req, res) => {
      if (!areDemoAccountsEnabled()) {
        res.status(403).json({ error: 'Demo evaluation accounts are disabled in production.' });
        return;
      }

      const role = String(req.body?.role ?? 'customer');
      const targetEmail =
        role === 'vendor'
          ? 'vendor@kigalitech.rw'
          : role === 'market_researcher'
            ? 'analyst@markethub.rw'
            : 'customer@markethub.rw';

      const user = await repo.getUserByEmail(targetEmail);
      if (!user || user.role === 'super_admin' || user.role === 'admin') {
        res.status(403).json({
          error: 'Demo sessions are only available for standard evaluation roles in development.',
        });
        return;
      }
      const token = signSessionToken(user);
      res.json({ token, user: toPublicUser(user) });
    }),
  );

  app.get(
    '/api/auth/me',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const profile = await repo.getUserProfileData(req.auth!.userId);
      if (!profile) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      res.json({
        user: toPublicUser(profile.user),
        favorites: profile.favorites,
        priceAlerts: profile.priceAlerts,
        notifications: profile.notifications,
        orders: profile.orders,
        vendor: profile.vendor,
        store: profile.store,
        vendorOrders: profile.vendorOrders,
      });
    }),
  );

  // --- Customer Features ---
  app.post(
    '/api/customer/favorites',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const productId = String(req.body?.productId ?? '').trim();
      try {
        const result = await repo.toggleFavorite(req.auth!.userId, productId);
        res.json(result);
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Product not found.' });
      }
    }),
  );

  app.post(
    '/api/customer/alerts',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const productId = String(req.body?.productId ?? '').trim();
      const targetPrice = Number(req.body?.targetPrice);
      const currencyCode = (String(req.body?.currencyCode ?? 'RWF') as CurrencyCode) || 'RWF';

      if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
        res.status(400).json({ error: 'Target price must be greater than zero.' });
        return;
      }

      try {
        const result = await repo.createPriceAlert(req.auth!.userId, productId, targetPrice, currencyCode);
        res.status(201).json(result);
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Product not found.' });
      }
    }),
  );

  app.delete(
    '/api/customer/alerts/:id',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const removed = await repo.deletePriceAlert(req.auth!.userId, String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Price alert not found.' });
        return;
      }
      res.json({ ok: true });
    }),
  );

  app.patch(
    '/api/customer/notifications/read',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      await repo.markNotificationsRead(req.auth!.userId);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/customer/orders',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
      const shippingAddress = String(req.body?.shippingAddress ?? '').trim();
      const paymentProvider = String(req.body?.paymentProvider ?? 'MTN MoMo Rwanda').trim();
      const countryCode = req.body?.countryCode
        ? (String(req.body.countryCode).trim().toUpperCase() as CountryCode)
        : undefined;

      if (itemsInput.length === 0) {
        res.status(400).json({ error: 'Order must contain at least one item.' });
        return;
      }
      if (shippingAddress.length < 5) {
        res.status(400).json({ error: 'Please provide a valid delivery address.' });
        return;
      }

      try {
        const order = await repo.createOrder({
          customerUserId: req.auth!.userId,
          items: itemsInput.map((entry: Record<string, unknown>) => ({
            listingId: String(entry.listingId ?? ''),
            quantity: Number(entry.quantity ?? 1),
          })),
          shippingAddress,
          paymentProvider,
          countryCode,
        });
        res.status(201).json({ order });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to place order.';
        const status = /disabled/i.test(msg) ? 403 : /not found/i.test(msg) ? 404 : 400;
        res.status(status).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/listings/:id/report',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const reason = String(req.body?.reason ?? '').trim();
      if (reason.length < 4) {
        res.status(400).json({ error: 'Please explain why you are reporting this listing.' });
        return;
      }
      const ok = await repo.reportListing(String(req.params.id), req.auth!.email, reason);
      if (!ok) {
        res.status(404).json({ error: 'Listing not found.' });
        return;
      }
      res.json({ ok: true });
    }),
  );

  // Public customer click tracking for vendor analytics
  app.post(
    '/api/listings/:id/click',
    rateLimit(60, 60_000),
    asyncHandler(async (req, res) => {
      const ok = await repo.recordListingClick(String(req.params.id));
      res.json({ ok });
    }),
  );

  // Validated vendor uploads serving (public logos/products; authenticated owner/admin for verification documents)
  app.get(
    '/api/uploads/:filename',
    asyncHandler(async (req, res) => {
      const filename = String(req.params.filename ?? '').trim();
      const resolved = resolveSafeUploadFile(filename);
      if (!resolved) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      if (resolved.isDocument) {
        const authHeader = String(req.headers.authorization ?? '');
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const session = token ? verifySessionToken(token) : null;
        if (!session) {
          res.status(401).json({ error: 'Authentication required to access verification documents.' });
          return;
        }
        const isAdmin = session.role === 'admin' || session.role === 'super_admin';
        if (!isAdmin) {
          const profile = await repo.getUserProfileData(session.userId);
          const ownsDoc = profile?.vendor?.verificationDocuments?.some((d) => d.url.endsWith(`/${filename}`));
          if (!ownsDoc) {
            res.status(403).json({ error: 'Access denied to this verification document.' });
            return;
          }
        }
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader(
        'Content-Disposition',
        resolved.isDocument ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`,
      );
      res.setHeader('Cache-Control', resolved.isDocument ? 'private, no-store' : 'public, max-age=3600');
      res.sendFile(resolved.filePath);
    }),
  );

  // --- Vendor Endpoints ---
  app.post(
    '/api/vendor/uploads',
    rateLimit(25, 60_000),
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const purpose = String(req.body?.purpose ?? '').trim() as 'logo' | 'product' | 'document';
      const fileName = String(req.body?.fileName ?? 'upload').trim();
      const mimeType = String(req.body?.mimeType ?? '').trim();
      const dataBase64 = String(req.body?.dataBase64 ?? '').trim();
      if (!['logo', 'product', 'document'].includes(purpose)) {
        res.status(400).json({ error: 'Upload purpose must be logo, product, or document.' });
        return;
      }
      if (!dataBase64) {
        res.status(400).json({ error: 'File content is required.' });
        return;
      }
      try {
        const saved = saveValidatedVendorUpload({
          purpose,
          fileName,
          mimeType,
          dataBase64,
        });
        res.status(201).json(saved);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'File upload rejected.' });
      }
    }),
  );

  app.post(
    '/api/vendor/store',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const businessName = String(req.body?.businessName ?? '').trim();
      const storeName = String(req.body?.storeName ?? '').trim();
      const registrationNumber = String(req.body?.registrationNumber ?? '').trim();
      const taxId = req.body?.taxId !== undefined ? String(req.body.taxId).trim() : undefined;
      const contactEmail = req.body?.contactEmail ? String(req.body.contactEmail).trim() : undefined;
      const contactPhone = String(req.body?.contactPhone ?? '').trim();
      const city = String(req.body?.city ?? 'Kigali').trim();
      const businessAddress = req.body?.businessAddress !== undefined ? String(req.body.businessAddress).trim() : undefined;
      const countryCode = (String(req.body?.countryCode ?? 'RW').trim().toUpperCase() as CountryCode) || 'RW';
      const defaultCurrency = req.body?.defaultCurrency
        ? (String(req.body.defaultCurrency).trim().toUpperCase() as CurrencyCode)
        : undefined;
      const supportedCountries = Array.isArray(req.body?.supportedCountries)
        ? (req.body.supportedCountries as unknown[])
            .map((c) => String(c).trim().toUpperCase())
            .filter(Boolean) as CountryCode[]
        : undefined;
      const crossBorderEnabled =
        typeof req.body?.crossBorderEnabled === 'boolean' ? req.body.crossBorderEnabled : undefined;
      const deliveryDestinations = Array.isArray(req.body?.deliveryDestinations)
        ? (req.body.deliveryDestinations as unknown[]).map((d) => String(d).trim()).filter(Boolean)
        : undefined;
      const productCategoryIds = Array.isArray(req.body?.productCategoryIds)
        ? (req.body.productCategoryIds as unknown[]).map((c) => String(c).trim()).filter(Boolean)
        : undefined;
      const logoUrl = req.body?.logoUrl !== undefined ? String(req.body.logoUrl).trim() : undefined;
      const rawDocs = Array.isArray(req.body?.verificationDocuments) ? req.body.verificationDocuments : undefined;
      const description = String(req.body?.description ?? '').trim();
      const websiteUrl = String(req.body?.websiteUrl ?? 'https://rwandamarkethub.rw').trim();

      if (businessName.length < 2 || storeName.length < 2) {
        res.status(400).json({ error: 'Business name and store name are required.' });
        return;
      }
      const urlCheck = await resolveAndValidateExternalUrl(websiteUrl, { allowLocalhost: false });
      if (!urlCheck.valid) {
        res.status(400).json({ error: `Invalid website URL: ${urlCheck.reason}` });
        return;
      }
      if (logoUrl) {
        const logoCheck = await validateMediaOrUploadUrl(logoUrl);
        if (!logoCheck.valid) {
          res.status(400).json({ error: `Invalid logo URL: ${logoCheck.reason}` });
          return;
        }
      }

      let verificationDocuments: VendorVerificationDocument[] | undefined;
      if (rawDocs) {
        verificationDocuments = [];
        for (const doc of rawDocs.slice(0, 10)) {
          if (!doc || typeof doc !== 'object') continue;
          const d = doc as Record<string, unknown>;
          const docUrl = String(d.url ?? '').trim();
          const check = await validateMediaOrUploadUrl(docUrl);
          if (!check.valid) {
            res.status(400).json({ error: `Invalid verification document URL: ${check.reason}` });
            return;
          }
          verificationDocuments.push({
            id: String(d.id ?? `doc-${Date.now()}-${verificationDocuments.length}`),
            documentType: (['business_registration', 'tax_certificate', 'owner_id', 'trade_license', 'other'].includes(
              String(d.documentType ?? ''),
            )
              ? String(d.documentType)
              : 'business_registration') as VendorVerificationDocument['documentType'],
            fileName: String(d.fileName ?? 'document').slice(0, 140),
            mimeType: String(d.mimeType ?? 'application/pdf').slice(0, 80),
            sizeBytes: Number.isFinite(Number(d.sizeBytes)) ? Math.max(0, Number(d.sizeBytes)) : 0,
            url: docUrl,
            uploadedAt: String(d.uploadedAt ?? new Date().toISOString()),
          });
        }
      }

      try {
        const result = await repo.upsertVendorStore({
          ownerUserId: req.auth!.userId,
          ownerEmail: req.auth!.email,
          businessName,
          storeName,
          registrationNumber,
          taxId,
          contactEmail,
          contactPhone,
          city,
          businessAddress,
          countryCode,
          defaultCurrency,
          supportedCountries,
          crossBorderEnabled,
          deliveryDestinations,
          productCategoryIds,
          logoUrl,
          verificationDocuments,
          description,
          websiteUrl,
        });
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save vendor profile.' });
      }
    }),
  );

  app.post(
    '/api/vendor/products',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const name = String(req.body?.name ?? '').trim();
      const brand = String(req.body?.brand ?? '').trim();
      const categoryId = String(req.body?.categoryId ?? 'cat-electronics').trim();
      const description = String(req.body?.description ?? '').trim();
      const price = Number(req.body?.price);
      const currencyCode = (String(req.body?.currencyCode ?? 'RWF').trim().toUpperCase() as CurrencyCode) || 'RWF';
      const condition = (String(req.body?.condition ?? 'new') as ProductCondition) || 'new';
      const stockQuantity = Number(req.body?.stockQuantity ?? 10);
      const productUrl = String(req.body?.productUrl ?? 'https://rwandamarkethub.rw').trim();
      const imageUrl = req.body?.imageUrl ? String(req.body.imageUrl).trim() : undefined;
      const gtin = req.body?.gtin ? String(req.body.gtin).trim() : undefined;
      const color = req.body?.color ? String(req.body.color).trim() : undefined;
      const sizeLabel = req.body?.sizeLabel ? String(req.body.sizeLabel).trim() : undefined;
      const packaging = req.body?.packaging ? String(req.body.packaging).trim() : undefined;
      const variants = Array.isArray(req.body?.variants) ? (req.body.variants as ProductVariantOption[]) : undefined;
      const requestedListingType = String(req.body?.listingType ?? 'local_stock').trim() as ListingType;
      const listingType = VALID_LISTING_TYPES.includes(requestedListingType) ? requestedListingType : 'local_stock';
      const availableCountries = Array.isArray(req.body?.availableCountries)
        ? (req.body.availableCountries as unknown[])
            .map((c) => String(c).trim().toUpperCase())
            .filter(Boolean) as CountryCode[]
        : undefined;
      const deliveryDestinations = Array.isArray(req.body?.deliveryDestinations)
        ? (req.body.deliveryDestinations as unknown[]).map((d) => String(d).trim()).filter(Boolean)
        : undefined;

      if (name.length < 3 || brand.length < 2 || description.length < 5) {
        res.status(400).json({ error: 'Product name, brand, and description are required.' });
        return;
      }
      if (!Number.isFinite(price) || price <= 0) {
        res.status(400).json({ error: 'Price must be a positive number.' });
        return;
      }
      const urlCheck = await resolveAndValidateExternalUrl(productUrl, { allowLocalhost: false });
      if (!urlCheck.valid) {
        res.status(400).json({ error: `Invalid product URL: ${urlCheck.reason}` });
        return;
      }
      if (imageUrl) {
        const imgCheck = await validateMediaOrUploadUrl(imageUrl);
        if (!imgCheck.valid) {
          res.status(400).json({ error: `Invalid product image URL: ${imgCheck.reason}` });
          return;
        }
      }

      try {
        const result = await repo.createVendorProduct({
          ownerUserId: req.auth!.userId,
          ownerEmail: req.auth!.email,
          name,
          brand,
          modelCode: req.body?.modelCode ? String(req.body.modelCode) : undefined,
          gtin,
          color,
          sizeLabel,
          packaging,
          categoryId,
          description,
          price,
          currencyCode,
          condition,
          stockQuantity,
          productUrl,
          imageUrl,
          variants,
          listingType,
          availableCountries,
          deliveryDestinations,
        });
        res.status(201).json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to publish product.';
        const status = /^(FORBIDDEN|PLAN_LIMIT):/.test(msg) ? 403 : 400;
        res.status(status).json({ error: msg.replace(/^(FORBIDDEN|PLAN_LIMIT):\s*/, '') });
      }
    }),
  );

  app.post(
    '/api/vendor/import-csv',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const csvText = String(req.body?.csvText ?? '');
      try {
        const result = await repo.importVendorCsv({
          ownerUserId: req.auth!.userId,
          ownerEmail: req.auth!.email,
          csvText,
        });
        if (result.importedCount === 0 && result.errors.length > 0 && result.duplicatesSkipped === 0) {
          res.status(400).json({ error: result.errors[0], errors: result.errors });
          return;
        }
        res.status(201).json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to import CSV.';
        const status = /^(FORBIDDEN|PLAN_LIMIT):/.test(msg) ? 403 : 400;
        res.status(status).json({ error: msg.replace(/^(FORBIDDEN|PLAN_LIMIT):\s*/, '') });
      }
    }),
  );

  app.patch(
    '/api/vendor/listings/:id',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const isAdmin = req.auth!.role === 'admin' || req.auth!.role === 'super_admin';
      const currentPrice = req.body?.currentPrice !== undefined ? Number(req.body.currentPrice) : undefined;
      const stockQuantity = req.body?.stockQuantity !== undefined ? Number(req.body.stockQuantity) : undefined;
      const imageUrl = req.body?.imageUrl !== undefined ? String(req.body.imageUrl).trim() : undefined;
      const variants = Array.isArray(req.body?.variants) ? (req.body.variants as ProductVariantOption[]) : undefined;

      if (currentPrice !== undefined && (!Number.isFinite(currentPrice) || currentPrice <= 0)) {
        res.status(400).json({ error: 'Price must be positive.' });
        return;
      }
      if (imageUrl) {
        const imgCheck = await validateMediaOrUploadUrl(imageUrl);
        if (!imgCheck.valid) {
          res.status(400).json({ error: `Invalid product image URL: ${imgCheck.reason}` });
          return;
        }
      }

      try {
        const listing = await repo.updateVendorListing({
          listingId: String(req.params.id),
          actorUserId: req.auth!.userId,
          isAdmin,
          currentPrice,
          stockQuantity,
          imageUrl,
          variants,
        });
        res.json({ listing });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update listing.';
        const status = /own store|FORBIDDEN/i.test(msg) ? 403 : /not found/i.test(msg) ? 404 : 400;
        res.status(status).json({ error: msg.replace(/^FORBIDDEN:\s*/, '') });
      }
    }),
  );

  app.get(
    '/api/vendor/integrations',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const isAdmin = req.auth!.role === 'admin' || req.auth!.role === 'super_admin';
      const integrations = await repo.listVendorIntegrations(req.auth!.userId, isAdmin && String(req.query.all ?? '') === 'true');
      res.json({ integrations });
    }),
  );

  app.post(
    '/api/vendor/integrations',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const platform = String(req.body?.platform ?? '').trim() as VendorIntegrationPlatform;
      const label = String(req.body?.label ?? '').trim();
      const endpointUrl = String(req.body?.endpointUrl ?? '').trim();
      const authHeaderEnv = req.body?.authHeaderEnv ? String(req.body.authHeaderEnv).trim() : undefined;
      const syncFrequencyMinutes = req.body?.syncFrequencyMinutes !== undefined ? Number(req.body.syncFrequencyMinutes) : 720;

      if (!VALID_VENDOR_INTEGRATION_PLATFORMS.includes(platform)) {
        res.status(400).json({ error: 'Platform must be woocommerce, shopify, or authorized_json_feed.' });
        return;
      }
      if (label.length < 2) {
        res.status(400).json({ error: 'Integration label is required.' });
        return;
      }
      if (authHeaderEnv && !validateConnectorAuthEnvName(authHeaderEnv)) {
        res.status(400).json({ error: 'Invalid auth environment variable name. Use uppercase alphanumeric and underscores.' });
        return;
      }
      const urlCheck = await resolveAndValidateExternalUrl(endpointUrl, { allowLocalhost: false });
      if (!urlCheck.valid) {
        res.status(400).json({ error: `Invalid integration URL: ${urlCheck.reason}` });
        return;
      }

      try {
        const integration = await repo.upsertVendorIntegration({
          id: req.body?.id ? String(req.body.id) : undefined,
          ownerUserId: req.auth!.userId,
          ownerEmail: req.auth!.email,
          platform,
          label,
          endpointUrl,
          authHeaderEnv,
          syncFrequencyMinutes,
          isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : true,
        });
        res.status(201).json({ integration });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save store integration.';
        const status = /^(FORBIDDEN|PLAN_LIMIT):/.test(msg) ? 403 : 400;
        res.status(status).json({ error: msg.replace(/^(FORBIDDEN|PLAN_LIMIT):\s*/, '') });
      }
    }),
  );

  app.delete(
    '/api/vendor/integrations/:id',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const isAdmin = req.auth!.role === 'admin' || req.auth!.role === 'super_admin';
      try {
        const deleted = await repo.deleteVendorIntegration(String(req.params.id), req.auth!.userId, isAdmin);
        if (!deleted) {
          res.status(404).json({ error: 'Store integration not found.' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to delete store integration.';
        res.status(/FORBIDDEN/i.test(msg) ? 403 : 400).json({ error: msg.replace(/^FORBIDDEN:\s*/, '') });
      }
    }),
  );

  app.post(
    '/api/vendor/integrations/:id/sync',
    rateLimit(15, 60_000),
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const isAdmin = req.auth!.role === 'admin' || req.auth!.role === 'super_admin';
      const integrations = await repo.listVendorIntegrations(req.auth!.userId, isAdmin);
      const integration = integrations.find((i) => i.id === String(req.params.id));
      if (!integration) {
        res.status(404).json({ error: 'Store integration not found.' });
        return;
      }

      const profile = await repo.getUserProfileData(req.auth!.userId);
      const fallbackCurrency = profile?.vendor?.defaultCurrency ?? profile?.store?.defaultCurrency ?? 'RWF';
      const countryCode = profile?.vendor?.countryCode ?? 'RW';

      try {
        let items;
        if (req.body?.samplePayload !== undefined) {
          const payloadText =
            typeof req.body.samplePayload === 'string'
              ? req.body.samplePayload
              : JSON.stringify(req.body.samplePayload);
          items = parseMerchantIntegrationPayload(
            integration.platform,
            payloadText,
            integration.endpointUrl,
            fallbackCurrency,
            countryCode,
          );
        } else {
          items = await fetchAuthorizedMerchantFeed(integration, fallbackCurrency, countryCode);
        }

        const result = await repo.recordVendorIntegrationSync({
          integrationId: integration.id,
          ownerUserId: req.auth!.userId,
          ownerEmail: req.auth!.email,
          isAdmin,
          items,
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Store feed synchronization failed.';
        if (/^(FORBIDDEN|PLAN_LIMIT):/.test(msg)) {
          res.status(403).json({ error: msg.replace(/^(FORBIDDEN|PLAN_LIMIT):\s*/, '') });
          return;
        }
        await repo.recordVendorIntegrationSync({
          integrationId: integration.id,
          ownerUserId: req.auth!.userId,
          ownerEmail: req.auth!.email,
          isAdmin,
          items: [],
          errorMessage: msg,
        });
        res.status(400).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/vendor/subscription',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const planId = String(req.body?.planId ?? '').trim();
      if (!planId) {
        res.status(400).json({ error: 'planId is required.' });
        return;
      }
      try {
        const vendor = await repo.updateVendorSubscriptionPlan(req.auth!.userId, planId);
        res.json({ vendor });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to switch plan.' });
      }
    }),
  );

  app.get(
    '/api/vendor/analytics',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const report = await repo.getVendorAnalytics(req.auth!.userId);
      if (!report) {
        res.status(404).json({ error: 'Register your business profile to view store analytics.' });
        return;
      }
      res.json(report);
    }),
  );

  // --- AI & Scanner Endpoints ---
  app.post(
    '/api/scanner/run',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const connectorId = String(req.body?.connectorId ?? '').trim();
      if (!connectorId) {
        res.status(400).json({ error: 'connectorId is required.' });
        return;
      }
      const connector = await repo.getConnector(connectorId);
      if (!connector) {
        res.status(404).json({ error: 'Connector not found.' });
        return;
      }
      if (!hasCountryPermission(req.auth, connector.countryCode, 'canManageConnectors')) {
        res.status(403).json({
          error: `You do not have connector permissions for country ${connector.countryCode}.`,
        });
        return;
      }
      try {
        const job = await runConnectorScan(connectorId, 'manual');
        await repo.appendAuditLog(
          req.auth!.email,
          'RUN_SCANNER_JOB',
          'connector',
          connectorId,
          `Executed scan job ${job.id} (${job.status}): ${job.productsDiscovered} new, ${job.productsUpdated} updated.`,
        );
        res.json({ job });
      } catch (err) {
        const msg = sanitizeErrorMessage(err, 'Scan execution failed.');
        res.status(/not found/i.test(msg) ? 404 : 500).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/scanner/jobs/:id/cancel',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const job = await repo.requestCancelScanJob(String(req.params.id), req.auth!.email);
      if (!job) {
        res.status(404).json({ error: 'Scan job not found.' });
        return;
      }
      res.json({ job });
    }),
  );

  app.post(
    '/api/ai/match',
    requireAuth,
    requireRoles(['admin', 'super_admin', 'market_researcher']),
    asyncHandler(async (req, res) => {
      const titleA = String(req.body?.titleA ?? '').trim();
      const descriptionA = String(req.body?.descriptionA ?? '').trim();
      const titleB = String(req.body?.titleB ?? '').trim();
      const descriptionB = String(req.body?.descriptionB ?? '').trim();
      const imageUrlA = req.body?.imageUrlA ? String(req.body.imageUrlA).trim() : undefined;
      const imageUrlB = req.body?.imageUrlB ? String(req.body.imageUrlB).trim() : undefined;

      if (!titleA || !titleB) {
        res.status(400).json({ error: 'Both listing titles are required for matching.' });
        return;
      }

      const result = await evaluateProductMatch(titleA, descriptionA, titleB, descriptionB, imageUrlA, imageUrlB);
      res.json(result);
    }),
  );

  app.post(
    '/api/ai/market-brief',
    requireAuth,
    asyncHandler(async (req, res) => {
      const country = String(req.body?.country ?? 'RW');
      const stats = await repo.getMarketBriefStats(country);
      const brief = await generateMarketIntelligenceBrief(stats);
      res.json(brief);
    }),
  );

  // --- Super Admin Governance Endpoints ---
  app.get(
    '/api/admin/overview',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (_req, res) => {
      const overview = await repo.getAdminOverview();
      res.json(overview);
    }),
  );

  app.patch(
    '/api/admin/vendors/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const vendorId = String(req.params.id);
      const existingVendor = await repo.getVendorById(vendorId);
      if (!existingVendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }
      if (!hasCountryPermission(req.auth, existingVendor.countryCode, 'canVerifyVendors')) {
        res.status(403).json({
          error: `You do not have vendor verification permission for ${existingVendor.countryCode}.`,
        });
        return;
      }
      const status = String(req.body?.verificationStatus ?? '');
      if (!['pending', 'verified', 'approved', 'rejected', 'suspended'].includes(status)) {
        res.status(400).json({ error: 'Invalid verification status. Use pending, verified, rejected, or suspended.' });
        return;
      }
      const vendor = await repo.updateVendorStatus(
        vendorId,
        req.auth!.email,
        status as 'pending' | 'verified' | 'approved' | 'rejected' | 'suspended',
        typeof req.body?.internalCheckoutEnabled === 'boolean' ? req.body.internalCheckoutEnabled : undefined,
        {
          verificationNote: req.body?.verificationNote !== undefined ? String(req.body.verificationNote) : undefined,
          storeApproved: typeof req.body?.storeApproved === 'boolean' ? req.body.storeApproved : undefined,
          subscriptionPlanId: req.body?.subscriptionPlanId ? String(req.body.subscriptionPlanId) : undefined,
        },
      );
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }
      res.json({ vendor });
    }),
  );

  app.patch(
    '/api/admin/subscription-plans/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global administrator permission is required to configure subscription plans.' });
        return;
      }
      const allowedVisibility: NonNullable<SubscriptionPlan['listingVisibility']>[] = [
        'standard',
        'priority',
        'featured',
        'enterprise_spotlight',
      ];
      const listingVisibility = req.body?.listingVisibility
        ? (String(req.body.listingVisibility) as NonNullable<SubscriptionPlan['listingVisibility']>)
        : undefined;
      if (listingVisibility && !allowedVisibility.includes(listingVisibility)) {
        res.status(400).json({ error: 'Invalid listing visibility tier.' });
        return;
      }
      const updated = await repo.updateSubscriptionPlanConfig(String(req.params.id), req.auth!.email, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        targetAudience: req.body?.targetAudience !== undefined ? String(req.body.targetAudience) : undefined,
        monthlyPriceRwf: req.body?.monthlyPriceRwf !== undefined ? Number(req.body.monthlyPriceRwf) : undefined,
        maxListings: req.body?.maxListings !== undefined ? Number(req.body.maxListings) : undefined,
        listingVisibility,
        csvBulkImport: typeof req.body?.csvBulkImport === 'boolean' ? req.body.csvBulkImport : undefined,
        feedIntegrationsEnabled:
          typeof req.body?.feedIntegrationsEnabled === 'boolean' ? req.body.feedIntegrationsEnabled : undefined,
        marketIntelAccess: typeof req.body?.marketIntelAccess === 'boolean' ? req.body.marketIntelAccess : undefined,
        maxVariantsPerProduct:
          req.body?.maxVariantsPerProduct !== undefined ? Number(req.body.maxVariantsPerProduct) : undefined,
        trialDays: req.body?.trialDays !== undefined ? Number(req.body.trialDays) : undefined,
        commissionRatePercent:
          req.body?.commissionRatePercent !== undefined ? Number(req.body.commissionRatePercent) : undefined,
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Subscription plan not found.' });
        return;
      }
      res.json({ plan: updated });
    }),
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global administrator permission is required to manage accounts.' });
        return;
      }
      if (String(req.params.id) === req.auth!.userId && req.body?.isActive === false) {
        res.status(400).json({ error: 'Administrators cannot suspend their own active session.' });
        return;
      }
      const role = req.body?.role ? String(req.body.role) : undefined;
      if (role && !['customer', 'vendor', 'market_researcher', 'admin'].includes(role)) {
        res.status(400).json({ error: 'Invalid user role.' });
        return;
      }
      const updated = await repo.updateUserAccount(String(req.params.id), req.auth!.email, {
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
        role: role as UserRole | undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ user: updated });
    }),
  );

  app.put(
    '/api/admin/users/:id/country-scopes',
    requireAuth,
    requireRoles(['super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const rawScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : null;
      if (!rawScopes) {
        res.status(400).json({ error: 'scopes array is required.' });
        return;
      }

      const normalized = (rawScopes as unknown[])
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item: Record<string, unknown>) => ({
          countryCode: (String(item.countryCode ?? '*').trim().toUpperCase() || '*') as CountryCode | '*',
          canManageSettings: Boolean(item.canManageSettings),
          canModerateListings: Boolean(item.canModerateListings),
          canVerifyVendors: Boolean(item.canVerifyVendors),
          canManageConnectors: Boolean(item.canManageConnectors),
        }));

      const updated = await repo.setUserCountryScopes(String(req.params.id), req.auth!.email, normalized);
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ user: updated });
    }),
  );

  app.patch(
    '/api/admin/listings/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const listingId = String(req.params.id);
      const existingListing = await repo.getListingById(listingId);
      if (!existingListing) {
        res.status(404).json({ error: 'Listing not found.' });
        return;
      }
      const targetCountry = existingListing.sellerCountryCode || existingListing.countryCode;
      if (!hasCountryPermission(req.auth, targetCountry, 'canModerateListings')) {
        res.status(403).json({ error: `You do not have moderation permission for ${targetCountry}.` });
        return;
      }
      const listing = await repo.moderateListing(listingId, req.auth!.email, {
        isApproved: typeof req.body?.isApproved === 'boolean' ? req.body.isApproved : undefined,
        isSponsored: typeof req.body?.isSponsored === 'boolean' ? req.body.isSponsored : undefined,
        isReported: typeof req.body?.isReported === 'boolean' ? req.body.isReported : undefined,
      });
      if (!listing) {
        res.status(404).json({ error: 'Listing not found.' });
        return;
      }
      res.json({ listing });
    }),
  );

  app.post(
    '/api/admin/connectors',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const name = String(req.body?.name ?? '').trim();
      const baseUrl = String(req.body?.baseUrl ?? '').trim();
      const endpointUrl = String(req.body?.endpointUrl ?? '').trim();
      const countryCode = (String(req.body?.countryCode ?? 'RW').trim().toUpperCase() as CountryCode) || 'RW';
      const accessMode = String(req.body?.accessMode ?? 'authorized_feed') as MarketplaceConnector['accessMode'];

      if (!hasCountryPermission(req.auth, countryCode, 'canManageConnectors')) {
        res.status(403).json({ error: `You do not have connector permission for ${countryCode}.` });
        return;
      }
      if (name.length < 2) {
        res.status(400).json({ error: 'Marketplace name is required.' });
        return;
      }
      if (!VALID_ACCESS_MODES.includes(accessMode)) {
        res.status(400).json({ error: 'Unsupported connector accessMode.' });
        return;
      }

      const baseCheck = await resolveAndValidateExternalUrl(baseUrl, { allowLocalhost: false });
      if (!baseCheck.valid) {
        res.status(400).json({ error: `Invalid base URL: ${baseCheck.reason}` });
        return;
      }
      if (endpointUrl) {
        const epCheck = await resolveAndValidateExternalUrl(endpointUrl, { allowLocalhost: false });
        if (!epCheck.valid) {
          res.status(400).json({ error: `Invalid endpoint URL: ${epCheck.reason}` });
          return;
        }
      }

      const authParsed = parseConnectorAuthConfig(req.body?.authConfig);
      if (!authParsed.ok) {
        res.status(400).json({ error: authParsed.error });
        return;
      }
      const extractionParsed = parseConnectorExtractionConfig(req.body?.extractionConfig);
      if (!extractionParsed.ok) {
        res.status(400).json({ error: extractionParsed.error });
        return;
      }

      const scanIntervalMinutes = req.body?.scanIntervalMinutes !== undefined ? Number(req.body.scanIntervalMinutes) : 1440;
      const maxProductsPerScan = req.body?.maxProductsPerScan !== undefined ? Number(req.body.maxProductsPerScan) : 100;
      const maxRequestsPerMinute =
        req.body?.maxRequestsPerMinute !== undefined ? Number(req.body.maxRequestsPerMinute) : 10;
      const autoRetry = typeof req.body?.autoRetry === 'boolean' ? req.body.autoRetry : true;
      const maxRetries = req.body?.maxRetries !== undefined ? Number(req.body.maxRetries) : 3;
      const retryBackoffSeconds =
        req.body?.retryBackoffSeconds !== undefined ? Number(req.body.retryBackoffSeconds) : 15;

      if (!Number.isFinite(scanIntervalMinutes) || scanIntervalMinutes < 15) {
        res.status(400).json({ error: 'scanIntervalMinutes must be at least 15 minutes.' });
        return;
      }
      if (!Number.isFinite(maxProductsPerScan) || maxProductsPerScan < 1 || maxProductsPerScan > 5000) {
        res.status(400).json({ error: 'maxProductsPerScan must be between 1 and 5000.' });
        return;
      }
      if (!Number.isFinite(maxRetries) || maxRetries < 1 || maxRetries > 6) {
        res.status(400).json({ error: 'maxRetries must be between 1 and 6.' });
        return;
      }
      if (!Number.isFinite(retryBackoffSeconds) || retryBackoffSeconds < 5 || retryBackoffSeconds > 300) {
        res.status(400).json({ error: 'retryBackoffSeconds must be between 5 and 300 seconds.' });
        return;
      }

      const connector = await repo.createConnector({
        actorEmail: req.auth!.email,
        name,
        baseUrl,
        endpointUrl,
        countryCode,
        accessMode,
        scanIntervalMinutes,
        maxProductsPerScan,
        maxRequestsPerMinute,
        autoRetry,
        maxRetries,
        retryBackoffSeconds,
        isDemoSource: Boolean(req.body?.isDemoSource),
        authConfig: authParsed.value,
        extractionConfig: extractionParsed.value,
      });
      res.status(201).json({ connector });
    }),
  );

  app.patch(
    '/api/admin/connectors/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const existing = await repo.getConnector(String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Connector not found.' });
        return;
      }
      if (!hasCountryPermission(req.auth, existing.countryCode, 'canManageConnectors')) {
        res.status(403).json({ error: `You do not have connector permission for ${existing.countryCode}.` });
        return;
      }

      let endpointUrl: string | undefined;
      if (req.body?.endpointUrl !== undefined && existing.slug !== 'rwanda-partner-feed') {
        const ep = String(req.body.endpointUrl).trim();
        if (ep) {
          const check = await resolveAndValidateExternalUrl(ep, { allowLocalhost: false });
          if (!check.valid) {
            res.status(400).json({ error: `Invalid endpoint URL: ${check.reason}` });
            return;
          }
        }
        endpointUrl = ep;
      }

      const authParsed = parseConnectorAuthConfig(req.body?.authConfig);
      if (!authParsed.ok) {
        res.status(400).json({ error: authParsed.error });
        return;
      }
      const extractionParsed = parseConnectorExtractionConfig(req.body?.extractionConfig);
      if (!extractionParsed.ok) {
        res.status(400).json({ error: extractionParsed.error });
        return;
      }

      let compliancePatch: Partial<NonNullable<MarketplaceConnector['compliance']>> | undefined;
      if (req.body?.compliance && typeof req.body.compliance === 'object') {
        const rawComp = req.body.compliance as Record<string, unknown>;
        compliancePatch = {};
        if (rawComp.authorizationStatus !== undefined) {
          const st = String(rawComp.authorizationStatus) as (typeof VALID_AUTH_STATUSES)[number];
          if (!VALID_AUTH_STATUSES.includes(st)) {
            res.status(400).json({ error: 'Invalid compliance authorizationStatus.' });
            return;
          }
          compliancePatch.authorizationStatus = st;
        }
        if (typeof rawComp.automatedCollectionPermitted === 'boolean') {
          compliancePatch.automatedCollectionPermitted = rawComp.automatedCollectionPermitted;
        }
        if (typeof rawComp.writtenPermissionRequired === 'boolean') {
          compliancePatch.writtenPermissionRequired = rawComp.writtenPermissionRequired;
        }
        if (typeof rawComp.recommendedIntegrationPath === 'string') {
          compliancePatch.recommendedIntegrationPath = rawComp.recommendedIntegrationPath.trim().slice(0, 300);
        }
      }

      const nextEndpoint = endpointUrl !== undefined ? endpointUrl : existing.endpointUrl;
      const nextAuthStatus = compliancePatch?.authorizationStatus ?? existing.compliance?.authorizationStatus;

      // Enforce compliance & test-before-activate rules for external connectors
      if (req.body?.isEnabled === true && existing.accessMode !== 'vendor_portal' && !existing.isDemoSource) {
        if (nextAuthStatus === 'restricted' || nextAuthStatus === 'awaiting_authorization') {
          res.status(400).json({
            error:
              'Cannot activate a source that is restricted or awaiting authorisation. Confirm written permission and update compliance status to "authorized" first.',
          });
          return;
        }
        if (!nextEndpoint) {
          res.status(400).json({
            error: 'Cannot activate connector without an authorised API, XML/JSON/CSV, Shopify, or WooCommerce endpoint URL.',
          });
          return;
        }
        if (!existing.lastTestPassed) {
          res.status(400).json({
            error: 'Test this connector with authorised test data (dry-run or sample fixture) and confirm a passing result before marking it active.',
          });
          return;
        }
      }

      const nextStatus =
        req.body?.isEnabled === true
          ? 'active'
          : req.body?.isEnabled === false
            ? existing.status === 'error'
              ? 'error'
              : 'paused'
            : undefined;

      const connector = await repo.updateConnector(existing.id, req.auth!.email, {
        endpointUrl,
        isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
        status: nextStatus,
        scanIntervalMinutes:
          req.body?.scanIntervalMinutes !== undefined ? Math.max(15, Number(req.body.scanIntervalMinutes)) : undefined,
        maxProductsPerScan:
          req.body?.maxProductsPerScan !== undefined ? Math.max(1, Number(req.body.maxProductsPerScan)) : undefined,
        maxRequestsPerMinute:
          req.body?.maxRequestsPerMinute !== undefined ? Math.max(1, Number(req.body.maxRequestsPerMinute)) : undefined,
        autoRetry: typeof req.body?.autoRetry === 'boolean' ? req.body.autoRetry : undefined,
        maxRetries:
          req.body?.maxRetries !== undefined ? Math.max(1, Math.min(6, Number(req.body.maxRetries))) : undefined,
        retryBackoffSeconds:
          req.body?.retryBackoffSeconds !== undefined
            ? Math.max(5, Math.min(300, Number(req.body.retryBackoffSeconds)))
            : undefined,
        authConfig: authParsed.value,
        extractionConfig: extractionParsed.value,
        compliance: compliancePatch,
      });

      res.json({ connector });
    }),
  );

  app.post(
    '/api/admin/connectors/:id/test',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const existing = await repo.getConnector(String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Connector not found.' });
        return;
      }
      if (!hasCountryPermission(req.auth, existing.countryCode, 'canManageConnectors')) {
        res.status(403).json({ error: `You do not have connector permission for ${existing.countryCode}.` });
        return;
      }
      try {
        const useAuthorizedFixture = Boolean(req.body?.useAuthorizedFixture);
        const samplePayload =
          typeof req.body?.samplePayload === 'string' ? req.body.samplePayload.slice(0, 500_000) : undefined;
        const contentType = typeof req.body?.contentType === 'string' ? req.body.contentType.slice(0, 120) : undefined;
        const result = await testConnector(existing.id, {
          useAuthorizedFixture,
          samplePayload,
          contentType,
          actorEmail: req.auth!.email,
        });
        await repo.appendAuditLog(
          req.auth!.email,
          'TEST_CONNECTOR',
          'connector',
          result.connectorId,
          `Tested "${result.connectorName}" (${result.testMode ?? 'live_dry_run'}): reachable=${result.reachable}, status=${result.healthStatus}, extracted=${result.extractedCount}.`,
        );
        res.json({ result });
      } catch (err) {
        const msg = sanitizeErrorMessage(err, 'Connector test failed.');
        res.status(/not found/i.test(msg) ? 404 : 500).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/admin/matches/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canModerateListings')) {
        res.status(403).json({ error: 'Global listing moderation permission is required for match approvals.' });
        return;
      }
      const status = String(req.body?.status ?? '');
      if (!['approved', 'rejected'].includes(status)) {
        res.status(400).json({ error: 'Match decision must be approved or rejected.' });
        return;
      }
      const match = await repo.decideProductMatch(
        String(req.params.id),
        req.auth!.email,
        status as 'approved' | 'rejected',
      );
      if (!match) {
        res.status(404).json({ error: 'Product match record not found.' });
        return;
      }
      res.json({ match });
    }),
  );

  app.post(
    '/api/admin/categories',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to create categories.' });
        return;
      }
      const name = String(req.body?.name ?? '').trim();
      if (name.length < 2) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      const category = await repo.createCategory(req.auth!.email, name);
      res.status(201).json({ category });
    }),
  );

  app.post(
    '/api/admin/countries',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global country management permission is required to add a country.' });
        return;
      }
      const code = String(req.body?.code ?? '').trim().toUpperCase();
      const name = String(req.body?.name ?? '').trim();
      const defaultCurrency = String(req.body?.defaultCurrency ?? 'USD').trim().toUpperCase();
      if (!/^[A-Z]{2,3}$/.test(code)) {
        res.status(400).json({ error: 'Country code must be a 2- or 3-letter ISO code (e.g. ET, ZM).' });
        return;
      }
      if (name.length < 2) {
        res.status(400).json({ error: 'Country name is required.' });
        return;
      }

      const supportedCurrencies = Array.isArray(req.body?.supportedCurrencies)
        ? (req.body.supportedCurrencies as unknown[]).map((c) => String(c).trim().toUpperCase()).filter(Boolean)
        : [defaultCurrency, 'USD'];

      const taxInput = req.body?.taxConfig && typeof req.body.taxConfig === 'object' ? req.body.taxConfig : {};
      const country = await repo.updateCountryConfig(req.auth!.email, code, {
        name,
        defaultCurrency,
        supportedCurrencies: Array.from(new Set([defaultCurrency, ...supportedCurrencies])),
        isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : true,
        launchPhase: req.body?.launchPhase ? String(req.body.launchPhase).trim() : 'Expansion Market',
        dialCode: req.body?.dialCode ? String(req.body.dialCode).trim() : '+250',
        deliveryNotes: req.body?.deliveryNotes ? String(req.body.deliveryNotes).trim() : undefined,
        taxConfig: {
          vatRatePercent: Number.isFinite(Number(taxInput.vatRatePercent)) ? Number(taxInput.vatRatePercent) : 18,
          importDutyPercent: Number.isFinite(Number(taxInput.importDutyPercent)) ? Number(taxInput.importDutyPercent) : 25,
          clearingFeeUsd: Number.isFinite(Number(taxInput.clearingFeeUsd)) ? Number(taxInput.clearingFeeUsd) : 12,
          taxLabel: taxInput.taxLabel ? String(taxInput.taxLabel).trim() : `${code} VAT & Customs`,
        },
      });
      res.status(201).json({ country });
    }),
  );

  app.patch(
    '/api/admin/countries/:code',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const code = String(req.params.code ?? '').trim().toUpperCase() as CountryCode;
      if (!/^[A-Z]{2,3}$/.test(code)) {
        res.status(400).json({ error: 'Invalid country code.' });
        return;
      }
      if (!hasCountryPermission(req.auth, code, 'canManageSettings')) {
        res.status(403).json({ error: `You do not have country configuration permission for ${code}.` });
        return;
      }
      if (code === 'RW' && req.body?.isEnabled === false) {
        res.status(400).json({ error: 'Rwanda (RW) is the default launch market and cannot be disabled.' });
        return;
      }

      const taxInput = req.body?.taxConfig && typeof req.body.taxConfig === 'object' ? req.body.taxConfig : undefined;
      const country = await repo.updateCountryConfig(req.auth!.email, code, {
        name: req.body?.name !== undefined ? String(req.body.name).trim() : undefined,
        defaultCurrency: req.body?.defaultCurrency !== undefined ? String(req.body.defaultCurrency).trim().toUpperCase() : undefined,
        supportedCurrencies: Array.isArray(req.body?.supportedCurrencies)
          ? (req.body.supportedCurrencies as unknown[]).map((c) => String(c).trim().toUpperCase()).filter(Boolean)
          : undefined,
        isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
        launchPhase: req.body?.launchPhase !== undefined ? String(req.body.launchPhase).trim() : undefined,
        dialCode: req.body?.dialCode !== undefined ? String(req.body.dialCode).trim() : undefined,
        deliveryNotes: req.body?.deliveryNotes !== undefined ? String(req.body.deliveryNotes).trim() : undefined,
        taxConfig: taxInput
          ? {
              vatRatePercent: taxInput.vatRatePercent !== undefined ? Number(taxInput.vatRatePercent) : undefined,
              importDutyPercent: taxInput.importDutyPercent !== undefined ? Number(taxInput.importDutyPercent) : undefined,
              clearingFeeUsd: taxInput.clearingFeeUsd !== undefined ? Number(taxInput.clearingFeeUsd) : undefined,
              taxLabel: taxInput.taxLabel !== undefined ? String(taxInput.taxLabel).trim() : undefined,
            }
          : undefined,
      });
      res.json({ country });
    }),
  );

  app.post(
    '/api/admin/delivery-destinations',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const countryCode = String(req.body?.countryCode ?? '').trim().toUpperCase() as CountryCode;
      const cityOrZone = String(req.body?.cityOrZone ?? '').trim();
      if (!/^[A-Z]{2,3}$/.test(countryCode) || cityOrZone.length < 2) {
        res.status(400).json({ error: 'countryCode and cityOrZone are required.' });
        return;
      }
      if (!hasCountryPermission(req.auth, countryCode, 'canManageSettings')) {
        res.status(403).json({ error: `You do not have delivery management permission for ${countryCode}.` });
        return;
      }
      const rawRegionType = String(req.body?.regionType ?? '').trim();
      const regionType: 'domestic' | 'cross_border' | 'international_hub' =
        rawRegionType === 'cross_border' || rawRegionType === 'international_hub' || rawRegionType === 'domestic'
          ? rawRegionType
          : req.body?.crossBorderSupported
            ? 'cross_border'
            : 'domestic';

      const baseShippingFee = Number.isFinite(Number(req.body?.baseShippingFee))
        ? Number(req.body.baseShippingFee)
        : Number.isFinite(Number(req.body?.shippingFeeUsd))
          ? Number(req.body.shippingFeeUsd)
          : 5;

      const currencyCode = req.body?.currencyCode
        ? (String(req.body.currencyCode).trim().toUpperCase() as CurrencyCode)
        : req.body?.shippingFeeUsd !== undefined
          ? 'USD'
          : undefined;

      const destination = await repo.upsertDeliveryDestination(req.auth!.email, {
        id: req.body?.id ? String(req.body.id).trim() : undefined,
        countryCode,
        cityOrZone,
        regionType,
        baseShippingFee,
        currencyCode,
        estimatedDaysMin: Number.isFinite(Number(req.body?.estimatedDaysMin)) ? Number(req.body.estimatedDaysMin) : 1,
        estimatedDaysMax: Number.isFinite(Number(req.body?.estimatedDaysMax)) ? Number(req.body.estimatedDaysMax) : 3,
        carrierName: req.body?.carrierName
          ? String(req.body.carrierName).trim()
          : req.body?.regionLabel
            ? String(req.body.regionLabel).trim()
            : 'Regional Express Logistics',
        cashOnDelivery: typeof req.body?.cashOnDelivery === 'boolean' ? req.body.cashOnDelivery : false,
        isActive: req.body?.isActive !== false,
      });
      res.status(201).json({ destination });
    }),
  );

  app.patch(
    '/api/admin/delivery-destinations/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const id = String(req.params.id);
      const boot = await repo.getBootstrapData();
      const existing = boot.deliveryDestinations.find((d) => d.id === id);
      if (!existing) {
        res.status(404).json({ error: 'Delivery destination not found.' });
        return;
      }
      const countryCode = (req.body?.countryCode
        ? String(req.body.countryCode).trim().toUpperCase()
        : existing.countryCode) as CountryCode;
      if (!hasCountryPermission(req.auth, countryCode, 'canManageSettings')) {
        res.status(403).json({ error: `You do not have delivery management permission for ${countryCode}.` });
        return;
      }
      const rawRegionType = req.body?.regionType !== undefined ? String(req.body.regionType).trim() : '';
      const regionType =
        rawRegionType === 'cross_border' || rawRegionType === 'international_hub' || rawRegionType === 'domestic'
          ? rawRegionType
          : existing.regionType;

      const destination = await repo.upsertDeliveryDestination(req.auth!.email, {
        id,
        countryCode,
        cityOrZone: req.body?.cityOrZone ? String(req.body.cityOrZone).trim() : existing.cityOrZone,
        regionType,
        baseShippingFee:
          req.body?.baseShippingFee !== undefined
            ? Number(req.body.baseShippingFee)
            : req.body?.shippingFeeUsd !== undefined
              ? Number(req.body.shippingFeeUsd)
              : existing.baseShippingFee,
        currencyCode:
          req.body?.currencyCode !== undefined
            ? (String(req.body.currencyCode).trim().toUpperCase() as CurrencyCode)
            : existing.currencyCode,
        estimatedDaysMin:
          req.body?.estimatedDaysMin !== undefined ? Number(req.body.estimatedDaysMin) : existing.estimatedDaysMin,
        estimatedDaysMax:
          req.body?.estimatedDaysMax !== undefined ? Number(req.body.estimatedDaysMax) : existing.estimatedDaysMax,
        carrierName:
          req.body?.carrierName !== undefined ? String(req.body.carrierName).trim() : existing.carrierName,
        cashOnDelivery:
          typeof req.body?.cashOnDelivery === 'boolean' ? req.body.cashOnDelivery : existing.cashOnDelivery,
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : existing.isActive,
      });
      res.json({ destination });
    }),
  );

  app.delete(
    '/api/admin/delivery-destinations/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const id = String(req.params.id);
      const boot = await repo.getBootstrapData();
      const existing = boot.deliveryDestinations.find((d) => d.id === id);
      if (!existing) {
        res.status(404).json({ error: 'Delivery destination not found.' });
        return;
      }
      if (!hasCountryPermission(req.auth, existing.countryCode, 'canManageSettings')) {
        res.status(403).json({ error: `You do not have delivery management permission for ${existing.countryCode}.` });
        return;
      }
      await repo.deleteDeliveryDestination(req.auth!.email, id);
      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/admin/fx',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to view FX configuration.' });
        return;
      }
      const state = await repo.getFxState();
      res.json(state);
    }),
  );

  app.patch(
    '/api/admin/fx/config',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to configure FX providers.' });
        return;
      }
      if (req.body?.endpointUrl !== undefined && String(req.body.endpointUrl).trim()) {
        const epCheck = await resolveAndValidateExternalUrl(String(req.body.endpointUrl).trim(), {
          allowLocalhost: false,
        });
        if (!epCheck.valid) {
          res.status(400).json({ error: `Invalid FX endpoint URL: ${epCheck.reason}` });
          return;
        }
      }
      if (req.body?.authHeaderEnv !== undefined && String(req.body.authHeaderEnv).trim()) {
        const envCheck = validateConnectorAuthEnvName(String(req.body.authHeaderEnv).trim());
        if (!envCheck.valid) {
          res.status(400).json({ error: envCheck.reason ?? 'Invalid FX auth env variable name.' });
          return;
        }
      }
      const fxProviderConfig = await repo.updateFxProviderConfig(req.auth!.email, {
        providerName: req.body?.providerName !== undefined ? String(req.body.providerName).trim() : undefined,
        endpointUrl: req.body?.endpointUrl !== undefined ? String(req.body.endpointUrl).trim() : undefined,
        baseCurrency: req.body?.baseCurrency !== undefined ? String(req.body.baseCurrency).trim().toUpperCase() : undefined,
        refreshIntervalMinutes:
          req.body?.refreshIntervalMinutes !== undefined ? Number(req.body.refreshIntervalMinutes) : undefined,
        authHeaderEnv: req.body?.authHeaderEnv !== undefined ? String(req.body.authHeaderEnv).trim() : undefined,
        isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
      });
      res.json({ fxProviderConfig });
    }),
  );

  app.post(
    '/api/admin/fx/sync',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to synchronize FX rates.' });
        return;
      }
      const currentState = await repo.getFxState();
      try {
        const result = await fetchExchangeRatesFromProvider(
          currentState.fxProviderConfig,
          currentState.currencies,
        );
        const saved = await repo.applySyncedFxRates(req.auth!.email, {
          currencies: result.updatedCurrencies,
          historyEntries: result.historyEntries,
          status: result.providerStatus,
          error: null,
          syncedAt: result.syncedAt,
        });
        res.json({ ...saved, message: result.message });
      } catch (err) {
        const msg = sanitizeErrorMessage(err, 'Unable to fetch exchange rates from provider.');
        const saved = await repo.applySyncedFxRates(req.auth!.email, {
          status: 'error',
          error: msg,
        });
        res.status(502).json({ error: msg, ...saved });
      }
    }),
  );

  app.patch(
    '/api/admin/settings',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const targetScope = req.body?.toggleCountryCode
        ? (String(req.body.toggleCountryCode).trim().toUpperCase() as CountryCode)
        : '*';
      if (!hasCountryPermission(req.auth, targetScope, 'canManageSettings')) {
        res.status(403).json({ error: `You do not have settings permission for ${targetScope}.` });
        return;
      }
      const updated = await repo.updateSystemSettings(req.auth!.email, {
        defaultCommissionPercent:
          req.body?.defaultCommissionPercent !== undefined ? Number(req.body.defaultCommissionPercent) : undefined,
        internalCheckoutEnabled:
          typeof req.body?.internalCheckoutEnabled === 'boolean' ? req.body.internalCheckoutEnabled : undefined,
        sponsoredPlacementEnabled:
          typeof req.body?.sponsoredPlacementEnabled === 'boolean' ? req.body.sponsoredPlacementEnabled : undefined,
        schedulerEnabled: typeof req.body?.schedulerEnabled === 'boolean' ? req.body.schedulerEnabled : undefined,
        activeAdBannerText:
          typeof req.body?.activeAdBannerText === 'string' ? req.body.activeAdBannerText : undefined,
        toggleCountryCode: req.body?.toggleCountryCode ? (String(req.body.toggleCountryCode) as CountryCode) : undefined,
        currencyRateUpdate: req.body?.currencyRateUpdate
          ? {
              code: String(req.body.currencyRateUpdate.code) as CurrencyCode,
              rateFromRwf: Number(req.body.currencyRateUpdate.rateFromRwf),
            }
          : undefined,
      });
      res.json(updated);
    }),
  );

  // =========================================================================
  // INTERNATIONAL IMPORTS MODULE (Affiliate Discovery & Cross-Border Estimator)
  // =========================================================================

  // Aurum is a separate, read-only affiliate storefront. These routes never persist
  // products into MarketHub or invoke discovery, review, import, or publish workflows.
  app.get('/api/aurum/categories', rateLimit(60, 60_000), asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=900');
    const result = await fetchAliExpressAffiliateCategories();
    if (!result.ok) { res.status(502).json({ error: 'Categories are temporarily unavailable.' }); return; }
    res.json({ categories: result.categories.map(({ categoryId, categoryName, parentCategoryId }) => ({ categoryId, categoryName, parentCategoryId })) });
  }));

  app.get('/api/aurum/products', rateLimit(60, 60_000), asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await searchAliExpressAffiliateProducts({
      keywords: typeof req.query.q === 'string' ? req.query.q : '',
      categoryId: typeof req.query.category === 'string' ? req.query.category : '',
      minSalePrice: typeof req.query.minPrice === 'string' && req.query.minPrice.trim() ? Number(req.query.minPrice) : undefined,
      maxSalePrice: typeof req.query.maxPrice === 'string' && req.query.maxPrice.trim() ? Number(req.query.maxPrice) : undefined,
      deliveryDays: typeof req.query.deliveryDays === 'string' && ['3', '5', '7', '10'].includes(req.query.deliveryDays)
        ? Number(req.query.deliveryDays) as 3 | 5 | 7 | 10
        : undefined,
      sort: typeof req.query.sort === 'string' && ['SALE_PRICE_ASC', 'SALE_PRICE_DESC'].includes(req.query.sort)
        ? req.query.sort as 'SALE_PRICE_ASC' | 'SALE_PRICE_DESC'
        : 'LAST_VOLUME_DESC',
      page: Number(req.query.page ?? 1),
      pageSize: 24,
      country: 'RW',
      currency: 'USD',
    });
    if (!result.ok) { res.status(502).json({ error: result.message }); return; }
    res.json({ total: result.totalRecordCount, products: result.products.map((product) => ({
      id: product.externalProductId, title: product.title, description: product.description,
      imageUrl: product.imageUrl, images: product.images, price: product.originalPrice,
      currency: product.originalCurrency, affiliateUrl: product.affiliateUrl,
      categoryId: product.categoryIdHint, categoryName: product.categoryNameHint,
      rating: product.rating, reviewCount: product.reviewCount,
    })) });
  }));

  app.get('/api/aurum/products/:id', rateLimit(60, 60_000), asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = String(req.params.id ?? '');
    if (!/^\d{5,30}$/.test(id)) { res.status(400).json({ error: 'Invalid product id.' }); return; }
    const result = await fetchAliExpressProductDetail({ productIds: [id], country: 'RW', targetCurrency: 'USD', trackingId: 'aurum' });
    const product = result.products.find((entry) => entry.externalProductId === id);
    if (!result.ok || !product) { res.status(404).json({ error: 'Product details are unavailable.' }); return; }
    let affiliateUrl = product.hasPromotionLink ? product.affiliateUrl : '';
    if (!affiliateUrl) affiliateUrl = (await generateAliExpressAffiliateLink({ sourceUrls: [product.productUrl], trackingId: 'aurum' })).links.get(product.productUrl) ?? '';
    if (!affiliateUrl || affiliateUrl === product.productUrl) { res.status(404).json({ error: 'An affiliate link is unavailable for this product.' }); return; }
    const shipping = await queryAliExpressProductShipping({
      productId: product.externalProductId,
      targetSalePrice: product.originalPrice,
      destinationCountry: 'RW',
      targetCurrency: 'USD',
      skuId: product.variants.find((variant) => variant.sku)?.sku ?? null,
    });
    res.json({ product: {
      id: product.externalProductId, title: product.title, description: product.description,
      imageUrl: product.imageUrl, images: product.images, price: product.originalPrice,
      currency: product.originalCurrency, affiliateUrl, categoryName: product.categoryNameHint,
      rating: product.rating, reviewCount: product.reviewCount,
      shippingStatus: shipping.shippingOption.rwandaShippingStatus,
      shipsToDestination: shipping.shippingOption.shipsToDestination,
      shippingVerified: shipping.shippingOption.shippingVerified,
      shippingCost: shipping.shippingOption.shippingCost,
      shippingCurrency: shipping.shippingOption.shippingCurrency,
      estimatedDeliveryMinDays: shipping.shippingOption.estimatedDeliveryMinDays,
      estimatedDeliveryMaxDays: shipping.shippingOption.estimatedDeliveryMaxDays,
      shippingMessage: shipping.shippingOption.freeShippingCondition,
    } });
  }));

  app.get(
    '/api/imports/bootstrap',
    asyncHandler(async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const [unifiedProducts, categories] = await Promise.all([
        listUnifiedInternationalProducts({
          store: importsStore,
          currencies: fxState.currencies,
        }),
        listUnifiedInternationalCategories(importsStore),
      ]);
      const suppliers = listUnifiedSuppliers(importsStore, unifiedProducts);
      const aliExpress = suppliers.find((s) => s.supplierType === 'aliexpress_iop');
      const sweepConfig = importsStore.getSweepConfig();
      const hasSuccessfulDiscoveryRun = importsStore
        .getDiscoveryRuns()
        .some((r) => r.status === 'completed' || r.status === 'partial');

      // Expose only non-sensitive supplier discovery info publicly (never env var names or secrets)
      const publicSuppliers = suppliers.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
        supplierType: s.supplierType,
        portalUrl: s.portalUrl,
        isEnabled: s.isEnabled,
        isDemo: s.isDemo,
        status: s.status,
        statusNote: s.statusNote,
        productCount: s.productCount,
        lastSyncAt: s.lastSyncAt,
        lastSuccessAt: s.lastSuccessAt,
      }));

      res.json({
        countries: importsStore.getCountryConfigs().filter((c) => c.isEnabled),
        categories,
        suppliers: publicSuppliers,
        currencies: fxState.currencies,
        liveAliExpressConnected: Boolean(
          aliExpress?.isEnabled && aliExpress.credentialConfig.allCredentialsConfigured,
        ),
        aliExpressStatus: aliExpress?.status ?? 'awaiting_credentials',
        hasSuccessfulDiscoveryRun,
        lastDiscoveryAt: sweepConfig.lastDiscoveryAt,
      });
    }),
  );

  app.get(
    '/api/imports/products',
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const rawCountry = String(req.query.country ?? 'RW').trim().toUpperCase();
      if (!isEastAfricaImportCountry(rawCountry)) {
        res.status(400).json({
          error: 'Invalid destination country. Supported countries: RW, KE, UG, TZ, BI, CD.',
        });
        return;
      }

      const countryConfig = importsStore.getCountryConfig(rawCountry);
      if (!countryConfig || !countryConfig.isEnabled) {
        res.status(404).json({ error: `International imports are not currently enabled for ${rawCountry}.` });
        return;
      }

      const currency = (String(req.query.currency ?? countryConfig.defaultCurrency)
        .trim()
        .toUpperCase() || countryConfig.defaultCurrency) as CurrencyCode;

      const rawShipping = String(req.query.shipping ?? 'all').trim();
      const shippingFilter = [
        'all',
        'free_shipping',
        'paid_shipping',
        'fast_delivery',
        'unverified_shipping',
      ].includes(rawShipping)
        ? (rawShipping as
            | 'all'
            | 'free_shipping'
            | 'paid_shipping'
            | 'fast_delivery'
            | 'unverified_shipping')
        : 'all';

      const rawAvailability = String(req.query.availability ?? 'all').trim();
      const availability = ['all', 'in_stock', 'low_stock'].includes(rawAvailability)
        ? (rawAvailability as 'all' | 'in_stock' | 'low_stock')
        : 'all';

      const rawSort = String(req.query.sort ?? 'best_value').trim();
      const sort = ['best_value', 'lowest_total', 'fast_delivery', 'lowest_price'].includes(rawSort)
        ? (rawSort as 'best_value' | 'lowest_total' | 'fast_delivery' | 'lowest_price')
        : 'best_value';

      const allProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: fxState.currencies,
      });
      const suppliers = listUnifiedSuppliers(importsStore, allProducts);

      const items = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: {
          country: rawCountry,
          currency,
          q: req.query.q ? String(req.query.q) : undefined,
          category: req.query.category ? String(req.query.category) : undefined,
          supplier: req.query.supplier ? String(req.query.supplier) : undefined,
          shippingFilter,
          availability,
          sort,
        },
      });

      const allForDestination = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: {
          country: rawCountry,
          currency,
          shippingFilter: 'all',
          sort: 'best_value',
        },
      });

      const freeShippingCount = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: { country: rawCountry, currency, shippingFilter: 'free_shipping' },
      }).length;

      const paidShippingCount = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: { country: rawCountry, currency, shippingFilter: 'paid_shipping' },
      }).length;

      const fastDeliveryCount = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: { country: rawCountry, currency, shippingFilter: 'fast_delivery' },
      }).length;

      const unverifiedShippingCount = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: { country: rawCountry, currency, shippingFilter: 'unverified_shipping' },
      }).length;

      const aliExpress = suppliers.find((s) => s.supplierType === 'aliexpress_iop');
      const demoSupplier = suppliers.find((s) => s.id === 'sup-demo-intl');
      const sweepConfig = importsStore.getSweepConfig();
      const discoveryRuns = importsStore.getDiscoveryRuns();
      const hasSuccessfulDiscoveryRun = discoveryRuns.some(
        (r) => r.status === 'completed' || r.status === 'partial',
      );
      const aeCreds = inspectAliExpressAutonomousCredentials();
      const awaitingVerificationCount = importsStore
        .getSweepItems()
        .filter(
          (i) =>
            !i.isDuplicate &&
            i.supplierId !== 'sup-demo-intl' &&
            (i.importStatus === 'pending_review' || i.importStatus === 'exception_review'),
        ).length;

      const requestedPage = req.query.page !== undefined ? Math.max(1, Number(req.query.page) || 1) : 1;
      const requestedPageSize =
        req.query.pageSize !== undefined
          ? Math.max(1, Math.min(100, Number(req.query.pageSize) || 12))
          : null;
      const total = items.length;
      const totalPages = requestedPageSize ? Math.max(1, Math.ceil(total / requestedPageSize)) : 1;
      const safePage = Math.min(requestedPage, totalPages);
      const pagedItems = requestedPageSize
        ? items.slice((safePage - 1) * requestedPageSize, safePage * requestedPageSize)
        : items;

      const demoCount = items.filter((i) => i.product.isDemo).length;
      const genuineCount = items.filter((i) => !i.product.isDemo).length;
      const lastDiscoveryAttemptAt = sweepConfig.lastDiscoveryAt || discoveryRuns[0]?.startedAt || null;
      const lastDiscoveryError =
        sweepConfig.lastDiscoveryError || discoveryRuns.find((r) => r.errorMessage)?.errorMessage || null;

      res.json({
        countryConfig,
        displayCurrency: currency,
        items: pagedItems,
        total,
        page: safePage,
        pageSize: requestedPageSize ?? total,
        totalPages,
        totalForDestination: allForDestination.length,
        freeShippingCount,
        paidShippingCount,
        fastDeliveryCount,
        unverifiedShippingCount,
        demoEnabled: Boolean(demoSupplier?.isEnabled && demoSupplier.status !== 'paused'),
        demoCount,
        genuineCount,
        aliExpressStatus: aliExpress?.status ?? 'awaiting_credentials',
        liveAliExpressConnected: Boolean(
          aliExpress?.isEnabled && aliExpress.credentialConfig.allCredentialsConfigured,
        ),
        hasSuccessfulDiscoveryRun,
        lastDiscoveryAt: sweepConfig.lastDiscoveryAt,
        lastDiscoveryAttemptAt,
        lastDiscoveryError,
        emptyStateDiagnostics: {
          aliExpressConfigured: aeCreds.allCredentialsConfigured,
          missingCredentials: aeCreds.missingEnvVars,
          engineStatus: sweepConfig.engineStatus,
          lastDiscoveryAttemptAt,
          lastDiscoveryError,
          awaitingVerificationCount,
          demoEnabled: Boolean(demoSupplier?.isEnabled && demoSupplier.status !== 'paused'),
          demoCount,
          genuineCount,
        },
      });
    }),
  );

  app.get(
    '/api/imports/products/:id',
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const allProducts = await listUnifiedInternationalProducts({
        store: importsStore,
        currencies: fxState.currencies,
      });
      const product = await getUnifiedInternationalProductById({
        id: String(req.params.id),
        store: importsStore,
        currencies: fxState.currencies,
      });
      if (
        !product ||
        (product.isSweepImported && product.isPublished === false) ||
        product.availability === 'unavailable' ||
        product.availability === 'out_of_stock'
      ) {
        res.status(404).json({ error: 'International product not found.' });
        return;
      }

      const rawCountry = String(req.query.country ?? 'RW').trim().toUpperCase();
      if (!isEastAfricaImportCountry(rawCountry)) {
        res.status(400).json({ error: 'Invalid destination country.' });
        return;
      }

      const countryConfig = importsStore.getCountryConfig(rawCountry);
      if (!countryConfig) {
        res.status(404).json({ error: 'Destination country configuration not found.' });
        return;
      }

      const suppliers = listUnifiedSuppliers(importsStore, allProducts);
      const supplier = suppliers.find((s) => s.id === product.supplierId);
      if (!supplier || (!supplier.isEnabled && !product.isSweepImported) || (supplier.status === 'paused' && !product.isSweepImported)) {
        res.status(404).json({ error: 'Supplier for this product is currently disabled.' });
        return;
      }

      const shipping = product.shippingOptions[rawCountry];
      if (!shipping || !shipping.shipsToDestination) {
        res.status(404).json({
          error: `This product does not currently have a verified shipping option to ${countryConfig.countryName}.`,
        });
        return;
      }

      const currency = (String(req.query.currency ?? countryConfig.defaultCurrency)
        .trim()
        .toUpperCase() || countryConfig.defaultCurrency) as CurrencyCode;

      const landedCost = calculateInternationalLandedCost({
        product,
        shipping,
        countryConfig,
        displayCurrency: currency,
        currencies: fxState.currencies,
      });

      const comparable = filterAndSortInternationalCatalog({
        products: allProducts,
        suppliers,
        countryConfig,
        currencies: fxState.currencies,
        query: {
          country: rawCountry,
          currency,
          category: product.categorySlug,
          sort: 'lowest_total',
        },
      })
        .filter((item) => item.product.id !== product.id)
        .slice(0, 3);

      res.json({
        product,
        supplier: {
          id: supplier.id,
          name: supplier.name,
          slug: supplier.slug,
          isDemo: supplier.isDemo,
          portalUrl: supplier.portalUrl,
          status: supplier.status,
          statusNote: supplier.statusNote,
        },
        countryConfig,
        shipping,
        convertedPrice: landedCost.productPriceConverted,
        displayCurrency: currency,
        landedCost,
        comparable,
      });
    }),
  );

  // --- Admin International Imports Management Endpoints ---
  app.get(
    '/api/admin/imports/overview',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (_req, res) => {
      const importsStore = getInternationalImportsStore();
      res.json({
        suppliers: importsStore.getSuppliers(),
        categories: importsStore.getCategories(),
        countryConfigs: importsStore.getCountryConfigs(),
        totalProducts: importsStore.getProducts().length,
        syncLogs: importsStore.getSyncLogs(),
      });
    }),
  );

  app.patch(
    '/api/admin/imports/suppliers/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to manage international suppliers.',
        });
        return;
      }

      const envFields = ['appKeyEnvVar', 'appSecretEnvVar', 'trackingIdEnvVar'] as const;
      for (const field of envFields) {
        if (req.body?.[field] !== undefined && String(req.body[field]).trim()) {
          const check = validateConnectorAuthEnvName(String(req.body[field]).trim());
          if (!check.valid) {
            res.status(400).json({ error: `${field}: ${check.reason}` });
            return;
          }
        }
      }

      if (req.body?.endpointUrl !== undefined && String(req.body.endpointUrl).trim()) {
        const epCheck = await resolveAndValidateExternalUrl(String(req.body.endpointUrl).trim(), {
          allowLocalhost: false,
        });
        if (!epCheck.valid) {
          res.status(400).json({ error: `Invalid supplier feed URL: ${epCheck.reason}` });
          return;
        }
      }

      try {
        const importsStore = getInternationalImportsStore();
        const updated = importsStore.updateSupplier(String(req.params.id), {
          isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
          endpointUrl: req.body?.endpointUrl !== undefined ? String(req.body.endpointUrl) : undefined,
          appKeyEnvVar: req.body?.appKeyEnvVar !== undefined ? String(req.body.appKeyEnvVar) : undefined,
          appSecretEnvVar: req.body?.appSecretEnvVar !== undefined ? String(req.body.appSecretEnvVar) : undefined,
          trackingIdEnvVar: req.body?.trackingIdEnvVar !== undefined ? String(req.body.trackingIdEnvVar) : undefined,
          statusNote: req.body?.statusNote !== undefined ? String(req.body.statusNote) : undefined,
        });
        if (!updated) {
          res.status(404).json({ error: 'International supplier not found.' });
          return;
        }
        await persistSupplierStateToPostgres(updated);
        await repo.appendAuditLog(
          req.auth!.email,
          'UPDATE_INTL_SUPPLIER',
          'international_supplier',
          updated.id,
          `Updated international supplier "${updated.name}" (enabled=${updated.isEnabled}, status=${updated.status}).`,
        );
        res.json({ supplier: updated });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update supplier.' });
      }
    }),
  );

  app.post(
    '/api/admin/imports/demo/toggle',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to toggle the DEMO reference catalogue.',
        });
        return;
      }
      await ensureImportsHydrated();
      const importsStore = getInternationalImportsStore();
      const bodyDesired =
        typeof req.body?.isEnabled === 'boolean'
          ? req.body.isEnabled
          : typeof req.body?.enabled === 'boolean'
            ? req.body.enabled
            : undefined;
      const desiredEnabled =
        bodyDesired !== undefined
          ? bodyDesired
          : !(importsStore.getSupplierById('sup-demo-intl')?.isEnabled ?? true);
      const updated = importsStore.setDemoCatalogEnabled(desiredEnabled);
      if (!updated) {
        res.status(404).json({ error: 'DEMO reference supplier not found.' });
        return;
      }
      await persistSupplierStateToPostgres(updated);
      const demoCount = updated.isEnabled
        ? importsStore.getProducts().filter((p) => p.isDemo && p.supplierId === 'sup-demo-intl').length
        : 0;
      await repo.appendAuditLog(
        req.auth!.email,
        'TOGGLE_DEMO_INTL_CATALOG',
        'international_supplier',
        updated.id,
        `${updated.isEnabled ? 'Enabled' : 'Disabled'} DEMO sample international catalogue (demoCount=${demoCount}).`,
      );
      res.json({ supplier: updated, demoEnabled: updated.isEnabled, demoCount });
    }),
  );

  app.post(
    '/api/admin/imports/suppliers/:id/test',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to test international suppliers.',
        });
        return;
      }
      const rawCountry = String(req.body?.destinationCountry ?? 'RW').trim().toUpperCase();
      if (!isEastAfricaImportCountry(rawCountry)) {
        res.status(400).json({ error: 'Valid destinationCountry (RW, KE, UG, TZ, BI, CD) is required.' });
        return;
      }
      try {
        const importsStore = getInternationalImportsStore();
        const result = await importsStore.testSupplierAdapter(
          String(req.params.id),
          rawCountry,
          req.auth!.email,
          { verifyLiveApi: req.body?.verifyLiveApi !== false },
        );
        await repo.appendAuditLog(
          req.auth!.email,
          'TEST_INTL_SUPPLIER',
          'international_supplier',
          result.supplier.id,
          `Tested "${result.supplier.name}" for ${rawCountry}: passed=${result.passed}, configured=${result.credentialsConfigured}.`,
        );
        res.json(result);
      } catch (err) {
        const msg = sanitizeErrorMessage(err, 'Supplier adapter test failed.');
        res.status(/not found/i.test(msg) ? 404 : 500).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/admin/imports/suppliers/:id/sync',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to sync international suppliers.',
        });
        return;
      }
      const rawCountry = String(req.body?.destinationCountry ?? 'RW').trim().toUpperCase();
      if (!isEastAfricaImportCountry(rawCountry)) {
        res.status(400).json({ error: 'Valid destinationCountry (RW, KE, UG, TZ, BI, CD) is required.' });
        return;
      }
      try {
        const importsStore = getInternationalImportsStore();
        const result = await importsStore.syncSupplier({
          supplierId: String(req.params.id),
          destinationCountry: rawCountry,
          keywords: req.body?.keywords ? String(req.body.keywords).slice(0, 100) : undefined,
          categoryId: req.body?.categoryId ? String(req.body.categoryId) : undefined,
          actorEmail: req.auth!.email,
        });
        await repo.appendAuditLog(
          req.auth!.email,
          'SYNC_INTL_SUPPLIER',
          'international_supplier',
          result.supplier.id,
          `Sync "${result.supplier.name}" (${rawCountry}): status=${result.log.status}, products=${result.syncedCount}.`,
        );
        res.json(result);
      } catch (err) {
        const msg = sanitizeErrorMessage(err, 'International supplier sync failed.');
        res.status(/not found/i.test(msg) ? 404 : 500).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/admin/imports/categories',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to create import categories.' });
        return;
      }
      const name = String(req.body?.name ?? '').trim();
      if (name.length < 2) {
        res.status(400).json({ error: 'Category name must be at least 2 characters.' });
        return;
      }
      try {
        const importsStore = getInternationalImportsStore();
        const category = importsStore.createCategory({
          name,
          aliexpressCategoryId: req.body?.aliexpressCategoryId ? String(req.body.aliexpressCategoryId) : undefined,
        });
        await repo.appendAuditLog(
          req.auth!.email,
          'CREATE_INTL_CATEGORY',
          'international_category',
          category.id,
          `Created international import category "${category.name}".`,
        );
        res.status(201).json({ category });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create category.' });
      }
    }),
  );

  app.patch(
    '/api/admin/imports/categories/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to manage import categories.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const category = importsStore.updateCategory(String(req.params.id), {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
        aliexpressCategoryId:
          req.body?.aliexpressCategoryId !== undefined
            ? req.body.aliexpressCategoryId
              ? String(req.body.aliexpressCategoryId)
              : null
            : undefined,
      });
      if (!category) {
        res.status(404).json({ error: 'International category not found.' });
        return;
      }
      await repo.appendAuditLog(
        req.auth!.email,
        'UPDATE_INTL_CATEGORY',
        'international_category',
        category.id,
        `Updated international category "${category.name}" (active=${category.isActive}).`,
      );
      res.json({ category });
    }),
  );

  app.patch(
    '/api/admin/imports/countries/:code',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const code = String(req.params.code ?? '').trim().toUpperCase();
      if (!isEastAfricaImportCountry(code)) {
        res.status(400).json({ error: 'Unsupported destination country code.' });
        return;
      }
      if (!hasCountryPermission(req.auth, code, 'canManageSettings')) {
        res.status(403).json({ error: `You do not have settings permission for ${code}.` });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const updated = importsStore.updateCountryConfig(code, {
        isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
        importDutyPercent:
          req.body?.importDutyPercent !== undefined ? Number(req.body.importDutyPercent) : undefined,
        vatPercent: req.body?.vatPercent !== undefined ? Number(req.body.vatPercent) : undefined,
        otherFeesUsd: req.body?.otherFeesUsd !== undefined ? Number(req.body.otherFeesUsd) : undefined,
        otherFeesLabel: req.body?.otherFeesLabel !== undefined ? String(req.body.otherFeesLabel) : undefined,
        deMinimisThresholdUsd:
          req.body?.deMinimisThresholdUsd !== undefined ? Number(req.body.deMinimisThresholdUsd) : undefined,
        taxAuthorityLabel:
          req.body?.taxAuthorityLabel !== undefined ? String(req.body.taxAuthorityLabel) : undefined,
        customsNotes: req.body?.customsNotes !== undefined ? String(req.body.customsNotes) : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Destination country import config not found.' });
        return;
      }
      await repo.appendAuditLog(
        req.auth!.email,
        'UPDATE_INTL_COUNTRY_CONFIG',
        'international_country',
        updated.countryCode,
        `Updated import cost assumptions for ${updated.countryName}: duty=${updated.importDutyPercent}%, VAT=${updated.vatPercent}%, other=$${updated.otherFeesUsd}.`,
      );
      res.json({ countryConfig: updated });
    }),
  );

  // =========================================================================
  // PRODUCT SWEEP & AUTO-PUBLISHING ADMIN ENDPOINTS
  // =========================================================================

  app.get(
    '/api/admin/sweep/overview',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req, res) => {
      await ensureImportsHydrated(true);
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const config = importsStore.getSweepConfig();
      const jobs = importsStore.getSweepJobs();
      const allItems = importsStore.getSweepItems();
      const alerts = importsStore.getSweepAlerts();
      const discoveryRuns = importsStore.getDiscoveryRuns();
      const creds = inspectAliExpressAutonomousCredentials();
      const [canonicalCategories, canonicalProducts, diagnostics] = await Promise.all([
        listCanonicalCategories(),
        listCanonicalProductsForMatching(),
        runImportVisibilityDiagnostics({
          store: importsStore,
          currencies: fxState.currencies,
        }),
      ]);

      const shippingFilter = req.query.shippingStatus ? String(req.query.shippingStatus).trim() : '';
      const importStatusFilter = req.query.importStatus ? String(req.query.importStatus).trim() : '';
      const searchQ = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

      const filteredItems = allItems.filter((item) => {
        if (shippingFilter && item.rwandaShippingStatus !== shippingFilter) return false;
        if (importStatusFilter && item.importStatus !== importStatusFilter) return false;
        if (searchQ) {
          const hay = `${item.title} ${item.sellerName ?? ''} ${item.supplierProductId} ${item.sku ?? ''} ${item.categoryName}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      });

      const analytics = computeSweepAnalytics({
        jobs,
        items: allItems,
        currencies: fxState.currencies,
        discoveryRuns,
        visibleInPublicCatalogCount: diagnostics.visibleInPublicCatalogCount,
        missingFromPublicCatalogCount: diagnostics.missingFromPublicCatalogCount,
      });

      res.json({
        config,
        analytics,
        diagnostics,
        jobs: jobs.slice(0, 40),
        items: filteredItems,
        alerts: alerts.slice(0, 50),
        history: importsStore.getSweepHistory().slice(0, 80),
        categories: importsStore.getCategories(),
        canonicalCategories,
        marketplaceProducts: canonicalProducts.map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          categoryId: p.categoryId,
        })),
        suppliers: importsStore.getSuppliers(),
        discoveryCategories: importsStore.getDiscoveryCategories(),
        discoveryRuns: discoveryRuns.slice(0, 50),
        credentialStatus: creds,
        workerLockStatus: importsStore.getWorkerLock() ?? null,
        publicationHistory: importsStore.getPublicationHistory().slice(0, 80),
        supplierStatusHistory: importsStore.getSupplierStatusHistory().slice(0, 80),
      });
    }),
  );

  app.post(
    '/api/admin/sweep/diagnostics/check',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (_req, res) => {
      await ensureImportsHydrated(true);
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const report = await runImportVisibilityDiagnostics({
        store: importsStore,
        currencies: fxState.currencies,
      });
      res.json({ report });
    }),
  );

  app.post(
    '/api/admin/sweep/diagnostics/repair',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(10, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to repair import catalogue links.',
        });
        return;
      }
      await ensureImportsHydrated(true);
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const result = await repairMissingImportCatalogLinks({
        store: importsStore,
        currencies: fxState.currencies,
        actorEmail: req.auth!.email,
      });
      await repo.appendAuditLog(
        req.auth!.email,
        'REPAIR_SWEEP_CATALOG_LINKS',
        'product_sweep',
        'diagnostics',
        `Repaired ${result.repairedCount} missing unified catalogue link(s); alreadyHealthy=${result.alreadyHealthyCount}, skipped=${result.skippedCount}.`,
      );
      res.json(result);
    }),
  );

  app.patch(
    '/api/admin/sweep/config',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(30, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to configure Product Sweep.' });
        return;
      }

      const validRounding: SweepRoundingMode[] = ['none', 'nearest_whole', 'nearest_10', 'nearest_100', 'psychological_99'];
      const validPublishModes: SweepPublishMode[] = ['MANUAL_APPROVAL', 'AUTO_PUBLISH'];

      const roundingMode = req.body?.roundingMode ? String(req.body.roundingMode).trim() as SweepRoundingMode : undefined;
      if (roundingMode && !validRounding.includes(roundingMode)) {
        res.status(400).json({ error: 'Invalid roundingMode value.' });
        return;
      }

      const publishingMode = req.body?.publishingMode ? String(req.body.publishingMode).trim() as SweepPublishMode : undefined;
      if (publishingMode && !validPublishModes.includes(publishingMode)) {
        res.status(400).json({ error: 'publishingMode must be MANUAL_APPROVAL or AUTO_PUBLISH.' });
        return;
      }

      const defaultMarkupPercent =
        req.body?.defaultMarkupPercent !== undefined ? Number(req.body.defaultMarkupPercent) : undefined;
      if (defaultMarkupPercent !== undefined && (!Number.isFinite(defaultMarkupPercent) || defaultMarkupPercent < 0 || defaultMarkupPercent > 500)) {
        res.status(400).json({ error: 'defaultMarkupPercent must be between 0 and 500.' });
        return;
      }

      const discoveryIntervalMinutes =
        req.body?.discoveryIntervalMinutes !== undefined ? Number(req.body.discoveryIntervalMinutes) : undefined;
      if (
        discoveryIntervalMinutes !== undefined &&
        (!Number.isFinite(discoveryIntervalMinutes) || discoveryIntervalMinutes < 15 || discoveryIntervalMinutes > 10080)
      ) {
        res.status(400).json({ error: 'discoveryIntervalMinutes must be between 15 and 10080.' });
        return;
      }

      const productsPerRun =
        req.body?.productsPerRun !== undefined ? Number(req.body.productsPerRun) : undefined;
      if (
        productsPerRun !== undefined &&
        (!Number.isFinite(productsPerRun) || productsPerRun < 1 || productsPerRun > 200)
      ) {
        res.status(400).json({ error: 'productsPerRun must be between 1 and 200.' });
        return;
      }

      const productsPerCategory =
        req.body?.productsPerCategory !== undefined ? Number(req.body.productsPerCategory) : undefined;
      if (
        productsPerCategory !== undefined &&
        (!Number.isFinite(productsPerCategory) || productsPerCategory < 1 || productsPerCategory > 50)
      ) {
        res.status(400).json({ error: 'productsPerCategory must be between 1 and 50.' });
        return;
      }

      const dailyApiRequestLimit =
        req.body?.dailyApiRequestLimit !== undefined ? Number(req.body.dailyApiRequestLimit) : undefined;
      if (
        dailyApiRequestLimit !== undefined &&
        (!Number.isFinite(dailyApiRequestLimit) || dailyApiRequestLimit < 10 || dailyApiRequestLimit > 100_000)
      ) {
        res.status(400).json({ error: 'dailyApiRequestLimit must be between 10 and 100000.' });
        return;
      }

      const minQualityScore =
        req.body?.minQualityScore !== undefined ? Number(req.body.minQualityScore) : undefined;
      if (
        minQualityScore !== undefined &&
        (!Number.isFinite(minQualityScore) || minQualityScore < 0 || minQualityScore > 1)
      ) {
        res.status(400).json({ error: 'minQualityScore must be between 0 and 1.' });
        return;
      }

      const maxImportedProducts =
        req.body?.maxImportedProducts !== undefined ? Number(req.body.maxImportedProducts) : undefined;
      if (
        maxImportedProducts !== undefined &&
        (!Number.isFinite(maxImportedProducts) || maxImportedProducts < 1 || maxImportedProducts > 50_000)
      ) {
        res.status(400).json({ error: 'maxImportedProducts must be between 1 and 50000.' });
        return;
      }

      const maxRetryAttempts =
        req.body?.maxRetryAttempts !== undefined ? Number(req.body.maxRetryAttempts) : undefined;
      if (
        maxRetryAttempts !== undefined &&
        (!Number.isFinite(maxRetryAttempts) || maxRetryAttempts < 1 || maxRetryAttempts > 10)
      ) {
        res.status(400).json({ error: 'maxRetryAttempts must be between 1 and 10.' });
        return;
      }

      const retryBackoffMinutes =
        req.body?.retryBackoffMinutes !== undefined ? Number(req.body.retryBackoffMinutes) : undefined;
      if (
        retryBackoffMinutes !== undefined &&
        (!Number.isFinite(retryBackoffMinutes) || retryBackoffMinutes < 1 || retryBackoffMinutes > 1440)
      ) {
        res.status(400).json({ error: 'retryBackoffMinutes must be between 1 and 1440.' });
        return;
      }

      const parseNullableNumber = (val: unknown): number | null | undefined => {
        if (val === undefined) return undefined;
        if (val === null || val === '') return null;
        const n = Number(val);
        return Number.isFinite(n) ? n : undefined;
      };

      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const result = await updateSweepConfiguration({
        store: importsStore,
        currencies: fxState.currencies,
        actorEmail: req.auth!.email,
        recalculateExisting: Boolean(req.body?.recalculateExisting),
        patch: {
          defaultMarkupPercent,
          roundingMode,
          categoryMarkupOverrides:
            req.body?.categoryMarkupOverrides && typeof req.body.categoryMarkupOverrides === 'object'
              ? (req.body.categoryMarkupOverrides as Record<string, number>)
              : undefined,
          publishingMode,
          autoPublishRequireFreeRwanda:
            typeof req.body?.autoPublishRequireFreeRwanda === 'boolean'
              ? req.body.autoPublishRequireFreeRwanda
              : undefined,
          monitorIntervalMinutes:
            req.body?.monitorIntervalMinutes !== undefined ? Number(req.body.monitorIntervalMinutes) : undefined,
          maxRequestsPerMinute:
            req.body?.maxRequestsPerMinute !== undefined ? Number(req.body.maxRequestsPerMinute) : undefined,
          discoveryIntervalMinutes,
          productsPerRun,
          productsPerCategory,
          dailyApiRequestLimit,
          minQualityScore,
          maxImportedProducts,
          enableDuplicateDetection:
            typeof req.body?.enableDuplicateDetection === 'boolean'
              ? req.body.enableDuplicateDetection
              : undefined,
          maxRetryAttempts,
          retryBackoffMinutes,
          destinationCountry:
            req.body?.destinationCountry === 'RW' ? 'RW' : undefined,
          minSupplierPriceUsd: parseNullableNumber(req.body?.minSupplierPriceUsd),
          maxSupplierPriceUsd: parseNullableNumber(req.body?.maxSupplierPriceUsd),
          minSellerRating: parseNullableNumber(req.body?.minSellerRating),
          minReviewCount: parseNullableNumber(req.body?.minReviewCount),
          maxDeliveryDays: parseNullableNumber(req.body?.maxDeliveryDays),
        },
      });

      await repo.appendAuditLog(
        req.auth!.email,
        'UPDATE_SWEEP_CONFIG',
        'product_sweep',
        'default',
        `Updated Product Sweep settings: markup=${result.config.defaultMarkupPercent}%, mode=${result.config.publishingMode}, interval=${result.config.discoveryIntervalMinutes}m, recalculated=${result.recalculatedCount}.`,
      );
      res.json(result);
    }),
  );

  // Autonomous Discovery Engine Control & Category Endpoints
  app.post(
    '/api/admin/sweep/engine/start',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to control autonomous discovery.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const creds = inspectAliExpressAutonomousCredentials();
      if (!creds.allCredentialsConfigured) {
        const blockedConfig = importsStore.updateSweepConfig(
          {
            engineStatus: 'NEEDS_CONFIGURATION',
            lastDiscoveryError: `Missing official AliExpress Affiliate credentials: ${creds.missingEnvVars.join(', ')}`,
          },
          req.auth!.email,
        );
        await persistSweepStateToPostgres({ config: blockedConfig });
        res.status(400).json({
          error: `AliExpress Affiliate API credentials missing (${creds.missingEnvVars.join(', ')}). Configure environment variables before starting autonomous discovery.`,
          missingEnvVars: creds.missingEnvVars,
          credentialStatus: creds,
          config: blockedConfig,
        });
        return;
      }

      const config = importsStore.updateSweepConfig(
        {
          engineStatus: 'RUNNING',
          lastDiscoveryError: null,
          nextDiscoveryAt: new Date(Date.now() + Math.max(15, importsStore.getSweepConfig().discoveryIntervalMinutes) * 60_000).toISOString(),
        },
        req.auth!.email,
      );
      await persistSweepStateToPostgres({ config });
      await repo.appendAuditLog(
        req.auth!.email,
        'START_AUTONOMOUS_DISCOVERY',
        'product_sweep',
        'engine',
        'Started Autonomous AliExpress Discovery & Publishing Engine.',
      );

      let discoveryResult = null;
      if (req.body?.runNow) {
        const fxState = await repo.getFxState();
        discoveryResult = await runAutonomousDiscoveryCycle({
          store: importsStore,
          currencies: fxState.currencies,
          workerId: `admin-${req.auth!.email}`,
          triggerSource: 'admin_manual',
          force: true,
          onAdminNotification: async (alert) => {
            await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
          },
        });
      }

      res.json({ config: importsStore.getSweepConfig(), discoveryResult });
    }),
  );

  app.post(
    '/api/admin/sweep/engine/pause',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to control autonomous discovery.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const config = importsStore.updateSweepConfig({ engineStatus: 'PAUSED' }, req.auth!.email);
      await persistSweepStateToPostgres({ config });
      await repo.appendAuditLog(
        req.auth!.email,
        'PAUSE_AUTONOMOUS_DISCOVERY',
        'product_sweep',
        'engine',
        'Paused Autonomous AliExpress Discovery & Publishing Engine.',
      );
      res.json({ config });
    }),
  );

  app.post(
    '/api/admin/sweep/engine/resume',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to control autonomous discovery.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const creds = inspectAliExpressAutonomousCredentials();
      if (!creds.allCredentialsConfigured) {
        const blockedConfig = importsStore.updateSweepConfig(
          {
            engineStatus: 'NEEDS_CONFIGURATION',
            lastDiscoveryError: `Missing official AliExpress Affiliate credentials: ${creds.missingEnvVars.join(', ')}`,
          },
          req.auth!.email,
        );
        await persistSweepStateToPostgres({ config: blockedConfig });
        res.status(400).json({
          error: `AliExpress Affiliate API credentials missing (${creds.missingEnvVars.join(', ')}).`,
          missingEnvVars: creds.missingEnvVars,
          config: blockedConfig,
        });
        return;
      }
      const config = importsStore.updateSweepConfig(
        {
          engineStatus: 'RUNNING',
          lastDiscoveryError: null,
        },
        req.auth!.email,
      );
      await persistSweepStateToPostgres({ config });
      await repo.appendAuditLog(
        req.auth!.email,
        'RESUME_AUTONOMOUS_DISCOVERY',
        'product_sweep',
        'engine',
        'Resumed Autonomous AliExpress Discovery & Publishing Engine.',
      );
      res.json({ config });
    }),
  );

  app.post(
    '/api/admin/sweep/discovery/run',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(10, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({ error: 'Global connector permission is required to trigger discovery runs.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const categorySlugs = Array.isArray(req.body?.categorySlugs)
        ? req.body.categorySlugs.map((s: unknown) => String(s).trim()).filter(Boolean)
        : undefined;

      const result = await runAutonomousDiscoveryCycle({
        store: importsStore,
        currencies: fxState.currencies,
        workerId: `admin-${req.auth!.email}`,
        triggerSource: 'admin_manual',
        force: true,
        categorySlugs,
        onAdminNotification: async (alert) => {
          await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
        },
      });

      await repo.appendAuditLog(
        req.auth!.email,
        'RUN_AUTONOMOUS_DISCOVERY',
        'product_sweep',
        result.run?.id ?? 'discovery',
        `Triggered autonomous discovery cycle: status=${result.status}, discovered=${result.discoveredCount}, freeRW=${result.freeRwandaCount}, published=${result.publishedCount}, exceptions=${result.exceptionCount}.`,
      );
      res.json(result);
    }),
  );

  app.post(
    '/api/admin/sweep/runs/:id/retry',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(10, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({ error: 'Global connector permission is required to retry discovery runs.' });
        return;
      }
      await ensureImportsHydrated(true);
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      try {
        const result = await retryFailedDiscoveryRun({
          store: importsStore,
          runId: String(req.params.id),
          currencies: fxState.currencies,
          actorEmail: req.auth!.email,
        });
        await repo.appendAuditLog(
          req.auth!.email,
          'RETRY_DISCOVERY_RUN',
          'product_sweep',
          result.run?.id ?? String(req.params.id),
          `Retried discovery run ${req.params.id}: status=${result.status}, discovered=${result.discoveredCount}, published=${result.publishedCount}.`,
        );
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to retry discovery run.';
        const status = /not found/i.test(msg) ? 404 : /currently active/i.test(msg) ? 409 : 400;
        res.status(status).json({ error: msg });
      }
    }),
  );

  app.get(
    '/api/admin/sweep/categories',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req, res) => {
      const importsStore = getInternationalImportsStore();
      const canonicalCategories = await listCanonicalCategories();
      const refreshAliExpress = req.query.syncAliExpress === 'true';
      const aliExpressSync = refreshAliExpress
        ? await fetchAliExpressAffiliateCategories()
        : null;
      res.json({
        discoveryCategories: importsStore.getDiscoveryCategories(),
        canonicalCategories,
        aliExpressSync,
      });
    }),
  );

  app.post(
    '/api/admin/sweep/categories',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to manage discovery categories.' });
        return;
      }
      const name = String(req.body?.name ?? '').trim();
      const markethubCategorySlug = String(req.body?.markethubCategorySlug ?? '').trim();
      const rawKeywords = Array.isArray(req.body?.keywords)
        ? req.body.keywords.map((k: unknown) => String(k).trim()).filter(Boolean).join(' ')
        : String(req.body?.keywords ?? '').trim();

      if (name.length < 2 || !markethubCategorySlug) {
        res.status(400).json({ error: 'Category name and markethubCategorySlug are required.' });
        return;
      }

      const importsStore = getInternationalImportsStore();
      let created: DiscoveryCategoryConfig;
      try {
        created = importsStore.createDiscoveryCategory({
          name,
          aliexpressCategoryId: String(req.body?.aliexpressCategoryId ?? '').trim(),
          markethubCategorySlug,
          keywords: rawKeywords || name.toLowerCase(),
          isEnabled: req.body?.isEnabled !== undefined ? Boolean(req.body.isEnabled) : true,
        });
      } catch (err) {
        res.status(409).json({ error: err instanceof Error ? err.message : 'Discovery category already exists.' });
        return;
      }
      await persistSweepStateToPostgres({ discoveryCategory: created });
      await repo.appendAuditLog(
        req.auth!.email,
        'ADD_DISCOVERY_CATEGORY',
        'discovery_category',
        created.id,
        `Added autonomous discovery category "${created.name}" -> MarketHub "${created.markethubCategorySlug}".`,
      );
      res.status(201).json({ category: created });
    }),
  );

  app.patch(
    '/api/admin/sweep/categories/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageSettings')) {
        res.status(403).json({ error: 'Global settings permission is required to manage discovery categories.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const patch: Partial<DiscoveryCategoryConfig> = {};
      if (typeof req.body?.isEnabled === 'boolean') patch.isEnabled = req.body.isEnabled;
      if (req.body?.name !== undefined) patch.name = String(req.body.name).trim();
      if (req.body?.markethubCategorySlug !== undefined) {
        patch.markethubCategorySlug = String(req.body.markethubCategorySlug).trim();
      }
      if (req.body?.aliexpressCategoryId !== undefined) {
        patch.aliexpressCategoryId = String(req.body.aliexpressCategoryId ?? '').trim();
      }
      if (req.body?.keywords !== undefined) {
        patch.keywords = Array.isArray(req.body.keywords)
          ? req.body.keywords.map((k: unknown) => String(k).trim()).filter(Boolean).join(' ')
          : String(req.body.keywords ?? '').trim();
      }
      if (req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) {
        patch.sortOrder = Number(req.body.sortOrder);
      }

      const updated = importsStore.updateDiscoveryCategory(String(req.params.id), patch);
      if (!updated) {
        res.status(404).json({ error: 'Discovery category not found.' });
        return;
      }
      await persistSweepStateToPostgres({ discoveryCategory: updated });
      await repo.appendAuditLog(
        req.auth!.email,
        'UPDATE_DISCOVERY_CATEGORY',
        'discovery_category',
        updated.id,
        `Updated discovery category "${updated.name}" (enabled=${updated.isEnabled}).`,
      );
      res.json({ category: updated });
    }),
  );

  app.post(
    '/api/admin/sweep/run',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(20, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({ error: 'Global connector permission is required to execute product sweeps.' });
        return;
      }

      const rawUrls: string[] = [];
      if (typeof req.body?.url === 'string' && req.body.url.trim()) {
        rawUrls.push(req.body.url.trim());
      }
      if (typeof req.body?.urlsText === 'string' && req.body.urlsText.trim()) {
        for (const line of req.body.urlsText.split(/\r?\n/)) {
          if (line.trim()) rawUrls.push(line.trim());
        }
      }
      if (Array.isArray(req.body?.urls)) {
        for (const entry of req.body.urls as unknown[]) {
          const s = String(entry ?? '').trim();
          if (s) rawUrls.push(s);
        }
      }

      const uniqueUrls = Array.from(new Set(rawUrls)).slice(0, 25);
      if (uniqueUrls.length === 0) {
        res.status(400).json({ error: 'Provide at least one HTTPS product, store, category, collection, or feed URL to sweep.' });
        return;
      }

      const overrideMarkup =
        req.body?.overrideMarkupPercent !== undefined && req.body?.overrideMarkupPercent !== ''
          ? Number(req.body.overrideMarkupPercent)
          : undefined;
      if (overrideMarkup !== undefined && (!Number.isFinite(overrideMarkup) || overrideMarkup < 0 || overrideMarkup > 500)) {
        res.status(400).json({ error: 'overrideMarkupPercent must be between 0 and 500.' });
        return;
      }

      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const sweepResult = await executeProductSweep({
        urls: uniqueUrls,
        store: importsStore,
        currencies: fxState.currencies,
        actorEmail: req.auth!.email,
        targetCountry: 'RW',
        categoryIdOverride: req.body?.categoryId ? String(req.body.categoryId).trim() : undefined,
        overrideMarkupPercent: overrideMarkup,
        quantity: req.body?.quantity !== undefined ? Number(req.body.quantity) : 1,
      });

      await repo.appendAuditLog(
        req.auth!.email,
        'RUN_PRODUCT_SWEEP',
        'product_sweep',
        sweepResult.jobs[0]?.id ?? 'batch',
        `Ran Product Sweep across ${uniqueUrls.length} URL(s): imported=${sweepResult.importedItems.length}, duplicates=${sweepResult.duplicatesSkipped}, failed=${sweepResult.failedCount}.`,
      );

      res.json(sweepResult);
    }),
  );

  app.post(
    '/api/admin/sweep/items/:id/approve',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const publishNow = Boolean(req.body?.publishNow);
      try {
        const item = await approveSweepItem(
          importsStore,
          String(req.params.id),
          fxState.currencies,
          req.auth!.email,
          publishNow,
        );
        if (!item) {
          res.status(404).json({ error: 'Swept product not found.' });
          return;
        }
        await repo.appendAuditLog(
          req.auth!.email,
          publishNow ? 'APPROVE_AND_PUBLISH_SWEEP_ITEM' : 'APPROVE_SWEEP_ITEM',
          'product_sweep_item',
          item.id,
          `${publishNow ? 'Approved and published' : 'Approved'} swept product "${item.title}".`,
        );
        res.json({ item });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to approve item.' });
      }
    }),
  );

  app.post(
    '/api/admin/sweep/items/:id/reject',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const importsStore = getInternationalImportsStore();
      const item = await rejectSweepItem(importsStore, String(req.params.id));
      if (!item) {
        res.status(404).json({ error: 'Swept product not found.' });
        return;
      }
      await repo.appendAuditLog(
        req.auth!.email,
        'REJECT_SWEEP_ITEM',
        'product_sweep_item',
        item.id,
        `Rejected swept product "${item.title}".`,
      );
      res.json({ item });
    }),
  );

  app.patch(
    '/api/admin/sweep/items/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();

      if (req.body?.affiliateUrl !== undefined && String(req.body.affiliateUrl).trim()) {
        const affCheck = await resolveAndValidateExternalUrl(String(req.body.affiliateUrl).trim(), {
          allowLocalhost: false,
        });
        if (!affCheck.valid) {
          res.status(400).json({ error: `Invalid affiliateUrl: ${affCheck.reason}` });
          return;
        }
      }

      const item = await editSweepItem(
        importsStore,
        String(req.params.id),
        {
          title: req.body?.title !== undefined ? String(req.body.title) : undefined,
          description: req.body?.description !== undefined ? String(req.body.description) : undefined,
          imageUrl: req.body?.imageUrl !== undefined ? String(req.body.imageUrl) : undefined,
          categoryId: req.body?.categoryId !== undefined ? String(req.body.categoryId) : undefined,
          supplierPrice:
            req.body?.supplierPrice !== undefined ? Number(req.body.supplierPrice) : undefined,
          markupPercent:
            req.body?.markupPercent !== undefined ? Number(req.body.markupPercent) : undefined,
          shippingCost:
            req.body?.shippingCost !== undefined && req.body?.shippingCost !== null
              ? Number(req.body.shippingCost)
              : req.body?.shippingCost === null
                ? null
                : undefined,
          freeShippingEligible:
            typeof req.body?.freeShippingEligible === 'boolean' ? req.body.freeShippingEligible : undefined,
          shippingVerified:
            typeof req.body?.shippingVerified === 'boolean' ? req.body.shippingVerified : undefined,
          shipsToRwanda:
            typeof req.body?.shipsToRwanda === 'boolean' ? req.body.shipsToRwanda : undefined,
          shippingMethod:
            req.body?.shippingMethod !== undefined ? String(req.body.shippingMethod) : undefined,
          affiliateUrl:
            req.body?.affiliateUrl !== undefined ? String(req.body.affiliateUrl) : undefined,
          availability:
            req.body?.availability &&
            ['in_stock', 'low_stock', 'out_of_stock', 'unavailable'].includes(String(req.body.availability))
              ? (String(req.body.availability) as 'in_stock' | 'low_stock' | 'out_of_stock' | 'unavailable')
              : undefined,
        },
        fxState.currencies,
      );

      if (!item) {
        res.status(404).json({ error: 'Swept product not found.' });
        return;
      }

      await repo.appendAuditLog(
        req.auth!.email,
        'EDIT_SWEEP_ITEM',
        'product_sweep_item',
        item.id,
        `Edited swept product "${item.title}" (displayed=${item.displayedPrice} ${item.displayedCurrency}, shipping=${item.rwandaShippingStatus}).`,
      );
      res.json({ item });
    }),
  );

  app.post(
    '/api/admin/sweep/items/:id/publish',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      try {
        const item = await publishSweepItem(
          importsStore,
          String(req.params.id),
          fxState.currencies,
          req.auth!.email,
        );
        await repo.appendAuditLog(
          req.auth!.email,
          'PUBLISH_SWEEP_ITEM',
          'product_sweep_item',
          item.id,
          `Published swept product "${item.title}" to International Imports (${item.publishedProductId}).`,
        );
        res.json({ item });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to publish item.';
        res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/admin/sweep/items/:id/resolve-exception',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const action = req.body?.action === 'reject' ? 'reject' : 'approve_publish';
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      try {
        const item = await resolveExceptionItem({
          store: importsStore,
          id: String(req.params.id),
          action,
          categoryId: req.body?.categoryId ? String(req.body.categoryId).trim() : undefined,
          matchProductId: req.body?.matchProductId ? String(req.body.matchProductId).trim() : undefined,
          currencies: fxState.currencies,
          actorEmail: req.auth!.email,
        });
        if (!item) {
          res.status(404).json({ error: 'Exception review item not found.' });
          return;
        }
        await repo.appendAuditLog(
          req.auth!.email,
          action === 'reject' ? 'REJECT_SWEEP_EXCEPTION' : 'APPROVE_SWEEP_EXCEPTION',
          'product_sweep_item',
          item.id,
          `${action === 'reject' ? 'Rejected' : 'Approved and published'} exception item "${item.title}".`,
        );
        res.json({ item });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to resolve exception item.' });
      }
    }),
  );

  app.delete(
    '/api/admin/sweep/items/:id',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const importsStore = getInternationalImportsStore();
      const removed = await deleteSweepItem(importsStore, String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Swept product not found.' });
        return;
      }
      await repo.appendAuditLog(
        req.auth!.email,
        'DELETE_SWEEP_ITEM',
        'product_sweep_item',
        removed.id,
        `Deleted swept product "${removed.title}".`,
      );
      res.json({ ok: true, id: removed.id });
    }),
  );

  app.post(
    '/api/admin/sweep/alerts/:id/resolve',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    asyncHandler(async (req, res) => {
      const importsStore = getInternationalImportsStore();
      const alert = importsStore.resolveSweepAlert(String(req.params.id));
      if (!alert) {
        res.status(404).json({ error: 'Monitoring alert not found.' });
        return;
      }
      res.json({ alert });
    }),
  );

  app.post(
    '/api/admin/sweep/monitor/run',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(10, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({ error: 'Global connector permission is required to run sweep monitoring.' });
        return;
      }
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const summary = await runSweepMonitoringCycle({
        store: importsStore,
        currencies: fxState.currencies,
        force: true,
        onAdminNotification: async (alert) => {
          await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
        },
      });
      await repo.appendAuditLog(
        req.auth!.email,
        'RUN_SWEEP_MONITOR',
        'product_sweep',
        'monitor',
        `Ran sweep monitoring pass: checked=${summary.checkedCount}, priceUpdates=${summary.priceUpdates}, shippingWithdrawals=${summary.shippingWithdrawals}, unavailable=${summary.unavailableCount}.`,
      );
      res.json(summary);
    }),
  );

  // Admin-controlled read-only live AliExpress Affiliate API diagnostic (never accepts credentials from body, never publishes test products)
  app.post(
    '/api/admin/sweep/aliexpress/live-test',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(10, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to run the live AliExpress API test.',
        });
        return;
      }
      const rawCountry = String(req.body?.destinationCountry ?? 'RW').trim().toUpperCase();
      if (!isEastAfricaImportCountry(rawCountry)) {
        res.status(400).json({ error: 'Valid destinationCountry (RW, KE, UG, TZ, BI, CD) is required.' });
        return;
      }
      const diagnostic = await testAliExpressGatewayConnection({
        destinationCountry: rawCountry,
      });
      await repo.appendAuditLog(
        req.auth!.email,
        'LIVE_TEST_ALIEXPRESS_API',
        'product_sweep',
        'aliexpress-iop',
        `Read-only live API test (${rawCountry}): state=${diagnostic.diagnosticState}, authorized=${diagnostic.authorized}, supported=[${diagnostic.supportedMethods.join(', ')}], published=0.`,
      );
      res.json({
        ...diagnostic,
        productsPublishedDuringTest: 0,
      });
    }),
  );

  // Admin-controlled single-item Rwanda shipping re-verification
  app.post(
    '/api/admin/sweep/items/:id/reverify-shipping',
    requireAuth,
    requireRoles(['admin', 'super_admin']),
    rateLimit(20, 60_000),
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!hasCountryPermission(req.auth, '*', 'canManageConnectors')) {
        res.status(403).json({
          error: 'Global connector permission is required to re-verify Rwanda shipping.',
        });
        return;
      }
      const rawCountry = req.body?.destinationCountry
        ? String(req.body.destinationCountry).trim().toUpperCase()
        : undefined;
      let destinationCountry: EastAfricaImportCountry | undefined;
      if (rawCountry) {
        if (!isEastAfricaImportCountry(rawCountry)) {
          res.status(400).json({ error: 'Valid destinationCountry (RW, KE, UG, TZ, BI, CD) is required.' });
          return;
        }
        destinationCountry = rawCountry;
      }
      try {
        const importsStore = getInternationalImportsStore();
        const fxState = await repo.getFxState();
        const result = await reverifySweepItemRwandaShipping({
          store: importsStore,
          itemId: String(req.params.id),
          currencies: fxState.currencies,
          actorEmail: req.auth!.email,
          destinationCountry,
          skuId: req.body?.skuId ? String(req.body.skuId).trim() : null,
        });
        await repo.appendAuditLog(
          req.auth!.email,
          'REVERIFY_SWEEP_SHIPPING',
          'sweep_item',
          result.item.id,
          `Re-verified shipping for ${result.item.supplierProductId}: apiStatus=${result.shippingApiStatus}, rwandaStatus=${result.item.rwandaShippingStatus}.`,
        );
        res.json(result);
      } catch (err) {
        const msg = sanitizeErrorMessage(err, 'Unable to re-verify shipping.');
        res.status(/not found/i.test(msg) ? 404 : 500).json({ error: msg });
      }
    }),
  );

  app.post(
    '/api/worker/cron/run',
    rateLimit(12, 60_000),
    asyncHandler(async (req, res) => {
      const configuredCronSecret = process.env.WORKER_CRON_SECRET?.trim() ?? '';
      const headerCronSecret = typeof req.headers['x-cron-secret'] === 'string'
        ? req.headers['x-cron-secret'].trim()
        : '';
      const authHeader = typeof req.headers.authorization === 'string'
        ? req.headers.authorization.trim()
        : '';
      const bearerToken = authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';

      const matchesConstantTime = (expected: string, provided: string): boolean => {
        if (!expected || !provided) return false;
        const a = Buffer.from(expected, 'utf8');
        const b = Buffer.from(provided, 'utf8');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      };

      let authorizedVia: 'cron_secret' | 'super_admin' | null = null;
      let actorLabel = 'cron-worker';

      if (
        configuredCronSecret &&
        (matchesConstantTime(configuredCronSecret, headerCronSecret) ||
          matchesConstantTime(configuredCronSecret, bearerToken))
      ) {
        authorizedVia = 'cron_secret';
      } else if (bearerToken) {
        const session = verifySessionToken(bearerToken);
        if (session && session.role === 'super_admin') {
          authorizedVia = 'super_admin';
          actorLabel = session.email;
        } else if (session) {
          res.status(403).json({ error: 'Super Admin role or valid WORKER_CRON_SECRET is required.' });
          return;
        }
      }

      if (!authorizedVia) {
        if (!configuredCronSecret && !bearerToken && !headerCronSecret) {
          res.status(401).json({
            error: 'Authentication required. Provide WORKER_CRON_SECRET header or Super Admin Bearer token.',
          });
          return;
        }
        res.status(401).json({ error: 'Invalid cron secret or unauthorized session token.' });
        return;
      }

      await ensureImportsHydrated(true);
      const importsStore = getInternationalImportsStore();
      const fxState = await repo.getFxState();
      const workerOwnerId = `http-cron-${os.hostname()}-${process.pid}-${Date.now()}`;

      const lockRes = await acquirePersistentWorkerLock({
        store: importsStore,
        ownerId: workerOwnerId,
        ttlMs: 300_000,
      });
      if (!lockRes.acquired) {
        res.status(409).json({
          ok: false,
          skipped: true,
          reason: 'locked',
          lock: lockRes.lock,
          message: `Autonomous worker lock currently held by "${lockRes.lock.workerId}" until ${lockRes.lock.expiresAt}.`,
        });
        return;
      }

      try {
        const recovery = await recoverStaleRunsAndRetryFailedJobs({
          store: importsStore,
          currencies: fxState.currencies,
          workerId: workerOwnerId,
        });

        const cfg = importsStore.getSweepConfig();
        const forceDiscovery = req.body?.force === true;
        const discovery =
          cfg.engineStatus === 'RUNNING' || forceDiscovery
            ? await runAutonomousDiscoveryCycle({
                store: importsStore,
                currencies: fxState.currencies,
                workerId: workerOwnerId,
                triggerSource: 'worker',
                force: forceDiscovery,
                onAdminNotification: async (alert) => {
                  await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
                },
              })
            : null;

        const monitoring = await runSweepMonitoringCycle({
          store: importsStore,
          currencies: fxState.currencies,
          force: Boolean(req.body?.forceMonitor ?? true),
          onAdminNotification: async (alert) => {
            await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
          },
        });

        await repo.appendAuditLog(
          actorLabel,
          'RUN_WORKER_CRON',
          'product_sweep',
          'cron',
          `HTTP cron worker pass (${authorizedVia}): staleRecovered=${recovery.staleRecovered}, discovery=${discovery?.status ?? 'skipped'}, monitorChecked=${monitoring.checkedCount}.`,
        );

        res.json({
          ok: true,
          authorizedVia,
          recovery,
          discovery,
          monitoring,
        });
      } finally {
        await releasePersistentWorkerLock({
          store: importsStore,
          ownerId: workerOwnerId,
        }).catch(() => undefined);
      }
    }),
  );

  const isNodeTestRunner = process.env.NODE_ENV === 'test' || process.argv.includes('--test');
  const shouldServeClientAssets = options.serveClientAssets ?? !isNodeTestRunner;
  if (shouldServeClientAssets) {
    // Mount Vite middlewares dynamically in development or serve production dist/
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  return { app, repo };
}

export async function startServer() {
  const { app, repo } = await createMarketHubApp({ serveClientAssets: true });
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Rwanda MarketHub server running on http://0.0.0.0:${port} (storage=${repo.mode})`);
    void syncFxIfStale(repo);

    if (process.env.NODE_ENV !== 'test') {
      const schedulerInterval = setInterval(() => {
        void (async () => {
          try {
            const importsStore = getInternationalImportsStore();
            const cfg = importsStore.getSweepConfig();
            if (cfg.engineStatus !== 'RUNNING') return;
            const nextAtMs = cfg.nextDiscoveryAt ? Date.parse(cfg.nextDiscoveryAt) : 0;
            if (nextAtMs && Date.now() < nextAtMs) return;

            const fxState = await repo.getFxState();
            await runAutonomousDiscoveryCycle({
              store: importsStore,
              currencies: fxState.currencies,
              workerId: `server-${os.hostname()}-${process.pid}`,
              triggerSource: 'scheduler',
              onAdminNotification: async (alert) => {
                await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
              },
            });
            await runSweepMonitoringCycle({
              store: importsStore,
              currencies: fxState.currencies,
              onAdminNotification: async (alert) => {
                await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
              },
            });
          } catch (err) {
            console.warn('[AutonomousScheduler] Background cycle error:', err instanceof Error ? err.message : err);
          }
        })();
      }, 60_000);
      schedulerInterval.unref();
    }
  });
}

function isServerEntrypoint(): boolean {
  if (process.env.RMH_BUNDLE_ENTRY && process.env.RMH_BUNDLE_ENTRY !== 'server') {
    return false;
  }
  if (process.env.RMH_PASSENGER_ENTRY === '1') {
    return true;
  }
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isServerEntrypoint()) {
  startServer().catch((err) => {
    console.error('Failed to start Rwanda MarketHub server:', err);
    process.exit(1);
  });
}

