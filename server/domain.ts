import type {
  CurrencyCode,
  CurrencyInfo,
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

  // rateFromRwf represents how many units of `code` equal 1 RWF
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
  modelVariants: string[];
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

const VARIANT_MARKERS = ['ultra', 'pro', 'max', 'plus', 'mini', 'lite', 'fe', 'air'];

export function normalizeProductTitle(rawTitle: string): ExtractedSpecs {
  const cleaned = rawTitle
    .toLowerCase()
    .replace(/(\d+)\s*(gb|tb|mb|mah|wh|w|kg|g|ml|l|inch|"|in)\b/gi, '$1$2')
    .replace(/[^a-z0-9\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let storageGb: number | null = null;
  const tbMatch = cleaned.match(/\b(\d+(?:\.\d+)?)tb\b/);
  const gbMatches = [...cleaned.matchAll(/\b(\d+)gb\b/g)].map((m) => Number(m[1]));

  if (tbMatch) {
    storageGb = Math.round(Number(tbMatch[1]) * 1024);
  } else if (gbMatches.length > 0) {
    // Larger GB number is typically storage (e.g., 16GB RAM + 512GB SSD -> 512GB storage)
    storageGb = Math.max(...gbMatches);
  }

  let ramGb: number | null = null;
  if (gbMatches.length >= 2) {
    ramGb = Math.min(...gbMatches);
  } else {
    const ramMatch = cleaned.match(/\b(\d+)gb\s*(?:ram|memory)\b/);
    if (ramMatch) ramGb = Number(ramMatch[1]);
  }

  let screenInches: number | null = null;
  const screenMatch = cleaned.match(/\b(\d{2}(?:\.\d)?)(?:inch|in)\b/);
  if (screenMatch) {
    screenInches = Number(screenMatch[1]);
  }

  let weightGrams: number | null = null;
  const kgMatch = cleaned.match(/\b(\d+(?:\.\d+)?)kg\b/);
  const gMatch = cleaned.match(/\b(\d+)g\b/);
  if (kgMatch) weightGrams = Math.round(Number(kgMatch[1]) * 1000);
  else if (gMatch) weightGrams = Number(gMatch[1]);

  const tokens = cleaned
    .split(' ')
    .filter((t) => t.length > 1 && !['smartphone', 'laptop', 'new', 'original', 'rwanda', 'kigali', 'with', 'and', 'for'].includes(t));

  const brand = KNOWN_BRANDS.find((b) => tokens.includes(b)) ?? '';
  const modelVariants = VARIANT_MARKERS.filter((m) => tokens.includes(m));

  return {
    normalizedTitle: cleaned,
    brand,
    storageGb,
    ramGb,
    screenInches,
    weightGrams,
    modelVariants,
    tokens,
  };
}

export interface MatchEvaluation {
  compatible: boolean;
  confidence: number;
  shouldGroup: boolean;
  mismatchReason: string | null;
}

export function computeProductMatchScore(titleA: string, titleB: string): MatchEvaluation {
  const specA = normalizeProductTitle(titleA);
  const specB = normalizeProductTitle(titleB);

  // Strict specification compatibility checks — never combine materially different specs
  if (specA.brand && specB.brand && specA.brand !== specB.brand) {
    return {
      compatible: false,
      confidence: 0,
      shouldGroup: false,
      mismatchReason: `Brand mismatch (${specA.brand} vs ${specB.brand})`,
    };
  }

  if (specA.storageGb !== null && specB.storageGb !== null && specA.storageGb !== specB.storageGb) {
    return {
      compatible: false,
      confidence: 0.15,
      shouldGroup: false,
      mismatchReason: `Storage capacity mismatch (${specA.storageGb}GB vs ${specB.storageGb}GB)`,
    };
  }

  if (specA.ramGb !== null && specB.ramGb !== null && specA.ramGb !== specB.ramGb) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      mismatchReason: `Memory mismatch (${specA.ramGb}GB vs ${specB.ramGb}GB)`,
    };
  }

  if (specA.screenInches !== null && specB.screenInches !== null && specA.screenInches !== specB.screenInches) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      mismatchReason: `Screen size mismatch (${specA.screenInches}" vs ${specB.screenInches}")`,
    };
  }

  if (specA.weightGrams !== null && specB.weightGrams !== null && specA.weightGrams !== specB.weightGrams) {
    return {
      compatible: false,
      confidence: 0.2,
      shouldGroup: false,
      mismatchReason: `Weight/pack size mismatch (${specA.weightGrams}g vs ${specB.weightGrams}g)`,
    };
  }

  // Model variant markers must match when at least one title carries a tier marker like ultra/pro/max
  const variantsA = specA.modelVariants.sort().join(',');
  const variantsB = specB.modelVariants.sort().join(',');
  if (variantsA !== variantsB) {
    return {
      compatible: false,
      confidence: 0.25,
      shouldGroup: false,
      mismatchReason: `Model tier mismatch (${variantsA || 'standard'} vs ${variantsB || 'standard'})`,
    };
  }

  // Check alphanumeric model numbers like s24, xm5, m3, s23, xm4
  const modelCodesA = specA.tokens.filter((t) => /[a-z]/.test(t) && /\d/.test(t) && !/^\d+(gb|tb|w|wh|g|kg)$/.test(t));
  const modelCodesB = specB.tokens.filter((t) => /[a-z]/.test(t) && /\d/.test(t) && !/^\d+(gb|tb|w|wh|g|kg)$/.test(t));
  if (modelCodesA.length > 0 && modelCodesB.length > 0) {
    const overlap = modelCodesA.some((c) => modelCodesB.includes(c));
    if (!overlap) {
      return {
        compatible: false,
        confidence: 0.1,
        shouldGroup: false,
        mismatchReason: `Model code mismatch (${modelCodesA.join(',')} vs ${modelCodesB.join(',')})`,
      };
    }
  }

  const setA = new Set(specA.tokens);
  const setB = new Set(specB.tokens);
  const intersection = [...setA].filter((t) => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union === 0 ? 0 : intersection / union;

  // Boost when core model codes and brand align
  let bonus = 0;
  if (specA.brand && specA.brand === specB.brand) bonus += 0.12;
  if (specA.storageGb !== null && specA.storageGb === specB.storageGb) bonus += 0.12;
  if (modelCodesA.some((c) => modelCodesB.includes(c))) bonus += 0.14;

  const confidence = Number(Math.min(0.99, jaccard + bonus).toFixed(2));
  return {
    compatible: true,
    confidence,
    shouldGroup: confidence >= 0.68,
    mismatchReason: null,
  };
}

export function computePriceAnalytics(
  listings: ProductListing[],
  targetCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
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

  // Flag unusually expensive listings (> 30% above market average when >= 2 sellers)
  const outlierListingIds =
    converted.length >= 2
      ? converted.filter((item) => item.price > averagePrice * 1.3).map((item) => item.id)
      : [];

  return {
    cheapestListingId: cheapest.id,
    cheapestPrice: cheapest.price,
    averagePrice,
    highestPrice: highest.price,
    priceSpreadPercent,
    outlierListingIds,
    targetCurrency,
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
  const allowedCurrencies: CurrencyCode[] = ['RWF', 'USD', 'KES', 'UGX', 'TZS'];
  const allowedConditions = ['new', 'refurbished', 'used'] as const;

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
    });
  }

  return { rows, errors };
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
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
