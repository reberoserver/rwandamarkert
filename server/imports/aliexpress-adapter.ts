import crypto from 'node:crypto';
import type {
  AliExpressConnectionDiagnostic,
  AliExpressMethodProbe,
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
      return { min: d, max: d };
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
  affiliateCommissionRate: number | null;
  hasPromotionLink: boolean;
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
export interface ParsedAliExpressProductQueryEnvelope {
  products: ParsedAliExpressProduct[];
  totalRecordCount: number | null;
  currentPageNo: number | null;
  currentRecordCount: number;
  hasMorePages: boolean;
}

/**
 * Parses official AliExpress `aliexpress.affiliate.product.query`,
 * `aliexpress.affiliate.hotproduct.query`, or `aliexpress.affiliate.productdetail.get`
 * JSON responses along with pagination metadata (`total_record_count`, `current_page_no`, `current_record_count`).
 */
export function parseAliExpressProductQueryEnvelope(
  rawJson: unknown,
  requestedPageNo = 1,
  requestedPageSize = 20,
): ParsedAliExpressProductQueryEnvelope {
  if (!rawJson || typeof rawJson !== 'object') {
    return { products: [], totalRecordCount: null, currentPageNo: null, currentRecordCount: 0, hasMorePages: false };
  }
  const root = rawJson as Record<string, unknown>;
  const resp =
    (root.aliexpress_affiliate_product_query_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_hotproduct_query_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_productdetail_get_response as Record<string, unknown> | undefined) ??
    root;
  const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
  const result =
    (respResult.result as Record<string, unknown> | undefined) ??
    (resp.result as Record<string, unknown> | undefined) ??
    respResult;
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

    const sellerNameRaw = stripUnsafeText(item.shop_name ?? item.shop_title ?? item.seller_name ?? '', 120);
    const skuRaw = stripUnsafeText(item.sku_id ?? item.product_sku ?? '', 80);
    const gtinRaw = stripUnsafeText(item.gtin ?? item.ean ?? item.upc ?? '', 40);
    const catIdRaw = stripUnsafeText(item.second_level_category_id ?? item.first_level_category_id ?? '', 40);
    const commRaw = item.commission_rate ?? item.hot_product_commission_rate;
    const commVal =
      commRaw !== undefined && commRaw !== null
        ? Number(String(commRaw).replace('%', '').trim())
        : NaN;
    const affiliateCommissionRate =
      Number.isFinite(commVal) && commVal >= 0 && commVal <= 100
        ? Number(commVal.toFixed(2))
        : null;
    const hasPromotionLink = Boolean(
      item.promotion_link &&
        String(item.promotion_link).trim() &&
        validateSafeExternalUrl(String(item.promotion_link).trim(), { allowLocalhost: false }).valid,
    );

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
      affiliateCommissionRate,
      hasPromotionLink,
      variants: parseProductVariants(item, price),
    });
  }

  const totalRaw = result.total_record_count ?? result.total_results;
  const totalRecordCount =
    totalRaw !== undefined && totalRaw !== null && Number.isFinite(Number(totalRaw))
      ? Math.max(0, Math.round(Number(totalRaw)))
      : null;
  const pageNoRaw = result.current_page_no ?? result.page_no;
  const currentPageNo =
    pageNoRaw !== undefined && pageNoRaw !== null && Number.isFinite(Number(pageNoRaw))
      ? Math.max(1, Math.round(Number(pageNoRaw)))
      : requestedPageNo;
  const currCountRaw = result.current_record_count;
  const currentRecordCount =
    currCountRaw !== undefined && currCountRaw !== null && Number.isFinite(Number(currCountRaw))
      ? Math.max(0, Math.round(Number(currCountRaw)))
      : list.length;

  const hasMorePages =
    totalRecordCount !== null
      ? currentPageNo * requestedPageSize < totalRecordCount && list.length > 0
      : list.length >= requestedPageSize && requestedPageSize > 0;

  return {
    products: parsed,
    totalRecordCount,
    currentPageNo,
    currentRecordCount,
    hasMorePages,
  };
}

export function parseAliExpressProductQueryResponse(rawJson: unknown): ParsedAliExpressProduct[] {
  return parseAliExpressProductQueryEnvelope(rawJson).products;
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
  const result =
    (respResult.result as Record<string, unknown> | undefined) ??
    (resp.result as Record<string, unknown> | undefined) ??
    respResult;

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

  const explicitFreightList = [
    result.ae_freight_Result_list,
    result.ae_freight_result_list,
    result.freight_list,
    result.shipping_options,
  ].find(Array.isArray) as unknown[] | undefined;
  const freightList: unknown[] = explicitFreightList ?? (
    result.freight !== undefined ||
    result.freight_value !== undefined ||
    result.delivery_days !== undefined ||
    result.estimated_delivery_time !== undefined ||
    result.service_name !== undefined ||
    result.shipping_method !== undefined
      ? [result]
      : []
  );

  if (freightList.length === 0) {
    const explicitlyNoMethods = explicitFreightList !== undefined;
    return {
      destinationCountry,
      shipsToDestination: !explicitlyNoMethods,
      shippingVerified: explicitlyNoMethods,
      shippingCost: null,
      shippingCurrency: 'USD',
      freeShippingEligible: false,
      freeShippingCondition: explicitlyNoMethods
        ? `AliExpress returned no shipping methods for ${destinationCountry}.`
        : 'AliExpress did not return a verifiable shipping list.',
      freeShippingMinOrderUsd: null,
      rwandaShippingStatus: explicitlyNoMethods ? 'SHIPPING_UNAVAILABLE' : 'SHIPPING_UNVERIFIED',
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: explicitlyNoMethods ? 'No shipping methods returned' : 'Unverified shipping response',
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
      const costRaw =
        freightObj?.amount ??
        entry.freight_value ??
        entry.freight ??
        entry.shipping_cost ??
        entry.freight_amount;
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
      const minQtyRaw = entry.min_order_quantity ?? entry.min_quantity;
      const minQuantity =
        minQtyRaw !== undefined && minQtyRaw !== null && Number.isFinite(Number(minQtyRaw))
          ? Math.max(1, Math.round(Number(minQtyRaw)))
          : null;
      const restrictions = stripUnsafeText(entry.restrictions ?? entry.delivery_restrictions ?? '', 200) || null;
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
        minQuantity,
        restrictions,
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
    freeShippingMinQuantity: best.minQuantity,
    deliveryRestrictions: best.restrictions,
    rwandaShippingStatus: !verifiedCost
      ? 'SHIPPING_UNVERIFIED'
      : freeEligible
        ? 'FREE_TO_RWANDA'
        : 'PAID_SHIPPING',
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
  apiCallsMade: number;
  rateLimited: boolean;
  retryAfterSeconds: number | null;
  pagination?: {
    pagesFetched: number;
    totalRecordCount: number | null;
    hasMorePages: boolean;
  };
  message: string;
}

export interface AliExpressCategoryNode {
  categoryId: string;
  categoryName: string;
  parentCategoryId: string | null;
}

export interface AliExpressGatewayError extends Error {
  httpStatus?: number | null;
  apiCode?: string | null;
  apiMessage?: string | null;
  rateLimited?: boolean;
  authError?: boolean;
  permissionDenied?: boolean;
  methodUnavailable?: boolean;
}

function redactSecretFromMessage(message: string, secrets: string[]): string {
  let out = message;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out;
}

function classifyAliExpressError(code: string, msg: string, httpStatus: number | null): {
  rateLimited: boolean;
  authError: boolean;
  permissionDenied: boolean;
  methodUnavailable: boolean;
} {
  const lcCode = code.toLowerCase();
  const lcMsg = msg.toLowerCase();
  const rateLimited =
    httpStatus === 429 ||
    lcCode.includes('limit') ||
    lcCode.includes('quota') ||
    lcCode.includes('call-limit') ||
    lcCode === '20003' ||
    lcMsg.includes('rate limit') ||
    lcMsg.includes('quota') ||
    lcMsg.includes('frequency limit') ||
    lcMsg.includes('too many requests');
  const authError =
    httpStatus === 401 ||
    lcCode.includes('invalidappkey') ||
    lcCode.includes('invalidsignature') ||
    lcCode.includes('incompletesignature') ||
    lcCode.includes('signature') ||
    lcCode.includes('invalidtimestamp') ||
    lcCode.includes('appkey') ||
    lcMsg.includes('invalid signature') ||
    lcMsg.includes('incomplete signature') ||
    lcMsg.includes('invalid appkey') ||
    lcMsg.includes('invalid app_key') ||
    lcMsg.includes('invalid timestamp');
  const methodUnavailable =
    httpStatus === 404 ||
    lcCode.includes('invalidmethod') ||
    lcCode.includes('methodnotfound') ||
    lcCode.includes('invalid-method') ||
    lcCode.includes('method-not-found') ||
    lcMsg.includes('invalid method') ||
    lcMsg.includes('method not found') ||
    lcMsg.includes('does not exist') ||
    lcMsg.includes('api not exist') ||
    lcMsg.includes('method unavailable');
  const permissionDenied =
    !authError &&
    !rateLimited &&
    (httpStatus === 403 ||
      lcCode.includes('permission') ||
      lcCode.includes('insufficient') ||
      lcCode.includes('unauthorized') ||
      lcCode.includes('forbidden') ||
      lcCode.includes('apipermission') ||
      lcCode.includes('not_authorized') ||
      lcCode === '403' ||
      lcMsg.includes('permission') ||
      lcMsg.includes('not authorized') ||
      lcMsg.includes('not subscribed') ||
      lcMsg.includes('access denied') ||
      lcMsg.includes('insufficient permissions'));

  return { rateLimited, authError, permissionDenied, methodUnavailable };
}

/**
 * Shared signed caller for AliExpress Open Platform (IOP) gateway with rate-limit,
 * authorization, and method-permission inspection.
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
  httpStatus: number;
}> {
  const fetchFn = input.fetchImpl ?? safeFetchExternal;
  const maxAttempts = Math.min(3, Math.max(1, input.maxAttempts ?? 2));
  let lastError: AliExpressGatewayError | null = null;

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
      const retryErr: AliExpressGatewayError = new Error('AliExpress API rate limit (HTTP 429) reached.');
      retryErr.httpStatus = 429;
      retryErr.rateLimited = true;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
        lastError = retryErr;
        continue;
      }
      throw retryErr;
    }

    if (!resp.ok) {
      const httpErr: AliExpressGatewayError = new Error(
        `AliExpress Open Platform gateway returned HTTP ${resp.status}.`,
      );
      httpErr.httpStatus = resp.status;
      const cls = classifyAliExpressError('', `HTTP ${resp.status}`, resp.status);
      httpErr.authError = cls.authError;
      httpErr.permissionDenied = cls.permissionDenied;
      httpErr.methodUnavailable = cls.methodUnavailable;
      if (resp.status >= 500 && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        lastError = httpErr;
        continue;
      }
      throw httpErr;
    }

    const json = (await resp.json()) as Record<string, unknown>;
    const secretsToRedact = [input.appSecret, input.appKey, allParams.sign];
    if (json.error_response && typeof json.error_response === 'object') {
      const errObj = json.error_response as Record<string, unknown>;
      const code = String(errObj.sub_code || errObj.code || 'unknown');
      const rawMsg = String(errObj.sub_msg || errObj.msg || 'Authorization or parameter error');
      const msg = redactSecretFromMessage(rawMsg, secretsToRedact);
      const apiErr: AliExpressGatewayError = new Error(`AliExpress API error (${code}): ${msg}`);
      const cls = classifyAliExpressError(code, msg, resp.status);
      apiErr.httpStatus = resp.status;
      apiErr.apiCode = code;
      apiErr.apiMessage = msg;
      apiErr.rateLimited = cls.rateLimited;
      apiErr.authError = cls.authError;
      apiErr.permissionDenied = cls.permissionDenied;
      apiErr.methodUnavailable = cls.methodUnavailable;
      throw apiErr;
    }

    // Check official AliExpress Affiliate business-level resp_result.resp_code
    const responseKey = `${input.method.replace(/\./g, '_')}_response`;
    const envObj = json[responseKey] as Record<string, unknown> | undefined;
    const respResult = envObj?.resp_result as Record<string, unknown> | undefined;
    if (respResult && respResult.resp_code !== undefined && respResult.resp_code !== null) {
      const respCodeNum = Number(respResult.resp_code);
      if (Number.isFinite(respCodeNum) && respCodeNum !== 200) {
        const code = String(respResult.resp_code);
        const rawMsg = String(respResult.resp_msg || 'AliExpress Affiliate API returned a non-200 resp_code');
        const msg = redactSecretFromMessage(rawMsg, secretsToRedact);
        const apiErr: AliExpressGatewayError = new Error(`AliExpress API resp_code ${code}: ${msg}`);
        const cls = classifyAliExpressError(code, msg, respCodeNum === 429 ? 429 : respCodeNum === 403 ? 403 : resp.status);
        apiErr.httpStatus = resp.status;
        apiErr.apiCode = code;
        apiErr.apiMessage = msg;
        apiErr.rateLimited = cls.rateLimited;
        apiErr.authError = cls.authError;
        apiErr.permissionDenied = cls.permissionDenied;
        apiErr.methodUnavailable = cls.methodUnavailable;
        throw apiErr;
      }
    }

    return { json, quotaRemaining, httpStatus: resp.status };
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
  httpStatus: number | null;
  apiCode: string | null;
  authError: boolean;
  permissionDenied: boolean;
  message: string;
  methodUnavailable?: boolean;
  rateLimited?: boolean;
}> {
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      categories: [],
      missingEnvVars: creds.missingEnvVars,
      httpStatus: null,
      apiCode: null,
      authError: true,
      permissionDenied: false,
      methodUnavailable: false,
      rateLimited: false,
      message: `Missing AliExpress Affiliate credentials (${creds.missingEnvVars.join(', ')}).`,
    };
  }
  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = process.env[creds.trackingIdEnvVar]?.trim();

  try {
    const { json, httpStatus } = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.category.get',
      methodParams: trackingId ? { app_signature: trackingId } : {},
      appKey,
      appSecret,
      fetchImpl,
      maxAttempts: 1,
    });
    const resp =
      (json.aliexpress_affiliate_category_get_response as Record<string, unknown> | undefined) ?? json;
    const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
    const result =
      (respResult.result as Record<string, unknown> | undefined) ??
      (resp.result as Record<string, unknown> | undefined) ??
      respResult;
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
      httpStatus,
      apiCode: null,
      authError: false,
      permissionDenied: false,
      methodUnavailable: false,
      rateLimited: false,
      message: `Fetched ${categories.length} official AliExpress affiliate category nodes.`,
    };
  } catch (err) {
    const gErr = err as AliExpressGatewayError;
    return {
      ok: false,
      categories: [],
      missingEnvVars: [],
      httpStatus: gErr.httpStatus ?? null,
      apiCode: gErr.apiCode ?? null,
      authError: Boolean(gErr.authError),
      permissionDenied: Boolean(gErr.permissionDenied),
      methodUnavailable: Boolean(gErr.methodUnavailable),
      rateLimited: Boolean(gErr.rateLimited),
      message: err instanceof Error ? err.message : 'Failed to fetch AliExpress categories.',
    };
  }
}

/**
 * Generates official affiliate promotion URLs via `aliexpress.affiliate.link.generate`
 * for source product URLs that did not include a promotion_link in the search payload.
 */
export async function generateAliExpressAffiliateLink(input: {
  sourceUrls: string[];
  trackingId?: string;
  fetchImpl?: typeof safeFetchExternal;
}): Promise<{
  ok: boolean;
  links: Map<string, string>;
  quotaRemaining: number | null;
  apiCallsMade: number;
}> {
  const creds = inspectAliExpressAutonomousCredentials();
  const validSources = input.sourceUrls
    .map((u) => u.trim())
    .filter((u) => Boolean(u) && validateSafeExternalUrl(u, { allowLocalhost: false }).valid);
  if (!creds.allCredentialsConfigured || validSources.length === 0) {
    return { ok: false, links: new Map(), quotaRemaining: null, apiCallsMade: 0 };
  }

  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = (input.trackingId ?? process.env[creds.trackingIdEnvVar]!).trim();

  const { json, quotaRemaining } = await callAliExpressIopGateway({
    method: 'aliexpress.affiliate.link.generate',
    methodParams: {
      promotion_link_type: '0',
      source_values: validSources.slice(0, 50).join(','),
      tracking_id: trackingId,
    },
    appKey,
    appSecret,
    fetchImpl: input.fetchImpl,
  });

  const resp =
    (json.aliexpress_affiliate_link_generate_response as Record<string, unknown> | undefined) ?? json;
  const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
  const result = (respResult.result as Record<string, unknown> | undefined) ?? respResult;
  const promoNode = result.promotion_links as Record<string, unknown> | unknown[] | undefined;
  const rawList: unknown[] = Array.isArray(promoNode)
    ? promoNode
    : Array.isArray((promoNode as Record<string, unknown> | undefined)?.promotion_link)
      ? ((promoNode as Record<string, unknown>).promotion_link as unknown[])
      : [];

  const links = new Map<string, string>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const src = String(rec.source_value ?? '').trim();
    const promo = String(rec.promotion_link ?? '').trim();
    if (src && promo && validateSafeExternalUrl(promo, { allowLocalhost: false }).valid) {
      links.set(src, promo);
    }
  }

  return { ok: links.size > 0, links, quotaRemaining, apiCallsMade: 1 };
}

/**
 * Fetches live product details, prices, availability, and affiliate links for specific IDs
 * via `aliexpress.affiliate.productdetail.get`.
 */
export async function fetchAliExpressProductDetail(input: {
  productIds: string[];
  targetCurrency?: CurrencyCode;
  country?: EastAfricaImportCountry;
  trackingId?: string;
  fetchImpl?: typeof safeFetchExternal;
}): Promise<{
  ok: boolean;
  products: ParsedAliExpressProduct[];
  quotaRemaining: number | null;
  apiCallsMade: number;
  rateLimited: boolean;
  message: string;
}> {
  const creds = inspectAliExpressAutonomousCredentials();
  const ids = input.productIds.map((id) => id.trim()).filter(Boolean).slice(0, 50);
  if (!creds.allCredentialsConfigured || ids.length === 0) {
    return {
      ok: false,
      products: [],
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      message: creds.allCredentialsConfigured
        ? 'No product IDs supplied.'
        : `Missing credentials (${creds.missingEnvVars.join(', ')}).`,
    };
  }

  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = input.trackingId?.trim() || process.env[creds.trackingIdEnvVar]!.trim();

  try {
    const { json, quotaRemaining } = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.productdetail.get',
      methodParams: {
        product_ids: ids.join(','),
        target_currency: input.targetCurrency ?? 'USD',
        target_language: 'EN',
        country: input.country ?? 'RW',
        tracking_id: trackingId,
      },
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
    });
    const products = parseAliExpressProductQueryResponse(json);
    return {
      ok: true,
      products,
      quotaRemaining,
      apiCallsMade: 1,
      rateLimited: false,
      message: `Fetched live detail for ${products.length} AliExpress product(s).`,
    };
  } catch (err) {
    const rateLimited = Boolean((err as Error & { rateLimited?: boolean })?.rateLimited);
    return {
      ok: false,
      products: [],
      quotaRemaining: null,
      apiCallsMade: 1,
      rateLimited,
      message: err instanceof Error ? err.message : 'AliExpress productdetail.get failed.',
    };
  }
}

/** Public, read-only Aurum catalog search. It never writes products into MarketHub. */
export async function searchAliExpressAffiliateProducts(input: {
  keywords?: string;
  categoryId?: string;
  minSalePrice?: number;
  maxSalePrice?: number;
  deliveryDays?: 3 | 5 | 7 | 10;
  sort?: 'LAST_VOLUME_DESC' | 'SALE_PRICE_ASC' | 'SALE_PRICE_DESC';
  page?: number;
  pageSize?: number;
  country?: EastAfricaImportCountry;
  currency?: CurrencyCode;
  fetchImpl?: typeof safeFetchExternal;
}): Promise<{ ok: boolean; products: ParsedAliExpressProduct[]; totalRecordCount: number | null; message: string }> {
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return { ok: false, products: [], totalRecordCount: null, message: 'AliExpress Affiliate API is not configured.' };
  }
  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const params: Record<string, string> = {
    ship_to_country: input.country ?? 'RW',
    target_currency: input.currency ?? 'USD',
    target_language: 'EN',
    tracking_id: 'aurum',
    page_no: String(Math.max(1, Math.min(100, Math.floor(input.page ?? 1)))),
    page_size: String(Math.max(1, Math.min(40, Math.floor(input.pageSize ?? 24)))),
    sort: input.sort ?? 'LAST_VOLUME_DESC',
  };
  if (input.keywords?.trim()) params.keywords = input.keywords.trim().slice(0, 120);
  if (input.categoryId?.trim()) params.category_ids = input.categoryId.trim().slice(0, 80);
  if (Number.isFinite(input.minSalePrice) && (input.minSalePrice ?? 0) >= 0) {
    params.min_sale_price = String(Math.round(input.minSalePrice! * 100));
  }
  if (Number.isFinite(input.maxSalePrice) && (input.maxSalePrice ?? 0) >= 0) {
    params.max_sale_price = String(Math.round(input.maxSalePrice! * 100));
  }
  if (input.deliveryDays) params.delivery_days = String(input.deliveryDays);
  try {
    const response = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.product.query',
      methodParams: params,
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
    });
    const envelope = parseAliExpressProductQueryEnvelope(response.json, Number(params.page_no), Number(params.page_size));
    const products = envelope.products;
    const needsLink = products.filter((product) => !product.hasPromotionLink);
    if (needsLink.length) {
      const generated = await generateAliExpressAffiliateLink({
        sourceUrls: needsLink.map((product) => product.productUrl),
        trackingId: 'aurum',
        fetchImpl: input.fetchImpl,
      });
      for (const product of needsLink) {
        const url = generated.links.get(product.productUrl);
        if (url) { product.affiliateUrl = url; product.hasPromotionLink = true; }
      }
    }
    return {
      ok: true,
      products: products.filter((product) => product.hasPromotionLink && product.affiliateUrl !== product.productUrl),
      totalRecordCount: envelope.totalRecordCount,
      message: 'Live AliExpress affiliate results.',
    };
  } catch {
    return { ok: false, products: [], totalRecordCount: null, message: 'AliExpress product search is temporarily unavailable.' };
  }
}

/**
 * Checks shipping eligibility for a single AliExpress product (and optional SKU variant)
 * to the target destination country via `aliexpress.affiliate.product.shipping.get`.
 * Never assumes free shipping and preserves SHIPPING_UNVERIFIED when the shipping method
 * is unavailable or unauthorized on the publisher's AliExpress API tier.
 */
export async function queryAliExpressProductShipping(input: {
  productId: string;
  targetSalePrice: number;
  destinationCountry?: EastAfricaImportCountry;
  skuId?: string | null;
  taxRate?: number;
  targetCurrency?: CurrencyCode;
  quantity?: number;
  fetchImpl?: typeof safeFetchExternal;
}): Promise<{
  shippingOption: InternationalShippingOption;
  quotaRemaining: number | null;
  apiCallsMade: number;
  rateLimited: boolean;
  methodUnavailable: boolean;
  shippingApiStatus: 'verified' | 'method_unavailable' | 'missing_credentials' | 'error';
  apiErrorCode: string | null;
  errorMessage: string | null;
}> {
  const creds = inspectAliExpressAutonomousCredentials();
  const destinationCountry = input.destinationCountry ?? 'RW';
  const now = new Date().toISOString();
  if (!Number.isFinite(input.targetSalePrice) || input.targetSalePrice <= 0) {
    return {
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency: input.targetCurrency ?? 'USD',
        freeShippingEligible: false,
        freeShippingCondition: 'A valid target sale price is required to verify shipping.',
        freeShippingMinOrderUsd: null,
        rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: 'Unverified (sale price unavailable)',
        isFastDelivery: false,
        lastVerifiedAt: now,
      },
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      methodUnavailable: false,
      shippingApiStatus: 'error' as const,
      apiErrorCode: null,
      errorMessage: 'A valid target sale price is required to verify shipping.',
    };
  }
  if (!creds.allCredentialsConfigured) {
    return {
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency: 'USD',
        freeShippingEligible: false,
        freeShippingCondition: 'AliExpress API credentials missing; Rwanda shipping unverified.',
        freeShippingMinOrderUsd: null,
        rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: 'Unverified (credentials missing)',
        isFastDelivery: false,
        lastVerifiedAt: now,
      },
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      methodUnavailable: false,
      shippingApiStatus: 'missing_credentials',
      apiErrorCode: null,
      errorMessage: 'Credentials missing',
    };
  }

  if (!input.skuId?.trim()) {
    return {
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency: input.targetCurrency ?? 'USD',
        freeShippingEligible: false,
        freeShippingCondition: 'AliExpress requires a product SKU to verify shipping; no SKU was available.',
        freeShippingMinOrderUsd: null,
        rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: 'Unverified (SKU unavailable)',
        isFastDelivery: false,
        lastVerifiedAt: now,
      },
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      methodUnavailable: false,
      shippingApiStatus: 'error' as const,
      apiErrorCode: null,
      errorMessage: 'A product SKU is required to verify shipping.',
    };
  }
  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const params: Record<string, string> = {
    product_id: input.productId,
    target_sale_price: String(input.targetSalePrice),
    ship_to_country: destinationCountry,
    target_currency: input.targetCurrency ?? 'USD',
    target_language: 'EN',
    tax_rate: String(Math.max(0, input.taxRate ?? 0)),
    sku_id: input.skuId.trim(),
  };

  try {
    const shipResp = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.product.shipping.get',
      methodParams: params,
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
      maxAttempts: 1,
    });
    const parsedOption = parseAliExpressShippingResponse(shipResp.json, destinationCountry, now);
    return {
      shippingOption: parsedOption,
      quotaRemaining: shipResp.quotaRemaining,
      apiCallsMade: 1,
      rateLimited: false,
      methodUnavailable: false,
      shippingApiStatus: 'verified',
      apiErrorCode: null,
      errorMessage: null,
    };
  } catch (err) {
    const gErr = err as AliExpressGatewayError;
    const rateLimited = Boolean(gErr?.rateLimited);
    const methodUnavailable = Boolean(gErr?.methodUnavailable || gErr?.permissionDenied);
    const reasonText =
      err instanceof Error
        ? err.message
        : 'Shipping API unavailable or returned an unverified response.';
    return {
      shippingOption: {
        destinationCountry,
        // Preserve unknown destination eligibility so evaluateRwandaShipping keeps SHIPPING_UNVERIFIED instead of SHIPPING_UNAVAILABLE
        shipsToDestination: true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency: 'USD',
        freeShippingEligible: false,
        freeShippingCondition: methodUnavailable
          ? `Shipping API method unavailable (${gErr?.apiCode || gErr?.httpStatus || 'permission'}); Rwanda shipping unverified.`
          : 'Supplier shipping API response unverified; never claim free shipping.',
        freeShippingMinOrderUsd: null,
        rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: methodUnavailable
          ? 'Shipping API unavailable (Unverified)'
          : 'Unverified shipping response',
        isFastDelivery: false,
        lastVerifiedAt: now,
      },
      quotaRemaining: null,
      apiCallsMade: 1,
      rateLimited,
      methodUnavailable,
      shippingApiStatus: methodUnavailable ? 'method_unavailable' : 'error',
      apiErrorCode: gErr?.apiCode ?? null,
      errorMessage: reasonText,
    };
  }
}

/**
 * Verifies an external product URL or image asset via SSRF-safe HTTP HEAD/GET probe.
 */
export async function verifyExternalAssetReachable(
  rawUrl: string,
  fetchImpl?: typeof safeFetchExternal,
): Promise<{ reachable: boolean; status: number | null; reason: string }> {
  const urlCheck = validateSafeExternalUrl(rawUrl, { allowLocalhost: false });
  if (!urlCheck.valid) {
    return { reachable: false, status: null, reason: urlCheck.reason || 'Unsafe external URL' };
  }
  const fetchFn = fetchImpl ?? safeFetchExternal;
  try {
    const res = await fetchFn(rawUrl, { method: 'HEAD', timeoutMs: 5000 }, { allowLocalhost: false, maxRedirects: 2 });
    if (res.ok) {
      return { reachable: true, status: res.status, reason: 'OK' };
    }
    if (res.status === 404 || res.status === 410) {
      return { reachable: false, status: res.status, reason: `HTTP ${res.status}` };
    }
    // Some CDNs block HEAD (403/405); keep treat non-404/410 as inconclusive rather than dead
    return { reachable: true, status: res.status, reason: `HTTP ${res.status}` };
  } catch (err) {
    return {
      reachable: false,
      status: null,
      reason: err instanceof Error ? err.message : 'Network check failed',
    };
  }
}

/**
 * Category-scoped autonomous discovery using official AliExpress Affiliate APIs:
 * `aliexpress.affiliate.product.query` (category_ids + ship_to_country=RW) +
 * `aliexpress.affiliate.link.generate` (when promotion_link absent) +
 * `aliexpress.affiliate.product.shipping.get` (per product & variant destination check for RW).
 * Never scrapes HTML, never bypasses protections, never invents endpoints.
 */
export async function discoverAliExpressProductsForCategory(input: {
  aliexpressCategoryId: string;
  keywords?: string;
  destinationCountry?: EastAfricaImportCountry;
  pageNo?: number;
  pageSize?: number;
  maxPages?: number;
  maxProducts?: number;
  minSupplierPriceUsd?: number | null;
  maxSupplierPriceUsd?: number | null;
  remainingApiBudget?: number;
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
      apiCallsMade: 0,
      rateLimited: false,
      retryAfterSeconds: null,
      message: `AliExpress Official Affiliate API credentials are not configured (${creds.missingEnvVars.join(', ')}). Apply at ${ALIEXPRESS_PORTAL_URL} and ${ALIEXPRESS_OPEN_PLATFORM_URL}. Autonomous discovery halted without fabricating data.`,
    };
  }

  if (input.remainingApiBudget !== undefined && input.remainingApiBudget <= 0) {
    return {
      ok: false,
      status: 'rate_limited',
      missingEnvVars: [],
      candidates: [],
      quotaRemaining: 0,
      apiCallsMade: 0,
      rateLimited: true,
      retryAfterSeconds: 3600,
      message: 'Daily AliExpress API request quota reached; halting further API calls cleanly.',
    };
  }

  const destinationCountry = input.destinationCountry ?? 'RW';
  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = process.env[creds.trackingIdEnvVar]!.trim();

  const startPage = Math.max(1, input.pageNo ?? 1);
  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 20));
  const maxProducts = Math.max(1, input.maxProducts ?? pageSize);
  const maxPages = Math.min(10, Math.max(1, input.maxPages ?? Math.ceil(maxProducts / pageSize)));

  let quotaRemaining: number | null = null;
  let apiCallsMade = 0;
  let pagesFetched = 0;
  let totalRecordCount: number | null = null;
  let hasMorePages = false;
  const seenIds = new Set<string>();
  const parsedProducts: ParsedAliExpressProduct[] = [];

  try {
    for (let pageOffset = 0; pageOffset < maxPages; pageOffset++) {
      if (parsedProducts.length >= maxProducts) break;
      if (input.remainingApiBudget !== undefined && apiCallsMade >= input.remainingApiBudget) break;

      const currentPage = startPage + pageOffset;
      const queryParams: Record<string, string> = {
        category_ids: input.aliexpressCategoryId,
        ship_to_country: destinationCountry,
        target_currency: 'USD',
        target_language: 'EN',
        tracking_id: trackingId,
        sort: 'LAST_VOLUME_DESC',
        page_no: String(currentPage),
        page_size: String(pageSize),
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

      const queryResp = await callAliExpressIopGateway({
        method: 'aliexpress.affiliate.product.query',
        methodParams: queryParams,
        appKey,
        appSecret,
        fetchImpl: input.fetchImpl,
      });
      apiCallsMade += 1;
      pagesFetched += 1;
      if (queryResp.quotaRemaining !== null) quotaRemaining = queryResp.quotaRemaining;

      const envelope = parseAliExpressProductQueryEnvelope(queryResp.json, currentPage, pageSize);
      if (envelope.totalRecordCount !== null) totalRecordCount = envelope.totalRecordCount;
      hasMorePages = envelope.hasMorePages;

      let addedOnPage = 0;
      for (const product of envelope.products) {
        if (seenIds.has(product.externalProductId)) continue;
        seenIds.add(product.externalProductId);
        parsedProducts.push(product);
        addedOnPage += 1;
        if (parsedProducts.length >= maxProducts) break;
      }

      if (!envelope.hasMorePages || addedOnPage === 0) break;
    }

    // Attempt batch affiliate link generation for products missing a promotion_link
    const urlsNeedingLinks = parsedProducts
      .filter((p) => !p.hasPromotionLink)
      .map((p) => p.productUrl);
    if (
      urlsNeedingLinks.length > 0 &&
      (input.remainingApiBudget === undefined || apiCallsMade < input.remainingApiBudget)
    ) {
      try {
        const gen = await generateAliExpressAffiliateLink({
          sourceUrls: urlsNeedingLinks,
          trackingId,
          fetchImpl: input.fetchImpl,
        });
        apiCallsMade += gen.apiCallsMade;
        if (gen.quotaRemaining !== null) quotaRemaining = gen.quotaRemaining;
        for (const p of parsedProducts) {
          const generatedUrl = gen.links.get(p.productUrl);
          if (generatedUrl) {
            p.affiliateUrl = generatedUrl;
            p.hasPromotionLink = true;
          }
        }
      } catch {
        // Optional link enrichment fallback: keep validated productUrl as affiliateUrl
      }
    }

    const candidates: AliExpressDiscoveredCandidate[] = [];
    const now = new Date().toISOString();
    let shippingMethodUnavailableNote: string | null = null;

    for (const product of parsedProducts) {
      if (input.remainingApiBudget !== undefined && apiCallsMade >= input.remainingApiBudget) {
        break;
      }

      let shippingOption: InternationalShippingOption;
      let verificationSource: RwandaShippingEvidence['verificationSource'] = 'aliexpress_shipping_api';

      if (shippingMethodUnavailableNote) {
        verificationSource = 'aliexpress_product_api';
        shippingOption = {
          destinationCountry,
          shipsToDestination: true,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: shippingMethodUnavailableNote,
          freeShippingMinOrderUsd: null,
          rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: 'Shipping API unavailable (Unverified)',
          isFastDelivery: false,
          lastVerifiedAt: now,
        };
      } else {
        const primarySku = product.variants.find((v) => v.available !== false && v.sku)?.sku ?? product.sku ?? null;
        const shipRes = await queryAliExpressProductShipping({
          productId: product.externalProductId,
          targetSalePrice: product.originalPrice,
          destinationCountry,
          skuId: primarySku,
          targetCurrency: 'USD',
          quantity: 1,
          fetchImpl: input.fetchImpl,
        });
        apiCallsMade += shipRes.apiCallsMade;
        if (shipRes.quotaRemaining !== null) {
          quotaRemaining = shipRes.quotaRemaining;
        }
        if (shipRes.rateLimited) {
          const rateErr = new Error('AliExpress API rate limit (HTTP 429) reached.');
          (rateErr as Error & { rateLimited?: boolean }).rateLimited = true;
          throw rateErr;
        }
        shippingOption = shipRes.shippingOption;
        if (shipRes.methodUnavailable) {
          verificationSource = 'aliexpress_product_api';
          const isSkuSpecific = Boolean(shipRes.apiErrorCode?.toLowerCase().includes('sku'));
          if (!isSkuSpecific) {
            shippingMethodUnavailableNote =
              shippingOption.freeShippingCondition ||
              `aliexpress.affiliate.product.shipping.get unavailable (${shipRes.apiErrorCode || 'permission/unavailable'}); shipping unverified.`;
          }
        }
      }

      const hasAvailableVariant = product.variants.length === 0 || product.variants.some((v) => v.available !== false);
      const shippingEvidence = buildRwandaShippingEvidence({
        option: shippingOption,
        minOrderAmountUsd: shippingOption.freeShippingMinOrderUsd,
        minQuantity: shippingOption.freeShippingMinQuantity ?? null,
        variantEligible: shippingOption.shippingVerified
          ? shippingOption.shipsToDestination && hasAvailableVariant
          : hasAvailableVariant,
        restrictions: shippingOption.deliveryRestrictions ?? null,
        verificationSource,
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
      apiCallsMade,
      rateLimited: false,
      retryAfterSeconds: null,
      pagination: {
        pagesFetched,
        totalRecordCount,
        hasMorePages,
      },
      message: shippingMethodUnavailableNote
        ? `Discovered ${candidates.length} candidate(s) across ${pagesFetched} page(s) in category ${input.aliexpressCategoryId}; shipping endpoint unavailable (${shippingMethodUnavailableNote}) so items remain SHIPPING_UNVERIFIED.`
        : `Discovered ${candidates.length} candidate(s) across ${pagesFetched} page(s) in category ${input.aliexpressCategoryId} for ${destinationCountry}.`,
    };
  } catch (err) {
    const isRateLimited = Boolean((err as Error & { rateLimited?: boolean })?.rateLimited);
    return {
      ok: false,
      status: isRateLimited ? 'rate_limited' : 'failed',
      missingEnvVars: [],
      candidates: [],
      quotaRemaining,
      apiCallsMade,
      rateLimited: isRateLimited,
      retryAfterSeconds: isRateLimited ? 120 : null,
      pagination: {
        pagesFetched,
        totalRecordCount,
        hasMorePages,
      },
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
      const shipRes = await queryAliExpressProductShipping({
        productId: p.externalProductId,
        targetSalePrice: p.originalPrice,
        destinationCountry: input.destinationCountry,
        skuId: p.variants.find((v) => v.available !== false && v.sku)?.sku ?? p.sku ?? null,
        targetCurrency: 'USD',
        quantity: 1,
      });
      const shippingOption = shipRes.shippingOption;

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

/**
 * Performs a real authenticated connection check against the AliExpress Open Platform IOP gateway
 * (`aliexpress.affiliate.category.get`, `aliexpress.affiliate.product.query`, and optionally
 * `aliexpress.affiliate.product.shipping.get` when a live product ID is returned).
 * Never simulates API authorization or invents free shipping if shipping endpoints are unavailable.
 */
export async function testAliExpressGatewayConnection(input: {
  destinationCountry: EastAfricaImportCountry;
  fetchImpl?: typeof safeFetchExternal;
}): Promise<AliExpressConnectionDiagnostic> {
  const isLiveVerification = input.fetchImpl === undefined;
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      passed: false,
      authorized: false,
      credentialsConfigured: false,
      isLiveVerification,
      diagnosticState: 'missing_credentials',
      productQueryVerified: false,
      affiliateLinkVerified: false,
      rwandaShippingVerified: false,
      rateLimited: false,
      sampleProductId: null,
      sampleShippingStatus: null,
      productsPublishedDuringTest: 0,
      missingEnvVars: creds.missingEnvVars,
      responseStatus: null,
      supportedMethods: [],
      unavailableMethods: [],
      missingPermissions: [...creds.missingEnvVars],
      methodChecks: ALIEXPRESS_OFFICIAL_METHODS.map((m) => ({
        method: m,
        required: m === 'aliexpress.affiliate.product.query' || m === 'aliexpress.affiliate.category.get',
        supported: false,
        status: 'not_probed',
        httpStatus: null,
        apiCode: null,
        message: `Not probed — missing server env var(s): ${creds.missingEnvVars.join(', ')}.`,
      })),
      message: `AliExpress Affiliate API credentials missing (${creds.missingEnvVars.join(', ')}). Live API test aborted without simulation.`,
    };
  }

  const appKey = process.env[creds.appKeyEnvVar]!.trim();
  const appSecret = process.env[creds.appSecretEnvVar]!.trim();
  const trackingId = process.env[creds.trackingIdEnvVar]!.trim();

  const methodChecks: AliExpressMethodProbe[] = [];
  const supportedMethods: string[] = [];
  const unavailableMethods: AliExpressConnectionDiagnostic['unavailableMethods'] = [];
  const missingPermissions: string[] = [];
  let authorized = false;
  let rateLimited = false;
  let authFailed = false;
  let lastResponseStatus: number | null = null;
  let sampleProduct: ParsedAliExpressProduct | null = null;
  let affiliateLinkVerified = false;
  let rwandaShippingVerified = false;
  let sampleShippingStatus: AliExpressConnectionDiagnostic['sampleShippingStatus'] = null;

  const probeStatusFromError = (gErr: AliExpressGatewayError): AliExpressMethodProbe['status'] => {
    if (gErr.authError) return 'auth_failed';
    if (gErr.rateLimited) return 'rate_limited';
    if (gErr.methodUnavailable) return 'unavailable';
    if (gErr.permissionDenied) return 'permission_denied';
    return 'error';
  };

  // 1. Probe aliexpress.affiliate.category.get (validates app_key & HMAC-SHA256 signature)
  const catCheck = await fetchAliExpressAffiliateCategories(input.fetchImpl);
  lastResponseStatus = catCheck.httpStatus ?? lastResponseStatus;
  if (catCheck.ok) {
    authorized = true;
    supportedMethods.push('aliexpress.affiliate.category.get');
    methodChecks.push({
      method: 'aliexpress.affiliate.category.get',
      required: true,
      supported: true,
      status: 'supported',
      httpStatus: catCheck.httpStatus,
      apiCode: null,
      message: `Returned ${catCheck.categories.length} category node(s).`,
    });
  } else {
    const status: AliExpressMethodProbe['status'] = catCheck.authError
      ? 'auth_failed'
      : catCheck.rateLimited
        ? 'rate_limited'
        : catCheck.methodUnavailable
          ? 'unavailable'
          : catCheck.permissionDenied
            ? 'permission_denied'
            : 'error';
    if (catCheck.authError) {
      authFailed = true;
      missingPermissions.push('api_authorization (check ALIEXPRESS_APP_KEY / ALIEXPRESS_APP_SECRET)');
    } else if (catCheck.rateLimited) {
      rateLimited = true;
      authorized = true;
    } else if (catCheck.methodUnavailable || catCheck.permissionDenied) {
      authorized = true;
      unavailableMethods.push({
        method: 'aliexpress.affiliate.category.get',
        code: catCheck.apiCode,
        httpStatus: catCheck.httpStatus,
        message: catCheck.message,
      });
      if (catCheck.permissionDenied) {
        missingPermissions.push('aliexpress.affiliate.category.get');
      }
    }
    methodChecks.push({
      method: 'aliexpress.affiliate.category.get',
      required: true,
      supported: false,
      status,
      httpStatus: catCheck.httpStatus,
      apiCode: catCheck.apiCode,
      message: catCheck.message,
    });
  }

  // 2. Probe aliexpress.affiliate.product.query (core catalog search endpoint)
  try {
    const queryResp = await callAliExpressIopGateway({
      method: 'aliexpress.affiliate.product.query',
      methodParams: {
        keywords: 'usb charger',
        ship_to_country: input.destinationCountry,
        target_currency: 'USD',
        target_language: 'EN',
        tracking_id: trackingId,
        page_no: '1',
        page_size: '1',
      },
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
      maxAttempts: 1,
    });
    lastResponseStatus = queryResp.httpStatus;
    authorized = true;
    const parsed = parseAliExpressProductQueryResponse(queryResp.json);
    sampleProduct = parsed[0] ?? null;
    supportedMethods.push('aliexpress.affiliate.product.query');
    methodChecks.push({
      method: 'aliexpress.affiliate.product.query',
      required: true,
      supported: true,
      status: 'supported',
      httpStatus: queryResp.httpStatus,
      apiCode: null,
      message: `Search endpoint responded HTTP ${queryResp.httpStatus} (${parsed.length} product sample returned; not published).`,
    });
  } catch (err) {
    const gErr = err as AliExpressGatewayError;
    lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
    const status = probeStatusFromError(gErr);
    if (gErr.authError) {
      authFailed = true;
      authorized = false;
      if (!missingPermissions.some((p) => p.startsWith('api_authorization'))) {
        missingPermissions.push('api_authorization');
      }
    } else if (gErr.rateLimited) {
      rateLimited = true;
    } else if (gErr.permissionDenied || gErr.methodUnavailable) {
      authorized = true;
      unavailableMethods.push({
        method: 'aliexpress.affiliate.product.query',
        code: gErr.apiCode ?? null,
        httpStatus: gErr.httpStatus ?? null,
        message: gErr.message,
      });
      if (gErr.permissionDenied) {
        missingPermissions.push('aliexpress.affiliate.product.query');
      }
    }
    methodChecks.push({
      method: 'aliexpress.affiliate.product.query',
      required: true,
      supported: false,
      status,
      httpStatus: gErr.httpStatus ?? null,
      apiCode: gErr.apiCode ?? null,
      message: err instanceof Error ? err.message : 'product.query check failed.',
    });
  }

  // 3. Probe aliexpress.affiliate.productdetail.get (read-only detail lookup)
  if (sampleProduct && !rateLimited && !authFailed) {
    try {
      const detailResp = await callAliExpressIopGateway({
        method: 'aliexpress.affiliate.productdetail.get',
        methodParams: {
          product_ids: sampleProduct.externalProductId,
          target_currency: 'USD',
          target_language: 'EN',
          country: input.destinationCountry,
          tracking_id: trackingId,
        },
        appKey,
        appSecret,
        fetchImpl: input.fetchImpl,
        maxAttempts: 1,
      });
      lastResponseStatus = detailResp.httpStatus;
      const detailParsed = parseAliExpressProductQueryResponse(detailResp.json);
      supportedMethods.push('aliexpress.affiliate.productdetail.get');
      methodChecks.push({
        method: 'aliexpress.affiliate.productdetail.get',
        required: false,
        supported: true,
        status: 'supported',
        httpStatus: detailResp.httpStatus,
        apiCode: null,
        message: `Detail endpoint responded HTTP ${detailResp.httpStatus} (${detailParsed.length} item returned; not published).`,
      });
    } catch (err) {
      const gErr = err as AliExpressGatewayError;
      lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
      const status = probeStatusFromError(gErr);
      if (gErr.rateLimited) rateLimited = true;
      if (gErr.permissionDenied || gErr.methodUnavailable) {
        unavailableMethods.push({
          method: 'aliexpress.affiliate.productdetail.get',
          code: gErr.apiCode ?? null,
          httpStatus: gErr.httpStatus ?? null,
          message: gErr.message,
        });
        if (gErr.permissionDenied) missingPermissions.push('aliexpress.affiliate.productdetail.get');
      }
      methodChecks.push({
        method: 'aliexpress.affiliate.productdetail.get',
        required: false,
        supported: false,
        status,
        httpStatus: gErr.httpStatus ?? null,
        apiCode: gErr.apiCode ?? null,
        message: err instanceof Error ? err.message : 'productdetail.get check failed.',
      });
    }
  } else {
    methodChecks.push({
      method: 'aliexpress.affiliate.productdetail.get',
      required: false,
      supported: false,
      status: 'not_probed',
      httpStatus: null,
      apiCode: null,
      message: authFailed
        ? 'Not probed (authentication failed).'
        : rateLimited
          ? 'Not probed (rate limit reached).'
          : 'Not probed (product.query returned no sample product ID).',
    });
  }

  // 4. Probe aliexpress.affiliate.link.generate (affiliate tracking URL verification)
  if (sampleProduct && !rateLimited && !authFailed) {
    try {
      const linkRes = await generateAliExpressAffiliateLink({
        sourceUrls: [sampleProduct.productUrl],
        trackingId,
        fetchImpl: input.fetchImpl,
      });
      if (linkRes.ok && linkRes.links.get(sampleProduct.productUrl)) {
        affiliateLinkVerified = true;
        supportedMethods.push('aliexpress.affiliate.link.generate');
        methodChecks.push({
          method: 'aliexpress.affiliate.link.generate',
          required: false,
          supported: true,
          status: 'supported',
          httpStatus: 200,
          apiCode: null,
          message: 'Affiliate tracking link generated and URL-validated cleanly.',
        });
      } else {
        methodChecks.push({
          method: 'aliexpress.affiliate.link.generate',
          required: false,
          supported: false,
          status: 'error',
          httpStatus: 200,
          apiCode: null,
          message: 'link.generate responded without returning a promotion_link for the sample product URL.',
        });
      }
    } catch (err) {
      const gErr = err as AliExpressGatewayError;
      lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
      const status = probeStatusFromError(gErr);
      if (gErr.rateLimited) rateLimited = true;
      if (gErr.permissionDenied || gErr.methodUnavailable) {
        unavailableMethods.push({
          method: 'aliexpress.affiliate.link.generate',
          code: gErr.apiCode ?? null,
          httpStatus: gErr.httpStatus ?? null,
          message: gErr.message,
        });
        if (gErr.permissionDenied) missingPermissions.push('aliexpress.affiliate.link.generate');
      }
      methodChecks.push({
        method: 'aliexpress.affiliate.link.generate',
        required: false,
        supported: false,
        status,
        httpStatus: gErr.httpStatus ?? null,
        apiCode: gErr.apiCode ?? null,
        message: err instanceof Error ? err.message : 'link.generate check failed.',
      });
    }
  } else {
    methodChecks.push({
      method: 'aliexpress.affiliate.link.generate',
      required: false,
      supported: false,
      status: 'not_probed',
      httpStatus: null,
      apiCode: null,
      message: authFailed
        ? 'Not probed (authentication failed).'
        : rateLimited
          ? 'Not probed (rate limit reached).'
          : 'Not probed (product.query returned no sample product URL).',
    });
  }

  // 5. Probe optional aliexpress.affiliate.product.shipping.get if product.query returned a sample item
  if (sampleProduct && !rateLimited && !authFailed) {
    const primarySku = sampleProduct.variants.find((v) => v.available !== false && v.sku)?.sku ?? sampleProduct.sku ?? null;
    try {
      const shipResp = await callAliExpressIopGateway({
        method: 'aliexpress.affiliate.product.shipping.get',
        methodParams: {
          product_id: sampleProduct.externalProductId,
          target_sale_price: String(sampleProduct.originalPrice),
          ship_to_country: input.destinationCountry,
          target_currency: 'USD',
          target_language: 'EN',
          quantity: '1',
          ...(primarySku ? { sku_id: primarySku } : {}),
        },
        appKey,
        appSecret,
        fetchImpl: input.fetchImpl,
        maxAttempts: 1,
      });
      lastResponseStatus = shipResp.httpStatus;
      const parsedShip = parseAliExpressShippingResponse(shipResp.json, input.destinationCountry);
      rwandaShippingVerified = parsedShip.shippingVerified;
      sampleShippingStatus =
        parsedShip.rwandaShippingStatus ??
        (parsedShip.shippingVerified
          ? !parsedShip.shipsToDestination
            ? 'SHIPPING_UNAVAILABLE'
            : parsedShip.freeShippingEligible
              ? 'FREE_TO_RWANDA'
              : 'PAID_SHIPPING'
          : 'SHIPPING_UNVERIFIED');
      if (parsedShip.shippingVerified) {
        supportedMethods.push('aliexpress.affiliate.product.shipping.get');
      }
      methodChecks.push({
        method: 'aliexpress.affiliate.product.shipping.get',
        required: false,
        supported: parsedShip.shippingVerified,
        status: parsedShip.shippingVerified ? 'supported' : 'error',
        httpStatus: shipResp.httpStatus,
        apiCode: null,
        message: parsedShip.shippingVerified
          ? `Shipping verified for ${input.destinationCountry}: status=${sampleShippingStatus} (${parsedShip.carrierOrMethod}).`
          : `Shipping endpoint responded HTTP ${shipResp.httpStatus}, but cost/eligibility could not be verified for ${input.destinationCountry} (SHIPPING_UNVERIFIED).`,
      });
    } catch (err) {
      const gErr = err as AliExpressGatewayError;
      lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
      const status = probeStatusFromError(gErr);
      if (gErr.rateLimited) rateLimited = true;
      sampleShippingStatus = 'SHIPPING_UNVERIFIED';
      if (gErr.permissionDenied || gErr.methodUnavailable) {
        unavailableMethods.push({
          method: 'aliexpress.affiliate.product.shipping.get',
          code: gErr.apiCode ?? null,
          httpStatus: gErr.httpStatus ?? null,
          message: err instanceof Error ? err.message : 'Shipping endpoint unavailable.',
        });
        if (gErr.permissionDenied) missingPermissions.push('aliexpress.affiliate.product.shipping.get');
      }
      methodChecks.push({
        method: 'aliexpress.affiliate.product.shipping.get',
        required: false,
        supported: false,
        status,
        httpStatus: gErr.httpStatus ?? null,
        apiCode: gErr.apiCode ?? null,
        message:
          err instanceof Error
            ? `${err.message} (Items preserve SHIPPING_UNVERIFIED without inventing free shipping.)`
            : 'Shipping endpoint unavailable.',
      });
    }
  } else {
    sampleShippingStatus = 'SHIPPING_UNVERIFIED';
    methodChecks.push({
      method: 'aliexpress.affiliate.product.shipping.get',
      required: false,
      supported: false,
      status: 'not_probed',
      httpStatus: null,
      apiCode: null,
      message: authFailed
        ? 'Not probed (authentication failed).'
        : rateLimited
          ? 'Not probed (rate limit reached).'
          : 'Not probed (product.query returned no sample product ID; unverified shipping preserves SHIPPING_UNVERIFIED).',
    });
  }

  const productQueryVerified = supportedMethods.includes('aliexpress.affiliate.product.query');
  const passed = authorized && productQueryVerified && !authFailed;
  const hasPermissionGap = methodChecks.some((m) => m.status === 'permission_denied');
  const hasUnavailableGap = methodChecks.some((m) => m.status === 'unavailable');

  let diagnosticState: NonNullable<AliExpressConnectionDiagnostic['diagnosticState']>;
  if (authFailed || !authorized) {
    diagnosticState = 'auth_failed';
  } else if (rateLimited && !productQueryVerified) {
    diagnosticState = 'rate_limited';
  } else if (!productQueryVerified && hasPermissionGap) {
    diagnosticState = 'permission_denied';
  } else if (!productQueryVerified && hasUnavailableGap) {
    diagnosticState = 'method_unavailable';
  } else if (!productQueryVerified) {
    diagnosticState = 'error';
  } else if (unavailableMethods.length > 0 || rateLimited || !rwandaShippingVerified || !affiliateLinkVerified) {
    diagnosticState = 'partial';
  } else {
    diagnosticState = 'verified';
  }

  const modeLabel = isLiveVerification ? 'LIVE API' : 'MOCKED TRANSPORT';
  const message =
    diagnosticState === 'auth_failed'
      ? `[${modeLabel}] AliExpress API authorization failed (HTTP ${lastResponseStatus ?? 'error'}). Verify ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET.`
      : diagnosticState === 'rate_limited'
        ? `[${modeLabel}] AliExpress API rate limit exceeded. Pause requests and retry after quota resets.`
        : diagnosticState === 'permission_denied'
          ? `[${modeLabel}] Authenticated, but missing API permission for required method(s): ${missingPermissions.join(', ')}.`
          : diagnosticState === 'method_unavailable'
            ? `[${modeLabel}] Authenticated, but required method aliexpress.affiliate.product.query is unavailable on this gateway/tier.`
            : diagnosticState === 'partial'
              ? `[${modeLabel}] Product query verified; supported=[${supportedMethods.join(', ')}]; unavailable/unverified=[${methodChecks.filter((m) => !m.supported && m.status !== 'not_probed').map((m) => `${m.method}:${m.status}`).join(', ')}] (SHIPPING_UNVERIFIED preserved; 0 products published).`
              : diagnosticState === 'verified'
                ? `[${modeLabel}] All 5 AliExpress Affiliate API methods verified for ${input.destinationCountry} (0 products published).`
                : `[${modeLabel}] AliExpress connection check encountered an error (HTTP ${lastResponseStatus ?? 'error'}).`;

  return {
    passed,
    authorized,
    credentialsConfigured: true,
    isLiveVerification,
    diagnosticState,
    productQueryVerified,
    affiliateLinkVerified,
    rwandaShippingVerified,
    rateLimited,
    sampleProductId: sampleProduct?.externalProductId ?? null,
    sampleShippingStatus,
    productsPublishedDuringTest: 0,
    missingEnvVars: [],
    responseStatus: lastResponseStatus,
    supportedMethods,
    unavailableMethods,
    missingPermissions,
    methodChecks,
    message,
  };
}


