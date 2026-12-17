import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Flame,
  Package,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  MarketIntelligenceOverview,
  PriceAnalyticsSummary,
  Product,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney, getCountryName } from '../utils/format.ts';
import { CategoryDistributionChart } from './Charts.tsx';

interface TrendProductRow {
  product: Product;
  sellerCount: number;
  analytics: PriceAnalyticsSummary;
  priceChangePercent: number;
}

interface TrendsPayload {
  mostSearched: TrendProductRow[];
  decreasingPrices: TrendProductRow[];
  increasingPrices: TrendProductRow[];
  highCompetition: TrendProductRow[];
  limitedAvailability: TrendProductRow[];
  newlyDiscovered: TrendProductRow[];
  categoryDistribution: { category: string; slug: string; products: number; listings: number }[];
  totals: {
    products: number;
    listings: number;
    activeConnectors: number;
    totalSearches: number;
  };
}

interface MarketBrief {
  aiMode: string;
  summary: string;
  opportunities: string[];
  pricingNote: string;
}

interface TrendsViewProps {
  selectedCurrency: CurrencyCode;
  selectedCountry: CountryCode | '';
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  authToken: string | null;
  onSelectProduct: (productId: string) => void;
  onRequireAuth: () => void;
}

export function TrendsView({
  selectedCurrency,
  selectedCountry,
  countries,
  currencies,
  authToken,
  onSelectProduct,
  onRequireAuth,
}: TrendsViewProps) {
  const [data, setData] = useState<TrendsPayload | null>(null);
  const [intelligence, setIntelligence] = useState<MarketIntelligenceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [brief, setBrief] = useState<MarketBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ currency: selectedCurrency });
    if (selectedCountry) params.set('country', selectedCountry);

    Promise.all([
      fetch(`/api/trends?${params.toString()}`).then((r) => r.json()),
      fetch(`/api/intelligence/overview?${params.toString()}`).then((r) => r.json()),
    ])
      .then(([trendsJson, intelJson]) => {
        if (!active) return;
        setData(trendsJson as TrendsPayload);
        setIntelligence(intelJson as MarketIntelligenceOverview);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCurrency, selectedCountry]);

  async function handleGenerateBrief() {
    if (!authToken) {
      onRequireAuth();
      return;
    }
    setBriefLoading(true);
    setBriefError(null);
    try {
      const resp = await fetch('/api/ai/market-brief', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ country: selectedCountry || 'RW' }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to generate brief.');
      setBrief(json as MarketBrief);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to generate brief.');
    } finally {
      setBriefLoading(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 bg-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-72 bg-slate-200 rounded-xl" />
      </div>
    );
  }

  const activeMarketLabel = getCountryName(selectedCountry, countries);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Market Intelligence &amp; Price Trends — {activeMarketLabel}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Verified seller price dispersion, historical price movements, rising customer demand, and limited-stock supply alerts in {selectedCurrency} for {activeMarketLabel}.
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerateBrief}
          disabled={briefLoading}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          {briefLoading ? 'Analyzing Market...' : 'Generate AI Market Brief'}
        </button>
      </div>

      {briefError ? (
        <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl">
          {briefError}
        </div>
      ) : null}

      {brief ? (
        <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-6 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Market Intelligence Brief</h2>
            <span className="text-xs text-slate-500">
              Engine: {brief.aiMode === 'gemini' ? 'Gemini AI' : 'Deterministic Analytics'}
            </span>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">{brief.summary}</p>
          <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
            {brief.opportunities.map((opp, idx) => (
              <li key={idx}>{opp}</li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 pt-1">{brief.pricingNote}</p>
        </div>
      ) : null}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Observed Searches</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {data.totals.totalSearches.toLocaleString()}
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Tracked Products</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {intelligence?.summary.trackedProducts ?? data.totals.products}
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Verified Seller Offers</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {intelligence?.summary.verifiedSellerOffers ?? data.totals.listings}
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Falling / Rising Prices</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            <span className="text-emerald-700">{intelligence?.summary.fallingCount ?? data.decreasingPrices.length}</span>
            <span className="text-slate-300 mx-1">/</span>
            <span className="text-red-700">{intelligence?.summary.risingCount ?? data.increasingPrices.length}</span>
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Limited Stock Alerts</p>
          <p className="text-2xl font-bold text-amber-700 tabular-nums mt-1">
            {intelligence?.summary.limitedStockCount ?? data.limitedAvailability.length}
          </p>
        </div>
      </div>

      {/* Verified Seller Price Intelligence Matrix */}
      {intelligence && intelligence.allProducts.length > 0 ? (
        <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Verified Seller Price Benchmarks ({selectedCurrency})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cheapest verified seller, highest verified seller price, average market price, price spread, and observed trend window.
              </p>
            </div>
            <span className="text-xs text-slate-500">
              Brand-new active offers only · Non-equivalent conditions excluded from benchmarks
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4 text-right">Cheapest Verified</th>
                  <th className="py-3 px-4 text-right">Average Market</th>
                  <th className="py-3 px-4 text-right">Highest Verified</th>
                  <th className="py-3 px-4 text-right">Spread</th>
                  <th className="py-3 px-4 text-right">Price Trend</th>
                  <th className="py-3 px-4 text-right">Checked Window</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {intelligence.allProducts.map((item) => (
                  <tr key={item.product.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(item.product.id)}
                        className="font-medium text-slate-900 hover:text-emerald-700 text-left"
                      >
                        {item.product.name}
                      </button>
                      <div className="text-xs text-slate-500">
                        {item.verifiedSellerCount} verified · {item.sellerCount} total seller
                        {item.sellerCount === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      <div className="font-semibold text-emerald-700">
                        {item.cheapestVerifiedPrice !== null
                          ? formatMoney(item.cheapestVerifiedPrice, selectedCurrency, currencies)
                          : '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[160px] ml-auto">
                        {item.cheapestVerifiedSellerName
                          ? `${item.cheapestVerifiedSellerName} (${item.cheapestVerifiedSellerCountry ?? ''})`
                          : 'No active offer'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900">
                      {item.averageMarketPrice !== null
                        ? formatMoney(item.averageMarketPrice, selectedCurrency, currencies)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      <div className="font-medium text-slate-900">
                        {item.highestVerifiedPrice !== null
                          ? formatMoney(item.highestVerifiedPrice, selectedCurrency, currencies)
                          : '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[160px] ml-auto">
                        {item.highestVerifiedSellerName ?? '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-xs font-medium text-slate-700">
                      {item.priceSpreadPercent}%
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-xs font-semibold">
                      {item.priceChangePercent === null ? (
                        <span className="text-slate-400 font-normal">Insufficient</span>
                      ) : (
                        <span
                          className={
                            item.trendDirection === 'falling'
                              ? 'text-emerald-700'
                              : item.trendDirection === 'rising'
                                ? 'text-red-700'
                                : 'text-slate-600'
                          }
                        >
                          {item.priceChangePercent > 0 ? '+' : ''}
                          {item.priceChangePercent}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      <div>First: {formatDateShort(item.firstSeenAt)}</div>
                      <div>Checked: {formatDateShort(item.lastCheckedAt)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Rising Demand & Limited Stock Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-200 bg-white rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Products with Rising Demand</h3>
              <p className="text-xs text-slate-500">
                Ranked by observed search volume, product detail views, and market supply tightness.
              </p>
            </div>
            <Flame className="w-4 h-4 text-emerald-700 shrink-0" />
          </div>
          <div className="space-y-3">
            {(intelligence?.risingDemand ?? []).map((item) => (
              <div
                key={item.product.id}
                className="flex items-center justify-between gap-4 py-2.5 border-b border-slate-100 last:border-b-0"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectProduct(item.product.id)}
                    className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left truncate block max-w-full"
                  >
                    {item.product.name}
                  </button>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {item.product.searchCount} searches · {item.product.viewCount} views · {item.sellerCount} seller
                    {item.sellerCount === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="text-xs font-semibold text-emerald-700">
                    Index {item.demandScore}
                  </div>
                  <div className="text-xs text-slate-600">
                    {item.cheapestVerifiedPrice !== null
                      ? formatMoney(item.cheapestVerifiedPrice, selectedCurrency, currencies)
                      : '—'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="border border-slate-200 bg-white rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Products with Limited Stock</h3>
              <p className="text-xs text-slate-500">
                Low inventory units, single-seller supply concentration, or low-stock status transitions.
              </p>
            </div>
            <Package className="w-4 h-4 text-amber-700 shrink-0" />
          </div>
          {intelligence && intelligence.limitedStock.length > 0 ? (
            <div className="space-y-3">
              {intelligence.limitedStock.map((item) => (
                <div
                  key={item.product.id}
                  className="flex items-center justify-between gap-4 py-2.5 border-b border-slate-100 last:border-b-0"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectProduct(item.product.id)}
                      className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left truncate block max-w-full"
                    >
                      {item.product.name}
                    </button>
                    <p className="text-xs text-amber-800 inline-flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      {item.limitedStockReason}
                    </p>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-slate-900">
                      {item.totalStockUnits !== null ? `${item.totalStockUnits} units` : `${item.sellerCount} seller`}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Checked {formatDateShort(item.lastCheckedAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">All tracked products currently have healthy multi-seller inventory.</p>
          )}
        </section>
      </div>

      {/* Falling vs Rising Price Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-slate-200 bg-white rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">Falling Price Trends</h3>
            <TrendingDown className="w-4 h-4 text-emerald-700" />
          </div>
          {intelligence && intelligence.fallingPrices.length > 0 ? (
            <div className="space-y-3">
              {intelligence.fallingPrices.map((item) => (
                <div
                  key={item.product.id}
                  className="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(item.product.id)}
                      className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left"
                    >
                      {item.product.name}
                    </button>
                    <p className="text-xs text-slate-500 tabular-nums">
                      First seen {formatDateShort(item.firstSeenAt)} · Checked {formatDateShort(item.lastCheckedAt)}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-sm font-semibold text-emerald-700">
                      {item.priceChangePercent}%
                    </span>
                    <div className="text-xs text-slate-600">
                      {item.cheapestVerifiedPrice !== null
                        ? formatMoney(item.cheapestVerifiedPrice, selectedCurrency, currencies)
                        : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No price decreases recorded in the current history window.</p>
          )}
        </div>

        <div className="border border-slate-200 bg-white rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">Rising Price Trends</h3>
            <TrendingUp className="w-4 h-4 text-red-700" />
          </div>
          {intelligence && intelligence.risingPrices.length > 0 ? (
            <div className="space-y-3">
              {intelligence.risingPrices.map((item) => (
                <div
                  key={item.product.id}
                  className="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(item.product.id)}
                      className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left"
                    >
                      {item.product.name}
                    </button>
                    <p className="text-xs text-slate-500 tabular-nums">
                      First seen {formatDateShort(item.firstSeenAt)} · Checked {formatDateShort(item.lastCheckedAt)}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-sm font-semibold text-red-700">
                      +{item.priceChangePercent}%
                    </span>
                    <div className="text-xs text-slate-600">
                      {item.cheapestVerifiedPrice !== null
                        ? formatMoney(item.cheapestVerifiedPrice, selectedCurrency, currencies)
                        : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No price increases recorded in the current history window.</p>
          )}
        </div>
      </div>

      {/* Category Distribution & Most Searched Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5">
          <CategoryDistributionChart data={data.categoryDistribution} />
        </div>

        <div className="lg:col-span-7 border border-slate-200 bg-white rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Most Searched Products (Observed Demand)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Product</th>
                  <th className="py-2 px-3 font-medium text-right">Searches</th>
                  <th className="py-2 px-3 font-medium text-right">Sellers</th>
                  <th className="py-2 pl-3 font-medium text-right">Lowest ({selectedCurrency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {data.mostSearched.map((row) => (
                  <tr key={row.product.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(row.product.id)}
                        className="font-medium text-slate-900 hover:text-emerald-700 text-left"
                      >
                        {row.product.name}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-700">
                      {row.product.searchCount}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-700">
                      {row.sellerCount}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums font-medium text-slate-900">
                      {row.analytics.cheapestPrice !== null
                        ? formatMoney(row.analytics.cheapestPrice, selectedCurrency, currencies)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
