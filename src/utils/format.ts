import type { CurrencyCode, CurrencyInfo, DataProvenance } from '../../shared/types.ts';

export function convertAmount(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  currencies: CurrencyInfo[],
): number {
  if (from === to) return amount;
  const fromInfo = currencies.find((c) => c.code === from);
  const toInfo = currencies.find((c) => c.code === to);
  if (!fromInfo || !toInfo) return amount;
  const inRwf = amount / fromInfo.rateFromRwf;
  return Number((inRwf * toInfo.rateFromRwf).toFixed(toInfo.decimalPlaces));
}

export function formatMoney(
  amount: number,
  currencyCode: CurrencyCode,
  currencies: CurrencyInfo[],
): string {
  const info = currencies.find((c) => c.code === currencyCode);
  const decimals = info?.decimalPlaces ?? 0;
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return currencyCode === 'USD' ? `$${formatted}` : `${formatted} ${currencyCode}`;
}

export function safeExternalHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // fall through
  }
  return '#';
}

export function formatProvenance(provenance: DataProvenance): string {
  switch (provenance) {
    case 'verified_vendor':
      return 'Verified Vendor';
    case 'authorized_feed':
      return 'Authorized Feed';
    case 'demo_catalog':
      return 'Demo Catalog';
  }
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
