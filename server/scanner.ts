import type {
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
  resolveAndValidateExternalUrl,
  safeFetchExternal,
  validateSafeExternalUrl,
} from './domain.ts';
import { extractItemsWithAdapter } from './connectors/parsers.ts';
import { buildAuthorizedTestFixture } from './connectors/test-fixtures.ts';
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

// DEMO authorized local partner feed payload used to verify live scanner discovery, price tracking, and deduplication
export function getDemoRwandaPartnerFeed(): PartnerFeedItem[] {
  return [
    {
      externalId: 'rw-feed-s24-256',
      title: 'Samsung Galaxy S24 Ultra 256GB Authorized Feed',
      brand: 'Samsung',
      categorySlug: 'smartphones',
      description: 'DEMO partner feed item — Official Rwanda distributor stock, 256GB, 12GB RAM, 5G.',
      price: 1565000,
      currency: 'RWF',
      sellerName: 'DEMO: Kigali Authorized Tech Feed',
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
      description: 'DEMO partner feed item — 55-inch 4K Quantum Dot QLED television with Tizen OS and dual-voltage power supply.',
      price: 890000,
      currency: 'RWF',
      sellerName: 'DEMO: Kigali Authorized Tech Feed',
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

export function extractItemsFromPayload(
  connector: MarketplaceConnector,
  bodyText: string,
  contentType: string,
): PartnerFeedItem[] {
  return extractItemsWithAdapter(connector, bodyText, contentType).items;
}

export interface ConnectorTestOptions {
  useAuthorizedFixture?: boolean;
  samplePayload?: string;
  contentType?: string;
  actorEmail?: string;
}

export async function testConnector(
  connectorId: string,
  options: ConnectorTestOptions = {},
): Promise<ConnectorTestResult> {
  const repo = getRepository();
  const connector = await repo.getConnector(connectorId);
  if (!connector) {
    throw new Error('Marketplace connector not found.');
  }
  const testedAt = new Date().toISOString();

  const recordTestOutcome = async (passed: boolean) => {
    try {
      await repo.updateConnector(connector.id, options.actorEmail || 'system:connector-test', {
        lastTestedAt: testedAt,
        lastTestPassed: passed,
      });
    } catch {
      // Non-fatal if persistence is read-only during unit tests
    }
  };

  // Mode A: Authorized sample payload / fixture dry-run test (tests adapter cleanly without external network or DB mutation)
  if (options.useAuthorizedFixture || (typeof options.samplePayload === 'string' && options.samplePayload.trim())) {
    const format = connector.extractionConfig?.format ?? 'json_feed';
    const fixture = buildAuthorizedTestFixture(
      format,
      connector.countryCode,
      connector.name,
      connector.extractionConfig?.itemsPath,
    );
    const payloadText =
      typeof options.samplePayload === 'string' && options.samplePayload.trim()
        ? options.samplePayload
        : fixture.payload;
    const contentType = options.contentType?.trim() || fixture.contentType;

    const { adapter, items } = extractItemsWithAdapter(connector, payloadText, contentType);
    const safeItems = items.filter((item) => validateSafeExternalUrl(item.productUrl, { allowLocalhost: false }).valid);
    const passed = safeItems.length > 0;
    await recordTestOutcome(passed);

    const authStatus = connector.compliance?.authorizationStatus;
    const needsAuthNote =
      authStatus === 'awaiting_authorization' || authStatus === 'restricted'
        ? ` Note: live sync remains disabled until written source authorisation and an authorised endpoint URL are configured.`
        : '';

    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'authorized_sample_payload',
      adapterUsed: adapter.label,
      reachable: passed,
      healthStatus: passed ? (authStatus === 'authorized' || connector.isDemoSource ? 'active' : 'paused') : 'error',
      robotsAllowed: true,
      robotsReason: options.samplePayload
        ? 'Validated administrator-supplied authorised sample payload (no live external crawl executed).'
        : `Validated using ${fixture.label} (DEMO dry-run — catalog was not modified).`,
      httpStatus: 200,
      contentType,
      extractedCount: safeItems.length,
      sampleItems: safeItems.slice(0, 5).map((item) => ({
        externalId: item.externalId,
        title: item.title,
        price: item.price,
        currency: item.currency,
        availability: item.availability,
        productUrl: item.productUrl,
      })),
      message: passed
        ? `Authorised test payload passed via ${adapter.label}: parsed ${safeItems.length} structured item(s) without mutating the catalog.${needsAuthNote}`
        : `Authorised test payload parsed 0 valid items with adapter "${adapter.label}". Check extraction format and field mappings.`,
      testedAt,
    };
  }

  // Mode B: Internal DEMO Rwanda Partner JSON Feed
  if (connector.slug === 'rwanda-partner-feed') {
    const items = getDemoRwandaPartnerFeed();
    await recordTestOutcome(true);
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'live_dry_run',
      adapterUsed: 'Official REST API / Authorized JSON Feed',
      reachable: true,
      healthStatus: 'active',
      robotsAllowed: true,
      robotsReason: 'DEMO authorized partner feed endpoint permits structured catalog sync.',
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
      message: `Dry-run succeeded: extracted ${items.length} structured DEMO partner items without modifying database.`,
      testedAt,
    };
  }

  // Mode C: Direct Merchant / Vendor Portal Connectors (RW, BI, CD)
  if (connector.accessMode === 'vendor_portal') {
    const overview = await repo.getBootstrapData();
    const vendorListings = overview.listings.filter((l) => {
      const isPortal = l.marketplaceId === 'mkt-vendor-portal' || l.marketplaceId === connector.id;
      if (connector.id === 'con-vendor-portal') return isPortal;
      return isPortal && (l.sellerCountryCode === connector.countryCode || l.countryCode === connector.countryCode);
    });
    await recordTestOutcome(true);
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'live_dry_run',
      adapterUsed: 'Direct Vendor Portal & CSV Infrastructure',
      reachable: true,
      healthStatus: 'active',
      robotsAllowed: true,
      robotsReason: 'First-party verified merchant portal & bulk CSV/JSON ingestion engine.',
      httpStatus: 200,
      contentType: 'application/internal',
      extractedCount: vendorListings.length,
      sampleItems: vendorListings.slice(0, 5).map((l) => ({
        externalId: l.id,
        title: l.rawTitle,
        price: l.currentPrice,
        currency: l.currencyCode,
        availability: l.availability,
        productUrl: l.productUrl,
      })),
      message: `Vendor portal healthy (${vendorListings.length} active merchant listing(s) in ${connector.countryCode}).`,
      testedAt,
    };
  }

  // Mode D: Guard against unauthorized / restricted sources with no configured endpoint
  if (!connector.endpointUrl) {
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'live_dry_run',
      reachable: false,
      healthStatus: 'unavailable',
      robotsAllowed: false,
      robotsReason:
        connector.compliance?.recommendedIntegrationPath ||
        'No authorized API, feed, or storefront endpoint URL configured.',
      httpStatus: null,
      contentType: null,
      extractedCount: 0,
      sampleItems: [],
      message:
        'Connector remains disabled until written authorisation and an authorised endpoint URL are configured. Use "Test with Sample" to validate the parser first.',
      testedAt,
    };
  }

  const userAgent = process.env.SCANNER_USER_AGENT || 'RwandaMarketHubBot/2.0';
  const urlCheck = await resolveAndValidateExternalUrl(connector.endpointUrl, { allowLocalhost: false });
  if (!urlCheck.valid) {
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'live_dry_run',
      reachable: false,
      healthStatus: 'error',
      robotsAllowed: false,
      robotsReason: urlCheck.reason ?? 'Blocked by outbound URL safety policy.',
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
      testMode: 'live_dry_run',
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
          Accept: 'application/json, application/xml, text/xml, text/csv, text/html',
          ...auth.headers,
        },
        timeoutMs: 6500,
      },
      { allowLocalhost: false, maxRedirects: 3 },
    );
    const contentType = resp.headers.get('content-type') || 'text/plain';

    if (!resp.ok) {
      await recordTestOutcome(false);
      return {
        connectorId: connector.id,
        connectorName: connector.name,
        testMode: 'live_dry_run',
        reachable: false,
        healthStatus: 'unavailable',
        robotsAllowed: true,
        robotsReason: robots.reason,
        httpStatus: resp.status,
        contentType,
        extractedCount: 0,
        sampleItems: [],
        message: `Endpoint returned HTTP ${resp.status}. Marked unavailable without bypassing access controls.`,
        testedAt,
      };
    }

    const bodyText = await resp.text();
    const { adapter, items } = extractItemsWithAdapter(connector, bodyText, contentType);
    const safeItems = items.filter((item) => validateSafeExternalUrl(item.productUrl, { allowLocalhost: false }).valid);
    await recordTestOutcome(safeItems.length > 0);

    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'live_dry_run',
      adapterUsed: adapter.label,
      reachable: true,
      healthStatus: safeItems.length > 0 ? 'active' : 'unavailable',
      robotsAllowed: true,
      robotsReason: robots.reason,
      httpStatus: resp.status,
      contentType,
      extractedCount: safeItems.length,
      sampleItems: safeItems.slice(0, 5).map((item) => ({
        externalId: item.externalId,
        title: item.title,
        price: item.price,
        currency: item.currency,
        availability: item.availability,
        productUrl: item.productUrl,
      })),
      message:
        safeItems.length > 0
          ? `Dry-run succeeded via ${adapter.label}: parsed ${safeItems.length} products cleanly.`
          : 'Endpoint responded HTTP 200 but zero structured products matched the connector extraction configuration.',
      testedAt,
    };
  } catch (err) {
    await recordTestOutcome(false);
    return {
      connectorId: connector.id,
      connectorName: connector.name,
      testMode: 'live_dry_run',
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
  const backoffBaseMs = Math.max(5_000, (connector.retryBackoffSeconds ?? 15) * 1000);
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
      job.logs.push(makeLog(job.id, 'info', 'Connecting to DEMO authorized Rwanda Partner JSON feed...'));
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
      connectorStatusNote = 'DEMO authorized local Rwanda Partner JSON feed healthy.';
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
      const vendorCount = boot.listings.filter((l) => {
        const isPortal = l.marketplaceId === 'mkt-vendor-portal' || l.marketplaceId === connector.id;
        if (connector.id === 'con-vendor-portal') return isPortal;
        return isPortal && (l.sellerCountryCode === connector.countryCode || l.countryCode === connector.countryCode);
      }).length;
      job.productsUpdated = vendorCount;
      job.status = 'completed';
      connectorStatus = 'active';
      connectorStatusNote = `Direct merchant portal & CSV infrastructure healthy (${vendorCount} active listing(s) in ${connector.countryCode}).`;
      lastSuccessAt = new Date().toISOString();
      consecutiveFailures = 0;
      job.logs.push(
        makeLog(job.id, 'info', `Verified ${vendorCount} active direct-merchant & CSV portal listing(s) for ${connector.countryCode}.`),
      );
    } else if (
      connector.compliance?.authorizationStatus === 'restricted' ||
      connector.compliance?.authorizationStatus === 'awaiting_authorization'
    ) {
      job.status = 'unavailable';
      connectorStatus = 'unavailable';
      lastError =
        connector.compliance?.recommendedIntegrationPath ||
        'Source is restricted or awaiting written partner authorization.';
      job.logs.push(
        makeLog(
          job.id,
          'warn',
          `Compliance gate halted sync for "${connector.name}" (${connector.compliance?.authorizationStatus}): ${lastError}`,
        ),
      );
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
                  Accept: 'application/json, application/xml, text/xml, text/csv, text/html',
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
                const delayMs = computeBackoffMs(job.attemptCount, backoffBaseMs);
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
              const { adapter, items } = extractItemsWithAdapter(connector, bodyText, contentType);
              const validItems = items.filter((item) => {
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
                    ? `Active (${adapter.label}) synced ${validItems.length} products.`
                    : `Reachable endpoint returned zero valid product items (${adapter.label}).`;
                lastSuccessAt = new Date().toISOString();
                lastError = null;
                consecutiveFailures = 0;
                job.logs.push(
                  makeLog(
                    job.id,
                    'info',
                    `Parsed ${validItems.length} items via ${adapter.label} (${job.productsDiscovered} new, ${job.productsUpdated} updated, ${job.priceChangesDetected} price changes, ${job.stockChangesDetected} stock changes).`,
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
      const delayMs = computeBackoffMs(job.attemptCount, backoffBaseMs);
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
  const maxAttempts = connector.autoRetry ? Math.max(1, Math.min(6, connector.maxRetries ?? 3)) : 1;
  const job = await repo.createScanJob({
    connectorId: connector.id,
    connectorName: connector.name,
    triggerSource,
    maxAttempts,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 1000 ? timeoutMs : 20_000,
  });

  return processScanJob(job.id);
}
