import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type {
  BusinessIntelAccessStatus,
  BusinessIntelligencePlan,
  BusinessReportKey,
  BusinessReportsPayload,
  CountryCode,
  CurrencyCode,
  CurrencyInfo,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney } from '../utils/format.ts';
import { getViewsCopy, type StorefrontLanguage, type ViewsCopy } from '../utils/i18n.ts';
import {
  DataQualityLabel,
  HorizontalMetricBarChart,
  PriceBandSeriesChart,
} from './Charts.tsx';

interface BusinessReportsPanelProps {
  authToken: string | null;
  countryFilter: CountryCode | 'ALL';
  currency: CurrencyCode;
  currencies: CurrencyInfo[];
  language?: StorefrontLanguage;
  dateFrom: string;
  dateTo: string;
  verifiedOnly: boolean;
  initialSubTab?: 'reports' | 'plans';
  onRequireAuth: () => void;
}

function getReportTabs(vc: ViewsCopy): Array<{ id: BusinessReportKey; label: string; description: string }> {
  return [
    { id: 'price_distribution', label: vc.reportPriceDistLabel, description: vc.reportPriceDistDesc },
    { id: 'average_selling_prices', label: vc.reportAvgSellingLabel, description: vc.reportAvgSellingDesc },
    { id: 'country_comparisons', label: vc.reportCountryCompLabel, description: vc.reportCountryCompDesc },
    { id: 'seller_rankings', label: vc.reportSellerRankLabel, description: vc.reportSellerRankDesc },
    { id: 'category_performance', label: vc.reportCategoryPerfLabel, description: vc.reportCategoryPerfDesc },
    { id: 'import_price_opportunities', label: vc.reportImportOppLabel, description: vc.reportImportOppDesc },
    { id: 'product_shortages', label: vc.reportShortagesLabel, description: vc.reportShortagesDesc },
    { id: 'price_movement_over_time', label: vc.reportPriceMoveLabel, description: vc.reportPriceMoveDesc },
  ];
}

export function BusinessReportsPanel({
  authToken,
  countryFilter,
  currency,
  currencies,
  language = 'en',
  dateFrom,
  dateTo,
  verifiedOnly,
  initialSubTab = 'reports',
  onRequireAuth,
}: BusinessReportsPanelProps) {
  const vc = getViewsCopy(language);
  const reportTabs = getReportTabs(vc);
  const [activeReport, setActiveReport] = useState<BusinessReportKey>('price_distribution');
  const [plans, setPlans] = useState<BusinessIntelligencePlan[]>([]);
  const [access, setAccess] = useState<BusinessIntelAccessStatus | null>(null);
  const [reports, setReports] = useState<BusinessReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [submittingPlanId, setSubmittingPlanId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [paymentProvider, setPaymentProvider] = useState('MTN MoMo Rwanda');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPlansOnly, setShowPlansOnly] = useState(initialSubTab === 'plans');

  useEffect(() => {
    setShowPlansOnly(initialSubTab === 'plans');
  }, [initialSubTab]);

  const buildFilterQuery = useCallback(() => {
    const params = new URLSearchParams({
      country: countryFilter,
      currency,
      verifiedOnly: String(verifiedOnly),
    });
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    return params;
  }, [countryFilter, currency, dateFrom, dateTo, verifiedOnly]);

  const loadPlansAndReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;

      const plansResp = await fetch('/api/intelligence/plans', { headers });
      const plansJson = (await plansResp.json()) as {
        plans: BusinessIntelligencePlan[];
        access: BusinessIntelAccessStatus;
      };
      setPlans(plansJson.plans ?? []);
      setAccess(plansJson.access ?? null);

      if (authToken && plansJson.access?.hasAccess && !showPlansOnly) {
        const params = buildFilterQuery();
        const repResp = await fetch(`/api/intelligence/reports?${params.toString()}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (repResp.ok) {
          const repJson = (await repResp.json()) as {
            access: BusinessIntelAccessStatus;
            reports: BusinessReportsPayload;
          };
          setAccess(repJson.access);
          setReports(repJson.reports);
        } else {
          setReports(null);
        }
      } else {
        setReports(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load business intelligence reports.');
    } finally {
      setLoading(false);
    }
  }, [authToken, buildFilterQuery, showPlansOnly]);

  useEffect(() => {
    void loadPlansAndReports();
  }, [loadPlansAndReports]);

  async function handleSubscribe(planId: string) {
    if (!authToken) {
      onRequireAuth();
      return;
    }
    setSubmittingPlanId(planId);
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/intelligence/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          planId,
          organizationName: orgName,
          billingCycle,
          paymentProvider,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json.error || 'Subscription activation failed.');
      }
      setFeedback(`Activated "${json.access?.planName ?? 'Business Intelligence'}" access.`);
      setShowPlansOnly(false);
      await loadPlansAndReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate subscription.');
    } finally {
      setSubmittingPlanId(null);
    }
  }

  async function handleDownloadCsv(reportKey: BusinessReportKey) {
    if (!authToken) {
      onRequireAuth();
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const params = buildFilterQuery();
      params.set('report', reportKey);
      const resp = await fetch(`/api/intelligence/reports/export.csv?${params.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        throw new Error(errJson.error || 'CSV export failed.');
      }
      const blob = await resp.blob();
      const disposition = resp.headers.get('Content-Disposition') || '';
      const fileMatch = disposition.match(/filename="([^"]+)"/i);
      const filename = fileMatch?.[1] ?? `markethub_${reportKey}.csv`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setFeedback(`Downloaded ${filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV download failed.');
    } finally {
      setExporting(false);
    }
  }

  if (loading) {
    return <div className="h-72 bg-slate-200 rounded-xl animate-pulse" />;
  }

  // Subscription & Pricing Gate when viewing Plans or lacking paid BI access
  if (showPlansOnly || !authToken || !access?.hasAccess) {
    return (
      <div className="space-y-6">
        <div className="border border-slate-200 bg-white rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                <Lock className="w-3.5 h-3.5" />
                <span>{vc.biSubscriptionsBadge}</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">
                {vc.biGateHeadline}
              </h2>
              <p className="text-sm text-slate-600 max-w-3xl">
                {vc.biGateDesc}
              </p>
            </div>
            {access?.hasAccess ? (
              <button
                type="button"
                onClick={() => setShowPlansOnly(false)}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0"
              >
                {vc.openBusinessReportsBtn}
              </button>
            ) : null}
          </div>

          {!authToken ? (
            <div className="p-4 border border-slate-200 bg-slate-50 rounded-lg flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-700">
                {vc.biSignInGateDesc}
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
              >
                {vc.signInToContinueBtn}
              </button>
            </div>
          ) : null}

          {feedback ? (
            <div className="p-3 border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          ) : null}
          {error ? (
            <div className="p-3 border border-red-200 bg-red-50 text-red-700 text-xs font-medium rounded-lg">
              {error}
            </div>
          ) : null}

          {/* Organization Billing Preferences */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label htmlFor="bi-org-name" className="block text-xs font-medium text-slate-700 mb-1">
                {vc.orgTeamNameLabel}
              </label>
              <input
                id="bi-org-name"
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder={vc.orgPlaceholder}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="bi-billing-cycle" className="block text-xs font-medium text-slate-700 mb-1">
                {vc.billingCycleLabel}
              </label>
              <select
                id="bi-billing-cycle"
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value === 'annual' ? 'annual' : 'monthly')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value="monthly">{vc.monthlyBillingOpt}</option>
                <option value="annual">{vc.annualBillingOpt}</option>
              </select>
            </div>
            <div>
              <label htmlFor="bi-payment-provider" className="block text-xs font-medium text-slate-700 mb-1">
                {vc.settlementChannelLabel}
              </label>
              <select
                id="bi-payment-provider"
                value={paymentProvider}
                onChange={(e) => setPaymentProvider(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value="MTN MoMo Rwanda">MTN MoMo Rwanda</option>
                <option value="Airtel Money">Airtel Money</option>
                <option value="Corporate Bank Transfer">Corporate Bank Transfer (RWF / USD)</option>
                <option value="Card Settlement">Visa / Mastercard</option>
              </select>
            </div>
          </div>
        </div>

        {/* Subscription Tier Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((plan) => {
            const isCurrent = access?.planId === plan.id && access?.hasAccess;
            const monthlyDisplay =
              currency === 'USD'
                ? `$${plan.monthlyPriceUsd}`
                : formatMoney(plan.monthlyPriceRwf, currency, currencies);

            return (
              <div
                key={plan.id}
                className={`border rounded-xl bg-white p-6 flex flex-col justify-between space-y-5 ${
                  plan.id === 'bi-analyst-pro' ? 'border-emerald-700' : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                    {plan.id === 'bi-analyst-pro' ? (
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                        {vc.mostPopularTag}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-600">{plan.targetAudience}</p>
                  <div className="pt-2 border-t border-slate-100 tabular-nums">
                    <span className="text-2xl font-bold text-slate-900">
                      {plan.monthlyPriceRwf === 0 ? vc.freeLabel : monthlyDisplay}
                    </span>
                    {plan.monthlyPriceRwf > 0 ? (
                      <span className="text-xs text-slate-500"> {vc.perMonthUsdPrefix} (${plan.monthlyPriceUsd} USD)</span>
                    ) : null}
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    {plan.maxCountries} {plan.maxCountries === 1 ? vc.marketWordSingular : vc.marketWordPlural} ·{' '}
                    {plan.historyWindowDays}{vc.dayArchiveSuffix} ·{' '}
                    {plan.csvExportEnabled ? vc.csvExportsIncluded : vc.overviewOnlyLabel}
                  </div>
                  <ul className="space-y-2 pt-2 text-xs text-slate-700">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={!plan.reportsEnabled || isCurrent || submittingPlanId === plan.id}
                  onClick={() => handleSubscribe(plan.id)}
                  className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    !plan.reportsEnabled
                      ? 'bg-slate-100 text-slate-500 cursor-default'
                      : isCurrent
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                        : 'bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50'
                  }`}
                >
                  {!plan.reportsEnabled
                    ? vc.includedPublicExplorerBtn
                    : isCurrent
                      ? vc.activeSubscriptionBtn
                      : submittingPlanId === plan.id
                        ? vc.activatingBtn
                        : authToken
                          ? `${vc.activatePrefixBtn} ${plan.name}`
                          : vc.signInToSubscribeBtn}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (!reports) {
    return (
      <div className="border border-slate-200 bg-white rounded-xl p-6 text-sm text-slate-600">
        {vc.unableLoadExecReports}
      </div>
    );
  }

  const currentTabMeta = reportTabs.find((t) => t.id === activeReport) ?? reportTabs[0];

  return (
    <div className="space-y-6">
      {/* Subscriber Status & CSV Action Header */}
      <div className="border border-slate-200 bg-white rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-700 font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{vc.authorizedBiAccessPrefix} {access.planName}</span>
            {access.expiresAt ? (
              <span className="text-slate-500 font-normal">
                · {vc.validUntilPrefix} {formatDateShort(access.expiresAt, language)}
              </span>
            ) : null}
          </div>
          <h2 className="text-lg font-bold text-slate-900">{currentTabMeta.label}</h2>
          <p className="text-xs text-slate-600">{currentTabMeta.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPlansOnly(true)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            {vc.subscriptionPlansBtn}
          </button>
          <button
            type="button"
            disabled={exporting || !access.canExportCsv}
            onClick={() => handleDownloadCsv(activeReport)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? vc.preparingCsvBtn : vc.downloadCsvReportBtn}
          </button>
        </div>
      </div>

      {feedback ? (
        <div className="p-3 border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium rounded-lg">
          {feedback}
        </div>
      ) : null}
      {error ? (
        <div className="p-3 border border-red-200 bg-red-50 text-red-700 text-xs font-medium rounded-lg">
          {error}
        </div>
      ) : null}

      {/* 8 Report Selector Bar */}
      <div className="flex flex-wrap gap-1.5 border border-slate-200 bg-white rounded-xl p-2">
        {reportTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveReport(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeReport === tab.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Report 1: Product Price Distribution */}
      {activeReport === 'price_distribution' ? (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">{vc.productCol}</th>
                  <th className="py-3 px-4 text-right">{vc.samplesCol}</th>
                  <th className="py-3 px-4 text-right">{vc.minColPrefix} ({currency})</th>
                  <th className="py-3 px-4 text-right">P25</th>
                  <th className="py-3 px-4 text-right">{vc.medianPriceCol}</th>
                  <th className="py-3 px-4 text-right">{vc.averageCol}</th>
                  <th className="py-3 px-4 text-right">P75</th>
                  <th className="py-3 px-4 text-right">Max</th>
                  <th className="py-3 px-4 text-right">{vc.stdDevCol}</th>
                  <th className="py-3 px-4">{vc.dataQualityCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                {reports.priceDistribution.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 px-4 text-center text-slate-500">
                      {vc.insufficientPriceDist}
                    </td>
                  </tr>
                ) : (
                  reports.priceDistribution.map((r) => (
                    <tr key={r.productId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{r.productName}</div>
                        <div className="text-[11px] text-slate-500">{r.brand} · {r.categoryName}</div>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.sampleCount} ({r.verifiedSampleCount} {vc.verifiedShort.toLowerCase()})
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-emerald-700">
                        {r.minPrice !== null ? formatMoney(r.minPrice, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.p25Price !== null ? formatMoney(r.p25Price, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900">
                        {r.medianPrice !== null ? formatMoney(r.medianPrice, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-800">
                        {r.averagePrice !== null ? formatMoney(r.averagePrice, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.p75Price !== null ? formatMoney(r.p75Price, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.maxPrice !== null ? formatMoney(r.maxPrice, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600">
                        {r.stdDev !== null ? formatMoney(r.stdDev, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={r.dataQuality} compact language={language} />
                        <div className="text-[11px] text-slate-400">{formatDateShort(r.lastObservedAt, language)}</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Report 2: Average Selling Prices */}
      {activeReport === 'average_selling_prices' ? (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">{vc.productCol}</th>
                  <th className="py-3 px-4 text-right">{vc.verifiedMeanColPrefix} ({currency})</th>
                  <th className="py-3 px-4 text-right">{vc.allOffersMeanCol}</th>
                  <th className="py-3 px-4 text-right">{vc.crossBorderMeanCol}</th>
                  <th className="py-3 px-4 text-right">{vc.spreadPctCol}</th>
                  <th className="py-3 px-4 text-right">{vc.offersCol}</th>
                  <th className="py-3 px-4">{vc.dataQualityCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                {reports.averageSellingPrices.map((r) => (
                  <tr key={r.productId} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{r.productName}</div>
                      <div className="text-[11px] text-slate-500">{r.categoryName} · {vc.scopePrefix} {r.countryScope}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-emerald-700">
                      {r.verifiedAvgPrice !== null ? formatMoney(r.verifiedAvgPrice, currency, currencies) : vc.noVerifiedOffer}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-900">
                      {r.allOffersAvgPrice !== null ? formatMoney(r.allOffersAvgPrice, currency, currencies) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {r.crossBorderAvgPrice !== null ? formatMoney(r.crossBorderAvgPrice, currency, currencies) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {r.spreadPercent !== null ? `${r.spreadPercent}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {r.verifiedOfferCount}/{r.offerCount} {vc.dqVerified.toLowerCase()}
                    </td>
                    <td className="py-3 px-4">
                      <DataQualityLabel meta={r.dataQuality} compact language={language} />
                      <div className="text-[11px] text-slate-400">{formatDateShort(r.lastObservedAt, language)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Report 3: Country Comparisons */}
      {activeReport === 'country_comparisons' ? (
        <div className="space-y-6">
          <div className="border border-slate-200 bg-white rounded-xl p-5">
            <HorizontalMetricBarChart
              language={language}
              title={`${vc.activeListingsChartPrefix} (${currency})`}
              items={reports.countryComparisons.map((c) => ({
                label: `${c.countryName} (${c.countryCode})`,
                value: c.activeListings,
                formattedValue: `${c.activeListings} ${vc.listingsWord} (${c.verifiedSharePercent}% ${vc.dqVerified.toLowerCase()})`,
                subLabel: c.averageItemPrice !== null ? `${vc.avgPrefixCol} ${formatMoney(c.averageItemPrice, currency, currencies)}` : vc.noOffersShort,
              }))}
            />
          </div>

          <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{vc.countryLabel}</th>
                    <th className="py-3 px-4 text-right">{vc.productsCol}</th>
                    <th className="py-3 px-4 text-right">{vc.verifiedTotalCol}</th>
                    <th className="py-3 px-4 text-right">{vc.avgPriceColPrefix} ({currency})</th>
                    <th className="py-3 px-4 text-right">{vc.medianPriceCol}</th>
                    <th className="py-3 px-4 text-right">{vc.inStockPctCol}</th>
                    <th className="py-3 px-4 text-right">{vc.searchesCol}</th>
                    <th className="py-3 px-4">{vc.dataQualityCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                  {reports.countryComparisons.map((r) => (
                    <tr key={r.countryCode} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {r.countryName} ({r.countryCode})
                        <div className="text-[11px] text-slate-500">{vc.localCurrencyPrefix} {r.defaultCurrency}</div>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">{r.trackedProducts}</td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.verifiedListings} / {r.activeListings} ({r.verifiedSharePercent}%)
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-slate-900">
                        {r.averageItemPrice !== null ? formatMoney(r.averageItemPrice, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-800">
                        {r.medianItemPrice !== null ? formatMoney(r.medianItemPrice, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-emerald-700 font-medium">{r.inStockRatePercent}%</td>
                      <td className="py-3 px-4 text-right text-slate-700">{r.searchesInWindow}</td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={r.dataQuality} compact language={language} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* Report 4: Seller Rankings */}
      {activeReport === 'seller_rankings' ? (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">{vc.rankCol}</th>
                  <th className="py-3 px-4">{vc.sellerCol}</th>
                  <th className="py-3 px-4 text-right">{vc.verifiedActiveCol}</th>
                  <th className="py-3 px-4 text-right">{vc.cheapestWinsCol}</th>
                  <th className="py-3 px-4 text-right">{vc.avgVsMarketCol}</th>
                  <th className="py-3 px-4 text-right">{vc.inStockPctCol}</th>
                  <th className="py-3 px-4 text-right">{vc.clicksCol}</th>
                  <th className="py-3 px-4">{vc.dataQualityCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                {reports.sellerRankings.map((r) => (
                  <tr key={`${r.sellerName}-${r.sellerCountryCode}`} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-900">#{r.rank}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{r.sellerName}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.sellerCountryCode} · {r.dataProvenance.replace(/_/g, ' ')}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {r.verifiedListings} / {r.activeListings}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-emerald-700">
                      {r.cheapestPriceWins}
                    </td>
                    <td className="py-3 px-4 text-right font-medium">
                      {r.avgPriceDeltaVsMarketPercent === null ? (
                        '—'
                      ) : (
                        <span className={r.avgPriceDeltaVsMarketPercent <= 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {r.avgPriceDeltaVsMarketPercent > 0 ? `+${r.avgPriceDeltaVsMarketPercent}%` : `${r.avgPriceDeltaVsMarketPercent}%`}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">{r.inStockRatePercent}%</td>
                    <td className="py-3 px-4 text-right text-slate-700">{r.totalClicks}</td>
                    <td className="py-3 px-4">
                      <DataQualityLabel meta={r.dataQuality} compact language={language} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Report 5: Category Performance */}
      {activeReport === 'category_performance' ? (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">{vc.categoryCol}</th>
                  <th className="py-3 px-4 text-right">{vc.productsCol}</th>
                  <th className="py-3 px-4 text-right">{vc.activeListingsCol}</th>
                  <th className="py-3 px-4 text-right">{vc.verifiedShareCol}</th>
                  <th className="py-3 px-4 text-right">{vc.windowSearchesCol}</th>
                  <th className="py-3 px-4 text-right">{vc.avgPriceColPrefix} ({currency})</th>
                  <th className="py-3 px-4 text-right">{vc.shortageOffersCol}</th>
                  <th className="py-3 px-4">{vc.dataQualityCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                {reports.categoryPerformance.map((r) => (
                  <tr key={r.categoryId} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{r.categoryName}</td>
                    <td className="py-3 px-4 text-right text-slate-700">{r.productCount}</td>
                    <td className="py-3 px-4 text-right text-slate-700">{r.activeListings}</td>
                    <td className="py-3 px-4 text-right text-emerald-700 font-medium">{r.verifiedSharePercent}%</td>
                    <td className="py-3 px-4 text-right text-slate-700">{r.searchEventsInWindow}</td>
                    <td className="py-3 px-4 text-right font-medium text-slate-900">
                      {r.averagePrice !== null ? formatMoney(r.averagePrice, currency, currencies) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-amber-700">{r.lowOrOutStockCount}</td>
                    <td className="py-3 px-4">
                      <DataQualityLabel meta={r.dataQuality} compact language={language} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Report 6: Import Price Opportunities */}
      {activeReport === 'import_price_opportunities' ? (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-amber-50/60 text-xs text-amber-900">
            {vc.importAssumptionsBanner}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">{vc.importProductCol}</th>
                  <th className="py-3 px-4 text-right">{vc.originColPrefix} ({currency})</th>
                  <th className="py-3 px-4 text-right">{vc.shippingCol}</th>
                  <th className="py-3 px-4 text-right">{vc.estDutyVatCol}</th>
                  <th className="py-3 px-4 text-right">{vc.totalLandedCol}</th>
                  <th className="py-3 px-4 text-right">{vc.localVerifiedAvgCol}</th>
                  <th className="py-3 px-4 text-right">{vc.estGapCol} %</th>
                  <th className="py-3 px-4">{vc.dataQualityCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                {reports.importPriceOpportunities.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-4 text-center text-slate-500">
                      {vc.noImportOppFilter}
                    </td>
                  </tr>
                ) : (
                  reports.importPriceOpportunities.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{r.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.supplierName} → {r.destinationCountry} ({r.deliveryEtaDays})
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {formatMoney(r.productPriceConverted, currency, currencies)}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.shippingCostConverted !== null ? formatMoney(r.shippingCostConverted, currency, currencies) : vc.unverifiedLabel}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.estimatedDutyAndTaxConverted !== null ? formatMoney(r.estimatedDutyAndTaxConverted, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900">
                        {r.totalLandedCostConverted !== null ? formatMoney(r.totalLandedCostConverted, currency, currencies) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.localVerifiedAvgPrice !== null ? formatMoney(r.localVerifiedAvgPrice, currency, currencies) : vc.noLocalMatch}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold">
                        {r.estimatedSavingsPercent === null ? (
                          '—'
                        ) : (
                          <span className={r.estimatedSavingsPercent > 0 ? 'text-emerald-700' : 'text-red-700'}>
                            {r.estimatedSavingsPercent > 0 ? `${vc.saveWord} ${r.estimatedSavingsPercent}%` : `${r.estimatedSavingsPercent}%`}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={r.dataQuality} compact language={language} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Report 7: Product Shortages */}
      {activeReport === 'product_shortages' ? (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">{vc.productCol}</th>
                  <th className="py-3 px-4 text-right">{vc.inLowOutCol}</th>
                  <th className="py-3 px-4 text-right">{vc.knownUnitsCol}</th>
                  <th className="py-3 px-4">{vc.shortageDriverCol}</th>
                  <th className="py-3 px-4">{vc.lastStockEventCol}</th>
                  <th className="py-3 px-4">{vc.dataQualityCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                {reports.productShortages.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                      {vc.noShortagesDetected}
                    </td>
                  </tr>
                ) : (
                  reports.productShortages.map((r) => (
                    <tr key={r.productId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{r.productName}</div>
                        <div className="text-[11px] text-slate-500">{r.brand} · {r.categoryName}</div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="text-emerald-700">{r.inStockOffers}</span> /{' '}
                        <span className="text-amber-700">{r.lowStockOffers}</span> /{' '}
                        <span className="text-red-700">{r.outOfStockOffers}</span>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700">
                        {r.totalKnownUnits !== null ? r.totalKnownUnits : vc.unknownWord}
                      </td>
                      <td className="py-3 px-4 text-amber-800 font-medium">{r.shortageReason}</td>
                      <td className="py-3 px-4 text-slate-500">
                        {r.lastStockTransitionAt ? formatDateShort(r.lastStockTransitionAt, language) : vc.noChangeEvent}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={r.dataQuality} compact language={language} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Report 8: Price Movement Over Time */}
      {activeReport === 'price_movement_over_time' ? (
        <div className="space-y-6">
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {vc.chronologicalPriceBandPrefix} ({currency})
              </h3>
              <DataQualityLabel meta={reports.priceMovementOverTime.dataQuality} language={language} />
            </div>
            <PriceBandSeriesChart
              series={reports.priceMovementOverTime.series}
              currency={currency}
              currencies={currencies}
              language={language}
            />
          </div>

          <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{vc.recordedAtCol}</th>
                    <th className="py-3 px-4">{vc.productCol}</th>
                    <th className="py-3 px-4">{vc.sellerCountrySubCol}</th>
                    <th className="py-3 px-4 text-right">{vc.previousColPrefix} ({currency})</th>
                    <th className="py-3 px-4 text-right">{vc.observedColPrefix} ({currency})</th>
                    <th className="py-3 px-4 text-right">{vc.deltaCol}</th>
                    <th className="py-3 px-4">{vc.dataQualityCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs tabular-nums">
                  {reports.priceMovementOverTime.events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        {formatDateShort(ev.recordedAt, language)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{ev.productName}</td>
                      <td className="py-3 px-4 text-slate-600">
                        {ev.sellerName} ({ev.countryCode})
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500">
                        {ev.previousPriceDisplay !== null ? formatMoney(ev.previousPriceDisplay, currency, currencies) : vc.baselineWord}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900">
                        {formatMoney(ev.newPriceDisplay, currency, currencies)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold">
                        {ev.changePercent === null ? (
                          '—'
                        ) : (
                          <span className={ev.changePercent < 0 ? 'text-emerald-700' : ev.changePercent > 0 ? 'text-red-700' : 'text-slate-500'}>
                            {ev.changePercent > 0 ? `+${ev.changePercent}%` : `${ev.changePercent}%`}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <DataQualityLabel meta={ev.dataQuality} compact language={language} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
