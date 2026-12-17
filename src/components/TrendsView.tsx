import { useEffect, useState } from 'react';
import {
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  MarketIntelligenceDashboardPayload,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney, getCountryName } from '../utils/format.ts';
import {
  AvailabilityBreakdownChart,
  DataQualityLabel,
  DemandTimelineChart,
  HorizontalMetricBarChart,
} from './Charts.tsx';
import { BusinessReportsPanel } from './BusinessReportsPanel.tsx';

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

type IntelTab = 'dashboard' | 'reports' | 'plans';
type DatePreset = '7d' | '30d' | '90d' | 'all' | 'custom';

function computePresetRange(preset: DatePreset): { dateFrom: string; dateTo: string } {
  if (preset === 'all' || preset === 'custom') return { dateFrom: '', dateTo: '' };
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const now = new Date();
  const from = new Date(now.getTime() - days * 86400_000);
  return {
    dateFrom: from.toISOString().slice(0, 10),
    dateTo: now.toISOString().slice(0, 10),
  };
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
  const [activeTab, setActiveTab] = useState<IntelTab>('dashboard');
  const [countryFilter, setCountryFilter] = useState<CountryCode | 'ALL'>(
    selectedCountry ? selectedCountry : 'ALL',
  );
  const [datePreset, setDatePreset] = useState<DatePreset>('30d');
  const [dateFrom, setDateFrom] = useState<string>(() => computePresetRange('30d').dateFrom);
  const [dateTo, setDateTo] = useState<string>(() => computePresetRange('30d').dateTo);
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  const [dashboard, setDashboard] = useState<MarketIntelligenceDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [brief, setBrief] = useState<MarketBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  useEffect(() => {
    setCountryFilter(selectedCountry ? selectedCountry : 'ALL');
  }, [selectedCountry]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFetchError(null);
    const params = new URLSearchParams({
      country: countryFilter,
      currency: selectedCurrency,
      verifiedOnly: String(verifiedOnly),
    });
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);

    fetch(`/api/intelligence/dashboard?${params.toString()}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || 'Unable to load market intelligence.');
        return json as MarketIntelligenceDashboardPayload;
      })
      .then((payload) => {
        if (active) setDashboard(payload);
      })
      .catch((err) => {
        if (active) setFetchError(err instanceof Error ? err.message : 'Unable to load intelligence dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [countryFilter, selectedCurrency, dateFrom, dateTo, verifiedOnly]);

  function selectDatePreset(preset: DatePreset) {
    setDatePreset(preset);
    if (preset !== 'custom') {
      const range = computePresetRange(preset);
      setDateFrom(range.dateFrom);
      setDateTo(range.dateTo);
    }
  }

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
        body: JSON.stringify({ country: countryFilter === 'ALL' ? 'RW' : countryFilter }),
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

  const activeMarketLabel =
    countryFilter === 'ALL' ? 'All East & Central Africa' : getCountryName(countryFilter, countries);

  return (
    <div className="space-y-6">
      {/* Header + Sub-Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            East African Retail Market Intelligence — {activeMarketLabel}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Timestamped price dispersion, supply shortages, cross-border gaps, search demand, and downloadable executive reports in {selectedCurrency}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              { id: 'dashboard', label: '10-Pillar Dashboard' },
              { id: 'reports', label: 'Business Reports & CSV' },
              { id: 'plans', label: 'BI Subscriptions' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleGenerateBrief}
            disabled={briefLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {briefLoading ? 'Analyzing...' : 'AI Market Brief'}
          </button>
        </div>
      </div>

      {/* Shared Country, Date Window & Data Quality Controls */}
      <div className="border border-slate-200 bg-white rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="intel-country" className="text-xs font-medium text-slate-600">
              Country
            </label>
            <select
              id="intel-country"
              value={countryFilter}
              onChange={(e) => setCountryFilter((e.target.value || 'ALL') as CountryCode | 'ALL')}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
            >
              <option value="ALL">All Markets (EAC + DRC)</option>
              {countries
                .filter((c) => c.isEnabled)
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {(['7d', '30d', '90d', 'all'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => selectDatePreset(preset)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  datePreset === preset
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {preset === 'all' ? 'All Time' : preset.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              aria-label="Date from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDatePreset('custom');
                setDateFrom(e.target.value);
              }}
              className="px-2 py-1 border border-slate-300 rounded-lg text-xs text-slate-800 bg-white"
            />
            <span className="text-slate-400">to</span>
            <input
              aria-label="Date to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDatePreset('custom');
                setDateTo(e.target.value);
              }}
              className="px-2 py-1 border border-slate-300 rounded-lg text-xs text-slate-800 bg-white"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer ml-1">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => setVerifiedOnly(e.target.checked)}
            />
            <span>Verified sellers &amp; feeds only</span>
          </label>
        </div>

        {/* Strict Data Quality Transparency Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
          <span className="font-semibold text-slate-700">Data Quality Standards:</span>
          <span className="text-emerald-700 font-semibold">Verified</span>
          <span className="text-slate-300">·</span>
          <span className="text-amber-700 font-semibold">Estimated (FX / Import)</span>
          <span className="text-slate-300">·</span>
          <span className="text-slate-500 font-semibold">Insufficient Data</span>
          <span className="text-slate-300">·</span>
          <span className="text-orange-700 font-semibold">Stale (&gt;7d)</span>
        </div>
      </div>

      {briefError ? (
        <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-xs rounded-xl">
          {briefError}
        </div>
      ) : null}

      {brief ? (
        <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">Executive Market Brief</h2>
            <span className="text-xs text-slate-500">
              Engine: {brief.aiMode === 'gemini' ? 'Gemini AI' : 'Deterministic Analytics'}
            </span>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">{brief.summary}</p>
          <ul className="space-y-1 text-xs text-slate-700 list-disc pl-5">
            {brief.opportunities.map((opp, idx) => (
              <li key={idx}>{opp}</li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-500">{brief.pricingNote}</p>
        </div>
      ) : null}

      {activeTab !== 'dashboard' ? (
        <BusinessReportsPanel
          authToken={authToken}
          countryFilter={countryFilter}
          currency={selectedCurrency}
          currencies={currencies}
          dateFrom={dateFrom}
          dateTo={dateTo}
          verifiedOnly={verifiedOnly}
          initialSubTab={activeTab === 'plans' ? 'plans' : 'reports'}
          onRequireAuth={onRequireAuth}
        />
      ) : loading ? (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-24 bg-slate-200 rounded-xl" />
            ))}
          </div>
          <div className="h-72 bg-slate-200 rounded-xl" />
        </div>
      ) : fetchError || !dashboard ? (
        <div className="p-5 border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl">
          {fetchError ?? 'Unable to load market intelligence.'}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Executive KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 tabular-nums">
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Tracked Products</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{dashboard.summary.trackedProducts}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{dashboard.summary.activeCountriesCount} active countries</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Verified Listings</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">{dashboard.summary.verifiedListings}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">of {dashboard.summary.activeListings} approved</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Estimated / Demo</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">{dashboard.summary.estimatedOrDemoListings}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{dashboard.summary.staleListings} stale (&gt;7d)</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Searches in Window</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{dashboard.summary.searchEventsInWindow}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">timestamped queries</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Price Snapshots</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{dashboard.summary.priceObservationsInWindow}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {dashboard.fastRisingPrices.length} rising · {dashboard.fallingPrices.length} falling
              </p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Quality Audit</p>
              <p className="text-xs font-semibold text-slate-800 mt-2 leading-5">
                <span className="text-emerald-700">{dashboard.dataQualityBreakdown.verifiedCount} ver</span>
                {' · '}
                <span className="text-amber-700">{dashboard.dataQualityBreakdown.estimatedCount} est</span>
                <br />
                <span className="text-slate-500">{dashboard.dataQualityBreakdown.insufficientDataCount} insuf</span>
                {' · '}
                <span className="text-orange-700">{dashboard.dataQualityBreakdown.staleCount} stale</span>
              </p>
            </div>
          </div>

          {/* Pillar 1: Popular Products by Country */}
          <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">1. Popular Products by Country</h2>
                <p className="text-xs text-slate-500">
                  Ranked per country from buyer search counts, listing clicks, and verified offer depth.
                </p>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {dashboard.popularByCountry.length} country-product observations
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Country</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4 text-right">Offers (Verified)</th>
                    <th className="py-3 px-4 text-right">Search Interest</th>
                    <th className="py-3 px-4 text-right">Lowest ({selectedCurrency})</th>
                    <th className="py-3 px-4 text-right">Avg ({selectedCurrency})</th>
                    <th className="py-3 px-4">Data Quality</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                  {dashboard.popularByCountry.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-4 text-center text-slate-500">
                        Insufficient country-level observations for current filter settings.
                      </td>
                    </tr>
                  ) : (
                    dashboard.popularByCountry.map((row) => (
                      <tr key={`${row.countryCode}-${row.productId}`} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-semibold text-slate-800">
                          {row.countryName} ({row.countryCode})
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => onSelectProduct(row.productId)}
                            className="font-medium text-slate-900 hover:text-emerald-700 text-left"
                          >
                            {row.productName}
                          </button>
                          <div className="text-[11px] text-slate-500">{row.brand} · {row.categoryName}</div>
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700">
                          {row.offerCount} ({row.verifiedOfferCount} ver.)
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-slate-900">
                          {row.searchInterest}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-emerald-700">
                          {row.lowestPrice !== null ? formatMoney(row.lowestPrice, selectedCurrency, currencies) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-800">
                          {row.averagePrice !== null ? formatMoney(row.averagePrice, selectedCurrency, currencies) : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <DataQualityLabel meta={row.dataQuality} compact />
                          <div className="text-[11px] text-slate-400">{formatDateShort(row.lastObservedAt)}</div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Pillars 2 & 9: Most Searched Categories + Brand Popularity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">2. Most Searched Categories</h2>
                <p className="text-xs text-slate-500">
                  Timestamped search log matches in selected window alongside cumulative catalog interest.
                </p>
              </div>
              <HorizontalMetricBarChart
                items={dashboard.mostSearchedCategories.map((c) => ({
                  label: c.categoryName,
                  value: c.matchedSearchEvents > 0 ? c.matchedSearchEvents : c.cumulativeProductSearches,
                  formattedValue: `${c.matchedSearchEvents} window searches`,
                  subLabel: `${c.verifiedListings}/${c.activeListings} verified (${c.dataQuality.status === 'insufficient_data' ? 'Insuf. window logs' : c.dataQuality.status})`,
                }))}
              />
            </section>

            <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">9. Brand Popularity</h2>
                <p className="text-xs text-slate-500">
                  Buyer search demand, multi-country availability, and average observed price by brand.
                </p>
              </div>
              <div className="divide-y divide-slate-100 text-xs tabular-nums">
                {dashboard.brandPopularity.length === 0 ? (
                  <p className="text-slate-500 py-4">No brand observations under active filters.</p>
                ) : (
                  dashboard.brandPopularity.map((b) => (
                    <div key={b.brand} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{b.brand}</p>
                        <p className="text-[11px] text-slate-500">
                          {b.productCount} SKU · {b.verifiedListingCount}/{b.listingCount} verified · {b.countryCount} country
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-medium text-slate-900">
                          {b.searchInterest} interest · {b.averagePrice !== null ? formatMoney(b.averagePrice, selectedCurrency, currencies) : '—'}
                        </p>
                        <DataQualityLabel meta={b.dataQuality} compact />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Pillars 3 & 4: Fast-Rising & Falling Product Prices */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">3. Fast-Rising Product Prices</h2>
                  <p className="text-xs text-slate-500">
                    Computed strictly from offers with 2+ timestamped price snapshots in window.
                  </p>
                </div>
                <TrendingUp className="w-4 h-4 text-red-700 shrink-0" />
              </div>
              {dashboard.fastRisingPrices.length === 0 ? (
                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-600">
                  <strong>Insufficient Data:</strong> No offers recorded a verified price increase across 2+ timestamps in this date range.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {dashboard.fastRisingPrices.map((row) => (
                    <div key={`${row.listingId}-${row.latestRecordedAt}`} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(row.productId)}
                          className="font-medium text-slate-900 hover:text-emerald-700 text-left block truncate"
                        >
                          {row.productName}
                        </button>
                        <p className="text-[11px] text-slate-500">
                          {row.sellerName} ({row.countryCode}) · {row.snapshotCount} snapshots · {formatDateShort(row.previousRecordedAt)} → {formatDateShort(row.latestRecordedAt)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-red-700">+{row.changePercent}%</div>
                        <div className="text-slate-700">
                          {formatMoney(row.previousPriceDisplay, selectedCurrency, currencies)} → {formatMoney(row.currentPriceDisplay, selectedCurrency, currencies)}
                        </div>
                        <DataQualityLabel meta={row.dataQuality} compact />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">4. Falling Product Prices</h2>
                  <p className="text-xs text-slate-500">
                    Verified price drops derived from timestamped snapshots within the selected window.
                  </p>
                </div>
                <TrendingDown className="w-4 h-4 text-emerald-700 shrink-0" />
              </div>
              {dashboard.fallingPrices.length === 0 ? (
                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-600">
                  <strong>Insufficient Data:</strong> Fewer than 2 snapshots with a price reduction in this date range. Try expanding to 30D or All Time.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {dashboard.fallingPrices.slice(0, 8).map((row) => (
                    <div key={`${row.listingId}-${row.latestRecordedAt}`} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(row.productId)}
                          className="font-medium text-slate-900 hover:text-emerald-700 text-left block truncate"
                        >
                          {row.productName}
                        </button>
                        <p className="text-[11px] text-slate-500">
                          {row.sellerName} ({row.countryCode}) · {row.snapshotCount} snapshots · {formatDateShort(row.previousRecordedAt)} → {formatDateShort(row.latestRecordedAt)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-emerald-700">{row.changePercent}%</div>
                        <div className="text-slate-700">
                          {formatMoney(row.previousPriceDisplay, selectedCurrency, currencies)} → {formatMoney(row.currentPriceDisplay, selectedCurrency, currencies)}
                        </div>
                        <DataQualityLabel meta={row.dataQuality} compact />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Pillar 5: Product Availability */}
          <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">5. Product Availability &amp; Supply Health</h2>
                <p className="text-xs text-slate-500">
                  Real-time stock posture ({dashboard.productAvailability.inStockRatePercent}% in-stock rate, {dashboard.productAvailability.verifiedCoveragePercent}% verified coverage) and observed stock transitions.
                </p>
              </div>
              <DataQualityLabel meta={dashboard.productAvailability.dataQuality} />
            </div>

            <AvailabilityBreakdownChart overview={dashboard.productAvailability} />

            {dashboard.productAvailability.recentStockTransitions.length > 0 ? (
              <div className="pt-2 border-t border-slate-100">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Timestamped Stock Transitions in Window
                </h3>
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {dashboard.productAvailability.recentStockTransitions.slice(0, 6).map((tr) => (
                    <div key={tr.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => onSelectProduct(tr.productId)}
                          className="font-medium text-slate-900 hover:text-emerald-700"
                        >
                          {tr.productName}
                        </button>
                        <span className="text-slate-500 ml-2">
                          {tr.sellerName} ({tr.countryCode})
                        </span>
                      </div>
                      <div className="text-amber-800 font-medium">
                        {tr.fromStatus.replace(/_/g, ' ')} → {tr.toStatus.replace(/_/g, ' ')}{' '}
                        <span className="text-slate-400 font-normal">· {formatDateShort(tr.recordedAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          {/* Pillar 6: Seller Competition */}
          <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">6. Seller Competition Matrix</h2>
                <p className="text-xs text-slate-500">
                  Distinct sellers competing per canonical SKU, verified seller share, price spread, and market concentration.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4 text-right">Sellers (Verified)</th>
                    <th className="py-3 px-4 text-right">Countries</th>
                    <th className="py-3 px-4 text-right">Low – High ({selectedCurrency})</th>
                    <th className="py-3 px-4 text-right">Spread</th>
                    <th className="py-3 px-4">Competition</th>
                    <th className="py-3 px-4">Data Quality</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                  {dashboard.sellerCompetition.map((c) => (
                    <tr key={c.productId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(c.productId)}
                          className="font-medium text-slate-900 hover:text-emerald-700 text-left"
                        >
                          {c.productName}
                        </button>
                        <div className="text-[11px] text-slate-500">{c.categoryName}</div>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {c.distinctSellerCount} ({c.verifiedSellerCount} ver.)
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">{c.countryCount}</td>
                      <td className="py-3 px-4 text-right text-slate-800">
                        {c.lowestPrice !== null && c.highestPrice !== null
                          ? `${formatMoney(c.lowestPrice, selectedCurrency, currencies)} – ${formatMoney(c.highestPrice, selectedCurrency, currencies)}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-slate-900">{c.priceSpreadPercent}%</td>
                      <td className="py-3 px-4 font-semibold uppercase tracking-wide text-[11px] text-slate-700">
                        {c.competitionIntensity.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={c.dataQuality} compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Pillar 7: Cross-Country Price Differences */}
          <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">7. Cross-Country Price Differences ({selectedCurrency})</h2>
                <p className="text-xs text-slate-500">
                  Lowest observed in-stock price across East &amp; Central African markets, normalized via active FX rates (marked Estimated for FX translation).
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Product</th>
                    {countries
                      .filter((c) => c.isEnabled)
                      .map((c) => (
                        <th key={c.code} className="py-3 px-3 text-right">
                          {c.code}
                        </th>
                      ))}
                    <th className="py-3 px-4 text-right">Cross-Border Gap</th>
                    <th className="py-3 px-4">Quality</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                  {dashboard.crossCountryPriceDifferences.map((row) => (
                    <tr key={row.productId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(row.productId)}
                          className="font-medium text-slate-900 hover:text-emerald-700 text-left"
                        >
                          {row.productName}
                        </button>
                      </td>
                      {row.byCountry.map((cell) => (
                        <td
                          key={cell.countryCode}
                          className={`py-3 px-3 text-right ${
                            row.cheapestCountryCode === cell.countryCode && cell.cheapestPrice !== null
                              ? 'font-bold text-emerald-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {cell.cheapestPrice !== null ? formatMoney(cell.cheapestPrice, selectedCurrency, currencies) : '—'}
                        </td>
                      ))}
                      <td className="py-3 px-4 text-right font-semibold text-slate-900">
                        {row.crossBorderGapPercent !== null ? `${row.crossBorderGapPercent}%` : '1 market only'}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={row.dataQuality} compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Pillar 8: Imported Product Trends */}
          <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">8. Imported Product Trends &amp; Landed-Cost Signals</h2>
                <p className="text-xs text-slate-500">
                  Cross-border and international supply items compared against destination local verified prices (Estimated — includes duty/VAT assumptions).
                </p>
              </div>
            </div>
            {dashboard.importedProductTrends.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                No import catalog trends under active filter settings (disable “Verified sellers &amp; feeds only” to include international freight estimates).
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Import Item</th>
                      <th className="py-3 px-4">Destination</th>
                      <th className="py-3 px-4 text-right">Origin ({selectedCurrency})</th>
                      <th className="py-3 px-4 text-right">Est. Landed</th>
                      <th className="py-3 px-4 text-right">Local Verified Avg</th>
                      <th className="py-3 px-4 text-right">Est. Gap</th>
                      <th className="py-3 px-4">Quality</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                    {dashboard.importedProductTrends.map((imp) => (
                      <tr key={`${imp.sourceKind}-${imp.id}`} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{imp.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {imp.supplierOrSeller} · {imp.deliveryDaysLabel}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">{imp.destinationCountry}</td>
                        <td className="py-3 px-4 text-right text-slate-700">
                          {formatMoney(imp.originPriceConverted, selectedCurrency, currencies)}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900">
                          {imp.landedCostConverted !== null
                            ? formatMoney(imp.landedCostConverted, selectedCurrency, currencies)
                            : 'Shipping unverified'}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700">
                          {imp.localVerifiedAvgPrice !== null
                            ? formatMoney(imp.localVerifiedAvgPrice, selectedCurrency, currencies)
                            : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold">
                          {imp.priceAdvantagePercent === null ? (
                            '—'
                          ) : (
                            <span className={imp.priceAdvantagePercent > 0 ? 'text-emerald-700' : 'text-red-700'}>
                              {imp.priceAdvantagePercent > 0 ? `-${imp.priceAdvantagePercent}% vs local` : `+${Math.abs(imp.priceAdvantagePercent)}%`}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <DataQualityLabel meta={imp.dataQuality} compact />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Pillar 10: Demand Trends */}
          <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">10. Demand Trends &amp; Buyer Search Velocity</h2>
                <p className="text-xs text-slate-500">
                  {dashboard.demandTrends.totalSearchLogsInWindow} recorded search events ({dashboard.demandTrends.zeroResultSearchesInWindow} zero-result queries) in selected window.
                </p>
              </div>
              <DataQualityLabel meta={dashboard.demandTrends.dataQuality} />
            </div>

            <DemandTimelineChart series={dashboard.demandTrends.timeSeries} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-slate-100">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                  Recorded Search Queries in Window
                </h3>
                {dashboard.demandTrends.topSearchQueries.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Insufficient Data: No search logs recorded inside this date/country filter.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs tabular-nums">
                    {dashboard.demandTrends.topSearchQueries.map((q) => (
                      <div key={`${q.queryText}-${q.countryCode}`} className="py-2 flex items-center justify-between gap-3">
                        <span className="font-medium text-slate-900">“{q.queryText}”</span>
                        <span className="text-slate-600">
                          {q.searchCount} search(es) · avg {q.avgResultsCount} results · {formatDateShort(q.lastSearchedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                  Highest-Demand Tracked Products
                </h3>
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {dashboard.demandTrends.topDemandProducts.slice(0, 6).map((p) => (
                    <div key={p.productId} className="py-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(p.productId)}
                        className="font-medium text-slate-900 hover:text-emerald-700 text-left truncate"
                      >
                        {p.productName}
                      </button>
                      <div className="text-right shrink-0 text-slate-600">
                        <span>{p.searchCount} searches · {p.listingClicks} clicks</span>
                        <span className="ml-2">
                          <DataQualityLabel meta={p.dataQuality} compact />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
