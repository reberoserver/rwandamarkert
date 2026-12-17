import { useMemo, useState } from 'react';
import type {
  CurrencyCode,
  CurrencyInfo,
  DataQualityMeta,
  DemandTrendPoint,
  PriceHistoryEntry,
  PriceHistorySummary,
  PriceMovementPoint,
  ProductAvailabilityOverview,
} from '../../shared/types.ts';
import { convertAmount, formatDateShort, formatMoney } from '../utils/format.ts';
import { getViewsCopy, type StorefrontLanguage } from '../utils/i18n.ts';

interface PriceHistoryChartProps {
  history: PriceHistoryEntry[];
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
  summary?: PriceHistorySummary | null;
  language?: StorefrontLanguage;
}

type RangeKey = 'all' | '30d' | '14d' | '7d';

export function DataQualityLabel({
  meta,
  compact = false,
  language = 'en',
}: {
  meta: DataQualityMeta;
  compact?: boolean;
  language?: StorefrontLanguage;
}) {
  const vc = getViewsCopy(language);
  const tone =
    meta.status === 'verified'
      ? 'text-emerald-700'
      : meta.status === 'estimated'
        ? 'text-amber-700'
        : meta.status === 'stale'
          ? 'text-orange-700'
          : 'text-slate-500';

  const shortText =
    meta.status === 'verified'
      ? vc.dqVerified
      : meta.status === 'estimated'
        ? vc.dqEstimated
        : meta.status === 'stale'
          ? vc.dqStale
          : vc.dqInsufficient;

  return (
    <span
      title={`${meta.label}: ${meta.reason}`}
      className={`text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap ${tone}`}
    >
      {compact ? shortText : meta.label}
    </span>
  );
}

export function PriceHistoryChart({
  history,
  displayCurrency,
  currencies,
  summary,
  language = 'en',
}: PriceHistoryChartProps) {
  const vc = getViewsCopy(language);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [range, setRange] = useState<RangeKey>('all');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');

  const availableCountries = useMemo(() => {
    const set = new Set<string>();
    for (const entry of history) {
      if (entry.countryCode) set.add(entry.countryCode);
    }
    return Array.from(set).sort();
  }, [history]);

  const filteredHistory = useMemo(() => {
    const sorted = [...history].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    const byCountry =
      countryFilter === 'ALL'
        ? sorted
        : sorted.filter((h) => h.countryCode === countryFilter);

    if (range === 'all' || byCountry.length === 0) return byCountry;
    const latestMs = new Date(byCountry[byCountry.length - 1].recordedAt).getTime();
    const days = range === '7d' ? 7 : range === '14d' ? 14 : 30;
    const cutoff = latestMs - days * 86_400_000;
    const sliced = byCountry.filter((h) => new Date(h.recordedAt).getTime() >= cutoff);
    return sliced.length > 0 ? sliced : byCountry;
  }, [history, range, countryFilter]);

  if (history.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center border border-slate-200 rounded-xl bg-slate-50 text-sm text-slate-500">
        {vc.noPriceSnapshotsYet}
      </div>
    );
  }

  const points = filteredHistory.map((entry) => {
    const origCurrency = entry.originalCurrency || entry.currencyCode;
    const rawNewPrice = Number.isFinite(entry.newPrice) ? entry.newPrice : entry.price;
    const prevConverted =
      entry.previousPrice !== null && entry.previousPrice !== undefined
        ? convertAmount(entry.previousPrice, origCurrency, displayCurrency, currencies)
        : null;
    const stockChanged = Boolean(
      entry.availabilityBefore &&
        entry.availabilityAfter &&
        entry.availabilityBefore !== entry.availabilityAfter,
    );
    return {
      id: entry.id,
      date: formatDateShort(entry.recordedAt, language),
      recordedAt: entry.recordedAt,
      countryCode: entry.countryCode,
      value: convertAmount(rawNewPrice, origCurrency, displayCurrency, currencies),
      rawNewPrice,
      rawPrevPrice: entry.previousPrice,
      prevConverted,
      originalCurrency: origCurrency,
      source: entry.source || 'Catalog snapshot',
      availabilityBefore: entry.availabilityBefore ?? null,
      availabilityAfter: entry.availabilityAfter ?? null,
      stockChanged,
    };
  });

  const width = 620;
  const height = 200;
  const padX = 24;
  const padY = 24;
  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const rangeSpan = maxVal - minVal || Math.max(1, maxVal * 0.1);

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = padY + ((maxVal - pt.value) / rangeSpan) * (height - padY * 2);
    return { ...pt, x, y };
  });

  const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${height - padY} L ${coords[0].x} ${height - padY} Z`
      : '';

  const safePinned = pinnedIdx !== null && pinnedIdx < coords.length ? pinnedIdx : null;
  const safeHovered = hoveredIdx !== null && hoveredIdx < coords.length ? hoveredIdx : null;
  const activeIdx = safeHovered ?? safePinned ?? coords.length - 1;
  const activePoint = coords[activeIdx];

  const baselineVal = coords[0].prevConverted ?? coords[0].value;
  const latestVal = coords[coords.length - 1].value;
  const windowChangePct =
    baselineVal > 0 ? Number((((latestVal - baselineVal) / baselineVal) * 100).toFixed(1)) : 0;

  const pointDeltaPct =
    activePoint.prevConverted && activePoint.prevConverted > 0
      ? Number(
          (((activePoint.value - activePoint.prevConverted) / activePoint.prevConverted) * 100).toFixed(1),
        )
      : null;

  const firstSeenDisplay = summary?.firstSeenAt
    ? formatDateShort(summary.firstSeenAt, language)
    : points[0]?.date ?? '—';
  const lastCheckedDisplay = summary?.lastCheckedAt
    ? formatDateShort(summary.lastCheckedAt, language)
    : points[points.length - 1]?.date ?? '—';

  const stockTransitions = points.filter((p) => p.stockChanged);

  return (
    <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-4">
      {/* Header + Interactive Range & Country Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {vc.interactivePriceHistoryTitle} ({points.length}{' '}
            {points.length === 1 ? vc.snapshotSingular : vc.snapshotPlural})
          </p>
          <div className="flex flex-wrap items-baseline gap-2.5 mt-1">
            <p className="text-xl font-bold text-slate-900 tabular-nums">
              {formatMoney(activePoint.value, displayCurrency, currencies)}
            </p>
            <span className="text-xs text-slate-500">
              {activePoint.date} · {activePoint.countryCode}
            </span>
            {pointDeltaPct !== null && pointDeltaPct !== 0 ? (
              <span
                className={`text-xs font-semibold tabular-nums ${
                  pointDeltaPct < 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {pointDeltaPct > 0 ? `+${pointDeltaPct}%` : `${pointDeltaPct}%`} {vc.vsPreviousLabel}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableCountries.length > 1 ? (
            <select
              aria-label={vc.filterPriceHistoryCountryAria}
              value={countryFilter}
              onChange={(e) => {
                setCountryFilter(e.target.value);
                setHoveredIdx(null);
                setPinnedIdx(null);
              }}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="ALL">
                {vc.allCountriesOpt} ({availableCountries.length})
              </option>
              {availableCountries.map((c) => (
                <option key={c} value={c}>
                  {c} {vc.onlySuffix}
                </option>
              ))}
            </select>
          ) : null}

          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg">
            {(['7d', '14d', '30d', 'all'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setRange(key);
                  setHoveredIdx(null);
                  setPinnedIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  range === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {key === 'all' ? vc.allTimeShort : key.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Metrics Strip: Previous, Current, Window Change, First Seen, Last Checked */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 py-3 border-y border-slate-100 text-xs tabular-nums">
        <div>
          <p className="text-slate-500">{vc.previousPriceLabel}</p>
          <p className="font-semibold text-slate-800 mt-0.5">
            {activePoint.prevConverted !== null
              ? formatMoney(activePoint.prevConverted, displayCurrency, currencies)
              : summary?.previousPrice !== null && summary?.previousPrice !== undefined
                ? formatMoney(summary.previousPrice, displayCurrency, currencies)
                : '—'}
          </p>
        </div>
        <div>
          <p className="text-slate-500">{vc.windowTrendLabel}</p>
          <p
            className={`font-semibold mt-0.5 ${
              windowChangePct < 0
                ? 'text-emerald-700'
                : windowChangePct > 0
                  ? 'text-amber-700'
                  : 'text-slate-800'
            }`}
          >
            {windowChangePct > 0 ? `+${windowChangePct}%` : `${windowChangePct}%`}
          </p>
        </div>
        <div>
          <p className="text-slate-500">{vc.lowHighLabel}</p>
          <p className="font-semibold text-slate-800 mt-0.5 truncate">
            {formatMoney(minVal, displayCurrency, currencies)} – {formatMoney(maxVal, displayCurrency, currencies)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">{vc.firstSeenLabel}</p>
          <p className="font-medium text-slate-800 mt-0.5">{firstSeenDisplay}</p>
        </div>
        <div>
          <p className="text-slate-500">{vc.lastCheckedLabel}</p>
          <p className="font-medium text-slate-800 mt-0.5">{lastCheckedDisplay}</p>
        </div>
      </div>

      {/* Interactive SVG Line Chart */}
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-48 overflow-visible"
          role="img"
          aria-label={vc.priceHistoryChartAria}
        >
          {/* Horizontal grid lines */}
          <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#E2E8F0" strokeDasharray="3 3" />
          <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#F1F5F9" />
          <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#E2E8F0" />

          {/* Active vertical crosshair */}
          <line
            x1={activePoint.x}
            y1={padY - 4}
            x2={activePoint.x}
            y2={height - padY}
            stroke="#94A3B8"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {areaPath ? <path d={areaPath} fill="rgba(4, 120, 87, 0.08)" /> : null}
          {coords.length > 1 ? (
            <path
              d={linePath}
              fill="none"
              stroke="#047857"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {coords.map((c, idx) => {
            const isActive = idx === activeIdx;
            return (
              <g key={c.id}>
                {/* Wide invisible hit target for easy hover & click */}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={14}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                />
                {c.stockChanged ? (
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isActive ? 9 : 7}
                    fill="none"
                    stroke="#D97706"
                    strokeWidth="1.5"
                    strokeDasharray="2 2"
                  />
                ) : null}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isActive ? 5.5 : 4}
                  fill={c.stockChanged ? '#D97706' : isActive ? '#065F46' : '#FFFFFF'}
                  stroke={c.stockChanged ? '#B45309' : '#047857'}
                  strokeWidth="2"
                  className="pointer-events-none"
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Snapshot Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-2 border-t border-slate-100 tabular-nums">
        <span>
          {vc.sourcePrefix} <strong className="font-medium text-slate-900">{activePoint.source}</strong> ({activePoint.countryCode}) ·{' '}
          {vc.origShortLabel}{' '}
          {formatMoney(activePoint.rawNewPrice, activePoint.originalCurrency, currencies)}
          {activePoint.rawPrevPrice !== null && activePoint.rawPrevPrice !== undefined
            ? ` (${vc.prevShort} ${formatMoney(activePoint.rawPrevPrice, activePoint.originalCurrency, currencies)})`
            : ''}
        </span>
        <span className={activePoint.stockChanged ? 'text-amber-800 font-medium' : 'text-slate-500'}>
          {activePoint.availabilityBefore || activePoint.availabilityAfter
            ? `${vc.stockPrefix} ${(activePoint.availabilityBefore ?? 'unknown').replace(/_/g, ' ')} → ${(activePoint.availabilityAfter ?? 'in_stock').replace(/_/g, ' ')}`
            : vc.clickPointToPin}
        </span>
      </div>

      {/* Observed Stock Transitions */}
      {stockTransitions.length > 0 ? (
        <div className="pt-2 border-t border-slate-100 space-y-1">
          <p className="text-[11px] font-medium text-slate-500">{vc.observedStockChangesLabel}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-amber-800">
            {stockTransitions.map((ev) => (
              <span key={ev.id}>
                {ev.date} · {ev.source} ({ev.countryCode}):{' '}
                {(ev.availabilityBefore ?? 'in_stock').replace(/_/g, ' ')} →{' '}
                {(ev.availabilityAfter ?? 'low_stock').replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface CategoryBarItem {
  category: string;
  products: number;
  listings: number;
}

export function CategoryDistributionChart({
  data,
  language = 'en',
}: {
  data: CategoryBarItem[];
  language?: StorefrontLanguage;
}) {
  const vc = getViewsCopy(language);
  const maxListings = Math.max(1, ...data.map((d) => d.listings));

  return (
    <div className="border border-slate-200 rounded-xl bg-white p-5">
      <h3 className="text-sm font-semibold text-slate-900 mb-4">{vc.categoryDistributionTitle}</h3>
      <div className="space-y-3">
        {data.map((item) => {
          const pct = Math.round((item.listings / maxListings) * 100);
          return (
            <div key={item.category}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-slate-700">{item.category}</span>
                <span className="text-slate-500 tabular-nums">
                  {item.products} {item.products === 1 ? vc.productWordSingular : vc.productWordPlural} · {item.listings}{' '}
                  {item.listings === 1 ? vc.listingWordSingular : vc.listingWordPlural}
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-emerald-700 transition-all duration-200"
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AvailabilityBreakdownChart({
  overview,
  language = 'en',
}: {
  overview: ProductAvailabilityOverview;
  language?: StorefrontLanguage;
}) {
  const vc = getViewsCopy(language);
  const total = Math.max(1, overview.totalTrackedListings);
  const inPct = (overview.inStockCount / total) * 100;
  const lowPct = (overview.lowStockCount / total) * 100;
  const outPct = (overview.outOfStockCount / total) * 100;
  const unavailPct = (overview.unavailableCount / total) * 100;

  return (
    <div className="space-y-4">
      <div className="h-3.5 w-full bg-slate-100 rounded-sm overflow-hidden flex">
        {overview.inStockCount > 0 ? (
          <div className="bg-emerald-600 h-full" style={{ width: `${inPct}%` }} title={`${vc.inStockLabel}: ${overview.inStockCount}`} />
        ) : null}
        {overview.lowStockCount > 0 ? (
          <div className="bg-amber-500 h-full" style={{ width: `${lowPct}%` }} title={`${vc.lowStockLabel}: ${overview.lowStockCount}`} />
        ) : null}
        {overview.outOfStockCount > 0 ? (
          <div className="bg-red-600 h-full" style={{ width: `${outPct}%` }} title={`${vc.outOfStockLabel}: ${overview.outOfStockCount}`} />
        ) : null}
        {overview.unavailableCount > 0 ? (
          <div className="bg-slate-400 h-full" style={{ width: `${unavailPct}%` }} title={`${vc.unavailableShortLabel}: ${overview.unavailableCount}`} />
        ) : null}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
          <p className="text-slate-500">{vc.inStockLabel}</p>
          <p className="text-lg font-bold text-emerald-700 mt-0.5">{overview.inStockCount}</p>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
          <p className="text-slate-500">{vc.lowStockLabel}</p>
          <p className="text-lg font-bold text-amber-700 mt-0.5">{overview.lowStockCount}</p>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
          <p className="text-slate-500">{vc.outOfStockLabel}</p>
          <p className="text-lg font-bold text-red-700 mt-0.5">{overview.outOfStockCount}</p>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
          <p className="text-slate-500">{vc.unavailableShortLabel}</p>
          <p className="text-lg font-bold text-slate-600 mt-0.5">{overview.unavailableCount}</p>
        </div>
      </div>
    </div>
  );
}

export function HorizontalMetricBarChart({
  title,
  items,
  emptyText,
  language = 'en',
}: {
  title?: string;
  items: Array<{ label: string; value: number; formattedValue: string; subLabel?: string }>;
  emptyText?: string;
  language?: StorefrontLanguage;
}) {
  const vc = getViewsCopy(language);
  if (items.length === 0) {
    return (
      <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-500">
        {emptyText ?? vc.noVerifiedObservationsWindow}
      </div>
    );
  }
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="space-y-3">
      {title ? <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h4> : null}
      {items.map((item) => {
        const pct = Math.max(3, Math.round((item.value / maxVal) * 100));
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-slate-800 truncate">{item.label}</span>
              <span className="text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                {item.formattedValue}
                {item.subLabel ? ` · ${item.subLabel}` : ''}
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
              <div className="h-full bg-emerald-700" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DemandTimelineChart({
  series,
  language = 'en',
}: {
  series: DemandTrendPoint[];
  language?: StorefrontLanguage;
}) {
  const vc = getViewsCopy(language);
  if (series.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-500">
        {vc.insufficientDemandEvents}
      </div>
    );
  }

  const width = 620;
  const height = 180;
  const padX = 28;
  const padY = 20;
  const maxVal = Math.max(1, ...series.map((s) => Math.max(s.searchCount, s.priceSnapshotsCount)));
  const slotWidth = (width - padX * 2) / Math.max(1, series.length);
  const barWidth = Math.max(6, Math.min(24, slotWidth * 0.34));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{vc.demandTimelineTitle}</span>
        <div className="flex items-center gap-4">
          <span className="text-emerald-700 font-medium">{vc.searchesWord}</span>
          <span className="text-slate-700 font-medium">{vc.priceSnapshotsWord}</span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-44 bg-white border border-slate-200 rounded-lg"
        role="img"
        aria-label={vc.demandChartAria}
      >
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#CBD5E1" />
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#F1F5F9" strokeDasharray="3 3" />
        {series.map((pt, idx) => {
          const centerX = padX + idx * slotWidth + slotWidth / 2;
          const usableH = height - padY * 2;
          const searchH = (pt.searchCount / maxVal) * usableH;
          const snapH = (pt.priceSnapshotsCount / maxVal) * usableH;
          return (
            <g key={pt.bucketDate}>
              <title>{`${pt.bucketDate}: ${pt.searchCount} ${vc.searchesWord.toLowerCase()}, ${pt.priceSnapshotsCount} ${vc.priceSnapshotsWord.toLowerCase()}`}</title>
              <rect
                x={centerX - barWidth - 1}
                y={height - padY - searchH}
                width={barWidth}
                height={Math.max(2, searchH)}
                fill="#047857"
                rx="1"
              />
              <rect
                x={centerX + 1}
                y={height - padY - snapH}
                width={barWidth}
                height={Math.max(2, snapH)}
                fill="#334155"
                rx="1"
              />
              {series.length <= 10 || idx === 0 || idx === series.length - 1 ? (
                <text
                  x={centerX}
                  y={height - 5}
                  textAnchor="middle"
                  fontSize="9"
                  fill="#64748B"
                >
                  {pt.bucketDate.slice(5)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function PriceBandSeriesChart({
  series,
  currency,
  currencies,
  language = 'en',
}: {
  series: PriceMovementPoint[];
  currency: CurrencyCode;
  currencies: CurrencyInfo[];
  language?: StorefrontLanguage;
}) {
  const vc = getViewsCopy(language);
  if (series.length < 2) {
    return (
      <div className="h-44 flex items-center justify-center border border-slate-200 rounded-lg bg-slate-50 text-xs text-slate-500">
        {vc.insufficientTimeSeriesPrefix} {series.length} {vc.insufficientTimeSeriesSuffix}
      </div>
    );
  }

  const width = 640;
  const height = 190;
  const padX = 28;
  const padY = 22;
  const allVals = series.flatMap((s) => [s.minNormalizedPrice, s.maxNormalizedPrice]);
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = maxVal - minVal || Math.max(1, maxVal * 0.1);

  const toCoord = (idx: number, val: number) => ({
    x: padX + (idx / (series.length - 1)) * (width - padX * 2),
    y: padY + ((maxVal - val) / span) * (height - padY * 2),
  });

  const avgPath = series
    .map((pt, i) => {
      const c = toCoord(i, pt.averageNormalizedPrice);
      return `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`;
    })
    .join(' ');

  const upperPts = series.map((pt, i) => toCoord(i, pt.maxNormalizedPrice));
  const lowerPts = [...series].reverse().map((pt, i) => toCoord(series.length - 1 - i, pt.minNormalizedPrice));
  const bandPath =
    `M ${upperPts[0].x} ${upperPts[0].y} ` +
    upperPts.slice(1).map((c) => `L ${c.x} ${c.y}`).join(' ') +
    ' ' +
    lowerPts.map((c) => `L ${c.x} ${c.y}`).join(' ') +
    ' Z';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between text-xs text-slate-600 tabular-nums">
        <span>
          {vc.observedMarketPriceBand} ({series[0].date} {vc.toConnector} {series[series.length - 1].date})
        </span>
        <span>
          {vc.rangePrefix} {formatMoney(minVal, currency, currencies)} – {formatMoney(maxVal, currency, currencies)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-48 bg-white border border-slate-200 rounded-lg"
        role="img"
        aria-label={vc.priceBandChartAria}
      >
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#E2E8F0" strokeDasharray="3 3" />
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#E2E8F0" />
        <path d={bandPath} fill="rgba(4, 120, 87, 0.1)" />
        <path d={avgPath} fill="none" stroke="#047857" strokeWidth="2.5" strokeLinecap="round" />
        {series.map((pt, idx) => {
          const c = toCoord(idx, pt.averageNormalizedPrice);
          return (
            <g key={pt.date}>
              <title>
                {`${pt.date}: ${vc.avgPrefixCol} ${formatMoney(pt.averageNormalizedPrice, currency, currencies)} (${pt.totalSnapshotCount} ${vc.snapshotsWord})`}
              </title>
              <circle cx={c.x} cy={c.y} r="4" fill="#FFFFFF" stroke="#047857" strokeWidth="2" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

