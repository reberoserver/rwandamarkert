import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DataProvenance,
  DeliveryDestination,
  ListingType,
  ProductListing,
} from '../../shared/types.ts';

export function convertAmount(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  currencies: CurrencyInfo[],
): number {
  if (from === to) return amount;
  const fromInfo = currencies.find((c) => c.code === from);
  const toInfo = currencies.find((c) => c.code === to);
  if (!fromInfo || !toInfo || fromInfo.rateFromRwf <= 0) return amount;
  const inRwf = amount / fromInfo.rateFromRwf;
  return Number((inRwf * toInfo.rateFromRwf).toFixed(toInfo.decimalPlaces));
}

export function formatMoney(
  amount: number,
  currencyCode: CurrencyCode,
  currencies: CurrencyInfo[],
): string {
  const info = currencies.find((c) => c.code === currencyCode);
  const decimals = info?.decimalPlaces ?? (currencyCode === 'USD' ? 2 : 0);
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return currencyCode === 'USD' ? `$${formatted}` : `${formatted} ${currencyCode}`;
}

export function safeExternalHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // fall through
  }
  return '#';
}

export function formatProvenance(provenance: DataProvenance): string {
  switch (provenance) {
    case 'verified_vendor':
      return 'Verified Vendor';
    case 'authorized_feed':
      return 'Authorized Feed';
    case 'demo_catalog':
      return 'DEMO Catalog';
  }
}

export function formatDataFreshness(
  lastSuccessAt: string | null | undefined,
  scanIntervalMinutes = 360,
): { label: string; tone: 'fresh' | 'aging' | 'stale' | 'never'; ageText: string } {
  if (!lastSuccessAt) {
    return { label: 'Never Synced', tone: 'never', ageText: 'No completed sync yet' };
  }
  const ts = new Date(lastSuccessAt).getTime();
  if (Number.isNaN(ts)) {
    return { label: 'Unknown', tone: 'never', ageText: 'Invalid timestamp' };
  }
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  const ageText =
    diffMin < 1
      ? 'Just now'
      : diffMin < 60
        ? `${diffMin}m ago`
        : diffMin < 1440
          ? `${Math.round(diffMin / 60)}h ago`
          : `${Math.round(diffMin / 1440)}d ago`;

  const freshThreshold = Math.max(scanIntervalMinutes * 1.5, 120);
  const agingThreshold = Math.max(scanIntervalMinutes * 3, 1440);
  if (diffMin <= freshThreshold) return { label: 'Fresh', tone: 'fresh', ageText };
  if (diffMin <= agingThreshold) return { label: 'Aging', tone: 'aging', ageText };
  return { label: 'Stale', tone: 'stale', ageText };
}

export function formatListingTypeLabel(type?: ListingType): string {
  switch (type) {
    case 'local_stock':
      return 'Local Stock';
    case 'cross_border':
      return 'Cross-Border';
    case 'international_import':
      return 'International Import';
    case 'authorized_feed':
      return 'Authorized Feed';
    default:
      return 'Local Stock';
  }
}

export function getCountryName(code: CountryCode | '' | undefined, countries: CountryRegion[]): string {
  if (!code) return 'All Africa';
  return countries.find((c) => c.code === code)?.name ?? code;
}

export function estimateLandedCostClient(
  listing: ProductListing,
  destinationCountry: CountryRegion | undefined,
  targetCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
  deliveryDestinations: DeliveryDestination[],
): {
  itemPriceDisplay: number;
  shippingFeeDisplay: number;
  importDutyDisplay: number;
  vatDisplay: number;
  clearingFeeDisplay: number;
  totalLandedDisplay: number;
  isCrossBorder: boolean;
  estimatedDaysLabel: string;
} {
  const itemPriceDisplay = convertAmount(
    listing.currentPrice,
    listing.currencyCode,
    targetCurrency,
    currencies,
  );
  const sellerCountry = listing.sellerCountryCode || listing.countryCode;
  const destCode = destinationCountry?.code || listing.countryCode;
  const isCrossBorder =
    sellerCountry !== destCode || listing.listingType === 'international_import';

  const matchingZones = deliveryDestinations.filter(
    (d) => d.countryCode === destCode && d.isActive,
  );
  const primaryZone =
    matchingZones.find((z) =>
      isCrossBorder
        ? z.regionType === 'cross_border' || z.regionType === 'international_hub'
        : z.regionType === 'domestic',
    ) ?? matchingZones[0];
  const shippingFeeDisplay = primaryZone
    ? convertAmount(primaryZone.baseShippingFee, primaryZone.currencyCode, targetCurrency, currencies)
    : convertAmount(isCrossBorder ? 18 : 3, 'USD', targetCurrency, currencies);

  const taxConfig = destinationCountry?.taxConfig;
  const importDutyDisplay =
    isCrossBorder && taxConfig
      ? Number(((itemPriceDisplay * taxConfig.importDutyPercent) / 100).toFixed(2))
      : 0;
  const vatDisplay =
    isCrossBorder && taxConfig
      ? Number((((itemPriceDisplay + importDutyDisplay) * taxConfig.vatRatePercent) / 100).toFixed(2))
      : 0;
  const clearingFeeDisplay =
    isCrossBorder && taxConfig
      ? convertAmount(taxConfig.clearingFeeUsd, 'USD', targetCurrency, currencies)
      : 0;

  const targetCurrInfo = currencies.find((c) => c.code === targetCurrency);
  const decimals = targetCurrInfo?.decimalPlaces ?? 0;
  const totalLandedDisplay = Number(
    (itemPriceDisplay + shippingFeeDisplay + importDutyDisplay + vatDisplay + clearingFeeDisplay).toFixed(
      decimals,
    ),
  );

  const estimatedDaysLabel = primaryZone
    ? isCrossBorder
      ? `${primaryZone.estimatedDaysMin + 2}-${primaryZone.estimatedDaysMax + 4} days`
      : `${primaryZone.estimatedDaysMin}-${primaryZone.estimatedDaysMax} days`
    : isCrossBorder
      ? '4-8 days'
      : '1-3 days';

  return {
    itemPriceDisplay,
    shippingFeeDisplay,
    importDutyDisplay,
    vatDisplay,
    clearingFeeDisplay,
    totalLandedDisplay,
    isCrossBorder,
    estimatedDaysLabel,
  };
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
