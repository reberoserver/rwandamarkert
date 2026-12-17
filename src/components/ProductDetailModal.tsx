import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ExternalLink,
  Flag,
  Heart,
  Scale,
  ShoppingCart,
  AlertTriangle,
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
import { ProductVisual } from './ProductVisual.tsx';
import { PriceHistoryChart } from './Charts.tsx';

interface ProductDetailViewProps {
  productId: string;
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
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

  const [alertPrice, setAlertPrice] = useState('');
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);
  const [reportingListingId, setReportingListingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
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
      <div className="space-y-6 animate-pulse" aria-busy="true">
        <div className="h-8 w-40 bg-slate-200 rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 h-80 bg-slate-200 rounded-xl" />
          <div className="lg:col-span-7 h-80 bg-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="border border-red-200 bg-red-50 text-red-800 rounded-xl p-6">
        <p className="font-semibold">Unable to display product comparison</p>
        <p className="text-sm mt-1">{error ?? 'Product unavailable.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-4 py-2 text-sm font-medium bg-white border border-red-200 rounded-lg hover:bg-red-100"
        >
          Return to Marketplace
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
  const activeCountryName = getCountryName(selectedCountry || activeCountry?.code, countries);
  const sortedListings = [...listings].sort(
    (a, b) =>
      convertAmount(a.currentPrice, a.currencyCode, selectedCurrency, currencies) -
      convertAmount(b.currentPrice, b.currencyCode, selectedCurrency, currencies),
  );

  async function submitAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    const target = Number(alertPrice);
    if (!Number.isFinite(target) || target <= 0) {
      setAlertFeedback('Enter a valid target price above zero.');
      return;
    }
    try {
      await onCreateAlert(product.id, target, selectedCurrency);
      setAlertFeedback(`Alert saved for ${formatMoney(target, selectedCurrency, currencies)} or below.`);
    } catch (err) {
      setAlertFeedback(err instanceof Error ? err.message : 'Unable to save alert.');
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
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Explore Products
        </button>
        <div className="text-xs text-slate-500">
          {category?.name ?? 'Catalog'} · {product.manufacturer || product.brand} · SKU {product.modelCode}
          {product.gtin ? ` · GTIN ${product.gtin}` : ''}
        </div>
      </div>

      {/* Contiguous Product & Price Intelligence Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div className="aspect-[4/3] bg-white border border-slate-200 rounded-xl overflow-hidden">
            <ProductVisual
              src={product.images[0]}
              alt={product.name}
              brand={product.brand}
              modelCode={product.modelCode}
              className="w-full h-full"
            />
          </div>

          <div className="border border-slate-200 bg-white rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Canonical Specifications</h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              {Object.entries(product.specs).map(([key, val]) => (
                <div key={key} className="border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">{key}</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{val}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-6">
          <div className="border border-slate-200 bg-white rounded-xl p-6 space-y-5">
            <div>
              <p className="text-xs font-medium text-emerald-700 mb-1">
                {product.brand} · {listings.length} {listings.length === 1 ? 'Seller' : 'Competing Sellers'} Indexed
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                {product.name}
              </h1>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">{product.description}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Cheapest Available</p>
                <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                  {analytics.cheapestPrice !== null
                    ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                    : 'Unavailable'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Market Average</p>
                <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {analytics.averagePrice !== null
                    ? formatMoney(analytics.averagePrice, selectedCurrency, currencies)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Highest Listed</p>
                <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {analytics.highestPrice !== null
                    ? formatMoney(analytics.highestPrice, selectedCurrency, currencies)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Price Spread</p>
                <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {analytics.priceSpreadPercent}%
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => (isAuthenticated ? onToggleFavorite(product.id) : onRequireAuth())}
                className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isFavorited
                    ? 'bg-emerald-50 border-emerald-700 text-emerald-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Heart className={`w-4 h-4 ${isFavorited ? 'fill-emerald-700' : ''}`} />
                {isFavorited ? 'Saved in Favorites' : 'Save Product'}
              </button>

              <button
                type="button"
                onClick={() => onToggleCompare(product.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isCompared
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Scale className="w-4 h-4" />
                {isCompared ? 'In Comparison List' : 'Add to Compare'}
              </button>
            </div>

            {/* Price Alert Form */}
            <form onSubmit={submitAlert} className="pt-4 border-t border-slate-200">
              <label htmlFor="target-alert-price" className="block text-xs font-medium text-slate-700 mb-2">
                Notify me when price drops to or below ({selectedCurrency})
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="target-alert-price"
                  type="number"
                  min={1}
                  required
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Bell className="w-4 h-4" />
                  Set Price Alert
                </button>
              </div>
              {alertFeedback ? (
                <p className="text-xs text-emerald-700 mt-2 font-medium">{alertFeedback}</p>
              ) : null}
            </form>
          </div>

          <PriceHistoryChart
            history={history}
            summary={data.historySummary}
            displayCurrency={selectedCurrency}
            currencies={currencies}
          />
        </div>
      </div>

      {/* Cross-Border Regional Price Snapshot (RW, KE, UG, TZ, International Imports) */}
      {data.regionalComparison ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Regional Comparison — Rwanda, Kenya, Uganda, Tanzania &amp; International Imports
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Delivered to {data.regionalComparison.destinationCountryName} ·{' '}
                {data.regionalComparison.directEquivalentCount} direct local matches ·{' '}
                {data.regionalComparison.nonEquivalentCount} cross-border or non-equivalent offers
              </p>
            </div>
            {data.regionalComparison.cheapestVerifiedPrice !== null ? (
              <div className="text-xs text-slate-600 tabular-nums">
                Verified range:{' '}
                <strong className="text-emerald-700">
                  {formatMoney(data.regionalComparison.cheapestVerifiedPrice, selectedCurrency, currencies)}
                </strong>
                {data.regionalComparison.highestVerifiedPrice !== null &&
                data.regionalComparison.highestVerifiedPrice >
                  data.regionalComparison.cheapestVerifiedPrice ? (
                  <>
                    {' '}–{' '}
                    <strong className="text-slate-900">
                      {formatMoney(data.regionalComparison.highestVerifiedPrice, selectedCurrency, currencies)}
                    </strong>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {data.regionalComparison.buckets
              .filter((b) => ['RW', 'KE', 'UG', 'TZ', 'INTL'].includes(b.bucket))
              .map((bucket) => (
                <div
                  key={bucket.bucket}
                  className="border border-slate-200 rounded-lg p-3 bg-slate-50/50"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{bucket.label}</span>
                    <span className="text-slate-500 tabular-nums">{bucket.offerCount}</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 tabular-nums mt-1.5">
                    {bucket.cheapestItemPriceConverted !== null
                      ? formatMoney(bucket.cheapestItemPriceConverted, selectedCurrency, currencies)
                      : 'No offers'}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                    {bucket.cheapestLandedPriceConverted !== null
                      ? `Landed: ${formatMoney(bucket.cheapestLandedPriceConverted, selectedCurrency, currencies)}`
                      : 'Not listed'}
                  </p>
                </div>
              ))}
          </div>

          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 leading-relaxed">
            <strong className="font-semibold">Non-Equivalence Disclosure:</strong>{' '}
            {data.regionalComparison.equivalencePolicyNote}
          </p>
        </section>
      ) : null}

      {/* Delivery Zones & Tax Context for Selected Country */}
      <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Delivery Availability & Customs Context — {activeCountryName}
          </h2>
          {activeCountry?.taxConfig ? (
            <span className="text-xs text-slate-600 tabular-nums">
              {activeCountry.taxConfig.taxLabel}: VAT {activeCountry.taxConfig.vatRatePercent}% · Cross-border Duty{' '}
              {activeCountry.taxConfig.importDutyPercent}% · Clearing ~
              {formatMoney(
                convertAmount(activeCountry.taxConfig.clearingFeeUsd, 'USD', selectedCurrency, currencies),
                selectedCurrency,
                currencies,
              )}
            </span>
          ) : null}
        </div>
        <p className="text-xs text-slate-600">
          {activeCountry?.deliveryNotes ?? 'Standard domestic and East African courier delivery windows apply.'}
        </p>
        {activeZones.length > 0 ? (
          <div className="pt-2 flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-slate-700 tabular-nums border-t border-slate-100">
            {activeZones.map((zone) => (
              <span key={zone.id}>
                <strong className="font-medium text-slate-900">{zone.cityOrZone}</strong> ({zone.estimatedDaysMin}-
                {zone.estimatedDaysMax}d · ~
                {formatMoney(
                  convertAmount(zone.baseShippingFee, zone.currencyCode, selectedCurrency, currencies),
                  selectedCurrency,
                  currencies,
                )}
                )
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* Multi-Seller Comparison Table */}
      <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Seller Price Comparison ({sortedListings.length} for {activeCountryName})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Original seller currencies are preserved alongside converted {selectedCurrency} values and estimated landed cost.
            </p>
          </div>
          <span className="text-xs text-slate-500">
            External stores open directly on the merchant site; internal vendors support platform checkout.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Seller & Origin</th>
                <th className="py-3 px-4">Type & Delivery</th>
                <th className="py-3 px-4">Availability</th>
                <th className="py-3 px-4 text-right">Original Price</th>
                <th className="py-3 px-4 text-right">Converted / Est. Landed ({selectedCurrency})</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {sortedListings.map((listing) => {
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
                );
                const isCheapest = listing.id === analytics.cheapestListingId;
                const isOutlier = analytics.outlierListingIds.includes(listing.id);
                const sellerCountry = listing.sellerCountryCode || listing.countryCode;

                return (
                  <tr key={listing.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                        <span>
                          {listing.sellerName} · {sellerCountry}
                        </span>
                        {listing.dataProvenance === 'demo_catalog' ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase bg-amber-100 text-amber-900 border border-amber-300 rounded">
                            DEMO
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-500">
                        {listing.sellerLocation} · {formatProvenance(listing.dataProvenance)} · Verified{' '}
                        {formatDateShort(listing.lastVerifiedAt || listing.lastScannedAt)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">
                        {formatListingTypeLabel(listing.listingType)} · <span className="capitalize">{listing.condition}</span>
                      </div>
                      <div className="text-slate-500">
                        {listing.deliveryDestinations?.length
                          ? `Ships to: ${listing.deliveryDestinations.join(', ')}`
                          : `ETA ${landed.estimatedDaysLabel}`}
                      </div>
                      {listing.condition !== 'new' ? (
                        <div className="text-[11px] font-medium text-red-700 mt-0.5">
                          Not directly equivalent (condition: {listing.condition})
                        </div>
                      ) : landed.isCrossBorder ? (
                        <div className="text-[11px] font-medium text-amber-800 mt-0.5">
                          Cross-border — compare via landed cost
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-700 mt-0.5">
                          Direct local equivalent
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span
                        className={
                          listing.availability === 'in_stock'
                            ? 'text-emerald-700 font-medium'
                            : listing.availability === 'low_stock'
                              ? 'text-amber-700 font-medium'
                              : 'text-red-700 font-medium'
                        }
                      >
                        {listing.availability.replace(/_/g, ' ')}
                      </span>
                      {listing.stockQuantity !== null ? (
                        <span className="text-slate-400 ml-1 tabular-nums">
                          ({listing.stockQuantity} left)
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {formatMoney(listing.currentPrice, listing.currencyCode, currencies)}
                      {listing.originalPrice && listing.originalPrice > listing.currentPrice ? (
                        <div className="text-[11px] text-slate-400 line-through">
                          {formatMoney(listing.originalPrice, listing.currencyCode, currencies)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      <span className={`font-semibold ${isCheapest ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {formatMoney(converted, selectedCurrency, currencies)}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        Est. Landed: {formatMoney(landed.totalLandedDisplay, selectedCurrency, currencies)}
                        {landed.isCrossBorder ? ' (incl. duty/VAT)' : ' (local courier)'}
                      </div>
                      {isCheapest ? (
                        <div className="text-[11px] font-medium text-emerald-700">Lowest Price</div>
                      ) : null}
                      {isOutlier ? (
                        <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 mt-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          Above Market Average
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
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
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            Add to Cart
                          </button>
                        ) : (
                          <a
                            href={safeExternalHref(listing.productUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              void fetch(`/api/listings/${encodeURIComponent(listing.id)}/click`, {
                                method: 'POST',
                                keepalive: true,
                              }).catch(() => undefined);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                          >
                            Visit Seller
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setReportingListingId(listing.id)}
                          aria-label={`Report listing from ${listing.sellerName}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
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
                Report inaccurate price, counterfeit concern, or unavailable listing
              </label>
              <input
                id="report-reason"
                type="text"
                required
                minLength={4}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Describe the issue..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReportingListingId(null)}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
              >
                Submit Report
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
