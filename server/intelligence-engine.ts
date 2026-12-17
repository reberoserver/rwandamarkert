import type {
  AvailabilityStatus,
  AverageSellingPriceReportRow,
  BrandPopularityItem,
  BusinessReportKey,
  BusinessReportsPayload,
  Category,
  CategoryPerformanceReportRow,
  CountryCode,
  CountryComparisonReportRow,
  CountryRegion,
  CrossCountryPriceCell,
  CrossCountryPriceDifferenceItem,
  CurrencyCode,
  CurrencyInfo,
  DataProvenance,
  DataQualityMeta,
  DataQualityStatus,
  DemandTrendPoint,
  DemandTrendsSummary,
  EastAfricaImportCountry,
  ImportOpportunityReportRow,
  ImportedProductTrendItem,
  IntelligenceFilterParams,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalSupplier,
  MarketIntelligenceDashboardPayload,
  PopularProductByCountryItem,
  PriceChangeInsightItem,
  PriceDistributionReportRow,
  PriceHistoryEntry,
  PriceMovementEventRow,
  PriceMovementPoint,
  Product,
  ProductAvailabilityOverview,
  ProductListing,
  ProductShortageReportRow,
  SearchRecord,
  SearchedCategoryInsight,
  SellerCompetitionItem,
  SellerRankingReportRow,
  Vendor,
} from '../shared/types.ts';
import { convertCurrency, isListingAvailableInCountry, normalizeProductTitle } from './domain.ts';
import { calculateInternationalLandedCost, EAST_AFRICA_IMPORT_COUNTRIES } from './imports/estimator.ts';

export interface IntelligenceSourceData {
  products: Product[];
  listings: ProductListing[];
  priceHistory: PriceHistoryEntry[];
  categories: Category[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  searches: SearchRecord[];
  vendors: Vendor[];
  internationalProducts: InternationalImportProduct[];
  internationalSuppliers: InternationalSupplier[];
  internationalCountryConfigs: InternationalCountryImportConfig[];
}

export interface IntelligenceEngineOptions {
  countryCode?: CountryCode | 'ALL' | '';
  displayCurrency?: CurrencyCode;
  dateFrom?: string | null;
  dateTo?: string | null;
  verifiedOnly?: boolean;
  staleAfterDays?: number;
  nowIso?: string;
}

const DEFAULT_STALE_DAYS = 7;

function parseDateMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function isVerifiedProvenance(provenance: DataProvenance): boolean {
  return provenance === 'verified_vendor' || provenance === 'authorized_feed';
}

function roundForCurrency(value: number, currency: CurrencyCode, currencies: CurrencyInfo[]): number {
  const decimals = currencies.find((c) => c.code === currency)?.decimalPlaces ?? 0;
  return Number(value.toFixed(decimals));
}

function safeConvert(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  currencies: CurrencyInfo[],
): number | null {
  try {
    return convertCurrency(amount, from, to, currencies);
  } catch {
    return null;
  }
}

function quantile(sortedValues: number[], p: number): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0];
  const idx = (sortedValues.length - 1) * p;
  const low = Math.floor(idx);
  const high = Math.ceil(idx);
  if (low === high) return sortedValues[low];
  const weight = idx - low;
  return sortedValues[low] * (1 - weight) + sortedValues[high] * weight;
}

function computeStdDev(values: number[], mean: number): number | null {
  if (values.length < 2) return null;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function classifyDataQuality(input: {
  verifiedCount: number;
  estimatedCount: number;
  totalObservations: number;
  minRequiredObservations?: number;
  lastObservedAt: string | null;
  staleAfterDays?: number;
  nowMs: number;
  forceEstimated?: boolean;
  insufficientReason?: string;
  estimatedReason?: string;
  verifiedReason?: string;
  staleReason?: string;
}): DataQualityMeta {
  const staleDays = input.staleAfterDays ?? DEFAULT_STALE_DAYS;
  const minReq = input.minRequiredObservations ?? 1;
  const lastMs = parseDateMs(input.lastObservedAt);
  const isStale =
    lastMs !== null ? (input.nowMs - lastMs) / (1000 * 60 * 60 * 24) > staleDays : false;

  let status: DataQualityStatus;
  let label: string;
  let reason: string;

  if (input.totalObservations < minReq) {
    status = 'insufficient_data';
    label = 'Insufficient Data';
    reason =
      input.insufficientReason ??
      `Requires at least ${minReq} timestamped observation(s); recorded ${input.totalObservations}.`;
  } else if (isStale) {
    status = 'stale';
    label = 'Stale Information';
    reason =
      input.staleReason ??
      `Latest timestamped record is older than ${staleDays} days.`;
  } else if (input.forceEstimated || input.estimatedCount > 0 || input.verifiedCount === 0) {
    status = 'estimated';
    label = 'Estimated Value';
    reason =
      input.estimatedReason ??
      'Includes FX-converted, catalog-estimated, or indicative landed-cost figures.';
  } else {
    status = 'verified';
    label = 'Verified Observation';
    reason =
      input.verifiedReason ??
      'Calculated directly from fresh verified-vendor or authorized-feed records.';
  }

  return {
    status,
    label,
    reason,
    verifiedCount: input.verifiedCount,
    estimatedCount: input.estimatedCount,
    totalObservations: input.totalObservations,
    lastObservedAt: input.lastObservedAt,
    isStale,
  };
}

function normalizeFilters(
  source: IntelligenceSourceData,
  options: IntelligenceEngineOptions,
): {
  filters: IntelligenceFilterParams;
  nowMs: number;
  staleAfterDays: number;
  dateFromMs: number | null;
  dateToMs: number | null;
} {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const nowMs = parseDateMs(nowIso) ?? Date.now();
  const staleAfterDays = Math.max(1, options.staleAfterDays ?? DEFAULT_STALE_DAYS);

  const rawCountry = (options.countryCode || 'ALL').toUpperCase();
  const countryCode: CountryCode | 'ALL' = rawCountry === '' ? 'ALL' : (rawCountry as CountryCode | 'ALL');

  const displayCurrency: CurrencyCode =
    options.displayCurrency && source.currencies.some((c) => c.code === options.displayCurrency)
      ? options.displayCurrency
      : 'RWF';

  let dateFromMs: number | null = null;
  let dateToMs: number | null = null;
  let normalizedFrom: string | null = null;
  let normalizedTo: string | null = null;

  if (options.dateFrom) {
    const parsed = parseDateMs(options.dateFrom);
    if (parsed !== null) {
      dateFromMs = parsed;
      normalizedFrom = new Date(parsed).toISOString();
    }
  }
  if (options.dateTo) {
    // If YYYY-MM-DD is passed without time, include full end of UTC day
    const isoCandidate = /^\d{4}-\d{2}-\d{2}$/.test(options.dateTo.trim())
      ? `${options.dateTo.trim()}T23:59:59.999Z`
      : options.dateTo;
    const parsed = parseDateMs(isoCandidate);
    if (parsed !== null) {
      dateToMs = parsed;
      normalizedTo = new Date(parsed).toISOString();
    }
  }

  return {
    filters: {
      countryCode,
      displayCurrency,
      dateFrom: normalizedFrom,
      dateTo: normalizedTo,
      verifiedOnly: Boolean(options.verifiedOnly),
      staleAfterDays,
    },
    nowMs,
    staleAfterDays,
    dateFromMs,
    dateToMs,
  };
}

function isInDateWindow(
  iso: string | null | undefined,
  dateFromMs: number | null,
  dateToMs: number | null,
): boolean {
  if (dateFromMs === null && dateToMs === null) return true;
  const ms = parseDateMs(iso);
  if (ms === null) return false;
  if (dateFromMs !== null && ms < dateFromMs) return false;
  if (dateToMs !== null && ms > dateToMs) return false;
  return true;
}

function maxTimestamp(timestamps: Array<string | null | undefined>): string | null {
  let latestMs = -Infinity;
  let latestIso: string | null = null;
  for (const ts of timestamps) {
    const ms = parseDateMs(ts);
    if (ms !== null && ms > latestMs) {
      latestMs = ms;
      latestIso = new Date(ms).toISOString();
    }
  }
  return latestIso;
}

function listingMatchesCountryFilter(
  listing: ProductListing,
  countryFilter: CountryCode | 'ALL',
): boolean {
  if (countryFilter === 'ALL') return true;
  return (
    listing.sellerCountryCode === countryFilter ||
    listing.countryCode === countryFilter ||
    isListingAvailableInCountry(listing, countryFilter)
  );
}

function isActiveInStock(listing: ProductListing): boolean {
  return listing.isApproved && listing.availability !== 'unavailable' && listing.availability !== 'out_of_stock';
}

function matchSearchToCategory(
  search: SearchRecord,
  categories: Category[],
  products: Product[],
): Category | null {
  const q = search.queryText.trim().toLowerCase();
  if (!q) return null;

  for (const cat of categories) {
    const catWords = cat.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    if (q.includes(cat.slug.toLowerCase()) || catWords.some((w) => q.includes(w))) {
      return cat;
    }
  }

  for (const prod of products) {
    const hay = `${prod.name} ${prod.brand} ${prod.modelCode}`.toLowerCase();
    if (hay.includes(q) || q.split(/\s+/).some((tok) => tok.length >= 3 && hay.includes(tok))) {
      const cat = categories.find((c) => c.id === prod.categoryId);
      if (cat) return cat;
    }
  }
  return null;
}

function matchInternationalTitleToProduct(
  intlTitle: string,
  categoryId: string,
  products: Product[],
): Product | null {
  const intlSpec = normalizeProductTitle(intlTitle);
  const intlTokens = new Set(intlSpec.tokens);
  let bestProduct: Product | null = null;
  let bestScore = 0;

  for (const prod of products) {
    const prodSpec = normalizeProductTitle(`${prod.name} ${prod.brand} ${prod.modelCode}`);
    let overlap = 0;
    for (const tok of prodSpec.tokens) {
      if (intlTokens.has(tok)) overlap++;
    }
    if (prod.categoryId === categoryId) overlap += 0.5;
    if (intlSpec.brand && prod.brand && intlSpec.brand.toLowerCase() === prod.brand.toLowerCase()) {
      overlap += 1.5;
    }
    const union = new Set([...intlTokens, ...prodSpec.tokens]).size || 1;
    const score = overlap / union;
    if (score >= 0.28 && score > bestScore) {
      bestScore = score;
      bestProduct = prod;
    }
  }

  return bestProduct;
}

export function buildIntelligenceDashboard(
  source: IntelligenceSourceData,
  options: IntelligenceEngineOptions = {},
): MarketIntelligenceDashboardPayload {
  const { filters, nowMs, staleAfterDays, dateFromMs, dateToMs } = normalizeFilters(source, options);
  const enabledCountries = source.countries.filter((c) => c.isEnabled);
  const countryMap = new Map(source.countries.map((c) => [c.code, c]));
  const categoryMap = new Map(source.categories.map((c) => [c.id, c]));
  const productMap = new Map(source.products.map((p) => [p.id, p]));
  const listingMap = new Map(source.listings.map((l) => [l.id, l]));

  // Approved listings filtered by country and verifiedOnly (do not invent observations)
  const filteredListings = source.listings.filter((l) => {
    if (!l.isApproved) return false;
    if (!listingMatchesCountryFilter(l, filters.countryCode)) return false;
    if (filters.verifiedOnly && !isVerifiedProvenance(l.dataProvenance)) return false;
    return true;
  });

  // Timestamped searches in date window & country
  const filteredSearches = source.searches.filter((s) => {
    if (filters.countryCode !== 'ALL' && s.countryCode !== filters.countryCode) return false;
    return isInDateWindow(s.searchedAt, dateFromMs, dateToMs);
  });

  // Timestamped priceHistory in date window & country
  const filteredHistory = source.priceHistory.filter((h) => {
    const linkedListing = listingMap.get(h.listingId);
    if (filters.verifiedOnly && (!linkedListing || !isVerifiedProvenance(linkedListing.dataProvenance))) {
      return false;
    }
    if (filters.countryCode !== 'ALL' && h.countryCode !== filters.countryCode) {
      return false;
    }
    return isInDateWindow(h.recordedAt, dateFromMs, dateToMs);
  });

  const verifiedListings = filteredListings.filter((l) => isVerifiedProvenance(l.dataProvenance));
  const estimatedOrDemoListings = filteredListings.filter((l) => !isVerifiedProvenance(l.dataProvenance));
  const staleListingsCount = filteredListings.filter((l) => {
    const ts = parseDateMs(l.lastVerifiedAt || l.lastScannedAt);
    return ts !== null && (nowMs - ts) / (1000 * 60 * 60 * 24) > staleAfterDays;
  }).length;

  // Track quality rollup counters across computed insights
  let qualityVerified = 0;
  let qualityEstimated = 0;
  let qualityInsufficient = 0;
  let qualityStale = 0;
  const trackQuality = (dq: DataQualityMeta) => {
    if (dq.status === 'verified') qualityVerified++;
    else if (dq.status === 'estimated') qualityEstimated++;
    else if (dq.status === 'insufficient_data') qualityInsufficient++;
    else qualityStale++;
  };

  // ==========================================================================
  // 1. Popular Products by Country
  // ==========================================================================
  const popularByCountry: PopularProductByCountryItem[] = [];
  const targetCountries =
    filters.countryCode === 'ALL'
      ? enabledCountries
      : enabledCountries.filter((c) => c.code === filters.countryCode);

  for (const country of targetCountries) {
    const countryListings = filteredListings.filter(
      (l) => l.sellerCountryCode === country.code || l.countryCode === country.code,
    );
    const byProd = new Map<string, ProductListing[]>();
    for (const l of countryListings) {
      const list = byProd.get(l.productId) ?? [];
      list.push(l);
      byProd.set(l.productId, list);
    }

    const countryRows: PopularProductByCountryItem[] = [];
    for (const [productId, offers] of byProd.entries()) {
      const product = productMap.get(productId);
      if (!product) continue;
      const inStock = offers.filter(isActiveInStock);
      const verifiedOffers = offers.filter((o) => isVerifiedProvenance(o.dataProvenance));
      const totalClicks = offers.reduce((s, o) => s + (o.clickCount ?? 0), 0);
      const totalSearchAppearances = offers.reduce((s, o) => s + (o.searchAppearances ?? 0), 0);
      const convertedPrices = inStock
        .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
        .filter((v): v is number => v !== null);
      const lowestPrice = convertedPrices.length > 0 ? Math.min(...convertedPrices) : null;
      const averagePrice =
        convertedPrices.length > 0
          ? roundForCurrency(
              convertedPrices.reduce((a, b) => a + b, 0) / convertedPrices.length,
              filters.displayCurrency,
              source.currencies,
            )
          : null;

      const lastObservedAt = maxTimestamp(offers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
      const crossCurrencyNeeded = offers.some((o) => o.currencyCode !== filters.displayCurrency);
      const dq = classifyDataQuality({
        verifiedCount: verifiedOffers.length,
        estimatedCount: offers.length - verifiedOffers.length,
        totalObservations: offers.length,
        minRequiredObservations: 1,
        lastObservedAt,
        staleAfterDays,
        nowMs,
        forceEstimated: crossCurrencyNeeded && offers.length - verifiedOffers.length > 0,
        verifiedReason: 'Derived from fresh verified marketplace listings and telemetry.',
      });
      trackQuality(dq);

      countryRows.push({
        countryCode: country.code,
        countryName: country.name,
        productId: product.id,
        productName: product.name,
        brand: product.brand,
        categoryName: categoryMap.get(product.categoryId)?.name ?? 'General',
        offerCount: offers.length,
        verifiedOfferCount: verifiedOffers.length,
        totalClicks,
        totalSearchAppearances,
        searchInterest: product.searchCount + totalClicks,
        lowestPrice,
        averagePrice,
        lastObservedAt,
        dataQuality: dq,
      });
    }

    countryRows.sort((a, b) => b.searchInterest - a.searchInterest || b.offerCount - a.offerCount);
    popularByCountry.push(...countryRows.slice(0, filters.countryCode === 'ALL' ? 3 : 10));
  }

  // ==========================================================================
  // 2. Most Searched Categories
  // ==========================================================================
  const totalSearchEvents = filteredSearches.length;
  const mostSearchedCategories: SearchedCategoryInsight[] = source.categories.map((cat) => {
    const catProducts = source.products.filter((p) => p.categoryId === cat.id && p.isApproved);
    const catProductIds = new Set(catProducts.map((p) => p.id));
    const catListings = filteredListings.filter((l) => catProductIds.has(l.productId));
    const catVerified = catListings.filter((l) => isVerifiedProvenance(l.dataProvenance));
    const matchedSearches = filteredSearches.filter(
      (s) => matchSearchToCategory(s, [cat], catProducts)?.id === cat.id,
    );
    const cumulativeProductSearches = catProducts.reduce((sum, p) => sum + p.searchCount, 0);
    const lastSearchedAt = maxTimestamp(matchedSearches.map((s) => s.searchedAt));
    const lastListingObs = maxTimestamp(catListings.map((l) => l.lastVerifiedAt || l.lastScannedAt));

    const dq = classifyDataQuality({
      verifiedCount: matchedSearches.length + catVerified.length,
      estimatedCount: catListings.length - catVerified.length,
      totalObservations: matchedSearches.length,
      minRequiredObservations: 1,
      lastObservedAt: lastSearchedAt ?? lastListingObs,
      staleAfterDays,
      nowMs,
      insufficientReason: 'No timestamped category search queries recorded in the selected window.',
      verifiedReason: 'Backed by timestamped buyer search queries and verified category inventory.',
    });
    trackQuality(dq);

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      matchedSearchEvents: matchedSearches.length,
      cumulativeProductSearches,
      trackedProducts: catProducts.length,
      activeListings: catListings.length,
      verifiedListings: catVerified.length,
      shareOfSearchesPercent:
        totalSearchEvents > 0
          ? Number(((matchedSearches.length / totalSearchEvents) * 100).toFixed(1))
          : 0,
      lastSearchedAt,
      dataQuality: dq,
    };
  });
  mostSearchedCategories.sort(
    (a, b) =>
      b.matchedSearchEvents - a.matchedSearchEvents ||
      b.cumulativeProductSearches - a.cumulativeProductSearches,
  );

  // ==========================================================================
  // 3 & 4. Fast-Rising & Falling Product Prices (strictly from timestamped priceHistory)
  // ==========================================================================
  const historyByListing = new Map<string, PriceHistoryEntry[]>();
  for (const h of filteredHistory) {
    const arr = historyByListing.get(h.listingId) ?? [];
    arr.push(h);
    historyByListing.set(h.listingId, arr);
  }

  const fastRisingPrices: PriceChangeInsightItem[] = [];
  const fallingPrices: PriceChangeInsightItem[] = [];

  for (const [listingId, snaps] of historyByListing.entries()) {
    const sorted = [...snaps].sort(
      (a, b) => (parseDateMs(a.recordedAt) ?? 0) - (parseDateMs(b.recordedAt) ?? 0),
    );
    const listing = listingMap.get(listingId);
    if (!listing || !listing.isApproved) continue;
    const product = productMap.get(listing.productId);
    if (!product) continue;

    // Require >= 2 genuine timestamped price snapshots in window (no invented changes)
    if (sorted.length < 2) continue;

    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const prevDisplay = safeConvert(first.newPrice, first.currencyCode, filters.displayCurrency, source.currencies);
    const currDisplay = safeConvert(last.newPrice, last.currencyCode, filters.displayCurrency, source.currencies);
    if (prevDisplay === null || currDisplay === null || prevDisplay <= 0) continue;

    const changeAmountDisplay = roundForCurrency(
      currDisplay - prevDisplay,
      filters.displayCurrency,
      source.currencies,
    );
    const changePercent = Number((((currDisplay - prevDisplay) / prevDisplay) * 100).toFixed(2));
    if (Math.abs(changePercent) < 0.25) continue;

    const isVer = isVerifiedProvenance(listing.dataProvenance);
    const crossCurrency = first.currencyCode !== filters.displayCurrency || last.currencyCode !== filters.displayCurrency;
    const dq = classifyDataQuality({
      verifiedCount: isVer ? sorted.length : 0,
      estimatedCount: isVer ? 0 : sorted.length,
      totalObservations: sorted.length,
      minRequiredObservations: 2,
      lastObservedAt: last.recordedAt,
      staleAfterDays,
      nowMs,
      forceEstimated: crossCurrency || !isVer,
      estimatedReason: crossCurrency
        ? `Price change converted across currencies to ${filters.displayCurrency} using current FX rates.`
        : 'Recorded from catalog feed rather than direct verified merchant.',
      verifiedReason: `Computed from ${sorted.length} timestamped snapshots.`,
    });
    trackQuality(dq);

    const row: PriceChangeInsightItem = {
      productId: product.id,
      productName: product.name,
      brand: product.brand,
      categoryName: categoryMap.get(product.categoryId)?.name ?? 'General',
      countryCode: last.countryCode,
      listingId: listing.id,
      sellerName: listing.sellerName,
      previousPriceDisplay: prevDisplay,
      currentPriceDisplay: currDisplay,
      changeAmountDisplay,
      changePercent,
      snapshotCount: sorted.length,
      previousRecordedAt: first.recordedAt,
      latestRecordedAt: last.recordedAt,
      dataProvenance: listing.dataProvenance,
      dataQuality: dq,
    };

    if (changePercent > 0) {
      fastRisingPrices.push(row);
    } else {
      fallingPrices.push(row);
    }
  }

  fastRisingPrices.sort((a, b) => b.changePercent - a.changePercent);
  fallingPrices.sort((a, b) => a.changePercent - b.changePercent);

  // ==========================================================================
  // 5. Product Availability & Stock Transitions
  // ==========================================================================
  const inStockCount = filteredListings.filter((l) => l.availability === 'in_stock').length;
  const lowStockCount = filteredListings.filter((l) => l.availability === 'low_stock').length;
  const outOfStockCount = filteredListings.filter((l) => l.availability === 'out_of_stock').length;
  const unavailableCount = filteredListings.filter((l) => l.availability === 'unavailable').length;
  const totalTrackedListings = filteredListings.length;

  const recentStockTransitions = filteredHistory
    .filter((h) => h.availabilityBefore && h.availabilityAfter && h.availabilityBefore !== h.availabilityAfter)
    .sort((a, b) => (parseDateMs(b.recordedAt) ?? 0) - (parseDateMs(a.recordedAt) ?? 0))
    .slice(0, 12)
    .map((h) => {
      const listing = listingMap.get(h.listingId);
      const product = productMap.get(h.productId);
      return {
        id: h.id,
        productId: h.productId,
        productName: product?.name ?? listing?.rawTitle ?? 'Tracked Product',
        listingId: h.listingId,
        sellerName: listing?.sellerName ?? h.source,
        countryCode: h.countryCode,
        fromStatus: h.availabilityBefore as AvailabilityStatus,
        toStatus: h.availabilityAfter as AvailabilityStatus,
        recordedAt: h.recordedAt,
      };
    });

  const atRiskProducts: ProductAvailabilityOverview['atRiskProducts'] = [];
  for (const prod of source.products.filter((p) => p.isApproved)) {
    const offers = filteredListings.filter((l) => l.productId === prod.id);
    if (offers.length === 0) continue;
    const inOffers = offers.filter((o) => o.availability === 'in_stock').length;
    const lowOffers = offers.filter((o) => o.availability === 'low_stock').length;
    const outOffers = offers.filter((o) => o.availability === 'out_of_stock' || o.availability === 'unavailable').length;
    if (lowOffers === 0 && outOffers === 0 && inOffers > 1) continue;

    const knownUnitsArr = offers
      .map((o) => o.stockQuantity)
      .filter((q): q is number => typeof q === 'number');
    const totalUnitsKnown =
      knownUnitsArr.length > 0 ? knownUnitsArr.reduce((a, b) => a + b, 0) : null;
    const verCount = offers.filter((o) => isVerifiedProvenance(o.dataProvenance)).length;
    const lastObs = maxTimestamp(offers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
    const dq = classifyDataQuality({
      verifiedCount: verCount,
      estimatedCount: offers.length - verCount,
      totalObservations: offers.length,
      lastObservedAt: lastObs,
      staleAfterDays,
      nowMs,
    });
    trackQuality(dq);

    atRiskProducts.push({
      productId: prod.id,
      productName: prod.name,
      brand: prod.brand,
      countryCode: offers[0].countryCode,
      inStockOffers: inOffers,
      lowStockOffers: lowOffers,
      outOfStockOffers: outOffers,
      totalUnitsKnown,
      lastVerifiedAt: lastObs,
      dataQuality: dq,
    });
  }
  atRiskProducts.sort(
    (a, b) => b.outOfStockOffers + b.lowStockOffers - (a.outOfStockOffers + a.lowStockOffers),
  );

  const availLastObs = maxTimestamp(filteredListings.map((l) => l.lastVerifiedAt || l.lastScannedAt));
  const availabilityQuality = classifyDataQuality({
    verifiedCount: verifiedListings.length,
    estimatedCount: estimatedOrDemoListings.length,
    totalObservations: totalTrackedListings,
    lastObservedAt: availLastObs,
    staleAfterDays,
    nowMs,
  });

  const productAvailability: ProductAvailabilityOverview = {
    totalTrackedListings,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    unavailableCount,
    inStockRatePercent:
      totalTrackedListings > 0
        ? Number(((inStockCount / totalTrackedListings) * 100).toFixed(1))
        : 0,
    verifiedCoveragePercent:
      totalTrackedListings > 0
        ? Number(((verifiedListings.length / totalTrackedListings) * 100).toFixed(1))
        : 0,
    recentStockTransitions,
    atRiskProducts,
    dataQuality: availabilityQuality,
  };

  // ==========================================================================
  // 6. Seller Competition
  // ==========================================================================
  const sellerCompetition: SellerCompetitionItem[] = source.products
    .filter((p) => p.isApproved)
    .map((prod) => {
      const offers = filteredListings.filter((l) => l.productId === prod.id && isActiveInStock(l));
      const distinctSellers = new Set(offers.map((o) => o.sellerName.trim().toLowerCase()));
      const verifiedOffers = offers.filter((o) => isVerifiedProvenance(o.dataProvenance));
      const countriesCovered = new Set(offers.map((o) => o.sellerCountryCode || o.countryCode));
      const prices = offers
        .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
        .filter((v): v is number => v !== null);
      const lowestPrice = prices.length > 0 ? Math.min(...prices) : null;
      const highestPrice = prices.length > 0 ? Math.max(...prices) : null;
      const averagePrice =
        prices.length > 0
          ? roundForCurrency(
              prices.reduce((a, b) => a + b, 0) / prices.length,
              filters.displayCurrency,
              source.currencies,
            )
          : null;
      const priceSpreadPercent =
        lowestPrice !== null && highestPrice !== null && lowestPrice > 0
          ? Number((((highestPrice - lowestPrice) / lowestPrice) * 100).toFixed(1))
          : 0;

      let competitionIntensity: SellerCompetitionItem['competitionIntensity'] = 'insufficient_data';
      if (distinctSellers.size >= 4) competitionIntensity = 'high';
      else if (distinctSellers.size >= 2) competitionIntensity = 'moderate';
      else if (distinctSellers.size === 1) competitionIntensity = 'monopoly';

      const lastObs = maxTimestamp(offers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
      const dq = classifyDataQuality({
        verifiedCount: verifiedOffers.length,
        estimatedCount: offers.length - verifiedOffers.length,
        totalObservations: offers.length,
        minRequiredObservations: 1,
        lastObservedAt: lastObs,
        staleAfterDays,
        nowMs,
        insufficientReason: 'No active in-stock offers for this filter selection.',
      });
      trackQuality(dq);

      return {
        productId: prod.id,
        productName: prod.name,
        brand: prod.brand,
        categoryName: categoryMap.get(prod.categoryId)?.name ?? 'General',
        activeListingCount: offers.length,
        distinctSellerCount: distinctSellers.size,
        verifiedSellerCount: new Set(verifiedOffers.map((o) => o.sellerName.trim().toLowerCase())).size,
        countryCount: countriesCovered.size,
        lowestPrice,
        highestPrice,
        averagePrice,
        priceSpreadPercent,
        competitionIntensity,
        lastVerifiedAt: lastObs,
        dataQuality: dq,
      };
    })
    .filter((item) => item.activeListingCount > 0)
    .sort((a, b) => b.distinctSellerCount - a.distinctSellerCount || b.priceSpreadPercent - a.priceSpreadPercent);

  // ==========================================================================
  // 7. Cross-Country Price Differences
  // ==========================================================================
  const crossCountryPriceDifferences: CrossCountryPriceDifferenceItem[] = [];
  for (const prod of source.products.filter((p) => p.isApproved)) {
    const prodOffers = source.listings.filter(
      (l) =>
        l.productId === prod.id &&
        isActiveInStock(l) &&
        (!filters.verifiedOnly || isVerifiedProvenance(l.dataProvenance)),
    );
    if (prodOffers.length === 0) continue;

    const byCountry: CrossCountryPriceCell[] = [];
    const availableCells: Array<{ countryCode: CountryCode; cheapestPrice: number }> = [];

    for (const country of enabledCountries) {
      const cOffers = prodOffers.filter((o) => (o.sellerCountryCode || o.countryCode) === country.code);
      const cVerified = cOffers.filter((o) => isVerifiedProvenance(o.dataProvenance));
      const prices = cOffers
        .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
        .filter((v): v is number => v !== null);
      const cheapestPrice = prices.length > 0 ? Math.min(...prices) : null;
      const averagePrice =
        prices.length > 0
          ? roundForCurrency(
              prices.reduce((a, b) => a + b, 0) / prices.length,
              filters.displayCurrency,
              source.currencies,
            )
          : null;
      const lastObs = maxTimestamp(cOffers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
      const dq = classifyDataQuality({
        verifiedCount: cVerified.length,
        estimatedCount: cOffers.length - cVerified.length,
        totalObservations: cOffers.length,
        minRequiredObservations: 1,
        lastObservedAt: lastObs,
        staleAfterDays,
        nowMs,
        forceEstimated:
          cOffers.length > 0 && cOffers.some((o) => o.currencyCode !== filters.displayCurrency),
        insufficientReason: `No recorded seller offer in ${country.name}.`,
        estimatedReason: `Converted to ${filters.displayCurrency} from ${country.defaultCurrency} using active FX rates.`,
      });

      if (cheapestPrice !== null) {
        availableCells.push({ countryCode: country.code, cheapestPrice });
      }

      byCountry.push({
        countryCode: country.code,
        countryName: country.name,
        offerCount: cOffers.length,
        verifiedOfferCount: cVerified.length,
        cheapestPrice,
        averagePrice,
        lastVerifiedAt: lastObs,
        dataQuality: dq,
      });
    }

    if (availableCells.length === 0) continue;
    availableCells.sort((a, b) => a.cheapestPrice - b.cheapestPrice);
    const cheapest = availableCells[0];
    const priciest = availableCells[availableCells.length - 1];
    const crossBorderGapPercent =
      availableCells.length >= 2 && cheapest.cheapestPrice > 0
        ? Number((((priciest.cheapestPrice - cheapest.cheapestPrice) / cheapest.cheapestPrice) * 100).toFixed(1))
        : null;

    const allVerified = prodOffers.filter((o) => isVerifiedProvenance(o.dataProvenance)).length;
    const prodLastObs = maxTimestamp(prodOffers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
    const dq = classifyDataQuality({
      verifiedCount: allVerified,
      estimatedCount: prodOffers.length - allVerified,
      totalObservations: availableCells.length,
      minRequiredObservations: 2,
      lastObservedAt: prodLastObs,
      staleAfterDays,
      nowMs,
      forceEstimated: availableCells.length >= 2,
      insufficientReason: 'Only observed in 1 country; at least 2 countries required for comparison.',
      estimatedReason: `Cross-country comparison normalized to ${filters.displayCurrency} using current FX rates.`,
    });
    trackQuality(dq);

    crossCountryPriceDifferences.push({
      productId: prod.id,
      productName: prod.name,
      brand: prod.brand,
      categoryName: categoryMap.get(prod.categoryId)?.name ?? 'General',
      cheapestCountryCode: cheapest.countryCode,
      cheapestPrice: cheapest.cheapestPrice,
      priciestCountryCode: priciest.countryCode,
      priciestPrice: priciest.cheapestPrice === priciest.cheapestPrice ? null : priciest.cheapestPrice,
      crossBorderGapPercent,
      byCountry,
      dataQuality: dq,
    });
  }
  // Fix typo check: populate priciestPrice accurately when >= 2 countries
  for (const row of crossCountryPriceDifferences) {
    const priced = row.byCountry
      .filter((c) => c.cheapestPrice !== null)
      .sort((a, b) => (a.cheapestPrice ?? 0) - (b.cheapestPrice ?? 0));
    if (priced.length >= 2) {
      row.priciestCountryCode = priced[priced.length - 1].countryCode;
      row.priciestPrice = priced[priced.length - 1].cheapestPrice;
    } else {
      row.priciestCountryCode = row.cheapestCountryCode;
      row.priciestPrice = row.cheapestPrice;
    }
  }
  crossCountryPriceDifferences.sort(
    (a, b) => (b.crossBorderGapPercent ?? -1) - (a.crossBorderGapPercent ?? -1),
  );

  // ==========================================================================
  // 8. Imported Product Trends
  // ==========================================================================
  const importedProductTrends: ImportedProductTrendItem[] = [];
  const destCountryForImports: EastAfricaImportCountry =
    filters.countryCode !== 'ALL' &&
    (EAST_AFRICA_IMPORT_COUNTRIES as readonly string[]).includes(filters.countryCode)
      ? (filters.countryCode as EastAfricaImportCountry)
      : 'RW';

  const importCountryCfg = source.internationalCountryConfigs.find(
    (c) => c.countryCode === destCountryForImports,
  );
  const supplierMap = new Map(source.internationalSuppliers.map((s) => [s.id, s]));

  if (!filters.verifiedOnly && importCountryCfg) {
    for (const intlProd of source.internationalProducts) {
      const supplier = supplierMap.get(intlProd.supplierId);
      if (!supplier || !supplier.isEnabled) continue;
      const shipping = intlProd.shippingOptions[destCountryForImports];
      if (!shipping || !shipping.shipsToDestination) continue;

      const landed = calculateInternationalLandedCost({
        product: intlProd,
        shipping,
        countryConfig: importCountryCfg,
        displayCurrency: filters.displayCurrency,
        currencies: source.currencies,
      });

      const matchedLocal = matchInternationalTitleToProduct(
        intlProd.title,
        intlProd.categoryId,
        source.products,
      );
      let localVerifiedAvgPrice: number | null = null;
      if (matchedLocal) {
        const localOffers = source.listings.filter(
          (l) =>
            l.productId === matchedLocal.id &&
            isActiveInStock(l) &&
            isVerifiedProvenance(l.dataProvenance) &&
            (l.sellerCountryCode || l.countryCode) === destCountryForImports,
        );
        const converted = localOffers
          .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
          .filter((v): v is number => v !== null);
        if (converted.length > 0) {
          localVerifiedAvgPrice = roundForCurrency(
            converted.reduce((a, b) => a + b, 0) / converted.length,
            filters.displayCurrency,
            source.currencies,
          );
        }
      }

      const landedTotal = landed.shippingCostKnown ? landed.totalIndicativeCostConverted : null;
      const priceAdvantagePercent =
        landedTotal !== null && localVerifiedAvgPrice !== null && localVerifiedAvgPrice > 0
          ? Number((((localVerifiedAvgPrice - landedTotal) / localVerifiedAvgPrice) * 100).toFixed(1))
          : null;

      const dq = classifyDataQuality({
        verifiedCount: shipping.shippingVerified && !intlProd.isDemo ? 1 : 0,
        estimatedCount: 1,
        totalObservations: landed.shippingCostKnown ? 1 : 0,
        minRequiredObservations: 1,
        lastObservedAt: intlProd.lastVerifiedAt,
        staleAfterDays,
        nowMs,
        forceEstimated: true,
        insufficientReason: 'Shipping fee to destination is unverified; cannot estimate landed cost.',
        estimatedReason:
          'Indicative landed cost includes FX conversion plus estimated import duty & VAT.',
      });
      trackQuality(dq);

      const etaLabel =
        shipping.estimatedDeliveryMinDays !== null && shipping.estimatedDeliveryMaxDays !== null
          ? `${shipping.estimatedDeliveryMinDays}–${shipping.estimatedDeliveryMaxDays} days`
          : 'Unverified ETA';

      importedProductTrends.push({
        id: intlProd.id,
        sourceKind: 'international_catalog',
        title: intlProd.title,
        supplierOrSeller: supplier.name,
        categoryName: intlProd.categoryName,
        destinationCountry: destCountryForImports,
        originPriceConverted: landed.productPriceConverted,
        shippingKnown: landed.shippingCostKnown,
        landedCostConverted: landedTotal,
        localVerifiedAvgPrice,
        priceAdvantagePercent,
        deliveryDaysLabel: etaLabel,
        orderVolume: intlProd.orderVolume,
        rating: intlProd.rating,
        lastVerifiedAt: intlProd.lastVerifiedAt,
        dataQuality: dq,
      });
    }
  }

  for (const l of filteredListings.filter(
    (item) => item.listingType === 'international_import' || item.listingType === 'cross_border',
  )) {
    const product = productMap.get(l.productId);
    const originPrice = safeConvert(l.currentPrice, l.currencyCode, filters.displayCurrency, source.currencies);
    if (originPrice === null) continue;
    const isVer = isVerifiedProvenance(l.dataProvenance);
    const dq = classifyDataQuality({
      verifiedCount: isVer ? 1 : 0,
      estimatedCount: isVer ? 0 : 1,
      totalObservations: 1,
      lastObservedAt: l.lastVerifiedAt || l.lastScannedAt,
      staleAfterDays,
      nowMs,
      forceEstimated: true,
      estimatedReason: 'Cross-border/import marketplace offer converted to display currency.',
    });
    trackQuality(dq);

    importedProductTrends.push({
      id: l.id,
      sourceKind: 'regional_import_listing',
      title: product?.name ?? l.rawTitle,
      supplierOrSeller: `${l.sellerName} (${l.sellerCountryCode})`,
      categoryName: product ? (categoryMap.get(product.categoryId)?.name ?? 'General') : 'General',
      destinationCountry:
        filters.countryCode === 'ALL' ? l.countryCode : filters.countryCode,
      originPriceConverted: originPrice,
      shippingKnown: false,
      landedCostConverted: originPrice,
      localVerifiedAvgPrice: null,
      priceAdvantagePercent: null,
      deliveryDaysLabel: l.listingType === 'international_import' ? 'Import lead time' : 'EAC corridor',
      orderVolume: l.clickCount ?? null,
      rating: null,
      lastVerifiedAt: l.lastVerifiedAt || l.lastScannedAt,
      dataQuality: dq,
    });
  }

  importedProductTrends.sort(
    (a, b) => (b.orderVolume ?? 0) - (a.orderVolume ?? 0) || (b.priceAdvantagePercent ?? -999) - (a.priceAdvantagePercent ?? -999),
  );

  // ==========================================================================
  // 9. Brand Popularity
  // ==========================================================================
  const brandBuckets = new Map<string, {
    productIds: Set<string>;
    listings: ProductListing[];
    searchInterest: number;
  }>();

  for (const prod of source.products.filter((p) => p.isApproved)) {
    const brandName = prod.brand.trim() || 'Other';
    const bListings = filteredListings.filter((l) => l.productId === prod.id);
    if (bListings.length === 0) continue;
    const entry = brandBuckets.get(brandName) ?? {
      productIds: new Set<string>(),
      listings: [],
      searchInterest: 0,
    };
    entry.productIds.add(prod.id);
    entry.listings.push(...bListings);
    entry.searchInterest += prod.searchCount;
    brandBuckets.set(brandName, entry);
  }

  const brandPopularity: BrandPopularityItem[] = [...brandBuckets.entries()].map(([brand, data]) => {
    const verifiedCount = data.listings.filter((l) => isVerifiedProvenance(l.dataProvenance)).length;
    const countriesSet = new Set(data.listings.map((l) => l.sellerCountryCode || l.countryCode));
    const totalClicks = data.listings.reduce((s, l) => s + (l.clickCount ?? 0), 0);
    const prices = data.listings
      .filter(isActiveInStock)
      .map((l) => safeConvert(l.currentPrice, l.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null);
    const averagePrice =
      prices.length > 0
        ? roundForCurrency(
            prices.reduce((a, b) => a + b, 0) / prices.length,
            filters.displayCurrency,
            source.currencies,
          )
        : null;
    const lastObservedAt = maxTimestamp(data.listings.map((l) => l.lastVerifiedAt || l.lastScannedAt));
    const dq = classifyDataQuality({
      verifiedCount,
      estimatedCount: data.listings.length - verifiedCount,
      totalObservations: data.listings.length,
      lastObservedAt,
      staleAfterDays,
      nowMs,
    });
    trackQuality(dq);

    return {
      brand,
      productCount: data.productIds.size,
      listingCount: data.listings.length,
      verifiedListingCount: verifiedCount,
      countryCount: countriesSet.size,
      searchInterest: data.searchInterest + totalClicks,
      totalClicks,
      averagePrice,
      lastObservedAt,
      dataQuality: dq,
    };
  });
  brandPopularity.sort((a, b) => b.searchInterest - a.searchInterest || b.listingCount - a.listingCount);

  // ==========================================================================
  // 10. Demand Trends
  // ==========================================================================
  const queryAgg = new Map<
    string,
    { queryText: string; countryCode: CountryCode | 'ALL'; count: number; resultsSum: number; lastSearchedAt: string }
  >();
  const dayBuckets = new Map<string, { searchCount: number; priceSnapshotsCount: number }>();

  let zeroResultSearchesInWindow = 0;
  for (const s of filteredSearches) {
    if (s.resultsCount === 0) zeroResultSearchesInWindow++;
    const key = `${s.queryText.trim().toLowerCase()}|${filters.countryCode === 'ALL' ? 'ALL' : s.countryCode}`;
    const existing = queryAgg.get(key);
    if (!existing) {
      queryAgg.set(key, {
        queryText: s.queryText.trim(),
        countryCode: filters.countryCode === 'ALL' ? 'ALL' : s.countryCode,
        count: 1,
        resultsSum: s.resultsCount,
        lastSearchedAt: s.searchedAt,
      });
    } else {
      existing.count++;
      existing.resultsSum += s.resultsCount;
      if ((parseDateMs(s.searchedAt) ?? 0) > (parseDateMs(existing.lastSearchedAt) ?? 0)) {
        existing.lastSearchedAt = s.searchedAt;
      }
    }

    const dayKey = s.searchedAt.slice(0, 10);
    const bucket = dayBuckets.get(dayKey) ?? { searchCount: 0, priceSnapshotsCount: 0 };
    bucket.searchCount++;
    dayBuckets.set(dayKey, bucket);
  }

  for (const h of filteredHistory) {
    const dayKey = h.recordedAt.slice(0, 10);
    const bucket = dayBuckets.get(dayKey) ?? { searchCount: 0, priceSnapshotsCount: 0 };
    bucket.priceSnapshotsCount++;
    dayBuckets.set(dayKey, bucket);
  }

  const timeSeries: DemandTrendPoint[] = [...dayBuckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bucketDate, counts]) => ({
      bucketDate,
      searchCount: counts.searchCount,
      priceSnapshotsCount: counts.priceSnapshotsCount,
    }));

  const topSearchQueries = [...queryAgg.values()]
    .sort((a, b) => b.count - a.count || b.lastSearchedAt.localeCompare(a.lastSearchedAt))
    .slice(0, 10)
    .map((q) => ({
      queryText: q.queryText,
      countryCode: q.countryCode,
      searchCount: q.count,
      avgResultsCount: Number((q.resultsSum / q.count).toFixed(1)),
      lastSearchedAt: q.lastSearchedAt,
    }));

  const topDemandProducts = source.products
    .filter((p) => p.isApproved)
    .map((prod) => {
      const pListings = filteredListings.filter((l) => l.productId === prod.id);
      const listingClicks = pListings.reduce((s, l) => s + (l.clickCount ?? 0), 0);
      const searchAppearances = pListings.reduce((s, l) => s + (l.searchAppearances ?? 0), 0);
      const verifiedOffers = pListings.filter((l) => isVerifiedProvenance(l.dataProvenance)).length;
      const lastObs = maxTimestamp([prod.updatedAt, ...pListings.map((l) => l.lastVerifiedAt)]);
      const dq = classifyDataQuality({
        verifiedCount: verifiedOffers,
        estimatedCount: pListings.length - verifiedOffers,
        totalObservations: pListings.length,
        lastObservedAt: lastObs,
        staleAfterDays,
        nowMs,
      });
      return {
        productId: prod.id,
        productName: prod.name,
        brand: prod.brand,
        categoryName: categoryMap.get(prod.categoryId)?.name ?? 'General',
        searchCount: prod.searchCount,
        viewCount: prod.viewCount,
        listingClicks,
        searchAppearances,
        lastUpdatedAt: lastObs ?? prod.updatedAt,
        dataQuality: dq,
      };
    })
    .filter((item) => item.searchCount > 0 || item.listingClicks > 0)
    .sort((a, b) => b.searchCount + b.listingClicks - (a.searchCount + a.listingClicks))
    .slice(0, 10);

  const demandLastObs = maxTimestamp([
    ...filteredSearches.map((s) => s.searchedAt),
    ...filteredHistory.map((h) => h.recordedAt),
  ]);
  const demandQuality = classifyDataQuality({
    verifiedCount: filteredSearches.length + filteredHistory.length,
    estimatedCount: 0,
    totalObservations: filteredSearches.length + filteredHistory.length,
    minRequiredObservations: 1,
    lastObservedAt: demandLastObs,
    staleAfterDays,
    nowMs,
    insufficientReason: 'No timestamped search or price snapshot events in the selected date window.',
    verifiedReason: 'Aggregated directly from timestamped search logs and price snapshots.',
  });

  const demandTrends: DemandTrendsSummary = {
    totalSearchLogsInWindow: filteredSearches.length,
    zeroResultSearchesInWindow,
    trackedProductSearchesTotal: source.products.reduce((s, p) => s + p.searchCount, 0),
    topSearchQueries,
    timeSeries,
    topDemandProducts,
    dataQuality: demandQuality,
  };

  const activeCountriesCount = new Set(
    filteredListings.map((l) => l.sellerCountryCode || l.countryCode),
  ).size;

  return {
    generatedAt: new Date(nowMs).toISOString(),
    filters,
    summary: {
      trackedProducts: new Set(filteredListings.map((l) => l.productId)).size,
      activeListings: filteredListings.length,
      verifiedListings: verifiedListings.length,
      estimatedOrDemoListings: estimatedOrDemoListings.length,
      staleListings: staleListingsCount,
      searchEventsInWindow: filteredSearches.length,
      priceObservationsInWindow: filteredHistory.length,
      activeCountriesCount,
    },
    dataQualityBreakdown: {
      verifiedCount: qualityVerified,
      estimatedCount: qualityEstimated,
      insufficientDataCount: qualityInsufficient,
      staleCount: qualityStale,
    },
    popularByCountry,
    mostSearchedCategories,
    fastRisingPrices,
    fallingPrices,
    productAvailability,
    sellerCompetition,
    crossCountryPriceDifferences,
    importedProductTrends,
    brandPopularity,
    demandTrends,
  };
}

export function buildBusinessReports(
  source: IntelligenceSourceData,
  options: IntelligenceEngineOptions = {},
): BusinessReportsPayload {
  const { filters, nowMs, staleAfterDays, dateFromMs, dateToMs } = normalizeFilters(source, options);
  const categoryMap = new Map(source.categories.map((c) => [c.id, c]));
  const productMap = new Map(source.products.map((p) => [p.id, p]));
  const listingMap = new Map(source.listings.map((l) => [l.id, l]));
  const enabledCountries = source.countries.filter((c) => c.isEnabled);

  const filteredListings = source.listings.filter((l) => {
    if (!l.isApproved) return false;
    if (!listingMatchesCountryFilter(l, filters.countryCode)) return false;
    if (filters.verifiedOnly && !isVerifiedProvenance(l.dataProvenance)) return false;
    return true;
  });

  const filteredHistory = source.priceHistory.filter((h) => {
    const linked = listingMap.get(h.listingId);
    if (filters.verifiedOnly && (!linked || !isVerifiedProvenance(linked.dataProvenance))) {
      return false;
    }
    if (filters.countryCode !== 'ALL' && h.countryCode !== filters.countryCode) return false;
    return isInDateWindow(h.recordedAt, dateFromMs, dateToMs);
  });

  const filteredSearches = source.searches.filter((s) => {
    if (filters.countryCode !== 'ALL' && s.countryCode !== filters.countryCode) return false;
    return isInDateWindow(s.searchedAt, dateFromMs, dateToMs);
  });

  // ==========================================================================
  // Report 1: Product Price Distribution
  // ==========================================================================
  const priceDistribution: PriceDistributionReportRow[] = [];
  for (const prod of source.products.filter((p) => p.isApproved)) {
    const offers = filteredListings.filter((l) => l.productId === prod.id && isActiveInStock(l));
    if (offers.length === 0) continue;

    const prices = offers
      .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    const verifiedCount = offers.filter((o) => isVerifiedProvenance(o.dataProvenance)).length;
    const lastObservedAt = maxTimestamp(offers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
    const avg =
      prices.length > 0 ? prices.reduce((a, b) => a + b, 0) / prices.length : null;
    const std = avg !== null ? computeStdDev(prices, avg) : null;

    const dq = classifyDataQuality({
      verifiedCount,
      estimatedCount: offers.length - verifiedCount,
      totalObservations: prices.length,
      minRequiredObservations: 2,
      lastObservedAt,
      staleAfterDays,
      nowMs,
      forceEstimated: offers.some((o) => o.currencyCode !== filters.displayCurrency) && offers.length > verifiedCount,
      insufficientReason: 'Only 1 observation recorded; at least 2 offers needed for statistical dispersion.',
    });

    const round = (v: number | null) =>
      v === null ? null : roundForCurrency(v, filters.displayCurrency, source.currencies);

    priceDistribution.push({
      productId: prod.id,
      productName: prod.name,
      brand: prod.brand,
      categoryName: categoryMap.get(prod.categoryId)?.name ?? 'General',
      sampleCount: prices.length,
      verifiedSampleCount: verifiedCount,
      minPrice: round(prices[0] ?? null),
      p25Price: round(quantile(prices, 0.25)),
      medianPrice: round(quantile(prices, 0.5)),
      averagePrice: round(avg),
      p75Price: round(quantile(prices, 0.75)),
      maxPrice: round(prices[prices.length - 1] ?? null),
      stdDev: round(std),
      lastObservedAt,
      dataQuality: dq,
    });
  }
  priceDistribution.sort((a, b) => b.sampleCount - a.sampleCount);

  // ==========================================================================
  // Report 2: Average Selling Prices
  // ==========================================================================
  const averageSellingPrices: AverageSellingPriceReportRow[] = [];
  for (const prod of source.products.filter((p) => p.isApproved)) {
    const offers = filteredListings.filter((l) => l.productId === prod.id && isActiveInStock(l));
    if (offers.length === 0) continue;

    const allPrices = offers
      .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null);
    const verOffers = offers.filter((o) => isVerifiedProvenance(o.dataProvenance));
    const verPrices = verOffers
      .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null);
    const cbOffers = offers.filter(
      (o) => o.listingType === 'cross_border' || o.listingType === 'international_import',
    );
    const cbPrices = cbOffers
      .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null);

    const avgOf = (arr: number[]) =>
      arr.length > 0
        ? roundForCurrency(arr.reduce((a, b) => a + b, 0) / arr.length, filters.displayCurrency, source.currencies)
        : null;

    const minP = allPrices.length > 0 ? Math.min(...allPrices) : null;
    const maxP = allPrices.length > 0 ? Math.max(...allPrices) : null;
    const spreadPercent =
      minP !== null && maxP !== null && minP > 0
        ? Number((((maxP - minP) / minP) * 100).toFixed(1))
        : null;

    const lastObservedAt = maxTimestamp(offers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
    const dq = classifyDataQuality({
      verifiedCount: verOffers.length,
      estimatedCount: offers.length - verOffers.length,
      totalObservations: allPrices.length,
      minRequiredObservations: 1,
      lastObservedAt,
      staleAfterDays,
      nowMs,
    });

    averageSellingPrices.push({
      productId: prod.id,
      productName: prod.name,
      brand: prod.brand,
      categoryName: categoryMap.get(prod.categoryId)?.name ?? 'General',
      countryScope: filters.countryCode,
      verifiedAvgPrice: avgOf(verPrices),
      allOffersAvgPrice: avgOf(allPrices),
      crossBorderAvgPrice: avgOf(cbPrices),
      spreadPercent,
      offerCount: offers.length,
      verifiedOfferCount: verOffers.length,
      lastObservedAt,
      dataQuality: dq,
    });
  }

  // ==========================================================================
  // Report 3: Country Comparisons
  // ==========================================================================
  const countryList =
    filters.countryCode === 'ALL'
      ? enabledCountries
      : enabledCountries.filter((c) => c.code === filters.countryCode);

  const countryComparisons: CountryComparisonReportRow[] = countryList.map((country) => {
    const cListings = source.listings.filter(
      (l) =>
        l.isApproved &&
        (l.sellerCountryCode || l.countryCode) === country.code &&
        (!filters.verifiedOnly || isVerifiedProvenance(l.dataProvenance)),
    );
    const cVerified = cListings.filter((l) => isVerifiedProvenance(l.dataProvenance));
    const cInStock = cListings.filter((l) => l.availability === 'in_stock');
    const prices = cListings
      .filter(isActiveInStock)
      .map((l) => safeConvert(l.currentPrice, l.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    const avgPrice =
      prices.length > 0
        ? roundForCurrency(prices.reduce((a, b) => a + b, 0) / prices.length, filters.displayCurrency, source.currencies)
        : null;
    const medPriceRaw = quantile(prices, 0.5);
    const medPrice =
      medPriceRaw !== null ? roundForCurrency(medPriceRaw, filters.displayCurrency, source.currencies) : null;
    const searchesInWindow = source.searches.filter(
      (s) => s.countryCode === country.code && isInDateWindow(s.searchedAt, dateFromMs, dateToMs),
    ).length;
    const lastVerifiedAt = maxTimestamp(cListings.map((l) => l.lastVerifiedAt || l.lastScannedAt));

    const dq = classifyDataQuality({
      verifiedCount: cVerified.length,
      estimatedCount: cListings.length - cVerified.length,
      totalObservations: cListings.length,
      minRequiredObservations: 1,
      lastObservedAt: lastVerifiedAt,
      staleAfterDays,
      nowMs,
      forceEstimated:
        cListings.length > 0 && country.defaultCurrency !== filters.displayCurrency,
      insufficientReason: `No verified or catalog listings recorded in ${country.name}.`,
    });

    return {
      countryCode: country.code,
      countryName: country.name,
      defaultCurrency: country.defaultCurrency,
      trackedProducts: new Set(cListings.map((l) => l.productId)).size,
      activeListings: cListings.length,
      verifiedListings: cVerified.length,
      verifiedSharePercent:
        cListings.length > 0 ? Number(((cVerified.length / cListings.length) * 100).toFixed(1)) : 0,
      averageItemPrice: avgPrice,
      medianItemPrice: medPrice,
      inStockRatePercent:
        cListings.length > 0 ? Number(((cInStock.length / cListings.length) * 100).toFixed(1)) : 0,
      searchesInWindow,
      lastVerifiedAt,
      dataQuality: dq,
    };
  });

  // ==========================================================================
  // Report 4: Seller Rankings
  // ==========================================================================
  // Precompute cheapest price and average price per product for fair benchmarking
  const productMarketAvg = new Map<string, { min: number; avg: number }>();
  for (const prod of source.products.filter((p) => p.isApproved)) {
    const prices = filteredListings
      .filter((l) => l.productId === prod.id && isActiveInStock(l))
      .map((l) => safeConvert(l.currentPrice, l.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null);
    if (prices.length > 0) {
      productMarketAvg.set(prod.id, {
        min: Math.min(...prices),
        avg: prices.reduce((a, b) => a + b, 0) / prices.length,
      });
    }
  }

  const sellerGroups = new Map<string, ProductListing[]>();
  for (const l of filteredListings) {
    const key = `${l.sellerName.trim()}|${l.sellerCountryCode || l.countryCode}`;
    const arr = sellerGroups.get(key) ?? [];
    arr.push(l);
    sellerGroups.set(key, arr);
  }

  const sellerRows: Omit<SellerRankingReportRow, 'rank'>[] = [];
  for (const [, listings] of sellerGroups.entries()) {
    const rep = listings[0];
    const verifiedCount = listings.filter((l) => isVerifiedProvenance(l.dataProvenance)).length;
    const inStockCount = listings.filter((l) => l.availability === 'in_stock').length;
    let cheapestWins = 0;
    const deltas: number[] = [];

    for (const l of listings) {
      if (!isActiveInStock(l)) continue;
      const bench = productMarketAvg.get(l.productId);
      const price = safeConvert(l.currentPrice, l.currencyCode, filters.displayCurrency, source.currencies);
      if (bench && price !== null) {
        if (Math.abs(price - bench.min) <= 0.01) cheapestWins++;
        if (bench.avg > 0) {
          deltas.push(((price - bench.avg) / bench.avg) * 100);
        }
      }
    }

    const avgDelta =
      deltas.length > 0
        ? Number((deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1))
        : null;
    const lastVerifiedAt = maxTimestamp(listings.map((l) => l.lastVerifiedAt || l.lastScannedAt));
    const dq = classifyDataQuality({
      verifiedCount,
      estimatedCount: listings.length - verifiedCount,
      totalObservations: listings.length,
      lastObservedAt: lastVerifiedAt,
      staleAfterDays,
      nowMs,
    });

    sellerRows.push({
      sellerName: rep.sellerName,
      sellerCountryCode: rep.sellerCountryCode || rep.countryCode,
      dataProvenance: rep.dataProvenance,
      activeListings: listings.length,
      verifiedListings: verifiedCount,
      productsCovered: new Set(listings.map((l) => l.productId)).size,
      cheapestPriceWins: cheapestWins,
      avgPriceDeltaVsMarketPercent: avgDelta,
      inStockRatePercent: Number(((inStockCount / listings.length) * 100).toFixed(1)),
      totalClicks: listings.reduce((s, l) => s + (l.clickCount ?? 0), 0),
      searchAppearances: listings.reduce((s, l) => s + (l.searchAppearances ?? 0), 0),
      lastVerifiedAt,
      dataQuality: dq,
    });
  }

  sellerRows.sort(
    (a, b) =>
      b.verifiedListings - a.verifiedListings ||
      b.cheapestPriceWins - a.cheapestPriceWins ||
      b.totalClicks - a.totalClicks,
  );
  const sellerRankings: SellerRankingReportRow[] = sellerRows.map((row, idx) => ({
    rank: idx + 1,
    ...row,
  }));

  // ==========================================================================
  // Report 5: Category Performance
  // ==========================================================================
  const categoryPerformance: CategoryPerformanceReportRow[] = source.categories.map((cat) => {
    const catProducts = source.products.filter((p) => p.categoryId === cat.id && p.isApproved);
    const prodIds = new Set(catProducts.map((p) => p.id));
    const catListings = filteredListings.filter((l) => prodIds.has(l.productId));
    const catVerified = catListings.filter((l) => isVerifiedProvenance(l.dataProvenance));
    const catSearches = filteredSearches.filter(
      (s) => matchSearchToCategory(s, [cat], catProducts)?.id === cat.id,
    );
    const prices = catListings
      .filter(isActiveInStock)
      .map((l) => safeConvert(l.currentPrice, l.currencyCode, filters.displayCurrency, source.currencies))
      .filter((v): v is number => v !== null);
    const avgPrice =
      prices.length > 0
        ? roundForCurrency(prices.reduce((a, b) => a + b, 0) / prices.length, filters.displayCurrency, source.currencies)
        : null;
    const lowOrOutStockCount = catListings.filter(
      (l) => l.availability === 'low_stock' || l.availability === 'out_of_stock' || l.availability === 'unavailable',
    ).length;
    const lastObservedAt = maxTimestamp(catListings.map((l) => l.lastVerifiedAt || l.lastScannedAt));
    const dq = classifyDataQuality({
      verifiedCount: catVerified.length,
      estimatedCount: catListings.length - catVerified.length,
      totalObservations: catListings.length,
      lastObservedAt,
      staleAfterDays,
      nowMs,
      insufficientReason: 'No active listings in this category under current filters.',
    });

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      productCount: catProducts.length,
      activeListings: catListings.length,
      verifiedListings: catVerified.length,
      verifiedSharePercent:
        catListings.length > 0 ? Number(((catVerified.length / catListings.length) * 100).toFixed(1)) : 0,
      searchEventsInWindow: catSearches.length,
      cumulativeSearches: catProducts.reduce((s, p) => s + p.searchCount, 0),
      averagePrice: avgPrice,
      lowOrOutStockCount,
      lastObservedAt,
      dataQuality: dq,
    };
  });
  categoryPerformance.sort((a, b) => b.activeListings - a.activeListings || b.searchEventsInWindow - a.searchEventsInWindow);

  // ==========================================================================
  // Report 6: Import Price Opportunities
  // ==========================================================================
  const importPriceOpportunities: ImportOpportunityReportRow[] = [];
  const destCountry: EastAfricaImportCountry =
    filters.countryCode !== 'ALL' &&
    (EAST_AFRICA_IMPORT_COUNTRIES as readonly string[]).includes(filters.countryCode)
      ? (filters.countryCode as EastAfricaImportCountry)
      : 'RW';
  const importCountryCfg = source.internationalCountryConfigs.find((c) => c.countryCode === destCountry);
  const supplierMap = new Map(source.internationalSuppliers.map((s) => [s.id, s]));

  if (!filters.verifiedOnly && importCountryCfg) {
    for (const intlProd of source.internationalProducts) {
      const supplier = supplierMap.get(intlProd.supplierId);
      if (!supplier || !supplier.isEnabled) continue;
      const shipping = intlProd.shippingOptions[destCountry];
      if (!shipping || !shipping.shipsToDestination) continue;

      const landed = calculateInternationalLandedCost({
        product: intlProd,
        shipping,
        countryConfig: importCountryCfg,
        displayCurrency: filters.displayCurrency,
        currencies: source.currencies,
      });

      const matchedProd = matchInternationalTitleToProduct(
        intlProd.title,
        intlProd.categoryId,
        source.products,
      );
      let localVerifiedAvgPrice: number | null = null;
      if (matchedProd) {
        const localOffers = source.listings.filter(
          (l) =>
            l.productId === matchedProd.id &&
            isActiveInStock(l) &&
            isVerifiedProvenance(l.dataProvenance) &&
            (l.sellerCountryCode || l.countryCode) === destCountry,
        );
        const prices = localOffers
          .map((o) => safeConvert(o.currentPrice, o.currencyCode, filters.displayCurrency, source.currencies))
          .filter((v): v is number => v !== null);
        if (prices.length > 0) {
          localVerifiedAvgPrice = roundForCurrency(
            prices.reduce((a, b) => a + b, 0) / prices.length,
            filters.displayCurrency,
            source.currencies,
          );
        }
      }

      const dutyAndTax = roundForCurrency(
        landed.estimatedDutyConverted + landed.estimatedTaxConverted + landed.otherFeesConverted,
        filters.displayCurrency,
        source.currencies,
      );
      const totalLanded = landed.shippingCostKnown ? landed.totalIndicativeCostConverted : null;
      const estimatedSavings =
        totalLanded !== null && localVerifiedAvgPrice !== null
          ? roundForCurrency(localVerifiedAvgPrice - totalLanded, filters.displayCurrency, source.currencies)
          : null;
      const estimatedSavingsPercent =
        estimatedSavings !== null && localVerifiedAvgPrice !== null && localVerifiedAvgPrice > 0
          ? Number(((estimatedSavings / localVerifiedAvgPrice) * 100).toFixed(1))
          : null;

      const dq = classifyDataQuality({
        verifiedCount: shipping.shippingVerified && !intlProd.isDemo ? 1 : 0,
        estimatedCount: 1,
        totalObservations: landed.shippingCostKnown ? 1 : 0,
        minRequiredObservations: 1,
        lastObservedAt: intlProd.lastVerifiedAt,
        staleAfterDays,
        nowMs,
        forceEstimated: true,
        insufficientReason: 'Unverified shipping cost; total landed cost cannot be calculated reliably.',
        estimatedReason: 'Landed cost & local arbitrage include estimated customs duties, VAT, and FX rates.',
      });

      importPriceOpportunities.push({
        id: intlProd.id,
        title: intlProd.title,
        matchedProductId: matchedProd?.id ?? null,
        supplierName: supplier.name,
        destinationCountry: destCountry,
        productPriceConverted: landed.productPriceConverted,
        shippingCostConverted: landed.shippingCostKnown ? landed.shippingCostConverted : null,
        estimatedDutyAndTaxConverted: landed.shippingCostKnown ? dutyAndTax : null,
        totalLandedCostConverted: totalLanded,
        localVerifiedAvgPrice,
        estimatedSavingsConverted: estimatedSavings,
        estimatedSavingsPercent,
        deliveryEtaDays:
          shipping.estimatedDeliveryMinDays !== null && shipping.estimatedDeliveryMaxDays !== null
            ? `${shipping.estimatedDeliveryMinDays}–${shipping.estimatedDeliveryMaxDays}d`
            : 'Unknown',
        lastVerifiedAt: intlProd.lastVerifiedAt,
        dataQuality: dq,
      });
    }
  }
  importPriceOpportunities.sort(
    (a, b) => (b.estimatedSavingsPercent ?? -999) - (a.estimatedSavingsPercent ?? -999),
  );

  // ==========================================================================
  // Report 7: Product Shortages
  // ==========================================================================
  const productShortages: ProductShortageReportRow[] = [];
  for (const prod of source.products.filter((p) => p.isApproved)) {
    const offers = filteredListings.filter((l) => l.productId === prod.id);
    if (offers.length === 0) continue;

    const inStockOffers = offers.filter((o) => o.availability === 'in_stock').length;
    const lowStockOffers = offers.filter((o) => o.availability === 'low_stock').length;
    const outOfStockOffers = offers.filter(
      (o) => o.availability === 'out_of_stock' || o.availability === 'unavailable',
    ).length;

    const hasShortage = outOfStockOffers > 0 || lowStockOffers > 0 || inStockOffers <= 1;
    if (!hasShortage) continue;

    const knownQuantities = offers
      .map((o) => o.stockQuantity)
      .filter((q): q is number => typeof q === 'number');
    const totalKnownUnits =
      knownQuantities.length > 0 ? knownQuantities.reduce((a, b) => a + b, 0) : null;

    const transitions = filteredHistory
      .filter((h) => h.productId === prod.id && h.availabilityBefore && h.availabilityAfter)
      .sort((a, b) => (parseDateMs(b.recordedAt) ?? 0) - (parseDateMs(a.recordedAt) ?? 0));
    const lastStockTransitionAt = transitions[0]?.recordedAt ?? null;
    const lastVerifiedAt = maxTimestamp(offers.map((o) => o.lastVerifiedAt || o.lastScannedAt));
    const verCount = offers.filter((o) => isVerifiedProvenance(o.dataProvenance)).length;

    let shortageReason = 'Limited supply coverage';
    if (inStockOffers === 0) shortageReason = 'Zero in-stock offers remaining';
    else if (outOfStockOffers > 0) shortageReason = `${outOfStockOffers} seller(s) out of stock`;
    else if (lowStockOffers > 0) shortageReason = `${lowStockOffers} seller(s) reporting low inventory`;
    else if (inStockOffers === 1) shortageReason = 'Single-seller bottleneck (only 1 active offer)';

    const dq = classifyDataQuality({
      verifiedCount: verCount,
      estimatedCount: offers.length - verCount,
      totalObservations: offers.length,
      lastObservedAt: lastVerifiedAt,
      staleAfterDays,
      nowMs,
    });

    productShortages.push({
      productId: prod.id,
      productName: prod.name,
      brand: prod.brand,
      categoryName: categoryMap.get(prod.categoryId)?.name ?? 'General',
      countryScope: filters.countryCode,
      totalOffers: offers.length,
      inStockOffers,
      lowStockOffers,
      outOfStockOffers,
      totalKnownUnits,
      shortageReason,
      lastStockTransitionAt,
      lastVerifiedAt,
      dataQuality: dq,
    });
  }
  productShortages.sort(
    (a, b) => b.outOfStockOffers * 3 + b.lowStockOffers * 2 - (a.outOfStockOffers * 3 + a.lowStockOffers * 2),
  );

  // ==========================================================================
  // Report 8: Price Movement Over Time
  // ==========================================================================
  const dayGroups = new Map<string, { values: number[]; verified: number; total: number }>();
  const movementEvents: PriceMovementEventRow[] = [];

  const sortedHistory = [...filteredHistory].sort(
    (a, b) => (parseDateMs(b.recordedAt) ?? 0) - (parseDateMs(a.recordedAt) ?? 0),
  );

  for (const h of sortedHistory) {
    const listing = listingMap.get(h.listingId);
    const product = productMap.get(h.productId);
    const newPriceDisplay = safeConvert(h.newPrice, h.currencyCode, filters.displayCurrency, source.currencies);
    if (newPriceDisplay === null) continue;

    const prevPriceDisplay =
      h.previousPrice !== null
        ? safeConvert(h.previousPrice, h.currencyCode, filters.displayCurrency, source.currencies)
        : null;
    const changePercent =
      prevPriceDisplay !== null && prevPriceDisplay > 0
        ? Number((((newPriceDisplay - prevPriceDisplay) / prevPriceDisplay) * 100).toFixed(2))
        : null;

    const isVer = listing ? isVerifiedProvenance(listing.dataProvenance) : false;
    const dayKey = h.recordedAt.slice(0, 10);
    const bucket = dayGroups.get(dayKey) ?? { values: [], verified: 0, total: 0 };
    bucket.values.push(newPriceDisplay);
    bucket.total++;
    if (isVer) bucket.verified++;
    dayGroups.set(dayKey, bucket);

    const dq = classifyDataQuality({
      verifiedCount: isVer ? 1 : 0,
      estimatedCount: isVer ? 0 : 1,
      totalObservations: 1,
      lastObservedAt: h.recordedAt,
      staleAfterDays,
      nowMs,
      forceEstimated: h.currencyCode !== filters.displayCurrency || !isVer,
    });

    movementEvents.push({
      id: h.id,
      productId: h.productId,
      productName: product?.name ?? listing?.rawTitle ?? 'Tracked Product',
      countryCode: h.countryCode,
      sellerName: listing?.sellerName ?? h.source,
      previousPriceDisplay: prevPriceDisplay,
      newPriceDisplay,
      changePercent,
      source: h.source,
      recordedAt: h.recordedAt,
      dataQuality: dq,
    });
  }

  const series: PriceMovementPoint[] = [...dayGroups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, bucket]) => ({
      date,
      averageNormalizedPrice: roundForCurrency(
        bucket.values.reduce((a, b) => a + b, 0) / bucket.values.length,
        filters.displayCurrency,
        source.currencies,
      ),
      minNormalizedPrice: Math.min(...bucket.values),
      maxNormalizedPrice: Math.max(...bucket.values),
      verifiedSnapshotCount: bucket.verified,
      totalSnapshotCount: bucket.total,
    }));

  const movementLastObs = sortedHistory[0]?.recordedAt ?? null;
  const movementVerifiedCount = movementEvents.filter((e) => e.dataQuality.verifiedCount > 0).length;
  const movementQuality = classifyDataQuality({
    verifiedCount: movementVerifiedCount,
    estimatedCount: movementEvents.length - movementVerifiedCount,
    totalObservations: movementEvents.length,
    minRequiredObservations: 2,
    lastObservedAt: movementLastObs,
    staleAfterDays,
    nowMs,
    insufficientReason: 'Requires at least 2 timestamped price snapshots in selected range.',
  });

  return {
    generatedAt: new Date(nowMs).toISOString(),
    filters,
    priceDistribution,
    averageSellingPrices,
    countryComparisons,
    sellerRankings,
    categoryPerformance,
    importPriceOpportunities,
    productShortages,
    priceMovementOverTime: {
      series,
      events: movementEvents.slice(0, 100),
      dataQuality: movementQuality,
    },
  };
}

// ============================================================================
// Secure CSV Exporter (RFC-4180 + Spreadsheet Formula Injection Protection)
// ============================================================================

export function sanitizeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  // Prevent CSV formula execution (=, +, -, @, tab, CR) in Excel / LibreOffice / Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvString(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(sanitizeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(sanitizeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

export function exportBusinessReportCsv(
  reports: BusinessReportsPayload,
  reportKey: BusinessReportKey,
): { filename: string; rowCount: number; csv: string } {
  const currency = reports.filters.displayCurrency;
  const country = reports.filters.countryCode;
  const dateStamp = reports.generatedAt.slice(0, 10);

  switch (reportKey) {
    case 'price_distribution': {
      const headers = [
        'Product', 'Brand', 'Category', 'Samples', 'VerifiedSamples', 'Currency',
        'MinPrice', 'P25Price', 'MedianPrice', 'AveragePrice', 'P75Price', 'MaxPrice',
        'StdDev', 'DataQuality', 'LastObservedAt',
      ];
      const rows = reports.priceDistribution.map((r) => [
        r.productName, r.brand, r.categoryName, r.sampleCount, r.verifiedSampleCount, currency,
        r.minPrice, r.p25Price, r.medianPrice, r.averagePrice, r.p75Price, r.maxPrice,
        r.stdDev, r.dataQuality.label, r.lastObservedAt,
      ]);
      return {
        filename: `rmh_price_distribution_${country}_${currency}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'average_selling_prices': {
      const headers = [
        'Product', 'Brand', 'Category', 'CountryScope', 'Currency',
        'VerifiedAvgPrice', 'AllOffersAvgPrice', 'CrossBorderAvgPrice',
        'SpreadPercent', 'OfferCount', 'VerifiedOfferCount', 'DataQuality', 'LastObservedAt',
      ];
      const rows = reports.averageSellingPrices.map((r) => [
        r.productName, r.brand, r.categoryName, r.countryScope, currency,
        r.verifiedAvgPrice, r.allOffersAvgPrice, r.crossBorderAvgPrice,
        r.spreadPercent, r.offerCount, r.verifiedOfferCount, r.dataQuality.label, r.lastObservedAt,
      ]);
      return {
        filename: `rmh_average_selling_prices_${country}_${currency}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'country_comparisons': {
      const headers = [
        'CountryCode', 'CountryName', 'DefaultCurrency', 'DisplayCurrency',
        'TrackedProducts', 'ActiveListings', 'VerifiedListings', 'VerifiedSharePercent',
        'AverageItemPrice', 'MedianItemPrice', 'InStockRatePercent', 'SearchesInWindow',
        'DataQuality', 'LastVerifiedAt',
      ];
      const rows = reports.countryComparisons.map((r) => [
        r.countryCode, r.countryName, r.defaultCurrency, currency,
        r.trackedProducts, r.activeListings, r.verifiedListings, r.verifiedSharePercent,
        r.averageItemPrice, r.medianItemPrice, r.inStockRatePercent, r.searchesInWindow,
        r.dataQuality.label, r.lastVerifiedAt,
      ]);
      return {
        filename: `rmh_country_comparisons_${currency}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'seller_rankings': {
      const headers = [
        'Rank', 'SellerName', 'CountryCode', 'Provenance', 'ActiveListings', 'VerifiedListings',
        'ProductsCovered', 'CheapestPriceWins', 'AvgDeltaVsMarketPercent', 'InStockRatePercent',
        'Clicks', 'SearchAppearances', 'DataQuality', 'LastVerifiedAt',
      ];
      const rows = reports.sellerRankings.map((r) => [
        r.rank, r.sellerName, r.sellerCountryCode, r.dataProvenance, r.activeListings, r.verifiedListings,
        r.productsCovered, r.cheapestPriceWins, r.avgPriceDeltaVsMarketPercent, r.inStockRatePercent,
        r.totalClicks, r.searchAppearances, r.dataQuality.label, r.lastVerifiedAt,
      ]);
      return {
        filename: `rmh_seller_rankings_${country}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'category_performance': {
      const headers = [
        'Category', 'TrackedProducts', 'ActiveListings', 'VerifiedListings', 'VerifiedSharePercent',
        'SearchEventsInWindow', 'CumulativeSearches', 'AveragePrice', 'DisplayCurrency',
        'LowOrOutStockCount', 'DataQuality', 'LastObservedAt',
      ];
      const rows = reports.categoryPerformance.map((r) => [
        r.categoryName, r.productCount, r.activeListings, r.verifiedListings, r.verifiedSharePercent,
        r.searchEventsInWindow, r.cumulativeSearches, r.averagePrice, currency,
        r.lowOrOutStockCount, r.dataQuality.label, r.lastObservedAt,
      ]);
      return {
        filename: `rmh_category_performance_${country}_${currency}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'import_price_opportunities': {
      const headers = [
        'ImportTitle', 'Supplier', 'DestinationCountry', 'DisplayCurrency',
        'ProductPrice', 'ShippingCost', 'EstimatedDutyAndTax', 'TotalLandedCost',
        'LocalVerifiedAvgPrice', 'EstimatedSavings', 'EstimatedSavingsPercent',
        'DeliveryEta', 'DataQuality', 'LastVerifiedAt',
      ];
      const rows = reports.importPriceOpportunities.map((r) => [
        r.title, r.supplierName, r.destinationCountry, currency,
        r.productPriceConverted, r.shippingCostConverted, r.estimatedDutyAndTaxConverted, r.totalLandedCostConverted,
        r.localVerifiedAvgPrice, r.estimatedSavingsConverted, r.estimatedSavingsPercent,
        r.deliveryEtaDays, r.dataQuality.label, r.lastVerifiedAt,
      ]);
      return {
        filename: `rmh_import_opportunities_${country}_${currency}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'product_shortages': {
      const headers = [
        'Product', 'Brand', 'Category', 'CountryScope', 'TotalOffers',
        'InStockOffers', 'LowStockOffers', 'OutOfStockOffers', 'KnownUnits',
        'ShortageReason', 'LastStockTransitionAt', 'DataQuality', 'LastVerifiedAt',
      ];
      const rows = reports.productShortages.map((r) => [
        r.productName, r.brand, r.categoryName, r.countryScope, r.totalOffers,
        r.inStockOffers, r.lowStockOffers, r.outOfStockOffers, r.totalKnownUnits,
        r.shortageReason, r.lastStockTransitionAt, r.dataQuality.label, r.lastVerifiedAt,
      ]);
      return {
        filename: `rmh_product_shortages_${country}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }

    case 'price_movement_over_time': {
      const headers = [
        'RecordedAt', 'Product', 'CountryCode', 'Seller', 'DisplayCurrency',
        'PreviousPrice', 'NewPrice', 'ChangePercent', 'Source', 'DataQuality',
      ];
      const rows = reports.priceMovementOverTime.events.map((e) => [
        e.recordedAt, e.productName, e.countryCode, e.sellerName, currency,
        e.previousPriceDisplay, e.newPriceDisplay, e.changePercent, e.source, e.dataQuality.label,
      ]);
      return {
        filename: `rmh_price_movement_${country}_${currency}_${dateStamp}.csv`,
        rowCount: rows.length,
        csv: buildCsvString(headers, rows),
      };
    }
  }
}
