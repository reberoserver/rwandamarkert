import { useMemo, useState } from 'react';
import type {
  CurrencyCode,
  CurrencyInfo,
  PriceHistoryEntry,
  PriceHistorySummary,
} from '../../shared/types.ts';
import { convertAmount, formatDateShort, formatMoney } from '../utils/format.ts';

interface PriceHistoryChartProps {
  history: PriceHistoryEntry[];
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
  summary?: PriceHistorySummary | null;
}

type RangeKey = 'all' | '30d' | '14d' | '7d';

export function PriceHistoryChart({
  history,
  displayCurrency,
  currencies,
  summary,
}: PriceHistoryChartProps) {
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
        No historical price snapshots recorded for this product yet.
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
      date: formatDateShort(entry.recordedAt),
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
    ? formatDateShort(summary.firstSeenAt)
    : points[0]?.date ?? '—';
  const lastCheckedDisplay = summary?.lastCheckedAt
    ? formatDateShort(summary.lastCheckedAt)
    : points[points.length - 1]?.date ?? '—';

  const stockTransitions = points.filter((p) => p.stockChanged);

  return (
    <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-4">
      {/* Header + Interactive Range & Country Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Interactive Price & Stock History ({points.length} {points.length === 1 ? 'snapshot' : 'snapshots'})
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
                {pointDeltaPct > 0 ? `+${pointDeltaPct}%` : `${pointDeltaPct}%`} vs previous
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableCountries.length > 1 ? (
            <select
              aria-label="Filter price history by seller country"
              value={countryFilter}
              onChange={(e) => {
                setCountryFilter(e.target.value);
                setHoveredIdx(null);
                setPinnedIdx(null);
              }}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="ALL">All Countries ({availableCountries.length})</option>
              {availableCountries.map((c) => (
                <option key={c} value={c}>
                  {c} Only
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
                {key === 'all' ? 'All' : key.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Metrics Strip: Previous, Current, Window Change, First Seen, Last Checked */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 py-3 border-y border-slate-100 text-xs tabular-nums">
        <div>
          <p className="text-slate-500">Previous Price</p>
          <p className="font-semibold text-slate-800 mt-0.5">
            {activePoint.prevConverted !== null
              ? formatMoney(activePoint.prevConverted, displayCurrency, currencies)
              : summary?.previousPrice !== null && summary?.previousPrice !== undefined
                ? formatMoney(summary.previousPrice, displayCurrency, currencies)
                : '—'}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Window Trend</p>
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
          <p className="text-slate-500">Low / High</p>
          <p className="font-semibold text-slate-800 mt-0.5 truncate">
            {formatMoney(minVal, displayCurrency, currencies)} – {formatMoney(maxVal, displayCurrency, currencies)}
          </p>
        </div>
        <div>
          <p className="text-slate-500">First Seen</p>
          <p className="font-medium text-slate-800 mt-0.5">{firstSeenDisplay}</p>
        </div>
        <div>
          <p className="text-slate-500">Last Checked</p>
          <p className="font-medium text-slate-800 mt-0.5">{lastCheckedDisplay}</p>
        </div>
      </div>

      {/* Interactive SVG Line Chart */}
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-48 overflow-visible"
          role="img"
          aria-label="Interactive historical price movement and stock change line chart"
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
          Source: <strong className="font-medium text-slate-900">{activePoint.source}</strong> ({activePoint.countryCode}) · Orig:{' '}
          {formatMoney(activePoint.rawNewPrice, activePoint.originalCurrency, currencies)}
          {activePoint.rawPrevPrice !== null && activePoint.rawPrevPrice !== undefined
            ? ` (prev ${formatMoney(activePoint.rawPrevPrice, activePoint.originalCurrency, currencies)})`
            : ''}
        </span>
        <span className={activePoint.stockChanged ? 'text-amber-800 font-medium' : 'text-slate-500'}>
          {activePoint.availabilityBefore || activePoint.availabilityAfter
            ? `Stock: ${(activePoint.availabilityBefore ?? 'unknown').replace(/_/g, ' ')} → ${(activePoint.availabilityAfter ?? 'in_stock').replace(/_/g, ' ')}`
            : 'Click any point to pin snapshot'}
        </span>
      </div>

      {/* Observed Stock Transitions */}
      {stockTransitions.length > 0 ? (
        <div className="pt-2 border-t border-slate-100 space-y-1">
          <p className="text-[11px] font-medium text-slate-500">Observed Stock Changes</p>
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

export function CategoryDistributionChart({ data }: { data: CategoryBarItem[] }) {
  const maxListings = Math.max(1, ...data.map((d) => d.listings));

  return (
    <div className="border border-slate-200 rounded-xl bg-white p-5">
      <h3 className="text-sm font-semibold text-slate-900 mb-4">Category Distribution (Observed Listings)</h3>
      <div className="space-y-3">
        {data.map((item) => {
          const pct = Math.round((item.listings / maxListings) * 100);
          return (
            <div key={item.category}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-slate-700">{item.category}</span>
                <span className="text-slate-500 tabular-nums">
                  {item.products} {item.products === 1 ? 'product' : 'products'} · {item.listings}{' '}
                  {item.listings === 1 ? 'listing' : 'listings'}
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
