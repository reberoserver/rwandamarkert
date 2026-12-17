import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  CountryCode,
  CurrencyCode,
  MarketplaceConnector,
  OrderRecord,
  Product,
  ProductCondition,
  ProductListing,
  UserAccount,
  UserRole,
} from './shared/types.ts';
import {
  hashPassword,
  requireAuth,
  requireRoles,
  signSessionToken,
  toPublicUser,
  verifyPassword,
  type AuthedRequest,
} from './server/auth.ts';
import {
  computePriceAnalytics,
  computeProductMatchScore,
  convertCurrency,
  parseCsvListings,
  validateSafeExternalUrl,
} from './server/domain.ts';
import { evaluateProductMatch, generateMarketIntelligenceBrief } from './server/ai.ts';
import { getDemoRwandaPartnerFeed, runConnectorScan } from './server/scanner.ts';
import { appendAuditLog, getDb, saveDb } from './server/storage.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Simple in-memory rate limiter for write/auth endpoints
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const rateLimit = (maxRequests: number, windowMs: number) =>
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

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'Rwanda MarketHub API' });
  });

  // Authorized local partner JSON feed endpoint for live scanner testing
  app.get('/api/feeds/demo-rwanda-partner', (_req, res) => {
    res.json({
      source: 'Rwanda Authorized Partner JSON Feed',
      updatedAt: new Date().toISOString(),
      items: getDemoRwandaPartnerFeed(),
    });
  });

  // Public bootstrap payload (no credentials or private PII)
  app.get('/api/bootstrap', (_req, res) => {
    const db = getDb();
    res.json({
      countries: db.countries,
      currencies: db.currencies,
      categories: db.categories,
      products: db.products.filter((p) => p.isApproved),
      listings: db.listings.filter((l) => l.isApproved),
      stores: db.stores.filter((s) => s.isActive),
      vendors: db.vendors
        .filter((v) => v.verificationStatus === 'approved')
        .map((v) => ({
          id: v.id,
          businessName: v.businessName,
          city: v.city,
          countryCode: v.countryCode,
          verificationStatus: v.verificationStatus,
          internalCheckoutEnabled: v.internalCheckoutEnabled,
        })),
      connectors: db.connectors,
      subscriptionPlans: db.subscriptionPlans,
      settings: db.settings,
    });
  });

  // Public product search & filtering
  app.get('/api/products', (req, res) => {
    const db = getDb();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const categorySlug = String(req.query.category ?? '').trim();
    const brand = String(req.query.brand ?? '').trim().toLowerCase();
    const country = String(req.query.country ?? '').trim() as CountryCode | '';
    const condition = String(req.query.condition ?? '').trim() as ProductCondition | '';
    const availability = String(req.query.availability ?? '').trim();
    const seller = String(req.query.seller ?? '').trim().toLowerCase();
    const currency = (String(req.query.currency ?? 'RWF') as CurrencyCode) || 'RWF';
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    const sort = String(req.query.sort ?? 'popular');

    const categoryObj = categorySlug ? db.categories.find((c) => c.slug === categorySlug) : null;

    const results = db.products
      .filter((p) => p.isApproved)
      .map((product) => {
        const productListings = db.listings.filter((l) => {
          if (!l.isApproved || l.productId !== product.id) return false;
          if (country && l.countryCode !== country) return false;
          if (condition && l.condition !== condition) return false;
          if (availability && l.availability !== availability) return false;
          if (seller && !l.sellerName.toLowerCase().includes(seller)) return false;
          return true;
        });

        const analytics = computePriceAnalytics(productListings, currency, db.currencies);
        return { product, listings: productListings, analytics };
      })
      .filter(({ product, listings, analytics }) => {
        if (categoryObj && product.categoryId !== categoryObj.id) return false;
        if (brand && product.brand.toLowerCase() !== brand) return false;
        if (q) {
          const haystack = `${product.name} ${product.brand} ${product.modelCode} ${product.description}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        if ((country || condition || availability || seller) && listings.length === 0) return false;
        if (minPrice !== null && Number.isFinite(minPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice < minPrice)) {
          return false;
        }
        if (maxPrice !== null && Number.isFinite(maxPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice > maxPrice)) {
          return false;
        }
        return true;
      });

    if (q.length >= 2) {
      db.searches.unshift({
        id: `src-${Date.now()}`,
        queryText: q,
        countryCode: (country || 'RW') as CountryCode,
        resultsCount: results.length,
        searchedAt: new Date().toISOString(),
      });
      if (db.searches.length > 200) db.searches = db.searches.slice(0, 200);
      for (const item of results.slice(0, 5)) {
        item.product.searchCount += 1;
      }
      saveDb(db);
    }

    results.sort((a, b) => {
      if (sort === 'lowest_price') {
        return (a.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER) - (b.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER);
      }
      if (sort === 'highest_price') {
        return (b.analytics.cheapestPrice ?? 0) - (a.analytics.cheapestPrice ?? 0);
      }
      if (sort === 'newest') {
        return b.product.createdAt.localeCompare(a.product.createdAt);
      }
      return b.product.searchCount - a.product.searchCount;
    });

    res.json({ items: results });
  });

  app.get('/api/products/:id', (req, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id || p.canonicalSlug === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    product.viewCount += 1;
    saveDb(db);

    const currency = (String(req.query.currency ?? 'RWF') as CurrencyCode) || 'RWF';
    const listings = db.listings.filter((l) => l.productId === product.id && l.isApproved);
    const analytics = computePriceAnalytics(listings, currency, db.currencies);
    const history = db.priceHistory
      .filter((h) => h.productId === product.id)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

    const category = db.categories.find((c) => c.id === product.categoryId);
    res.json({ product, category, listings, analytics, history });
  });

  // Market Trends & Research Analytics
  app.get('/api/trends', (req, res) => {
    const db = getDb();
    const currency = (String(req.query.currency ?? 'RWF') as CurrencyCode) || 'RWF';
    const country = String(req.query.country ?? '') as CountryCode | '';

    const approvedProducts = db.products.filter((p) => p.isApproved);
    const productSummaries = approvedProducts.map((p) => {
      const pListings = db.listings.filter(
        (l) => l.productId === p.id && l.isApproved && (!country || l.countryCode === country),
      );
      const analytics = computePriceAnalytics(pListings, currency, db.currencies);
      const history = db.priceHistory
        .filter((h) => h.productId === p.id)
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

      let priceChangePercent = 0;
      if (history.length >= 2) {
        const oldest = history[0].normalizedRwf;
        const newest = history[history.length - 1].normalizedRwf;
        if (oldest > 0) {
          priceChangePercent = Number((((newest - oldest) / oldest) * 100).toFixed(1));
        }
      }

      return {
        product: p,
        sellerCount: pListings.length,
        analytics,
        priceChangePercent,
      };
    });

    const mostSearched = [...productSummaries]
      .sort((a, b) => b.product.searchCount - a.product.searchCount)
      .slice(0, 6);

    const decreasingPrices = [...productSummaries]
      .filter((s) => s.priceChangePercent < 0)
      .sort((a, b) => a.priceChangePercent - b.priceChangePercent);

    const increasingPrices = [...productSummaries]
      .filter((s) => s.priceChangePercent > 0)
      .sort((a, b) => b.priceChangePercent - a.priceChangePercent);

    const highCompetition = [...productSummaries]
      .filter((s) => s.sellerCount >= 2)
      .sort((a, b) => b.sellerCount - a.sellerCount);

    const limitedAvailability = productSummaries.filter((s) => s.sellerCount === 1);

    const categoryDistribution = db.categories.map((cat) => {
      const count = approvedProducts.filter((p) => p.categoryId === cat.id).length;
      const listingsCount = db.listings.filter((l) => {
        const prod = approvedProducts.find((p) => p.id === l.productId);
        return prod?.categoryId === cat.id && (!country || l.countryCode === country);
      }).length;
      return { category: cat.name, slug: cat.slug, products: count, listings: listingsCount };
    });

    res.json({
      mostSearched,
      decreasingPrices,
      increasingPrices,
      highCompetition,
      limitedAvailability,
      newlyDiscovered: [...productSummaries].sort((a, b) => b.product.createdAt.localeCompare(a.product.createdAt)).slice(0, 5),
      categoryDistribution,
      recentSearches: db.searches.slice(0, 10),
      totals: {
        products: approvedProducts.length,
        listings: db.listings.filter((l) => l.isApproved && (!country || l.countryCode === country)).length,
        activeConnectors: db.connectors.filter((c) => c.status === 'active').length,
        totalSearches: approvedProducts.reduce((acc, p) => acc + p.searchCount, 0),
      },
    });
  });

  // --- Authentication & First-Run Admin Setup ---
  app.get('/api/auth/admin-status', (_req, res) => {
    const db = getDb();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    res.json({
      hasEnvPasscode: Boolean(envPasscode),
      hasClaimedPassword: Boolean(db.adminCredentialHash),
      canClaim: !envPasscode && !db.adminCredentialHash,
    });
  });

  app.post('/api/auth/claim-admin', rateLimit(10, 60_000), (req, res) => {
    const db = getDb();
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(403).json({ error: 'ADMIN_PASSCODE is configured on the server. Use Admin Sign In instead.' });
      return;
    }
    if (db.adminCredentialHash) {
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

    const hashed = hashPassword(password);
    db.adminCredentialHash = hashed;

    let adminUser = db.users.find((u) => u.role === 'super_admin');
    if (!adminUser) {
      adminUser = {
        id: 'usr-super-admin',
        email,
        passwordHash: hashed,
        fullName,
        role: 'super_admin',
        countryCode: 'RW',
        preferredCurrency: 'RWF',
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      db.users.unshift(adminUser);
    } else {
      adminUser.email = email;
      adminUser.passwordHash = hashed;
      adminUser.fullName = fullName;
    }

    appendAuditLog(db, email, 'CLAIM_SUPER_ADMIN', 'user', adminUser.id, 'First-run Super Admin access claimed.');
    saveDb(db);

    const token = signSessionToken(adminUser);
    res.status(201).json({ token, user: toPublicUser(adminUser) });
  });

  app.post('/api/auth/admin-login', rateLimit(15, 60_000), (req, res) => {
    const db = getDb();
    const passcode = String(req.body?.password ?? '');
    const email = String(req.body?.email ?? 'admin@rwandamarkethub.rw').trim().toLowerCase();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    let authorized = false;
    if (envPasscode) {
      authorized = passcode.length > 0 && passcode === envPasscode;
    } else if (db.adminCredentialHash) {
      authorized = verifyPassword(passcode, db.adminCredentialHash);
    } else {
      res.status(400).json({ error: 'Super Admin password has not been configured yet. Use First-Run Setup.' });
      return;
    }

    if (!authorized) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    let adminUser = db.users.find((u) => u.role === 'super_admin');
    if (!adminUser) {
      adminUser = {
        id: 'usr-super-admin',
        email,
        passwordHash: hashPassword(passcode),
        fullName: 'Platform Super Admin',
        role: 'super_admin',
        countryCode: 'RW',
        preferredCurrency: 'RWF',
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      db.users.unshift(adminUser);
      saveDb(db);
    }

    const token = signSessionToken(adminUser);
    res.json({ token, user: toPublicUser(adminUser) });
  });

  app.post('/api/auth/register', rateLimit(20, 60_000), (req, res) => {
    const db = getDb();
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
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const newUser: UserAccount = {
      id: `usr-${Date.now()}`,
      email,
      passwordHash: hashPassword(password),
      fullName,
      role,
      countryCode,
      preferredCurrency: 'RWF',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    db.users.push(newUser);
    saveDb(db);

    const token = signSessionToken(newUser);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  });

  app.post('/api/auth/login', rateLimit(20, 60_000), (req, res) => {
    const db = getDb();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'This account is suspended. Contact platform support.' });
      return;
    }

    const token = signSessionToken(user);
    res.json({ token, user: toPublicUser(user) });
  });

  // Non-privileged demo session switcher (strictly customer, vendor, or market_researcher only)
  app.post('/api/auth/demo-session', (req, res) => {
    const db = getDb();
    const role = String(req.body?.role ?? 'customer');
    const targetEmail =
      role === 'vendor'
        ? 'vendor@kigalitech.rw'
        : role === 'market_researcher'
          ? 'analyst@markethub.rw'
          : 'customer@markethub.rw';

    const user = db.users.find((u) => u.email === targetEmail);
    if (!user || user.role === 'super_admin' || user.role === 'admin') {
      res.status(403).json({ error: 'Demo sessions are only available for standard customer, vendor, and researcher roles.' });
      return;
    }
    const token = signSessionToken(user);
    res.json({ token, user: toPublicUser(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.auth!.userId);
    if (!user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const favorites = db.favorites.filter((f) => f.userId === user.id);
    const priceAlerts = db.priceAlerts.filter((a) => a.userId === user.id);
    const notifications = db.notifications.filter((n) => n.userId === user.id);
    const orders = db.orders.filter((o) => o.customerUserId === user.id);
    const vendor = db.vendors.find((v) => v.ownerUserId === user.id) ?? null;
    const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) ?? null : null;
    const vendorOrders = vendor ? db.orders.filter((o) => o.vendorId === vendor.id) : [];

    res.json({
      user: toPublicUser(user),
      favorites,
      priceAlerts,
      notifications,
      orders,
      vendor,
      store,
      vendorOrders,
    });
  });

  // --- Customer Features ---
  app.post('/api/customer/favorites', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const productId = String(req.body?.productId ?? '').trim();
    if (!db.products.some((p) => p.id === productId)) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const existingIdx = db.favorites.findIndex((f) => f.userId === req.auth!.userId && f.productId === productId);
    let saved = false;
    if (existingIdx >= 0) {
      db.favorites.splice(existingIdx, 1);
    } else {
      db.favorites.unshift({
        id: `fav-${Date.now()}`,
        userId: req.auth!.userId,
        productId,
        createdAt: new Date().toISOString(),
      });
      saved = true;
    }
    saveDb(db);
    res.json({ saved, favorites: db.favorites.filter((f) => f.userId === req.auth!.userId) });
  });

  app.post('/api/customer/alerts', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const productId = String(req.body?.productId ?? '').trim();
    const targetPrice = Number(req.body?.targetPrice);
    const currencyCode = (String(req.body?.currencyCode ?? 'RWF') as CurrencyCode) || 'RWF';

    if (!db.products.some((p) => p.id === productId)) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
      res.status(400).json({ error: 'Target price must be greater than zero.' });
      return;
    }

    const alert = {
      id: `alt-${Date.now()}`,
      userId: req.auth!.userId,
      productId,
      targetPrice,
      currencyCode,
      isActive: true,
      lastTriggeredAt: null,
      createdAt: new Date().toISOString(),
    };
    db.priceAlerts.unshift(alert);
    saveDb(db);
    res.status(201).json({ alert, priceAlerts: db.priceAlerts.filter((a) => a.userId === req.auth!.userId) });
  });

  app.delete('/api/customer/alerts/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.priceAlerts.findIndex((a) => a.id === req.params.id && a.userId === req.auth!.userId);
    if (idx === -1) {
      res.status(404).json({ error: 'Price alert not found.' });
      return;
    }
    db.priceAlerts.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  app.patch('/api/customer/notifications/read', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    for (const n of db.notifications) {
      if (n.userId === req.auth!.userId) n.isRead = true;
    }
    saveDb(db);
    res.json({ ok: true });
  });

  // Internal Checkout Foundation (strictly for verified internal_checkout vendor listings)
  app.post('/api/customer/orders', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    if (!db.settings.internalCheckoutEnabled) {
      res.status(403).json({ error: 'Internal marketplace checkout is currently disabled.' });
      return;
    }

    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
    const shippingAddress = String(req.body?.shippingAddress ?? '').trim();
    const paymentProvider = String(req.body?.paymentProvider ?? 'MTN MoMo Rwanda').trim();

    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Order must contain at least one item.' });
      return;
    }
    if (shippingAddress.length < 5) {
      res.status(400).json({ error: 'Please provide a valid delivery address.' });
      return;
    }

    const orderItems: OrderRecord['items'] = [];
    let subtotalRwf = 0;
    let primaryVendorId = 'vnd-1';

    for (const entry of itemsInput) {
      const listing = db.listings.find((l) => l.id === entry.listingId && l.isApproved);
      const qty = Number(entry.quantity ?? 1);
      if (!listing) {
        res.status(404).json({ error: `Listing ${entry.listingId} not found.` });
        return;
      }
      if (listing.purchaseChannel !== 'internal_checkout') {
        res.status(400).json({
          error: `Listing "${listing.rawTitle}" is an external seller listing and must be purchased on the seller website.`,
        });
        return;
      }
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        res.status(400).json({ error: 'Invalid item quantity.' });
        return;
      }

      const store = db.stores.find((s) => s.id === listing.storeId);
      if (store) primaryVendorId = store.vendorId;

      const unitPriceRwf = convertCurrency(listing.currentPrice, listing.currencyCode, 'RWF', db.currencies);
      const lineTotal = unitPriceRwf * qty;
      subtotalRwf += lineTotal;

      const prod = db.products.find((p) => p.id === listing.productId);
      orderItems.push({
        listingId: listing.id,
        productName: prod?.name ?? listing.rawTitle,
        quantity: qty,
        unitPrice: unitPriceRwf,
        lineTotal,
      });
    }

    const vendor = db.vendors.find((v) => v.id === primaryVendorId);
    const plan = db.subscriptionPlans.find((p) => p.id === vendor?.subscriptionPlanId);
    const rate = plan?.commissionRatePercent ?? db.settings.defaultCommissionPercent;
    const commissionAmount = Math.round((subtotalRwf * rate) / 100);

    const newOrder: OrderRecord = {
      id: `ord-${Date.now()}`,
      orderNumber: `RMH-${new Date().getFullYear()}-${String(db.orders.length + 1001)}`,
      customerUserId: req.auth!.userId,
      vendorId: primaryVendorId,
      status: 'pending',
      subtotalAmount: subtotalRwf,
      commissionAmount,
      totalAmount: subtotalRwf,
      currencyCode: 'RWF',
      shippingAddress,
      paymentProvider,
      items: orderItems,
      createdAt: new Date().toISOString(),
    };

    db.orders.unshift(newOrder);
    db.notifications.unshift({
      id: `ntf-${Date.now()}`,
      userId: req.auth!.userId,
      title: `Order ${newOrder.orderNumber} Recorded`,
      body: `Total ${subtotalRwf.toLocaleString()} RWF via ${paymentProvider}.`,
      notificationType: 'order_update',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    saveDb(db);
    res.status(201).json({ order: newOrder });
  });

  app.post('/api/listings/:id/report', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const listing = db.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const reason = String(req.body?.reason ?? '').trim();
    if (reason.length < 4) {
      res.status(400).json({ error: 'Please explain why you are reporting this listing.' });
      return;
    }
    listing.isReported = true;
    listing.reportReason = reason;
    appendAuditLog(db, req.auth!.email, 'REPORT_LISTING', 'listing', listing.id, reason);
    saveDb(db);
    res.json({ ok: true });
  });

  // --- Vendor Endpoints ---
  app.post('/api/vendor/store', requireAuth, requireRoles(['vendor', 'admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const businessName = String(req.body?.businessName ?? '').trim();
    const storeName = String(req.body?.storeName ?? '').trim();
    const registrationNumber = String(req.body?.registrationNumber ?? '').trim();
    const contactPhone = String(req.body?.contactPhone ?? '').trim();
    const city = String(req.body?.city ?? 'Kigali').trim();
    const countryCode = (String(req.body?.countryCode ?? 'RW') as CountryCode) || 'RW';
    const description = String(req.body?.description ?? '').trim();
    const websiteUrl = String(req.body?.websiteUrl ?? 'https://rwandamarkethub.rw').trim();

    if (businessName.length < 2 || storeName.length < 2) {
      res.status(400).json({ error: 'Business name and store name are required.' });
      return;
    }
    const urlCheck = validateSafeExternalUrl(websiteUrl, { allowLocalhost: false });
    if (!urlCheck.valid) {
      res.status(400).json({ error: `Invalid website URL: ${urlCheck.reason}` });
      return;
    }

    let vendor = db.vendors.find((v) => v.ownerUserId === req.auth!.userId);
    const now = new Date().toISOString();
    if (!vendor) {
      vendor = {
        id: `vnd-${Date.now()}`,
        ownerUserId: req.auth!.userId,
        businessName,
        registrationNumber: registrationNumber || 'PENDING-RDB',
        contactEmail: req.auth!.email,
        contactPhone,
        countryCode,
        city,
        verificationStatus: 'pending',
        internalCheckoutEnabled: false,
        subscriptionPlanId: 'plan-starter',
        createdAt: now,
      };
      db.vendors.unshift(vendor);
    } else {
      vendor.businessName = businessName;
      vendor.registrationNumber = registrationNumber || vendor.registrationNumber;
      vendor.contactPhone = contactPhone || vendor.contactPhone;
      vendor.city = city;
      vendor.countryCode = countryCode;
    }

    let store = db.stores.find((s) => s.vendorId === vendor!.id);
    if (!store) {
      store = {
        id: `str-${Date.now()}`,
        vendorId: vendor.id,
        name: storeName,
        slug: `${storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
        description,
        websiteUrl,
        locationLabel: `${city}, ${countryCode}`,
        countryCode,
        isActive: true,
        createdAt: now,
      };
      db.stores.unshift(store);
    } else {
      store.name = storeName;
      store.description = description;
      store.websiteUrl = websiteUrl;
      store.locationLabel = `${city}, ${countryCode}`;
      store.countryCode = countryCode;
    }

    saveDb(db);
    res.json({ vendor, store });
  });

  app.post('/api/vendor/products', requireAuth, requireRoles(['vendor', 'admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const vendor = db.vendors.find((v) => v.ownerUserId === req.auth!.userId);
    const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : db.stores[0];

    const name = String(req.body?.name ?? '').trim();
    const brand = String(req.body?.brand ?? '').trim();
    const categoryId = String(req.body?.categoryId ?? db.categories[0].id);
    const description = String(req.body?.description ?? '').trim();
    const price = Number(req.body?.price);
    const currencyCode = (String(req.body?.currencyCode ?? 'RWF') as CurrencyCode) || 'RWF';
    const condition = (String(req.body?.condition ?? 'new') as ProductCondition) || 'new';
    const stockQuantity = Number(req.body?.stockQuantity ?? 10);
    const productUrl = String(req.body?.productUrl ?? store?.websiteUrl ?? 'https://rwandamarkethub.rw').trim();

    if (name.length < 3 || brand.length < 2 || description.length < 5) {
      res.status(400).json({ error: 'Product name, brand, and description are required.' });
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'Price must be a positive number.' });
      return;
    }
    const urlCheck = validateSafeExternalUrl(productUrl, { allowLocalhost: false });
    if (!urlCheck.valid) {
      res.status(400).json({ error: `Invalid product URL: ${urlCheck.reason}` });
      return;
    }

    const now = new Date().toISOString();
    // Try spec-safe match against existing canonical product
    let product: Product | undefined = db.products.find((p) => {
      const m = computeProductMatchScore(p.name, name);
      return m.compatible && m.shouldGroup;
    });

    if (!product) {
      product = {
        id: `prd-${Date.now()}`,
        canonicalSlug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
        name,
        brand,
        modelCode: String(req.body?.modelCode ?? 'VENDOR-SKU'),
        normalizedSpecsKey: name.toLowerCase(),
        categoryId,
        description,
        images: [],
        specs: { Brand: brand, Condition: condition },
        searchCount: 1,
        viewCount: 1,
        isApproved: true,
        createdAt: now,
        updatedAt: now,
      };
      db.products.unshift(product);
    }

    const listing: ProductListing = {
      id: `lst-${Date.now()}`,
      productId: product.id,
      marketplaceId: 'mkt-vendor-portal',
      storeId: store?.id,
      sellerName: store?.name ?? vendor?.businessName ?? req.auth!.email,
      sellerLocation: store?.locationLabel ?? 'Kigali, Rwanda',
      countryCode: vendor?.countryCode ?? 'RW',
      rawTitle: name,
      productUrl,
      condition,
      availability: stockQuantity > 0 ? (stockQuantity <= 3 ? 'low_stock' : 'in_stock') : 'out_of_stock',
      stockQuantity: Math.max(0, Math.floor(stockQuantity)),
      currentPrice: price,
      originalPrice: null,
      currencyCode,
      dataProvenance: 'verified_vendor',
      purchaseChannel: vendor?.internalCheckoutEnabled ? 'internal_checkout' : 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: now,
      createdAt: now,
    };

    db.listings.unshift(listing);
    db.priceHistory.push({
      id: `ph-${Date.now()}`,
      listingId: listing.id,
      productId: product.id,
      price,
      currencyCode,
      normalizedRwf: convertCurrency(price, currencyCode, 'RWF', db.currencies),
      recordedAt: now,
    });
    saveDb(db);
    res.status(201).json({ product, listing });
  });

  app.post('/api/vendor/import-csv', requireAuth, requireRoles(['vendor', 'admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const csvText = String(req.body?.csvText ?? '');
    const parsed = parseCsvListings(csvText);

    if (parsed.rows.length === 0) {
      res.status(400).json({ error: parsed.errors[0] || 'No valid rows found in CSV.', errors: parsed.errors });
      return;
    }

    const vendor = db.vendors.find((v) => v.ownerUserId === req.auth!.userId);
    const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : db.stores[0];
    const now = new Date().toISOString();
    let importedCount = 0;

    for (const row of parsed.rows) {
      let product = db.products.find((p) => {
        const m = computeProductMatchScore(p.name, row.title);
        return m.compatible && m.shouldGroup;
      });

      if (!product) {
        const cat = db.categories.find((c) => c.slug === row.categorySlug) ?? db.categories[0];
        product = {
          id: `prd-${Date.now()}-${importedCount}`,
          canonicalSlug: `${row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
          name: row.title,
          brand: row.brand,
          modelCode: `CSV-${importedCount + 1}`,
          normalizedSpecsKey: row.title.toLowerCase(),
          categoryId: cat.id,
          description: row.description,
          images: [],
          specs: { Brand: row.brand, Import: 'CSV Feed' },
          searchCount: 1,
          viewCount: 1,
          isApproved: true,
          createdAt: now,
          updatedAt: now,
        };
        db.products.unshift(product);
      }

      const listingId = `lst-${Date.now()}-${importedCount}`;
      db.listings.unshift({
        id: listingId,
        productId: product.id,
        marketplaceId: 'mkt-vendor-portal',
        storeId: store?.id,
        sellerName: store?.name ?? vendor?.businessName ?? req.auth!.email,
        sellerLocation: store?.locationLabel ?? 'Kigali, Rwanda',
        countryCode: vendor?.countryCode ?? 'RW',
        rawTitle: row.title,
        productUrl: row.productUrl,
        condition: row.condition,
        availability: row.stockQuantity > 0 ? 'in_stock' : 'out_of_stock',
        stockQuantity: row.stockQuantity,
        currentPrice: row.price,
        originalPrice: null,
        currencyCode: row.currencyCode,
        dataProvenance: 'verified_vendor',
        purchaseChannel: vendor?.internalCheckoutEnabled ? 'internal_checkout' : 'external_seller',
        isSponsored: false,
        isApproved: true,
        lastScannedAt: now,
        createdAt: now,
      });

      db.priceHistory.push({
        id: `ph-${Date.now()}-${importedCount}`,
        listingId,
        productId: product.id,
        price: row.price,
        currencyCode: row.currencyCode,
        normalizedRwf: convertCurrency(row.price, row.currencyCode, 'RWF', db.currencies),
        recordedAt: now,
      });
      importedCount += 1;
    }

    saveDb(db);
    res.status(201).json({ importedCount, errors: parsed.errors });
  });

  app.patch('/api/vendor/listings/:id', requireAuth, requireRoles(['vendor', 'admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const listing = db.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const isAdmin = req.auth!.role === 'admin' || req.auth!.role === 'super_admin';
    if (!isAdmin) {
      const vendor = db.vendors.find((v) => v.ownerUserId === req.auth!.userId);
      const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : null;
      if (!store || listing.storeId !== store.id) {
        res.status(403).json({ error: 'You can only modify your own store listings.' });
        return;
      }
    }

    const now = new Date().toISOString();
    if (req.body?.currentPrice !== undefined) {
      const newPrice = Number(req.body.currentPrice);
      if (!Number.isFinite(newPrice) || newPrice <= 0) {
        res.status(400).json({ error: 'Price must be positive.' });
        return;
      }
      if (newPrice !== listing.currentPrice) {
        listing.originalPrice = listing.currentPrice;
        listing.currentPrice = newPrice;
        db.priceHistory.push({
          id: `ph-${Date.now()}`,
          listingId: listing.id,
          productId: listing.productId,
          price: newPrice,
          currencyCode: listing.currencyCode,
          normalizedRwf: convertCurrency(newPrice, listing.currencyCode, 'RWF', db.currencies),
          recordedAt: now,
        });

        for (const alert of db.priceAlerts) {
          if (alert.isActive && alert.productId === listing.productId) {
            const converted = convertCurrency(newPrice, listing.currencyCode, alert.currencyCode, db.currencies);
            if (converted <= alert.targetPrice) {
              alert.lastTriggeredAt = now;
              db.notifications.unshift({
                id: `ntf-${Date.now()}`,
                userId: alert.userId,
                title: `Price Drop Alert: ${listing.rawTitle}`,
                body: `${listing.sellerName} lowered price to ${newPrice.toLocaleString()} ${listing.currencyCode}.`,
                notificationType: 'price_drop',
                isRead: false,
                createdAt: now,
              });
            }
          }
        }
      }
    }

    if (req.body?.stockQuantity !== undefined) {
      const qty = Math.max(0, Math.floor(Number(req.body.stockQuantity)));
      listing.stockQuantity = qty;
      listing.availability = qty === 0 ? 'out_of_stock' : qty <= 3 ? 'low_stock' : 'in_stock';
    }
    listing.lastScannedAt = now;
    saveDb(db);
    res.json({ listing });
  });

  // --- AI & Scanner Endpoints ---
  app.post('/api/scanner/run', requireAuth, requireRoles(['admin', 'super_admin']), async (req: AuthedRequest, res) => {
    const connectorId = String(req.body?.connectorId ?? '').trim();
    if (!connectorId) {
      res.status(400).json({ error: 'connectorId is required.' });
      return;
    }
    try {
      const job = await runConnectorScan(connectorId);
      const db = getDb();
      appendAuditLog(
        db,
        req.auth!.email,
        'RUN_SCANNER_JOB',
        'connector',
        connectorId,
        `Executed scan job ${job.id} (${job.status}): ${job.productsDiscovered} new, ${job.productsUpdated} updated.`,
      );
      saveDb(db);
      res.json({ job });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Scan execution failed.' });
    }
  });

  app.post('/api/ai/match', requireAuth, requireRoles(['admin', 'super_admin', 'market_researcher']), async (req, res) => {
    const titleA = String(req.body?.titleA ?? '').trim();
    const descriptionA = String(req.body?.descriptionA ?? '').trim();
    const titleB = String(req.body?.titleB ?? '').trim();
    const descriptionB = String(req.body?.descriptionB ?? '').trim();

    if (!titleA || !titleB) {
      res.status(400).json({ error: 'Both listing titles are required for matching.' });
      return;
    }

    try {
      const result = await evaluateProductMatch(titleA, descriptionA, titleB, descriptionB);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI product matching failed.' });
    }
  });

  app.post('/api/ai/market-brief', requireAuth, async (req, res) => {
    const db = getDb();
    const country = String(req.body?.country ?? 'RW');
    const approvedProducts = db.products.filter((p) => p.isApproved);
    const topSearched = [...approvedProducts]
      .sort((a, b) => b.searchCount - a.searchCount)
      .slice(0, 4)
      .map((p) => ({ name: p.name, searches: p.searchCount }));

    const priceDrops = approvedProducts
      .map((p) => {
        const hist = db.priceHistory
          .filter((h) => h.productId === p.id)
          .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
        if (hist.length < 2) return null;
        const oldest = hist[0].normalizedRwf;
        const newest = hist[hist.length - 1].normalizedRwf;
        const dropPercent = oldest > 0 ? Number((((oldest - newest) / oldest) * 100).toFixed(1)) : 0;
        return dropPercent > 0 ? { name: p.name, dropPercent } : null;
      })
      .filter((x): x is { name: string; dropPercent: number } => Boolean(x));

    try {
      const brief = await generateMarketIntelligenceBrief({
        country,
        totalProducts: approvedProducts.length,
        totalListings: db.listings.filter((l) => l.isApproved).length,
        topSearched,
        priceDrops,
      });
      res.json(brief);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate market brief.' });
    }
  });

  // --- Super Admin Governance Endpoints ---
  app.get('/api/admin/overview', requireAuth, requireRoles(['admin', 'super_admin']), (_req, res) => {
    const db = getDb();
    res.json({
      users: db.users.map(toPublicUser),
      vendors: db.vendors,
      stores: db.stores,
      products: db.products,
      listings: db.listings,
      connectors: db.connectors,
      scanJobs: db.scanJobs,
      productMatches: db.productMatches,
      orders: db.orders,
      auditLogs: db.auditLogs,
      categories: db.categories,
      currencies: db.currencies,
      countries: db.countries,
      subscriptionPlans: db.subscriptionPlans,
      settings: db.settings,
    });
  });

  app.patch('/api/admin/vendors/:id', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const vendor = db.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }
    const status = String(req.body?.verificationStatus ?? '');
    if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) {
      res.status(400).json({ error: 'Invalid verification status.' });
      return;
    }
    vendor.verificationStatus = status as typeof vendor.verificationStatus;
    if (typeof req.body?.internalCheckoutEnabled === 'boolean') {
      vendor.internalCheckoutEnabled = req.body.internalCheckoutEnabled;
    }
    appendAuditLog(
      db,
      req.auth!.email,
      'UPDATE_VENDOR_STATUS',
      'vendor',
      vendor.id,
      `Set vendor "${vendor.businessName}" status=${vendor.verificationStatus}, checkout=${vendor.internalCheckoutEnabled}.`,
    );
    saveDb(db);
    res.json({ vendor });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (typeof req.body?.isActive === 'boolean') target.isActive = req.body.isActive;
    if (req.body?.role && ['customer', 'vendor', 'market_researcher', 'admin'].includes(req.body.role)) {
      target.role = req.body.role;
    }
    appendAuditLog(db, req.auth!.email, 'UPDATE_USER', 'user', target.id, `Updated role=${target.role}, active=${target.isActive}.`);
    saveDb(db);
    res.json({ user: toPublicUser(target) });
  });

  app.patch('/api/admin/listings/:id', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const listing = db.listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    if (typeof req.body?.isApproved === 'boolean') listing.isApproved = req.body.isApproved;
    if (typeof req.body?.isSponsored === 'boolean') listing.isSponsored = req.body.isSponsored;
    if (typeof req.body?.isReported === 'boolean') listing.isReported = req.body.isReported;
    appendAuditLog(
      db,
      req.auth!.email,
      'MODERATE_LISTING',
      'listing',
      listing.id,
      `Approved=${listing.isApproved}, Sponsored=${listing.isSponsored}, Reported=${Boolean(listing.isReported)}.`,
    );
    saveDb(db);
    res.json({ listing });
  });

  app.post('/api/admin/connectors', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const name = String(req.body?.name ?? '').trim();
    const baseUrl = String(req.body?.baseUrl ?? '').trim();
    const endpointUrl = String(req.body?.endpointUrl ?? '').trim();
    const countryCode = (String(req.body?.countryCode ?? 'RW') as CountryCode) || 'RW';
    const accessMode = (String(req.body?.accessMode ?? 'authorized_feed') as MarketplaceConnector['accessMode']);

    if (name.length < 2) {
      res.status(400).json({ error: 'Marketplace name is required.' });
      return;
    }
    const baseCheck = validateSafeExternalUrl(baseUrl, { allowLocalhost: false });
    if (!baseCheck.valid) {
      res.status(400).json({ error: `Invalid base URL: ${baseCheck.reason}` });
      return;
    }
    if (endpointUrl) {
      const epCheck = validateSafeExternalUrl(endpointUrl, { allowLocalhost: false });
      if (!epCheck.valid) {
        res.status(400).json({ error: `Invalid endpoint URL: ${epCheck.reason}` });
        return;
      }
    }

    const connector: MarketplaceConnector = {
      id: `con-${Date.now()}`,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name,
      baseUrl,
      endpointUrl,
      countryCode,
      accessMode,
      status: endpointUrl ? 'paused' : 'unavailable',
      statusNote: endpointUrl
        ? 'Configured by administrator. Ready for authorized test scan.'
        : 'Awaiting authorized feed or API endpoint.',
      robotsTxtRespected: true,
      scanIntervalMinutes: Number(req.body?.scanIntervalMinutes ?? 1440),
      maxProductsPerScan: Number(req.body?.maxProductsPerScan ?? 100),
      maxRequestsPerMinute: Number(req.body?.maxRequestsPerMinute ?? 10),
      autoRetry: true,
      isEnabled: Boolean(endpointUrl),
      lastScanAt: null,
    };

    db.connectors.push(connector);
    appendAuditLog(db, req.auth!.email, 'ADD_CONNECTOR', 'connector', connector.id, `Added marketplace connector "${name}".`);
    saveDb(db);
    res.status(201).json({ connector });
  });

  app.patch('/api/admin/connectors/:id', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const connector = db.connectors.find((c) => c.id === req.params.id);
    if (!connector) {
      res.status(404).json({ error: 'Connector not found.' });
      return;
    }

    if (req.body?.endpointUrl !== undefined && connector.slug !== 'rwanda-partner-feed') {
      const ep = String(req.body.endpointUrl).trim();
      if (ep) {
        const check = validateSafeExternalUrl(ep, { allowLocalhost: false });
        if (!check.valid) {
          res.status(400).json({ error: `Invalid endpoint URL: ${check.reason}` });
          return;
        }
      }
      connector.endpointUrl = ep;
    }
    if (typeof req.body?.isEnabled === 'boolean') connector.isEnabled = req.body.isEnabled;
    if (req.body?.scanIntervalMinutes !== undefined) connector.scanIntervalMinutes = Math.max(15, Number(req.body.scanIntervalMinutes));
    if (req.body?.maxProductsPerScan !== undefined) connector.maxProductsPerScan = Math.max(1, Number(req.body.maxProductsPerScan));
    if (req.body?.maxRequestsPerMinute !== undefined) connector.maxRequestsPerMinute = Math.max(1, Number(req.body.maxRequestsPerMinute));

    appendAuditLog(db, req.auth!.email, 'UPDATE_CONNECTOR', 'connector', connector.id, `Updated connector "${connector.name}".`);
    saveDb(db);
    res.json({ connector });
  });

  app.post('/api/admin/matches/:id', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const match = db.productMatches.find((m) => m.id === req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Product match record not found.' });
      return;
    }
    const status = String(req.body?.status ?? '');
    if (!['approved', 'rejected'].includes(status)) {
      res.status(400).json({ error: 'Match decision must be approved or rejected.' });
      return;
    }
    match.status = status as 'approved' | 'rejected';
    if (status === 'approved') {
      const listing = db.listings.find((l) => l.id === match.listingId);
      if (listing) listing.productId = match.canonicalProductId;
    }
    appendAuditLog(db, req.auth!.email, 'REVIEW_PRODUCT_MATCH', 'product_match', match.id, `Marked match ${status}.`);
    saveDb(db);
    res.json({ match });
  });

  app.post('/api/admin/categories', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    const name = String(req.body?.name ?? '').trim();
    if (name.length < 2) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const cat = {
      id: `cat-${Date.now()}`,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name,
      sortOrder: db.categories.length + 1,
    };
    db.categories.push(cat);
    appendAuditLog(db, req.auth!.email, 'CREATE_CATEGORY', 'category', cat.id, `Created category "${name}".`);
    saveDb(db);
    res.status(201).json({ category: cat });
  });

  app.patch('/api/admin/settings', requireAuth, requireRoles(['admin', 'super_admin']), (req: AuthedRequest, res) => {
    const db = getDb();
    if (req.body?.defaultCommissionPercent !== undefined) {
      db.settings.defaultCommissionPercent = Math.max(0, Math.min(30, Number(req.body.defaultCommissionPercent)));
    }
    if (typeof req.body?.internalCheckoutEnabled === 'boolean') {
      db.settings.internalCheckoutEnabled = req.body.internalCheckoutEnabled;
    }
    if (typeof req.body?.sponsoredPlacementEnabled === 'boolean') {
      db.settings.sponsoredPlacementEnabled = req.body.sponsoredPlacementEnabled;
    }
    if (typeof req.body?.schedulerEnabled === 'boolean') {
      db.settings.schedulerEnabled = req.body.schedulerEnabled;
    }
    if (typeof req.body?.activeAdBannerText === 'string') {
      db.settings.activeAdBannerText = req.body.activeAdBannerText.slice(0, 220);
    }
    if (req.body?.toggleCountryCode) {
      const country = db.countries.find((c) => c.code === req.body.toggleCountryCode);
      if (country && country.code !== 'RW') {
        country.isEnabled = !country.isEnabled;
      }
    }
    if (req.body?.currencyRateUpdate) {
      const { code, rateFromRwf } = req.body.currencyRateUpdate as { code: CurrencyCode; rateFromRwf: number };
      const curr = db.currencies.find((c) => c.code === code);
      if (curr && Number.isFinite(rateFromRwf) && rateFromRwf > 0) {
        curr.rateFromRwf = rateFromRwf;
        curr.updatedAt = new Date().toISOString();
      }
    }

    appendAuditLog(db, req.auth!.email, 'UPDATE_SYSTEM_SETTINGS', 'system', 'settings', 'Updated platform governance settings.');
    saveDb(db);
    res.json({ settings: db.settings, countries: db.countries, currencies: db.currencies });
  });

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
    console.log(`Rwanda MarketHub server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Rwanda MarketHub server:', err);
  process.exit(1);
});
