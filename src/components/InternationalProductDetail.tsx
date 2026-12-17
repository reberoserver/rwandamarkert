import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Globe,
  Package,
  Scale,
  Truck,
} from 'lucide-react';
import type {
  CurrencyCode,
  CurrencyInfo,
  EastAfricaImportCountry,
  InternationalCatalogItem,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalLandedCostBreakdown,
  InternationalShippingOption,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney, safeExternalHref } from '../utils/format.ts';

interface ProductDetailResponse {
  product: InternationalImportProduct;
  supplier: {
    id: string;
    name: string;
    slug: string;
    isDemo: boolean;
    portalUrl: string;
    status: string;
    statusNote: string;
  };
  countryConfig: InternationalCountryImportConfig;
  shipping: InternationalShippingOption;
  convertedPrice: number;
  displayCurrency: CurrencyCode;
  landedCost: InternationalLandedCostBreakdown;
  comparable: InternationalCatalogItem[];
}

interface InternationalProductDetailProps {
  productId: string;
  destinationCountry: EastAfricaImportCountry;
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
  isCompared: boolean;
  onBack: () => void;
  onToggleCompare: (productId: string) => void;
  onSelectProduct: (productId: string) => void;
}

export function InternationalProductDetail({
  productId,
  destinationCountry,
  displayCurrency,
  currencies,
  isCompared,
  onBack,
  onToggleCompare,
  onSelectProduct,
}: InternationalProductDetailProps) {
  const [detail, setDetail] = useState<ProductDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setImgFailed(false);

    const params = new URLSearchParams({
      country: destinationCountry,
      currency: displayCurrency,
    });

    fetch(`/api/imports/products/${encodeURIComponent(productId)}?${params.toString()}`)
      .then(async (resp) => {
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || 'Unable to load international product details.');
        if (active) setDetail(json as ProductDetailResponse);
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
  }, [productId, destinationCountry, displayCurrency]);

  if (loading) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to International Imports
        </button>
        <div className="h-96 bg-slate-200/70 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to International Imports
        </button>
        <div className="border border-amber-200 bg-amber-50 text-amber-900 rounded-xl p-6 text-sm space-y-2">
          <p className="font-semibold">Unavailable for {destinationCountry}</p>
          <p>{error || 'This international product is not currently available for your selected country.'}</p>
        </div>
      </div>
    );
  }

  const { product, supplier, countryConfig, shipping, landedCost, comparable } = detail;
  const affiliateHref = safeExternalHref(product.affiliateUrl || product.productUrl);
  const productHref = safeExternalHref(product.productUrl);
  const portalHref = safeExternalHref(supplier.portalUrl);

  const deliveryWindowText =
    shipping.estimatedDeliveryMinDays !== null && shipping.estimatedDeliveryMaxDays !== null
      ? `${shipping.estimatedDeliveryMinDays}–${shipping.estimatedDeliveryMaxDays} days`
      : 'Unverified transit window';

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to International Imports
        </button>
        <div className="text-xs text-slate-500">
          Delivering to <strong className="text-slate-900">{countryConfig.countryName} ({countryConfig.countryCode})</strong>
          <span className="mx-2" aria-hidden="true">·</span>
          Last verified {formatDateShort(shipping.lastVerifiedAt || product.lastVerifiedAt)}
        </div>
      </div>

      {/* Contiguous Purchase & Estimator Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Product Gallery & Description */}
        <div className="lg:col-span-6 space-y-6">
          <div className="relative aspect-[4/3] bg-slate-100 rounded-xl overflow-hidden border border-slate-200">
            {product.imageUrl && !imgFailed ? (
              <img
                src={product.imageUrl}
                alt={product.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-slate-500 bg-gradient-to-br from-slate-100 to-slate-200/70">
                <Package className="w-10 h-10 mb-2 text-slate-400" />
                <span className="text-xs font-medium text-center max-w-xs">{product.title}</span>
              </div>
            )}
            {product.isDemo ? (
              <span className="absolute top-3 left-3 px-2 py-1 text-[11px] font-semibold tracking-wide bg-amber-100/95 text-amber-950 border border-amber-300 rounded">
                DEMO SAMPLE
              </span>
            ) : null}
          </div>

          <div className="border-t border-slate-200 pt-6 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Product Overview</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{product.description}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-2">
              <span>Category: {product.categoryName}</span>
              <span aria-hidden="true">·</span>
              <span>Availability: {product.availability.replace(/_/g, ' ')}</span>
              {product.rating ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Supplier rating: {product.rating.toFixed(1)} / 5</span>
                </>
              ) : null}
              {product.orderVolume ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{product.orderVolume.toLocaleString()} orders recorded</span>
                </>
              ) : null}
            </div>
          </div>

          {/* Supplier Disclosure */}
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Official International Supplier</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{supplier.name}</p>
              </div>
              {portalHref ? (
                <a
                  href={portalHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                >
                  Supplier Portal
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : null}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Affiliate discovery listing: clicking purchase redirects you to the supplier&apos;s official checkout.
              Rwanda MarketHub does not hold inventory, process international supplier payments, or act as customs broker in this phase.
            </p>
            {productHref ? (
              <p className="text-xs text-slate-500 truncate">
                Source URL:{' '}
                <a
                  href={productHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-slate-800"
                >
                  {product.productUrl}
                </a>
              </p>
            ) : null}
          </div>
        </div>

        {/* Right: Sticky Purchase Module & Landed Cost Estimator */}
        <div className="lg:col-span-6 space-y-5 lg:sticky lg:top-24">
          <div className="border border-slate-200 bg-white rounded-xl p-6 space-y-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{product.categoryName}</span>
                <span aria-hidden="true">·</span>
                <span>{supplier.isDemo ? 'DEMO Sample Supplier' : supplier.name}</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-900 leading-snug text-balance">
                {product.title}
              </h1>
            </div>

            {/* Price Summary */}
            <div className="border-t border-b border-slate-200 py-4 flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Indicative Item Price</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
                  {formatMoney(landedCost.productPriceConverted, landedCost.currencyCode, currencies)}
                </p>
                <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                  Original supplier price: {formatMoney(product.originalPrice, product.originalCurrency, currencies)}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-slate-500">Indicative Total to {countryConfig.countryName}</p>
                <p className="text-xl font-bold text-emerald-800 tabular-nums mt-0.5">
                  {formatMoney(landedCost.totalIndicativeCostConverted, landedCost.currencyCode, currencies)}
                </p>
                {!landedCost.shippingCostKnown ? (
                  <p className="text-[11px] font-medium text-amber-800 mt-0.5">
                    Excludes unverified shipping charge
                  </p>
                ) : null}
              </div>
            </div>

            {/* Verified Shipping Details for Destination */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-slate-600" />
                  Shipping to {countryConfig.countryName}
                </span>
                {shipping.shippingVerified ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {shipping.freeShippingEligible ? 'Verified Free Shipping' : 'Verified Shipping Option'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Unverified Delivery Info
                  </span>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                <div>
                  <dt className="text-slate-500">Shipping Cost</dt>
                  <dd className="font-semibold text-slate-900 tabular-nums mt-0.5">
                    {shipping.shippingVerified
                      ? shipping.freeShippingEligible
                        ? 'Free (0.00)'
                        : formatMoney(landedCost.shippingCostConverted, landedCost.currencyCode, currencies)
                      : 'Unverified — confirm at checkout'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Estimated Delivery</dt>
                  <dd className="font-semibold text-slate-900 tabular-nums mt-0.5">{deliveryWindowText}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-500">Carrier / Method</dt>
                  <dd className="font-medium text-slate-800 mt-0.5">{shipping.carrierOrMethod}</dd>
                </div>
                {shipping.freeShippingCondition ? (
                  <div className="col-span-2">
                    <dt className="text-slate-500">Free-Shipping Condition</dt>
                    <dd className="font-medium text-emerald-800 mt-0.5">{shipping.freeShippingCondition}</dd>
                  </div>
                ) : null}
              </dl>
            </div>

            {/* Landed Cost Breakdown */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-slate-600" />
                  Indicative Landed Cost Estimator ({countryConfig.taxAuthorityLabel})
                </h2>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-600">Product price (indicative conversion)</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(landedCost.productPriceConverted, landedCost.currencyCode, currencies)}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-600">International shipping</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {!landedCost.shippingCostKnown
                      ? 'Unverified'
                      : landedCost.shippingCostConverted === 0
                        ? 'Free'
                        : formatMoney(landedCost.shippingCostConverted, landedCost.currencyCode, currencies)}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-600">
                    Estimated import duty ({landedCost.dutyRatePercent}%)
                  </span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(landedCost.estimatedDutyConverted, landedCost.currencyCode, currencies)}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-600">
                    Estimated VAT / import tax ({landedCost.taxRatePercent}%)
                  </span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(landedCost.estimatedTaxConverted, landedCost.currencyCode, currencies)}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-600">{landedCost.otherFeesLabel}</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(landedCost.otherFeesConverted, landedCost.currencyCode, currencies)}
                  </span>
                </div>
                <div className="px-3.5 py-3 flex justify-between gap-4 bg-slate-50 font-semibold text-slate-900">
                  <span>Indicative Total Landed Cost</span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {formatMoney(landedCost.totalIndicativeCostConverted, landedCost.currencyCode, currencies)}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg text-[11px] text-amber-950 leading-relaxed">
                <strong>Important notice:</strong> {landedCost.disclaimer}
                {countryConfig.customsNotes ? ` ${countryConfig.customsNotes}` : ''}
              </div>
            </div>

            {/* Primary Affiliate Purchase CTA */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {affiliateHref ? (
                <a
                  href={affiliateHref}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  {product.isDemo ? 'Visit Official Supplier Portal (DEMO)' : 'Buy on Official Supplier Checkout'}
                  <ExternalLink className="w-4 h-4" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex-1 px-5 py-3 text-sm font-semibold text-slate-500 bg-slate-100 rounded-lg cursor-not-allowed"
                >
                  Supplier Checkout Link Unavailable
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleCompare(product.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-3 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
                  isCompared
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Scale className="w-4 h-4" />
                {isCompared ? 'In Comparison' : 'Compare'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Comparable Imports Shipping to Same Destination */}
      {comparable.length > 0 ? (
        <section className="space-y-4 border-t border-slate-200 pt-8">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Comparable Imports Shipping to {countryConfig.countryName}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {comparable.map((alt) => (
              <button
                key={alt.product.id}
                type="button"
                onClick={() => onSelectProduct(alt.product.id)}
                className="text-left border border-slate-200 bg-white rounded-xl p-4 hover:border-slate-300 transition-colors space-y-2"
              >
                <p className="text-xs text-slate-500">
                  {alt.product.categoryName} · {alt.shipping.freeShippingEligible ? 'Free Shipping' : alt.shipping.shippingVerified ? 'Paid Shipping' : 'Unverified Shipping'}
                </p>
                <p className="text-sm font-semibold text-slate-900 line-clamp-2">{alt.product.title}</p>
                <p className="text-sm font-mono font-bold text-emerald-800 tabular-nums">
                  Est. {formatMoney(alt.landedCost.totalIndicativeCostConverted, alt.displayCurrency, currencies)}
                </p>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
