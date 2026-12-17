import type {
  AvailabilityStatus,
  CurrencyCode,
  EastAfricaImportCountry,
  InternationalSupplier,
  SweepJobLogEntry,
  SweepSourcePlatform,
  SweepSourceType,
  SweepVariantOption,
} from '../../shared/types.ts';
import {
  resolveAndValidateExternalUrl,
  safeFetchExternal,
  validateSafeExternalUrl,
} from '../domain.ts';
import { computeBackoffMs } from '../scanner.ts';
import {
  ALIEXPRESS_OFFICIAL_GATEWAY,
  ALIEXPRESS_OPEN_PLATFORM_URL,
  ALIEXPRESS_PORTAL_URL,
  inspectSupplierCredentials,
  parseAliExpressShippingResponse,
  signAliExpressIopRequest,
} from './aliexpress-adapter.ts';

const MAX_FEED_BYTES = 2 * 1024 * 1024; // 2 MB cap per external feed fetch
const DEFAULT_REQUEST_TIMEOUT_MS = 9000;

export type SweepHttpTransport = (
  url: string,
  init: RequestInit & { timeoutMs?: number },
) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}>;

export interface DetectedSweepSource {
  rawUrl: string;
  normalizedUrl: string;
  platform: SweepSourcePlatform;
  sourceType: SweepSourceType;
  connectorKey: string;
  externalProductId?: string;
  externalStoreId?: string;
  externalCategoryId?: string;
  keywordHint?: string;
  reason?: string;
}

export interface RawExtractedSweepItem {
  supplierProductId: string;
  sku: string | null;
  gtin: string | null;
  title: string;
  description: string;
  imageUrl: string;
  images: string[];
  categoryNameHint: string;
  variants: SweepVariantOption[];
  availableSizes: string[];
  availableColors: string[];
  supplierPrice: number;
  supplierCurrency: CurrencyCode;
  sellerName: string | null;
  sellerRating: number | null;
  sourceUrl: string;
  affiliateUrl: string;
  availability: AvailabilityStatus;
  stockQuantity: number | null;
  shipsToRwanda: boolean | null;
  shippingVerified: boolean;
  shippingCost: number | null;
  shippingCurrency: CurrencyCode;
  freeShippingEligible: boolean;
  freeShippingCondition: string | null;
  freeShippingMinOrderUsd: number | null;
  freeShippingMinQuantity: number | null;
  shippingMethod: string;
  deliveryRestrictions: string | null;
  estimatedDeliveryMinDays: number | null;
  estimatedDeliveryMaxDays: number | null;
  orderVolume: number | null;
}

export interface SweepConnectorResult {
  ok: boolean;
  status: 'completed' | 'awaiting_credentials' | 'failed' | 'blocked';
  items: RawExtractedSweepItem[];
  errorMessage: string | null;
  logs: SweepJobLogEntry[];
}

export interface SweepConnectorContext {
  targetCountry: EastAfricaImportCountry;
  supplier?: InternationalSupplier;
  quantity?: number;
  maxItems?: number;
  maxRequestsPerMinute?: number;
  maxRetries?: number;
  transport?: SweepHttpTransport;
  rateLimiter?: SweepRateLimiter;
  now?: () => Date;
}

export interface SweepConnector {
  readonly id: string;
  readonly name: string;
  readonly platform: SweepSourcePlatform;
  supports(source: DetectedSweepSource): boolean;
  extract(source: DetectedSweepSource, ctx: SweepConnectorContext): Promise<SweepConnectorResult>;
}

/**
 * Strips HTML tags, scripts, styles, and dangerous control sequences from untrusted text.
 */
export function stripHtmlAndScripts(raw: unknown, maxLength = 2000): string {
  const input = String(raw ?? '');
  if (!input) return '';
  const withoutBlocks = input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const decoded = withoutBlocks
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return decoded.slice(0, maxLength);
}

/**
 * Validates that an image URL is safe (HTTPS preferred/required, no JS/data URIs, no SSRF targets).
 */
export function validateSafeImageUrl(rawUrl: unknown): string {
  const urlStr = String(rawUrl ?? '').trim();
  if (!urlStr) return '';
  const check = validateSafeExternalUrl(urlStr, { allowLocalhost: false });
  if (!check.valid || !check.parsed) return '';
  if (check.parsed.protocol !== 'https:') return '';
  return check.parsed.toString();
}

/**
 * Validates binary image magic bytes (JPEG, PNG, GIF, WebP) when verifying fetched image buffers.
 */
export function isValidImageMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // GIF: GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  return false;
}

/**
 * Validates outbound sweep URLs for HTTPS and SSRF safety.
 */
export async function validateSweepUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean; requireHttps?: boolean } = {},
): Promise<{ valid: boolean; reason?: string; parsed?: URL }> {
  const requireHttps = options.requireHttps !== false;
  const check = await resolveAndValidateExternalUrl(rawUrl, {
    allowLocalhost: Boolean(options.allowLocalhost),
  });
  if (!check.valid || !check.parsed) {
    return check;
  }
  if (requireHttps && check.parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTPS URLs are permitted for product sweeps.' };
  }
  return check;
}

/**
 * Sliding-window per-connector rate limiter to respect supplier API quotas.
 */
export class SweepRateLimiter {
  private readonly timestamps = new Map<string, number[]>();

  consume(connectorKey: string, maxRequestsPerMinute: number, nowMs = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const limit = Math.max(1, Math.floor(maxRequestsPerMinute));
    const windowMs = 60_000;
    const recent = (this.timestamps.get(connectorKey) ?? []).filter((ts) => nowMs - ts < windowMs);
    if (recent.length >= limit) {
      const oldest = recent[0];
      const retryAfterMs = Math.max(50, windowMs - (nowMs - oldest));
      this.timestamps.set(connectorKey, recent);
      return { allowed: false, retryAfterMs };
    }
    recent.push(nowMs);
    this.timestamps.set(connectorKey, recent);
    return { allowed: true, retryAfterMs: 0 };
  }

  reset(connectorKey?: string) {
    if (connectorKey) this.timestamps.delete(connectorKey);
    else this.timestamps.clear();
  }
}

export const defaultSweepRateLimiter = new SweepRateLimiter();

/**
 * Classifies an input URL into supplier platform, scope (product/store/category/collection/feed),
 * and extracts canonical source identifiers without touching the network.
 */
export function detectSweepSource(
  rawUrl: string,
  authorizedFeedHosts: string[] = [],
): DetectedSweepSource {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      rawUrl,
      normalizedUrl: trimmed,
      platform: 'unsupported',
      sourceType: 'product',
      connectorKey: 'unsupported',
      reason: 'Malformed URL.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;
  const fullNormalized = parsed.toString();

  // AliExpress detection
  const isAliExpressHost =
    host === 'aliexpress.com' ||
    host.endsWith('.aliexpress.com') ||
    host === 'aliexpress.us' ||
    host.endsWith('.aliexpress.us');

  if (isAliExpressHost) {
    // 1. Product URL: /item/1005006888999.html or /i/1005006888999.html or ?productIds=123
    const itemMatch = pathname.match(/\/(?:item|i)\/(\d{6,20})(?:\.html)?/i);
    const queryPid =
      parsed.searchParams.get('productIds') ||
      parsed.searchParams.get('product_id') ||
      parsed.searchParams.get('itemId');
    const productId = itemMatch?.[1] || (queryPid && /^\d{6,20}$/.test(queryPid) ? queryPid : undefined);
    if (productId) {
      return {
        rawUrl,
        normalizedUrl: `https://www.aliexpress.com/item/${productId}.html`,
        platform: 'aliexpress',
        sourceType: 'product',
        connectorKey: 'aliexpress_iop',
        externalProductId: productId,
      };
    }

    // 2. Store URL: /store/1102345678 or /store/all-wholesale-products/1102345678.html
    const storeMatch = pathname.match(/\/store\/(?:all-wholesale-products\/)?(\d{4,20})/i);
    if (storeMatch) {
      return {
        rawUrl,
        normalizedUrl: fullNormalized,
        platform: 'aliexpress',
        sourceType: 'store',
        connectorKey: 'aliexpress_iop',
        externalStoreId: storeMatch[1],
        keywordHint: stripHtmlAndScripts(parsed.searchParams.get('SearchText') || '', 120) || undefined,
      };
    }

    // 3. Category URL: /category/509/power-banks.html or ?catId=509
    const catMatch = pathname.match(/\/category\/(\d{1,12})(?:\/([^/.]+))?/i);
    const catId = catMatch?.[1] || parsed.searchParams.get('catId') || undefined;
    if (catId || /\/category\//i.test(pathname)) {
      const slugHint = (catMatch?.[2] || '').replace(/[-_]+/g, ' ').trim();
      return {
        rawUrl,
        normalizedUrl: fullNormalized,
        platform: 'aliexpress',
        sourceType: 'category',
        connectorKey: 'aliexpress_iop',
        externalCategoryId: catId,
        keywordHint: slugHint || stripHtmlAndScripts(parsed.searchParams.get('SearchText') || '', 120) || undefined,
      };
    }

    // 4. Collection / Campaign / Search URL
    if (/\/(ssr|gcp|promotion|collection|w\/wholesale|wholesale)/i.test(pathname)) {
      const rawKw =
        parsed.searchParams.get('SearchText') ||
        pathname.split('/').pop()?.replace(/\.html$/i, '').replace(/[-_]+/g, ' ') ||
        '';
      return {
        rawUrl,
        normalizedUrl: fullNormalized,
        platform: 'aliexpress',
        sourceType: 'collection',
        connectorKey: 'aliexpress_iop',
        keywordHint: stripHtmlAndScripts(rawKw, 120) || 'electronics',
      };
    }

    return {
      rawUrl,
      normalizedUrl: fullNormalized,
      platform: 'aliexpress',
      sourceType: 'collection',
      connectorKey: 'aliexpress_iop',
      keywordHint: stripHtmlAndScripts(parsed.searchParams.get('SearchText') || '', 120) || undefined,
    };
  }

  // Authorized supplier feed URLs (JSON / XML / explicit authorized partner feeds)
  const looksLikeFeed =
    /\.(json|xml)$/i.test(pathname) ||
    /\/feeds?\b/i.test(pathname) ||
    parsed.searchParams.get('format') === 'json' ||
    parsed.searchParams.get('format') === 'xml' ||
    authorizedFeedHosts.some((h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`));

  if (looksLikeFeed) {
    return {
      rawUrl,
      normalizedUrl: fullNormalized,
      platform: 'authorized_feed',
      sourceType: 'feed',
      connectorKey: 'authorized_feed',
    };
  }

  return {
    rawUrl,
    normalizedUrl: fullNormalized,
    platform: 'unsupported',
    sourceType: 'product',
    connectorKey: 'unsupported',
    reason: `Unsupported supplier host "${host}". Supported sources: AliExpress Affiliate API URLs (product/store/category/collection) and authorized HTTPS JSON/XML supplier feeds.`,
  };
}

function parseNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function normalizeAvailability(raw: unknown, stockQty: number | null): AvailabilityStatus {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'out_of_stock' || val === 'out of stock' || val === 'sold_out' || val === '0') {
    return 'out_of_stock';
  }
  if (val === 'unavailable' || val === 'discontinued' || val === 'offline' || val === 'removed') {
    return 'unavailable';
  }
  if (stockQty !== null && stockQty <= 0) return 'out_of_stock';
  if (val === 'low_stock' || (stockQty !== null && stockQty > 0 && stockQty <= 5)) return 'low_stock';
  return 'in_stock';
}

function parseVariantsFromItem(item: Record<string, unknown>): {
  variants: SweepVariantOption[];
  sizes: string[];
  colors: string[];
} {
  const rawVariants = Array.isArray(item.variants)
    ? item.variants
    : Array.isArray(item.sku_list)
      ? item.sku_list
      : [];
  const variants: SweepVariantOption[] = [];
  const sizeSet = new Set<string>();
  const colorSet = new Set<string>();

  if (Array.isArray(item.available_sizes)) {
    for (const s of item.available_sizes) {
      const cleaned = stripHtmlAndScripts(s, 40);
      if (cleaned) sizeSet.add(cleaned);
    }
  }
  if (Array.isArray(item.sizes)) {
    for (const s of item.sizes) {
      const cleaned = stripHtmlAndScripts(s, 40);
      if (cleaned) sizeSet.add(cleaned);
    }
  }
  if (Array.isArray(item.available_colors)) {
    for (const c of item.available_colors) {
      const cleaned = stripHtmlAndScripts(c, 40);
      if (cleaned) colorSet.add(cleaned);
    }
  }
  if (Array.isArray(item.colors)) {
    for (const c of item.colors) {
      const cleaned = stripHtmlAndScripts(c, 40);
      if (cleaned) colorSet.add(cleaned);
    }
  }

  for (const v of rawVariants) {
    if (!v || typeof v !== 'object') continue;
    const obj = v as Record<string, unknown>;
    const size = obj.size ? stripHtmlAndScripts(obj.size, 40) : undefined;
    const color = obj.color || obj.colour ? stripHtmlAndScripts(obj.color ?? obj.colour, 40) : undefined;
    if (size) sizeSet.add(size);
    if (color) colorSet.add(color);
    const supPrice = parseNum(obj.supplierPrice ?? obj.price ?? obj.sku_price);
    const stock = parseNum(obj.stockQuantity ?? obj.stock ?? obj.sku_stock);
    const img = validateSafeImageUrl(obj.imageUrl ?? obj.image_url);
    variants.push({
      sku: obj.sku ? stripHtmlAndScripts(obj.sku, 64) : undefined,
      size,
      color,
      supplierPrice: supPrice !== null && supPrice >= 0 ? supPrice : undefined,
      stockQuantity: stock !== null ? Math.max(0, Math.floor(stock)) : undefined,
      imageUrl: img || undefined,
      available: typeof obj.available === 'boolean' ? obj.available : stock === null ? true : stock > 0,
    });
  }

  return {
    variants,
    sizes: Array.from(sizeSet),
    colors: Array.from(colorSet),
  };
}

function defaultHttpTransport(): SweepHttpTransport {
  return async (url, init) => {
    const resp = await safeFetchExternal(url, init, { allowLocalhost: false, maxRedirects: 2 });
    return {
      ok: resp.ok,
      status: resp.status,
      headers: resp.headers,
      text: async () => {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > MAX_FEED_BYTES) {
          throw new Error(`Response exceeded ${MAX_FEED_BYTES} byte safety cap.`);
        }
        return new TextDecoder('utf-8').decode(buf);
      },
      json: async () => {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > MAX_FEED_BYTES) {
          throw new Error(`Response exceeded ${MAX_FEED_BYTES} byte safety cap.`);
        }
        return JSON.parse(new TextDecoder('utf-8').decode(buf));
      },
    };
  };
}

async function fetchWithRetryAndLimit(input: {
  connectorKey: string;
  url: string;
  init: RequestInit & { timeoutMs?: number };
  transport: SweepHttpTransport;
  rateLimiter: SweepRateLimiter;
  maxRequestsPerMinute: number;
  maxRetries: number;
  logs: SweepJobLogEntry[];
}): Promise<{ ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown>; headers?: { get(name: string): string | null } }> {
  const { connectorKey, url, init, transport, rateLimiter, maxRequestsPerMinute, maxRetries, logs } = input;
  const gate = rateLimiter.consume(connectorKey, maxRequestsPerMinute);
  if (!gate.allowed) {
    const msg = `Connector rate limit reached (${maxRequestsPerMinute}/min) for ${connectorKey}. Retry in ${Math.ceil(gate.retryAfterMs / 1000)}s.`;
    logs.push({ timestamp: new Date().toISOString(), level: 'warn', message: msg });
    throw new Error(msg);
  }

  let lastError: unknown;
  for (let attempt = 1; attempt <= Math.max(1, maxRetries); attempt++) {
    try {
      const resp = await transport(url, init);
      if (resp.status === 429 || resp.status >= 500) {
        throw new Error(`Upstream HTTP ${resp.status}`);
      }
      return resp;
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : 'Request failed';
      if (attempt < maxRetries) {
        const waitMs = Math.min(400, computeBackoffMs(attempt, 1)); // bounded in-request jitter for responsive UX
        logs.push({
          timestamp: new Date().toISOString(),
          level: 'warn',
          message: `Attempt ${attempt}/${maxRetries} failed (${errMsg}); backing off ${waitMs}ms.`,
        });
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Upstream connector request failed.');
}

function parseAliExpressItemsFromRaw(rawJson: unknown): Record<string, unknown>[] {
  if (!rawJson || typeof rawJson !== 'object') return [];
  const root = rawJson as Record<string, unknown>;
  const resp =
    (root.aliexpress_affiliate_productdetail_get_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_product_query_response as Record<string, unknown> | undefined) ??
    (root.aliexpress_affiliate_hotproduct_query_response as Record<string, unknown> | undefined) ??
    root;
  const respResult = (resp.resp_result as Record<string, unknown> | undefined) ?? resp;
  const result = (respResult.result as Record<string, unknown> | undefined) ?? respResult;
  const productsNode = result.products as Record<string, unknown> | unknown[] | undefined;

  if (Array.isArray(productsNode)) {
    return productsNode.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  }
  if (productsNode && typeof productsNode === 'object') {
    const inner = (productsNode as Record<string, unknown>).product;
    if (Array.isArray(inner)) {
      return inner.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    }
    if (inner && typeof inner === 'object') {
      return [inner as Record<string, unknown>];
    }
  }
  return [];
}

/**
 * Official AliExpress Open Platform (IOP) Affiliate API Sweep Connector.
 * Never scrapes AliExpress HTML or bypasses authentication/CAPTCHA/anti-bot.
 */
export class AliExpressSweepConnector implements SweepConnector {
  readonly id = 'aliexpress_iop';
  readonly name = 'AliExpress Official Affiliate API';
  readonly platform: SweepSourcePlatform = 'aliexpress';

  supports(source: DetectedSweepSource): boolean {
    return source.platform === 'aliexpress';
  }

  async extract(source: DetectedSweepSource, ctx: SweepConnectorContext): Promise<SweepConnectorResult> {
    const logs: SweepJobLogEntry[] = [];
    const nowIso = () => (ctx.now ? ctx.now() : new Date()).toISOString();
    const transport = ctx.transport ?? defaultHttpTransport();
    const rateLimiter = ctx.rateLimiter ?? defaultSweepRateLimiter;
    const maxRpm = ctx.maxRequestsPerMinute ?? 12;
    const maxRetries = ctx.maxRetries ?? 2;

    const appKeyVar = ctx.supplier?.credentialConfig.appKeyEnvVar || 'ALIEXPRESS_APP_KEY';
    const appSecretVar = ctx.supplier?.credentialConfig.appSecretEnvVar || 'ALIEXPRESS_APP_SECRET';
    const trackingVar = ctx.supplier?.credentialConfig.trackingIdEnvVar || 'ALIEXPRESS_TRACKING_ID';

    const creds = inspectSupplierCredentials(appKeyVar, appSecretVar, trackingVar, false);
    const hasCustomTransport = Boolean(ctx.transport);
    if (!creds.allCredentialsConfigured && !hasCustomTransport) {
      const msg = `AliExpress Official Affiliate API credentials missing (${creds.missingEnvVars.join(', ')}). Configure official credentials from ${ALIEXPRESS_PORTAL_URL} / ${ALIEXPRESS_OPEN_PLATFORM_URL}. MarketHub does not scrape or bypass supplier protections.`;
      logs.push({ timestamp: nowIso(), level: 'error', message: msg });
      return {
        ok: false,
        status: 'awaiting_credentials',
        items: [],
        errorMessage: msg,
        logs,
      };
    }

    const appKey = process.env[appKeyVar]?.trim() || 'TEST_APP_KEY';
    const appSecret = process.env[appSecretVar]?.trim() || 'TEST_APP_SECRET';
    const trackingId = process.env[trackingVar]?.trim() || 'markethub_rw';

    const callIop = async (method: string, methodParams: Record<string, string>) => {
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

      const resp = await fetchWithRetryAndLimit({
        connectorKey: this.id,
        url: ALIEXPRESS_OFFICIAL_GATEWAY,
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
            Accept: 'application/json',
          },
          body: new URLSearchParams(allParams).toString(),
          timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
        },
        transport,
        rateLimiter,
        maxRequestsPerMinute: maxRpm,
        maxRetries,
        logs,
      });

      if (!resp.ok) {
        throw new Error(`AliExpress IOP returned HTTP ${resp.status}.`);
      }
      const json = (await resp.json()) as Record<string, unknown>;
      if (json.error_response && typeof json.error_response === 'object') {
        const errObj = json.error_response as Record<string, unknown>;
        throw new Error(
          `AliExpress IOP error (${String(errObj.code ?? 'unknown')}): ${stripHtmlAndScripts(errObj.msg ?? 'Request rejected', 240)}`,
        );
      }
      return json;
    };

    try {
      let rawProducts: Record<string, unknown>[] = [];
      if (source.sourceType === 'product' && source.externalProductId) {
        logs.push({
          timestamp: nowIso(),
          level: 'info',
          message: `Querying aliexpress.affiliate.productdetail.get for item ${source.externalProductId}.`,
        });
        const detailJson = await callIop('aliexpress.affiliate.productdetail.get', {
          product_ids: source.externalProductId,
          target_currency: 'USD',
          target_language: 'EN',
          country: ctx.targetCountry,
          tracking_id: trackingId,
        });
        rawProducts = parseAliExpressItemsFromRaw(detailJson);
      } else {
        if (source.sourceType === 'store' && !source.keywordHint) {
          logs.push({
            timestamp: nowIso(),
            level: 'warn',
            message:
              'AliExpress Affiliate API does not expose unrestricted store-page scraping; querying authorized catalog with store scope where permitted.',
          });
        }
        const queryParams: Record<string, string> = {
          ship_to_country: ctx.targetCountry,
          target_currency: 'USD',
          target_language: 'EN',
          tracking_id: trackingId,
          page_no: '1',
          page_size: String(Math.min(20, Math.max(1, ctx.maxItems ?? 10))),
        };
        if (source.externalCategoryId) queryParams.category_ids = source.externalCategoryId;
        if (source.keywordHint) queryParams.keywords = source.keywordHint;
        else if (!source.externalCategoryId) queryParams.keywords = 'electronics';

        logs.push({
          timestamp: nowIso(),
          level: 'info',
          message: `Querying aliexpress.affiliate.product.query (${source.sourceType}) for destination ${ctx.targetCountry}.`,
        });
        const queryJson = await callIop('aliexpress.affiliate.product.query', queryParams);
        rawProducts = parseAliExpressItemsFromRaw(queryJson);
      }

      const items: RawExtractedSweepItem[] = [];
      for (const raw of rawProducts) {
        const pid = String(raw.product_id ?? source.externalProductId ?? '').trim();
        const title = stripHtmlAndScripts(raw.product_title ?? raw.title, 220);
        const supplierPrice = parseNum(
          raw.target_sale_price ?? raw.app_sale_price ?? raw.target_original_price ?? raw.original_price ?? raw.price,
        );
        if (!pid || !title || supplierPrice === null || supplierPrice <= 0) {
          continue;
        }

        const productUrl = String(raw.product_detail_url ?? raw.product_url ?? source.normalizedUrl).trim();
        if (!validateSafeExternalUrl(productUrl, { allowLocalhost: false }).valid) continue;

        let affiliateUrl = String(raw.promotion_link ?? '').trim();
        if (!affiliateUrl || !validateSafeExternalUrl(affiliateUrl, { allowLocalhost: false }).valid) {
          try {
            const linkJson = await callIop('aliexpress.affiliate.link.generate', {
              promotion_link_type: '0',
              source_values: productUrl,
              tracking_id: trackingId,
            });
            const genResp = (linkJson.aliexpress_affiliate_link_generate_response ?? linkJson) as Record<string, unknown>;
            const genResult = ((genResp.resp_result as Record<string, unknown> | undefined)?.result ?? genResp) as Record<string, unknown>;
            const promLinks = (genResult.promotion_links as Record<string, unknown> | undefined)?.promotion_link;
            const firstLink = Array.isArray(promLinks) ? (promLinks[0] as Record<string, unknown>) : undefined;
            const candidate = firstLink?.promotion_link ? String(firstLink.promotion_link).trim() : '';
            affiliateUrl = validateSafeExternalUrl(candidate, { allowLocalhost: false }).valid ? candidate : productUrl;
          } catch {
            affiliateUrl = productUrl;
          }
        }

        const currencyRaw = String(
          raw.target_sale_price_currency ?? raw.original_price_currency ?? 'USD',
        )
          .trim()
          .toUpperCase();
        const supplierCurrency = (/^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : 'USD') as CurrencyCode;

        const mainImg = validateSafeImageUrl(raw.product_main_image_url ?? raw.image_url);
        const smallImagesRaw = (raw.product_small_image_urls as Record<string, unknown> | undefined)?.string;
        const gallery = Array.isArray(smallImagesRaw)
          ? smallImagesRaw.map((u) => validateSafeImageUrl(u)).filter(Boolean)
          : [];
        const images = Array.from(new Set([mainImg, ...gallery].filter(Boolean)));

        let shippingParsed = parseAliExpressShippingResponse(raw.shipping_info ?? null, ctx.targetCountry, nowIso());
        if (!raw.shipping_info) {
          try {
            const shipJson = await callIop('aliexpress.affiliate.product.shipping.get', {
              product_id: pid,
              ship_to_country: ctx.targetCountry,
              target_currency: 'USD',
              quantity: String(Math.max(1, ctx.quantity ?? 1)),
            });
            shippingParsed = parseAliExpressShippingResponse(shipJson, ctx.targetCountry, nowIso());
          } catch (shipErr) {
            logs.push({
              timestamp: nowIso(),
              level: 'warn',
              message: `Shipping API call failed for ${pid}: ${shipErr instanceof Error ? shipErr.message : 'unknown error'} — marked SHIPPING_UNVERIFIED.`,
            });
          }
        }

        const stockQty = parseNum(raw.stock_quantity ?? raw.available_stock ?? raw.sku_available_stock);
        const availability = normalizeAvailability(raw.availability ?? raw.product_status, stockQty);
        const { variants, sizes, colors } = parseVariantsFromItem(raw);

        const ratingCandidate = raw.shop_rating ?? raw.evaluate_rate;
        const sellerRatingRaw =
          ratingCandidate !== undefined && ratingCandidate !== null
            ? parseNum(String(ratingCandidate).replace('%', ''))
            : null;
        const sellerRating =
          sellerRatingRaw !== null && sellerRatingRaw > 0
            ? Math.min(5, Math.round((sellerRatingRaw > 5 ? (sellerRatingRaw / 100) * 5 : sellerRatingRaw) * 10) / 10)
            : null;

        items.push({
          supplierProductId: pid,
          sku: raw.sku ? stripHtmlAndScripts(raw.sku, 64) : null,
          gtin: raw.gtin ? stripHtmlAndScripts(raw.gtin, 32) : null,
          title,
          description: stripHtmlAndScripts(
            raw.product_description ?? raw.description ?? raw.second_level_category_name ?? title,
            1500,
          ),
          imageUrl: images[0] || '',
          images,
          categoryNameHint: stripHtmlAndScripts(
            raw.first_level_category_name ?? raw.second_level_category_name ?? 'Power & GaN Charging',
            80,
          ),
          variants,
          availableSizes: sizes,
          availableColors: colors,
          supplierPrice,
          supplierCurrency,
          sellerName: raw.shop_title || raw.seller_name ? stripHtmlAndScripts(raw.shop_title ?? raw.seller_name, 120) : 'AliExpress Verified Seller',
          sellerRating,
          sourceUrl: productUrl,
          affiliateUrl,
          availability,
          stockQuantity: stockQty !== null ? Math.max(0, Math.floor(stockQty)) : null,
          shipsToRwanda: shippingParsed.shipsToDestination,
          shippingVerified: shippingParsed.shippingVerified,
          shippingCost: shippingParsed.shippingCost,
          shippingCurrency: shippingParsed.shippingCurrency,
          freeShippingEligible: shippingParsed.freeShippingEligible,
          freeShippingCondition: shippingParsed.freeShippingCondition,
          freeShippingMinOrderUsd: shippingParsed.freeShippingMinOrderUsd,
          freeShippingMinQuantity: null,
          shippingMethod: shippingParsed.carrierOrMethod,
          deliveryRestrictions: null,
          estimatedDeliveryMinDays: shippingParsed.estimatedDeliveryMinDays,
          estimatedDeliveryMaxDays: shippingParsed.estimatedDeliveryMaxDays,
          orderVolume: parseNum(raw.lastest_volume ?? raw.sale_count),
        });
      }

      return {
        ok: true,
        status: 'completed',
        items,
        errorMessage: items.length === 0 ? 'AliExpress API returned zero valid extractable products for this URL.' : null,
        logs,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AliExpress connector error.';
      logs.push({ timestamp: nowIso(), level: 'error', message: msg });
      return {
        ok: false,
        status: 'failed',
        items: [],
        errorMessage: msg,
        logs,
      };
    }
  }
}

function parseSimpleXmlItems(xmlText: string): Record<string, unknown>[] {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error('Blocked unsafe XML feed containing DOCTYPE or ENTITY declarations.');
  }
  const itemMatches = xmlText.match(/<(?:item|product)\b[^>]*>[\s\S]*?<\/(?:item|product)>/gi) ?? [];
  const readTag = (block: string, tag: string): string => {
    const m = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    if (!m) return '';
    return m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1').trim();
  };

  return itemMatches.map((block) => ({
    id: readTag(block, 'id') || readTag(block, 'g:id') || readTag(block, 'sku'),
    sku: readTag(block, 'sku') || readTag(block, 'mpn'),
    gtin: readTag(block, 'gtin') || readTag(block, 'g:gtin'),
    title: readTag(block, 'title') || readTag(block, 'g:title'),
    description: readTag(block, 'description') || readTag(block, 'g:description'),
    image_url: readTag(block, 'image_url') || readTag(block, 'g:image_link') || readTag(block, 'image'),
    category: readTag(block, 'category') || readTag(block, 'g:product_type'),
    price: readTag(block, 'price') || readTag(block, 'g:price'),
    currency: readTag(block, 'currency') || 'USD',
    url: readTag(block, 'url') || readTag(block, 'link') || readTag(block, 'g:link'),
    affiliate_url: readTag(block, 'affiliate_url') || readTag(block, 'url') || readTag(block, 'link'),
    seller_name: readTag(block, 'seller_name') || readTag(block, 'brand') || readTag(block, 'g:brand'),
    availability: readTag(block, 'availability') || readTag(block, 'g:availability') || 'in_stock',
    shipping_cost: readTag(block, 'shipping_cost'),
    shipping_verified: readTag(block, 'shipping_verified') === 'true',
    ships_to_rwanda: readTag(block, 'ships_to_rwanda') !== 'false',
    free_shipping_rwanda: readTag(block, 'free_shipping_rwanda') === 'true',
    shipping_method: readTag(block, 'shipping_method') || 'Authorized Partner Freight',
    delivery_days: readTag(block, 'delivery_days'),
  }));
}

function normalizeAuthorizedFeedEntry(
  raw: Record<string, unknown>,
  fallbackUrl: string,
): RawExtractedSweepItem | null {
  const pid = stripHtmlAndScripts(raw.externalProductId ?? raw.product_id ?? raw.id ?? raw.sku ?? '', 120);
  const title = stripHtmlAndScripts(raw.title ?? raw.product_title ?? raw.name, 220);
  const supplierPrice = parseNum(raw.supplierPrice ?? raw.price ?? raw.amount);
  if (!pid || !title || supplierPrice === null || supplierPrice <= 0) {
    return null;
  }

  const rawCurrency = String(raw.supplierCurrency ?? raw.currency ?? raw.currencyCode ?? 'USD')
    .trim()
    .toUpperCase();
  const supplierCurrency = (/^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'USD') as CurrencyCode;

  const sourceUrlCandidate = String(raw.productUrl ?? raw.url ?? raw.sourceUrl ?? fallbackUrl).trim();
  const sourceUrl = validateSafeExternalUrl(sourceUrlCandidate, { allowLocalhost: false }).valid
    ? sourceUrlCandidate
    : fallbackUrl;
  const affiliateCandidate = String(raw.affiliateUrl ?? raw.affiliate_url ?? sourceUrl).trim();
  const affiliateUrl = validateSafeExternalUrl(affiliateCandidate, { allowLocalhost: false }).valid
    ? affiliateCandidate
    : sourceUrl;

  const mainImg = validateSafeImageUrl(raw.imageUrl ?? raw.image_url ?? raw.image);
  const extraImages = Array.isArray(raw.images)
    ? raw.images.map((u) => validateSafeImageUrl(u)).filter(Boolean)
    : [];
  const images = Array.from(new Set([mainImg, ...extraImages].filter(Boolean)));

  const stockQty = parseNum(raw.stockQuantity ?? raw.stock ?? raw.quantity);
  const availability = normalizeAvailability(raw.availability ?? raw.stockStatus, stockQty);
  const { variants, sizes, colors } = parseVariantsFromItem(raw);

  const shipObj = (raw.shipping && typeof raw.shipping === 'object' ? raw.shipping : raw) as Record<string, unknown>;
  const shipsToRwanda =
    typeof shipObj.shipsToRwanda === 'boolean'
      ? shipObj.shipsToRwanda
      : typeof shipObj.ships_to_rwanda === 'boolean'
        ? shipObj.ships_to_rwanda
        : typeof shipObj.shipsToDestination === 'boolean'
          ? shipObj.shipsToDestination
          : true;
  const shippingVerified =
    typeof shipObj.shippingVerified === 'boolean'
      ? shipObj.shippingVerified
      : typeof shipObj.shipping_verified === 'boolean'
        ? shipObj.shipping_verified
        : false;
  const shippingCost = parseNum(shipObj.shippingCost ?? shipObj.shipping_cost);
  const shipCurrRaw = String(shipObj.shippingCurrency ?? shipObj.shipping_currency ?? 'USD').trim().toUpperCase();
  const shippingCurrency = (/^[A-Z]{3}$/.test(shipCurrRaw) ? shipCurrRaw : 'USD') as CurrencyCode;
  const freeEligible = Boolean(
    shipObj.freeShippingEligible ?? shipObj.freeShippingToRwanda ?? shipObj.free_shipping_rwanda ?? false,
  );

  let minDays = parseNum(shipObj.estimatedDeliveryMinDays ?? shipObj.deliveryMinDays);
  let maxDays = parseNum(shipObj.estimatedDeliveryMaxDays ?? shipObj.deliveryMaxDays);
  if (minDays === null && maxDays === null && shipObj.delivery_days) {
    const dayStr = String(shipObj.delivery_days).trim();
    const range = dayStr.match(/(\d{1,3})\s*[-–to]+\s*(\d{1,3})/i);
    if (range) {
      minDays = Number(range[1]);
      maxDays = Number(range[2]);
    } else {
      const single = dayStr.match(/(\d{1,3})/);
      if (single) {
        minDays = Number(single[1]);
        maxDays = minDays + 4;
      }
    }
  }
  const ratingVal = parseNum(raw.sellerRating ?? raw.rating);

  return {
    supplierProductId: pid,
    sku: raw.sku ? stripHtmlAndScripts(raw.sku, 64) : null,
    gtin: raw.gtin ? stripHtmlAndScripts(raw.gtin, 32) : null,
    title,
    description: stripHtmlAndScripts(raw.description ?? raw.summary ?? title, 1500),
    imageUrl: images[0] || '',
    images,
    categoryNameHint: stripHtmlAndScripts(raw.category ?? raw.categoryName ?? 'Electronics', 80),
    variants,
    availableSizes: sizes,
    availableColors: colors,
    supplierPrice,
    supplierCurrency,
    sellerName: raw.sellerName ?? raw.seller_name ? stripHtmlAndScripts(raw.sellerName ?? raw.seller_name, 120) : null,
    sellerRating: ratingVal !== null ? Math.min(5, Math.max(0, Number(ratingVal.toFixed(1)))) : null,
    sourceUrl,
    affiliateUrl,
    availability,
    stockQuantity: stockQty !== null ? Math.max(0, Math.floor(stockQty)) : null,
    shipsToRwanda,
    shippingVerified,
    shippingCost,
    shippingCurrency,
    freeShippingEligible: freeEligible,
    freeShippingCondition:
      shipObj.freeShippingCondition ?? shipObj.free_shipping_condition
        ? stripHtmlAndScripts(shipObj.freeShippingCondition ?? shipObj.free_shipping_condition, 160)
        : null,
    freeShippingMinOrderUsd: parseNum(shipObj.freeShippingMinOrderUsd ?? shipObj.free_shipping_min_order_usd),
    freeShippingMinQuantity: parseNum(shipObj.freeShippingMinQuantity ?? shipObj.free_shipping_min_quantity),
    shippingMethod: stripHtmlAndScripts(
      shipObj.shippingMethod ?? shipObj.shipping_method ?? shipObj.carrierOrMethod ?? 'Authorized Partner Shipping',
      120,
    ),
    deliveryRestrictions:
      shipObj.deliveryRestrictions ?? shipObj.delivery_restrictions
        ? stripHtmlAndScripts(shipObj.deliveryRestrictions ?? shipObj.delivery_restrictions, 200)
        : null,
    estimatedDeliveryMinDays: minDays !== null ? Math.max(1, Math.floor(minDays)) : null,
    estimatedDeliveryMaxDays: maxDays !== null ? Math.max(1, Math.floor(maxDays)) : null,
    orderVolume: parseNum(raw.orderVolume ?? raw.orders),
  };
}

/**
 * Authorized JSON/XML Supplier Feed Sweep Connector.
 * Only fetches validated HTTPS feeds with strict SSRF, size caps, rate limiting, and HTML stripping.
 */
export class AuthorizedFeedSweepConnector implements SweepConnector {
  readonly id = 'authorized_feed';
  readonly name = 'Authorized Supplier Product Feed';
  readonly platform: SweepSourcePlatform = 'authorized_feed';

  supports(source: DetectedSweepSource): boolean {
    return source.platform === 'authorized_feed';
  }

  async extract(source: DetectedSweepSource, ctx: SweepConnectorContext): Promise<SweepConnectorResult> {
    const logs: SweepJobLogEntry[] = [];
    const nowIso = () => (ctx.now ? ctx.now() : new Date()).toISOString();
    const transport = ctx.transport ?? defaultHttpTransport();
    const rateLimiter = ctx.rateLimiter ?? defaultSweepRateLimiter;
    const maxRpm = ctx.maxRequestsPerMinute ?? 12;
    const maxRetries = ctx.maxRetries ?? 2;

    try {
      logs.push({
        timestamp: nowIso(),
        level: 'info',
        message: `Fetching authorized feed ${source.normalizedUrl}.`,
      });
      const resp = await fetchWithRetryAndLimit({
        connectorKey: this.id,
        url: source.normalizedUrl,
        init: {
          method: 'GET',
          headers: { Accept: 'application/json, application/xml, text/xml;q=0.9' },
          timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
        },
        transport,
        rateLimiter,
        maxRequestsPerMinute: maxRpm,
        maxRetries,
        logs,
      });

      if (!resp.ok) {
        const msg = `Authorized feed returned HTTP ${resp.status}.`;
        logs.push({ timestamp: nowIso(), level: 'error', message: msg });
        return { ok: false, status: 'failed', items: [], errorMessage: msg, logs };
      }

      const rawText = await resp.text();
      const trimmed = rawText.trim();
      let rawEntries: Record<string, unknown>[] = [];

      if (trimmed.startsWith('<')) {
        rawEntries = parseSimpleXmlItems(trimmed);
      } else {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          rawEntries = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
        } else if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>;
          const arr = obj.items ?? obj.products ?? obj.data ?? obj.results;
          if (Array.isArray(arr)) {
            rawEntries = arr.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
          } else if (obj.id || obj.product_id || obj.title) {
            rawEntries = [obj];
          }
        }
      }

      const maxItems = Math.max(1, ctx.maxItems ?? 50);
      const items = rawEntries
        .slice(0, maxItems)
        .map((entry) => normalizeAuthorizedFeedEntry(entry, source.normalizedUrl))
        .filter((x): x is RawExtractedSweepItem => Boolean(x));

      return {
        ok: true,
        status: 'completed',
        items,
        errorMessage: items.length === 0 ? 'Feed responded cleanly but contained zero valid extractable products.' : null,
        logs,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to extract authorized feed.';
      logs.push({ timestamp: nowIso(), level: 'error', message: msg });
      return { ok: false, status: 'failed', items: [], errorMessage: msg, logs };
    }
  }
}

export class SweepConnectorRegistry {
  private readonly connectors: SweepConnector[];

  constructor(connectors: SweepConnector[] = [new AliExpressSweepConnector(), new AuthorizedFeedSweepConnector()]) {
    this.connectors = connectors;
  }

  getAll(): SweepConnector[] {
    return [...this.connectors];
  }

  resolve(source: DetectedSweepSource): SweepConnector | null {
    return this.connectors.find((c) => c.supports(source)) ?? null;
  }
}

export const defaultSweepConnectorRegistry = new SweepConnectorRegistry();
