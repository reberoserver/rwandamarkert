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
import type { StorefrontLanguage } from './i18n.ts';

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

export function formatProvenance(
  provenance: DataProvenance,
  lang: StorefrontLanguage = 'en',
): string {
  if (lang === 'fr') {
    switch (provenance) {
      case 'verified_vendor':
        return 'Vendeur vérifié';
      case 'authorized_feed':
        return 'Flux autorisé';
      case 'demo_catalog':
        return 'Catalogue DÉMO';
    }
  }
  if (lang === 'rw') {
    switch (provenance) {
      case 'verified_vendor':
        return 'Umucuruzi wemejwe';
      case 'authorized_feed':
        return 'Isoko ryemewe';
      case 'demo_catalog':
        return 'Urutonde rwa DEMO';
    }
  }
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
  lang: StorefrontLanguage = 'en',
): { label: string; tone: 'fresh' | 'aging' | 'stale' | 'never'; ageText: string } {
  if (!lastSuccessAt) {
    if (lang === 'fr') return { label: 'Jamais synchronisé', tone: 'never', ageText: 'Aucune synchro terminée' };
    if (lang === 'rw') return { label: 'Nta guhuzwa kurakorwa', tone: 'never', ageText: 'Nta guhuzwa kwari kwuzura' };
    return { label: 'Never Synced', tone: 'never', ageText: 'No completed sync yet' };
  }
  const ts = new Date(lastSuccessAt).getTime();
  if (Number.isNaN(ts)) {
    if (lang === 'fr') return { label: 'Inconnu', tone: 'never', ageText: 'Horodatage invalide' };
    if (lang === 'rw') return { label: 'Ntibizwi', tone: 'never', ageText: 'Igihe ntikigaragara neza' };
    return { label: 'Unknown', tone: 'never', ageText: 'Invalid timestamp' };
  }
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  const ageText =
    lang === 'fr'
      ? diffMin < 1
        ? 'À l’instant'
        : diffMin < 60
          ? `il y a ${diffMin} min`
          : diffMin < 1440
            ? `il y a ${Math.round(diffMin / 60)} h`
            : `il y a ${Math.round(diffMin / 1440)} j`
      : lang === 'rw'
        ? diffMin < 1
          ? 'Ubu nyine'
          : diffMin < 60
            ? `hashize iminota ${diffMin}`
            : diffMin < 1440
              ? `hashize amasaha ${Math.round(diffMin / 60)}`
              : `hashize iminsi ${Math.round(diffMin / 1440)}`
        : diffMin < 1
          ? 'Just now'
          : diffMin < 60
            ? `${diffMin}m ago`
            : diffMin < 1440
              ? `${Math.round(diffMin / 60)}h ago`
              : `${Math.round(diffMin / 1440)}d ago`;

  const freshThreshold = Math.max(scanIntervalMinutes * 1.5, 120);
  const agingThreshold = Math.max(scanIntervalMinutes * 3, 1440);
  if (diffMin <= freshThreshold) {
    return { label: lang === 'fr' ? 'Récent' : lang === 'rw' ? 'Bishya' : 'Fresh', tone: 'fresh', ageText };
  }
  if (diffMin <= agingThreshold) {
    return { label: lang === 'fr' ? 'Vieillissant' : lang === 'rw' ? 'Bimaze igihe' : 'Aging', tone: 'aging', ageText };
  }
  return { label: lang === 'fr' ? 'Obsolète' : lang === 'rw' ? 'Bishaje' : 'Stale', tone: 'stale', ageText };
}

export function formatListingTypeLabel(
  type?: ListingType,
  lang: StorefrontLanguage = 'en',
): string {
  if (lang === 'fr') {
    switch (type) {
      case 'local_stock':
        return 'Stock local';
      case 'cross_border':
        return 'Transfrontalier';
      case 'international_import':
        return 'Import international';
      case 'authorized_feed':
        return 'Flux autorisé';
      default:
        return 'Stock local';
    }
  }
  if (lang === 'rw') {
    switch (type) {
      case 'local_stock':
        return 'Ububiko bw’imbere';
      case 'cross_border':
        return 'Kwambuka imipaka';
      case 'international_import':
        return 'Ibiva mu mahanga';
      case 'authorized_feed':
        return 'Isoko ryemewe';
      default:
        return 'Ububiko bw’imbere';
    }
  }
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

export function getCountryName(
  code: CountryCode | '' | undefined,
  countries: CountryRegion[],
  lang: StorefrontLanguage = 'en',
): string {
  if (!code) {
    if (lang === 'fr') return 'Toute l’Afrique';
    if (lang === 'rw') return 'Afurika Yose';
    return 'All Africa';
  }
  return countries.find((c) => c.code === code)?.name ?? code;
}

export function estimateLandedCostClient(
  listing: ProductListing,
  destinationCountry: CountryRegion | undefined,
  targetCurrency: CurrencyCode,
  currencies: CurrencyInfo[],
  deliveryDestinations: DeliveryDestination[],
  lang: StorefrontLanguage = 'en',
): {
  itemPriceDisplay: number;
  shippingFeeDisplay: number;
  importDutyDisplay: number;
  vatDisplay: number;
  clearingFeeDisplay: number;
  totalLandedDisplay: number;
  isCrossBorder: boolean;
  estimatedDaysLabel: string;
  verifiedFreeToRwanda: boolean;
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

  const verifiedFreeToRwanda =
    destCode === 'RW' &&
    listing.freeShippingEligible === true &&
    listing.rwandaShippingStatus === 'FREE_TO_RWANDA' &&
    (listing.shippingCost ?? 0) === 0;

  const matchingZones = deliveryDestinations.filter(
    (d) => d.countryCode === destCode && d.isActive,
  );
  const primaryZone =
    matchingZones.find((z) =>
      isCrossBorder
        ? z.regionType === 'cross_border' || z.regionType === 'international_hub'
        : z.regionType === 'domestic',
    ) ?? matchingZones[0];

  const shippingFeeDisplay = verifiedFreeToRwanda
    ? 0
    : listing.shippingCost !== undefined && listing.shippingCost !== null && listing.shippingCurrency
      ? convertAmount(listing.shippingCost, listing.shippingCurrency, targetCurrency, currencies)
      : primaryZone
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

  const daysUnit = lang === 'fr' ? 'jours' : lang === 'rw' ? 'iminsi' : 'days';
  const estimatedDaysLabel =
    listing.estimatedDeliveryMinDays != null && listing.estimatedDeliveryMaxDays != null
      ? `${listing.estimatedDeliveryMinDays}-${listing.estimatedDeliveryMaxDays} ${daysUnit}`
      : primaryZone
        ? isCrossBorder
          ? `${primaryZone.estimatedDaysMin + 2}-${primaryZone.estimatedDaysMax + 4} ${daysUnit}`
          : `${primaryZone.estimatedDaysMin}-${primaryZone.estimatedDaysMax} ${daysUnit}`
        : isCrossBorder
          ? `4-8 ${daysUnit}`
          : `1-3 ${daysUnit}`;

  return {
    itemPriceDisplay,
    shippingFeeDisplay,
    importDutyDisplay,
    vatDisplay,
    clearingFeeDisplay,
    totalLandedDisplay,
    isCrossBorder,
    estimatedDaysLabel,
    verifiedFreeToRwanda,
  };
}

export function extractProductCardTelemetry(
  listings: ProductListing[],
  lang: StorefrontLanguage = 'en',
): {
  freeShippingVerified: boolean;
  deliveryLabel: string | null;
  genuineRating: number | null;
  genuineReviewCount: number | null;
} {
  const freeVerifiedListing = listings.find(
    (l) =>
      l.freeShippingEligible === true &&
      l.rwandaShippingStatus === 'FREE_TO_RWANDA' &&
      (l.shippingCost ?? 0) === 0,
  );
  const etaSource = freeVerifiedListing ?? listings.find((l) => l.estimatedDeliveryMinDays != null);
  const daysUnit = lang === 'fr' ? 'jours' : lang === 'rw' ? 'iminsi' : 'days';
  const deliveryLabel =
    etaSource?.estimatedDeliveryMinDays != null && etaSource?.estimatedDeliveryMaxDays != null
      ? `RW ${etaSource.estimatedDeliveryMinDays}-${etaSource.estimatedDeliveryMaxDays} ${daysUnit}`
      : null;

  const ratedListing = listings.find((l) => l.sellerRating != null && l.sellerRating > 0);
  return {
    freeShippingVerified: Boolean(freeVerifiedListing),
    deliveryLabel,
    genuineRating: ratedListing?.sellerRating ?? null,
    genuineReviewCount: ratedListing?.reviewCount ?? null,
  };
}

export function formatDateShort(
  iso: string | null | undefined,
  lang: StorefrontLanguage = 'en',
): string {
  if (!iso) return lang === 'fr' ? 'Jamais' : lang === 'rw' ? 'Nta na rimwe' : 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return lang === 'fr' ? 'Inconnu' : lang === 'rw' ? 'Ntibizwi' : 'Unknown';
  }
  const locale = lang === 'fr' ? 'fr-FR' : lang === 'rw' ? 'rw-RW' : 'en-US';
  return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
}
