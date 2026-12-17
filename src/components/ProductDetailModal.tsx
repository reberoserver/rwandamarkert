import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  ExternalLink,
  Flag,
  Heart,
  MapPin,
  Maximize2,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Store as StoreIcon,
  Truck,
  X,
} from 'lucide-react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  PriceAnalyticsSummary,
  PriceHistoryEntry,
  PriceHistorySummary,
  Product,
  ProductListing,
  RegionalProductComparison,
} from '../../shared/types.ts';
import {
  convertAmount,
  estimateLandedCostClient,
  formatDateShort,
  formatListingTypeLabel,
  formatMoney,
  formatProvenance,
  getCountryName,
  safeExternalHref,
} from '../utils/format.ts';
import { getStorefrontCopy, type StorefrontLanguage } from '../utils/i18n.ts';
import { useDialogFocus } from '../utils/useDialogFocus.ts';
import { ProductVisual } from './ProductVisual.tsx';
import { PriceHistoryChart } from './Charts.tsx';

interface ProductDetailViewProps {
  productId: string;
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  language: StorefrontLanguage;
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  isFavorited: boolean;
  isCompared: boolean;
  isAuthenticated: boolean;
  onBack: () => void;
  onToggleFavorite: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
  onCreateAlert: (productId: string, targetPrice: number, currency: CurrencyCode) => Promise<void>;
  onAddToCart: (listing: ProductListing, product: Product) => void;
  onReportListing: (listingId: string, reason: string) => Promise<void>;
  onRequireAuth: () => void;
}

interface ProductDetailPayload {
  product: Product;
  category?: Category;
  listings: ProductListing[];
  analytics: PriceAnalyticsSummary;
  history: PriceHistoryEntry[];
  historySummary?: PriceHistorySummary;
  regionalComparison?: RegionalProductComparison;
  deliveryDestinations?: DeliveryDestination[];
  selectedCountry?: CountryRegion;
}

export function ProductDetailView({
  productId,
  selectedCountry,
  selectedCurrency,
  language,
  countries,
  currencies,
  deliveryDestinations,
  isFavorited,
  isCompared,
  isAuthenticated,
  onBack,
  onToggleFavorite,
  onToggleCompare,
  onCreateAlert,
  onAddToCart,
  onReportListing,
  onRequireAuth,
}: ProductDetailViewProps) {
  const [data, setData] = useState<ProductDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [galleryZoomOpen, setGalleryZoomOpen] = useState(false);
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<'all' | 'local' | 'external'>('all');

  const [alertPrice, setAlertPrice] = useState('');
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);
  const [reportingListingId, setReportingListingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');

  const zoomTriggerRef = useRef<HTMLButtonElement>(null);
  const zoomModalRef = useRef<HTMLDivElement>(null);
  const zoomCloseRef = useRef<HTMLButtonElement>(null);

  useDialogFocus({
    isOpen: galleryZoomOpen,
    onClose: () => setGalleryZoomOpen(false),
    containerRef: zoomModalRef,
    initialFocusRef: zoomCloseRef,
    restoreFocusRef: zoomTriggerRef,
  });

  const copy = getStorefrontCopy(language);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setActiveImageIdx(0);
    setGalleryZoomOpen(false);
    setSelectedListingId(null);
    setChannelFilter('all');

    const params = new URLSearchParams({ currency: selectedCurrency });
    if (selectedCountry) params.set('country', selectedCountry);
    fetch(`/api/products/${encodeURIComponent(productId)}?${params.toString()}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || 'Failed to load product details.');
        return json as ProductDetailPayload;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        if (json.analytics.cheapestListingId) {
          setSelectedListingId(json.analytics.cheapestListingId);
        }
        if (json.analytics.cheapestPrice) {
          setAlertPrice(String(Math.round(json.analytics.cheapestPrice * 0.95)));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load product.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [productId, selectedCurrency, selectedCountry]);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true">
        <div className="h-6 w-48 bg-white rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 bg-white p-6 rounded border border-slate-200">
          <div className="lg:col-span-4 h-80 bg-slate-100 rounded" />
          <div className="lg:col-span-5 h-80 bg-slate-100 rounded" />
          <div className="lg:col-span-3 h-80 bg-slate-100 rounded" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="border border-red-200 bg-white text-red-800 rounded p-6">
        <p className="font-bold">{copy.unableDisplayProduct}</p>
        <p className="text-sm mt-1">{error ?? copy.productUnavailable}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-4 py-2 text-xs font-bold bg-[#ffd814] text-[#0f1111] border border-[#fcd200] rounded"
        >
          {copy.backToResults}
        </button>
      </div>
    );
  }

  const { product, category, listings, analytics, history } = data;
  const activeCountry =
    data.selectedCountry ??
    countries.find((c) => c.code === (selectedCountry || 'RW')) ??
    countries[0];
  const activeZones =
    data.deliveryDestinations && data.deliveryDestinations.length > 0
      ? data.deliveryDestinations
      : deliveryDestinations.filter(
          (d) => d.countryCode === (selectedCountry || activeCountry?.code || 'RW') && d.isActive,
        );
  const activeCountryName = getCountryName(selectedCountry || activeCountry?.code, countries, language);
  const sortedListings = [...listings].sort(
    (a, b) =>
      convertAmount(a.currentPrice, a.currencyCode, selectedCurrency, currencies) -
      convertAmount(b.currentPrice, b.currencyCode, selectedCurrency, currencies),
  );

  const localCheckoutListings = sortedListings.filter((l) => l.purchaseChannel === 'internal_checkout');
  const externalListings = sortedListings.filter((l) => l.purchaseChannel !== 'internal_checkout');
  const displayedListings =
    channelFilter === 'local'
      ? localCheckoutListings
      : channelFilter === 'external'
        ? externalListings
        : sortedListings;

  const activeOffer =
    sortedListings.find((l) => l.id === selectedListingId) ?? sortedListings[0] ?? null;

  const activeOfferConverted = activeOffer
    ? convertAmount(activeOffer.currentPrice, activeOffer.currencyCode, selectedCurrency, currencies)
    : null;
  const activeOfferOriginalConverted =
    activeOffer?.originalPrice && activeOffer.originalPrice > activeOffer.currentPrice
      ? convertAmount(activeOffer.originalPrice, activeOffer.currencyCode, selectedCurrency, currencies)
      : null;
  const activeDiscountPct =
    activeOffer?.originalPrice && activeOffer.originalPrice > activeOffer.currentPrice
      ? Math.round(((activeOffer.originalPrice - activeOffer.currentPrice) / activeOffer.originalPrice) * 100)
      : null;

  const activeOfferLanded = activeOffer
    ? estimateLandedCostClient(activeOffer, activeCountry, selectedCurrency, currencies, activeZones, language)
    : null;

  const galleryImages = product.images.length > 0 ? product.images : [undefined];

  async function submitAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const target = Number(alertPrice);
    if (!Number.isFinite(target) || target <= 0) {
      setAlertFeedback(copy.enterValidAlertPrice);
      return;
    }
    try {
      await onCreateAlert(product.id, target, selectedCurrency);
      setAlertFeedback(`${copy.alertSavedFor} ${formatMoney(target, selectedCurrency, currencies)}`);
    } catch (err) {
      setAlertFeedback(err instanceof Error ? err.message : copy.unableSaveAlert);
    }
  }

  async function submitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportingListingId) return;
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    await onReportListing(reportingListingId, reportReason);
    setReportingListingId(null);
    setReportReason('');
  }

  return (
    <div className="space-y-5 pb-8">
      {/* Breadcrumb & Model Code Bar */}
      <nav aria-label={copy.productBreadcrumbAria} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 font-semibold text-[#007185] hover:text-[#c7511f] hover:underline shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {copy.backToResults}
          </button>
          <span aria-hidden="true">/</span>
          <span>{category?.name ?? copy.catalogLabel}</span>
          <span aria-hidden="true">/</span>
          <span>{product.brand}</span>
          <span aria-hidden="true">/</span>
          <span className="text-[#0f1111] font-medium truncate max-w-xs sm:max-w-md">{product.name}</span>
        </div>
        <span className="font-mono text-[11px] text-slate-500">
          {copy.modelLabel}: {product.modelCode}
          {product.gtin ? ` · GTIN ${product.gtin}` : ''}
        </span>
      </nav>

      {/* 3-Column Primary Product Detail Layout */}
      <div className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN (4/12): Interactive Product Image Gallery */}
          <div className="lg:col-span-4 space-y-3 lg:sticky lg:top-4">
            <div className="relative group aspect-[4/3] bg-[#f7f8f8] border border-slate-200 rounded overflow-hidden">
              <ProductVisual
                src={galleryImages[activeImageIdx]}
                alt={product.name}
                brand={product.brand}
                modelCode={product.modelCode}
                className="w-full h-full"
              />
              {galleryImages[activeImageIdx] ? (
                <button
                  ref={zoomTriggerRef}
                  type="button"
                  onClick={() => setGalleryZoomOpen(true)}
                  aria-label={copy.enlargeProductImageAria}
                  className="absolute bottom-2.5 right-2.5 p-1.5 rounded bg-white/90 hover:bg-white border border-slate-300 text-slate-700 shadow-xs transition-opacity"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              ) : null}
            </div>

            {galleryImages.length > 1 ? (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl ?? 'fallback'}-${idx}`}
                    type="button"
                    onClick={() => setActiveImageIdx(idx)}
                    aria-label={`${copy.selectProductImageAriaPrefix} ${idx + 1}`}
                    className={`w-16 h-12 rounded border overflow-hidden shrink-0 ${
                      activeImageIdx === idx ? 'border-[#e77600] ring-2 ring-[#e77600]/30' : 'border-slate-200'
                    }`}
                  >
                    <ProductVisual
                      src={imgUrl}
                      alt={`${product.name} ${copy.thumbnailWord} ${idx + 1}`}
                      brand={product.brand}
                      className="w-full h-full"
                    />
                  </button>
                ))}
              </div>
            ) : null}

            <p className="text-[11px] text-slate-500 text-center">
              {copy.canonicalSkuLabel} · {listings.length} {copy.offersLabel}
            </p>
          </div>

          {/* CENTER COLUMN (5/12): Title, Brand, Price Comparison Summary, Specs & Seller Context */}
          <div className="lg:col-span-5 space-y-4">
            <div className="border-b border-slate-200 pb-3 space-y-1.5">
              <p className="text-xs font-semibold text-[#007185]">
                {copy.brandHeading}: {product.brand}
                {product.manufacturer && product.manufacturer !== product.brand
                  ? ` · ${product.manufacturer}`
                  : ''}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-[#0f1111] leading-snug">
                {product.name}
              </h1>

              {/* Genuine Reviews Disclosure */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 pt-0.5">
                <span className="inline-flex items-center gap-1 text-[#007600] font-medium">
                  <ShieldCheck className="w-4 h-4" />
                  {listings.filter((l) => l.dataProvenance === 'verified_vendor' || l.dataProvenance === 'authorized_feed').length}{' '}
                  {copy.verifiedOffersLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{copy.noSyntheticReviews}</span>
              </div>
            </div>

            {/* Prominent Price & Cross-Seller Comparison Strip */}
            <div className="border-b border-slate-200 pb-3 space-y-2.5">
              {activeOfferConverted !== null ? (
                <div className="flex items-baseline flex-wrap gap-2 tabular-nums">
                  {activeDiscountPct ? (
                    <span className="text-lg font-medium text-[#CC0C39]">-{activeDiscountPct}%</span>
                  ) : null}
                  <span className="text-2xl font-bold text-[#0f1111]">
                    {formatMoney(activeOfferConverted, selectedCurrency, currencies)}
                  </span>
                  {activeOfferOriginalConverted ? (
                    <span className="text-xs text-slate-500">
                      <span className="line-through">
                        {formatMoney(activeOfferOriginalConverted, selectedCurrency, currencies)}
                      </span>
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-2 text-xs bg-[#f7f8f8] border border-slate-200 rounded p-3 tabular-nums">
                <div>
                  <span className="block text-[11px] text-slate-500">{copy.lowestOffer}</span>
                  <strong className="text-sm text-[#007600]">
                    {analytics.cheapestPrice !== null
                      ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                      : copy.unavailableLabel}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">{copy.marketAverage}</span>
                  <strong className="text-sm text-[#0f1111]">
                    {analytics.averagePrice !== null
                      ? formatMoney(analytics.averagePrice, selectedCurrency, currencies)
                      : '—'}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">{copy.priceSpread}</span>
                  <strong className="text-sm text-[#0f1111]">{analytics.priceSpreadPercent}%</strong>
                </div>
              </div>
            </div>

            {/* Product Description */}
            <div className="space-y-1.5">
              <h2 className="text-sm font-bold text-[#0f1111]">{copy.aboutThisItem}</h2>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{product.description}</p>
            </div>

            {/* Canonical Specifications (Brand & model numbers preserved untranslated) */}
            <div className="space-y-2 pt-1">
              <h2 className="text-sm font-bold text-[#0f1111]">{copy.technicalSpecs}</h2>
              <dl className="border border-slate-200 rounded divide-y divide-slate-200 text-xs">
                {Object.entries(product.specs).map(([key, val]) => (
                  <div key={key} className="grid grid-cols-2 px-3 py-2 bg-white even:bg-[#f7f8f8]">
                    <dt className="font-medium text-slate-600">{key}</dt>
                    <dd className="text-[#0f1111] font-medium">{val}</dd>
                  </div>
                ))}
                <div className="grid grid-cols-2 px-3 py-2 bg-white">
                  <dt className="font-medium text-slate-600">{copy.modelLabel}</dt>
                  <dd className="font-mono text-[#0f1111]">{product.modelCode}</dd>
                </div>
              </dl>
            </div>

            {/* Active Seller Provenance Card */}
            {activeOffer ? (
              <div className="bg-[#f7f8f8] border border-slate-200 rounded p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#0f1111]">
                    {copy.sellerLabel}: {activeOffer.sellerName} ({activeOffer.sellerCountryCode || activeOffer.countryCode})
                  </p>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-sm border ${
                      activeOffer.purchaseChannel === 'internal_checkout'
                        ? 'bg-emerald-50 text-[#007600] border-emerald-200'
                        : 'bg-amber-50 text-amber-900 border-amber-200'
                    }`}
                  >
                    {activeOffer.purchaseChannel === 'internal_checkout'
                      ? copy.localPurchaseBadge
                      : copy.externalPurchaseBadge}
                  </span>
                </div>
                <p className="text-slate-600">
                  {activeOffer.sellerLocation} · {formatListingTypeLabel(activeOffer.listingType, language)} ·{' '}
                  {formatProvenance(activeOffer.dataProvenance, language)} · {formatDateShort(activeOffer.lastVerifiedAt || activeOffer.lastScannedAt, language)}
                </p>
              </div>
            ) : null}
          </div>

          {/* RIGHT COLUMN (3/12): Separate Local Platform Checkout vs External Partner Buy Box */}
          <aside className="lg:col-span-3 border border-slate-300 rounded p-4 bg-white space-y-3.5 lg:sticky lg:top-4">
            {activeOffer && activeOfferConverted !== null && activeOfferLanded ? (
              <>
                <div
                  className={`px-2.5 py-1.5 rounded text-[11px] font-semibold border flex items-center gap-1.5 ${
                    activeOffer.purchaseChannel === 'internal_checkout'
                      ? 'bg-emerald-50 text-[#007600] border-emerald-200'
                      : 'bg-amber-50 text-amber-900 border-amber-200'
                  }`}
                >
                  {activeOffer.purchaseChannel === 'internal_checkout' ? (
                    <StoreIcon className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {activeOffer.purchaseChannel === 'internal_checkout'
                      ? copy.localPurchaseBadge
                      : copy.externalPurchaseBadge}
                  </span>
                </div>

                <div className="space-y-0.5 tabular-nums">
                  <p className="text-xl font-bold text-[#0f1111]">
                    {formatMoney(activeOfferConverted, selectedCurrency, currencies)}
                  </p>
                  {activeOffer.currencyCode !== selectedCurrency ? (
                    <p className="text-[11px] font-mono text-slate-500">
                      {copy.sellerPriceLabel}: {formatMoney(activeOffer.currentPrice, activeOffer.currencyCode, currencies)}
                    </p>
                  ) : null}
                </div>

                {/* Delivery, Shipping & Landed Cost Breakdown */}
                <div className="text-xs space-y-1.5 border-t border-slate-200 pt-2.5 bg-[#fafafa] p-2.5 rounded border border-slate-100">
                  <p className="flex items-start gap-1.5 text-slate-700">
                    <MapPin className="w-3.5 h-3.5 text-[#007185] shrink-0 mt-0.5" />
                    <span>
                      {copy.deliverTo}: <strong>{activeCountryName}</strong>
                    </span>
                  </p>
                  <p className="flex items-start gap-1.5 text-slate-700 tabular-nums">
                    <Truck className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      {copy.etaLabel}: <strong>{activeOfferLanded.estimatedDaysLabel}</strong> ·{' '}
                      {activeOfferLanded.verifiedFreeToRwanda ? (
                        <strong className="text-[#007600]">{copy.verifiedFreeShipping}</strong>
                      ) : (
                        formatMoney(activeOfferLanded.shippingFeeDisplay, selectedCurrency, currencies)
                      )}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-600 tabular-nums">
                    {copy.estLandedLabel}{' '}
                    <strong className="text-[#0f1111]">
                      {formatMoney(activeOfferLanded.totalLandedDisplay, selectedCurrency, currencies)}
                    </strong>{' '}
                    {activeOfferLanded.isCrossBorder ? copy.inclDutyVat : copy.localCourierLabel}
                  </p>
                </div>

                {/* Stock Status */}
                <p
                  className={`text-sm font-semibold ${
                    activeOffer.availability === 'in_stock'
                      ? 'text-[#007600]'
                      : activeOffer.availability === 'low_stock'
                        ? 'text-[#B12704]'
                        : 'text-red-700'
                  }`}
                >
                  {activeOffer.availability === 'in_stock'
                    ? copy.inStock
                    : activeOffer.availability === 'low_stock'
                      ? `${copy.lowStock} (${activeOffer.stockQuantity ?? copy.fewLeftLabel})`
                      : copy.outOfStock}
                </p>

                {/* Primary CTA: Internal Cart vs External Partner Link */}
                {activeOffer.purchaseChannel === 'internal_checkout' ? (
                  <button
                    type="button"
                    disabled={activeOffer.availability === 'out_of_stock'}
                    onClick={() => {
                      void fetch(`/api/listings/${encodeURIComponent(activeOffer.id)}/click`, {
                        method: 'POST',
                        keepalive: true,
                      }).catch(() => undefined);
                      onAddToCart(activeOffer, product);
                    }}
                    className="w-full py-2.5 px-3 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] disabled:opacity-40 rounded-full transition-colors flex items-center justify-center gap-1.5"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    {copy.addToCartBtn}
                  </button>
                ) : (
                  <a
                    href={safeExternalHref(activeOffer.affiliateUrl || activeOffer.productUrl)}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    onClick={() => {
                      void fetch(`/api/listings/${encodeURIComponent(activeOffer.id)}/click`, {
                        method: 'POST',
                        keepalive: true,
                      }).catch(() => undefined);
                    }}
                    className="w-full py-2.5 px-3 text-xs font-bold text-[#0f1111] bg-[#ffa41c] hover:bg-[#fa8900] border border-[#ff8f00] rounded-full transition-colors flex items-center justify-center gap-1.5"
                  >
                    {copy.visitSellerSiteBtn}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                <div className="text-[11px] text-slate-600 space-y-0.5 pt-1">
                  <p>
                    {copy.sellerLabel}: <strong className="text-[#0f1111]">{activeOffer.sellerName}</strong>
                  </p>
                  <p className="capitalize">
                    {copy.conditionLabel}:{' '}
                    {activeOffer.condition === 'new'
                      ? copy.conditionNew
                      : activeOffer.condition === 'refurbished'
                        ? copy.conditionRefurbished
                        : copy.conditionUsed}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-600">{copy.noResultsTitle} ({activeCountryName})</p>
            )}

            {/* Save & Compare Secondary Controls */}
            <div className="pt-2 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => (isAuthenticated ? onToggleFavorite(product.id) : onRequireAuth())}
                className={`w-full py-2 px-3 text-xs font-medium rounded border flex items-center justify-center gap-1.5 transition-colors ${
                  isFavorited
                    ? 'bg-amber-50 border-[#e77600] text-[#c7511f]'
                    : 'bg-white border-slate-300 text-[#0f1111] hover:bg-slate-50'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-[#c7511f]' : ''}`} />
                {isFavorited ? copy.savedToFavoritesBtn : copy.saveProductBtn}
              </button>

              <button
                type="button"
                onClick={() => onToggleCompare(product.id)}
                className={`w-full py-2 px-3 text-xs font-medium rounded border flex items-center justify-center gap-1.5 transition-colors ${
                  isCompared
                    ? 'bg-[#232f3e] border-[#232f3e] text-white'
                    : 'bg-white border-slate-300 text-[#0f1111] hover:bg-slate-50'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                {isCompared ? copy.inCompareShortlistBtn : copy.addToCompareBtn}
              </button>
            </div>

            {/* Price Alert Form */}
            <form onSubmit={submitAlert} className="pt-3 border-t border-slate-200 space-y-2">
              <label htmlFor="target-alert-price" className="block text-[11px] font-semibold text-slate-700">
                {copy.priceDropAlertLabel} ({selectedCurrency})
              </label>
              <div className="flex gap-1.5">
                <input
                  id="target-alert-price"
                  type="number"
                  min={1}
                  required
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded tabular-nums"
                />
                <button
                  type="submit"
                  aria-label={copy.setPriceAlertAria}
                  className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#232f3e] hover:bg-[#131921] rounded whitespace-nowrap inline-flex items-center gap-1"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {copy.alertBtn}
                </button>
              </div>
              {alertFeedback ? (
                <p className="text-[11px] text-[#007600] font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  {alertFeedback}
                </p>
              ) : null}
            </form>
          </aside>
        </div>
      </div>

      {/* Multi-Seller Comparison Table Separating Local Platform Offers vs External Sellers */}
      <section className="border border-slate-200 bg-white rounded overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-[#f7f8f8]">
          <div>
            <h2 className="text-base font-bold text-[#0f1111]">
              {copy.otherSellersTitle} ({sortedListings.length} · {activeCountryName})
            </h2>
            <p className="text-xs text-slate-600">
              {localCheckoutListings.length} {copy.localPurchaseBadge} · {externalListings.length} {copy.externalPurchaseBadge}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded text-xs">
            <button
              type="button"
              onClick={() => setChannelFilter('all')}
              className={`px-2.5 py-1 rounded font-medium ${
                channelFilter === 'all' ? 'bg-[#232f3e] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {copy.allProducts} ({sortedListings.length})
            </button>
            <button
              type="button"
              onClick={() => setChannelFilter('local')}
              className={`px-2.5 py-1 rounded font-medium ${
                channelFilter === 'local' ? 'bg-[#007600] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {copy.localPurchaseBadge} ({localCheckoutListings.length})
            </button>
            <button
              type="button"
              onClick={() => setChannelFilter('external')}
              className={`px-2.5 py-1 rounded font-medium ${
                channelFilter === 'external' ? 'bg-[#c7511f] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {copy.externalPurchaseBadge} ({externalListings.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">{copy.sellerLabel}</th>
                <th className="py-2.5 px-4">{copy.typeAndDeliveryCol}</th>
                <th className="py-2.5 px-4">{copy.availabilityCol}</th>
                <th className="py-2.5 px-4 text-right">{copy.originalPriceCol}</th>
                <th className="py-2.5 px-4 text-right">{copy.estLandedLabel} ({selectedCurrency})</th>
                <th className="py-2.5 px-4 text-right">{copy.actionCol}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {displayedListings.map((listing) => {
                const converted = convertAmount(
                  listing.currentPrice,
                  listing.currencyCode,
                  selectedCurrency,
                  currencies,
                );
                const landed = estimateLandedCostClient(
                  listing,
                  activeCountry,
                  selectedCurrency,
                  currencies,
                  activeZones,
                  language,
                );
                const isCheapest = listing.id === analytics.cheapestListingId;
                const isSelected = activeOffer?.id === listing.id;
                const isOutlier = analytics.outlierListingIds.includes(listing.id);
                const sellerCountry = listing.sellerCountryCode || listing.countryCode;

                return (
                  <tr
                    key={listing.id}
                    className={`transition-colors ${
                      isSelected ? 'bg-amber-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0f1111]">
                        <span>
                          {listing.sellerName} ({sellerCountry})
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border ${
                            listing.purchaseChannel === 'internal_checkout'
                              ? 'bg-emerald-50 text-[#007600] border-emerald-200'
                              : 'bg-amber-50 text-amber-900 border-amber-200'
                          }`}
                        >
                          {listing.purchaseChannel === 'internal_checkout'
                            ? copy.localCartShort
                            : copy.externalPartnerShort}
                        </span>
                        {listing.dataProvenance === 'demo_catalog' ? (
                          <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase bg-amber-100 text-amber-900 rounded-sm">
                            DEMO
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {listing.sellerLocation} · {formatProvenance(listing.dataProvenance, language)} · {copy.verifiedLabel}{' '}
                        {formatDateShort(listing.lastVerifiedAt || listing.lastScannedAt, language)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <div className="font-medium text-[#0f1111]">
                        {formatListingTypeLabel(listing.listingType, language)} ·{' '}
                        <span className="capitalize">
                          {listing.condition === 'new'
                            ? copy.conditionNew
                            : listing.condition === 'refurbished'
                              ? copy.conditionRefurbished
                              : copy.conditionUsed}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {listing.deliveryDestinations?.length
                          ? `${copy.deliversToPrefix}: ${listing.deliveryDestinations.join(', ')}`
                          : `${copy.etaLabel} ${landed.estimatedDaysLabel}`}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          listing.availability === 'in_stock'
                            ? 'text-[#007600] font-semibold'
                            : listing.availability === 'low_stock'
                              ? 'text-[#B12704] font-semibold'
                              : 'text-red-700 font-semibold'
                        }
                      >
                        {listing.availability === 'in_stock'
                          ? copy.inStock
                          : listing.availability === 'low_stock'
                            ? copy.lowStock
                            : copy.outOfStock}
                      </span>
                      {listing.stockQuantity !== null ? (
                        <span className="text-slate-500 ml-1 tabular-nums">({listing.stockQuantity})</span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                      {formatMoney(listing.currentPrice, listing.currencyCode, currencies)}
                      {listing.originalPrice && listing.originalPrice > listing.currentPrice ? (
                        <div className="text-[11px] text-slate-400 line-through">
                          {formatMoney(listing.originalPrice, listing.currencyCode, currencies)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      <span className={`font-bold ${isCheapest ? 'text-[#007600]' : 'text-[#0f1111]'}`}>
                        {formatMoney(converted, selectedCurrency, currencies)}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {copy.estLandedLabel} {formatMoney(landed.totalLandedDisplay, selectedCurrency, currencies)}
                      </div>
                      {isCheapest ? (
                        <span className="text-[11px] font-semibold text-[#007600] block">{copy.lowestOffer}</span>
                      ) : null}
                      {isOutlier ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B12704]">
                          <AlertTriangle className="w-3 h-3" />
                          {copy.aboveAvgLabel}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedListingId(listing.id)}
                          className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded bg-white hover:bg-slate-100"
                        >
                          {isSelected ? copy.selectedLabel : copy.selectLabel}
                        </button>
                        {listing.purchaseChannel === 'internal_checkout' ? (
                          <button
                            type="button"
                            disabled={listing.availability === 'out_of_stock'}
                            onClick={() => {
                              void fetch(`/api/listings/${encodeURIComponent(listing.id)}/click`, {
                                method: 'POST',
                                keepalive: true,
                              }).catch(() => undefined);
                              onAddToCart(listing, product);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] disabled:opacity-40 rounded whitespace-nowrap"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            {copy.addShortBtn}
                          </button>
                        ) : (
                          <a
                            href={safeExternalHref(listing.productUrl)}
                            target="_blank"
                            rel="noopener noreferrer sponsored"
                            onClick={() => {
                              void fetch(`/api/listings/${encodeURIComponent(listing.id)}/click`, {
                                method: 'POST',
                                keepalive: true,
                              }).catch(() => undefined);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0f1111] bg-[#ffa41c] hover:bg-[#fa8900] border border-[#ff8f00] rounded whitespace-nowrap"
                          >
                            {copy.visitShortBtn}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setReportingListingId(listing.id)}
                          aria-label={`${copy.reportListingFromAriaPrefix} ${listing.sellerName}`}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {reportingListingId ? (
          <form onSubmit={submitReport} className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label htmlFor="report-reason" className="block text-xs font-medium text-slate-700 mb-1">
                {copy.reportListingLabel}
              </label>
              <input
                id="report-reason"
                type="text"
                required
                minLength={4}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder={copy.reportPlaceholder}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded bg-white"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReportingListingId(null)}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {copy.cancelBtn}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded whitespace-nowrap"
              >
                {copy.submitReportBtn}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Regional Comparison & Historical Price Movement */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {data.regionalComparison ? (
          <section className="lg:col-span-6 border border-slate-200 bg-white rounded p-4 sm:p-5 space-y-3">
            <div>
              <h2 className="text-sm font-bold text-[#0f1111]">
                {copy.regionalComparisonTitle} ({data.regionalComparison.destinationCountryName})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {data.regionalComparison.directEquivalentCount} {copy.directMatchesLabel} ·{' '}
                {data.regionalComparison.nonEquivalentCount} {copy.nonEquivalentOffersLabel}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {data.regionalComparison.buckets
                .filter((b) => ['RW', 'KE', 'UG', 'TZ', 'INTL'].includes(b.bucket))
                .map((bucket) => (
                  <div key={bucket.bucket} className="border border-slate-200 rounded p-2.5 bg-[#f7f8f8]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0f1111]">{bucket.label}</span>
                      <span className="text-slate-500 tabular-nums">{bucket.offerCount}</span>
                    </div>
                    <p className="text-sm font-bold text-[#0f1111] tabular-nums mt-1">
                      {bucket.cheapestItemPriceConverted !== null
                        ? formatMoney(bucket.cheapestItemPriceConverted, selectedCurrency, currencies)
                        : copy.noOffersLabel}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {bucket.cheapestLandedPriceConverted !== null
                        ? `${copy.estLandedLabel} ${formatMoney(bucket.cheapestLandedPriceConverted, selectedCurrency, currencies)}`
                        : copy.notListedLabel}
                    </p>
                  </div>
                ))}
            </div>

            <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-3 py-2 leading-relaxed">
              <strong>{copy.nonEquivalenceDisclosureLabel}</strong> {data.regionalComparison.equivalencePolicyNote}
            </p>
          </section>
        ) : null}

        <div className={data.regionalComparison ? 'lg:col-span-6' : 'lg:col-span-12'}>
          <PriceHistoryChart
            history={history}
            summary={data.historySummary}
            displayCurrency={selectedCurrency}
            currencies={currencies}
            language={language}
          />
        </div>
      </div>

      {/* Lightbox Image Zoom Dialog */}
      {galleryZoomOpen && galleryImages[activeImageIdx] ? (
        <div
          ref={zoomModalRef}
          role="dialog"
          aria-modal="true"
          aria-label={copy.enlargedImagePreviewAria}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGalleryZoomOpen(false);
          }}
        >
          <div
            className="relative max-w-3xl w-full bg-white rounded overflow-hidden shadow-2xl"
          >
            <button
              ref={zoomCloseRef}
              type="button"
              onClick={() => setGalleryZoomOpen(false)}
              aria-label={copy.closeImagePreviewAria}
              className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="aspect-[4/3] bg-[#f7f8f8]">
              <ProductVisual
                src={galleryImages[activeImageIdx]}
                alt={product.name}
                brand={product.brand}
                modelCode={product.modelCode}
                className="w-full h-full"
              />
            </div>
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-700">
              <span className="font-semibold">{product.name}</span>
              <span className="font-mono text-slate-500">{product.modelCode}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
