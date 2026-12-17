import { useState } from 'react';
import type { CurrencyCode, CurrencyInfo, PriceHistoryEntry } from '../../shared/types.ts';
import { convertAmount, formatDateShort, formatMoney } from '../utils/format.ts';

interface PriceHistoryChartProps {
  history: PriceHistoryEntry[];
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
}

export function PriceHistoryChart({
  history,
  displayCurrency,
  currencies,
}: PriceHistoryChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (history.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center border border-slate-200 rounded-lg bg-slate-50 text-sm text-slate-500">
        No historical price snapshots recorded for this product yet.
      </div>
    );
  }

  const points = history.map((entry) => {
    const origCurrency = entry.originalCurrency || entry.currencyCode;
    const rawNewPrice = Number.isFinite(entry.newPrice) ? entry.newPrice : entry.price;
    const prevConverted =
      entry.previousPrice !== null && entry.previousPrice !== undefined
        ? convertAmount(entry.previousPrice, origCurrency, displayCurrency, currencies)
        : null;
    return {
      id: entry.id,
      date: formatDateShort(entry.recordedAt),
      value: convertAmount(rawNewPrice, origCurrency, displayCurrency, currencies),
      rawNewPrice,
      rawPrevPrice: entry.previousPrice,
      prevConverted,
      originalCurrency: origCurrency,
      source: entry.source || 'Catalog snapshot',
      availabilityBefore: entry.availabilityBefore ?? null,
      availabilityAfter: entry.availabilityAfter ?? null,
    };
  });

  const width = 560;
  const height = 180;
  const padX = 18;
  const padY = 20;
  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = maxVal - minVal || Math.max(1, maxVal * 0.1);

  const coords = points.map((pt, i) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = padY + ((maxVal - pt.value) / range) * (height - padY * 2);
    return { ...pt, x, y };
  });

  const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${height - padY} L ${coords[0].x} ${height - padY} Z`
      : '';

  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1];
  const deltaPercent =
    activePoint.prevConverted && activePoint.prevConverted > 0
      ? Number((((activePoint.value - activePoint.prevConverted) / activePoint.prevConverted) * 100).toFixed(1))
      : null;

  return (
    <div className="border border-slate-200 rounded-lg bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-4 mb-3">
        <div>
          <p className="text-xs font-medium text-slate-500">Observed Price Movement</p>
          <p className="text-lg font-semibold text-slate-900 tabular-nums">
            {formatMoney(activePoint.value, displayCurrency, currencies)}
            <span className="ml-2 text-xs font-normal text-slate-500">{activePoint.date}</span>
            {deltaPercent !== null && deltaPercent !== 0 ? (
              <span
                className={`ml-2 text-xs font-medium ${
                  deltaPercent < 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {deltaPercent > 0 ? `+${deltaPercent}%` : `${deltaPercent}%`}
              </span>
            ) : null}
          </p>
        </div>
        <div className="text-right text-xs text-slate-500 tabular-nums">
          <span>Low: {formatMoney(minVal, displayCurrency, currencies)}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span>High: {formatMoney(maxVal, displayCurrency, currencies)}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40 overflow-visible"
        role="img"
        aria-label="Historical price movement line chart"
      >
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#E2E8F0" strokeDasharray="3 3" />
        <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#F1F5F9" />
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#E2E8F0" />

        {areaPath ? <path d={areaPath} fill="rgba(4, 120, 87, 0.08)" /> : null}
        {coords.length > 1 ? (
          <path d={linePath} fill="none" stroke="#047857" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        ) : null}

        {coords.map((c, idx) => (
          <g key={c.id}>
            <circle
              cx={c.x}
              cy={c.y}
              r={hoveredIdx === idx ? 5.5 : 4}
              fill={hoveredIdx === idx ? '#065F46' : '#FFFFFF'}
              stroke="#047857"
              strokeWidth="2"
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
          </g>
        ))}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100 tabular-nums">
        <span>
          Source: <strong className="font-medium text-slate-700">{activePoint.source}</strong> · Orig:{' '}
          {formatMoney(activePoint.rawNewPrice, activePoint.originalCurrency, currencies)}
          {activePoint.rawPrevPrice !== null && activePoint.rawPrevPrice !== undefined
            ? ` (prev ${formatMoney(activePoint.rawPrevPrice, activePoint.originalCurrency, currencies)})`
            : ''}
        </span>
        {activePoint.availabilityBefore || activePoint.availabilityAfter ? (
          <span>
            Stock: {(activePoint.availabilityBefore ?? 'unknown').replace(/_/g, ' ')} →{' '}
            {(activePoint.availabilityAfter ?? 'in_stock').replace(/_/g, ' ')}
          </span>
        ) : (
          <span>
            {points[0].date} – {points[points.length - 1].date}
          </span>
        )}
      </div>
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
    <div className="border border-slate-200 rounded-lg bg-white p-5">
      <h3 className="text-sm font-semibold text-slate-900 mb-4">Category Distribution (Observed Listings)</h3>
      <div className="space-y-3">
        {data.map((item) => {
          const pct = Math.round((item.listings / maxListings) * 100);
          return (
            <div key={item.category}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-slate-700">{item.category}</span>
                <span className="text-slate-500 tabular-nums">
                  {item.products} {item.products === 1 ? 'product' : 'products'} · {item.listings} {item.listings === 1 ? 'listing' : 'listings'}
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
