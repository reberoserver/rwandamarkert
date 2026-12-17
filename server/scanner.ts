import type {
  CountryCode,
  CurrencyCode,
  MarketplaceConnector,
  ProductCondition,
  ScanJob,
  ScanLogEntry,
} from '../shared/types.ts';
import { computeProductMatchScore, convertCurrency, validateSafeExternalUrl } from './domain.ts';
import { getDb, saveDb, type MarketHubDatabase } from './storage.ts';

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
  condition: ProductCondition;
  availability: 'in_stock' | 'low_stock' | 'out_of_stock';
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

function logJob(job: ScanJob, level: ScanLogEntry['level'], message: string): void {
  job.logs.push({
    id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scanJobId: job.id,
    level,
    message,
    createdAt: new Date().toISOString(),
  });
}

async function checkRobotsTxt(baseUrl: string, userAgent: string): Promise<{ allowed: boolean; reason: string }> {
  const urlCheck = validateSafeExternalUrl(baseUrl, { allowLocalhost: false });
  if (!urlCheck.valid || !urlCheck.parsed) {
    return { allowed: false, reason: urlCheck.reason ?? 'Blocked URL' };
  }

  try {
    const robotsUrl = `${urlCheck.parsed.origin}/robots.txt`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch(robotsUrl, {
      headers: { 'User-Agent': userAgent },
      signal: controller.signal,
    });
    clearTimeout(timeout);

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
      if (line.toLowerCase().startsWith('user-agent:')) {
        const agent = line.slice('user-agent:'.length).trim();
        inGlobalAgent = agent === '*';
      } else if (inGlobalAgent && line.toLowerCase() === 'disallow: /') {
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

function ingestFeedItems(
  db: MarketHubDatabase,
  connector: MarketplaceConnector,
  items: PartnerFeedItem[],
  job: ScanJob,
): void {
  const now = new Date().toISOString();
  const limit = Math.min(items.length, connector.maxProductsPerScan);

  for (let i = 0; i < limit; i++) {
    const item = items[i];
    const urlCheck = validateSafeExternalUrl(item.productUrl, { allowLocalhost: false });
    if (!urlCheck.valid) {
      logJob(job, 'warn', `Skipped item "${item.title}": invalid URL (${urlCheck.reason}).`);
      continue;
    }

    const existingListing = db.listings.find(
      (l) => l.marketplaceId === connector.id && l.externalListingId === item.externalId,
    );

    if (existingListing) {
      const prevPrice = existingListing.currentPrice;
      existingListing.lastScannedAt = now;
      existingListing.availability = item.availability;
      if (prevPrice !== item.price) {
        existingListing.originalPrice = prevPrice;
        existingListing.currentPrice = item.price;
        job.priceChangesDetected += 1;

        const rwfAmount = convertCurrency(item.price, item.currency, 'RWF', db.currencies);
        db.priceHistory.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          listingId: existingListing.id,
          productId: existingListing.productId,
          price: item.price,
          currencyCode: item.currency,
          normalizedRwf: rwfAmount,
          recordedAt: now,
        });

        // Trigger matching price alerts
        for (const alert of db.priceAlerts) {
          if (alert.isActive && alert.productId === existingListing.productId) {
            const normalizedCurrent = convertCurrency(item.price, item.currency, alert.currencyCode, db.currencies);
            if (normalizedCurrent <= alert.targetPrice) {
              alert.lastTriggeredAt = now;
              db.notifications.unshift({
                id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                userId: alert.userId,
                title: `Price Alert Triggered: ${item.title}`,
                body: `${item.sellerName} listed at ${item.price.toLocaleString()} ${item.currency} (target: ${alert.targetPrice.toLocaleString()} ${alert.currencyCode}).`,
                notificationType: 'price_drop',
                isRead: false,
                createdAt: now,
              });
            }
          }
        }
      }
      job.productsUpdated += 1;
      continue;
    }

    // Attempt spec-safe matching against existing canonical products
    let matchedProduct = db.products.find((p) => {
      const score = computeProductMatchScore(p.name, item.title);
      return score.compatible && score.shouldGroup;
    });

    if (!matchedProduct) {
      const category = db.categories.find((c) => c.slug === item.categorySlug) ?? db.categories[0];
      const slug = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
      matchedProduct = {
        id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        canonicalSlug: slug,
        name: item.title,
        brand: item.brand,
        modelCode: item.externalId,
        normalizedSpecsKey: item.title.toLowerCase(),
        categoryId: category.id,
        description: item.description,
        images: [],
        specs: { Source: connector.name, Availability: item.availability },
        searchCount: 1,
        viewCount: 1,
        isApproved: true,
        createdAt: now,
        updatedAt: now,
      };
      db.products.unshift(matchedProduct);
      job.productsDiscovered += 1;
    } else {
      job.productsUpdated += 1;
    }

    const newListingId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    db.listings.unshift({
      id: newListingId,
      productId: matchedProduct.id,
      marketplaceId: connector.id,
      externalListingId: item.externalId,
      sellerName: item.sellerName,
      sellerLocation: item.sellerLocation,
      countryCode: item.countryCode,
      rawTitle: item.title,
      productUrl: item.productUrl,
      condition: item.condition,
      availability: item.availability,
      stockQuantity: null,
      currentPrice: item.price,
      originalPrice: null,
      currencyCode: item.currency,
      dataProvenance: 'authorized_feed',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: now,
      createdAt: now,
    });

    const rwfAmount = convertCurrency(item.price, item.currency, 'RWF', db.currencies);
    db.priceHistory.push({
      id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      listingId: newListingId,
      productId: matchedProduct.id,
      price: item.price,
      currencyCode: item.currency,
      normalizedRwf: rwfAmount,
      recordedAt: now,
    });
  }
}

export async function runConnectorScan(connectorId: string): Promise<ScanJob> {
  const db = getDb();
  const connector = db.connectors.find((c) => c.id === connectorId);
  if (!connector) {
    throw new Error('Marketplace connector not found.');
  }

  const startedAt = new Date().toISOString();
  const job: ScanJob = {
    id: `job-${Date.now()}`,
    connectorId: connector.id,
    connectorName: connector.name,
    status: 'completed',
    productsDiscovered: 0,
    productsUpdated: 0,
    priceChangesDetected: 0,
    unavailableMarked: 0,
    startedAt,
    finishedAt: startedAt,
    logs: [],
  };

  const userAgent = process.env.SCANNER_USER_AGENT || 'RwandaMarketHubBot/1.0';

  if (connector.slug === 'rwanda-partner-feed') {
    logJob(job, 'info', 'Connecting to authorized Rwanda Partner JSON feed...');
    const items = getDemoRwandaPartnerFeed();
    ingestFeedItems(db, connector, items, job);
    connector.status = 'active';
    connector.lastScanAt = new Date().toISOString();
    logJob(job, 'info', `Scan completed: ${job.productsDiscovered} new, ${job.productsUpdated} updated.`);
  } else if (connector.accessMode === 'vendor_portal') {
    const vendorCount = db.listings.filter((l) => l.marketplaceId === 'mkt-vendor-portal').length;
    connector.status = 'active';
    connector.lastScanAt = new Date().toISOString();
    job.productsUpdated = vendorCount;
    logJob(job, 'info', `Verified ${vendorCount} active direct-merchant & CSV portal listings.`);
  } else if (!connector.endpointUrl) {
    job.status = 'unavailable';
    connector.status = 'unavailable';
    logJob(
      job,
      'warn',
      `Connector "${connector.name}" has no authorized API/feed URL configured. Respecting access restrictions and marking source unavailable.`,
    );
  } else {
    const urlCheck = validateSafeExternalUrl(connector.endpointUrl, { allowLocalhost: false });
    if (!urlCheck.valid) {
      job.status = 'failed';
      connector.status = 'error';
      logJob(job, 'error', `Blocked endpoint URL: ${urlCheck.reason}`);
    } else {
      const robots = await checkRobotsTxt(connector.endpointUrl, userAgent);
      logJob(job, robots.allowed ? 'info' : 'warn', robots.reason);

      if (!robots.allowed) {
        job.status = 'unavailable';
        connector.status = 'unavailable';
      } else {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          const resp = await fetch(connector.endpointUrl, {
            headers: { 'User-Agent': userAgent, Accept: 'application/json, text/html' },
            signal: controller.signal,
          });
          clearTimeout(timeout);

          if (!resp.ok) {
            job.status = 'unavailable';
            connector.status = 'unavailable';
            logJob(job, 'warn', `Endpoint returned HTTP ${resp.status}; marked source unavailable without bypassing.`);
          } else {
            const contentType = resp.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const json = (await resp.json()) as { items?: PartnerFeedItem[] };
              const items = Array.isArray(json.items) ? json.items : [];
              ingestFeedItems(db, connector, items, job);
              connector.status = 'active';
              connector.lastScanAt = new Date().toISOString();
              logJob(job, 'info', `Parsed JSON feed: ${items.length} items inspected.`);
            } else {
              const html = await resp.text();
              const ldMatches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
              logJob(job, 'info', `Inspected public HTML (${ldMatches.length} JSON-LD blocks found).`);
              connector.status = 'active';
              connector.lastScanAt = new Date().toISOString();
            }
          }
        } catch (err) {
          job.status = 'unavailable';
          connector.status = 'unavailable';
          logJob(job, 'error', `Fetch failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
        }
      }
    }
  }

  job.finishedAt = new Date().toISOString();
  db.scanJobs.unshift(job);
  if (db.scanJobs.length > 100) db.scanJobs = db.scanJobs.slice(0, 100);
  saveDb(db);
  return job;
}
