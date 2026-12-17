import type {
  CurrencyCode,
  CurrencyInfo,
  FxProviderConfig,
  FxRateHistoryEntry,
} from '../../shared/types.ts';
import { resolveAndValidateExternalUrl, safeFetchExternal } from '../domain.ts';
import { validateConnectorAuthEnvName } from '../scanner.ts';

export interface ParsedFxPayload {
  baseCurrency: CurrencyCode;
  ratesByCode: Record<string, number>;
  sourceLabel: string;
}

export function isFxStale(
  lastSyncAt: string | null | undefined,
  refreshIntervalMinutes: number,
  nowMs = Date.now(),
): boolean {
  if (!lastSyncAt) return true;
  const parsed = Date.parse(lastSyncAt);
  if (!Number.isFinite(parsed)) return true;
  const intervalMs = Math.max(5, refreshIntervalMinutes || 360) * 60_000;
  return nowMs - parsed >= intervalMs;
}

export function parseFxProviderPayload(
  payload: unknown,
  fallbackBaseCurrency: CurrencyCode,
  providerName: string,
): ParsedFxPayload {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Exchange-rate provider returned an empty or non-JSON response.');
  }

  const obj = payload as Record<string, unknown>;
  if (obj.result === 'error') {
    throw new Error(`FX provider error: ${String(obj['error-type'] ?? obj.error ?? 'Unknown provider error')}`);
  }

  const rawRates =
    (obj.rates && typeof obj.rates === 'object' ? obj.rates : null) ??
    (obj.conversion_rates && typeof obj.conversion_rates === 'object' ? obj.conversion_rates : null) ??
    (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? ((obj.data as Record<string, unknown>).rates ?? obj.data)
      : null);

  if (!rawRates || typeof rawRates !== 'object') {
    throw new Error('Exchange-rate response missing "rates" or "conversion_rates" object.');
  }

  const baseCode = String(obj.base_code ?? obj.base ?? fallbackBaseCurrency ?? 'USD')
    .trim()
    .toUpperCase() as CurrencyCode;

  const ratesByCode: Record<string, number> = {};
  for (const [rawCode, rawVal] of Object.entries(rawRates as Record<string, unknown>)) {
    const code = rawCode.trim().toUpperCase();
    const numeric =
      typeof rawVal === 'number'
        ? rawVal
        : rawVal && typeof rawVal === 'object' && 'value' in (rawVal as Record<string, unknown>)
          ? Number((rawVal as Record<string, unknown>).value)
          : Number(rawVal);

    if (code && Number.isFinite(numeric) && numeric > 0) {
      ratesByCode[code] = numeric;
    }
  }

  if (!ratesByCode[baseCode]) {
    ratesByCode[baseCode] = 1;
  }

  if (Object.keys(ratesByCode).length === 0) {
    throw new Error('Exchange-rate provider response contained zero valid positive numeric rates.');
  }

  return {
    baseCurrency: baseCode,
    ratesByCode,
    sourceLabel: providerName,
  };
}

export function triangulateCurrenciesFromFx(
  parsed: ParsedFxPayload,
  existingCurrencies: CurrencyInfo[],
  syncedAtIso = new Date().toISOString(),
): {
  updatedCurrencies: CurrencyInfo[];
  historyEntries: FxRateHistoryEntry[];
} {
  const rwfPerBase = parsed.ratesByCode['RWF'];
  if (!Number.isFinite(rwfPerBase) || rwfPerBase <= 0) {
    throw new Error(
      `Exchange-rate provider payload is missing a valid rate for base anchor "RWF" (base=${parsed.baseCurrency}).`,
    );
  }

  const updatedCurrencies: CurrencyInfo[] = [];
  const historyEntries: FxRateHistoryEntry[] = [];

  for (const currency of existingCurrencies) {
    const quotePerBase = currency.code === 'RWF' ? rwfPerBase : parsed.ratesByCode[currency.code];
    if (!Number.isFinite(quotePerBase) || quotePerBase <= 0) {
      updatedCurrencies.push(currency);
      continue;
    }

    // 1 base = rwfPerBase RWF and 1 base = quotePerBase QUOTE -> 1 RWF = quotePerBase / rwfPerBase QUOTE
    const rateFromRwf = currency.code === 'RWF' ? 1 : quotePerBase / rwfPerBase;
    updatedCurrencies.push({
      ...currency,
      rateFromRwf,
      source: parsed.sourceLabel,
      updatedAt: syncedAtIso,
    });

    historyEntries.push({
      id: `fxh-${Date.now()}-${currency.code}-${Math.random().toString(36).slice(2, 6)}`,
      baseCurrency: 'RWF',
      quoteCurrency: currency.code,
      rate: rateFromRwf,
      providerName: parsed.sourceLabel,
      fetchedAt: syncedAtIso,
    });
  }

  return { updatedCurrencies, historyEntries };
}

export type FxFetchLike = (url: string, init?: RequestInit) => Promise<globalThis.Response>;

export async function fetchExchangeRatesFromProvider(
  config: FxProviderConfig,
  existingCurrencies: CurrencyInfo[],
  customFetch?: FxFetchLike,
): Promise<{
  updatedCurrencies: CurrencyInfo[];
  historyEntries: FxRateHistoryEntry[];
  syncedAt: string;
  providerStatus: FxProviderConfig['lastStatus'];
  message: string;
}> {
  if (!config.isEnabled) {
    throw new Error('Exchange-rate provider synchronization is currently disabled.');
  }
  if (!config.endpointUrl || !config.endpointUrl.trim()) {
    throw new Error('Exchange-rate provider endpoint URL is not configured.');
  }

  const urlCheck = await resolveAndValidateExternalUrl(config.endpointUrl, { allowLocalhost: false });
  if (!urlCheck.valid) {
    throw new Error(`Blocked FX provider URL: ${urlCheck.reason}`);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': process.env.SCANNER_USER_AGENT || 'RwandaMarketHubFX/2.0',
  };

  if (config.authHeaderEnv?.trim()) {
    const envCheck = validateConnectorAuthEnvName(config.authHeaderEnv);
    if (!envCheck.valid) {
      throw new Error(envCheck.reason ?? 'Invalid FX provider auth env var.');
    }
    const secret = process.env[config.authHeaderEnv.trim()]?.trim();
    if (!secret) {
      throw new Error(`Configured FX API credential "${config.authHeaderEnv}" is not set on server.`);
    }
    headers['Authorization'] = secret.startsWith('Bearer ') ? secret : `Bearer ${secret}`;
  }

  const resp = customFetch
    ? await customFetch(config.endpointUrl, { headers })
    : await safeFetchExternal(
        config.endpointUrl,
        { headers, timeoutMs: 8000 },
        { allowLocalhost: false, maxRedirects: 3 },
      );

  if (!resp.ok) {
    throw new Error(`FX provider responded with HTTP ${resp.status}.`);
  }

  const json = await resp.json();
  const parsed = parseFxProviderPayload(json, config.baseCurrency, config.providerName);
  const syncedAt = new Date().toISOString();
  const { updatedCurrencies, historyEntries } = triangulateCurrenciesFromFx(
    parsed,
    existingCurrencies,
    syncedAt,
  );

  return {
    updatedCurrencies,
    historyEntries,
    syncedAt,
    providerStatus: 'healthy',
    message: `Synced ${historyEntries.length} live currency rates from ${config.providerName}.`,
  };
}
