import type {
  CurrencyCode,
  CurrencyInfo,
  DiscoveryRunRecord,
  SweepAnalyticsSummary,
  SweepConfig,
  SweepImportedProduct,
  SweepJob,
  SweepRoundingMode,
} from '../../shared/types.ts';
import { convertCurrency } from '../domain.ts';

export const DEFAULT_SWEEP_MARKUP_PERCENT = 15;

export const THEORETICAL_MARKUP_DISCLAIMER =
  'Theoretical gross markup before FX conversion spreads, payment processing fees, affiliate commission variance, shipping subsidies, refunds, and taxes — not realized net profit.';

export function buildDefaultSweepConfig(now = new Date().toISOString()): SweepConfig {
  return {
    defaultMarkupPercent: DEFAULT_SWEEP_MARKUP_PERCENT,
    roundingMode: 'none',
    categoryMarkupOverrides: {},
    publishingMode: 'AUTO_PUBLISH',
    autoPublishRequireFreeRwanda: true,
    monitorIntervalMinutes: 360,
    maxRequestsPerMinute: 12,
    engineStatus: 'NEEDS_CONFIGURATION',
    discoveryIntervalMinutes: 180,
    productsPerCategory: 10,
    productsPerRun: 25,
    dailyApiRequestLimit: 2000,
    dailyApiRequestsUsed: 0,
    dailyQuotaResetAt: null,
    destinationCountry: 'RW',
    minSupplierPriceUsd: null,
    maxSupplierPriceUsd: null,
    minSellerRating: null,
    minReviewCount: null,
    minQualityScore: 0.45,
    maxImportedProducts: 500,
    enableDuplicateDetection: true,
    maxRetryAttempts: 3,
    retryBackoffMinutes: 15,
    maxDeliveryDays: null,
    lastDiscoveryAt: null,
    nextDiscoveryAt: null,
    lastDiscoveryError: null,
    apiQuotaRemaining: null,
    apiQuotaResetAt: null,
    schedulerHeartbeatAt: null,
    updatedBy: 'system',
    updatedAt: now,
  };
}

export function resolveEffectiveMarkupPercent(input: {
  config: SweepConfig;
  categorySlug?: string;
  categoryId?: string;
  explicitOverridePercent?: number | null;
}): number {
  const { config, categorySlug, categoryId, explicitOverridePercent } = input;
  if (
    explicitOverridePercent !== undefined &&
    explicitOverridePercent !== null &&
    Number.isFinite(explicitOverridePercent) &&
    explicitOverridePercent >= 0
  ) {
    return Number(explicitOverridePercent.toFixed(2));
  }

  const overrides = config.categoryMarkupOverrides ?? {};
  if (categorySlug && overrides[categorySlug] !== undefined && Number.isFinite(overrides[categorySlug])) {
    return Number(Math.max(0, overrides[categorySlug]).toFixed(2));
  }
  if (categoryId && overrides[categoryId] !== undefined && Number.isFinite(overrides[categoryId])) {
    return Number(Math.max(0, overrides[categoryId]).toFixed(2));
  }

  const base = Number.isFinite(config.defaultMarkupPercent) && config.defaultMarkupPercent >= 0
    ? config.defaultMarkupPercent
    : DEFAULT_SWEEP_MARKUP_PERCENT;
  return Number(base.toFixed(2));
}

export function applyRoundingRule(
  amount: number,
  currencyCode: CurrencyCode,
  roundingMode: SweepRoundingMode,
  currencies?: CurrencyInfo[],
): number {
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const currencyDecimals = currencies?.find((c) => c.code === currencyCode)?.decimalPlaces ?? (currencyCode === 'USD' ? 2 : 0);

  switch (roundingMode) {
    case 'nearest_whole':
      return Math.round(amount);
    case 'nearest_10':
      return Math.round(amount / 10) * 10;
    case 'nearest_100':
      return Math.round(amount / 100) * 100;
    case 'psychological_99': {
      if (currencyDecimals === 0) {
        return Math.round(amount);
      }
      const floor = Math.floor(amount);
      const candidate = Number((floor + 0.99).toFixed(2));
      return candidate >= amount ? candidate : Number((floor + 1.99).toFixed(2));
    }
    case 'none':
    default:
      return Number(amount.toFixed(currencyDecimals));
  }
}

export interface CalculatedSweepPricing {
  supplierPrice: number;
  supplierCurrency: CurrencyCode;
  markupPercent: number;
  markupAmount: number;
  rawDisplayedPrice: number;
  displayedPrice: number;
  displayedCurrency: CurrencyCode;
  roundingRule: SweepRoundingMode;
  convertedSupplierPrice: number;
  convertedDisplayedPrice: number;
  convertedMarkupAmount: number;
  fxRateUsed: number;
  fxConvertedAt: string;
}

/**
 * Computes transparent MarketHub pricing from raw supplier price.
 * Formula: displayedPrice = supplierPrice * (1 + markupPercent / 100) (default 1.15).
 * Never alters supplierPrice with unverified shipping or customs assumptions.
 */
export function calculateSweepPricing(input: {
  supplierPrice: number;
  supplierCurrency: CurrencyCode;
  targetDisplayCurrency?: CurrencyCode;
  currencies: CurrencyInfo[];
  markupPercent?: number;
  roundingMode?: SweepRoundingMode;
}): CalculatedSweepPricing {
  const supplierPrice = Number(Math.max(0, input.supplierPrice).toFixed(2));
  const markupPercent = Number(
    (
      input.markupPercent !== undefined && Number.isFinite(input.markupPercent) && input.markupPercent >= 0
        ? input.markupPercent
        : DEFAULT_SWEEP_MARKUP_PERCENT
    ).toFixed(2),
  );
  const roundingRule = input.roundingMode ?? 'none';

  const rawDisplayed = supplierPrice * (1 + markupPercent / 100);
  const displayedPrice = applyRoundingRule(rawDisplayed, input.supplierCurrency, roundingRule, input.currencies);
  const markupAmount = Number(Math.max(0, displayedPrice - supplierPrice).toFixed(2));

  const targetDisplayCurrency = input.targetDisplayCurrency ?? input.supplierCurrency;
  const convertedSupplierRaw = convertCurrency(
    supplierPrice,
    input.supplierCurrency,
    targetDisplayCurrency,
    input.currencies,
  );
  const convertedDisplayedRaw = convertCurrency(
    displayedPrice,
    input.supplierCurrency,
    targetDisplayCurrency,
    input.currencies,
  );
  const targetDecimals = input.currencies.find((c) => c.code === targetDisplayCurrency)?.decimalPlaces ?? 0;
  const convertedSupplierPrice = Number(convertedSupplierRaw.toFixed(targetDecimals));
  const convertedDisplayedPrice = applyRoundingRule(
    convertedDisplayedRaw,
    targetDisplayCurrency,
    roundingRule,
    input.currencies,
  );
  const convertedMarkupAmount = Number(Math.max(0, convertedDisplayedPrice - convertedSupplierPrice).toFixed(targetDecimals));

  const fxRateUsed = supplierPrice > 0
    ? Number((convertedSupplierRaw / supplierPrice).toFixed(6))
    : Number(convertCurrency(1, input.supplierCurrency, targetDisplayCurrency, input.currencies).toFixed(6));
  const fxConvertedAt = new Date().toISOString();

  return {
    supplierPrice,
    supplierCurrency: input.supplierCurrency,
    markupPercent,
    markupAmount,
    rawDisplayedPrice: Number(rawDisplayed.toFixed(4)),
    displayedPrice,
    displayedCurrency: input.supplierCurrency,
    roundingRule,
    convertedSupplierPrice,
    convertedDisplayedPrice,
    convertedMarkupAmount,
    fxRateUsed,
    fxConvertedAt,
  };
}

/**
 * Computes a deterministic [0..1] quality score from supplier metadata so low-quality,
 * unillustrated, or out-of-stock items can be gated into review automatically.
 */
export function computeProductQualityScore(input: {
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  orderVolume?: number | null;
  availability?: string | null;
  variantsCount?: number;
}): number {
  let score = 0;
  const cleanTitle = (input.title ?? '').trim();
  if (cleanTitle.length >= 20) score += 0.2;
  else if (cleanTitle.length >= 10) score += 0.12;

  if ((input.description ?? '').trim().length >= 30) score += 0.1;

  if ((input.imageUrl ?? '').trim().startsWith('https://')) score += 0.2;
  else if ((input.imageUrl ?? '').trim().startsWith('http://')) score += 0.1;

  if (typeof input.rating === 'number' && Number.isFinite(input.rating)) {
    if (input.rating >= 4.5) score += 0.22;
    else if (input.rating >= 4.0) score += 0.16;
    else if (input.rating >= 3.5) score += 0.08;
  } else {
    score += 0.08; // Neutral baseline when provider omits rating on fresh items
  }

  const volume = Math.max(input.reviewCount ?? 0, input.orderVolume ?? 0);
  if (volume >= 100) score += 0.14;
  else if (volume >= 10) score += 0.08;
  else if (volume > 0) score += 0.04;

  if (input.availability === 'in_stock') score += 0.1;
  else if (input.availability === 'low_stock') score += 0.05;

  if ((input.variantsCount ?? 0) > 0) score += 0.04;

  return Number(Math.max(0, Math.min(1, score)).toFixed(2));
}

export function computeSweepAnalytics(input: {
  jobs: SweepJob[];
  items: SweepImportedProduct[];
  currencies: CurrencyInfo[];
  discoveryRuns?: DiscoveryRunRecord[];
  visibleInPublicCatalogCount?: number;
  missingFromPublicCatalogCount?: number;
}): SweepAnalyticsSummary {
  const { jobs, items, currencies, discoveryRuns = [] } = input;
  const genuineItems = items.filter((item) => item.supplierId !== 'sup-demo-intl');
  const activeItems = genuineItems.filter((item) => !item.isDuplicate);
  const duplicatesDetected =
    items.filter((item) => item.isDuplicate).length +
    jobs.reduce((acc, j) => acc + Math.max(0, j.duplicatesDetected), 0) +
    discoveryRuns.reduce((acc, r) => acc + Math.max(0, r.duplicateCount), 0);

  const awaitingApproval = activeItems.filter(
    (item) =>
      item.importStatus === 'pending_review' ||
      item.importStatus === 'approved' ||
      item.importStatus === 'exception_review',
  ).length;
  const exceptionReviewCount = activeItems.filter((item) => item.importStatus === 'exception_review').length;
  const rejectedShippingCount = activeItems.filter((item) => item.importStatus === 'rejected_shipping').length;
  const published = activeItems.filter((item) => item.isPublished && item.importStatus === 'published').length;
  const unavailableCount = activeItems.filter(
    (item) =>
      item.importStatus === 'unavailable' ||
      item.availability === 'unavailable' ||
      item.availability === 'out_of_stock',
  ).length;
  const updatedCount = activeItems.filter((item) => item.updatedAt !== item.createdAt && !item.failureReason).length;

  const freeToRwandaCount = activeItems.filter((item) => item.rwandaShippingStatus === 'FREE_TO_RWANDA').length;
  const paidShippingCount = activeItems.filter((item) => item.rwandaShippingStatus === 'PAID_SHIPPING').length;
  const shippingUnavailableCount = activeItems.filter(
    (item) => item.rwandaShippingStatus === 'SHIPPING_UNAVAILABLE',
  ).length;
  const shippingUnverifiedCount = activeItems.filter(
    (item) => item.rwandaShippingStatus === 'SHIPPING_UNVERIFIED',
  ).length;
  const failedImportsCount =
    jobs.reduce((acc, j) => acc + Math.max(0, j.failedCount), 0) +
    discoveryRuns.reduce((acc, r) => acc + Math.max(0, r.failedCount), 0) +
    items.filter((item) => Boolean(item.failureReason)).length;

  const commercialItems = activeItems.filter(
    (item) => item.importStatus !== 'rejected_shipping' && item.importStatus !== 'rejected',
  );

  let sumSupplierUsd = 0;
  let sumDisplayedUsd = 0;
  let sumMarkupUsd = 0;

  for (const item of commercialItems) {
    const supUsd = convertCurrency(item.supplierPrice, item.supplierCurrency, 'USD', currencies);
    const dispUsd = convertCurrency(item.displayedPrice, item.displayedCurrency, 'USD', currencies);
    sumSupplierUsd += supUsd;
    sumDisplayedUsd += dispUsd;
    sumMarkupUsd += Math.max(0, dispUsd - supUsd);
  }

  const count = commercialItems.length;
  const totalSwept = jobs.reduce((acc, j) => acc + Math.max(0, j.itemsFound), 0) || items.length;
  const runsDiscovered = discoveryRuns.reduce((acc, r) => acc + Math.max(0, r.discoveredCount), 0);
  const discoveredTotal = Math.max(totalSwept, items.length, runsDiscovered);

  return {
    totalSwept,
    discoveredTotal,
    successfullyImported: commercialItems.length,
    awaitingApproval,
    exceptionReviewCount,
    rejectedShippingCount,
    published,
    visibleInPublicCatalogCount: input.visibleInPublicCatalogCount,
    missingFromPublicCatalogCount: input.missingFromPublicCatalogCount,
    updatedCount,
    unavailableCount,
    duplicatesDetected,
    freeToRwandaCount,
    paidShippingCount,
    shippingUnavailableCount,
    shippingUnverifiedCount,
    failedImportsCount,
    averageSupplierPriceUsd: count > 0 ? Number((sumSupplierUsd / count).toFixed(2)) : 0,
    averageDisplayedPriceUsd: count > 0 ? Number((sumDisplayedUsd / count).toFixed(2)) : 0,
    totalTheoreticalMarkupUsd: Number(sumMarkupUsd.toFixed(2)),
    theoreticalMarkupDisclaimer: THEORETICAL_MARKUP_DISCLAIMER,
  };
}
