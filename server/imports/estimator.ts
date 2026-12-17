import type {
  CurrencyCode,
  CurrencyInfo,
  EastAfricaImportCountry,
  InternationalCatalogItem,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalLandedCostBreakdown,
  InternationalShippingOption,
  InternationalSupplier,
} from '../../shared/types.ts';
import { convertCurrency } from '../domain.ts';
import { getEquivalentCategoryTokens } from './unified-publisher.ts';

export const EAST_AFRICA_IMPORT_COUNTRIES: readonly EastAfricaImportCountry[] = [
  'RW',
  'KE',
  'UG',
  'TZ',
  'BI',
  'CD',
] as const;

export const LANDED_COST_DISCLAIMER =
  'Indicative estimate only — not an official customs assessment, tax ruling, or guaranteed final checkout price. Final item price, international shipping, customs duties, and local clearance charges are determined by the supplier and destination customs authority.';

export function isEastAfricaImportCountry(code: string): code is EastAfricaImportCountry {
  return (EAST_AFRICA_IMPORT_COUNTRIES as readonly string[]).includes(code);
}

/**
 * Strictly determines whether free shipping is verified for the selected destination
 * and applicable order conditions. Never assumes free shipping if unverified.
 */
export function isFreeShippingVerifiedForDestination(
  shipping: InternationalShippingOption | undefined,
  productPriceUsd: number,
): boolean {
  if (!shipping) return false;
  if (!shipping.shipsToDestination || !shipping.shippingVerified) return false;
  if (!shipping.freeShippingEligible) return false;
  if (shipping.freeShippingMinOrderUsd !== null && shipping.freeShippingMinOrderUsd > 0) {
    return productPriceUsd >= shipping.freeShippingMinOrderUsd;
  }
  return shipping.shippingCost === 0;
}

export function calculateInternationalLandedCost(input: {
  product: InternationalImportProduct;
  shipping: InternationalShippingOption;
  countryConfig: InternationalCountryImportConfig;
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
}): InternationalLandedCostBreakdown {
  const { product, shipping, countryConfig, displayCurrency, currencies } = input;

  const productPriceUsd = convertCurrency(
    product.originalPrice,
    product.originalCurrency,
    'USD',
    currencies,
  );
  const productPriceConverted = convertCurrency(
    product.originalPrice,
    product.originalCurrency,
    displayCurrency,
    currencies,
  );

  const freeVerified = isFreeShippingVerifiedForDestination(shipping, productPriceUsd);
  const shippingCostKnown = shipping.shippingVerified && (freeVerified || shipping.shippingCost !== null);

  const rawShippingAmount = freeVerified ? 0 : (shipping.shippingCost ?? 0);
  const shippingCostUsd = shippingCostKnown
    ? convertCurrency(rawShippingAmount, shipping.shippingCurrency, 'USD', currencies)
    : 0;
  const shippingCostConverted = shippingCostKnown
    ? convertCurrency(rawShippingAmount, shipping.shippingCurrency, displayCurrency, currencies)
    : 0;

  const cifUsd = productPriceUsd + shippingCostUsd;
  const cifConverted = productPriceConverted + shippingCostConverted;

  const dutyApplies =
    countryConfig.deMinimisThresholdUsd <= 0 || cifUsd > countryConfig.deMinimisThresholdUsd;
  const effectiveDutyRate = dutyApplies ? Math.max(0, countryConfig.importDutyPercent) : 0;
  const effectiveVatRate = Math.max(0, countryConfig.vatPercent);

  const estimatedDutyConverted = Number(((cifConverted * effectiveDutyRate) / 100).toFixed(2));
  const estimatedTaxConverted = Number(
    (((cifConverted + estimatedDutyConverted) * effectiveVatRate) / 100).toFixed(2),
  );
  const otherFeesConverted = convertCurrency(
    Math.max(0, countryConfig.otherFeesUsd),
    'USD',
    displayCurrency,
    currencies,
  );

  const totalIndicativeCostConverted = Number(
    (
      productPriceConverted +
      shippingCostConverted +
      estimatedDutyConverted +
      estimatedTaxConverted +
      otherFeesConverted
    ).toFixed(2),
  );

  return {
    productPriceConverted: Number(productPriceConverted.toFixed(2)),
    shippingCostConverted: Number(shippingCostConverted.toFixed(2)),
    shippingCostKnown,
    estimatedDutyConverted,
    estimatedTaxConverted,
    otherFeesConverted: Number(otherFeesConverted.toFixed(2)),
    totalIndicativeCostConverted,
    currencyCode: displayCurrency,
    dutyRatePercent: effectiveDutyRate,
    taxRatePercent: effectiveVatRate,
    otherFeesLabel: countryConfig.otherFeesLabel,
    disclaimer: LANDED_COST_DISCLAIMER,
  };
}

export interface InternationalCatalogQuery {
  country: EastAfricaImportCountry;
  currency: CurrencyCode;
  q?: string;
  category?: string;
  supplier?: string;
  availability?: 'all' | 'in_stock' | 'low_stock';
  shippingFilter?: 'all' | 'free_shipping' | 'paid_shipping' | 'fast_delivery' | 'unverified_shipping';
  sort?: 'best_value' | 'lowest_total' | 'fast_delivery' | 'lowest_price';
}

export function filterAndSortInternationalCatalog(input: {
  products: InternationalImportProduct[];
  suppliers: InternationalSupplier[];
  countryConfig: InternationalCountryImportConfig;
  currencies: CurrencyInfo[];
  query: InternationalCatalogQuery;
}): InternationalCatalogItem[] {
  const { products, suppliers, countryConfig, currencies, query } = input;
  const allSuppliersById = new Map<string, InternationalSupplier>();
  for (const s of suppliers) {
    allSuppliersById.set(s.id, s);
  }
  const enabledSuppliers = new Map<string, InternationalSupplier>();
  for (const s of suppliers) {
    if (s.isEnabled) enabledSuppliers.set(s.id, s);
  }

  const search = (query.q ?? '').trim().toLowerCase();
  const categoryFilter = (query.category ?? '').trim().toLowerCase();
  const categoryTokens = categoryFilter ? getEquivalentCategoryTokens(categoryFilter) : [];
  const supplierFilter = (query.supplier ?? '').trim().toLowerCase();
  const availabilityFilter = query.availability ?? 'all';
  const shippingFilter = query.shippingFilter ?? 'all';

  const matched: InternationalCatalogItem[] = [];

  for (const product of products) {
    if (product.availability === 'unavailable' || product.availability === 'out_of_stock') continue;
    if (availabilityFilter === 'in_stock' && product.availability !== 'in_stock') continue;
    if (availabilityFilter === 'low_stock' && product.availability !== 'low_stock') continue;

    if (product.isSweepImported && product.isPublished === false) {
      continue;
    }

    const supplier = enabledSuppliers.get(product.supplierId) ??
      (product.isSweepImported ? allSuppliersById.get(product.supplierId) : undefined);
    if (!supplier) continue;
    if (supplier.status === 'paused' && !product.isSweepImported) continue;

    // Phase 3 strict rule: only display products that have a shipping option for the selected destination.
    // Never assume an item ships to every country.
    const shipping = product.shippingOptions[query.country];
    if (!shipping || !shipping.shipsToDestination) continue;

    if (
      categoryTokens.length > 0 &&
      !categoryTokens.includes(product.categorySlug.toLowerCase()) &&
      !categoryTokens.includes(product.categoryId.toLowerCase())
    ) {
      continue;
    }
    if (supplierFilter && supplier.id.toLowerCase() !== supplierFilter && supplier.slug.toLowerCase() !== supplierFilter) {
      continue;
    }
    if (search) {
      const hay = `${product.title} ${product.brand ?? ''} ${product.description} ${product.categoryName} ${supplier.name} ${product.sku ?? ''} ${product.gtin ?? ''}`.toLowerCase();
      if (!hay.includes(search)) continue;
    }

    const priceUsd = convertCurrency(product.originalPrice, product.originalCurrency, 'USD', currencies);
    const rwStatusBlocked =
      query.country === 'RW' &&
      product.rwandaShippingStatus !== undefined &&
      product.rwandaShippingStatus !== 'FREE_TO_RWANDA';
    const freeVerified = !rwStatusBlocked && isFreeShippingVerifiedForDestination(shipping, priceUsd);

    if (shippingFilter === 'free_shipping') {
      if (!freeVerified) continue;
    } else if (shippingFilter === 'paid_shipping') {
      if (!shipping.shippingVerified || freeVerified || (shipping.shippingCost ?? 0) <= 0) continue;
    } else if (shippingFilter === 'fast_delivery') {
      if (!shipping.shippingVerified || !shipping.isFastDelivery) continue;
    } else if (shippingFilter === 'unverified_shipping') {
      if (shipping.shippingVerified) continue;
    }

    const landedCost = calculateInternationalLandedCost({
      product,
      shipping,
      countryConfig,
      displayCurrency: query.currency,
      currencies,
    });

    const totalUsd = convertCurrency(
      landedCost.totalIndicativeCostConverted,
      query.currency,
      'USD',
      currencies,
    );

    // Value score favors verified shipping, free shipping, faster transit, good ratings, and competitive landed cost
    const ratingBonus = (product.rating ?? 4.0) * 12;
    const freeBonus = freeVerified ? 18 : 0;
    const fastBonus = shipping.shippingVerified && shipping.isFastDelivery ? 14 : 0;
    const verifiedBonus = shipping.shippingVerified ? 15 : -25;
    const speedPenalty = shipping.estimatedDeliveryMaxDays ? Math.min(25, shipping.estimatedDeliveryMaxDays * 0.6) : 15;
    const pricePenalty = Math.min(35, Math.log10(Math.max(10, totalUsd)) * 11);
    const valueScore = Number((ratingBonus + freeBonus + fastBonus + verifiedBonus - speedPenalty - pricePenalty).toFixed(2));

    matched.push({
      product,
      supplier: {
        id: supplier.id,
        name: supplier.name,
        slug: supplier.slug,
        isDemo: supplier.isDemo,
        portalUrl: supplier.portalUrl,
      },
      shipping,
      convertedPrice: landedCost.productPriceConverted,
      displayCurrency: query.currency,
      landedCost,
      valueScore,
    });
  }

  const sortMode = query.sort ?? 'best_value';
  matched.sort((a, b) => {
    if (sortMode === 'lowest_total') {
      // Verified shipping totals sort ahead of unverified shipping
      if (a.shipping.shippingVerified !== b.shipping.shippingVerified) {
        return a.shipping.shippingVerified ? -1 : 1;
      }
      return a.landedCost.totalIndicativeCostConverted - b.landedCost.totalIndicativeCostConverted;
    }
    if (sortMode === 'lowest_price') {
      return a.convertedPrice - b.convertedPrice;
    }
    if (sortMode === 'fast_delivery') {
      const aDays = a.shipping.shippingVerified ? (a.shipping.estimatedDeliveryMaxDays ?? 999) : 9999;
      const bDays = b.shipping.shippingVerified ? (b.shipping.estimatedDeliveryMaxDays ?? 999) : 9999;
      if (aDays !== bDays) return aDays - bDays;
      return a.landedCost.totalIndicativeCostConverted - b.landedCost.totalIndicativeCostConverted;
    }
    // default: best_value
    return b.valueScore - a.valueScore;
  });

  return matched;
}
