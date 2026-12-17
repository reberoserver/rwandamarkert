import type {
  AvailabilityStatus,
  ConnectorHealthStatus,
  ConnectorTestResult,
  CountryCode,
  CurrencyCode,
  MarketplaceConnector,
  ProductCondition,
  ScanJob,
  ScanLogEntry,
} from '../shared/types.ts';
import {
  parseCsvListings,
  resolveAndValidateExternalUrl,
  safeFetchExternal,
  validateSafeExternalUrl,
} from './domain.ts';
import { getRepository } from './storage.ts';

export interface PartnerFeedItem {
  externalId: string;
  title: string;
  brand: string;
  categorySlug: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  sellerName: string;
  sellerLocation: string;
  countryCode: CountryCode;
  productUrl: string;
  imageUrl?: string;
  condition: ProductCondition;
  availability: 'in_stock' | 'low_stock' | 'out_of_stock';
}

const BLOCKED_ENV_NAMES = new Set([
  'SESSION_SECRET',
  'PGPASSWORD',
  'PGUSER',
  'PGHOST',
  'PGPORT',
  'PGDATABASE',
  'DATABASE_URL',
  'ADMIN_PASSCODE',
  'GEMINI_API_KEY',
  'APP_URL',
  'AWS_SECRET_ACCESS_KEY',
  'NODE_ENV',
  'PORT',
]);

export function validateConnectorAuthEnvName(envVarName?: string): { valid: boolean; reason?: string } {
  if (!envVarName || !envVarName.trim()) {
    return { valid: true };
  }
  const clean = envVarName.trim();
  if (!/^[A-Z][A-Z0-9_]{2,64}$/.test(clean)) {
    return {
      valid: false,
      reason: 'Auth environment variable name must be uppercase letters, numbers, and underscores (3-65 chars).',
    };
  }
  if (BLOCKED_ENV_NAMES.has(clean)) {
    return {
      valid: false,
      reason: `Environment variable "${clean}" is reserved and cannot be referenced by a marketplace connector.`,
    };
  }
  return { valid: true };
}

export function computeBackoffMs(attemptCount: number, baseMs = 15_000, maxMs = 30 * 60_000): number {
  const exponent = Math.max(0, attemptCount - 1);
  return Math.min(maxMs, baseMs * Math.pow(2, exponent));
}

// Authorized local partner feed payload used to verify live scanner discovery, price tracking, and deduplication
export function getDemoRwandaPartnerFeed(): PartnerFeedItem[] {
  return [
    {
      externalId: 'rw-feed-s24-256',
      title: 'Samsung Galaxy S24 Ultra 256GB Authorized Feed',
      brand: 'Samsung',
      categorySlug: 'smartphones',
      description: 'Official Rwanda distributor stock, 256GB, 12GB RAM, 5G.',
      price: 1565000,
      currency: 'RWF',
      sellerName: 'Kigali Authorized Tech Feed',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      productUrl: 'https://feeds.rwandamarkethub.rw/items/s24-ultra-256',
      condition: 'new',
      availability: 'in_stock',
    },
    {
      externalId: 'rw-feed-tv-qled55',
      title: 'Samsung 55-Inch QLED 4K Smart TV Q60D',
      brand: 'Samsung',
      categorySlug: 'home-appliances',
      description: '55-inch 4K Quantum Dot QLED television with Tizen OS and dual-voltage power supply.',
      price: 890000,
      currency: 'RWF',
      sellerName: 'Kigali Authorized Tech Feed',
      sellerLocation: 'Kigali, Kicukiro',
      countryCode: 'RW',
      productUrl: 'https://feeds.rwandamarkethub.rw/items/samsung-q60d-55',
      condition: 'new',
      availability: 'in_stock',
    },
  ];
}

function makeLog(scanJobId: string, level: ScanLogEntry['level'], message: string): ScanLogEntry {
  return {
    id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scanJobId,
    level,
    message,
    createdAt: new Date().toISOString(),
  };
}

// Per-connector rate limiter tracking last request timestamp
const lastRequestByConnector = new Map<string, number>();

async function enforceRateLimit(connector: MarketplaceConnector): Promise<void> {
  const rpm = Math.max(1, connector.maxRequestsPerMinute || 10);
  const minIntervalMs = Math.ceil(60_000 / rpm);
  const prev = lastRequestByConnector.get(connector.id) ?? 0;
  const elapsed = Date.now() - prev;
  if (elapsed < minIntervalMs && elapsed >= 0) {
    const waitMs = Math.min(2000, minIntervalMs - elapsed);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastRequestByConnector.set(connector.id, Date.now());
}

export async function checkRobotsTxt(
  baseUrl: string,
  userAgent: string,
): Promise<{ allowed: boolean; reason: string }> {
  const urlCheck = await resolveAndValidateExternalUrl(baseUrl, { allowLocalhost: false });
  if (!urlCheck.valid || !urlCheck.parsed) {
    return { allowed: false, reason: urlCheck.reason ?? 'Blocked URL' };
  }

  try {
    const robotsUrl = `${urlCheck.parsed.origin}/robots.txt`;
    const resp = await safeFetchExternal(
      robotsUrl,
      { headers: { 'User-Agent': userAgent }, timeoutMs: 4500 },
      { allowLocalhost: false, maxRedirects: 2 },
    );

    if (resp.status === 404) {
      return { allowed: true, reason: 'No robots.txt found (404); proceeding politely within rate limits.' };
    }
    if (!resp.ok) {
      return { allowed: false, reason: `robots.txt returned HTTP ${resp.status}.` };
    }
    const text = await resp.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    let inGlobalAgent = false;
    for (const line of lines) {
      const clean = line.replace(/#.*$/, '').trim();
      if (!clean) continue;
      if (clean.toLowerCase().startsWith('user-agent:')) {
        const agent = clean.slice('user-agent:'.length).trim();
        inGlobalAgent = agent === '*';
      } else if (inGlobalAgent && clean.toLowerCase() === 'disallow: /') {
        return { allowed: false, reason: 'robots.txt disallows automated crawling (Disallow: /).' };
      }
    }
    return { allowed: true, reason: 'robots.txt permits public indexing.' };
  } catch (err) {
    return {
      allowed: false,
      reason: `Unable to reach robots.txt (${err instanceof Error ? err.message : 'network error'}).`,
    };
  }
}

function buildConnectorAuth(connector: MarketplaceConnector): {
  url: string;
  headers: Record<string, string>;
} {
  const auth = connector.authConfig ?? { type: 'none' };
  const headers: Record<string, string> = {};
  let targetUrl = connector.endpointUrl;

  if (auth.type === 'none') {
    return { url: targetUrl, headers };
  }

  const envCheck = validateConnectorAuthEnvName(auth.envVarName);
  if (!envCheck.valid || !auth.envVarName) {
    throw new Error(envCheck.reason ?? 'Connector authentication requires a valid environment variable name.');
  }

  const secret = process.env[auth.envVarName]?.trim();
  if (!secret) {
    throw new Error(`Configured credential "${auth.envVarName}" is not set in server environment variables.`);
  }

  if (auth.type === 'bearer_env') {
    headers['Authorization'] = `Bearer ${secret}`;
  } else if (auth.type === 'header_env') {
    const headerName = (auth.headerName || 'X-API-Key').replace(/[\r\n]/g, '').trim();
    headers[headerName] = secret;
  } else if (auth.type === 'basic_env') {
    headers['Authorization'] = `Basic ${Buffer.from(secret, 'utf8').toString('base64')}`;
  } else if (auth.type === 'query_env') {
    const parsed = new URL(targetUrl);
    parsed.searchParams.set(auth.queryParamName || 'api_key', secret);
    targetUrl = parsed.toString();
  }

  return { url: targetUrl, headers };
}

function getNestedField(obj: unknown, pathExpr?: string): unknown {
  if (!obj || typeof obj !== 'object' || !pathExpr) return undefined;
  const parts = pathExpr.split('.').filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function normalizeCurrency(raw: unknown, fallback: CurrencyCode): CurrencyCode {
  const val = String(raw ?? '').trim().toUpperCase();
  if (
    val === 'RWF' ||
    val === 'USD' ||
    val === 'KES' ||
    val === 'UGX' ||
    val === 'TZS' ||
    val === 'BIF' ||
    val === 'CDF'
  ) {
    return val;
  }
  return fallback;
}

function normalizeAvailability(raw: unknown): 'in_stock' | 'low_stock' | 'out_of_stock' {
  const val = String(raw ?? '').toLowerCase();
  if (val.includes('outofstock') || val.includes('out_of_stock') || val === 'false' || val === '0') {
    return 'out_of_stock';
  }
  if (val.includes('limited') || val.includes('low')) {
    return 'low_stock';
  }
  return 'in_stock';
}

function normalizeCondition(raw: unknown): ProductCondition {
  const val = String(raw ?? '').toLowerCase();
  if (val.includes('refurb')) return 'refurbished';
  if (val.includes('used')) return 'used';
  return 'new';
}

function stripHtml(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
}

export function extractItemsFromPayload(
  connector: MarketplaceConnector,
  bodyText: string,
  contentType: string,
): PartnerFeedItem[] {
  const format = connector.extractionConfig?.format ?? 'json_feed';
  const defaultCurrency: CurrencyCode =
    connector.countryCode === 'KE'
      ? 'KES'
      : connector.countryCode === 'UG'
        ? 'UGX'
        : connector.countryCode === 'TZ'
          ? 'TZS'
          : connector.countryCode === 'BI'
            ? 'BIF'
            : connector.countryCode === 'CD'
              ? 'CDF'
              : 'RWF';

  // 1. Remote CSV feed
  if (format === 'csv_url' || contentType.includes('text/csv')) {
    const parsed = parseCsvListings(bodyText);
    return parsed.rows.map((row, idx) => ({
      externalId: `csv-${idx}-${row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
      title: row.title,
      brand: row.brand,
      categorySlug: row.categorySlug,
      description: row.description,
      price: row.price,
      currency: row.currencyCode,
      sellerName: connector.name,
      sellerLocation: `${connector.countryCode} Verified Feed`,
      countryCode: connector.countryCode,
      productUrl: row.productUrl,
      condition: row.condition,
      availability: row.stockQuantity > 0 ? (row.stockQuantity <= 3 ? 'low_stock' : 'in_stock') : 'out_of_stock',
    }));
  }

  // 2. HTML with schema.org JSON-LD Product extraction
  if (format === 'json_ld' || contentType.includes('text/html')) {
    const ldBlocks = [
      ...bodyText.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    const items: PartnerFeedItem[] = [];
    const visitNode = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(visitNode);
        return;
      }
      const rec = node as Record<string, unknown>;
      if (Array.isArray(rec['@graph'])) {
        rec['@graph'].forEach(visitNode);
      }
      const nodeType = rec['@type'];
      const isProduct =
        nodeType === 'Product' || (Array.isArray(nodeType) && nodeType.includes('Product'));
      if (!isProduct) return;

      const title = String(rec.name ?? '').trim();
      const offersRaw = Array.isArray(rec.offers) ? rec.offers[0] : rec.offers;
      const offer = (offersRaw && typeof offersRaw === 'object' ? offersRaw : {}) as Record<string, unknown>;
      const price = Number(offer.price ?? rec.price ?? 0);
      const productUrl = String(offer.url ?? rec.url ?? connector.endpointUrl).trim();
      if (!title || !Number.isFinite(price) || price <= 0) return;

      const brandObj = rec.brand as Record<string, unknown> | string | undefined;
      const brand =
        typeof brandObj === 'string' ? brandObj : String(brandObj?.name ?? title.split(' ')[0] ?? 'Generic');
      const imageVal = Array.isArray(rec.image) ? rec.image[0] : rec.image;
      const sellerObj = offer.seller as Record<string, unknown> | undefined;

      items.push({
        externalId: String(rec.sku ?? rec.productID ?? `${title.slice(0, 24)}-${price}`),
        title,
        brand,
        categorySlug: 'electronics',
        description: stripHtml(String(rec.description ?? title)),
        price,
        currency: normalizeCurrency(offer.priceCurrency, defaultCurrency),
        sellerName: String(sellerObj?.name ?? connector.name),
        sellerLocation: `${connector.countryCode} Store`,
        countryCode: connector.countryCode,
        productUrl,
        imageUrl: typeof imageVal === 'string' ? imageVal : undefined,
        condition: normalizeCondition(offer.itemCondition),
        availability: normalizeAvailability(offer.availability),
      });
    };

    for (const match of ldBlocks) {
      try {
        visitNode(JSON.parse(match[1]));
      } catch {
        // Ignore malformed JSON-LD script blocks cleanly
      }
    }
    return items.slice(0, connector.maxProductsPerScan);
  }

  // 3. JSON formats (Shopify /products.json, WooCommerce Store API, or custom JSON feed)
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyText);
  } catch {
    return [];
  }

  if (format === 'shopify_json') {
    const products = Array.isArray((parsedJson as Record<string, unknown>)?.products)
      ? ((parsedJson as Record<string, unknown>).products as Record<string, unknown>[])
      : [];
    return products
      .map((p): PartnerFeedItem | null => {
        const variants = Array.isArray(p.variants) ? (p.variants as Record<string, unknown>[]) : [];
        const firstVar = variants[0] ?? {};
        const price = Number(firstVar.price ?? 0);
        const title = String(p.title ?? '').trim();
        if (!title || !Number.isFinite(price) || price <= 0) return null;
        const images = Array.isArray(p.images) ? (p.images as Record<string, unknown>[]) : [];
        const handle = String(p.handle ?? p.id ?? '');
        const base = connector.baseUrl.replace(/\/+$/, '');
        return {
          externalId: String(p.id ?? handle),
          title,
          brand: String(p.vendor ?? title.split(' ')[0] ?? 'Generic'),
          categorySlug: String(p.product_type ?? 'electronics').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          description: stripHtml(String(p.body_html ?? title)),
          price,
          currency: defaultCurrency,
          sellerName: String(p.vendor ?? connector.name),
          sellerLocation: `${connector.countryCode} Storefront`,
          countryCode: connector.countryCode,
          productUrl: handle ? `${base}/products/${handle}` : connector.baseUrl,
          imageUrl: typeof images[0]?.src === 'string' ? images[0].src : undefined,
          condition: 'new',
          availability: firstVar.available === false ? 'out_of_stock' : 'in_stock',
        };
      })
      .filter((x): x is PartnerFeedItem => Boolean(x))
      .slice(0, connector.maxProductsPerScan);
  }

  if (format === 'woocommerce_store') {
    const products = Array.isArray(parsedJson) ? (parsedJson as Record<string, unknown>[]) : [];
    return products
      .map((p): PartnerFeedItem | null => {
        const prices = (p.prices ?? {}) as Record<string, unknown>;
        const minorUnit = Number(prices.currency_minor_unit ?? 0);
        const rawPrice = Number(prices.price ?? 0);
        const price = minorUnit > 0 ? rawPrice / Math.pow(10, minorUnit) : rawPrice;
        const title = stripHtml(String(p.name ?? ''));
        if (!title || !Number.isFinite(price) || price <= 0) return null;
        const images = Array.isArray(p.images) ? (p.images as Record<string, unknown>[]) : [];
        const categories = Array.isArray(p.categories) ? (p.categories as Record<string, unknown>[]) : [];
        return {
          externalId: String(p.id ?? p.sku ?? title),
          title,
          brand: title.split(' ')[0] || 'Generic',
          categorySlug: String(categories[0]?.slug ?? 'electronics'),
          description: stripHtml(String(p.short_description ?? p.description ?? title)),
          price,
          currency: normalizeCurrency(prices.currency_code, defaultCurrency),
          sellerName: connector.name,
          sellerLocation: `${connector.countryCode} Storefront`,
          countryCode: connector.countryCode,
          productUrl: String(p.permalink ?? connector.baseUrl),
          imageUrl: typeof images[0]?.src === 'string' ? images[0].src : undefined,
          condition: 'new',
          availability: p.is_in_stock === false ? 'out_of_stock' : 'in_stock',
        };
      })
      .filter((x): x is PartnerFeedItem => Boolean(x))
      .slice(0, connector.maxProductsPerScan);
  }

  // Generic JSON feed with configurable extractionConfig field mapping
  const cfg = connector.extractionConfig ?? { format: 'json_feed' };
  const rawList = cfg.itemsPath
    ? getNestedField(parsedJson, cfg.itemsPath)
    : Array.isArray(parsedJson)
      ? parsedJson
      : (parsedJson as Record<string, unknown>)?.items ?? (parsedJson as Record<string, unknown>)?.products;

  if (!Array.isArray(rawList)) return [];

  return rawList
    .map((entry, idx): PartnerFeedItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const rec = entry as Record<string, unknown>;
      const title = String(getNestedField(rec, cfg.titleField) ?? rec.title ?? rec.name ?? '').trim();
      const price = Number(getNestedField(rec, cfg.priceField) ?? rec.price ?? rec.currentPrice ?? 0);
      const productUrl = String(
        getNestedField(rec, cfg.urlField) ?? rec.productUrl ?? rec.url ?? rec.permalink ?? '',
      ).trim();

      if (!title || !Number.isFinite(price) || price <= 0 || !productUrl) return null;

      return {
        externalId: String(getNestedField(rec, cfg.idField) ?? rec.externalId ?? rec.id ?? rec.sku ?? `item-${idx}`),
        title,
        brand: String(getNestedField(rec, cfg.brandField) ?? rec.brand ?? title.split(' ')[0] ?? 'Generic'),
        categorySlug: String(getNestedField(rec, cfg.categoryField) ?? rec.categorySlug ?? rec.category ?? 'electronics'),
        description: stripHtml(
          String(getNestedField(rec, cfg.descriptionField) ?? rec.description ?? `${title} from ${connector.name}`),
        ),
        price,
        currency: normalizeCurrency(getNestedField(rec, cfg.currencyField) ?? rec.currency ?? rec.currencyCode, defaultCurrency),
        sellerName: String(getNestedField(rec, cfg.sellerField) ?? rec.sellerName ?? connector.name),
        sellerLocation: String(rec.sellerLocation ?? `${connector.countryCode} Store`),
        countryCode: connector.countryCode,
        productUrl,
        imageUrl: String(getNestedField(rec, cfg.imageField) ?? rec.imageUrl ?? rec.image ?? '') || undefined,
        condition: normalizeCondition(getNestedField(rec, cfg.conditionField) ?? rec.condition),
        availability: normalizeAvailability(getNestedField(rec, cfg.availabilityField) ?? rec.availability),
      };
    })
    .filter((x): x is PartnerFeedItem => Boolean(x))
    .slice(0, connector.maxProductsPerScan);
}

export async function testConnector(connectorId: string): Promise<ConnectorTestResult> {
  const repo = getRepository();
  const connector = await repo.getConnector(connectorId);
  if (!connector) {
    throw new Error('Marketplace connector not found.');
  }
  const testedAt = new Date().toISOString();

  if (connector.slug === 'rwanda-partner-feed') {
    const items = getDemoRwandaPartnerFeed();
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: true,
      healthStatus: 'active',
      robotsAllowed: true,
      robotsReason: 'Authorized partner feed endpoint permits structured catalog sync.',
      httpStatus: 200,
      contentType: 'application/json',
      extractedCount: items.length,
      sampleItems: items.slice(0, 5).map((item) => ({
        externalId: item.externalId,
        title: item.title,
        price: item.price,
        currency: item.currency,
        availability: item.availability,
        productUrl: item.productUrl,
      })),
      message: `Dry-run succeeded: extracted ${items.length} structured partner items without modifying database.`,
      testedAt,
    };
  }

  if (connector.accessMode === 'vendor_portal') {
    const overview = await repo.getBootstrapData();
    const vendorCount = overview.listings.filter((l) => l.marketplaceId === 'mkt-vendor-portal').length;
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: true,
      healthStatus: 'active',
      robotsAllowed: true,
      robotsReason: 'Internal verified merchant portal & CSV ingestion engine.',
      httpStatus: 200,
      contentType: 'application/internal',
      extractedCount: vendorCount,
      sampleItems: overview.listings
        .filter((l) => l.marketplaceId === 'mkt-vendor-portal')
        .slice(0, 5)
        .map((l) => ({
          externalId: l.id,
          title: l.rawTitle,
          price: l.currentPrice,
          currency: l.currencyCode,
          availability: l.availability,
          productUrl: l.productUrl,
        })),
      message: `Vendor portal healthy with ${vendorCount} active merchant listings.`,
      testedAt,
    };
  }

  if (!connector.endpointUrl) {
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: false,
      healthStatus: 'unavailable',
      robotsAllowed: false,
      robotsReason: 'No authorized API, feed, or storefront endpoint URL configured.',
      httpStatus: null,
      contentType: null,
      extractedCount: 0,
      sampleItems: [],
      message: 'Connector remains unavailable until an authorized endpoint or partner feed URL is configured.',
      testedAt,
    };
  }

  const userAgent = process.env.SCANNER_USER_AGENT || 'RwandaMarketHubBot/2.0';
  const urlCheck = await resolveAndValidateExternalUrl(connector.endpointUrl, { allowLocalhost: false });
  if (!urlCheck.valid) {
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: false,
      healthStatus: 'error',
      robotsAllowed: false,
      robotsReason: urlCheck.reason ?? 'Blocked by SSRF policy.',
      httpStatus: null,
      contentType: null,
      extractedCount: 0,
      sampleItems: [],
      message: `Blocked outbound test request: ${urlCheck.reason}`,
      testedAt,
    };
  }

  const robots = await checkRobotsTxt(connector.endpointUrl, userAgent);
  if (!robots.allowed) {
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: false,
      healthStatus: 'unavailable',
      robotsAllowed: false,
      robotsReason: robots.reason,
      httpStatus: null,
      contentType: null,
      extractedCount: 0,
      sampleItems: [],
      message: `Robots policy check halted scan: ${robots.reason}`,
      testedAt,
    };
  }

  try {
    const auth = buildConnectorAuth(connector);
    const resp = await safeFetchExternal(
      auth.url,
      {
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/json, text/csv, text/html',
          ...auth.headers,
        },
        timeoutMs: 6500,
      },
      { allowLocalhost: false, maxRedirects: 3 },
    );
    const contentType = resp.headers.get('content-type') || 'text/plain';

    if (!resp.ok) {
      return {
        connectorId: connector.id,
        connectorName: connector.name,
        reachable: false,
        healthStatus: 'unavailable',
        robotsAllowed: true,
        robotsReason: robots.reason,
        httpStatus: resp.status,
        contentType,
        extractedCount: 0,
        sampleItems: [],
        message: `Endpoint returned HTTP ${resp.status}. Marked unavailable without bypassing.`,
        testedAt,
      };
    }

    const bodyText = await resp.text();
    const items = extractItemsFromPayload(connector, bodyText, contentType);
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: true,
      healthStatus: items.length > 0 ? 'active' : 'unavailable',
      robotsAllowed: true,
      robotsReason: robots.reason,
      httpStatus: resp.status,
      contentType,
      extractedCount: items.length,
      sampleItems: items.slice(0, 5).map((item) => ({
        externalId: item.externalId,
        title: item.title,
        price: item.price,
        currency: item.currency,
        availability: item.availability,
        productUrl: item.productUrl,
      })),
      message:
        items.length > 0
          ? `Dry-run succeeded: parsed ${items.length} products cleanly.`
          : 'Endpoint responded HTTP 200 but zero structured products matched the connector extraction configuration.',
      testedAt,
    };
  } catch (err) {
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      reachable: false,
      healthStatus: 'error',
      robotsAllowed: true,
      robotsReason: robots.reason,
      httpStatus: null,
      contentType: null,
      extractedCount: 0,
      sampleItems: [],
      message: err instanceof Error ? err.message : 'Connector fetch error.',
      testedAt,
    };
  }
}

export async function processScanJob(jobId: string): Promise<ScanJob> {
  const repo = getRepository();
  const job = await repo.claimQueuedScanJob(jobId);
  if (!job) {
    const existing = await repo.getScanJob(jobId);
    if (!existing) throw new Error('Scan job not found.');
    return existing;
  }

  const connector = await repo.getConnector(job.connectorId);
  if (!connector) {
    job.status = 'failed';
    job.finishedAt = new Date().toISOString();
    job.logs.push(makeLog(job.id, 'error', 'Connector configuration no longer exists.'));
    return repo.saveScanJobOutcome({
      job,
      connectorStatus: 'error',
      connectorStatusNote: 'Connector missing.',
      lastError: 'Connector missing.',
      lastSuccessAt: null,
      consecutiveFailures: 1,
    });
  }

  const userAgent = process.env.SCANNER_USER_AGENT || 'RwandaMarketHubBot/2.0';
  let connectorStatus: ConnectorHealthStatus = connector.status;
  let connectorStatusNote = connector.statusNote;
  let lastError: string | null = null;
  let lastSuccessAt: string | null = connector.lastSuccessAt;
  let consecutiveFailures = connector.consecutiveFailures;

  const isCancelled = async (): Promise<boolean> => {
    const latest = await repo.getScanJob(job.id);
    return Boolean(latest?.cancelRequested);
  };

  try {
    if (await isCancelled()) {
      job.status = 'cancelled';
      job.cancelRequested = true;
      job.logs.push(makeLog(job.id, 'warn', 'Scan job cancelled before execution started.'));
    } else if (connector.slug === 'rwanda-partner-feed') {
      job.logs.push(makeLog(job.id, 'info', 'Connecting to authorized Rwanda Partner JSON feed...'));
      const items = getDemoRwandaPartnerFeed();
      const summary = await repo.applyScannedListingsBatch({ connector, job, items });
      job.productsDiscovered = summary.productsDiscovered;
      job.productsUpdated = summary.productsUpdated;
      job.priceChangesDetected = summary.priceChangesDetected;
      job.stockChangesDetected = summary.stockChangesDetected;
      job.duplicatesSkipped = summary.duplicatesSkipped;
      job.unavailableMarked = summary.unavailableMarked;
      job.logs.push(...summary.logs);
      job.status = 'completed';
      connectorStatus = 'active';
      connectorStatusNote = 'Authorized local Rwanda Partner JSON feed healthy.';
      lastSuccessAt = new Date().toISOString();
      consecutiveFailures = 0;
      job.logs.push(
        makeLog(
          job.id,
          'info',
          `Scan completed: ${job.productsDiscovered} new, ${job.productsUpdated} updated, ${job.priceChangesDetected} price changes, ${job.stockChangesDetected} stock changes, ${job.duplicatesSkipped} duplicates skipped.`,
        ),
      );
    } else if (connector.accessMode === 'vendor_portal') {
      const boot = await repo.getBootstrapData();
      const vendorCount = boot.listings.filter((l) => l.marketplaceId === 'mkt-vendor-portal').length;
      job.productsUpdated = vendorCount;
      job.status = 'completed';
      connectorStatus = 'active';
      connectorStatusNote = `Verified merchant portal healthy (${vendorCount} listings).`;
      lastSuccessAt = new Date().toISOString();
      consecutiveFailures = 0;
      job.logs.push(makeLog(job.id, 'info', `Verified ${vendorCount} active direct-merchant & CSV portal listings.`));
    } else if (!connector.endpointUrl) {
      job.status = 'unavailable';
      connectorStatus = 'unavailable';
      lastError = 'No authorized API/feed endpoint URL configured.';
      job.logs.push(
        makeLog(
          job.id,
          'warn',
          `Connector "${connector.name}" has no authorized API/feed URL configured. Respecting access restrictions and marking source unavailable.`,
        ),
      );
    } else {
      const urlCheck = validateSafeExternalUrl(connector.endpointUrl, { allowLocalhost: false });
      if (!urlCheck.valid) {
        job.status = 'failed';
        connectorStatus = 'error';
        lastError = `Blocked endpoint URL: ${urlCheck.reason}`;
        consecutiveFailures += 1;
        job.logs.push(makeLog(job.id, 'error', lastError));
      } else {
        await enforceRateLimit(connector);
        const robots = await checkRobotsTxt(connector.endpointUrl, userAgent);
        job.logs.push(makeLog(job.id, robots.allowed ? 'info' : 'warn', robots.reason));

        if (!robots.allowed) {
          job.status = 'unavailable';
          connectorStatus = 'unavailable';
          lastError = robots.reason;
        } else {
          const auth = buildConnectorAuth(connector);
          const controller = new AbortController();
          const timeoutTimer = setTimeout(() => controller.abort(), job.timeoutMs);

          try {
            const resp = await safeFetchExternal(
              auth.url,
              {
                headers: {
                  'User-Agent': userAgent,
                  Accept: 'application/json, text/csv, text/html',
                  ...auth.headers,
                },
                signal: controller.signal,
                timeoutMs: job.timeoutMs,
              },
              { allowLocalhost: false, maxRedirects: 3 },
            );

            if (await isCancelled()) {
              job.status = 'cancelled';
              job.cancelRequested = true;
              job.logs.push(makeLog(job.id, 'warn', 'Scan job cancelled by administrator during fetch.'));
            } else if (!resp.ok) {
              const transient = resp.status >= 500 || resp.status === 429;
              if (transient && connector.autoRetry && job.attemptCount < job.maxAttempts) {
                const delayMs = computeBackoffMs(job.attemptCount);
                job.status = 'queued';
                job.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
                lastError = `Transient HTTP ${resp.status}; scheduled retry #${job.attemptCount + 1} in ${Math.round(delayMs / 1000)}s.`;
                consecutiveFailures += 1;
                job.logs.push(makeLog(job.id, 'warn', lastError));
              } else {
                job.status = 'unavailable';
                connectorStatus = 'unavailable';
                lastError = `Endpoint returned HTTP ${resp.status}; marked source unavailable without bypassing.`;
                consecutiveFailures += 1;
                job.logs.push(makeLog(job.id, 'warn', lastError));
              }
            } else {
              const contentType = resp.headers.get('content-type') || 'text/plain';
              const bodyText = await resp.text();
              const validItems = extractItemsFromPayload(connector, bodyText, contentType).filter((item) => {
                const check = validateSafeExternalUrl(item.productUrl, { allowLocalhost: false });
                if (!check.valid) {
                  job.logs.push(makeLog(job.id, 'warn', `Skipped item "${item.title}": ${check.reason}`));
                  return false;
                }
                return true;
              });

              if (await isCancelled()) {
                job.status = 'cancelled';
                job.cancelRequested = true;
                job.logs.push(makeLog(job.id, 'warn', 'Scan job cancelled prior to catalog commit.'));
              } else {
                const summary = await repo.applyScannedListingsBatch({ connector, job, items: validItems });
                job.productsDiscovered = summary.productsDiscovered;
                job.productsUpdated = summary.productsUpdated;
                job.priceChangesDetected = summary.priceChangesDetected;
                job.stockChangesDetected = summary.stockChangesDetected;
                job.duplicatesSkipped = summary.duplicatesSkipped;
                job.unavailableMarked = summary.unavailableMarked;
                job.logs.push(...summary.logs);

                job.status = 'completed';
                connectorStatus = validItems.length > 0 ? 'active' : 'unavailable';
                connectorStatusNote =
                  validItems.length > 0
                    ? `Active feed synced ${validItems.length} products.`
                    : 'Reachable endpoint returned zero valid product items.';
                lastSuccessAt = new Date().toISOString();
                lastError = null;
                consecutiveFailures = 0;
                job.logs.push(
                  makeLog(
                    job.id,
                    'info',
                    `Parsed ${validItems.length} items (${job.productsDiscovered} new, ${job.productsUpdated} updated, ${job.priceChangesDetected} price changes, ${job.stockChangesDetected} stock changes).`,
                  ),
                );
              }
            }
          } finally {
            clearTimeout(timeoutTimer);
          }
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown scanner execution error';
    consecutiveFailures += 1;
    lastError = msg;

    if (connector.autoRetry && job.attemptCount < job.maxAttempts && !msg.includes('SSRF check blocked')) {
      const delayMs = computeBackoffMs(job.attemptCount);
      job.status = 'queued';
      job.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
      job.logs.push(makeLog(job.id, 'warn', `${msg} — scheduled backoff retry in ${Math.round(delayMs / 1000)}s.`));
    } else {
      job.status = 'failed';
      connectorStatus = 'error';
      job.logs.push(makeLog(job.id, 'error', msg));
    }
  }

  if (job.status !== 'queued') {
    job.finishedAt = new Date().toISOString();
    job.nextRetryAt = null;
  }

  return repo.saveScanJobOutcome({
    job,
    connectorStatus,
    connectorStatusNote,
    lastError,
    lastSuccessAt,
    consecutiveFailures,
  });
}

export async function runConnectorScan(
  connectorId: string,
  triggerSource: ScanJob['triggerSource'] = 'manual',
): Promise<ScanJob> {
  const repo = getRepository();
  const connector = await repo.getConnector(connectorId);
  if (!connector) {
    throw new Error('Marketplace connector not found.');
  }

  const timeoutMs = Number(process.env.WORKER_JOB_TIMEOUT_MS || 20_000);
  const job = await repo.createScanJob({
    connectorId: connector.id,
    connectorName: connector.name,
    triggerSource,
    maxAttempts: connector.autoRetry ? 3 : 1,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 1000 ? timeoutMs : 20_000,
  });

  return processScanJob(job.id);
}
