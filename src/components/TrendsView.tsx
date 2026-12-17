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
import { getViewsCopy, type StorefrontLanguage } from '../utils/i18n.ts';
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
  language?: StorefrontLanguage;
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
  language = 'en',
  countries,
  currencies,
  authToken,
  onSelectProduct,
  onRequireAuth,
}: TrendsViewProps) {
  const vc = getViewsCopy(language);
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
    countryFilter === 'ALL' ? vc.acrossEastCentralAfrica : getCountryName(countryFilter, countries, language);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            {vc.trendsPageTitlePrefix} — {activeMarketLabel}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            {vc.trendsPageDescPrefix} {selectedCurrency}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              { id: 'dashboard', label: vc.tab10Pillar },
              { id: 'reports', label: vc.tabBusinessReports },
              { id: 'plans', label: vc.tabBiSubscriptions },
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
            {briefLoading ? vc.analyzingBtn : vc.aiMarketBriefBtn}
          </button>
        </div>
      </div>

      <div className="border border-slate-200 bg-white rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="intel-country" className="text-xs font-medium text-slate-600">
              {vc.countryLabel}
            </label>
            <select
              id="intel-country"
              value={countryFilter}
              onChange={(e) => setCountryFilter((e.target.value || 'ALL') as CountryCode | 'ALL')}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
            >
              <option value="ALL">{vc.allMarketsEacDrc}</option>
              {countries
                .filter((c) => c.isEnabled)
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {getCountryName(c.code, countries, language)} ({c.code})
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
                {preset === 'all' ? vc.allTimePreset : preset.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              aria-label={vc.dateFromAria}
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDatePreset('custom');
                setDateFrom(e.target.value);
              }}
              className="px-2 py-1 border border-slate-300 rounded-lg text-xs text-slate-800 bg-white"
            />
            <span className="text-slate-400">{vc.toConnector}</span>
            <input
              aria-label={vc.dateToAria}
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
            <span>{vc.verifiedSellersFeedsOnly}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
          <span className="font-semibold text-slate-700">{vc.dataQualityStandardsLabel}</span>
          <span className="text-emerald-700 font-semibold">{vc.dqVerified}</span>
          <span className="text-slate-300">·</span>
          <span className="text-amber-700 font-semibold">{vc.estimatedFxImportLabel}</span>
          <span className="text-slate-300">·</span>
          <span className="text-slate-500 font-semibold">{vc.insufficientDataLabel}</span>
          <span className="text-slate-300">·</span>
          <span className="text-orange-700 font-semibold">{vc.staleOver7dLabel}</span>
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
            <h2 className="text-sm font-semibold text-slate-900">{vc.executiveMarketBriefTitle}</h2>
            <span className="text-xs text-slate-500">
              {vc.engineLabel} {brief.aiMode === 'gemini' ? vc.geminiAiEngine : vc.deterministicEngine}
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
          language={language}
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
          {fetchError ?? vc.unableLoadExecReports}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Executive KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 tabular-nums">
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.kpiTrackedProducts}</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{dashboard.summary.trackedProducts}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {dashboard.summary.activeCountriesCount} {vc.kpiActiveCountriesSuffix}
              </p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.kpiVerifiedListings}</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">{dashboard.summary.verifiedListings}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {vc.kpiOfApprovedPrefix} {dashboard.summary.activeListings} {vc.kpiOfApprovedSuffix}
              </p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.kpiEstimatedDemo}</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">{dashboard.summary.estimatedOrDemoListings}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {dashboard.summary.staleListings} {vc.kpiStale7dSuffix}
              </p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.kpiSearchesWindow}</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{dashboard.summary.searchEventsInWindow}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{vc.kpiTimestampedQueries}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.kpiPriceSnapshots}</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{dashboard.summary.priceObservationsInWindow}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {dashboard.fastRisingPrices.length} {vc.kpiRisingWord} · {dashboard.fallingPrices.length} {vc.kpiFallingWord}
              </p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.kpiQualityAudit}</p>
              <p className="text-xs font-semibold text-slate-800 mt-2 leading-5">
                <span className="text-emerald-700">{dashboard.dataQualityBreakdown.verifiedCount} {vc.dqVerified.toLowerCase()}</span>
                {' · '}
                <span className="text-amber-700">{dashboard.dataQualityBreakdown.estimatedCount} {vc.dqEstimated.toLowerCase()}</span>
                <br />
                <span className="text-slate-500">{dashboard.dataQualityBreakdown.insufficientDataCount} {vc.dqInsufficient.toLowerCase()}</span>
                {' · '}
                <span className="text-orange-700">{dashboard.dataQualityBreakdown.staleCount} {vc.dqStale.toLowerCase()}</span>
              </p>
            </div>
          </div>

          {/* Pillar 1: Popular Products by Country */}
          <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar1Title}</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar1Desc}
                </p>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {dashboard.popularByCountry.length} {vc.observationsSuffix}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{vc.countryLabel}</th>
                    <th className="py-3 px-4">{vc.productCol}</th>
                    <th className="py-3 px-4 text-right">{vc.offersVerifiedCol}</th>
                    <th className="py-3 px-4 text-right">{vc.searchInterestCol}</th>
                    <th className="py-3 px-4 text-right">{vc.lowestPrefixCol} ({selectedCurrency})</th>
                    <th className="py-3 px-4 text-right">{vc.avgPrefixCol} ({selectedCurrency})</th>
                    <th className="py-3 px-4">{vc.dataQualityCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                  {dashboard.popularByCountry.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-4 text-center text-slate-500">
                        {vc.insufficientCountryObs}
                      </td>
                    </tr>
                  ) : (
                    dashboard.popularByCountry.map((row) => (
                      <tr key={`${row.countryCode}-${row.productId}`} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-semibold text-slate-800">
                          {getCountryName(row.countryCode, countries, language)} ({row.countryCode})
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
                          {row.offerCount} ({row.verifiedOfferCount} {vc.verifiedShort.toLowerCase()})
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
                          <DataQualityLabel meta={row.dataQuality} compact language={language} />
                          <div className="text-[11px] text-slate-400">{formatDateShort(row.lastObservedAt, language)}</div>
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
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar2Title}</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar2Desc}
                </p>
              </div>
              <HorizontalMetricBarChart
                language={language}
                items={dashboard.mostSearchedCategories.map((c) => ({
                  label: c.categoryName,
                  value: c.matchedSearchEvents > 0 ? c.matchedSearchEvents : c.cumulativeProductSearches,
                  formattedValue: `${c.matchedSearchEvents} ${vc.windowSearchesSuffix}`,
                  subLabel: `${c.verifiedListings}/${c.activeListings} ${vc.dqVerified.toLowerCase()} (${
                    c.dataQuality.status === 'insufficient_data'
                      ? vc.insufWindowLogs
                      : c.dataQuality.status === 'verified'
                        ? vc.dqVerified
                        : c.dataQuality.status === 'estimated'
                          ? vc.dqEstimated
                          : vc.dqStale
                  })`,
                }))}
              />
            </section>

            <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar9Title}</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar9Desc}
                </p>
              </div>
              <div className="divide-y divide-slate-100 text-xs tabular-nums">
                {dashboard.brandPopularity.length === 0 ? (
                  <p className="text-slate-500 py-4">{vc.noBrandObservations}</p>
                ) : (
                  dashboard.brandPopularity.map((b) => (
                    <div key={b.brand} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{b.brand}</p>
                        <p className="text-[11px] text-slate-500">
                          {b.productCount} SKU · {b.verifiedListingCount}/{b.listingCount} {vc.dqVerified.toLowerCase()} · {b.countryCount} {vc.countryWord}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-medium text-slate-900">
                          {b.searchInterest} {vc.interestWord} · {b.averagePrice !== null ? formatMoney(b.averagePrice, selectedCurrency, currencies) : '—'}
                        </p>
                        <DataQualityLabel meta={b.dataQuality} compact language={language} />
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
                  <h2 className="text-base font-semibold text-slate-900">{vc.pillar3Title}</h2>
                  <p className="text-xs text-slate-500">
                    {vc.pillar3Desc}
                  </p>
                </div>
                <TrendingUp className="w-4 h-4 text-red-700 shrink-0" />
              </div>
              {dashboard.fastRisingPrices.length === 0 ? (
                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-600">
                  <strong>{vc.insufficientDataLabel}:</strong> {vc.pillar3Empty}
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
                          {row.sellerName} ({row.countryCode}) · {row.snapshotCount} {vc.snapshotsWord} · {formatDateShort(row.previousRecordedAt, language)} → {formatDateShort(row.latestRecordedAt, language)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-red-700">+{row.changePercent}%</div>
                        <div className="text-slate-700">
                          {formatMoney(row.previousPriceDisplay, selectedCurrency, currencies)} → {formatMoney(row.currentPriceDisplay, selectedCurrency, currencies)}
                        </div>
                        <DataQualityLabel meta={row.dataQuality} compact language={language} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{vc.pillar4Title}</h2>
                  <p className="text-xs text-slate-500">
                    {vc.pillar4Desc}
                  </p>
                </div>
                <TrendingDown className="w-4 h-4 text-emerald-700 shrink-0" />
              </div>
              {dashboard.fallingPrices.length === 0 ? (
                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-600">
                  <strong>{vc.insufficientDataLabel}:</strong> {vc.pillar4Empty}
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
                          {row.sellerName} ({row.countryCode}) · {row.snapshotCount} {vc.snapshotsWord} · {formatDateShort(row.previousRecordedAt, language)} → {formatDateShort(row.latestRecordedAt, language)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-emerald-700">{row.changePercent}%</div>
                        <div className="text-slate-700">
                          {formatMoney(row.previousPriceDisplay, selectedCurrency, currencies)} → {formatMoney(row.currentPriceDisplay, selectedCurrency, currencies)}
                        </div>
                        <DataQualityLabel meta={row.dataQuality} compact language={language} />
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
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar5Title}</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar5DescPrefix}{dashboard.productAvailability.inStockRatePercent}{vc.inStockRateSuffix} {dashboard.productAvailability.verifiedCoveragePercent}{vc.verifiedCoverageSuffix}
                </p>
              </div>
              <DataQualityLabel meta={dashboard.productAvailability.dataQuality} language={language} />
            </div>

            <AvailabilityBreakdownChart overview={dashboard.productAvailability} language={language} />

            {dashboard.productAvailability.recentStockTransitions.length > 0 ? (
              <div className="pt-2 border-t border-slate-100">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  {vc.stockTransitionsTitle}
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
                        <span className="text-slate-400 font-normal">· {formatDateShort(tr.recordedAt, language)}</span>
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
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar6Title}</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar6Desc}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{vc.productCol}</th>
                    <th className="py-3 px-4 text-right">{vc.sellersVerifiedCol}</th>
                    <th className="py-3 px-4 text-right">{vc.countriesCol}</th>
                    <th className="py-3 px-4 text-right">{vc.lowHighColPrefix} ({selectedCurrency})</th>
                    <th className="py-3 px-4 text-right">{vc.spreadCol}</th>
                    <th className="py-3 px-4">{vc.competitionCol}</th>
                    <th className="py-3 px-4">{vc.dataQualityCol}</th>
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
                        {c.distinctSellerCount} ({c.verifiedSellerCount} {vc.verifiedShort.toLowerCase()})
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
                        <DataQualityLabel meta={c.dataQuality} compact language={language} />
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
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar7TitlePrefix} ({selectedCurrency})</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar7Desc}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{vc.productCol}</th>
                    {countries
                      .filter((c) => c.isEnabled)
                      .map((c) => (
                        <th key={c.code} className="py-3 px-3 text-right">
                          {c.code}
                        </th>
                      ))}
                    <th className="py-3 px-4 text-right">{vc.crossBorderGapCol}</th>
                    <th className="py-3 px-4">{vc.qualityCol}</th>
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
                        {row.crossBorderGapPercent !== null ? `${row.crossBorderGapPercent}%` : vc.oneMarketOnly}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={row.dataQuality} compact language={language} />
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
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar8Title}</h2>
                <p className="text-xs text-slate-500">
                  {vc.pillar8Desc}
                </p>
              </div>
            </div>
            {dashboard.importedProductTrends.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                {vc.pillar8Empty}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">{vc.importItemCol}</th>
                      <th className="py-3 px-4">{vc.destinationCol}</th>
                      <th className="py-3 px-4 text-right">{vc.originColPrefix} ({selectedCurrency})</th>
                      <th className="py-3 px-4 text-right">{vc.estLandedCol}</th>
                      <th className="py-3 px-4 text-right">{vc.localVerifiedAvgCol}</th>
                      <th className="py-3 px-4 text-right">{vc.estGapCol}</th>
                      <th className="py-3 px-4">{vc.qualityCol}</th>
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
                        <td className="py-3 px-4 font-medium text-slate-700">
                          {getCountryName(imp.destinationCountry, countries, language)}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700">
                          {formatMoney(imp.originPriceConverted, selectedCurrency, currencies)}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900">
                          {imp.landedCostConverted !== null
                            ? formatMoney(imp.landedCostConverted, selectedCurrency, currencies)
                            : vc.shippingUnverified}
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
                              {imp.priceAdvantagePercent > 0
                                ? `-${imp.priceAdvantagePercent}% ${vc.vsLocalSuffix}`
                                : `+${Math.abs(imp.priceAdvantagePercent)}%`}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <DataQualityLabel meta={imp.dataQuality} compact language={language} />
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
                <h2 className="text-base font-semibold text-slate-900">{vc.pillar10Title}</h2>
                <p className="text-xs text-slate-500">
                  {dashboard.demandTrends.totalSearchLogsInWindow} {vc.pillar10DescPart1}
                  {dashboard.demandTrends.zeroResultSearchesInWindow} {vc.pillar10DescPart2}
                  {vc.pillar10DescPart3}
                </p>
              </div>
              <DataQualityLabel meta={dashboard.demandTrends.dataQuality} language={language} />
            </div>

            <DemandTimelineChart series={dashboard.demandTrends.timeSeries} language={language} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-slate-100">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                  {vc.recordedSearchQueriesTitle}
                </h3>
                {dashboard.demandTrends.topSearchQueries.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {vc.noSearchLogsInFilter}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs tabular-nums">
                    {dashboard.demandTrends.topSearchQueries.map((q) => (
                      <div key={`${q.queryText}-${q.countryCode}`} className="py-2 flex items-center justify-between gap-3">
                        <span className="font-medium text-slate-900">“{q.queryText}”</span>
                        <span className="text-slate-600">
                          {q.searchCount} {vc.searchesResultsSuffix} {q.avgResultsCount} · {formatDateShort(q.lastSearchedAt, language)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                  {vc.highestDemandProductsTitle}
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
                        <span>{p.searchCount} {vc.searchesLabel} · {p.listingClicks} {vc.clicksLabel}</span>
                        <span className="ml-2">
                          <DataQualityLabel meta={p.dataQuality} compact language={language} />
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
