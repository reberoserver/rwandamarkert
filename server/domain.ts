import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  LandedCostEstimate,
  ListingType,
  PriceAnalyticsSummary,
  ProductListing,
} from '../shared/types.ts';

export function convertCurrency(
  amount: number,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
): number {
  if (!Number.isFinite(amount)) {
    throw new Error('Amount must be a finite number.');
  }
  if (fromCurrency === toCurrency) {
    const target = currencies.find((c) => c.code === toCurrency);
    const decimals = target?.decimalPlaces ?? 0;
    return Number(amount.toFixed(decimals));
  }

  const fromInfo = currencies.find((c) => c.code === fromCurrency);
  const toInfo = currencies.find((c) => c.code === toCurrency);
  if (!fromInfo || !toInfo) {
    throw new Error(`Unsupported currency conversion: ${fromCurrency} -> ${toCurrency}`);
  }

  const amountInRwf = amount / fromInfo.rateFromRwf;
  const converted = amountInRwf * toInfo.rateFromRwf;
  return Number(converted.toFixed(toInfo.decimalPlaces));
}

export interface ExtractedSpecs {
  normalizedTitle: string;
  brand: string;
  storageGb: number | null;
  ramGb: number | null;
  screenInches: number | null;
  weightGrams: number | null;
  volumeMl: number | null;
  modelVariants: string[];
  modelCodes: string[];
  tokens: string[];
}

const KNOWN_BRANDS = [
  'samsung',
  'apple',
  'sony',
  'lg',
  'lenovo',
  'hp',
  'dell',
  'ecoflow',
  'starlink',
  'logitech',
  'kivu',
  'xiaomi',
  'tecno',
  'infinix',
  'hisense',
];

const BRAND_ALIASES: Record<string, string> = {
  'hewlett packard': 'hp',
  'hewlett-packard': 'hp',
  macbook: 'apple',
  iphone: 'apple',
  ipad: 'apple',
  airpods: 'apple',
  galaxy: 'samsung',
  redmi: 'xiaomi',
  poco: 'xiaomi',
  thinkpad: 'lenovo',
  ideapad: 'lenovo',
  bravia: 'sony',
  kivu: 'kivu',
};

const VARIANT_MARKERS = ['ultra', 'pro', 'max', 'plus', 'mini', 'lite', 'fe', 'air'];
const STOP_WORDS = new Set([
  'smartphone',
  'phone',
  'laptop',
  'computer',
  'new',
  'original',
  'sealed',
  'official',
  'rwanda',
  'kigali',
  'with',
  'and',
  'for',
  'the',
  'edition',
  'authorized',
  'feed',
]);

export function normalizeBrandName(rawBrand: string, rawTitle = ''): string {
  const combined = `${rawBrand} ${rawTitle}`.toLowerCase();
  for (const [alias, canonical] of Object.entries(BRAND_ALIASES)) {
    if (new RegExp(`\\b${alias.replace(/[-]/g, '[-\\s]?')}\\b`, 'i').test(combined)) {
      const explicitBrand = KNOWN_BRANDS.find((b) => new RegExp(`\\b${b}\\b`, 'i').test(combined));
      return explicitBrand || canonical;
    }
  }
  const direct = KNOWN_BRANDS.find((b) => new RegExp(`\\b${b}\\b`, 'i').test(combined));
  return direct ?? rawBrand.trim().toLowerCase();
}

export function normalizeProductTitle(rawTitle: string): ExtractedSpecs {
  const cleaned = rawTitle
    .toLowerCase()
    .replace(/hewlett[\s-]+packard/gi, 'hp')
    .replace(/(\d+(?:\.\d+)?)\s*(gb|tb|mb|mah|wh|w|kg|g|ml|l|inch|"|in)\b/gi, '$1$2')
    .replace(/(\d+(?:\.\d+)?)"/g, '$1inch')
    .replace(/[^a-z0-9\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let storageGb: number | null = null;
  const tbMatch = cleaned.match(/\b(\d+(?:\.\d+)?)tb\b/);
  const gbMatches = [...cleaned.matchAll(/\b(\d+)gb\b/g)].map((m) => Number(m[1]));

  const explicitRamMatch = cleaned.match(/\b(\d+)gb\s*(?:ram|memory|ddr\d*|lpddr\d*)\b/);
  const explicitRam = explicitRamMatch ? Number(explicitRamMatch[1]) : null;

  if (tbMatch) {
    storageGb = Math.round(Number(tbMatch[1]) * 1024);
  } else if (gbMatches.length >= 2) {
    storageGb = Math.max(...gbMatches);
  } else if (gbMatches.length === 1) {
    const val = gbMatches[0];
    if (explicitRam !== null && val === explicitRam) {
      storageGb = null;
    } else if (val >= 64) {
      storageGb = val;
    }
  }

  let ramGb: number | null = explicitRam;
  if (ramGb === null && gbMatches.length >= 2) {
    const smallest = Math.min(...gbMatches);
    if (smallest <= 64) ramGb = smallest;
  } else if (ramGb === null && gbMatches.length === 1 && gbMatches[0] <= 32 && tbMatch) {
    ramGb = gbMatches[0];
  }

  let screenInches: number | null = null;
  const screenMatch = cleaned.match(/\b(\d{1,2}(?:\.\d)?)(?:inch|in)\b/);
  if (screenMatch) {
    screenInches = Number(screenMatch[1]);
  }

  let weightGrams: number | null = null;
  const kgMatch = cleaned.match(/\b(\d+(?:\.\d+)?)kg\b/);
  const gMatch = cleaned.match(/\b(\d+(?:\.\d+)?)g\b/);
  if (kgMatch) weightGrams = Math.round(Number(kgMatch[1]) * 1000);
  else if (gMatch) weightGrams = Math.round(Number(gMatch[1]));

  let volumeMl: number | null = null;
  const lMatch = cleaned.match(/\b(\d+(?:\.\d+)?)l\b/);
  const mlMatch = cleaned.match(/\b(\d+)ml\b/);
  if (lMatch) volumeMl = Math.round(Number(lMatch[1]) * 1000);
  else if (mlMatch) volumeMl = Number(mlMatch[1]);

  const tokens = cleaned
    .split(' ')
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));

  const brand = normalizeBrandName('', rawTitle);
  const modelVariants = VARIANT_MARKERS.filter((m) => tokens.includes(m));
  const modelCodes = tokens.filter(
    (t) => /[a-z]/.test(t) && /\d/.test(t) && !/^\d+(?:\.\d+)?(gb|tb|w|wh|g|kg|ml|l|inch|in)$/.test(t),
  );

  return {
    normalizedTitle: cleaned,
    brand,
    storageGb,
    ramGb,
    screenInches,
    weightGrams,
    volumeMl,
    modelVariants,
    modelCodes,
    tokens,
  };
}

export function computeImageSimilarity(imageUrlA?: string, imageUrlB?: string): number | null {
  if (!imageUrlA || !imageUrlB) return null;
  const cleanName = (url: string) => {
    try {
      const parsed = new URL(url, 'https://rwandamarkethub.rw');
      const base = parsed.pathname.split('/').pop() ?? '';
      return base
        .toLowerCase()
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/-\d{3,4}x\d{3,4}/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(' ')
        .filter((t) => t.length > 1 && !/^\d{10,}$/.test(t));
    } catch {
      return [];
    }
  };
  const tokensA = new Set(cleanName(imageUrlA));
  const tokensB = new Set(cleanName(imageUrlB));
  if (tokensA.size === 0 || tokensB.size === 0) return null;
  const overlap = [...tokensA].filter((t) => tokensB.has(t)).length;
  const union = new Set([...tokensA, ...tokensB]).size;
  return Number((overlap / union).toFixed(2));
}

export interface MatchEvaluation {
  compatible: boolean;
  confidence: number;
  shouldGroup: boolean;
  needsHumanReview: boolean;
  imageSimilarity: number | null;
  mismatchReason: string | null;
}

export function computeProductMatchScore(
  titleA: string,
  titleB: string,
  options: { imageUrlA?: string; imageUrlB?: string } = {},
): MatchEvaluation {
  const specA = normalizeProductTitle(titleA);
  const specB = normalizeProductTitle(titleB);
  const imageSimilarity = computeImageSimilarity(options.imageUrlA, options.imageUrlB);

  // Strict specification compatibility checks — never combine materially different specs
  if (specA.brand && specB.brand && specA.brand !== specB.brand) {
    return {
      compatible: false,
      confidence: 0,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Brand mismatch (${specA.brand} vs ${specB.brand})`,
    };
  }

  if (specA.storageGb !== null && specB.storageGb !== null && specA.storageGb !== specB.storageGb) {
    return {
      compatible: false,
      confidence: 0.15,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Storage capacity mismatch (${specA.storageGb}GB vs ${specB.storageGb}GB)`,
    };
  }

  if (specA.ramGb !== null && specB.ramGb !== null && specA.ramGb !== specB.ramGb) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Memory mismatch (${specA.ramGb}GB vs ${specB.ramGb}GB)`,
    };
  }

  if (specA.screenInches !== null && specB.screenInches !== null && specA.screenInches !== specB.screenInches) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Screen size mismatch (${specA.screenInches}" vs ${specB.screenInches}")`,
    };
  }

  if (specA.weightGrams !== null && specB.weightGrams !== null && specA.weightGrams !== specB.weightGrams) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Weight/pack size mismatch (${specA.weightGrams}g vs ${specB.weightGrams}g)`,
    };
  }

  if (specA.volumeMl !== null && specB.volumeMl !== null && specA.volumeMl !== specB.volumeMl) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Volume size mismatch (${specA.volumeMl}ml vs ${specB.volumeMl}ml)`,
    };
  }

  const variantsA = [...specA.modelVariants].sort().join(',');
  const variantsB = [...specB.modelVariants].sort().join(',');
  if (variantsA !== variantsB) {
    return {
      compatible: false,
      confidence: 0.25,
      shouldGroup: false,
      needsHumanReview: false,
      imageSimilarity,
      mismatchReason: `Model tier mismatch (${variantsA || 'standard'} vs ${variantsB || 'standard'})`,
    };
  }

  if (specA.modelCodes.length > 0 && specB.modelCodes.length > 0) {
    const overlap = specA.modelCodes.some((c) => specB.modelCodes.includes(c));
    if (!overlap) {
      return {
        compatible: false,
        confidence: 0.1,
        shouldGroup: false,
        needsHumanReview: false,
        imageSimilarity,
        mismatchReason: `Model code mismatch (${specA.modelCodes.join(',')} vs ${specB.modelCodes.join(',')})`,
      };
    }
  }

  const setA = new Set(specA.tokens);
  const setB = new Set(specB.tokens);
  const intersection = [...setA].filter((t) => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union === 0 ? 0 : intersection / union;

  let bonus = 0;
  if (specA.brand && specA.brand === specB.brand) bonus += 0.12;
  if (specA.storageGb !== null && specA.storageGb === specB.storageGb) bonus += 0.12;
  if (specA.ramGb !== null && specA.ramGb === specB.ramGb) bonus += 0.08;
  if (specA.modelCodes.some((c) => specB.modelCodes.includes(c))) bonus += 0.14;
  if (imageSimilarity !== null && imageSimilarity >= 0.5) bonus += 0.06;

  const confidence = Number(Math.min(0.99, jaccard + bonus).toFixed(2));
  const shouldGroup = confidence >= 0.68;
  const needsHumanReview = confidence >= 0.48 && confidence < 0.78;

  return {
    compatible: true,
    confidence,
    shouldGroup,
    needsHumanReview,
    imageSimilarity,
    mismatchReason: null,
  };
}

export function canonicalizeProductUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith('utm_') || key === 'fbclid' || key === 'gclid' || key === 'ref') {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hash = '';
    return `${parsed.origin.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function detectDuplicateListing(
  candidate: {
    marketplaceId: string;
    externalListingId?: string;
    productUrl: string;
    sellerName: string;
    rawTitle: string;
  },
  existingListings: ProductListing[],
): ProductListing | null {
  if (candidate.externalListingId) {
    const byExt = existingListings.find(
      (l) => l.marketplaceId === candidate.marketplaceId && l.externalListingId === candidate.externalListingId,
    );
    if (byExt) return byExt;
  }

  const candUrl = canonicalizeProductUrl(candidate.productUrl);
  const byUrl = existingListings.find((l) => canonicalizeProductUrl(l.productUrl) === candUrl);
  if (byUrl) return byUrl;

  const normSeller = candidate.sellerName.trim().toLowerCase();
  const normTitle = normalizeProductTitle(candidate.rawTitle).normalizedTitle;
  return (
    existingListings.find(
      (l) =>
        l.sellerName.trim().toLowerCase() === normSeller &&
        normalizeProductTitle(l.rawTitle).normalizedTitle === normTitle,
    ) ?? null
  );
}

export function isListingAvailableInCountry(
  listing: Pick<ProductListing, 'countryCode' | 'sellerCountryCode' | 'availableCountries'>,
  countryCode?: CountryCode | '',
): boolean {
  if (!countryCode) return true;
  if (listing.sellerCountryCode === countryCode || listing.countryCode === countryCode) {
    return true;
  }
  return Array.isArray(listing.availableCountries) && listing.availableCountries.includes(countryCode);
}

export function computeLandedCostEstimate(
  listing: ProductListing,
  targetCountry: CountryRegion | undefined,
  targetCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
  deliveryDestinations: DeliveryDestination[],
): LandedCostEstimate {
  const decimals = currencies.find((c) => c.code === targetCurrency)?.decimalPlaces ?? 0;
  const round = (n: number) => Number(n.toFixed(decimals));
  const itemPriceDisplay = convertCurrency(listing.currentPrice, listing.currencyCode, targetCurrency, currencies);

  const destinationCode = targetCountry?.code ?? listing.countryCode;
  const sellerCountry = listing.sellerCountryCode || listing.countryCode;
  const isCrossBorder = Boolean(
    sellerCountry !== destinationCode ||
      listing.listingType === 'cross_border' ||
      listing.listingType === 'international_import',
  );

  const matchingZones = deliveryDestinations.filter(
    (d) => d.isActive && d.countryCode === destinationCode,
  );
  const preferredZone =
    matchingZones.find((z) =>
      isCrossBorder ? z.regionType === 'cross_border' || z.regionType === 'international_hub' : z.regionType === 'domestic',
    ) ?? matchingZones[0];

  const shippingFeeDisplay = preferredZone
    ? convertCurrency(preferredZone.baseShippingFee, preferredZone.currencyCode, targetCurrency, currencies)
    : 0;

  let importDutyDisplay = 0;
  let vatDisplay = 0;
  let clearingFeeDisplay = 0;
  const taxConfig = targetCountry?.taxConfig ?? {
    vatRatePercent: 18,
    importDutyPercent: 25,
    clearingFeeUsd: 15,
    taxLabel: 'VAT',
  };

  if (isCrossBorder) {
    importDutyDisplay = round(itemPriceDisplay * (taxConfig.importDutyPercent / 100));
    clearingFeeDisplay =
      taxConfig.clearingFeeUsd > 0
        ? convertCurrency(taxConfig.clearingFeeUsd, 'USD', targetCurrency, currencies)
        : 0;
    const dutiableBase = itemPriceDisplay + importDutyDisplay + clearingFeeDisplay;
    vatDisplay = round(dutiableBase * (taxConfig.vatRatePercent / 100));
  }

  const totalLandedDisplay = round(
    itemPriceDisplay + shippingFeeDisplay + importDutyDisplay + vatDisplay + clearingFeeDisplay,
  );

  return {
    itemPriceDisplay,
    shippingFeeDisplay,
    importDutyDisplay,
    vatDisplay,
    clearingFeeDisplay,
    totalLandedDisplay,
    currencyCode: targetCurrency,
    isCrossBorder,
    taxLabel: taxConfig.taxLabel,
  };
}

export function computePriceAnalytics(
  listings: ProductListing[],
  targetCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
  targetCountryCode?: CountryCode | '',
): PriceAnalyticsSummary {
  const activeListings = listings.filter(
    (l) => l.isApproved && l.availability !== 'unavailable' && l.availability !== 'out_of_stock',
  );

  if (activeListings.length === 0) {
    return {
      cheapestListingId: null,
      cheapestPrice: null,
      averagePrice: null,
      highestPrice: null,
      priceSpreadPercent: 0,
      outlierListingIds: [],
      targetCurrency,
      localOfferCount: 0,
      deliverableOfferCount: 0,
    };
  }

  const converted = activeListings.map((l) => ({
    id: l.id,
    price: convertCurrency(l.currentPrice, l.currencyCode, targetCurrency, currencies),
  }));

  converted.sort((a, b) => a.price - b.price);
  const cheapest = converted[0];
  const highest = converted[converted.length - 1];
  const sum = converted.reduce((acc, item) => acc + item.price, 0);
  const decimals = currencies.find((c) => c.code === targetCurrency)?.decimalPlaces ?? 0;
  const averagePrice = Number((sum / converted.length).toFixed(decimals));

  const priceSpreadPercent =
    cheapest.price > 0
      ? Number((((highest.price - cheapest.price) / cheapest.price) * 100).toFixed(1))
      : 0;

  const outlierListingIds =
    converted.length >= 2
      ? converted.filter((item) => item.price > averagePrice * 1.3).map((item) => item.id)
      : [];

  const localOfferCount = targetCountryCode
    ? activeListings.filter((l) => (l.sellerCountryCode || l.countryCode) === targetCountryCode).length
    : activeListings.length;

  const deliverableOfferCount = targetCountryCode
    ? activeListings.filter((l) => isListingAvailableInCountry(l, targetCountryCode)).length
    : activeListings.length;

  return {
    cheapestListingId: cheapest.id,
    cheapestPrice: cheapest.price,
    averagePrice,
    highestPrice: highest.price,
    priceSpreadPercent,
    outlierListingIds,
    targetCurrency,
    localOfferCount,
    deliverableOfferCount,
  };
}

export interface ParsedCsvRow {
  title: string;
  brand: string;
  categorySlug: string;
  price: number;
  currencyCode: CurrencyCode;
  condition: 'new' | 'refurbished' | 'used';
  stockQuantity: number;
  productUrl: string;
  description: string;
  listingType?: ListingType;
  availableCountries?: CountryCode[];
  deliveryDestinations?: string[];
}

export interface CsvParseResult {
  rows: ParsedCsvRow[];
  errors: string[];
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseCsvListings(csvText: string): CsvParseResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { rows: [], errors: ['CSV must contain a header row and at least one product row.'] };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (name: string) => headers.indexOf(name);

  if (idx('title') === -1 || idx('price') === -1) {
    return {
      rows: [],
      errors: ['Missing required CSV columns: "title" and "price" are mandatory.'],
    };
  }

  const rows: ParsedCsvRow[] = [];
  const errors: string[] = [];
  const allowedCurrencies: CurrencyCode[] = ['RWF', 'USD', 'KES', 'UGX', 'TZS', 'BIF', 'CDF'];
  const allowedConditions = ['new', 'refurbished', 'used'] as const;
  const allowedListingTypes: ListingType[] = [
    'local_stock',
    'cross_border',
    'international_import',
    'authorized_feed',
  ];

  for (let lineIdx = 1; lineIdx < lines.length; lineIdx++) {
    const cols = splitCsvLine(lines[lineIdx]);
    const title = cols[idx('title')] ?? '';
    const priceRaw = cols[idx('price')] ?? '';
    const price = Number(priceRaw.replace(/,/g, ''));

    if (!title || title.length < 3) {
      errors.push(`Row ${lineIdx + 1}: Product title must be at least 3 characters.`);
      continue;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push(`Row ${lineIdx + 1}: Invalid price "${priceRaw}".`);
      continue;
    }

    const rawCurrency = (cols[idx('currency')] ?? 'RWF').toUpperCase() as CurrencyCode;
    const currencyCode = allowedCurrencies.includes(rawCurrency) ? rawCurrency : 'RWF';

    const rawCond = (cols[idx('condition')] ?? 'new').toLowerCase();
    const condition = (allowedConditions as readonly string[]).includes(rawCond)
      ? (rawCond as 'new' | 'refurbished' | 'used')
      : 'new';

    const rawStock = Number(cols[idx('stock')] ?? '10');
    const stockQuantity = Number.isFinite(rawStock) && rawStock >= 0 ? Math.floor(rawStock) : 10;

    const rawUrl = cols[idx('url')] ?? 'https://rwandamarkethub.rw';
    const urlCheck = validateSafeExternalUrl(rawUrl, { allowLocalhost: false });
    if (!urlCheck.valid) {
      errors.push(`Row ${lineIdx + 1}: Invalid URL (${urlCheck.reason}).`);
      continue;
    }

    const rawListingType = (cols[idx('listing_type')] ?? '').toLowerCase() as ListingType;
    const listingType = allowedListingTypes.includes(rawListingType) ? rawListingType : undefined;

    const rawAvailCountries = cols[idx('available_countries')] ?? '';
    const availableCountries = rawAvailCountries
      ? rawAvailCountries
          .split(/[;|]/)
          .map((c) => c.trim().toUpperCase())
          .filter((c) => c.length >= 2 && c.length <= 3)
      : undefined;

    const rawDelivery = cols[idx('delivery_destinations')] ?? '';
    const deliveryDestinations = rawDelivery
      ? rawDelivery
          .split(/[;|]/)
          .map((d) => d.trim())
          .filter(Boolean)
      : undefined;

    rows.push({
      title,
      brand: cols[idx('brand')] || 'Generic',
      categorySlug: cols[idx('category')] || 'electronics',
      price,
      currencyCode,
      condition,
      stockQuantity,
      productUrl: rawUrl,
      description: cols[idx('description')] || `${title} verified vendor listing.`,
      listingType,
      availableCountries,
      deliveryDestinations,
    });
  }

  return { rows, errors };
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice('::ffff:'.length));
  }
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }

  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  return false;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  if (isPrivateOrReservedIp(lower)) return true;
  // Block integer/hex/octal obfuscated IPv4 hostnames like http://2130706433 or http://0x7f000001
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(lower)) {
    return true;
  }
  return false;
}

export function validateSafeExternalUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean; allowedHosts?: string[] } = {},
): { valid: boolean; reason?: string; parsed?: URL } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Only http and https URLs are permitted.' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'Embedded URL credentials are not permitted.' };
    }
    if (!options.allowLocalhost && isPrivateOrLoopbackHost(parsed.hostname)) {
      return { valid: false, reason: 'Private, loopback, and metadata addresses are blocked.' };
    }
    if (options.allowedHosts && options.allowedHosts.length > 0) {
      const host = parsed.hostname.toLowerCase();
      const allowed = options.allowedHosts.some(
        (h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`),
      );
      if (!allowed) {
        return { valid: false, reason: `Host "${host}" is not in connector allowlist.` };
      }
    }
    return { valid: true, parsed };
  } catch {
    return { valid: false, reason: 'Malformed URL.' };
  }
}

export async function resolveAndValidateExternalUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean; allowedHosts?: string[] } = {},
): Promise<{ valid: boolean; reason?: string; parsed?: URL }> {
  const syntactic = validateSafeExternalUrl(rawUrl, options);
  if (!syntactic.valid || !syntactic.parsed) return syntactic;

  if (options.allowLocalhost) return syntactic;

  const host = syntactic.parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { valid: false, reason: 'Target IP address resolves to a private or reserved network.' };
    }
    return syntactic;
  }

  try {
    const addresses = await dns.lookup(host, { all: true });
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr.address)) {
        return {
          valid: false,
          reason: `DNS resolution blocked: "${host}" resolves to non-public address ${addr.address}.`,
        };
      }
    }
  } catch {
    // Let subsequent fetch handle unreachable host honestly if DNS fails
  }
  return syntactic;
}

export async function safeFetchExternal(
  rawUrl: string,
  init: RequestInit & { timeoutMs?: number } = {},
  options: { allowLocalhost?: boolean; allowedHosts?: string[]; maxRedirects?: number } = {},
): Promise<globalThis.Response> {
  const maxRedirects = options.maxRedirects ?? 3;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await resolveAndValidateExternalUrl(currentUrl, options);
    if (!check.valid) {
      throw new Error(`SSRF check blocked outbound request: ${check.reason}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 8000);
    try {
      const resp = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: init.signal ?? controller.signal,
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) {
          throw new Error(`HTTP ${resp.status} redirect missing Location header.`);
        }
        if (hop === maxRedirects) {
          throw new Error(`Too many HTTP redirects (>${maxRedirects}).`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      return resp;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Exceeded maximum safe redirect hops.');
}
