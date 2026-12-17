import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  ConnectorAuthConfig,
  ConnectorExtractionConfig,
  CountryCode,
  CurrencyCode,
  ListingType,
  MarketplaceConnector,
  ProductCondition,
  UserRole,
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
  type AuthedRequest,
} from './server/auth.ts';
import { resolveAndValidateExternalUrl } from './server/domain.ts';
import { evaluateProductMatch, generateMarketIntelligenceBrief } from './server/ai.ts';
import {
  getDemoRwandaPartnerFeed,
  runConnectorScan,
  testConnector,
  validateConnectorAuthEnvName,
} from './server/scanner.ts';
import { fetchExchangeRatesFromProvider, isFxStale } from './server/services/fx.ts';
import { getRepository, type MarketHubRepository } from './server/storage.ts';

const VALID_LISTING_TYPES: ListingType[] = [
  'local_stock',
  'cross_border',
  'international_import',
  'authorized_feed',
];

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
  'authorized_public',
  'csv_import',
  'vendor_portal',
];

const VALID_EXTRACTION_FORMATS: ConnectorExtractionConfig['format'][] = [
  'json_feed',
  'json_ld',
  'shopify_json',
  'woocommerce_store',
  'csv_url',
  'vendor_portal',
];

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

async function startServer() {
  assertProductionSecurityConfig();
  const repo = getRepository();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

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
      const payload = await repo.getBootstrapData();
      res.json(payload);
    }),
  );

  // Public product search & filtering
  app.get(
    '/api/products',
    asyncHandler(async (req, res) => {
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
      res.json(detail);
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

  // --- Vendor Endpoints ---
  app.post(
    '/api/vendor/store',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const businessName = String(req.body?.businessName ?? '').trim();
      const storeName = String(req.body?.storeName ?? '').trim();
      const registrationNumber = String(req.body?.registrationNumber ?? '').trim();
      const contactPhone = String(req.body?.contactPhone ?? '').trim();
      const city = String(req.body?.city ?? 'Kigali').trim();
      const countryCode = (String(req.body?.countryCode ?? 'RW').trim().toUpperCase() as CountryCode) || 'RW';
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

      const result = await repo.upsertVendorStore({
        ownerUserId: req.auth!.userId,
        ownerEmail: req.auth!.email,
        businessName,
        storeName,
        registrationNumber,
        contactPhone,
        city,
        countryCode,
        supportedCountries,
        crossBorderEnabled,
        deliveryDestinations,
        description,
        websiteUrl,
      });
      res.json(result);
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

      const result = await repo.createVendorProduct({
        ownerUserId: req.auth!.userId,
        ownerEmail: req.auth!.email,
        name,
        brand,
        modelCode: req.body?.modelCode ? String(req.body.modelCode) : undefined,
        categoryId,
        description,
        price,
        currencyCode,
        condition,
        stockQuantity,
        productUrl,
        listingType,
        availableCountries,
        deliveryDestinations,
      });
      res.status(201).json(result);
    }),
  );

  app.post(
    '/api/vendor/import-csv',
    requireAuth,
    requireRoles(['vendor', 'admin', 'super_admin']),
    asyncHandler(async (req: AuthedRequest, res) => {
      const csvText = String(req.body?.csvText ?? '');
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

      if (currentPrice !== undefined && (!Number.isFinite(currentPrice) || currentPrice <= 0)) {
        res.status(400).json({ error: 'Price must be positive.' });
        return;
      }

      try {
        const listing = await repo.updateVendorListing({
          listingId: String(req.params.id),
          actorUserId: req.auth!.userId,
          isAdmin,
          currentPrice,
          stockQuantity,
        });
        res.json({ listing });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update listing.';
        const status = /own store/i.test(msg) ? 403 : /not found/i.test(msg) ? 404 : 400;
        res.status(status).json({ error: msg });
      }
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
      if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }
      const vendor = await repo.updateVendorStatus(
        vendorId,
        req.auth!.email,
        status as 'pending' | 'approved' | 'rejected' | 'suspended',
        typeof req.body?.internalCheckoutEnabled === 'boolean' ? req.body.internalCheckoutEnabled : undefined,
      );
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }
      res.json({ vendor });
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

      if (!Number.isFinite(scanIntervalMinutes) || scanIntervalMinutes < 15) {
        res.status(400).json({ error: 'scanIntervalMinutes must be at least 15 minutes.' });
        return;
      }
      if (!Number.isFinite(maxProductsPerScan) || maxProductsPerScan < 1 || maxProductsPerScan > 5000) {
        res.status(400).json({ error: 'maxProductsPerScan must be between 1 and 5000.' });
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

      const connector = await repo.updateConnector(existing.id, req.auth!.email, {
        endpointUrl,
        isEnabled: typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : undefined,
        scanIntervalMinutes:
          req.body?.scanIntervalMinutes !== undefined ? Math.max(15, Number(req.body.scanIntervalMinutes)) : undefined,
        maxProductsPerScan:
          req.body?.maxProductsPerScan !== undefined ? Math.max(1, Number(req.body.maxProductsPerScan)) : undefined,
        maxRequestsPerMinute:
          req.body?.maxRequestsPerMinute !== undefined ? Math.max(1, Number(req.body.maxRequestsPerMinute)) : undefined,
        authConfig: authParsed.value,
        extractionConfig: extractionParsed.value,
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
        const result = await testConnector(existing.id);
        await repo.appendAuditLog(
          req.auth!.email,
          'TEST_CONNECTOR',
          'connector',
          result.connectorId,
          `Dry-run tested "${result.connectorName}": reachable=${result.reachable}, status=${result.healthStatus}, extracted=${result.extractedCount}.`,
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

  // Mount Vite middlewares in development or serve production dist/
  if (process.env.NODE_ENV !== 'production') {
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

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Rwanda MarketHub server running on http://0.0.0.0:${port} (storage=${repo.mode})`);
    void syncFxIfStale(repo);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Rwanda MarketHub server:', err);
  process.exit(1);
});
