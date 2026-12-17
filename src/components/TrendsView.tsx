import { useEffect, useState } from 'react';
import { Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  PriceAnalyticsSummary,
  Product,
} from '../../shared/types.ts';
import { formatMoney, getCountryName } from '../utils/format.ts';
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
  const [loading, setLoading] = useState(true);
  const [brief, setBrief] = useState<MarketBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ currency: selectedCurrency });
    if (selectedCountry) params.set('country', selectedCountry);
    fetch(`/api/trends?${params.toString()}`)
      .then((r) => r.json())
      .then((json) => setData(json as TrendsPayload))
      .finally(() => setLoading(false));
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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-24 bg-slate-200 rounded-xl" />)}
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
            Market Trends & Product Research — {activeMarketLabel}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Real-time intelligence in {selectedCurrency} computed from marketplace listings available in {activeMarketLabel}, historical price snapshots, and search demand signals.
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Observed Searches</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {data.totals.totalSearches.toLocaleString()}
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Tracked Products</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.totals.products}</p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Active Seller Offers</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.totals.listings}</p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Observed Price Drops</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {data.decreasingPrices.length}
          </p>
        </div>
      </div>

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

      {/* Decreasing Prices & Seller Competition */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-slate-200 bg-white rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">Products with Decreasing Prices</h3>
            <TrendingDown className="w-4 h-4 text-emerald-700" />
          </div>
          {data.decreasingPrices.length === 0 ? (
            <p className="text-sm text-slate-500">No price decreases recorded in the current history window.</p>
          ) : (
            <div className="space-y-3">
              {data.decreasingPrices.map((row) => (
                <div key={row.product.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0">
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(row.product.id)}
                      className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left"
                    >
                      {row.product.name}
                    </button>
                    <p className="text-xs text-slate-500">{row.sellerCount} competing sellers</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-sm font-semibold text-emerald-700">{row.priceChangePercent}%</span>
                    <div className="text-xs text-slate-600">
                      {row.analytics.cheapestPrice !== null
                        ? formatMoney(row.analytics.cheapestPrice, selectedCurrency, currencies)
                        : '—'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border border-slate-200 bg-white rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">Competition & Limited-Supply Niches</h3>
            <TrendingUp className="w-4 h-4 text-slate-600" />
          </div>
          <div className="space-y-3">
            {data.highCompetition.slice(0, 3).map((row) => (
              <div key={row.product.id} className="flex items-center justify-between py-2 border-b border-slate-100">
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectProduct(row.product.id)}
                    className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left"
                  >
                    {row.product.name}
                  </button>
                  <p className="text-xs text-slate-500">High Seller Competition</p>
                </div>
                <span className="text-xs font-medium text-slate-800 tabular-nums">
                  {row.sellerCount} sellers · {row.analytics.priceSpreadPercent}% spread
                </span>
              </div>
            ))}
            {data.limitedAvailability.slice(0, 3).map((row) => (
              <div key={row.product.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0">
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectProduct(row.product.id)}
                    className="text-sm font-medium text-slate-900 hover:text-emerald-700 text-left"
                  >
                    {row.product.name}
                  </button>
                  <p className="text-xs text-amber-700">Limited Seller Availability</p>
                </div>
                <span className="text-xs font-medium text-slate-700 tabular-nums">
                  1 seller indexed
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
