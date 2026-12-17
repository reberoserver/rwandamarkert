import type {
  ConnectorExtractionFormat,
  CurrencyCode,
  MarketplaceConnector,
  ProductCondition,
} from '../../shared/types.ts';
import { parseCsvListings, validateSafeExternalUrl } from '../domain.ts';
import type { ConnectorAdapter, NormalizedConnectorItem } from './types.ts';

const MAX_XML_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB hard cap against memory amplification

export function defaultCurrencyForCountry(countryCode: string): CurrencyCode {
  switch (String(countryCode || 'RW').toUpperCase()) {
    case 'KE':
      return 'KES';
    case 'UG':
      return 'UGX';
    case 'TZ':
      return 'TZS';
    case 'BI':
      return 'BIF';
    case 'CD':
      return 'CDF';
    default:
      return 'RWF';
  }
}

export function normalizeCurrency(raw: unknown, fallback: CurrencyCode): CurrencyCode {
  const val = String(raw ?? '').trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(val)) {
    return val as CurrencyCode;
  }
  const match = val.match(/\b(RWF|USD|KES|UGX|TZS|BIF|CDF|EUR|GBP)\b/);
  if (match) {
    return match[1] as CurrencyCode;
  }
  return fallback;
}

export function parseNumericPrice(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '')
    .replace(/[^\d.,-]/g, '')
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(/,/g, '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function normalizeAvailability(raw: unknown): 'in_stock' | 'low_stock' | 'out_of_stock' {
  const val = String(raw ?? '').toLowerCase();
  if (
    val.includes('outofstock') ||
    val.includes('out_of_stock') ||
    val.includes('out of stock') ||
    val.includes('discontinued') ||
    val === 'false' ||
    val === '0'
  ) {
    return 'out_of_stock';
  }
  if (val.includes('limited') || val.includes('low') || val.includes('preorder') || val.includes('backorder')) {
    return 'low_stock';
  }
  return 'in_stock';
}

export function normalizeCondition(raw: unknown): ProductCondition {
  const val = String(raw ?? '').toLowerCase();
  if (val.includes('refurb') || val.includes('renewed')) return 'refurbished';
  if (val.includes('used') || val.includes('pre-owned') || val.includes('second')) return 'used';
  return 'new';
}

export function stripHtml(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number(dec);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .trim();
}

function extractXmlTagValue(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const match = block.match(regex);
    if (match && match[1] !== undefined) {
      const val = decodeXmlEntities(match[1].trim());
      if (val) return val;
    }
  }
  return '';
}

function extractXmlAtomLink(block: string): string {
  const match = block.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i);
  return match?.[1] ? decodeXmlEntities(match[1]) : '';
}

function sanitizeOptionalImageUrl(raw: unknown): string | undefined {
  const candidate = typeof raw === 'string' ? raw.trim() : '';
  if (!candidate) return undefined;
  const check = validateSafeExternalUrl(candidate, { allowLocalhost: false });
  return check.valid ? candidate : undefined;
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

// 1. Safe, XXE-free XML Product Feed Adapter (Google Shopping RSS, Atom, Generic Product XML)
export const xmlFeedAdapter: ConnectorAdapter = {
  id: 'xml_feed',
  label: 'XML Product Feed (Google Shopping / RSS / Merchant XML)',
  supportedFormats: ['xml_feed'],
  supports(format, contentType) {
    return format === 'xml_feed' || contentType.includes('xml');
  },
  parse(connector, bodyText) {
    if (!bodyText || bodyText.length > MAX_XML_INPUT_BYTES) {
      return [];
    }
    // Strip DOCTYPE/ENTITY declarations strictly so external entities are never interpreted
    const sanitized = bodyText.replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!ENTITY[\s\S]*?>/gi, '');
    const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);

    const blocks: string[] = [];
    for (const tag of ['item', 'entry', 'product', 'offer']) {
      const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
      let match: RegExpExecArray | null;
      while ((match = regex.exec(sanitized)) !== null) {
        blocks.push(match[1]);
        if (blocks.length >= connector.maxProductsPerScan * 2) break;
      }
      if (blocks.length > 0) break;
    }

    const items: NormalizedConnectorItem[] = [];
    for (let idx = 0; idx < blocks.length && items.length < connector.maxProductsPerScan; idx += 1) {
      const block = blocks[idx];
      const title = stripHtml(extractXmlTagValue(block, ['g:title', 'title', 'name', 'product_name']));
      const rawPrice = extractXmlTagValue(block, ['g:sale_price', 'g:price', 'sale_price', 'price', 'amount']);
      const price = parseNumericPrice(rawPrice);
      const rawCurrency =
        extractXmlTagValue(block, ['g:currency', 'currency', 'currency_code', 'price_currency']) || rawPrice;
      const productUrl =
        extractXmlTagValue(block, ['g:link', 'link', 'url', 'product_url', 'permalink']) ||
        extractXmlAtomLink(block);

      if (!title || !Number.isFinite(price) || price <= 0 || !productUrl) continue;

      const externalId =
        extractXmlTagValue(block, ['g:id', 'id', 'sku', 'product_id', 'guid']) || `xml-${idx + 1}`;
      const brand =
        extractXmlTagValue(block, ['g:brand', 'brand', 'manufacturer']) || title.split(' ')[0] || 'Generic';
      const categoryRaw =
        extractXmlTagValue(block, ['g:product_type', 'g:google_product_category', 'category', 'category_slug']) ||
        'electronics';
      const categorySlug = categoryRaw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'electronics';
      const description = stripHtml(
        extractXmlTagValue(block, ['g:description', 'description', 'summary']) || `${title} via ${connector.name}`,
      );
      const imageUrl = sanitizeOptionalImageUrl(
        extractXmlTagValue(block, ['g:image_link', 'image_link', 'image_url', 'image']),
      );
      const sellerName = extractXmlTagValue(block, ['g:seller', 'seller', 'merchant', 'store']) || connector.name;
      const sellerLocation =
        extractXmlTagValue(block, ['g:location', 'location', 'city']) || `${connector.countryCode} Authorized Feed`;
      const condition = normalizeCondition(extractXmlTagValue(block, ['g:condition', 'condition']));
      const availability = normalizeAvailability(
        extractXmlTagValue(block, ['g:availability', 'availability', 'stock_status', 'in_stock']),
      );

      items.push({
        externalId,
        title,
        brand,
        categorySlug,
        description,
        price,
        currency: normalizeCurrency(rawCurrency, defaultCurrency),
        sellerName,
        sellerLocation,
        countryCode: connector.countryCode,
        productUrl,
        imageUrl,
        condition,
        availability,
      });
    }

    return items;
  },
};

// 2. CSV Feed Adapter
export const csvFeedAdapter: ConnectorAdapter = {
  id: 'csv_url',
  label: 'CSV Product Import Feed',
  supportedFormats: ['csv_url'],
  supports(format, contentType) {
    return format === 'csv_url' || contentType.includes('text/csv');
  },
  parse(connector, bodyText) {
    const parsed = parseCsvListings(bodyText);
    return parsed.rows.slice(0, connector.maxProductsPerScan).map((row, idx) => ({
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
  },
};

// 3. Shopify Storefront /products.json Adapter
export const shopifyAdapter: ConnectorAdapter = {
  id: 'shopify_json',
  label: 'Shopify Storefront Integration (/products.json)',
  supportedFormats: ['shopify_json'],
  supports(format) {
    return format === 'shopify_json';
  },
  parse(connector, bodyText) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyText);
    } catch {
      return [];
    }
    const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
    const products = Array.isArray((parsedJson as Record<string, unknown>)?.products)
      ? ((parsedJson as Record<string, unknown>).products as Record<string, unknown>[])
      : [];

    return products
      .map((p): NormalizedConnectorItem | null => {
        const variants = Array.isArray(p.variants) ? (p.variants as Record<string, unknown>[]) : [];
        const firstVar = variants[0] ?? {};
        const price = parseNumericPrice(firstVar.price ?? 0);
        const title = String(p.title ?? '').trim();
        if (!title || !Number.isFinite(price) || price <= 0) return null;
        const images = Array.isArray(p.images) ? (p.images as Record<string, unknown>[]) : [];
        const handle = String(p.handle ?? p.id ?? '');
        const base = connector.baseUrl.replace(/\/+$/, '');
        return {
          externalId: String(p.id ?? handle),
          title,
          brand: String(p.vendor ?? title.split(' ')[0] ?? 'Generic'),
          categorySlug:
            String(p.product_type ?? 'electronics')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-') || 'electronics',
          description: stripHtml(String(p.body_html ?? title)),
          price,
          currency: normalizeCurrency(firstVar.price_currency ?? p.currency, defaultCurrency),
          sellerName: String(p.vendor ?? connector.name),
          sellerLocation: `${connector.countryCode} Shopify Store`,
          countryCode: connector.countryCode,
          productUrl: handle ? `${base}/products/${handle}` : connector.baseUrl,
          imageUrl: sanitizeOptionalImageUrl(images[0]?.src),
          condition: 'new',
          availability: firstVar.available === false ? 'out_of_stock' : 'in_stock',
        };
      })
      .filter((x): x is NormalizedConnectorItem => Boolean(x))
      .slice(0, connector.maxProductsPerScan);
  },
};

// 4. WooCommerce Store API Adapter
export const woocommerceAdapter: ConnectorAdapter = {
  id: 'woocommerce_store',
  label: 'WooCommerce Store API Integration',
  supportedFormats: ['woocommerce_store'],
  supports(format) {
    return format === 'woocommerce_store';
  },
  parse(connector, bodyText) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyText);
    } catch {
      return [];
    }
    const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
    const products = Array.isArray(parsedJson) ? (parsedJson as Record<string, unknown>[]) : [];
    return products
      .map((p): NormalizedConnectorItem | null => {
        const prices = (p.prices ?? {}) as Record<string, unknown>;
        const minorUnit = Number(prices.currency_minor_unit ?? 0);
        const rawPrice = parseNumericPrice(prices.price ?? p.price ?? 0);
        const price = minorUnit > 0 ? rawPrice / Math.pow(10, minorUnit) : rawPrice;
        const title = stripHtml(String(p.name ?? ''));
        if (!title || !Number.isFinite(price) || price <= 0) return null;
        const images = Array.isArray(p.images) ? (p.images as Record<string, unknown>[]) : [];
        const categories = Array.isArray(p.categories) ? (p.categories as Record<string, unknown>[]) : [];
        return {
          externalId: String(p.id ?? p.sku ?? title),
          title,
          brand: String(p.brand ?? title.split(' ')[0] ?? 'Generic'),
          categorySlug: String(categories[0]?.slug ?? 'electronics'),
          description: stripHtml(String(p.short_description ?? p.description ?? title)),
          price,
          currency: normalizeCurrency(prices.currency_code, defaultCurrency),
          sellerName: connector.name,
          sellerLocation: `${connector.countryCode} WooCommerce Store`,
          countryCode: connector.countryCode,
          productUrl: String(p.permalink ?? connector.baseUrl),
          imageUrl: sanitizeOptionalImageUrl(images[0]?.src),
          condition: 'new',
          availability: p.is_in_stock === false ? 'out_of_stock' : 'in_stock',
        };
      })
      .filter((x): x is NormalizedConnectorItem => Boolean(x))
      .slice(0, connector.maxProductsPerScan);
  },
};

// 5. HTML Schema.org JSON-LD Adapter
export const jsonLdAdapter: ConnectorAdapter = {
  id: 'json_ld',
  label: 'Authorized Schema.org JSON-LD',
  supportedFormats: ['json_ld'],
  supports(format, contentType) {
    return format === 'json_ld' || contentType.includes('text/html');
  },
  parse(connector, bodyText) {
    const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
    const ldBlocks = [
      ...bodyText.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    const items: NormalizedConnectorItem[] = [];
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
      const isProduct = nodeType === 'Product' || (Array.isArray(nodeType) && nodeType.includes('Product'));
      if (!isProduct) return;

      const title = String(rec.name ?? '').trim();
      const offersRaw = Array.isArray(rec.offers) ? rec.offers[0] : rec.offers;
      const offer = (offersRaw && typeof offersRaw === 'object' ? offersRaw : {}) as Record<string, unknown>;
      const price = parseNumericPrice(offer.price ?? rec.price ?? 0);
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
        imageUrl: sanitizeOptionalImageUrl(imageVal),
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
  },
};

// 6. Official API & Authorized JSON Feed Adapter (configurable field mappings)
export const jsonApiFeedAdapter: ConnectorAdapter = {
  id: 'json_feed',
  label: 'Official REST API / Authorized JSON Feed',
  supportedFormats: ['official_api_json', 'json_feed'],
  supports(format, contentType) {
    return format === 'official_api_json' || format === 'json_feed' || contentType.includes('application/json');
  },
  parse(connector, bodyText) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyText);
    } catch {
      return [];
    }
    const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
    const cfg = connector.extractionConfig ?? { format: 'json_feed' };
    const rawList = cfg.itemsPath
      ? getNestedField(parsedJson, cfg.itemsPath)
      : Array.isArray(parsedJson)
        ? parsedJson
        : (parsedJson as Record<string, unknown>)?.items ??
          (parsedJson as Record<string, unknown>)?.products ??
          (parsedJson as Record<string, unknown>)?.data ??
          (parsedJson as Record<string, unknown>)?.results;

    if (!Array.isArray(rawList)) return [];

    return rawList
      .map((entry, idx): NormalizedConnectorItem | null => {
        if (!entry || typeof entry !== 'object') return null;
        const rec = entry as Record<string, unknown>;
        const title = String(getNestedField(rec, cfg.titleField) ?? rec.title ?? rec.name ?? '').trim();
        const price = parseNumericPrice(
          getNestedField(rec, cfg.priceField) ?? rec.price ?? rec.currentPrice ?? rec.amount ?? 0,
        );
        const productUrl = String(
          getNestedField(rec, cfg.urlField) ?? rec.productUrl ?? rec.url ?? rec.permalink ?? rec.link ?? '',
        ).trim();

        if (!title || !Number.isFinite(price) || price <= 0 || !productUrl) return null;

        return {
          externalId: String(
            getNestedField(rec, cfg.idField) ?? rec.externalId ?? rec.id ?? rec.sku ?? `item-${idx}`,
          ),
          title,
          brand: String(getNestedField(rec, cfg.brandField) ?? rec.brand ?? title.split(' ')[0] ?? 'Generic'),
          categorySlug: String(
            getNestedField(rec, cfg.categoryField) ?? rec.categorySlug ?? rec.category ?? 'electronics',
          ),
          description: stripHtml(
            String(
              getNestedField(rec, cfg.descriptionField) ?? rec.description ?? `${title} from ${connector.name}`,
            ),
          ),
          price,
          currency: normalizeCurrency(
            getNestedField(rec, cfg.currencyField) ?? rec.currency ?? rec.currencyCode,
            defaultCurrency,
          ),
          sellerName: String(getNestedField(rec, cfg.sellerField) ?? rec.sellerName ?? connector.name),
          sellerLocation: String(rec.sellerLocation ?? `${connector.countryCode} Store`),
          countryCode: connector.countryCode,
          productUrl,
          imageUrl: sanitizeOptionalImageUrl(getNestedField(rec, cfg.imageField) ?? rec.imageUrl ?? rec.image),
          condition: normalizeCondition(getNestedField(rec, cfg.conditionField) ?? rec.condition),
          availability: normalizeAvailability(getNestedField(rec, cfg.availabilityField) ?? rec.availability),
        };
      })
      .filter((x): x is NormalizedConnectorItem => Boolean(x))
      .slice(0, connector.maxProductsPerScan);
  },
};

// 7. Merchant-Submitted Multi-Format Feed Adapter (auto-detects JSON, XML, or CSV)
export const merchantFeedAdapter: ConnectorAdapter = {
  id: 'merchant_feed',
  label: 'Merchant-Submitted Product Feed (Auto JSON / XML / CSV)',
  supportedFormats: ['merchant_feed'],
  supports(format) {
    return format === 'merchant_feed';
  },
  parse(connector, bodyText, contentType) {
    const trimmed = bodyText.trim();
    if (!trimmed) return [];
    if (contentType.includes('xml') || trimmed.startsWith('<?xml') || trimmed.startsWith('<rss') || trimmed.startsWith('<feed') || trimmed.startsWith('<products')) {
      return xmlFeedAdapter.parse(connector, bodyText, 'application/xml');
    }
    if (contentType.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return jsonApiFeedAdapter.parse(connector, bodyText, 'application/json');
    }
    return csvFeedAdapter.parse(connector, bodyText, 'text/csv');
  },
};

export const CONNECTOR_ADAPTERS: readonly ConnectorAdapter[] = [
  merchantFeedAdapter,
  xmlFeedAdapter,
  csvFeedAdapter,
  shopifyAdapter,
  woocommerceAdapter,
  jsonLdAdapter,
  jsonApiFeedAdapter,
];

export function resolveConnectorAdapter(
  format: ConnectorExtractionFormat,
  contentType: string,
): ConnectorAdapter {
  const exact = CONNECTOR_ADAPTERS.find((a) => a.supportedFormats.includes(format));
  if (exact) return exact;
  const byContent = CONNECTOR_ADAPTERS.find((a) => a.supports(format, contentType.toLowerCase()));
  return byContent ?? jsonApiFeedAdapter;
}

export function extractItemsWithAdapter(
  connector: MarketplaceConnector,
  bodyText: string,
  contentType: string,
): { adapter: ConnectorAdapter; items: NormalizedConnectorItem[] } {
  const format = connector.extractionConfig?.format ?? 'json_feed';
  const ct = (contentType || '').toLowerCase();

  // For explicit formats other than merchant_feed/json_feed, pick directly; otherwise inspect content-type
  let adapter: ConnectorAdapter;
  if (format === 'merchant_feed') {
    adapter = merchantFeedAdapter;
  } else if (format === 'xml_feed' || ct.includes('xml')) {
    adapter = xmlFeedAdapter;
  } else if (format === 'csv_url' || ct.includes('text/csv')) {
    adapter = csvFeedAdapter;
  } else if (format === 'shopify_json') {
    adapter = shopifyAdapter;
  } else if (format === 'woocommerce_store') {
    adapter = woocommerceAdapter;
  } else if (format === 'json_ld' || ct.includes('text/html')) {
    adapter = jsonLdAdapter;
  } else {
    adapter = resolveConnectorAdapter(format, ct);
  }

  return {
    adapter,
    items: adapter.parse(connector, bodyText, ct),
  };
}
