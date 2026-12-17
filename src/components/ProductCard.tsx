import { memo } from 'react';
import { Check, Heart, Scale, Star, Truck } from 'lucide-react';
import type {
  CountryCode,
  CurrencyCode,
  CurrencyInfo,
  Product,
  ProductListing,
  PriceAnalyticsSummary,
} from '../../shared/types.ts';
import { convertAmount, formatMoney } from '../utils/format.ts';
import { getStorefrontCopy, type StorefrontLanguage } from '../utils/i18n.ts';
import { ProductVisual } from './ProductVisual.tsx';

export type ProductSourceKind =
  | 'local_seller'
  | 'regional_seller'
  | 'external_marketplace'
  | 'international_import'
  | 'sponsored_listing';

export interface ProductCardProps {
  product: Product;
  listings: ProductListing[];
  analytics: PriceAnalyticsSummary;
  selectedCurrency: CurrencyCode;
  selectedCountry: CountryCode | '';
  currencies: CurrencyInfo[];
  language?: StorefrontLanguage;
  isFavorited: boolean;
  isCompared: boolean;
  layout?: 'grid' | 'list' | 'rail';
  genuineRating?: number | null;
  genuineReviewCount?: number | null;
  deliveryLabel?: string | null;
  freeShippingVerified?: boolean;
  onSelectProduct: (productId: string) => void;
  onToggleFavorite: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

export function resolveProductSourceKind(
  listing: ProductListing | undefined,
  language: StorefrontLanguage = 'en',
): {
  kind: ProductSourceKind;
  label: string;
  toneClass: string;
  badgeClass: string;
} {
  const copy = getStorefrontCopy(language);
  if (!listing) {
    return {
      kind: 'local_seller',
      label: copy.localSeller,
      toneClass: 'text-[#007600] font-medium',
      badgeClass: 'bg-emerald-50 text-[#007600] border-emerald-200',
    };
  }
  if (listing.isSponsored) {
    return {
      kind: 'sponsored_listing',
      label: copy.sponsoredListing,
      toneClass: 'text-amber-800 font-semibold',
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    };
  }
  if (listing.listingType === 'international_import') {
    return {
      kind: 'international_import',
      label: copy.internationalImport,
      toneClass: 'text-sky-800 font-medium',
      badgeClass: 'bg-sky-50 text-sky-900 border-sky-200',
    };
  }
  if (listing.listingType === 'cross_border') {
    return {
      kind: 'regional_seller',
      label: copy.regionalSeller,
      toneClass: 'text-indigo-800 font-medium',
      badgeClass: 'bg-indigo-50 text-indigo-900 border-indigo-200',
    };
  }
  if (listing.purchaseChannel === 'external_seller' || listing.listingType === 'authorized_feed') {
    return {
      kind: 'external_marketplace',
      label: copy.externalMarketplace,
      toneClass: 'text-slate-700 font-medium',
      badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    };
  }
  return {
    kind: 'local_seller',
    label: copy.localSeller,
    toneClass: 'text-[#007600] font-medium',
    badgeClass: 'bg-emerald-50 text-[#007600] border-emerald-200',
  };
}

export const ProductCard = memo(function ProductCard({
  product,
  listings,
  analytics,
  selectedCurrency,
  selectedCountry,
  currencies,
  language = 'en',
  isFavorited,
  isCompared,
  layout = 'grid',
  genuineRating = null,
  genuineReviewCount = null,
  deliveryLabel = null,
  freeShippingVerified = false,
  onSelectProduct,
  onToggleFavorite,
  onToggleCompare,
}: ProductCardProps) {
  const copy = getStorefrontCopy(language);

  const cheapestListing =
    listings.find((l) => l.id === analytics.cheapestListingId) ??
    [...listings].sort(
      (a, b) =>
        convertAmount(a.currentPrice, a.currencyCode, selectedCurrency, currencies) -
        convertAmount(b.currentPrice, b.currencyCode, selectedCurrency, currencies),
    )[0];

  const sourceMeta = resolveProductSourceKind(cheapestListing, language);
  const sellerCountry = cheapestListing?.sellerCountryCode || cheapestListing?.countryCode || 'RW';

  const currentConverted =
    analytics.cheapestPrice ??
    (cheapestListing
      ? convertAmount(cheapestListing.currentPrice, cheapestListing.currencyCode, selectedCurrency, currencies)
      : null);

  // Discounts displayed strictly when verified originalPrice > currentPrice
  const hasVerifiedDiscount =
    Boolean(cheapestListing?.originalPrice) &&
    Number(cheapestListing?.originalPrice) > Number(cheapestListing?.currentPrice);

  const originalConverted =
    hasVerifiedDiscount && cheapestListing?.originalPrice
      ? convertAmount(cheapestListing.originalPrice, cheapestListing.currencyCode, selectedCurrency, currencies)
      : null;

  const discountPercent =
    hasVerifiedDiscount && cheapestListing?.originalPrice
      ? Math.round(
          ((cheapestListing.originalPrice - cheapestListing.currentPrice) / cheapestListing.originalPrice) * 100,
        )
      : null;

  const stockLabel = !cheapestListing
    ? copy.checkAvailability
    : cheapestListing.availability === 'in_stock'
      ? cheapestListing.stockQuantity !== null
        ? `${copy.inStock} (${cheapestListing.stockQuantity})`
        : copy.inStock
      : cheapestListing.availability === 'low_stock'
        ? cheapestListing.stockQuantity !== null
          ? `${copy.lowStock} (${cheapestListing.stockQuantity})`
          : copy.lowStock
        : copy.outOfStock;

  const stockToneClass =
    cheapestListing?.availability === 'in_stock'
      ? 'text-[#007600] font-medium'
      : cheapestListing?.availability === 'low_stock'
        ? 'text-[#B12704] font-medium'
        : 'text-slate-500';

  const computedDelivery =
    deliveryLabel ??
    (cheapestListing?.deliveryDestinations?.length
      ? `${copy.deliversToPrefix} ${cheapestListing.deliveryDestinations.slice(0, 2).join(', ')}`
      : cheapestListing?.listingType === 'cross_border'
        ? copy.crossBorderCourier
        : selectedCountry
          ? `${copy.deliversToPrefix} ${selectedCountry}`
          : copy.eastAfricaDelivery);

  const isList = layout === 'list';
  const isRail = layout === 'rail';

  return (
    <article
      className={`bg-white border border-slate-200 rounded hover:border-slate-300 hover:shadow-sm transition-all duration-150 flex ${
        isList ? 'flex-col sm:flex-row' : 'flex-col justify-between'
      } ${isRail ? 'w-[244px] sm:w-[256px] shrink-0 h-full' : 'h-full'}`}
    >
      {/* Standardized 4:3 Image Container */}
      <button
        type="button"
        onClick={() => onSelectProduct(product.id)}
        className={`relative bg-[#f7f8f8] overflow-hidden text-left shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e77600] ${
          isList ? 'w-full sm:w-56 aspect-[4/3]' : 'w-full aspect-[4/3]'
        }`}
      >
        <ProductVisual
          src={product.images[0]}
          alt={product.name}
          brand={product.brand}
          modelCode={product.modelCode}
          lazy
          className="w-full h-full hover:scale-[1.02] transition-transform duration-150"
        />
        {discountPercent && discountPercent > 0 ? (
          <span className="absolute top-2 left-2 bg-[#CC0C39] text-white text-[11px] font-bold px-2 py-0.5 rounded-sm tabular-nums">
            -{discountPercent}%
          </span>
        ) : null}
        <span
          className={`absolute bottom-2 left-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-sm border ${sourceMeta.badgeClass}`}
        >
          {sourceMeta.label}
        </span>
      </button>

      {/* Content + Purchase Action Area */}
      <div className={`p-3.5 flex-1 flex flex-col justify-between gap-2.5 ${isList ? 'sm:p-4' : ''}`}>
        <div className="space-y-1.5">
          {/* Brand + Model / Demo Indicator */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 font-semibold truncate">
              {product.brand}
              <span className="font-mono text-slate-400 font-normal ml-1.5">{product.modelCode}</span>
            </span>
            {cheapestListing?.dataProvenance === 'demo_catalog' ? (
              <span className="text-[10px] font-mono uppercase text-amber-800 bg-amber-50 border border-amber-200 px-1 rounded-sm shrink-0">
                DEMO
              </span>
            ) : null}
          </div>

          {/* Product Name (Untranslated canonical product title & model) */}
          <h3 className="text-sm font-medium text-[#0f1111] leading-snug line-clamp-2 min-h-[2.5rem]">
            <button
              type="button"
              onClick={() => onSelectProduct(product.id)}
              className="text-left hover:text-[#c7511f] transition-colors focus-visible:outline-none focus-visible:underline"
            >
              {product.name}
            </button>
          </h3>

          {/* Genuine Rating ONLY when genuine reviews exist */}
          {genuineRating !== null && genuineRating > 0 ? (
            <div className="flex items-center gap-1 text-xs text-slate-700 tabular-nums">
              <div className="flex items-center text-[#de7921]" aria-label={`${copy.ratedWord} ${genuineRating} ${copy.outOfFiveWord}`}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3.5 h-3.5 ${star <= Math.round(genuineRating) ? 'fill-[#ffa41c] text-[#de7921]' : 'text-slate-300'}`}
                  />
                ))}
              </div>
              <span className="font-medium">{genuineRating.toFixed(1)}</span>
              {genuineReviewCount ? <span className="text-slate-500">({genuineReviewCount})</span> : null}
            </div>
          ) : null}

          {isList ? (
            <p className="text-xs text-slate-600 line-clamp-2">{product.description}</p>
          ) : null}

          {/* Price Block with clear tabular numerals */}
          <div className="pt-0.5 space-y-0.5">
            <div className="flex items-baseline flex-wrap gap-1.5 tabular-nums">
              <span className="text-lg font-bold tracking-tight text-[#0f1111]">
                {currentConverted !== null
                  ? formatMoney(currentConverted, selectedCurrency, currencies)
                  : copy.unavailableLabel}
              </span>
              {originalConverted !== null && currentConverted !== null && originalConverted > currentConverted ? (
                <span className="text-xs text-slate-500 line-through">
                  {formatMoney(originalConverted, selectedCurrency, currencies)}
                </span>
              ) : null}
            </div>

            {cheapestListing && cheapestListing.currencyCode !== selectedCurrency ? (
              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                {copy.sellerPriceLabel}: {formatMoney(cheapestListing.currentPrice, cheapestListing.currencyCode, currencies)}
              </p>
            ) : null}

            {listings.length > 1 && analytics.averagePrice !== null ? (
              <p className="text-[11px] text-slate-600 tabular-nums">
                {listings.length} {copy.offersLabel} · {copy.avgLabel}{' '}
                {formatMoney(analytics.averagePrice, selectedCurrency, currencies)}
              </p>
            ) : null}
          </div>

          {/* Seller, Country, Stock & Delivery Metadata */}
          <div className="space-y-0.5 pt-1 text-[11px] leading-tight">
            {cheapestListing ? (
              <p className="text-slate-700 truncate">
                {copy.sellerLabel}: <strong className="font-semibold text-[#0f1111]">{cheapestListing.sellerName}</strong>{' '}
                <span className="font-mono text-slate-500">· {sellerCountry}</span>
              </p>
            ) : null}
            <p className={stockToneClass}>{stockLabel}</p>
            <p className="text-slate-600 flex items-center gap-1 truncate">
              <Truck className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate">{computedDelivery}</span>
            </p>
            {freeShippingVerified ? (
              <p className="text-[#007600] font-semibold inline-flex items-center gap-1">
                <Check className="w-3 h-3" />
                {copy.verifiedFreeShipping}
              </p>
            ) : null}
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectProduct(product.id)}
            className="flex-1 py-1.5 px-2.5 text-xs font-semibold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded transition-colors whitespace-nowrap"
          >
            {listings.length > 1 ? `${copy.compareOffersBtn} (${listings.length})` : copy.viewProductBtn}
          </button>
          <button
            type="button"
            onClick={() => onToggleCompare(product.id)}
            aria-pressed={isCompared}
            title={isCompared ? copy.inCompareShortlistBtn : copy.addToCompareBtn}
            aria-label={`${copy.compare} ${product.name}`}
            className={`p-1.5 rounded border transition-colors ${
              isCompared
                ? 'bg-[#232f3e] border-[#232f3e] text-white'
                : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(product.id)}
            aria-pressed={isFavorited}
            title={isFavorited ? copy.savedToFavoritesBtn : copy.saveProductBtn}
            aria-label={`${copy.saveProductBtn} ${product.name}`}
            className={`p-1.5 rounded border transition-colors ${
              isFavorited
                ? 'bg-amber-50 border-[#e77600] text-[#c7511f]'
                : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-[#c7511f]' : ''}`} />
          </button>
        </div>
      </div>
    </article>
  );
});
