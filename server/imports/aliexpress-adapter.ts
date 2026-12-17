import crypto from 'node:crypto';
import type {
  AvailabilityStatus,
  CurrencyCode,
  EastAfricaImportCountry,
  InternationalImportProduct,
  InternationalShippingOption,
  InternationalSupplier,
  InternationalSupplierCredentialStatus,
  RwandaShippingEvidence,
  SweepVariantOption,
} from '../../shared/types.ts';
import { safeFetchExternal, validateSafeExternalUrl } from '../domain.ts';

/**
 * Official AliExpress Open Platform (IOP) Affiliate API Gateway.
 * Managed via https://portals.aliexpress.com/ and https://openservice.aliexpress.com/.
 * Pinned strictly to AliExpress's official gateway to prevent SSRF.
 */
export const ALIEXPRESS_OFFICIAL_GATEWAY = 'https://api-sg.aliexpress.com/sync';
export const ALIEXPRESS_PORTAL_URL = 'https://portals.aliexpress.com/';
export const ALIEXPRESS_OPEN_PLATFORM_URL = 'https://openservice.aliexpress.com/';

export const ALIEXPRESS_OFFICIAL_METHODS = [
  'aliexpress.affiliate.product.query',
  'aliexpress.affiliate.productdetail.get',
  'aliexpress.affiliate.link.generate',
  'aliexpress.affiliate.product.shipping.get',
  'aliexpress.affiliate.category.get',
] as const;

export function inspectSupplierCredentials(
  appKeyEnvVar: string,
  appSecretEnvVar: string,
  trackingIdEnvVar: string,
  isDemo = false,
): InternationalSupplierCredentialStatus {
  if (isDemo) {
    return {
      appKeyEnvVar: '',
      appSecretEnvVar: '',
      trackingIdEnvVar: '',
      appKeyConfigured: true,
      appSecretConfigured: true,
      trackingIdConfigured: true,
      allCredentialsConfigured: true,
      missingEnvVars: [],
    };
  }

  const keyName = appKeyEnvVar.trim();
  const secretName = appSecretEnvVar.trim();
  const trackingName = trackingIdEnvVar.trim();

  const appKeyConfigured = !keyName || Boolean(process.env[keyName]?.trim());
  const appSecretConfigured = !secretName || Boolean(process.env[secretName]?.trim());
  const trackingIdConfigured = !trackingName || Boolean(process.env[trackingName]?.trim());

  const missingEnvVars: string[] = [];
  if (keyName && !appKeyConfigured) missingEnvVars.push(keyName);
  if (secretName && !appSecretConfigured) missingEnvVars.push(secretName);
  if (trackingName && !trackingIdConfigured) missingEnvVars.push(trackingName);

  return {
    appKeyEnvVar: keyName,
    appSecretEnvVar: secretName,
    trackingIdEnvVar: trackingName,
    appKeyConfigured,
    appSecretConfigured,
    trackingIdConfigured,
    allCredentialsConfigured: missingEnvVars.length === 0,
    missingEnvVars,
  };
}

/**
 * Inspects standard AliExpress Affiliate credentials directly from server env.
 */
export function inspectAliExpressAutonomousCredentials(): InternationalSupplierCredentialStatus {
  return inspectSupplierCredentials(
    'ALIEXPRESS_APP_KEY',
    'ALIEXPRESS_APP_SECRET',
    'ALIEXPRESS_TRACKING_ID',
    false,
  );
}

/**
 * Signs an AliExpress Open Platform (IOP) API request using HMAC-SHA256.
 * Parameters are sorted lexicographically by key, concatenated as key+value,
 * and hashed with the server-side App Secret (uppercase hex).
 */
export function signAliExpressIopRequest(
  params: Record<string, string>,
  appSecret: string,
): string {
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] !== undefined && params[k] !== '')
    .sort();

  const canonical = sortedKeys.map((k) => `${k}${params[k]}`).join('');
  return crypto
    .createHmac('sha256', appSecret)
    .update(canonical, 'utf8')
    .digest('hex')
    .toUpperCase();
}

function parsePriceNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function parseDeliveryWindowDays(raw: unknown): { min: number | null; max: number | null } {
  const text = String(raw ?? '').trim();
  if (!text) return { min: null, max: null };
  const rangeMatch = text.match(/(\d{1,3})\s*[-–to]+\s*(\d{1,3})/i);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b >= a) {
      return { min: a, max: b };
    }
  }
  const singleMatch = text.match(/(\d{1,3})/);
  if (singleMatch) {
    const d = Number(singleMatch[1]);
    if (Number.isFinite(d) && d > 0) {
      return { min: d, max: d + 4 };
    }
  }
  return { min: null, max: null };
}

function stripUnsafeText(value: unknown, maxLen = 1500): string {
  return String(value ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export interface ParsedAliExpressProduct {
  externalProductId: string;
  sku: string | null;
  gtin: string | null;
  title: string;
  description: string;
  imageUrl: string;
  images: string[];
  originalPrice: number;
  originalCurrency: CurrencyCode;
  productUrl: string;
  affiliateUrl: string;
  sellerName: string | null;
  rating: number | null;
  reviewCount: number | null;
  orderVolume: number | null;
  categoryIdHint: string | null;
  categoryNameHint: string;
  availability: AvailabilityStatus;
  stockQuantity: number | null;
  variants: SweepVariantOption[];
}

function parseImagesList(item: Record<string, unknown>, primary: string): string[] {
  const urls: string[] = [];
  if (primary && validateSafeExternalUrl(primary, { allowLocalhost: false }).valid) {
    urls.push(primary);
  }
  const smallImages = item.product_small_image_urls as Record<string, unknown> | unknown[] | undefined;
  const rawList = Array.isArray(smallImages)
    ? smallImages
    : Array.isArray((smallImages as Record<string, unknown> | undefined)?.string)
      ? ((smallImages as Record<string, unknown>).string as unknown[])
      : [];
  for (const raw of rawList) {
    const candidate = String(raw ?? '').trim();
    if (!candidate || urls.includes(candidate)) continue;
    if (validateSafeExternalUrl(candidate, { allowLocalhost: false }).valid) {
      urls.push(candidate);
    }
  }
  return urls;
}

function parseProductStatusAvailability(item: Record<string, unknown>): AvailabilityStatus {
  const statusRaw = String(item.product_status ?? item.status ?? '').toLowerCase();
  if (statusRaw.includes('offline') || statusRaw.includes('unavailable') || statusRaw.includes('delete')) {
    return 'unavailable';
  }
  const stockRaw = item.available_stock ?? item.stock ?? item.total_available_stock;
  if (stockRaw !== undefined && stockRaw !== null) {
    const stockNum = Number(stockRaw);
    if (Number.isFinite(stockNum)) {
      if (stockNum <= 0) return 'out_of_stock';
      if (stockNum <= 5) return 'low_stock';
    }
  }
  return 'in_stock';
}

function parseProductVariants(item: Record<string, unknown>, fallbackPrice: number): SweepVariantOption[] {
  const rawSkus = item.sku_info_list ?? item.variants;
  if (!Array.isArray(rawSkus)) return [];
  const out: SweepVariantOption[] = [];
  for (let i = 0; i < rawSkus.length; i++) {
    const entry = rawSkus[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const sku = stripUnsafeText(rec.sku_id ?? rec.sku ?? `SKU-${i + 1}`, 80);
    const label = stripUnsafeText(rec.sku_property ?? rec.label ?? rec.title ?? sku, 120);
    const price = parsePriceNumber(rec.sku_sale_price ?? rec.price ?? fallbackPrice);
    const stockRaw = rec.sku_available_stock ?? rec.stockQuantity;
    const stockQuantity = stockRaw !== undefined && stockRaw !== null && Number.isFinite(Number(stockRaw))
      ? Math.max(0, Math.round(Number(stockRaw)))
      : null;
    if (!label) continue;
    out.push({
      sku,
      color: rec.color ? stripUnsafeText(rec.color, 60) : !rec.size ? label : undefined,
      size: rec.size ? stripUnsafeText(rec.size, 60) : undefined,
      supplierPrice: price > 0 ? price : fallbackPrice,
      stockQuantity: stockQuantity ?? undefined,
      imageUrl:
        rec.sku_image && validateSafeExternalUrl(String(rec.sku_image), { allowLocalhost: false }).valid
          ? String(rec.sku_image)
          : undefined,
    });
  }
  return out;
}

/**
 * Parses official AliExpress `aliexpress.affiliate.product.query`,
 * `aliexpress.affiliate.hotproduct.query`, or `aliexpress.affiliate.productdetail.get` JSON responses.
 * Validates all external product/affiliate/image URLs before returning.
 * Never fabricates missing ratings, reviews, SKUs, or descriptions.
 */
export function parseAliExpressProductQueryResponse(rawJson: unknown): ParsedAliExpressProduct[] {
  if (!rawJson || typeof rawJson !== 'object') return [];
  const root = rawJson as Record<string, unknown>;
  const resp =
    (root.aliexpress_affiliate_product_query_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_hotproduct_query_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_productdetail_get_response as Record<string, unknown> | undefined) ??
    root;
  const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
  const result = (respResult.result as Record<string, unknown> | undefined) ?? respResult;
  const productsNode = result.products as Record<string, unknown> | unknown[] | undefined;

  const list: unknown[] = Array.isArray(productsNode)
    ? productsNode
    : Array.isArray((productsNode as Record<string, unknown> | undefined)?.product)
      ? ((productsNode as Record<string, unknown>).product as unknown[])
      : [];

  const parsed: ParsedAliExpressProduct[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const externalProductId = String(item.product_id ?? '').trim();
    const title = stripUnsafeText(item.product_title ?? '', 240);
    const productUrl = String(item.product_detail_url ?? '').trim();
    const affiliateUrl = String(item.promotion_link ?? productUrl).trim();
    const imageUrl = String(item.product_main_image_url ?? '').trim();
    const price = parsePriceNumber(
      item.target_sale_price ?? item.app_sale_price ?? item.target_original_price ?? item.original_price,
    );
    const currencyRaw = String(
      item.target_sale_price_currency ?? item.original_price_currency ?? 'USD',
    )
      .trim()
      .toUpperCase();

    if (!externalProductId || !title || price <= 0) continue;
    if (!validateSafeExternalUrl(productUrl, { allowLocalhost: false }).valid) continue;
    if (!validateSafeExternalUrl(affiliateUrl, { allowLocalhost: false }).valid) continue;

    const safeImage = validateSafeExternalUrl(imageUrl, { allowLocalhost: false }).valid ? imageUrl : '';
    const images = parseImagesList(item, safeImage);

    const ratingVal = Number(item.evaluate_rate ? String(item.evaluate_rate).replace('%', '') : NaN);
    const rating =
      Number.isFinite(ratingVal) && ratingVal > 0
        ? Math.min(5, Math.round((ratingVal > 5 ? (ratingVal / 100) * 5 : ratingVal) * 10) / 10)
        : null;

    const reviewVal = Number(item.evaluate_count ?? item.review_count ?? NaN);
    const reviewCount = Number.isFinite(reviewVal) && reviewVal >= 0 ? Math.round(reviewVal) : null;

    const volumeVal = Number(item.lastest_volume ?? item.sale_count ?? NaN);
    const stockRaw = item.available_stock ?? item.stock ?? item.total_available_stock;
    const stockQuantity =
      stockRaw !== undefined && stockRaw !== null && Number.isFinite(Number(stockRaw))
        ? Math.max(0, Math.round(Number(stockRaw)))
        : null;

    const sellerNameRaw = stripUnsafeText(item.shop_name ?? item.seller_name ?? '', 120);
    const skuRaw = stripUnsafeText(item.sku_id ?? item.product_sku ?? '', 80);
    const gtinRaw = stripUnsafeText(item.gtin ?? item.ean ?? item.upc ?? '', 40);
    const catIdRaw = stripUnsafeText(item.second_level_category_id ?? item.first_level_category_id ?? '', 40);

    parsed.push({
      externalProductId,
      sku: skuRaw || null,
      gtin: gtinRaw || null,
      title,
      description: stripUnsafeText(
        item.product_description ?? item.second_level_category_name ?? title,
        1500,
      ),
      imageUrl: safeImage,
      images,
      originalPrice: price,
      originalCurrency: (/^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : 'USD') as CurrencyCode,
      productUrl,
      affiliateUrl,
      sellerName: sellerNameRaw || null,
      rating,
      reviewCount,
      orderVolume: Number.isFinite(volumeVal) && volumeVal >= 0 ? Math.round(volumeVal) : null,
      categoryIdHint: catIdRaw || null,
      categoryNameHint: stripUnsafeText(
        item.second_level_category_name ?? item.first_level_category_name ?? '',
        120,
      ),
      availability: parseProductStatusAvailability(item),
      stockQuantity,
      variants: parseProductVariants(item, price),
    });
  }

  return parsed;
}

export function buildRwandaShippingEvidence(input: {
  option: InternationalShippingOption;
  minOrderAmountUsd?: number | null;
  minQuantity?: number | null;
  variantEligible?: boolean;
  restrictions?: string | null;
  verificationSource?: RwandaShippingEvidence['verificationSource'];
}): RwandaShippingEvidence {
  const {
    option,
    minOrderAmountUsd = option.freeShippingMinOrderUsd ?? null,
    minQuantity = null,
    variantEligible = true,
    restrictions = null,
    verificationSource = 'aliexpress_shipping_api',
  } = input;

  let reason = 'Verified $0 free shipping to Rwanda.';
  if (!option.shipsToDestination) {
    reason = `Product does not ship to ${option.destinationCountry}.`;
  } else if (!option.shippingVerified || option.shippingCost === null) {
    reason = `Shipping cost to ${option.destinationCountry} could not be verified from supplier response.`;
  } else if (!variantEligible) {
    reason = 'Selected product variant does not qualify for free shipping to Rwanda.';
  } else if (!option.freeShippingEligible || option.shippingCost > 0) {
    reason = `Paid shipping (${option.shippingCurrency} ${option.shippingCost.toFixed(2)}) required for ${option.destinationCountry}.`;
  } else if (minOrderAmountUsd && minOrderAmountUsd > 0) {
    reason = `Free shipping to ${option.destinationCountry} requires minimum order ${option.shippingCurrency} ${minOrderAmountUsd}.`;
  }

  return {
    destinationCountry: option.destinationCountry,
    shipsToRwanda: option.shipsToDestination,
    shippingVerified: option.shippingVerified,
    freeShippingEligible: Boolean(
      option.shipsToDestination &&
        option.shippingVerified &&
        option.freeShippingEligible &&
        option.shippingCost === 0 &&
        variantEligible,
    ),
    shippingCost: option.shippingCost,
    shippingCurrency: option.shippingCurrency,
    shippingMethod: option.carrierOrMethod,
    minOrderAmountUsd,
    minQuantity,
    variantEligible,
    estimatedDeliveryMinDays: option.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: option.estimatedDeliveryMaxDays,
    restrictions,
    verificationSource,
    checkedAt: option.lastVerifiedAt,
    reason,
  };
}

/**
 * Parses official AliExpress `aliexpress.affiliate.product.shipping.get` JSON responses
 * for a specific destination country. Never assumes free shipping unless explicitly verified.
 */
export function parseAliExpressShippingResponse(
  rawJson: unknown,
  destinationCountry: EastAfricaImportCountry,
  now = new Date().toISOString(),
): InternationalShippingOption {
  if (!rawJson || typeof rawJson !== 'object') {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency: 'USD',
      freeShippingEligible: false,
      freeShippingCondition: null,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: 'Unavailable',
      isFastDelivery: false,
      lastVerifiedAt: now,
    };
  }

  const root = rawJson as Record<string, unknown>;
  const resp =
    (root.aliexpress_affiliate_product_shipping_get_response as Record<string, unknown> | undefined) ?? root;
  const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
  const result = (respResult.result as Record<string, unknown> | undefined) ?? respResult;

  // Validate explicit destination country field when present so shipping to US/EU isn't misread as RW
  const explicitDest = String(result.ship_to_country ?? result.destination_country ?? '')
    .trim()
    .toUpperCase();
  if (explicitDest && explicitDest !== destinationCountry.toUpperCase()) {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency: 'USD',
      freeShippingEligible: false,
      freeShippingCondition: `Shipping response returned destination ${explicitDest} instead of ${destinationCountry}`,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: 'Destination mismatch',
      isFastDelivery: false,
      lastVerifiedAt: now,
    };
  }

  const freightList: unknown[] = Array.isArray(result.freight_list)
    ? result.freight_list
    : Array.isArray(result.shipping_options)
      ? result.shipping_options
      : result.freight !== undefined || result.delivery_days !== undefined || result.service_name !== undefined
        ? [result]
        : [];

  if (freightList.length === 0) {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: true,
      shippingCost: null,
      shippingCurrency: 'USD',
      freeShippingEligible: false,
      freeShippingCondition: null,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: 'Does not ship to selected destination',
      isFastDelivery: false,
      lastVerifiedAt: now,
    };
  }

  // Pick cheapest verified shipping method for destination
  const candidates = freightList
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((entry) => {
      const entryDest = String(entry.ship_to_country ?? entry.destination_country ?? '')
        .trim()
        .toUpperCase();
      if (entryDest && entryDest !== destinationCountry.toUpperCase()) {
        return null;
      }

      const freightObj = (entry.freight && typeof entry.freight === 'object'
        ? entry.freight
        : null) as Record<string, unknown> | null;
      const costRaw = freightObj?.amount ?? entry.freight ?? entry.shipping_cost ?? entry.freight_amount;
      const cost = costRaw !== undefined && costRaw !== null && String(costRaw).trim() !== ''
        ? parsePriceNumber(costRaw)
        : null;
      const currencyRaw = String(freightObj?.currency ?? entry.currency ?? 'USD').trim().toUpperCase();
      const freeFlag =
        entry.free_shipping === true ||
        String(entry.free_shipping ?? '').toLowerCase() === 'true' ||
        (cost !== null && cost === 0);
      const minOrderRaw = entry.min_order_amount ?? entry.free_shipping_min_order_usd;
      const minOrderUsd =
        minOrderRaw !== undefined && minOrderRaw !== null && Number.isFinite(Number(minOrderRaw))
          ? Number(minOrderRaw)
          : null;
      const delivery = parseDeliveryWindowDays(
        entry.estimated_delivery ?? entry.delivery_days ?? entry.estimated_delivery_time,
      );
      const carrier = stripUnsafeText(
        entry.service_name ?? entry.shipping_method ?? entry.company ?? 'AliExpress Standard Shipping',
        120,
      );

      return {
        cost,
        currency: (/^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : 'USD') as CurrencyCode,
        freeFlag,
        minOrderUsd,
        delivery,
        carrier,
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null)
    .sort((a, b) => (a.cost ?? Number.MAX_SAFE_INTEGER) - (b.cost ?? Number.MAX_SAFE_INTEGER));

  if (candidates.length === 0) {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency: 'USD',
      freeShippingEligible: false,
      freeShippingCondition: `No shipping method explicitly matched destination ${destinationCountry}`,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: 'Unavailable for destination',
      isFastDelivery: false,
      lastVerifiedAt: now,
    };
  }

  const best = candidates[0];
  const verifiedCost = best.cost !== null;
  const freeEligible = verifiedCost && best.freeFlag && best.cost === 0;
  const isFast = best.delivery.max !== null && best.delivery.max <= 12;

  return {
    destinationCountry,
    shipsToDestination: true,
    shippingVerified: verifiedCost,
    shippingCost: best.cost,
    shippingCurrency: best.currency,
    freeShippingEligible: freeEligible,
    freeShippingCondition: freeEligible
      ? `Verified free shipping to ${destinationCountry} via AliExpress API`
      : null,
    freeShippingMinOrderUsd: best.minOrderUsd,
    estimatedDeliveryMinDays: best.delivery.min,
    estimatedDeliveryMaxDays: best.delivery.max,
    carrierOrMethod: best.carrier,
    isFastDelivery: isFast,
    lastVerifiedAt: now,
  };
}

export interface AliExpressDiscoveredCandidate {
  product: ParsedAliExpressProduct;
  shippingOption: InternationalShippingOption;
  shippingEvidence: RwandaShippingEvidence;
  categoryIdHint: string | null;
  categoryNameHint: string;
}

export interface AliExpressDiscoveryResult {
  ok: boolean;
  status: 'completed' | 'missing_credentials' | 'rate_limited' | 'failed';
  missingEnvVars: string[];
  candidates: AliExpressDiscoveredCandidate[];
  quotaRemaining: number | null;
  rateLimited: boolean;
  retryAfterSeconds: number | null;
  message: string;
}

export interface AliExpressCategoryNode {
  categoryId: string;
  categoryName: string;
  parentCategoryId: string | null;
}

/**
 * Shared signed caller for AliExpress Open Platform (IOP) gateway with rate-limit inspection
 * and bounded exponential retry on transient 429/5xx network responses.
 */
export async function callAliExpressIopGateway(input: {
  method: string;
  methodParams: Record<string, string>;
  appKey: string;
  appSecret: string;
  fetchImpl?: typeof safeFetchExternal;
  maxAttempts?: number;
}): Promise<{
  json: Record<string, unknown>;
  quotaRemaining: number | null;
}> {
  const fetchFn = input.fetchImpl ?? safeFetchExternal;
  const maxAttempts = Math.min(3, Math.max(1, input.maxAttempts ?? 2));
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const allParams: Record<string, string> = {
      app_key: input.appKey,
      format: 'json',
      method: input.method,
      sign_method: 'sha256',
      timestamp: String(Date.now()),
      v: '2.0',
      ...input.methodParams,
    };
    allParams.sign = signAliExpressIopRequest(allParams, input.appSecret);

    const body = new URLSearchParams(allParams).toString();
    const resp = await fetchFn(
      ALIEXPRESS_OFFICIAL_GATEWAY,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
          Accept: 'application/json',
        },
        body,
        timeoutMs: 9500,
      },
      { allowLocalhost: false, maxRedirects: 1 },
    );

    const quotaHeader = resp.headers?.get?.('x-ratelimit-remaining') ?? resp.headers?.get?.('x-quota-remaining');
    const quotaRemaining = quotaHeader !== null && quotaHeader !== undefined && Number.isFinite(Number(quotaHeader))
      ? Number(quotaHeader)
      : null;

    if (resp.status === 429) {
      const retryErr = new Error('AliExpress API rate limit (HTTP 429) reached.');
      (retryErr as Error & { rateLimited?: boolean }).rateLimited = true;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
        lastError = retryErr;
        continue;
      }
      throw retryErr;
    }

    if (!resp.ok) {
      const httpErr = new Error(`AliExpress Open Platform gateway returned HTTP ${resp.status}.`);
      if (resp.status >= 500 && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        lastError = httpErr;
        continue;
      }
      throw httpErr;
    }

    const json = (await resp.json()) as Record<string, unknown>;
    if (json.error_response && typeof json.error_response === 'object') {
      const errObj = json.error_response as Record<string, unknown>;
      const code = String(errObj.code ?? 'unknown');
      const msg = String(errObj.msg ?? 'Authorization or parameter error');
      const apiErr = new Error(`AliExpress API error (${code}): ${msg}`);
      if (code.toLowerCase().includes('limit') || msg.toLowerCase().includes('rate') || msg.toLowerCase().includes('quota')) {
        (apiErr as Error & { rateLimited?: boolean }).rateLimited = true;
      }
      throw apiErr;
    }

    return { json, quotaRemaining };
  }

  throw lastError ?? new Error('AliExpress Open Platform gateway call failed.');
}

/**
 * Fetches official AliExpress affiliate categories via `aliexpress.affiliate.category.get`.
 */
export async function fetchAliExpressAffiliateCategories(
  fetchImpl?: typeof safeFetchExternal,
): Promise<{
  ok: boolean;
  categories: AliExpressCategoryNode[];
  missingEnvVars: string[];
  message: string;
}> {
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      categories: [],
      missingEnvVars: creds.missingEnvVars,
      message: `Missing AliExpress Affiliate credentials (${creds.missingEnvVars.join(', ')}).`,
    };
  }
  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();

  try {
    const { json } = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.category.get',
      methodParams: { app_signature: creds.trackingIdEnvVar },
      appKey,
      appSecret,
      fetchImpl,
    });
    const resp =
      (json.aliexpress_affiliate_category_get_response as Record<string, unknown> | undefined) ?? json;
    const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
    const result = (respResult.result as Record<string, unknown> | undefined) ?? respResult;
    const catsNode = result.categories as Record<string, unknown> | unknown[] | undefined;
    const rawList: unknown[] = Array.isArray(catsNode)
      ? catsNode
      : Array.isArray((catsNode as Record<string, unknown> | undefined)?.category)
        ? ((catsNode as Record<string, unknown>).category as unknown[])
        : [];
    const categories: AliExpressCategoryNode[] = rawList
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((c) => ({
        categoryId: String(c.category_id ?? '').trim(),
        categoryName: stripUnsafeText(c.category_name ?? '', 120),
        parentCategoryId: c.parent_category_id ? String(c.parent_category_id).trim() : null,
      }))
      .filter((c) => c.categoryId && c.categoryName);

    return {
      ok: true,
      categories,
      missingEnvVars: [],
      message: `Fetched ${categories.length} official AliExpress affiliate category nodes.`,
    };
  } catch (err) {
    return {
      ok: false,
      categories: [],
      missingEnvVars: [],
      message: err instanceof Error ? err.message : 'Failed to fetch AliExpress categories.',
    };
  }
}

/**
 * Category-scoped autonomous discovery using official AliExpress Affiliate APIs:
 * `aliexpress.affiliate.product.query` (category_ids + ship_to_country=RW) +
 * `aliexpress.affiliate.productdetail.get` (when supported/enriched) +
 * `aliexpress.affiliate.product.shipping.get` (per product destination check for RW).
 * Never scrapes HTML, never bypasses protections, never invents endpoints.
 */
export async function discoverAliExpressProductsForCategory(input: {
  aliexpressCategoryId: string;
  keywords?: string;
  destinationCountry?: EastAfricaImportCountry;
  pageNo?: number;
  pageSize?: number;
  minSupplierPriceUsd?: number | null;
  maxSupplierPriceUsd?: number | null;
  fetchImpl?: typeof safeFetchExternal;
}): Promise<AliExpressDiscoveryResult> {
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      status: 'missing_credentials',
      missingEnvVars: creds.missingEnvVars,
      candidates: [],
      quotaRemaining: null,
      rateLimited: false,
      retryAfterSeconds: null,
      message: `AliExpress Official Affiliate API credentials are not configured (${creds.missingEnvVars.join(', ')}). Apply at ${ALIEXPRESS_PORTAL_URL} and ${ALIEXPRESS_OPEN_PLATFORM_URL}. Autonomous discovery halted without fabricating data.`,
    };
  }

  const destinationCountry = input.destinationCountry ?? 'RW';
  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = process.env[creds.trackingIdEnvVar]!.trim();

  const queryParams: Record<string, string> = {
    category_ids: input.aliexpressCategoryId,
    ship_to_country: destinationCountry,
    target_currency: 'USD',
    target_language: 'EN',
    tracking_id: trackingId,
    sort: 'LAST_VOLUME_DESC',
    page_no: String(Math.max(1, input.pageNo ?? 1)),
    page_size: String(Math.min(50, Math.max(1, input.pageSize ?? 20))),
  };
  if (input.keywords?.trim()) {
    queryParams.keywords = input.keywords.trim();
  }
  if (input.minSupplierPriceUsd !== undefined && input.minSupplierPriceUsd !== null && input.minSupplierPriceUsd > 0) {
    queryParams.min_sale_price = String(Math.round(input.minSupplierPriceUsd * 100));
  }
  if (input.maxSupplierPriceUsd !== undefined && input.maxSupplierPriceUsd !== null && input.maxSupplierPriceUsd > 0) {
    queryParams.max_sale_price = String(Math.round(input.maxSupplierPriceUsd * 100));
  }

  let quotaRemaining: number | null = null;
  try {
    const queryResp = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.product.query',
      methodParams: queryParams,
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
    });
    quotaRemaining = queryResp.quotaRemaining;

    const parsedProducts = parseAliExpressProductQueryResponse(queryResp.json);
    const candidates: AliExpressDiscoveredCandidate[] = [];
    const now = new Date().toISOString();

    for (const product of parsedProducts) {
      let shippingOption: InternationalShippingOption;
      try {
        const shipResp = await callAliExpressIopGateway({
          method: 'aliexpress.affiliate.product.shipping.get',
          methodParams: {
            product_id: product.externalProductId,
            ship_to_country: destinationCountry,
            target_currency: 'USD',
            quantity: '1',
          },
          appKey,
          appSecret,
          fetchImpl: input.fetchImpl,
        });
        if (shipResp.quotaRemaining !== null) {
          quotaRemaining = shipResp.quotaRemaining;
        }
        shippingOption = parseAliExpressShippingResponse(shipResp.json, destinationCountry, now);
      } catch (shipErr) {
        if ((shipErr as Error & { rateLimited?: boolean }).rateLimited) {
          throw shipErr;
        }
        shippingOption = {
          destinationCountry,
          shipsToDestination: false,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: 'Unverified shipping response',
          isFastDelivery: false,
          lastVerifiedAt: now,
        };
      }

      const shippingEvidence = buildRwandaShippingEvidence({
        option: shippingOption,
        minOrderAmountUsd: shippingOption.freeShippingMinOrderUsd,
        verificationSource: 'aliexpress_shipping_api',
      });

      candidates.push({
        product,
        shippingOption,
        shippingEvidence,
        categoryIdHint: product.categoryIdHint,
        categoryNameHint: product.categoryNameHint,
      });
    }

    return {
      ok: true,
      status: 'completed',
      missingEnvVars: [],
      candidates,
      quotaRemaining,
      rateLimited: false,
      retryAfterSeconds: null,
      message: `Discovered ${candidates.length} candidate(s) in category ${input.aliexpressCategoryId} for ${destinationCountry}.`,
    };
  } catch (err) {
    const isRateLimited = Boolean((err as Error & { rateLimited?: boolean })?.rateLimited);
    return {
      ok: false,
      status: isRateLimited ? 'rate_limited' : 'failed',
      missingEnvVars: [],
      candidates: [],
      quotaRemaining,
      rateLimited: isRateLimited,
      retryAfterSeconds: isRateLimited ? 120 : null,
      message: err instanceof Error ? err.message : 'AliExpress autonomous category discovery failed.',
    };
  }
}

export interface AliExpressSyncResult {
  ok: boolean;
  status: 'completed' | 'missing_credentials' | 'failed';
  missingEnvVars: string[];
  products: InternationalImportProduct[];
  message: string;
}

/**
 * Calls the official AliExpress Open Platform IOP gateway when credentials are present.
 * Strictly refuses to fabricate or simulate live listings when credentials are missing.
 */
export async function syncAliExpressProductsForCountry(input: {
  supplier: InternationalSupplier;
  destinationCountry: EastAfricaImportCountry;
  keywords: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  maxProducts?: number;
}): Promise<AliExpressSyncResult> {
  const creds = inspectSupplierCredentials(
    input.supplier.credentialConfig.appKeyEnvVar,
    input.supplier.credentialConfig.appSecretEnvVar,
    input.supplier.credentialConfig.trackingIdEnvVar,
    input.supplier.isDemo,
  );

  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      status: 'missing_credentials',
      missingEnvVars: creds.missingEnvVars,
      products: [],
      message: `AliExpress Official Affiliate API credentials are not configured. Set server environment variables (${creds.missingEnvVars.join(', ')}) after obtaining approval at ${ALIEXPRESS_PORTAL_URL} and ${ALIEXPRESS_OPEN_PLATFORM_URL}. Live sync halted without simulating data.`,
    };
  }

  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = process.env[creds.trackingIdEnvVar]!.trim();

  try {
    const queryJson = (
      await callAliExpressIopGateway({
        method: 'aliexpress.affiliate.product.query',
        methodParams: {
          keywords: input.keywords || 'electronics',
          ship_to_country: input.destinationCountry,
          target_currency: 'USD',
          target_language: 'EN',
          tracking_id: trackingId,
          page_no: '1',
          page_size: String(Math.min(20, Math.max(1, input.maxProducts ?? 10))),
        },
        appKey,
        appSecret,
      })
    ).json;

    const parsedProducts = parseAliExpressProductQueryResponse(queryJson);
    const now = new Date().toISOString();
    const imported: InternationalImportProduct[] = [];

    for (const p of parsedProducts) {
      let shippingOption: InternationalShippingOption;
      try {
        const shipJson = (
          await callAliExpressIopGateway({
            method: 'aliexpress.affiliate.product.shipping.get',
            methodParams: {
              product_id: p.externalProductId,
              ship_to_country: input.destinationCountry,
              target_currency: 'USD',
              quantity: '1',
            },
            appKey,
            appSecret,
          })
        ).json;
        shippingOption = parseAliExpressShippingResponse(shipJson, input.destinationCountry, now);
      } catch {
        shippingOption = {
          destinationCountry: input.destinationCountry,
          shipsToDestination: false,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: 'Unverified shipping response',
          isFastDelivery: false,
          lastVerifiedAt: now,
        };
      }

      if (!shippingOption.shipsToDestination) {
        continue;
      }

      imported.push({
        id: `intl-ae-${p.externalProductId}`,
        externalProductId: p.externalProductId,
        supplierId: input.supplier.id,
        supplierName: input.supplier.name,
        isDemo: false,
        title: p.title,
        description: p.description,
        imageUrl: p.imageUrl,
        categoryId: input.categoryId,
        categorySlug: input.categorySlug,
        categoryName: input.categoryName,
        originalPrice: p.originalPrice,
        originalCurrency: p.originalCurrency,
        productUrl: p.productUrl,
        affiliateUrl: p.affiliateUrl,
        availability: p.availability,
        rating: p.rating,
        orderVolume: p.orderVolume,
        lastVerifiedAt: now,
        shippingOptions: {
          [input.destinationCountry]: shippingOption,
        },
      });
    }

    return {
      ok: true,
      status: 'completed',
      missingEnvVars: [],
      products: imported,
      message: `Synced ${imported.length} destination-verified product(s) from AliExpress Open Platform for ${input.destinationCountry}.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      missingEnvVars: [],
      products: [],
      message: err instanceof Error ? err.message : 'AliExpress Open Platform sync failed.',
    };
  }
}

/**
 * Strictly non-mutating adapter verification against an explicitly marked DEMO IOP JSON payload.
 * Never persists products or simulates live AliExpress credentials.
 */
export function runAliExpressAdapterSelfTest(destinationCountry: EastAfricaImportCountry): {
  passed: boolean;
  signatureSampleLength: number;
  parsedProductCount: number;
  verifiedShipping: InternationalShippingOption;
  message: string;
} {
  const sampleSig = signAliExpressIopRequest(
    {
      app_key: 'DEMO_KEY_FORMAT_CHECK',
      method: 'aliexpress.affiliate.product.query',
      ship_to_country: destinationCountry,
      timestamp: '1700000000000',
    },
    'DEMO_SECRET_NOT_FOR_LIVE_USE',
  );

  const sampleProductResp = {
    aliexpress_affiliate_product_query_response: {
      resp_result: {
        result: {
          products: {
            product: [
              {
                product_id: '1005009999999999',
                product_title: `DEMO AliExpress IOP Parser Test Item (${destinationCountry})`,
                product_detail_url: 'https://www.aliexpress.com/item/1005009999999999.html',
                promotion_link: 'https://s.click.aliexpress.com/e/_demoParserCheck',
                product_main_image_url: 'https://ae01.alicdn.com/kf/demo-check.jpg',
                target_sale_price: '42.50',
                target_sale_price_currency: 'USD',
                evaluate_rate: '96.0%',
                lastest_volume: 120,
              },
            ],
          },
        },
      },
    },
  };

  const sampleShippingResp = {
    aliexpress_affiliate_product_shipping_get_response: {
      resp_result: {
        result: {
          freight_list: [
            {
              service_name: 'AliExpress Standard Shipping',
              free_shipping: true,
              freight: { amount: '0.00', currency: 'USD' },
              estimated_delivery: '12-18',
            },
          ],
        },
      },
    },
  };

  const products = parseAliExpressProductQueryResponse(sampleProductResp);
  const verifiedShipping = parseAliExpressShippingResponse(sampleShippingResp, destinationCountry);
  const passed =
    sampleSig.length === 64 &&
    products.length === 1 &&
    verifiedShipping.shipsToDestination &&
    verifiedShipping.freeShippingEligible;

  return {
    passed,
    signatureSampleLength: sampleSig.length,
    parsedProductCount: products.length,
    verifiedShipping,
    message: passed
      ? `AliExpress IOP adapter parser and HMAC-SHA256 signer verified cleanly for ${destinationCountry} (DEMO dry-run only; live sync still requires official AliExpress credentials).`
      : 'AliExpress IOP adapter self-test failed.',
  };
}
