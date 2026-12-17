import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  PriceHistoryEntry,
  RegionalComparisonMarketKey,
  RegionalComparisonOffer,
  RegionalProductComparison,
} from '../../shared/types.ts';
import type { CatalogItem } from './MarketplaceView.tsx';
import {
  formatDateShort,
  formatListingTypeLabel,
  formatMoney,
  formatProvenance,
  getCountryName,
  safeExternalHref,
} from '../utils/format.ts';
import { getStorefrontCopy, getViewsCopy, type StorefrontLanguage, type ViewsCopy } from '../utils/i18n.ts';
import { PriceHistoryChart } from './Charts.tsx';
import { ProductVisual } from './ProductVisual.tsx';

interface RegionalComparisonViewProps {
  catalog: CatalogItem[];
  compareIds: string[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  language?: StorefrontLanguage;
  onSelectProduct: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

interface ComparisonApiResponse {
  comparison: RegionalProductComparison;
  history: PriceHistoryEntry[];
}

interface MatchEvalResponse {
  evaluation: {
    compatible: boolean;
    shouldGroup: boolean;
    confidence: number;
    mismatchReason: string | null;
    matchedAttributes?: string[];
    differingAttributes?: string[];
    gtinMatched?: boolean;
  };
  extractedA: {
    brand: string | null;
    manufacturer: string | null;
    modelNumber: string | null;
    gtin: string | null;
    storageGb: number | null;
    ramGb: number | null;
    color: string | null;
    sizeLabel: string | null;
    weightGrams: number | null;
    packaging: string | null;
    conditionHint: string | null;
    variantFingerprint: string;
  };
  extractedB: {
    brand: string | null;
    manufacturer: string | null;
    modelNumber: string | null;
    gtin: string | null;
    storageGb: number | null;
    ramGb: number | null;
    color: string | null;
    sizeLabel: string | null;
    weightGrams: number | null;
    packaging: string | null;
    conditionHint: string | null;
    variantFingerprint: string;
  };
}

const DESTINATION_CODES: CountryCode[] = ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'];

const BUCKET_FILTER_KEYS: Array<RegionalComparisonMarketKey | 'ALL'> = [
  'ALL',
  'RW',
  'KE',
  'UG',
  'TZ',
  'INTL',
];

function getMatchTestPresets(vc: ViewsCopy) {
  return [
    {
      label: vc.presetS24Storage,
      titleA: 'Samsung Galaxy S24 Ultra 256GB Titanium Gray SM-S928B',
      titleB: 'Samsung Galaxy S24 Ultra 512GB Titanium Gray SM-S928B',
      gtinA: '8806095308432',
      gtinB: '8806095308449',
    },
    {
      label: vc.presetIdenticalGtin,
      titleA: 'Samsung Galaxy S24 Ultra 256GB 12GB RAM Titanium Gray (SM-S928B)',
      titleB: 'Galaxy S24 Ultra SM-S928B 256GB 12GB RAM Titanium Grey',
      gtinA: '8806095308432',
      gtinB: '8806095308432',
    },
    {
      label: vc.presetColorMismatch,
      titleA: 'Sony WH-1000XM5 Wireless Headphones Black',
      titleB: 'Sony WH-1000XM5 Wireless Headphones Silver',
      gtinA: '',
      gtinB: '',
    },
    {
      label: vc.presetPackagingMismatch,
      titleA: 'Rwanda Bourbon Specialty Coffee Beans 500g Pouch',
      titleB: 'Rwanda Bourbon Specialty Coffee Beans 1kg Tin',
      gtinA: '',
      gtinB: '',
    },
    {
      label: vc.presetConditionMismatch,
      titleA: 'Apple MacBook Pro 14 M3 16GB 512GB Space Black',
      titleB: 'Apple MacBook Pro 14 M3 16GB 512GB Space Black Refurbished',
      gtinA: '',
      gtinB: '',
    },
  ];
}

function renderComparabilityLabel(offer: RegionalComparisonOffer, vc: ViewsCopy) {
  if (offer.comparability.equivalenceTier === 'direct_match') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        {vc.directLocalMatchBadge}
      </span>
    );
  }
  if (offer.comparability.equivalenceTier === 'landed_cost_adjusted') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
        <Globe className="w-3.5 h-3.5 shrink-0" />
        {vc.compareViaLandedBadge}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
      {vc.notDirectlyEquivalentBadge}
    </span>
  );
}

export function RegionalComparisonView({
  catalog,
  compareIds,
  countries,
  currencies,
  selectedCountry,
  selectedCurrency,
  language = 'en',
  onSelectProduct,
  onToggleCompare,
}: RegionalComparisonViewProps) {
  const copy = getStorefrontCopy(language);
  const vc = getViewsCopy(language);
  const matchTestPresets = useMemo(() => getMatchTestPresets(vc), [vc]);

  const defaultProductId = useMemo(() => {
    if (compareIds.length > 0 && catalog.some((c) => c.product.id === compareIds[0])) {
      return compareIds[0];
    }
    const flagship = catalog.find((c) => c.product.id === 'prd-s24-ultra-256');
    return flagship?.product.id ?? catalog[0]?.product.id ?? 'prd-s24-ultra-256';
  }, [catalog, compareIds]);

  const [activeProductId, setActiveProductId] = useState<string>(defaultProductId);
  const [destinationCountry, setDestinationCountry] = useState<CountryCode>(
    selectedCountry || 'RW',
  );
  const [bucketFilter, setBucketFilter] = useState<RegionalComparisonMarketKey | 'ALL'>('ALL');
  const [equivalenceFilter, setEquivalenceFilter] = useState<'all' | 'direct' | 'landed'>('all');

  const [payload, setPayload] = useState<ComparisonApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Variant matching evaluator state
  const [showMatcher, setShowMatcher] = useState(false);
  const [titleA, setTitleA] = useState(matchTestPresets[0].titleA);
  const [titleB, setTitleB] = useState(matchTestPresets[0].titleB);
  const [gtinA, setGtinA] = useState(matchTestPresets[0].gtinA);
  const [gtinB, setGtinB] = useState(matchTestPresets[0].gtinB);
  const [matchResult, setMatchResult] = useState<MatchEvalResponse | null>(null);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedCountry) {
      setDestinationCountry(selectedCountry);
    }
  }, [selectedCountry]);

  useEffect(() => {
    if (catalog.length > 0 && !catalog.some((c) => c.product.id === activeProductId)) {
      setActiveProductId(defaultProductId);
    }
  }, [catalog, activeProductId, defaultProductId]);

  useEffect(() => {
    if (!activeProductId) return;
    let mounted = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      destination: destinationCountry,
      currency: selectedCurrency,
    });
    fetch(`/api/products/${encodeURIComponent(activeProductId)}/comparison?${params.toString()}`)
      .then(async (resp) => {
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || 'Failed to load regional comparison.');
        return json as ComparisonApiResponse;
      })
      .then((json) => {
        if (mounted) setPayload(json);
      })
      .catch((err) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to load regional comparison.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [activeProductId, destinationCountry, selectedCurrency]);

  async function evaluateMatch(
    nextTitleA = titleA,
    nextTitleB = titleB,
    nextGtinA = gtinA,
    nextGtinB = gtinB,
  ) {
    setMatchLoading(true);
    setMatchError(null);
    try {
      const resp = await fetch('/api/matching/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titleA: nextTitleA,
          titleB: nextTitleB,
          metaA: nextGtinA.trim() ? { gtin: nextGtinA.trim() } : undefined,
          metaB: nextGtinB.trim() ? { gtin: nextGtinB.trim() } : undefined,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to evaluate product match.');
      setMatchResult(json as MatchEvalResponse);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Unable to run match check.');
    } finally {
      setMatchLoading(false);
    }
  }

  const comparison = payload?.comparison ?? null;
  const history = payload?.history ?? [];

  const filteredOffers = useMemo(() => {
    if (!comparison) return [];
    return comparison.offers.filter((offer) => {
      if (bucketFilter !== 'ALL' && offer.marketBucket !== bucketFilter) return false;
      if (equivalenceFilter === 'direct' && !offer.comparability.directlyComparable) return false;
      if (
        equivalenceFilter === 'landed' &&
        offer.comparability.equivalenceTier !== 'landed_cost_adjusted'
      ) {
        return false;
      }
      return true;
    });
  }, [comparison, bucketFilter, equivalenceFilter]);

  const pinnedCatalogItems = useMemo(
    () => catalog.filter((c) => compareIds.includes(c.product.id)),
    [catalog, compareIds],
  );

  const coreFiveBuckets = useMemo(() => {
    if (!comparison) return [];
    return comparison.buckets.filter((b) =>
      (['RW', 'KE', 'UG', 'TZ', 'INTL'] as RegionalComparisonMarketKey[]).includes(b.bucket),
    );
  }, [comparison]);

  return (
    <div className="space-y-8">
      {/* Header & Selectors */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            {vc.regionalCompHeader}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            {vc.regionalCompDesc}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="compare-product-select" className="text-[11px] font-medium text-slate-500">
              {vc.trackedProductLabel}
            </label>
            <select
              id="compare-product-select"
              value={activeProductId}
              onChange={(e) => {
                setActiveProductId(e.target.value);
                setBucketFilter('ALL');
              }}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-900 min-w-[240px]"
            >
              {catalog.map((item) => (
                <option key={item.product.id} value={item.product.id}>
                  {item.product.name} ({item.product.modelCode})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="compare-dest-select" className="text-[11px] font-medium text-slate-500">
              {vc.deliveryDestLabel}
            </label>
            <select
              id="compare-dest-select"
              value={destinationCountry}
              onChange={(e) => setDestinationCountry(e.target.value as CountryCode)}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              {DESTINATION_CODES.map((code) => (
                <option key={code} value={code}>
                  {getCountryName(code, countries, language)} ({code})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Pinned Comparison Shortlist */}
      {pinnedCatalogItems.length > 0 ? (
        <div className="border border-slate-200 bg-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5 mr-1">
              <Scale className="w-3.5 h-3.5 text-emerald-700" />
              {vc.shortlistLabel} ({pinnedCatalogItems.length}):
            </span>
            {pinnedCatalogItems.map((item) => {
              const active = item.product.id === activeProductId;
              return (
                <button
                  key={item.product.id}
                  type="button"
                  onClick={() => setActiveProductId(item.product.id)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.product.name}
                </button>
              );
            })}
          </div>
          {compareIds.includes(activeProductId) ? (
            <button
              type="button"
              onClick={() => onToggleCompare(activeProductId)}
              className="text-xs font-medium text-slate-500 hover:text-red-700"
            >
              {vc.removeFromShortlistBtn}
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl" role="alert">
          {error}
        </div>
      ) : null}

      {loading || !comparison ? (
        <div className="space-y-4 animate-pulse" aria-busy="true">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-24 bg-slate-200 rounded-xl" />
            ))}
          </div>
          <div className="h-72 bg-slate-200 rounded-xl" />
        </div>
      ) : (
        <>
          {/* Canonical Product Identity & Verified Intelligence KPIs */}
          <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-5">
            <div className="flex flex-col md:flex-row gap-5 items-start md:items-center justify-between">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-20 h-16 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 shrink-0">
                  <ProductVisual
                    src={comparison.product.images[0]}
                    alt={comparison.product.name}
                    brand={comparison.product.brand}
                    modelCode={comparison.product.modelCode}
                    className="w-full h-full"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">
                    {comparison.product.manufacturer || comparison.product.brand} · {copy.modelLabel}{' '}
                    <span className="font-mono text-slate-700">{comparison.product.modelCode}</span>
                    {comparison.product.gtin ? (
                      <>
                        {' '}· GTIN <span className="font-mono text-slate-700">{comparison.product.gtin}</span>
                      </>
                    ) : null}
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5 truncate">
                    {comparison.product.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {Object.entries(comparison.product.specs)
                      .slice(0, 4)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(' · ')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectProduct(comparison.product.id)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {vc.openFullProductPageBtn}
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-200">
              <div>
                <p className="text-xs text-slate-500">{vc.cheapestVerifiedSellerLabel}</p>
                <p className="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                  {comparison.cheapestVerifiedPrice !== null
                    ? formatMoney(comparison.cheapestVerifiedPrice, selectedCurrency, currencies)
                    : vc.noActiveOffersLabel}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {comparison.offers.find((o) => o.id === comparison.cheapestVerifiedOfferId)?.sellerName ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{vc.highestVerifiedSellerLabel}</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {comparison.highestVerifiedPrice !== null
                    ? formatMoney(comparison.highestVerifiedPrice, selectedCurrency, currencies)
                    : '—'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {comparison.offers.find((o) => o.id === comparison.highestVerifiedOfferId)?.sellerName ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{vc.averageMarketPriceLabel}</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {comparison.averageMarketPrice !== null
                    ? formatMoney(comparison.averageMarketPrice, selectedCurrency, currencies)
                    : '—'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {vc.acrossNewInStockOffers}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{vc.comparabilitySplitLabel} ({comparison.destinationCountry})</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {comparison.directEquivalentCount} {vc.directWord} · {comparison.nonEquivalentCount} {vc.adjustedWord}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {vc.strictGuardNote}
                </p>
              </div>
            </div>
          </section>

          {/* 5-Market Regional Comparison Strip */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {vc.crossBorderSnapshotPrefix} {getCountryName(comparison.destinationCountry, countries, language)})
              </h2>
              <span className="text-xs text-slate-500">
                {vc.clickMarketCardHint}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {coreFiveBuckets.map((bucket) => {
                const isActive = bucketFilter === bucket.bucket;
                const bucketLabel =
                  bucket.bucket === 'INTL'
                    ? copy.internationalImports
                    : getCountryName(bucket.bucket as CountryCode, countries, language);
                return (
                  <button
                    key={bucket.bucket}
                    type="button"
                    onClick={() =>
                      setBucketFilter((prev) => (prev === bucket.bucket ? 'ALL' : bucket.bucket))
                    }
                    className={`text-left border rounded-xl p-4 transition-colors ${
                      isActive
                        ? 'border-emerald-700 bg-emerald-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{bucketLabel}</span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {bucket.offerCount}{' '}
                        {bucket.offerCount === 1
                          ? vc.offerSingular.toLowerCase()
                          : vc.offerPlural.toLowerCase()}
                      </span>
                    </div>
                    <p className="text-base font-bold text-slate-900 tabular-nums mt-2">
                      {bucket.cheapestItemPriceConverted !== null
                        ? formatMoney(bucket.cheapestItemPriceConverted, selectedCurrency, currencies)
                        : vc.noListingLabel}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums mt-1">
                      {bucket.cheapestLandedPriceConverted !== null
                        ? `${vc.estLandedPrefix} ${formatMoney(bucket.cheapestLandedPriceConverted, selectedCurrency, currencies)}`
                        : vc.awaitingVerifiedSupply}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Non-Equivalence Policy Notice */}
          <div className="border border-amber-200 bg-amber-50/70 rounded-xl px-4 py-3 flex items-start gap-3 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-semibold">{vc.priceEquivalencePolicyLabel}</strong>{' '}
              {comparison.equivalencePolicyNote}
            </p>
          </div>

          {/* Regional Offer Matrix */}
          <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {BUCKET_FILTER_KEYS.map((key) => {
                  const tabLabel =
                    key === 'ALL'
                      ? vc.allMarketsTab
                      : key === 'INTL'
                        ? copy.internationalImports
                        : getCountryName(key as CountryCode, countries, language);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBucketFilter(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                        bucketFilter === key
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {tabLabel}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <label htmlFor="equivalence-filter" className="text-slate-500">
                  {vc.comparabilityLabel}
                </label>
                <select
                  id="equivalence-filter"
                  value={equivalenceFilter}
                  onChange={(e) => setEquivalenceFilter(e.target.value as 'all' | 'direct' | 'landed')}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-700 font-medium"
                >
                  <option value="all">{vc.allOffersOpt} ({comparison.offers.length})</option>
                  <option value="direct">{vc.directLocalMatchesOpt} ({comparison.directEquivalentCount})</option>
                  <option value="landed">{vc.crossBorderLandedOpt}</option>
                </select>
              </div>
            </div>

            {filteredOffers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {vc.noOffersMatchFilters}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">{vc.sellerCountryCol}</th>
                      <th className="py-3 px-4 text-right">{vc.originalPriceCol}</th>
                      <th className="py-3 px-4 text-right">{vc.convertedCol} ({selectedCurrency})</th>
                      <th className="py-3 px-4 text-right">{vc.deliveryEstLandedCol}</th>
                      <th className="py-3 px-4">{vc.stockVerifiedCol}</th>
                      <th className="py-3 px-4">{vc.comparabilityCol}</th>
                      <th className="py-3 px-4 text-right">{vc.linkCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredOffers.map((offer) => {
                      const isCheapestVerified = offer.id === comparison.cheapestVerifiedOfferId;
                      const isHighestVerified =
                        offer.id === comparison.highestVerifiedOfferId &&
                        comparison.cheapestVerifiedOfferId !== comparison.highestVerifiedOfferId;

                      return (
                        <tr key={offer.id} className="hover:bg-slate-50/80 align-top">
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-900 flex flex-wrap items-center gap-1.5">
                              <span>{offer.sellerName}</span>
                              {offer.isDemo ? (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-900 border border-amber-300 rounded">
                                  DEMO
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {getCountryName(offer.sellerCountryCode, countries, language)} ({offer.sellerCountryCode}) · {offer.sellerLocation}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {formatListingTypeLabel(offer.listingType, language)} ·{' '}
                              <span className="capitalize">{offer.condition}</span> ·{' '}
                              {formatProvenance(offer.dataProvenance, language)}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {formatMoney(offer.originalPrice, offer.originalCurrency, currencies)}
                            <div className="text-[11px] text-slate-400">{offer.originalCurrency}</div>
                          </td>

                          <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                            <div
                              className={`font-semibold ${
                                isCheapestVerified ? 'text-emerald-700' : 'text-slate-900'
                              }`}
                            >
                              {formatMoney(offer.convertedPrice, selectedCurrency, currencies)}
                            </div>
                            {isCheapestVerified ? (
                              <div className="text-[11px] font-medium text-emerald-700">
                                {vc.cheapestVerifiedTag}
                              </div>
                            ) : isHighestVerified ? (
                              <div className="text-[11px] text-slate-500">{vc.highestVerifiedTag}</div>
                            ) : null}
                          </td>

                          <td className="py-3.5 px-4 text-right text-xs tabular-nums">
                            <div className="text-slate-700">
                              {vc.deliveryColon}{' '}
                              {offer.deliveryCostKnown && offer.deliveryCostConverted !== null
                                ? formatMoney(offer.deliveryCostConverted, selectedCurrency, currencies)
                                : vc.confirmAtCheckout}
                            </div>
                            <div className="text-[11px] text-slate-500">{offer.deliveryEtaLabel}</div>
                            <div className="font-semibold text-slate-900 mt-1">
                              {vc.landedColon}{' '}
                              {offer.estimatedLandedCostConverted !== null
                                ? formatMoney(offer.estimatedLandedCostConverted, selectedCurrency, currencies)
                                : vc.indicativeUnavailable}
                            </div>
                            {offer.estimatedDutyConverted > 0 || offer.estimatedTaxConverted > 0 ? (
                              <div className="text-[11px] text-slate-500">
                                {vc.dutyWord} {formatMoney(offer.estimatedDutyConverted, selectedCurrency, currencies)} + {vc.taxWord}{' '}
                                {formatMoney(offer.estimatedTaxConverted, selectedCurrency, currencies)}
                              </div>
                            ) : null}
                          </td>

                          <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                            <div
                              className={
                                offer.availability === 'in_stock'
                                  ? 'font-medium text-emerald-700'
                                  : offer.availability === 'low_stock'
                                    ? 'font-medium text-amber-700'
                                    : 'font-medium text-red-700'
                              }
                            >
                              {offer.availability === 'in_stock'
                                ? copy.inStock
                                : offer.availability === 'low_stock'
                                  ? copy.lowStock
                                  : offer.availability === 'out_of_stock'
                                    ? copy.outOfStock
                                    : offer.availability.replace(/_/g, ' ')}
                              {offer.stockQuantity !== null ? (
                                <span className="text-slate-500 font-normal ml-1 tabular-nums">
                                  ({offer.stockQuantity} {vc.leftShort})
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                              {vc.verifiedShort} {formatDateShort(offer.lastVerifiedAt, language)}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 max-w-[260px]">
                            {renderComparabilityLabel(offer, vc)}
                            {offer.comparability.differences.length > 0 ? (
                              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                                {offer.comparability.differences.join(' · ')}
                              </p>
                            ) : (
                              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                                {offer.comparability.note}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <a
                              href={safeExternalHref(offer.affiliateUrl || offer.productUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                if (offer.sourceKind !== 'international_import') {
                                  void fetch(`/api/listings/${encodeURIComponent(offer.id)}/click`, {
                                    method: 'POST',
                                    keepalive: true,
                                  }).catch(() => undefined);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                            >
                              {offer.sourceKind === 'international_import' ? vc.supplierShort : vc.visitShort}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Interactive Price History Chart */}
          <PriceHistoryChart
            history={history}
            summary={comparison.historySummary}
            displayCurrency={selectedCurrency}
            currencies={currencies}
            language={language}
          />
        </>
      )}

      {/* Interactive Product Matching & Variant Guard Inspector */}
      <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-emerald-700" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {vc.matcherTitle}
              </h2>
              <p className="text-xs text-slate-500">
                {vc.matcherSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !showMatcher;
              setShowMatcher(next);
              if (next && !matchResult) {
                evaluateMatch();
              }
            }}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            {showMatcher ? vc.hideInspectorBtn : vc.testMatchingBtn}
          </button>
        </div>

        {showMatcher ? (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">{vc.presetsLabel}</span>
              {matchTestPresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setTitleA(preset.titleA);
                    setTitleB(preset.titleB);
                    setGtinA(preset.gtinA);
                    setGtinB(preset.gtinB);
                    evaluateMatch(preset.titleA, preset.titleB, preset.gtinA, preset.gtinB);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="match-title-a" className="block text-xs font-medium text-slate-700">
                  {vc.listingATitleLabel}
                </label>
                <input
                  id="match-title-a"
                  type="text"
                  value={titleA}
                  onChange={(e) => setTitleA(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="text"
                  aria-label="Listing A GTIN"
                  value={gtinA}
                  onChange={(e) => setGtinA(e.target.value)}
                  placeholder={vc.optionalGtinPlaceholderA}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="match-title-b" className="block text-xs font-medium text-slate-700">
                  {vc.listingBTitleLabel}
                </label>
                <input
                  id="match-title-b"
                  type="text"
                  value={titleB}
                  onChange={(e) => setTitleB(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  type="text"
                  aria-label="Listing B GTIN"
                  value={gtinB}
                  onChange={(e) => setGtinB(e.target.value)}
                  placeholder={vc.optionalGtinPlaceholderB}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={matchLoading}
                onClick={() => evaluateMatch()}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
              >
                {matchLoading ? vc.evaluatingBtn : vc.evaluateCompatBtn}
              </button>
              {matchError ? <span className="text-xs text-red-700">{matchError}</span> : null}
            </div>

            {matchResult ? (
              <div
                className={`p-4 rounded-xl border text-xs space-y-2 ${
                  matchResult.evaluation.compatible && matchResult.evaluation.shouldGroup
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-950'
                    : 'border-red-200 bg-red-50/60 text-red-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold inline-flex items-center gap-1.5">
                    {matchResult.evaluation.compatible && matchResult.evaluation.shouldGroup ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                        {vc.compatibleGroupMsg}
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-4 h-4 text-red-700" />
                        {vc.rejectedSeparateMsg}
                      </>
                    )}
                  </span>
                  <span className="font-mono tabular-nums">
                    {vc.confidenceLabel} {(matchResult.evaluation.confidence * 100).toFixed(0)}%
                    {matchResult.evaluation.gtinMatched ? ` · ${vc.gtinVerifiedTag}` : ''}
                  </span>
                </div>

                {matchResult.evaluation.mismatchReason ? (
                  <p className="font-medium">{vc.reasonLabel} {matchResult.evaluation.mismatchReason}</p>
                ) : null}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 text-[11px] text-slate-700">
                  <div>
                    <span className="font-semibold text-slate-900">{vc.extractedALabel}</span>{' '}
                    {matchResult.extractedA.variantFingerprint}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">{vc.extractedBLabel}</span>{' '}
                    {matchResult.extractedB.variantFingerprint}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
