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
  manufacturer: string;
  gtin: string | null;
  modelNumber: string | null;
  storageGb: number | null;
  ramGb: number | null;
  screenInches: number | null;
  sizeLabel: string | null;
  weightGrams: number | null;
  volumeMl: number | null;
  color: string | null;
  packaging: string | null;
  packCount: number | null;
  connectivityVariant: string | null;
  conditionHint: 'new' | 'refurbished' | 'used' | null;
  modelVariants: string[];
  modelCodes: string[];
  variantFingerprint: string;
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
  'anker',
  'ugreen',
  'garmin',
  'huawei',
  'nokia',
  'google',
  'asus',
  'acer',
  'canon',
  'nikon',
  'jbl',
  'bose',
  'philips',
  'inyange',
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
  pixel: 'google',
  elitebook: 'hp',
  pavilion: 'hp',
  inspiron: 'dell',
  latitude: 'dell',
  xps: 'dell',
};

const BRAND_TO_MANUFACTURER: Record<string, string> = {
  samsung: 'samsung electronics',
  apple: 'apple inc',
  sony: 'sony corporation',
  lg: 'lg electronics',
  lenovo: 'lenovo group',
  hp: 'hp inc',
  dell: 'dell technologies',
  ecoflow: 'ecoflow technology',
  starlink: 'spacex starlink',
  logitech: 'logitech international',
  xiaomi: 'xiaomi corporation',
  tecno: 'transsion holdings',
  infinix: 'transsion holdings',
  hisense: 'hisense group',
  google: 'google llc',
  huawei: 'huawei technologies',
  kivu: 'kivu roasters',
  anker: 'anker innovations',
  ugreen: 'ugreen group',
  jbl: 'harman international',
};

const VARIANT_MARKERS = [
  'ultra',
  'pro',
  'max',
  'plus',
  'mini',
  'lite',
  'fe',
  'air',
  'se',
  'fold',
  'flip',
  'slim',
];

const COLOR_ALIASES: Record<string, string> = {
  'titanium black': 'black',
  'phantom black': 'black',
  'space black': 'black',
  'obsidian black': 'black',
  'midnight black': 'black',
  'matte black': 'black',
  midnight: 'black',
  obsidian: 'black',
  onyx: 'black',
  black: 'black',
  noir: 'black',
  'titanium gray': 'gray',
  'titanium grey': 'gray',
  'space gray': 'gray',
  'space grey': 'gray',
  graphite: 'gray',
  charcoal: 'gray',
  slate: 'gray',
  gray: 'gray',
  grey: 'gray',
  'titanium silver': 'silver',
  starlight: 'silver',
  platinum: 'silver',
  silver: 'silver',
  'titanium violet': 'violet',
  violet: 'violet',
  purple: 'violet',
  lavender: 'violet',
  'titanium yellow': 'yellow',
  yellow: 'yellow',
  amber: 'yellow',
  'titanium blue': 'blue',
  navy: 'blue',
  cobalt: 'blue',
  sapphire: 'blue',
  blue: 'blue',
  bleu: 'blue',
  'titanium green': 'green',
  emerald: 'green',
  olive: 'green',
  mint: 'green',
  green: 'green',
  gold: 'gold',
  champagne: 'gold',
  bronze: 'gold',
  white: 'white',
  ivory: 'white',
  pearl: 'white',
  blanc: 'white',
  red: 'red',
  crimson: 'red',
  pink: 'pink',
  rose: 'pink',
  orange: 'orange',
  titanium: 'titanium',
};

const PACKAGING_CONTAINER_TERMS = [
  'tin',
  'pouch',
  'sachet',
  'bottle',
  'jar',
  'carton',
  'canister',
  'drum',
  'bag',
  'bundle',
  'kit',
];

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
  'kenya',
  'nairobi',
  'uganda',
  'kampala',
  'tanzania',
  'dar',
  'burundi',
  'bujumbura',
  'drc',
  'goma',
  'kinshasa',
  'with',
  'and',
  'for',
  'the',
  'edition',
  'authorized',
  'feed',
  'warranty',
  'direct',
  'import',
]);

/**
 * Validates GTIN-8, UPC-12, EAN-13, and GTIN-14 barcodes using the official GS1 Mod-10 check digit.
 */
export function validateGtin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/[^0-9]/g, '');
  if (![8, 12, 13, 14].includes(digits.length)) return null;
  if (/^0+$/.test(digits)) return null;

  const body = digits.slice(0, -1);
  const expectedCheck = Number(digits[digits.length - 1]);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const num = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? num * 3 : num;
  }
  const computedCheck = (10 - (sum % 10)) % 10;
  return computedCheck === expectedCheck ? digits : null;
}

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

export function normalizeManufacturerName(
  rawManufacturer = '',
  rawBrand = '',
  rawTitle = '',
): string {
  const explicit = rawManufacturer.trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (explicit) {
    for (const [brand, mfr] of Object.entries(BRAND_TO_MANUFACTURER)) {
      if (explicit === brand || explicit.includes(mfr) || explicit.includes(brand)) {
        return mfr;
      }
    }
    return explicit;
  }
  const brand = normalizeBrandName(rawBrand, rawTitle);
  return BRAND_TO_MANUFACTURER[brand] ?? brand;
}

function normalizeColorValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!lower) return null;
  // Sort multi-word aliases before single words
  const keys = Object.keys(COLOR_ALIASES).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (new RegExp(`\\b${key}\\b`, 'i').test(lower)) {
      return COLOR_ALIASES[key];
    }
  }
  return null;
}

function extractPackagingInfo(rawText: string): { packaging: string | null; packCount: number | null } {
  const lower = rawText.toLowerCase();
  let packCount: number | null = null;

  const packPatterns: RegExp[] = [
    /\b(?:pack\s*of|set\s*of|box\s*of|case\s*of|carton\s*of)\s*(\d{1,3})\b/i,
    /\b(\d{1,3})\s*[-]?\s*(?:pack|pk|pcs|pieces|units|count|ct)\b/i,
    /\b(\d{1,3})\s*x\s*\d+(?:\.\d+)?\s*(?:g|kg|ml|l|oz)\b/i,
  ];
  for (const rx of packPatterns) {
    const m = lower.match(rx);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 1 && n <= 500) {
        packCount = n;
        break;
      }
    }
  }
  if (packCount === null) {
    if (/\btwin\s*pack\b|\bdouble\s*pack\b|\bduo\s*pack\b/i.test(lower)) packCount = 2;
    else if (/\btriple\s*pack\b/i.test(lower)) packCount = 3;
    else if (/\bsingle\s*(?:pack|unit)\b/i.test(lower)) packCount = 1;
  }

  let packaging: string | null = null;
  for (const term of PACKAGING_CONTAINER_TERMS) {
    if (new RegExp(`\\b${term}\\b`, 'i').test(lower)) {
      packaging = term;
      break;
    }
  }
  return { packaging, packCount };
}

function extractSizeLabel(rawText: string): string | null {
  const lower = rawText.toLowerCase();
  // Watch/hardware millimeter size (e.g., 42mm, 46mm)
  const mmMatch = lower.match(/\b(\d{2,3})\s*mm\b/);
  if (mmMatch) return `${mmMatch[1]}mm`;

  // Dimensions (e.g., 20x30cm, 100x200mm)
  const dimMatch = lower.match(/\b(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(cm|mm|m|in)\b/);
  if (dimMatch) return `${dimMatch[1]}x${dimMatch[2]}${dimMatch[3]}`;

  // Shoe size (EU/US/UK)
  const shoeMatch = lower.match(/\b(eu|us|uk)\s*(\d{1,2}(?:\.5)?)\b/);
  if (shoeMatch) return `${shoeMatch[1].toUpperCase()}-${shoeMatch[2]}`;

  // Explicit apparel size ("size XL", "size M", "(L)")
  const apparelExplicit = lower.match(/\bsize\s*[:\-]?\s*(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl)\b/);
  if (apparelExplicit) return apparelExplicit[1].toUpperCase();

  return null;
}

function extractModelNumber(rawText: string): string | null {
  // Match canonical manufacturer SKU/model numbers (e.g. SM-S928B, WH-1000XM5, EFD330-1024, 910-006556, MR7J3, A3108)
  const hyphenated = rawText.match(/\b([A-Z]{1,4}-[A-Z0-9]{3,10}(?:-[A-Z0-9]{1,6})?|[0-9]{3}-[0-9]{5,7})\b/i);
  if (hyphenated) {
    const candidate = hyphenated[1].toUpperCase();
    if (!/^\d+(?:GB|TB|MB|WH|ML|KG|MM|CM|IN)$/i.test(candidate)) {
      return candidate;
    }
  }
  const explicit = rawText.match(/\b(?:model|sku|part\s*no\.?|mpn)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,18})\b/i);
  if (explicit) {
    return explicit[1].toUpperCase();
  }
  return null;
}

function extractGtinFromText(rawText: string): string | null {
  const labeled = rawText.match(/\b(?:gtin|ean|upc|barcode)\s*[:#\-]?\s*([0-9\-\s]{8,18})\b/i);
  if (labeled) {
    const valid = validateGtin(labeled[1]);
    if (valid) return valid;
  }
  const standalone = rawText.match(/\b(\d{12,14})\b/g);
  if (standalone) {
    for (const token of standalone) {
      const valid = validateGtin(token);
      if (valid) return valid;
    }
  }
  return null;
}

export function normalizeProductTitle(rawTitle: string): ExtractedSpecs {
  const gtin = extractGtinFromText(rawTitle);
  const modelNumber = extractModelNumber(rawTitle);
  const color = normalizeColorValue(rawTitle);
  const { packaging, packCount } = extractPackagingInfo(rawTitle);
  const sizeLabel = extractSizeLabel(rawTitle);

  const lowerRaw = rawTitle.toLowerCase();
  let conditionHint: 'new' | 'refurbished' | 'used' | null = null;
  if (/\b(refurbished|renewed|reconditioned|certified\s+pre[- ]?owned)\b/i.test(lowerRaw)) {
    conditionHint = 'refurbished';
  } else if (/\b(used|second[- ]?hand|pre[- ]?owned|open[- ]?box)\b/i.test(lowerRaw)) {
    conditionHint = 'used';
  }

  let connectivityVariant: string | null = null;
  if (/\b5g\b/i.test(lowerRaw)) connectivityVariant = '5g';
  else if (/\b4g\b|\blte\b/i.test(lowerRaw)) connectivityVariant = '4g';
  else if (/\bwi[- ]?fi\s*\+\s*cellular\b|\bcellular\b/i.test(lowerRaw)) connectivityVariant = 'cellular';
  else if (/\bwi[- ]?fi\s*only\b/i.test(lowerRaw)) connectivityVariant = 'wifi-only';

  const cleaned = lowerRaw
    .replace(/hewlett[\s-]+packard/gi, 'hp')
    .replace(/(\d+(?:\.\d+)?)\s*(gb|tb|mb|mah|wh|w|kg|g|oz|lb|ml|cl|l|inch|"|in)\b/gi, '$1$2')
    .replace(/(\d+(?:\.\d+)?)"/g, '$1inch')
    .replace(/[^a-z0-9\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let storageGb: number | null = null;
  const tbMatch = cleaned.match(/\b(\d+(?:\.\d+)?)tb\b/);
  const gbMatches = [...cleaned.matchAll(/\b(\d+)gb\b/g)].map((m) => Number(m[1]));

  const explicitRamMatch = cleaned.match(/\b(\d+)gb\s*(?:ram|memory|ddr\d*|lpddr\d*|unified)\b/);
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
  const gramMatches = [...cleaned.matchAll(/\b(\d+(?:\.\d+)?)(g|gm|grams?)\b/g)].filter((m) => {
    const val = Number(m[1]);
    const unit = m[2];
    // Never treat cellular network generations (2G, 3G, 4G, 5G) as gram weights
    if (unit === 'g' && Number.isInteger(val) && val >= 2 && val <= 5) {
      return false;
    }
    return true;
  });
  const lbMatch = cleaned.match(/\b(\d+(?:\.\d+)?)lb\b/);
  const ozMatch = cleaned.match(/\b(\d+(?:\.\d+)?)oz\b/);
  if (kgMatch) weightGrams = Math.round(Number(kgMatch[1]) * 1000);
  else if (gramMatches.length > 0) weightGrams = Math.round(Number(gramMatches[0][1]));
  else if (lbMatch) weightGrams = Math.round(Number(lbMatch[1]) * 453.592);
  else if (ozMatch) weightGrams = Math.round(Number(ozMatch[1]) * 28.3495);

  let volumeMl: number | null = null;
  const lMatch = cleaned.match(/\b(\d+(?:\.\d+)?)l\b/);
  const clMatch = cleaned.match(/\b(\d+(?:\.\d+)?)cl\b/);
  const mlMatch = cleaned.match(/\b(\d+)ml\b/);
  if (lMatch) volumeMl = Math.round(Number(lMatch[1]) * 1000);
  else if (clMatch) volumeMl = Math.round(Number(clMatch[1]) * 10);
  else if (mlMatch) volumeMl = Number(mlMatch[1]);

  const tokens = cleaned
    .split(' ')
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));

  const brand = normalizeBrandName('', rawTitle);
  const manufacturer = normalizeManufacturerName('', brand, rawTitle);
  const modelVariants = VARIANT_MARKERS.filter((m) => tokens.includes(m));
  const modelCodes = tokens.filter(
    (t) =>
      /[a-z]/.test(t) &&
      /\d/.test(t) &&
      !/^\d+(?:\.\d+)?(gb|tb|w|wh|g|kg|oz|lb|ml|cl|l|inch|in|mm|cm|hz|mp|mah)$/.test(t) &&
      !/^[45]g$/.test(t),
  );

  const fingerprintParts = [
    brand || 'generic',
    modelNumber ? modelNumber.toLowerCase() : modelCodes[0] || '',
    modelVariants.sort().join('-'),
    storageGb ? `${storageGb}gb` : '',
    ramGb ? `${ramGb}gbram` : '',
    screenInches ? `${screenInches}in` : '',
    sizeLabel ? sizeLabel.toLowerCase() : '',
    weightGrams ? `${weightGrams}g` : '',
    volumeMl ? `${volumeMl}ml` : '',
    packCount && packCount > 1 ? `x${packCount}` : '',
    packaging || '',
    color || '',
    connectivityVariant || '',
  ].filter(Boolean);

  return {
    normalizedTitle: cleaned,
    brand,
    manufacturer,
    gtin,
    modelNumber,
    storageGb,
    ramGb,
    screenInches,
    sizeLabel,
    weightGrams,
    volumeMl,
    color,
    packaging,
    packCount,
    connectivityVariant,
    conditionHint,
    modelVariants,
    modelCodes,
    variantFingerprint: fingerprintParts.join('|'),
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

export interface ProductMatchMetadata {
  manufacturer?: string;
  brand?: string;
  modelNumber?: string;
  gtin?: string;
  color?: string;
  sizeLabel?: string;
  packaging?: string;
  packCount?: number;
  condition?: 'new' | 'refurbished' | 'used';
  specs?: Record<string, string>;
}

export interface MatchEvaluation {
  compatible: boolean;
  confidence: number;
  shouldGroup: boolean;
  needsHumanReview: boolean;
  imageSimilarity: number | null;
  mismatchReason: string | null;
  matchedAttributes?: string[];
  differingAttributes?: string[];
  gtinMatched?: boolean;
}

function mergeTitleWithMeta(title: string, meta?: ProductMatchMetadata): ExtractedSpecs {
  const specsSuffix = meta?.specs
    ? Object.entries(meta.specs)
        .map(([k, v]) => `${k} ${v}`)
        .join(' ')
    : '';
  const combinedTitle = [title, specsSuffix].filter(Boolean).join(' ');
  const parsed = normalizeProductTitle(combinedTitle);

  const brand = meta?.brand ? normalizeBrandName(meta.brand, combinedTitle) : parsed.brand;
  const manufacturer = meta?.manufacturer
    ? normalizeManufacturerName(meta.manufacturer, brand, combinedTitle)
    : parsed.manufacturer || normalizeManufacturerName('', brand, combinedTitle);
  const gtin = validateGtin(meta?.gtin) ?? parsed.gtin;
  const modelNumber = meta?.modelNumber?.trim().toUpperCase() || parsed.modelNumber;
  const color = normalizeColorValue(meta?.color) ?? parsed.color;
  const sizeLabel = meta?.sizeLabel?.trim().toUpperCase() || parsed.sizeLabel;
  const pkgFromMeta = meta?.packaging ? extractPackagingInfo(meta.packaging) : { packaging: null, packCount: null };
  const packaging = pkgFromMeta.packaging ?? (meta?.packaging ? meta.packaging.trim().toLowerCase() : parsed.packaging);
  const packCount = meta?.packCount ?? pkgFromMeta.packCount ?? parsed.packCount;
  const conditionHint = meta?.condition ?? parsed.conditionHint;

  return {
    ...parsed,
    brand,
    manufacturer,
    gtin,
    modelNumber,
    color,
    sizeLabel,
    packaging,
    packCount,
    conditionHint,
  };
}

function normalizeModelSku(code: string): string {
  // Remove regional SIM suffixes like /DS, /SS and punctuation when comparing canonical SKUs
  return code
    .toUpperCase()
    .replace(/\/(DS|SS|DUAL|GLOBAL)$/i, '')
    .replace(/[^A-Z0-9]/g, '');
}

export function computeProductMatchScore(
  titleA: string,
  titleB: string,
  options: {
    imageUrlA?: string;
    imageUrlB?: string;
    metaA?: ProductMatchMetadata;
    metaB?: ProductMatchMetadata;
  } = {},
): MatchEvaluation {
  const specA = mergeTitleWithMeta(titleA, options.metaA);
  const specB = mergeTitleWithMeta(titleB, options.metaB);
  const imageSimilarity = computeImageSimilarity(options.imageUrlA, options.imageUrlB);

  const reject = (confidence: number, mismatchReason: string, diffAttr: string): MatchEvaluation => ({
    compatible: false,
    confidence,
    shouldGroup: false,
    needsHumanReview: false,
    imageSimilarity,
    mismatchReason,
    matchedAttributes: [],
    differingAttributes: [diffAttr],
    gtinMatched: false,
  });

  // 1. GTIN / EAN / UPC conflict check (authoritative product identifier)
  let gtinMatched = false;
  if (specA.gtin && specB.gtin) {
    if (specA.gtin !== specB.gtin) {
      return reject(0.05, `GTIN/EAN/UPC mismatch (${specA.gtin} vs ${specB.gtin})`, 'gtin');
    }
    gtinMatched = true;
  }

  // 2. Manufacturer & Brand compatibility
  if (specA.brand && specB.brand && specA.brand !== specB.brand) {
    return reject(0, `Brand mismatch (${specA.brand} vs ${specB.brand})`, 'brand');
  }
  if (specA.manufacturer && specB.manufacturer && specA.manufacturer !== specB.manufacturer) {
    return reject(0, `Manufacturer mismatch (${specA.manufacturer} vs ${specB.manufacturer})`, 'manufacturer');
  }

  // 3. Explicit Model Number check (e.g., SM-S928B vs SM-S926B)
  if (specA.modelNumber && specB.modelNumber) {
    const skuA = normalizeModelSku(specA.modelNumber);
    const skuB = normalizeModelSku(specB.modelNumber);
    if (skuA !== skuB && !skuA.startsWith(skuB) && !skuB.startsWith(skuA)) {
      return reject(0.1, `Model number mismatch (${specA.modelNumber} vs ${specB.modelNumber})`, 'modelNumber');
    }
  }

  // 4. Storage capacity check (e.g., 256GB vs 512GB)
  if (specA.storageGb !== null && specB.storageGb !== null && specA.storageGb !== specB.storageGb) {
    return reject(
      0.15,
      `Storage capacity mismatch (${specA.storageGb}GB vs ${specB.storageGb}GB)`,
      'storage',
    );
  }

  // 5. RAM / Memory check (e.g., 16GB vs 32GB)
  if (specA.ramGb !== null && specB.ramGb !== null && specA.ramGb !== specB.ramGb) {
    return reject(0.2, `Memory mismatch (${specA.ramGb}GB vs ${specB.ramGb}GB)`, 'ram');
  }

  // 6. Screen size check (e.g., 55" vs 65")
  if (specA.screenInches !== null && specB.screenInches !== null && specA.screenInches !== specB.screenInches) {
    return reject(
      0.2,
      `Screen size mismatch (${specA.screenInches}" vs ${specB.screenInches}")`,
      'screenSize',
    );
  }

  // 7. Physical / Apparel / Watch Case Size check (e.g., 42mm vs 46mm, M vs XL)
  if (specA.sizeLabel && specB.sizeLabel && specA.sizeLabel !== specB.sizeLabel) {
    return reject(0.2, `Size mismatch (${specA.sizeLabel} vs ${specB.sizeLabel})`, 'size');
  }

  // 8. Weight check (e.g., 250g vs 500g vs 1kg)
  if (specA.weightGrams !== null && specB.weightGrams !== null && specA.weightGrams !== specB.weightGrams) {
    return reject(
      0.2,
      `Weight/pack size mismatch (${specA.weightGrams}g vs ${specB.weightGrams}g)`,
      'weight',
    );
  }

  // 9. Volume check (e.g., 500ml vs 1L)
  if (specA.volumeMl !== null && specB.volumeMl !== null && specA.volumeMl !== specB.volumeMl) {
    return reject(0.2, `Volume size mismatch (${specA.volumeMl}ml vs ${specB.volumeMl}ml)`, 'volume');
  }

  // 10. Packaging & Multi-pack quantity check (e.g., 2-pack vs single, tin vs pouch)
  const countA = specA.packCount ?? 1;
  const countB = specB.packCount ?? 1;
  if ((specA.packCount !== null || specB.packCount !== null) && countA !== countB) {
    return reject(
      0.18,
      `Packaging quantity mismatch (pack of ${countA} vs pack of ${countB})`,
      'packaging',
    );
  }
  if (specA.packaging && specB.packaging && specA.packaging !== specB.packaging) {
    return reject(
      0.22,
      `Packaging format mismatch (${specA.packaging} vs ${specB.packaging})`,
      'packaging',
    );
  }

  // 11. Colour check (reject when both listings explicitly specify different colours)
  if (specA.color && specB.color && specA.color !== specB.color) {
    return reject(0.28, `Colour variant mismatch (${specA.color} vs ${specB.color})`, 'color');
  }

  // 12. Model tier / variant markers (e.g., Ultra vs standard, Pro vs Pro Max)
  const variantsA = [...specA.modelVariants].sort().join(',');
  const variantsB = [...specB.modelVariants].sort().join(',');
  if (variantsA !== variantsB) {
    return reject(
      0.25,
      `Model tier mismatch (${variantsA || 'standard'} vs ${variantsB || 'standard'})`,
      'variant',
    );
  }

  // 13. Connectivity variant check (e.g., 4G vs 5G, Wi-Fi only vs Cellular)
  if (
    specA.connectivityVariant &&
    specB.connectivityVariant &&
    specA.connectivityVariant !== specB.connectivityVariant
  ) {
    return reject(
      0.25,
      `Connectivity variant mismatch (${specA.connectivityVariant.toUpperCase()} vs ${specB.connectivityVariant.toUpperCase()})`,
      'connectivity',
    );
  }

  // 14. Condition mismatch check (never treat refurbished/used as equivalent to new)
  if (specA.conditionHint && specB.conditionHint && specA.conditionHint !== specB.conditionHint) {
    return reject(
      0.3,
      `Condition mismatch (${specA.conditionHint} vs ${specB.conditionHint})`,
      'condition',
    );
  }
  if (
    (specA.conditionHint && specA.conditionHint !== 'new' && !specB.conditionHint) ||
    (specB.conditionHint && specB.conditionHint !== 'new' && !specA.conditionHint)
  ) {
    return reject(
      0.32,
      `Condition mismatch (${specA.conditionHint ?? 'new'} vs ${specB.conditionHint ?? 'new'})`,
      'condition',
    );
  }

  // 15. Alphanumeric model code overlap check
  if (specA.modelCodes.length > 0 && specB.modelCodes.length > 0) {
    const overlap = specA.modelCodes.some((c) => specB.modelCodes.includes(c));
    if (!overlap) {
      return reject(
        0.1,
        `Model code mismatch (${specA.modelCodes.join(',')} vs ${specB.modelCodes.join(',')})`,
        'modelCode',
      );
    }
  }

  // Compute similarity score + matched / differing attribute audit trail
  const setA = new Set(specA.tokens);
  const setB = new Set(specB.tokens);
  const intersection = [...setA].filter((t) => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union === 0 ? 0 : intersection / union;

  const matchedAttributes: string[] = [];
  const differingAttributes: string[] = [];

  let bonus = 0;
  if (gtinMatched) {
    bonus += 0.35;
    matchedAttributes.push(`GTIN (${specA.gtin})`);
  }
  if (specA.brand && specA.brand === specB.brand) {
    bonus += 0.12;
    matchedAttributes.push(`Brand (${specA.brand})`);
  }
  if (specA.manufacturer && specA.manufacturer === specB.manufacturer) {
    matchedAttributes.push(`Manufacturer (${specA.manufacturer})`);
  }
  if (specA.modelNumber && specB.modelNumber) {
    bonus += 0.15;
    matchedAttributes.push(`Model (${specA.modelNumber})`);
  }
  if (specA.storageGb !== null && specA.storageGb === specB.storageGb) {
    bonus += 0.12;
    matchedAttributes.push(`Storage (${specA.storageGb}GB)`);
  } else if (specA.storageGb !== null || specB.storageGb !== null) {
    differingAttributes.push('storage_unspecified_on_one_side');
  }
  if (specA.ramGb !== null && specA.ramGb === specB.ramGb) {
    bonus += 0.08;
    matchedAttributes.push(`RAM (${specA.ramGb}GB)`);
  }
  if (specA.color && specB.color && specA.color === specB.color) {
    bonus += 0.05;
    matchedAttributes.push(`Colour (${specA.color})`);
  } else if (specA.color !== specB.color) {
    differingAttributes.push('colour_unspecified_on_one_side');
  }
  if (specA.weightGrams !== null && specA.weightGrams === specB.weightGrams) {
    bonus += 0.06;
    matchedAttributes.push(`Weight (${specA.weightGrams}g)`);
  }
  if (specA.sizeLabel && specA.sizeLabel === specB.sizeLabel) {
    bonus += 0.06;
    matchedAttributes.push(`Size (${specA.sizeLabel})`);
  }
  if (specA.modelCodes.some((c) => specB.modelCodes.includes(c))) {
    bonus += 0.14;
    matchedAttributes.push(`Model Code (${specA.modelCodes.filter((c) => specB.modelCodes.includes(c)).join(', ')})`);
  }
  if (imageSimilarity !== null && imageSimilarity >= 0.5) {
    bonus += 0.06;
    matchedAttributes.push(`Visual Similarity (${Math.round(imageSimilarity * 100)}%)`);
  }

  const confidence = Number(Math.min(0.99, jaccard + bonus).toFixed(2));
  const shouldGroup = gtinMatched ? confidence >= 0.6 : confidence >= 0.68;
  const needsHumanReview = !gtinMatched && confidence >= 0.48 && confidence < 0.78;

  return {
    compatible: true,
    confidence,
    shouldGroup,
    needsHumanReview,
    imageSimilarity,
    mismatchReason: null,
    matchedAttributes,
    differingAttributes,
    gtinMatched,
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
