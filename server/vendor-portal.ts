import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  ListingVisibilityTier,
  MarketplaceConnector,
  Product,
  ProductCondition,
  ProductListing,
  ProductVariantOption,
  Store,
  SubscriptionPlan,
  Vendor,
  VendorAnalyticsReport,
  VendorIntegration,
  VendorIntegrationPlatform,
  VendorProductPerformanceItem,
  VendorVerificationStatus,
} from '../shared/types.ts';
import {
  convertCurrency,
  resolveAndValidateExternalUrl,
} from './domain.ts';
import { extractItemsFromPayload } from './scanner.ts';

const FORBIDDEN_AUTH_ENV_NAMES = new Set([
  'SESSION_SECRET',
  'DATABASE_URL',
  'PGPASSWORD',
  'ADMIN_PASSCODE',
  'GEMINI_API_KEY',
  'API_KEY',
]);

function validateMerchantAuthEnvName(envName: string): { valid: boolean; reason?: string } {
  const cleaned = String(envName ?? '').trim();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(cleaned)) {
    return { valid: false, reason: 'Auth env var must be UPPER_SNAKE_CASE.' };
  }
  if (FORBIDDEN_AUTH_ENV_NAMES.has(cleaned)) {
    return { valid: false, reason: `Environment variable ${cleaned} cannot be used for merchant feeds.` };
  }
  return { valid: true };
}

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB cap per uploaded logo, image, or verification doc

export type VendorUploadKind = 'logo' | 'product_image' | 'verification_document';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_DOC_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

function detectBinaryMime(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // PDF: %PDF-
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

export function saveValidatedVendorUpload(input: {
  dataUrl?: string;
  dataBase64?: string;
  mimeType?: string;
  fileName: string;
  kind?: VendorUploadKind;
  purpose?: 'logo' | 'product' | 'document';
}): {
  url: string;
  fileName: string;
  storedFileName: string;
  fileUrl: string;
  mimeType: string;
  sizeBytes: number;
} {
  const kind: VendorUploadKind =
    input.kind ??
    (input.purpose === 'logo'
      ? 'logo'
      : input.purpose === 'document'
        ? 'verification_document'
        : 'product_image');

  let declaredMime = String(input.mimeType ?? '').trim().toLowerCase();
  let base64Body = '';

  const rawDataUrl = String(input.dataUrl ?? '').trim();
  const rawBase64 = String(input.dataBase64 ?? '').trim();

  if (rawDataUrl) {
    const match = rawDataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) {
      throw new Error('Upload must be a valid base64-encoded PNG, JPEG, WebP, or PDF file.');
    }
    declaredMime = match[1].toLowerCase();
    base64Body = match[2].replace(/\s+/g, '');
  } else if (rawBase64) {
    const maybeDataUrl = rawBase64.match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/);
    if (maybeDataUrl) {
      declaredMime = maybeDataUrl[1].toLowerCase();
      base64Body = maybeDataUrl[2].replace(/\s+/g, '');
    } else {
      if (!/^[A-Za-z0-9+/=\s]+$/.test(rawBase64)) {
        throw new Error('Upload must be valid base64 data.');
      }
      base64Body = rawBase64.replace(/\s+/g, '');
    }
  } else {
    throw new Error('File content is required.');
  }

  const allowedMimes =
    kind === 'verification_document' ? ALLOWED_DOC_MIMES : ALLOWED_IMAGE_MIMES;
  if (declaredMime && !allowedMimes.has(declaredMime)) {
    throw new Error(
      kind === 'verification_document'
        ? 'Verification documents must be PNG, JPEG, WebP, or PDF files (SVG/HTML/scripts are blocked).'
        : 'Images must be PNG, JPEG, or WebP files (SVG/HTML/scripts are blocked).',
    );
  }

  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Uploaded file exceeds the 2 MB maximum size limit.');
  }

  const detectedMime = detectBinaryMime(buffer);
  if (!detectedMime || !allowedMimes.has(detectedMime)) {
    throw new Error('File contents do not match an allowed PNG, JPEG, WebP, or PDF format.');
  }

  const ext = MIME_TO_EXT[detectedMime];
  const prefix =
    kind === 'logo' ? 'logo' : kind === 'product_image' ? 'prod' : 'doc';
  const storedFileName = `${prefix}_${Date.now()}_${crypto.randomBytes(8).toString('hex')}.${ext}`;

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  const resolvedPath = path.resolve(UPLOADS_DIR, storedFileName);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload storage path.');
  }

  fs.writeFileSync(resolvedPath, buffer);
  const safeOriginalName = path
    .basename(String(input.fileName || storedFileName))
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);

  const fileUrl = `/api/uploads/${storedFileName}`;
  return {
    url: fileUrl,
    fileName: safeOriginalName || storedFileName,
    storedFileName,
    fileUrl,
    mimeType: detectedMime,
    sizeBytes: buffer.length,
  };
}

export function resolveSafeUploadFile(filename: string): {
  filePath: string;
  absolutePath: string;
  mimeType: string;
  isDocument: boolean;
} | null {
  const safeName = String(filename ?? '').trim();
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|webp|pdf)$/.test(safeName)) {
    return null;
  }
  const resolvedPath = path.resolve(UPLOADS_DIR, safeName);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolvedPath)) {
    return null;
  }
  const ext = path.extname(safeName).toLowerCase();
  const mimeType = EXT_TO_MIME[ext];
  if (!mimeType) return null;
  return {
    filePath: resolvedPath,
    absolutePath: resolvedPath,
    mimeType,
    isDocument: safeName.startsWith('doc_') || safeName.startsWith('doc-') || ext === '.pdf',
  };
}

export function canonicalizeVerificationStatus(
  status: VendorVerificationStatus | string | undefined,
): 'pending' | 'verified' | 'rejected' | 'suspended' {
  const normalized = String(status ?? 'pending').trim().toLowerCase();
  if (normalized === 'approved' || normalized === 'verified') return 'verified';
  if (normalized === 'rejected') return 'rejected';
  if (normalized === 'suspended') return 'suspended';
  return 'pending';
}

export function canVendorPublishProducts(
  status: VendorVerificationStatus | string | undefined,
): { allowed: boolean; publishLiveImmediately: boolean; reason?: string } {
  const canonical = canonicalizeVerificationStatus(status);
  if (canonical === 'suspended') {
    return {
      allowed: false,
      publishLiveImmediately: false,
      reason: 'Your merchant account is suspended. Contact platform administration to restore publishing.',
    };
  }
  if (canonical === 'rejected') {
    return {
      allowed: false,
      publishLiveImmediately: false,
      reason: 'Your merchant verification was rejected. Update your business profile and verification documents for review.',
    };
  }
  if (canonical === 'pending') {
    return {
      allowed: true,
      publishLiveImmediately: false,
      reason: 'Merchant verification is pending; products are staged for approval once verified.',
    };
  }
  return { allowed: true, publishLiveImmediately: true };
}

export function resolveVendorCountryAndCurrency(
  countryCode: CountryCode,
  requestedCurrency: CurrencyCode | undefined,
  countries: CountryRegion[],
): { country: CountryRegion; currency: CurrencyCode; assignedCurrency: CurrencyCode } {
  const upperCountry = String(countryCode || 'RW').trim().toUpperCase() as CountryCode;
  const country = countries.find((c) => c.code === upperCountry && c.isEnabled);
  if (!country) {
    throw new Error(`Country "${upperCountry}" is not currently enabled for merchant onboarding.`);
  }

  const supported = country.supportedCurrencies?.length
    ? country.supportedCurrencies
    : [country.defaultCurrency];
  const requested = requestedCurrency
    ? (String(requestedCurrency).trim().toUpperCase() as CurrencyCode)
    : undefined;

  if (requested && !supported.includes(requested)) {
    throw new Error(
      `Currency ${requested} is not enabled for ${country.name}. Supported currencies: ${supported.join(', ')}.`,
    );
  }

  const assignedCurrency = requested ?? country.defaultCurrency;
  return {
    country,
    currency: assignedCurrency,
    assignedCurrency,
  };
}

export function sanitizeProductVariants(
  rawVariants: unknown,
  maxVariants = 25,
): ProductVariantOption[] {
  if (!Array.isArray(rawVariants)) return [];
  const results: ProductVariantOption[] = [];
  for (let i = 0; i < Math.min(rawVariants.length, maxVariants); i++) {
    const v = rawVariants[i] as Record<string, unknown>;
    if (!v || typeof v !== 'object') continue;
    const label = String(v.label ?? '').trim().slice(0, 120);
    const sku = String(v.sku ?? `VAR-${i + 1}`).trim().slice(0, 64);
    const price = Number(v.price);
    const stockQuantity = Math.max(0, Math.round(Number(v.stockQuantity ?? 0)));
    if (!label || !Number.isFinite(price) || price <= 0) continue;

    const imageUrlRaw = v.imageUrl ? String(v.imageUrl).trim() : undefined;
    const safeImageUrl =
      imageUrlRaw &&
      (imageUrlRaw.startsWith('/api/uploads/') ||
        imageUrlRaw.startsWith('/src/assets/') ||
        /^https?:\/\//i.test(imageUrlRaw))
        ? imageUrlRaw
        : undefined;

    results.push({
      id: String(v.id ?? `var-${Date.now()}-${i}`),
      sku,
      label,
      color: v.color ? String(v.color).trim().slice(0, 48) : undefined,
      storage: v.storage ? String(v.storage).trim().slice(0, 32) : undefined,
      ram: v.ram ? String(v.ram).trim().slice(0, 32) : undefined,
      size: v.size ? String(v.size).trim().slice(0, 32) : undefined,
      weight: v.weight ? String(v.weight).trim().slice(0, 32) : undefined,
      packaging: v.packaging ? String(v.packaging).trim().slice(0, 48) : undefined,
      price,
      stockQuantity,
      imageUrl: safeImageUrl,
    });
  }
  return results;
}

export function normalizeMerchantIntegrationUrl(
  platform: VendorIntegrationPlatform,
  rawUrl: string,
): string {
  const trimmed = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (platform === 'shopify' && !trimmed.endsWith('/products.json')) {
    return `${trimmed}/products.json`;
  }
  if (
    platform === 'woocommerce' &&
    !trimmed.includes('/wp-json/wc/')
  ) {
    return `${trimmed}/wp-json/wc/store/v1/products`;
  }
  return trimmed;
}

export interface NormalizedMerchantFeedItem {
  externalId: string;
  title: string;
  brand: string;
  categorySlug: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  productUrl: string;
  imageUrl?: string;
  condition: ProductCondition;
  stockQuantity: number;
  variants?: ProductVariantOption[];
}

export function parseMerchantIntegrationPayload(
  platform: VendorIntegrationPlatform,
  payloadText: string,
  endpointUrl: string,
  defaultCurrency: CurrencyCode,
  countryCode: CountryCode,
): NormalizedMerchantFeedItem[] {
  const format =
    platform === 'shopify'
      ? 'shopify_json'
      : platform === 'woocommerce'
        ? 'woocommerce_store'
        : 'json_feed';

  const syntheticConnector: MarketplaceConnector = {
    id: `vendor-int-${platform}`,
    slug: `vendor-${platform}`,
    name: `Merchant ${platform}`,
    baseUrl: endpointUrl,
    endpointUrl,
    countryCode,
    accessMode:
      platform === 'shopify'
        ? 'shopify_integration'
        : platform === 'woocommerce'
          ? 'woocommerce_integration'
          : 'merchant_feed',
    status: 'active',
    statusNote: 'Merchant-authorized integration',
    robotsTxtRespected: true,
    scanIntervalMinutes: 360,
    maxProductsPerScan: 200,
    maxRequestsPerMinute: 10,
    autoRetry: false,
    isEnabled: true,
    authConfig: { type: 'none', configured: false },
    extractionConfig: { format },
    lastScanAt: null,
    lastSuccessAt: null,
    lastError: null,
    consecutiveFailures: 0,
  };

  const items = extractItemsFromPayload(
    syntheticConnector,
    payloadText,
    'application/json',
  );
  return items.map((item, idx) => ({
    externalId: item.externalId || `${platform}-${idx + 1}`,
    title: item.title,
    brand: item.brand || 'Generic',
    categorySlug: item.categorySlug || 'electronics',
    description: item.description || item.title,
    price: item.price,
    currency: (item.currency || defaultCurrency) as CurrencyCode,
    productUrl: item.productUrl || endpointUrl,
    imageUrl: item.imageUrl,
    condition: item.condition || 'new',
    stockQuantity:
      item.availability === 'out_of_stock'
        ? 0
        : item.availability === 'low_stock'
          ? 2
          : 5,
  }));
}

export async function fetchAuthorizedMerchantFeed(
  integration: Pick<VendorIntegration, 'platform' | 'endpointUrl' | 'authHeaderEnv'>,
  fallbackCurrency: CurrencyCode,
  countryCode: CountryCode,
): Promise<NormalizedMerchantFeedItem[]> {
  const normalizedUrl = normalizeMerchantIntegrationUrl(integration.platform, integration.endpointUrl);
  const urlCheck = await resolveAndValidateExternalUrl(normalizedUrl, { allowLocalhost: false });
  if (!urlCheck.valid) {
    throw new Error(`Blocked unsafe feed URL: ${urlCheck.reason}`);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': process.env.SCANNER_USER_AGENT || 'RwandaMarketHub-MerchantSync/1.0',
  };

  if (integration.authHeaderEnv) {
    const envCheck = validateMerchantAuthEnvName(integration.authHeaderEnv);
    if (!envCheck.valid) {
      throw new Error(envCheck.reason || 'Invalid auth environment variable name.');
    }
    const token = process.env[integration.authHeaderEnv]?.trim();
    if (!token) {
      throw new Error(
        `Environment variable ${integration.authHeaderEnv} is not configured on the server.`,
      );
    }
    headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(normalizedUrl, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Merchant endpoint returned HTTP ${resp.status}.`);
    }
    const text = await resp.text();
    if (text.length > 2 * 1024 * 1024) {
      throw new Error('Merchant feed response exceeded 2 MB safety limit.');
    }
    return parseMerchantIntegrationPayload(
      integration.platform,
      text,
      normalizedUrl,
      fallbackCurrency,
      countryCode,
    );
  } finally {
    clearTimeout(timer);
  }
}

export function buildVendorAnalyticsReport(input: {
  vendor: Vendor;
  store?: Store | null;
  storeId?: string | null;
  vendorListings?: ProductListing[];
  products?: Product[];
  allProducts?: Product[];
  allListings: ProductListing[];
  plan: SubscriptionPlan | null | undefined;
  currencies: CurrencyInfo[];
}): VendorAnalyticsReport {
  const { vendor, allListings, plan, currencies } = input;
  const resolvedStoreId = input.store?.id ?? input.storeId ?? null;
  const allProducts = input.allProducts ?? input.products ?? [];
  const vendorListings =
    input.vendorListings ??
    allListings.filter(
      (l) =>
        l.sellerId === vendor.id ||
        (resolvedStoreId !== null && l.storeId === resolvedStoreId),
    );
  const displayCurrency: CurrencyCode = vendor.defaultCurrency || input.store?.defaultCurrency || 'RWF';
  const productById = new Map(allProducts.map((p) => [p.id, p]));

  const performanceItems: VendorProductPerformanceItem[] = vendorListings.map((listing) => {
    const product = productById.get(listing.productId);
    const competing = allListings.filter(
      (l) =>
        l.productId === listing.productId &&
        l.isApproved &&
        l.availability !== 'out_of_stock' &&
        l.availability !== 'unavailable' &&
        l.condition === listing.condition,
    );

    const listingPriceConverted = convertCurrency(
      listing.currentPrice,
      listing.currencyCode,
      displayCurrency,
      currencies,
    );

    const competingConverted = competing
      .map((l) => ({
        id: l.id,
        price: convertCurrency(l.currentPrice, l.currencyCode, displayCurrency, currencies),
      }))
      .sort((a, b) => a.price - b.price);

    const rankIdx = competingConverted.findIndex((c) => c.id === listing.id);
    const priceRank = rankIdx >= 0 ? rankIdx + 1 : null;
    const marketCheapestPrice = competingConverted[0]?.price ?? null;
    const marketAveragePrice =
      competingConverted.length > 0
        ? Math.round(
            competingConverted.reduce((sum, c) => sum + c.price, 0) / competingConverted.length,
          )
        : null;

    const priceDeltaVsCheapestPercent =
      marketCheapestPrice && marketCheapestPrice > 0
        ? Number(
            (((listingPriceConverted - marketCheapestPrice) / marketCheapestPrice) * 100).toFixed(
              1,
            ),
          )
        : null;

    let pricePositionLabel: VendorProductPerformanceItem['pricePositionLabel'] = 'sole_seller';
    if (competingConverted.length > 1) {
      if (priceRank === 1) pricePositionLabel = 'cheapest';
      else if (marketAveragePrice !== null && listingPriceConverted <= marketAveragePrice * 1.03) {
        pricePositionLabel = 'competitive';
      } else {
        pricePositionLabel = 'above_average';
      }
    }

    const shareFactor = Math.max(1, competing.length);
    const views = product ? Math.max(1, Math.round(product.viewCount / shareFactor)) : 0;
    const searchAppearances =
      listing.searchAppearances !== undefined && listing.searchAppearances > 0
        ? listing.searchAppearances
        : product
          ? Math.max(1, Math.round(product.searchCount / shareFactor))
          : 0;
    const customerClicks = listing.clickCount ?? 0;

    return {
      listingId: listing.id,
      productId: listing.productId,
      title: listing.rawTitle,
      productName: listing.rawTitle,
      currencyCode: listing.currencyCode,
      currentPrice: listing.currentPrice,
      stockQuantity: listing.stockQuantity,
      availability: listing.availability,
      variantCount: listing.variants?.length ?? 0,
      views,
      searchAppearances,
      customerClicks,
      competingOfferCount: competingConverted.length,
      totalCompetingOffers: competingConverted.length,
      priceRank,
      pricePositionLabel,
      marketCheapestPrice,
      marketAveragePrice,
      priceDeltaVsCheapestPercent,
      deltaVsCheapestPercent: priceDeltaVsCheapestPercent,
    };
  });

  const maxListings = plan?.maxListings ?? 25;
  const inStockCount = vendorListings.filter((l) => l.availability === 'in_stock').length;
  const lowStockCount = vendorListings.filter(
    (l) => l.availability === 'low_stock' || (l.stockQuantity !== null && l.stockQuantity > 0 && l.stockQuantity <= 5),
  ).length;
  const outOfStockCount = vendorListings.filter(
    (l) => l.availability === 'out_of_stock' || l.availability === 'unavailable' || l.stockQuantity === 0,
  ).length;
  const totalUnits = vendorListings.reduce((sum, l) => sum + (l.stockQuantity ?? 0), 0);

  const popularProducts = [...performanceItems].sort(
    (a, b) => b.customerClicks * 3 + b.views - (a.customerClicks * 3 + a.views),
  );
  const pricePositions = [...performanceItems].sort(
    (a, b) => (a.priceRank ?? 999) - (b.priceRank ?? 999),
  );
  const inventoryAlerts = performanceItems.filter(
    (i) =>
      i.availability === 'low_stock' ||
      i.availability === 'out_of_stock' ||
      i.availability === 'unavailable' ||
      (i.stockQuantity !== null && i.stockQuantity <= 5),
  );

  const cheapestCount = performanceItems.filter((i) => i.priceRank === 1).length;
  const comparedProductsCount = performanceItems.filter((i) => i.competingOfferCount > 0).length;
  const listingVisibility: ListingVisibilityTier = plan?.listingVisibility ?? 'standard';

  return {
    vendorId: vendor.id,
    storeId: resolvedStoreId,
    countryCode: vendor.countryCode,
    currencyCode: displayCurrency,
    totals: {
      productViews: performanceItems.reduce((s, i) => s + i.views, 0),
      searchAppearances: performanceItems.reduce((s, i) => s + i.searchAppearances, 0),
      customerClicks: performanceItems.reduce((s, i) => s + i.customerClicks, 0),
      activeListings: vendorListings.length,
      maxListings,
      listingUtilizationPercent:
        maxListings > 0 ? Math.min(100, Math.round((vendorListings.length / maxListings) * 100)) : 0,
      cheapestPositions: cheapestCount,
      inStockCount,
      lowStockCount,
      outOfStockCount,
    },
    pricePositionSummary: {
      cheapestCount,
      comparedProductsCount,
    },
    inventoryStatus: {
      inStock: inStockCount,
      lowStock: lowStockCount,
      outOfStock: outOfStockCount,
      totalUnits,
    },
    planUsage: {
      planId: plan?.id ?? vendor.subscriptionPlanId,
      planName: plan?.name ?? 'Free Trial',
      listingVisibility,
      activeListings: vendorListings.length,
      maxListings,
    },
    popularProducts,
    pricePositions,
    inventoryAlerts,
  };
}
