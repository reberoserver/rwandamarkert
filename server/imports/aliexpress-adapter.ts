import crypto from 'node:crypto';
import type {
  CurrencyCode,
  EastAfricaImportCountry,
  InternationalImportProduct,
  InternationalShippingOption,
  InternationalSupplier,
  InternationalSupplierCredentialStatus,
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

export interface ParsedAliExpressProduct {
  externalProductId: string;
  title: string;
  description: string;
  imageUrl: string;
  originalPrice: number;
  originalCurrency: CurrencyCode;
  productUrl: string;
  affiliateUrl: string;
  rating: number | null;
  orderVolume: number | null;
  categoryNameHint: string;
}

/**
 * Parses official AliExpress `aliexpress.affiliate.product.query` JSON responses.
 * Validates all external product/affiliate/image URLs before returning.
 */
export function parseAliExpressProductQueryResponse(rawJson: unknown): ParsedAliExpressProduct[] {
  if (!rawJson || typeof rawJson !== 'object') return [];
  const root = rawJson as Record<string, unknown>;
  const resp =
    (root.aliexpress_affiliate_product_query_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_hotproduct_query_response as Record<string, unknown> | undefined) ??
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
    const title = String(item.product_title ?? '').trim();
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
    const ratingVal = Number(item.evaluate_rate ? String(item.evaluate_rate).replace('%', '') : NaN);
    const rating =
      Number.isFinite(ratingVal) && ratingVal > 0
        ? Math.min(5, Math.round((ratingVal > 5 ? (ratingVal / 100) * 5 : ratingVal) * 10) / 10)
        : null;
    const volumeVal = Number(item.lastest_volume ?? item.sale_count ?? NaN);

    parsed.push({
      externalProductId,
      title,
      description: String(item.product_description ?? item.second_level_category_name ?? title).slice(0, 500),
      imageUrl: safeImage,
      originalPrice: price,
      originalCurrency: (/^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : 'USD') as CurrencyCode,
      productUrl,
      affiliateUrl,
      rating,
      orderVolume: Number.isFinite(volumeVal) && volumeVal >= 0 ? Math.round(volumeVal) : null,
      categoryNameHint: String(item.first_level_category_name ?? item.second_level_category_name ?? 'Electronics'),
    });
  }

  return parsed;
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
      const delivery = parseDeliveryWindowDays(
        entry.estimated_delivery ?? entry.delivery_days ?? entry.estimated_delivery_time,
      );
      const carrier = String(
        entry.service_name ?? entry.shipping_method ?? entry.company ?? 'AliExpress Standard Shipping',
      ).trim();

      return {
        cost,
        currency: (/^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : 'USD') as CurrencyCode,
        freeFlag,
        delivery,
        carrier,
      };
    })
    .sort((a, b) => (a.cost ?? Number.MAX_SAFE_INTEGER) - (b.cost ?? Number.MAX_SAFE_INTEGER));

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
    freeShippingCondition: freeEligible ? 'Verified free shipping for destination via AliExpress API' : null,
    freeShippingMinOrderUsd: null,
    estimatedDeliveryMinDays: best.delivery.min,
    estimatedDeliveryMaxDays: best.delivery.max,
    carrierOrMethod: best.carrier,
    isFastDelivery: isFast,
    lastVerifiedAt: now,
  };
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

  const callIopMethod = async (method: string, methodParams: Record<string, string>) => {
    const allParams: Record<string, string> = {
      app_key: appKey,
      format: 'json',
      method,
      sign_method: 'sha256',
      timestamp: String(Date.now()),
      v: '2.0',
      ...methodParams,
    };
    allParams.sign = signAliExpressIopRequest(allParams, appSecret);

    const body = new URLSearchParams(allParams).toString();
    const resp = await safeFetchExternal(
      ALIEXPRESS_OFFICIAL_GATEWAY,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
          Accept: 'application/json',
        },
        body,
        timeoutMs: 9000,
      },
      { allowLocalhost: false, maxRedirects: 1 },
    );

    if (!resp.ok) {
      throw new Error(`AliExpress Open Platform gateway returned HTTP ${resp.status}.`);
    }
    const json = (await resp.json()) as Record<string, unknown>;
    if (json.error_response && typeof json.error_response === 'object') {
      const errObj = json.error_response as Record<string, unknown>;
      throw new Error(
        `AliExpress API error (${String(errObj.code ?? 'unknown')}): ${String(errObj.msg ?? 'Authorization or parameter error')}`,
      );
    }
    return json;
  };

  try {
    const queryJson = await callIopMethod('aliexpress.affiliate.product.query', {
      keywords: input.keywords || 'electronics',
      ship_to_country: input.destinationCountry,
      target_currency: 'USD',
      target_language: 'EN',
      tracking_id: trackingId,
      page_no: '1',
      page_size: String(Math.min(20, Math.max(1, input.maxProducts ?? 10))),
    });

    const parsedProducts = parseAliExpressProductQueryResponse(queryJson);
    const now = new Date().toISOString();
    const imported: InternationalImportProduct[] = [];

    for (const p of parsedProducts) {
      let shippingOption: InternationalShippingOption;
      try {
        const shipJson = await callIopMethod('aliexpress.affiliate.product.shipping.get', {
          product_id: p.externalProductId,
          ship_to_country: input.destinationCountry,
          target_currency: 'USD',
          quantity: '1',
        });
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
        availability: 'in_stock',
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
