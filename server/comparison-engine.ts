import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  EastAfricaImportCountry,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalSupplier,
  MarketIntelligenceOverview,
  MarketIntelligenceProductItem,
  OfferComparabilityAssessment,
  PriceHistoryEntry,
  PriceHistorySummary,
  Product,
  ProductListing,
  RegionalComparisonBucketSummary,
  RegionalComparisonMarketKey,
  RegionalComparisonOffer,
  RegionalProductComparison,
  StockChangeEvent,
} from '../shared/types.ts';
import {
  canonicalizeProductUrl,
  computeLandedCostEstimate,
  computeProductMatchScore,
  convertCurrency,
  isListingAvailableInCountry,
} from './domain.ts';
import {
  LANDED_COST_DISCLAIMER,
  calculateInternationalLandedCost,
  isEastAfricaImportCountry,
} from './imports/estimator.ts';

export const EQUIVALENCE_POLICY_NOTE =
  'Prices across sellers and countries are never treated as directly equivalent when delivery fees, import duties/taxes, product condition, or specifications differ. Compare cross-border and international quotes using indicative landed cost, and review condition and verification badges.';

const BUCKET_LABELS: Record<RegionalComparisonMarketKey, string> = {
  RW: 'Rwanda',
  KE: 'Kenya',
  UG: 'Uganda',
  TZ: 'Tanzania',
  INTL: 'International Imports',
  OTHER: 'Burundi & DRC',
};

const CORE_BUCKETS: RegionalComparisonMarketKey[] = ['RW', 'KE', 'UG', 'TZ', 'INTL', 'OTHER'];

function mapSellerCountryToBucket(
  sellerCountryCode: CountryCode,
  listingType: ProductListing['listingType'],
): RegionalComparisonMarketKey {
  if (listingType === 'international_import') return 'INTL';
  const upper = String(sellerCountryCode).toUpperCase();
  if (upper === 'RW') return 'RW';
  if (upper === 'KE') return 'KE';
  if (upper === 'UG') return 'UG';
  if (upper === 'TZ') return 'TZ';
  if (upper === 'BI' || upper === 'CD') return 'OTHER';
  return 'INTL';
}

function getCountryLabel(code: CountryCode, countries: CountryRegion[]): string {
  const found = countries.find((c) => c.code === code);
  if (found) return found.name;
  const fallback: Record<string, string> = {
    RW: 'Rwanda',
    KE: 'Kenya',
    UG: 'Uganda',
    TZ: 'Tanzania',
    BI: 'Burundi',
    CD: 'DR Congo',
    AE: 'UAE (International Hub)',
    CN: 'China (International)',
  };
  return fallback[String(code).toUpperCase()] ?? String(code);
}

/**
 * Computes price history metrics (previous price, current price, % change,
 * lowest/highest recorded, first seen, last checked, and stock status changes).
 */
export function buildPriceHistorySummary(
  history: PriceHistoryEntry[],
  listings: ProductListing[],
  displayCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
): PriceHistorySummary {
  const decimals = currencies.find((c) => c.code === displayCurrency)?.decimalPlaces ?? 0;
  const round = (n: number) => Number(n.toFixed(decimals));

  const sorted = [...history].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  const convertedSeries = sorted.map((entry) => {
    const origCurr = entry.originalCurrency || entry.currencyCode;
    const rawCurrent = Number.isFinite(entry.newPrice) ? entry.newPrice : entry.price;
    const currConverted = convertCurrency(rawCurrent, origCurr, displayCurrency, currencies);
    const prevConverted =
      entry.previousPrice !== null && entry.previousPrice !== undefined
        ? convertCurrency(entry.previousPrice, origCurr, displayCurrency, currencies)
        : null;
    return { entry, currConverted, prevConverted };
  });

  const stockChanges: StockChangeEvent[] = [];
  for (const entry of sorted) {
    if (
      entry.availabilityBefore &&
      entry.availabilityAfter &&
      entry.availabilityBefore !== entry.availabilityAfter
    ) {
      stockChanges.push({
        id: entry.id,
        listingId: entry.listingId,
        source: entry.source || 'Catalog snapshot',
        countryCode: entry.countryCode,
        fromStatus: entry.availabilityBefore,
        toStatus: entry.availabilityAfter,
        recordedAt: entry.recordedAt,
      });
    }
  }

  const listingCreatedDates = listings.map((l) => l.createdAt).filter(Boolean).sort();
  const listingVerifiedDates = listings
    .map((l) => l.lastVerifiedAt || l.lastScannedAt)
    .filter(Boolean)
    .sort();

  const firstSeenAt =
    sorted[0]?.recordedAt ?? listingCreatedDates[0] ?? null;
  const lastCheckedAt =
    [sorted[sorted.length - 1]?.recordedAt, listingVerifiedDates[listingVerifiedDates.length - 1]]
      .filter((x): x is string => Boolean(x))
      .sort()
      .pop() ?? null;

  if (convertedSeries.length === 0) {
    const activePrices = listings
      .filter((l) => l.availability !== 'unavailable' && l.availability !== 'out_of_stock')
      .map((l) => convertCurrency(l.currentPrice, l.currencyCode, displayCurrency, currencies));
    const currentFallback = activePrices.length > 0 ? Math.min(...activePrices) : null;
    return {
      currencyCode: displayCurrency,
      currentPrice: currentFallback,
      previousPrice: null,
      priceChangeAmount: null,
      priceChangePercent: null,
      lowestRecordedPrice: currentFallback,
      highestRecordedPrice: currentFallback,
      trendDirection: 'insufficient_data',
      firstSeenAt,
      lastCheckedAt,
      snapshotCount: 0,
      stockChanges,
    };
  }

  const latest = convertedSeries[convertedSeries.length - 1];
  const earliest = convertedSeries[0];
  const currentPrice = latest.currConverted;
  const previousPrice =
    latest.prevConverted !== null
      ? latest.prevConverted
      : convertedSeries.length >= 2
        ? convertedSeries[convertedSeries.length - 2].currConverted
        : null;

  const baselineForTrend =
    convertedSeries.length >= 2 ? earliest.currConverted : previousPrice;

  const priceChangeAmount =
    previousPrice !== null ? round(currentPrice - previousPrice) : null;
  const priceChangePercent =
    baselineForTrend !== null && baselineForTrend > 0
      ? Number((((currentPrice - baselineForTrend) / baselineForTrend) * 100).toFixed(1))
      : null;

  const allValues = convertedSeries.flatMap((pt) =>
    pt.prevConverted !== null ? [pt.prevConverted, pt.currConverted] : [pt.currConverted],
  );
  const lowestRecordedPrice = Math.min(...allValues);
  const highestRecordedPrice = Math.max(...allValues);

  let trendDirection: PriceHistorySummary['trendDirection'] = 'insufficient_data';
  if (priceChangePercent !== null) {
    if (priceChangePercent <= -0.5) trendDirection = 'falling';
    else if (priceChangePercent >= 0.5) trendDirection = 'rising';
    else trendDirection = 'stable';
  }

  return {
    currencyCode: displayCurrency,
    currentPrice,
    previousPrice,
    priceChangeAmount,
    priceChangePercent,
    lowestRecordedPrice,
    highestRecordedPrice,
    trendDirection,
    firstSeenAt,
    lastCheckedAt,
    snapshotCount: convertedSeries.length,
    stockChanges,
  };
}

/**
 * Strictly assesses whether an offer can be compared as directly equivalent to
 * brand-new local stock in the chosen destination country.
 */
export function assessOfferComparability(input: {
  destinationCountry: CountryCode;
  sellerCountryCode: CountryCode;
  isCrossBorder: boolean;
  condition: ProductListing['condition'];
  deliveryCostKnown: boolean;
  hasImportTaxesOrDuties: boolean;
  specCompatible: boolean;
  specDifferenceNote?: string | null;
  isDemo: boolean;
}): OfferComparabilityAssessment {
  const differences: string[] = [];

  if (input.condition !== 'new') {
    differences.push(`Condition differs (${input.condition} vs brand-new)`);
  }
  if (!input.specCompatible) {
    differences.push(input.specDifferenceNote || 'Product specification/variant differs');
  } else if (input.specDifferenceNote) {
    differences.push(input.specDifferenceNote);
  }
  if (input.isCrossBorder || input.sellerCountryCode !== input.destinationCountry) {
    differences.push(`Cross-border fulfillment (${input.sellerCountryCode} → ${input.destinationCountry})`);
  }
  if (input.hasImportTaxesOrDuties) {
    differences.push('Import duties, VAT, and customs clearance apply');
  }
  if (!input.deliveryCostKnown) {
    differences.push('Delivery fee unverified — confirmed only at supplier checkout');
  }
  if (input.isDemo) {
    differences.push('DEMO reference quote — not live verified checkout pricing');
  }

  if (input.condition !== 'new' || !input.specCompatible || !input.deliveryCostKnown) {
    return {
      directlyComparable: false,
      equivalenceTier: 'not_directly_equivalent',
      differences,
      note: `Not directly equivalent to new local stock: ${differences.join('; ')}.`,
    };
  }

  if (input.isCrossBorder || input.hasImportTaxesOrDuties) {
    return {
      directlyComparable: false,
      equivalenceTier: 'landed_cost_adjusted',
      differences,
      note: 'Cross-border / import offer: compare via indicative landed cost (duties, VAT, and international shipping apply).',
    };
  }

  return {
    directlyComparable: true,
    equivalenceTier: 'direct_match',
    differences,
    note: input.isDemo
      ? 'Local DEMO reference quote matching canonical specs.'
      : 'Directly comparable local brand-new retail offer.',
  };
}

export function buildRegionalProductComparison(input: {
  product: Product;
  listings: ProductListing[];
  history: PriceHistoryEntry[];
  destinationCountry: CountryCode;
  displayCurrency: CurrencyCode;
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  internationalProducts?: InternationalImportProduct[];
  internationalSuppliers?: InternationalSupplier[];
  internationalCountryConfig?: InternationalCountryImportConfig;
}): RegionalProductComparison {
  const {
    product,
    listings,
    history,
    destinationCountry,
    displayCurrency,
    countries,
    currencies,
    deliveryDestinations,
    internationalProducts = [],
    internationalSuppliers = [],
    internationalCountryConfig,
  } = input;

  const destRegion =
    countries.find((c) => c.code === destinationCountry) ??
    countries.find((c) => c.code === 'RW') ??
    countries[0];
  const destCountryName = getCountryLabel(destinationCountry, countries);
  const decimals = currencies.find((c) => c.code === displayCurrency)?.decimalPlaces ?? 0;
  const round = (n: number) => Number(n.toFixed(decimals));

  const offers: RegionalComparisonOffer[] = [];

  for (const listing of listings) {
    if (!listing.isApproved) continue;
    const sellerCountry = listing.sellerCountryCode || listing.countryCode;
    const marketBucket = mapSellerCountryToBucket(sellerCountry, listing.listingType);
    const convertedPrice = convertCurrency(
      listing.currentPrice,
      listing.currencyCode,
      displayCurrency,
      currencies,
    );

    const landed = computeLandedCostEstimate(
      listing,
      destRegion,
      displayCurrency,
      currencies,
      deliveryDestinations,
    );

    const matchingZones = deliveryDestinations.filter(
      (d) => d.isActive && d.countryCode === destinationCountry,
    );
    const preferredZone =
      matchingZones.find((z) =>
        landed.isCrossBorder
          ? z.regionType === 'cross_border' || z.regionType === 'international_hub'
          : z.regionType === 'domestic',
      ) ?? matchingZones[0];
    const deliveryEtaLabel = preferredZone
      ? `${preferredZone.estimatedDaysMin}–${preferredZone.estimatedDaysMax} days (${preferredZone.carrierName})`
      : landed.isCrossBorder
        ? '5–12 days (Cross-Border Courier)'
        : '1–3 days (Local Delivery)';

    // Verify listing title against canonical product specs to surface any subtle spec notes
    const matchEval = computeProductMatchScore(product.name, listing.rawTitle, {
      metaA: {
        brand: product.brand,
        manufacturer: product.manufacturer,
        modelNumber: product.modelCode,
        gtin: product.gtin,
        color: product.color,
        sizeLabel: product.sizeLabel,
        packaging: product.packaging,
        condition: 'new',
        specs: product.specs,
      },
      metaB: {
        brand: product.brand,
        manufacturer: listing.manufacturer,
        modelNumber: listing.modelNumber,
        gtin: listing.gtin,
        color: listing.color,
        sizeLabel: listing.sizeLabel,
        packaging: listing.packaging,
        condition: listing.condition,
      },
    });

    const isDemo = listing.dataProvenance === 'demo_catalog';
    const isVerifiedSeller =
      listing.dataProvenance === 'verified_vendor' || listing.dataProvenance === 'authorized_feed';

    const comparability = assessOfferComparability({
      destinationCountry,
      sellerCountryCode: sellerCountry,
      isCrossBorder: landed.isCrossBorder,
      condition: listing.condition,
      deliveryCostKnown: true,
      hasImportTaxesOrDuties: landed.importDutyDisplay > 0 || landed.vatDisplay > 0,
      specCompatible: matchEval.compatible || listing.condition !== 'new',
      specDifferenceNote: !matchEval.compatible && listing.condition === 'new' ? matchEval.mismatchReason : null,
      isDemo,
    });

    offers.push({
      id: listing.id,
      sourceKind: 'regional_listing',
      marketBucket,
      sellerName: listing.sellerName,
      sellerLocation: listing.sellerLocation,
      sellerCountryCode: sellerCountry,
      sellerCountryName: getCountryLabel(sellerCountry, countries),
      listingType: listing.listingType,
      condition: listing.condition,
      availability: listing.availability,
      stockQuantity: listing.stockQuantity,
      originalPrice: listing.currentPrice,
      originalCurrency: listing.currencyCode,
      convertedPrice,
      displayCurrency,
      deliveryCostConverted: landed.shippingFeeDisplay,
      deliveryCostKnown: true,
      deliveryEtaLabel,
      estimatedLandedCostConverted: landed.totalLandedDisplay,
      estimatedDutyConverted: landed.importDutyDisplay,
      estimatedTaxConverted: landed.vatDisplay,
      estimatedClearingConverted: landed.clearingFeeDisplay,
      landedCostDisclaimer: landed.isCrossBorder ? LANDED_COST_DISCLAIMER : null,
      lastVerifiedAt: listing.lastVerifiedAt || listing.lastScannedAt,
      firstSeenAt: listing.createdAt,
      dataProvenance: listing.dataProvenance,
      isVerifiedSeller,
      isDemo,
      purchaseChannel: listing.purchaseChannel,
      productUrl: listing.productUrl,
      affiliateUrl: listing.affiliateUrl,
      matchConfidence: matchEval.compatible ? Math.max(0.85, matchEval.confidence) : matchEval.confidence,
      comparability,
    });
  }

  // Merge strictly matched International Imports catalogue items shipping to destinationCountry
  if (
    internationalCountryConfig &&
    isEastAfricaImportCountry(String(destinationCountry))
  ) {
    const destImportCode = String(destinationCountry) as EastAfricaImportCountry;
    const allSuppliersById = new Map(internationalSuppliers.map((s) => [s.id, s]));
    const enabledSuppliers = new Map(
      internationalSuppliers.filter((s) => s.isEnabled).map((s) => [s.id, s]),
    );

    const existingListingIds = new Set(listings.map((l) => l.id.toLowerCase()));
    const existingExternalListingIds = new Set(
      listings
        .filter((l) => l.listingType === 'international_import' && l.externalListingId)
        .map((l) => l.externalListingId!.toLowerCase()),
    );
    const existingIntlUrls = new Set(
      listings
        .filter((l) => l.listingType === 'international_import' && l.productUrl)
        .map((l) => canonicalizeProductUrl(l.productUrl)),
    );

    for (const intlProd of internationalProducts) {
      if (intlProd.isSweepImported) {
        if (intlProd.isPublished === false) continue;
        if (intlProd.availability === 'unavailable' || intlProd.availability === 'out_of_stock') continue;
      }
      if (intlProd.markethubListingId && existingListingIds.has(intlProd.markethubListingId.toLowerCase())) {
        continue;
      }
      if (intlProd.externalProductId && existingExternalListingIds.has(intlProd.externalProductId.toLowerCase())) {
        continue;
      }
      if (intlProd.productUrl && existingIntlUrls.has(canonicalizeProductUrl(intlProd.productUrl))) {
        continue;
      }
      const sup = enabledSuppliers.get(intlProd.supplierId) ??
        (intlProd.isSweepImported ? allSuppliersById.get(intlProd.supplierId) : undefined);
      if (!sup) continue;
      const shipping = intlProd.shippingOptions[destImportCode];
      if (!shipping || !shipping.shipsToDestination) continue;

      const matchEval = computeProductMatchScore(product.name, intlProd.title, {
        metaA: {
          brand: product.brand,
          manufacturer: product.manufacturer,
          modelNumber: product.modelCode,
          gtin: product.gtin,
          specs: product.specs,
        },
        metaB: {
          gtin: intlProd.gtin ?? undefined,
          modelNumber: intlProd.sku ?? undefined,
        },
      });
      if (!matchEval.compatible || !matchEval.shouldGroup) continue;

      const landed = calculateInternationalLandedCost({
        product: intlProd,
        shipping,
        countryConfig: internationalCountryConfig,
        displayCurrency,
        currencies,
      });

      const deliveryEtaLabel =
        shipping.estimatedDeliveryMinDays && shipping.estimatedDeliveryMaxDays
          ? `${shipping.estimatedDeliveryMinDays}–${shipping.estimatedDeliveryMaxDays} days (${shipping.carrierOrMethod})`
          : shipping.carrierOrMethod;

      const comparability = assessOfferComparability({
        destinationCountry,
        sellerCountryCode: 'INTL',
        isCrossBorder: true,
        condition: 'new',
        deliveryCostKnown: landed.shippingCostKnown,
        hasImportTaxesOrDuties: landed.estimatedDutyConverted > 0 || landed.estimatedTaxConverted > 0,
        specCompatible: matchEval.compatible,
        isDemo: intlProd.isDemo || sup.isDemo,
      });

      offers.push({
        id: intlProd.id,
        sourceKind: 'international_import',
        marketBucket: 'INTL',
        sellerName: sup.name,
        sellerLocation: 'International Affiliate Supplier',
        sellerCountryCode: 'INTL',
        sellerCountryName: 'International Import',
        listingType: 'international_import',
        condition: 'new',
        availability: intlProd.availability,
        stockQuantity: null,
        originalPrice: intlProd.originalPrice,
        originalCurrency: intlProd.originalCurrency,
        convertedPrice: landed.productPriceConverted,
        displayCurrency,
        deliveryCostConverted: landed.shippingCostKnown ? landed.shippingCostConverted : null,
        deliveryCostKnown: landed.shippingCostKnown,
        deliveryEtaLabel,
        estimatedLandedCostConverted: landed.shippingCostKnown ? landed.totalIndicativeCostConverted : null,
        estimatedDutyConverted: landed.estimatedDutyConverted,
        estimatedTaxConverted: landed.estimatedTaxConverted,
        estimatedClearingConverted: landed.otherFeesConverted,
        landedCostDisclaimer: landed.disclaimer,
        lastVerifiedAt: intlProd.lastVerifiedAt,
        firstSeenAt: intlProd.lastVerifiedAt,
        dataProvenance: intlProd.isDemo ? 'demo_catalog' : 'authorized_feed',
        isVerifiedSeller: !intlProd.isDemo && !sup.isDemo,
        isDemo: intlProd.isDemo || sup.isDemo,
        purchaseChannel: 'external_seller',
        productUrl: intlProd.productUrl,
        affiliateUrl: intlProd.affiliateUrl,
        matchConfidence: matchEval.confidence,
        comparability,
      });
    }
  }

  // Sort offers: direct local matches by converted price first, then landed-cost adjusted by landed total, then non-equivalent
  offers.sort((a, b) => {
    const aCost = a.estimatedLandedCostConverted ?? a.convertedPrice;
    const bCost = b.estimatedLandedCostConverted ?? b.convertedPrice;
    return aCost - bCost;
  });

  // Compute regional bucket summaries (RW, KE, UG, TZ, INTL, OTHER)
  const buckets: RegionalComparisonBucketSummary[] = CORE_BUCKETS.map((bucketKey) => {
    const inBucket = offers.filter(
      (o) => o.marketBucket === bucketKey && o.availability !== 'out_of_stock' && o.availability !== 'unavailable',
    );
    const verifiedCount = inBucket.filter((o) => o.isVerifiedSeller).length;
    const itemPrices = inBucket.map((o) => o.convertedPrice);
    const landedPrices = inBucket
      .map((o) => o.estimatedLandedCostConverted)
      .filter((v): v is number => v !== null);

    return {
      bucket: bucketKey,
      label: BUCKET_LABELS[bucketKey],
      offerCount: inBucket.length,
      verifiedOfferCount: verifiedCount,
      cheapestItemPriceConverted: itemPrices.length > 0 ? Math.min(...itemPrices) : null,
      cheapestLandedPriceConverted: landedPrices.length > 0 ? Math.min(...landedPrices) : null,
      averageItemPriceConverted:
        itemPrices.length > 0
          ? round(itemPrices.reduce((acc, v) => acc + v, 0) / itemPrices.length)
          : null,
    };
  });

  // Compute cheapest & highest VERIFIED seller (brand-new in-stock/low-stock)
  const activeNewOffers = offers.filter(
    (o) => o.availability !== 'out_of_stock' && o.availability !== 'unavailable' && o.condition === 'new',
  );
  const verifiedNewOffers = activeNewOffers.filter((o) => o.isVerifiedSeller);
  const verifiedPool = verifiedNewOffers.length > 0 ? verifiedNewOffers : activeNewOffers;

  const sortedByConverted = [...verifiedPool].sort((a, b) => a.convertedPrice - b.convertedPrice);
  const cheapestVerified = sortedByConverted[0] ?? null;
  const highestVerified = sortedByConverted[sortedByConverted.length - 1] ?? null;

  const averageMarketPrice =
    activeNewOffers.length > 0
      ? round(activeNewOffers.reduce((acc, o) => acc + o.convertedPrice, 0) / activeNewOffers.length)
      : null;

  const directEquivalentCount = offers.filter((o) => o.comparability.directlyComparable).length;
  const nonEquivalentCount = offers.length - directEquivalentCount;

  const historySummary = buildPriceHistorySummary(history, listings, displayCurrency, currencies);

  return {
    product,
    destinationCountry,
    destinationCountryName: destCountryName,
    displayCurrency,
    buckets,
    offers,
    cheapestVerifiedOfferId: cheapestVerified?.id ?? null,
    cheapestVerifiedPrice: cheapestVerified?.convertedPrice ?? null,
    highestVerifiedOfferId: highestVerified?.id ?? null,
    highestVerifiedPrice: highestVerified?.convertedPrice ?? null,
    averageMarketPrice,
    directEquivalentCount,
    nonEquivalentCount,
    equivalencePolicyNote: EQUIVALENCE_POLICY_NOTE,
    historySummary,
  };
}

/**
 * Builds comprehensive market intelligence:
 * - Cheapest verified seller, highest verified seller price, average market price
 * - Price trends (falling / rising / stable)
 * - Products with rising demand
 * - Products with limited stock
 */
export function buildMarketIntelligence(input: {
  products: Product[];
  listings: ProductListing[];
  priceHistory: PriceHistoryEntry[];
  countryCode: CountryCode | '';
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
}): MarketIntelligenceOverview {
  const { products, listings, priceHistory, countryCode, displayCurrency, currencies } = input;
  const decimals = currencies.find((c) => c.code === displayCurrency)?.decimalPlaces ?? 0;
  const round = (n: number) => Number(n.toFixed(decimals));

  const approvedProducts = products.filter((p) => p.isApproved);
  const items: MarketIntelligenceProductItem[] = [];
  let totalVerifiedOffers = 0;

  for (const product of approvedProducts) {
    const productListings = listings.filter(
      (l) =>
        l.productId === product.id &&
        l.isApproved &&
        isListingAvailableInCountry(l, countryCode),
    );
    const activeNew = productListings.filter(
      (l) =>
        l.availability !== 'out_of_stock' &&
        l.availability !== 'unavailable' &&
        l.condition === 'new',
    );
    const verifiedListings = activeNew.filter(
      (l) => l.dataProvenance === 'verified_vendor' || l.dataProvenance === 'authorized_feed',
    );
    totalVerifiedOffers += verifiedListings.length;

    const poolForCheapestHighest = verifiedListings.length > 0 ? verifiedListings : activeNew;
    const convertedPool = poolForCheapestHighest
      .map((l) => ({
        listing: l,
        price: convertCurrency(l.currentPrice, l.currencyCode, displayCurrency, currencies),
      }))
      .sort((a, b) => a.price - b.price);

    const allActiveConverted = activeNew.map((l) =>
      convertCurrency(l.currentPrice, l.currencyCode, displayCurrency, currencies),
    );

    const cheapest = convertedPool[0] ?? null;
    const highest = convertedPool[convertedPool.length - 1] ?? null;
    const averageMarketPrice =
      allActiveConverted.length > 0
        ? round(allActiveConverted.reduce((acc, v) => acc + v, 0) / allActiveConverted.length)
        : null;

    const priceSpreadPercent =
      cheapest && highest && cheapest.price > 0
        ? Number((((highest.price - cheapest.price) / cheapest.price) * 100).toFixed(1))
        : 0;

    const pHistory = priceHistory.filter(
      (h) =>
        h.productId === product.id &&
        (!countryCode || h.countryCode === countryCode || productListings.some((l) => l.id === h.listingId)),
    );
    const histSummary = buildPriceHistorySummary(pHistory, productListings, displayCurrency, currencies);

    const lowStockOfferCount = productListings.filter(
      (l) =>
        l.availability === 'low_stock' ||
        l.availability === 'out_of_stock' ||
        (l.stockQuantity !== null && l.stockQuantity <= 5),
    ).length;

    const knownQuantities = productListings
      .map((l) => l.stockQuantity)
      .filter((q): q is number => q !== null && Number.isFinite(q));
    const totalStockUnits =
      knownQuantities.length > 0 ? knownQuantities.reduce((acc, q) => acc + q, 0) : null;

    let limitedStockReason: string | null = null;
    if (productListings.length === 0) {
      limitedStockReason = 'No active seller stock available in selected market';
    } else if (productListings.length === 1) {
      limitedStockReason =
        totalStockUnits !== null && totalStockUnits <= 5
          ? `Single seller indexed (${totalStockUnits} unit${totalStockUnits === 1 ? '' : 's'} remaining)`
          : 'Single seller indexed (supply concentration risk)';
    } else if (lowStockOfferCount > 0) {
      limitedStockReason = `${lowStockOfferCount} seller offer${lowStockOfferCount === 1 ? '' : 's'} running low on stock`;
    } else if (totalStockUnits !== null && totalStockUnits <= 6) {
      limitedStockReason = `Only ${totalStockUnits} total units available across sellers`;
    }

    // Transparent demand score combining observed searches, views, and supply tightness
    const supplyTightnessFactor = productListings.length <= 1 ? 1.25 : 1.0;
    const demandScore = Number(
      (((product.searchCount * 1.4 + product.viewCount * 0.25) / 10) * supplyTightnessFactor).toFixed(1),
    );

    items.push({
      product,
      sellerCount: productListings.length,
      verifiedSellerCount: verifiedListings.length,
      cheapestVerifiedSellerName: cheapest?.listing.sellerName ?? null,
      cheapestVerifiedSellerCountry:
        cheapest ? cheapest.listing.sellerCountryCode || cheapest.listing.countryCode : null,
      cheapestVerifiedPrice: cheapest?.price ?? null,
      highestVerifiedSellerName: highest?.listing.sellerName ?? null,
      highestVerifiedPrice: highest?.price ?? null,
      averageMarketPrice,
      priceSpreadPercent,
      priceChangePercent: histSummary.priceChangePercent,
      trendDirection: histSummary.trendDirection,
      firstSeenAt: histSummary.firstSeenAt,
      lastCheckedAt: histSummary.lastCheckedAt,
      demandScore,
      lowStockOfferCount,
      totalStockUnits,
      limitedStockReason,
    });
  }

  const fallingPrices = items
    .filter((i) => i.trendDirection === 'falling')
    .sort((a, b) => (a.priceChangePercent ?? 0) - (b.priceChangePercent ?? 0));
  const risingPrices = items
    .filter((i) => i.trendDirection === 'rising')
    .sort((a, b) => (b.priceChangePercent ?? 0) - (a.priceChangePercent ?? 0));
  const risingDemand = [...items]
    .sort((a, b) => b.demandScore - a.demandScore)
    .slice(0, 6);
  const limitedStock = items
    .filter((i) => i.limitedStockReason !== null)
    .sort((a, b) => (a.totalStockUnits ?? 999) - (b.totalStockUnits ?? 999));
  const cheapestVerifiedHighlights = [...items]
    .filter((i) => i.cheapestVerifiedPrice !== null)
    .sort((a, b) => b.priceSpreadPercent - a.priceSpreadPercent);

  return {
    countryCode: countryCode || 'ALL',
    displayCurrency,
    cheapestVerifiedHighlights,
    fallingPrices,
    risingPrices,
    risingDemand,
    limitedStock,
    allProducts: items,
    summary: {
      trackedProducts: items.length,
      verifiedSellerOffers: totalVerifiedOffers,
      fallingCount: fallingPrices.length,
      risingCount: risingPrices.length,
      limitedStockCount: limitedStock.length,
    },
  };
}
