import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FlaskConical,
  Play,
  Power,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  TestTube2,
} from 'lucide-react';
import type {
  ConnectorAccessMode,
  ConnectorAuthConfig,
  ConnectorAuthorizationStatus,
  ConnectorExtractionFormat,
  ConnectorTestResult,
  CountryCode,
  CountryRegion,
  MarketplaceConnector,
  ScanJob,
} from '../../shared/types.ts';
import { formatDataFreshness, formatDateShort } from '../utils/format.ts';

interface ConnectorManagerPanelProps {
  connectors: MarketplaceConnector[];
  countries: CountryRegion[];
  scanJobs: ScanJob[];
  authToken: string;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

type StatusFilter = 'all' | 'connected' | 'awaiting' | 'failed' | 'demo';

const ACCESS_MODE_LABELS: Record<ConnectorAccessMode, string> = {
  official_api: 'Official API',
  authorized_feed: 'Authorised JSON Feed',
  xml_feed: 'XML Feed',
  csv_import: 'CSV Import',
  shopify_integration: 'Shopify Integration',
  woocommerce_integration: 'WooCommerce Integration',
  merchant_feed: 'Merchant-Submitted Feed',
  vendor_portal: 'Direct Vendor Portal',
  authorized_public: 'Authorised Public Endpoint',
};

const FORMAT_LABELS: Record<ConnectorExtractionFormat, string> = {
  official_api_json: 'Official REST API (JSON)',
  json_feed: 'Authorised JSON Feed',
  xml_feed: 'XML Product Feed (RSS / Shopping)',
  csv_url: 'CSV Import Feed',
  shopify_json: 'Shopify (/products.json)',
  woocommerce_store: 'WooCommerce Store API',
  merchant_feed: 'Merchant Feed (Auto JSON/XML/CSV)',
  json_ld: 'Schema.org JSON-LD',
  vendor_portal: 'Vendor Portal / Direct Upload',
};

function isConnectedSource(c: MarketplaceConnector): boolean {
  return c.isEnabled && c.status === 'active' && !c.isDemoSource;
}

function isAwaitingAuthSource(c: MarketplaceConnector): boolean {
  const st = c.compliance?.authorizationStatus;
  return st === 'awaiting_authorization' || st === 'restricted' || (!c.isEnabled && !c.endpointUrl && c.accessMode !== 'vendor_portal');
}

function isFailedSource(c: MarketplaceConnector): boolean {
  return c.status === 'error' || c.consecutiveFailures > 0;
}

export function ConnectorManagerPanel({
  connectors,
  countries,
  scanJobs,
  authToken,
  onRefresh,
  onFeedback,
  onError,
}: ConnectorManagerPanelProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [countryFilter, setCountryFilter] = useState<string>('');
  const [expandedComplianceId, setExpandedComplianceId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Inline edit state
  const [editEndpoint, setEditEndpoint] = useState('');
  const [editFormat, setEditFormat] = useState<ConnectorExtractionFormat>('json_feed');
  const [editAuthType, setEditAuthType] = useState<ConnectorAuthConfig['type']>('none');
  const [editEnvVar, setEditEnvVar] = useState('');
  const [editInterval, setEditInterval] = useState('360');
  const [editRpm, setEditRpm] = useState('10');
  const [editAutoRetry, setEditAutoRetry] = useState(true);
  const [editMaxRetries, setEditMaxRetries] = useState('3');
  const [editBackoff, setEditBackoff] = useState('15');
  const [editAuthStatus, setEditAuthStatus] = useState<ConnectorAuthorizationStatus>('awaiting_authorization');

  // Add Connector form state
  const [newName, setNewName] = useState('');
  const [newCountry, setNewCountry] = useState<CountryCode>('RW');
  const [newMode, setNewMode] = useState<ConnectorAccessMode>('authorized_feed');
  const [newFormat, setNewFormat] = useState<ConnectorExtractionFormat>('json_feed');
  const [newBaseUrl, setNewBaseUrl] = useState('');
  const [newEndpoint, setNewEndpoint] = useState('');
  const [newAuthType, setNewAuthType] = useState<ConnectorAuthConfig['type']>('none');
  const [newEnvVar, setNewEnvVar] = useState('');
  const [newInterval, setNewInterval] = useState('360');
  const [newRpm, setNewRpm] = useState('10');
  const [newMaxRetries, setNewMaxRetries] = useState('3');
  const [newIsDemo, setNewIsDemo] = useState(false);

  // Testing & running state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectorTestResult | null>(null);

  // Aggregate KPI metrics
  const connectedCount = connectors.filter(isConnectedSource).length;
  const demoCount = connectors.filter((c) => c.isDemoSource || c.compliance?.authorizationStatus === 'demo_only').length;
  const awaitingCount = connectors.filter(isAwaitingAuthSource).length;
  const failedCount = connectors.filter(isFailedSource).length;
  const totalImported = connectors.reduce((sum, c) => sum + (c.importedProductCount ?? 0), 0);

  const filteredConnectors = connectors.filter((c) => {
    if (countryFilter && c.countryCode !== countryFilter) return false;
    if (statusFilter === 'connected') return isConnectedSource(c);
    if (statusFilter === 'awaiting') return isAwaitingAuthSource(c);
    if (statusFilter === 'failed') return isFailedSource(c);
    if (statusFilter === 'demo') return Boolean(c.isDemoSource || c.compliance?.authorizationStatus === 'demo_only');
    return true;
  });

  // Aggregate recent connector error logs from both connector state and scanJobs
  const recentErrorLogs: { id: string; connectorName: string; countryCode?: string; level: string; message: string; at: string | null }[] = [];
  for (const job of scanJobs.slice(0, 25)) {
    for (const log of job.logs) {
      if (log.level === 'error' || log.level === 'warn') {
        recentErrorLogs.push({
          id: log.id,
          connectorName: job.connectorName,
          level: log.level,
          message: log.message,
          at: log.createdAt,
        });
      }
    }
  }
  for (const con of connectors) {
    if (con.lastError) {
      recentErrorLogs.push({
        id: `con-err-${con.id}`,
        connectorName: con.name,
        countryCode: con.countryCode,
        level: con.status === 'error' ? 'error' : 'warn',
        message: con.lastError,
        at: con.lastScanAt,
      });
    }
  }

  function startEditing(con: MarketplaceConnector) {
    setEditingId(con.id);
    setEditEndpoint(con.endpointUrl || '');
    setEditFormat(con.extractionConfig?.format ?? 'json_feed');
    setEditAuthType(con.authConfig?.type ?? 'none');
    setEditEnvVar(con.authConfig?.envVarName ?? '');
    setEditInterval(String(con.scanIntervalMinutes || 360));
    setEditRpm(String(con.maxRequestsPerMinute || 10));
    setEditAutoRetry(Boolean(con.autoRetry));
    setEditMaxRetries(String(con.maxRetries ?? 3));
    setEditBackoff(String(con.retryBackoffSeconds ?? 15));
    setEditAuthStatus(con.compliance?.authorizationStatus ?? 'awaiting_authorization');
  }

  async function saveConnectorConfig(e: React.FormEvent, con: MarketplaceConnector) {
    e.preventDefault();
    setBusyId(con.id);
    try {
      const resp = await fetch(`/api/admin/connectors/${encodeURIComponent(con.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          endpointUrl: editEndpoint.trim(),
          scanIntervalMinutes: Number(editInterval),
          maxRequestsPerMinute: Number(editRpm),
          autoRetry: editAutoRetry,
          maxRetries: Number(editMaxRetries),
          retryBackoffSeconds: Number(editBackoff),
          extractionConfig: { ...con.extractionConfig, format: editFormat },
          authConfig:
            editAuthType === 'none'
              ? { type: 'none' }
              : { type: editAuthType, envVarName: editEnvVar.trim() },
          compliance: {
            authorizationStatus: editAuthStatus,
            automatedCollectionPermitted: editAuthStatus === 'authorized' || editAuthStatus === 'demo_only',
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update connector.');
      setEditingId(null);
      await onRefresh();
      onFeedback(`Saved configuration for "${con.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save connector settings.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleEnabled(con: MarketplaceConnector) {
    setBusyId(con.id);
    try {
      const resp = await fetch(`/api/admin/connectors/${encodeURIComponent(con.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ isEnabled: !con.isEnabled }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Cannot change connector enabled state.');
      await onRefresh();
      onFeedback(`${con.name} ${!con.isEnabled ? 'enabled' : 'paused'}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to toggle connector.');
    } finally {
      setBusyId(null);
    }
  }

  async function runDryRunTest(con: MarketplaceConnector, useAuthorizedFixture: boolean) {
    setBusyId(con.id);
    try {
      const resp = await fetch(`/api/admin/connectors/${encodeURIComponent(con.id)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ useAuthorizedFixture }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Connector test failed.');
      setTestResult(json.result as ConnectorTestResult);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Connector test failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function runLiveSync(con: MarketplaceConnector) {
    setBusyId(con.id);
    try {
      const resp = await fetch('/api/scanner/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ connectorId: con.id }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Sync failed.');
      await onRefresh();
      onFeedback(
        `Sync job ${json.job.id} (${json.job.status}) for ${con.name}: ${json.job.productsDiscovered} new, ${json.job.productsUpdated} updated.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Sync execution failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function registerConnector(e: React.FormEvent) {
    e.preventDefault();
    try {
      const resp = await fetch('/api/admin/connectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          name: newName,
          countryCode: newCountry,
          accessMode: newMode,
          baseUrl: newBaseUrl,
          endpointUrl: newEndpoint,
          scanIntervalMinutes: Number(newInterval),
          maxRequestsPerMinute: Number(newRpm),
          autoRetry: true,
          maxRetries: Number(newMaxRetries),
          retryBackoffSeconds: 15,
          isDemoSource: newIsDemo,
          extractionConfig: { format: newFormat },
          authConfig:
            newAuthType === 'none'
              ? { type: 'none' }
              : { type: newAuthType, envVarName: newEnvVar.trim() },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to register connector.');
      setNewName('');
      setNewBaseUrl('');
      setNewEndpoint('');
      setNewEnvVar('');
      setNewAuthType('none');
      setNewIsDemo(false);
      await onRefresh();
      onFeedback(`Registered "${json.connector.name}" (${json.connector.id}). Test with authorised data before enabling.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to register connector.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Connected Sources</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">{connectedCount}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">+ {demoCount} DEMO verification feed</p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Awaiting Authorisation</p>
          <p className="text-2xl font-bold text-amber-700 tabular-nums mt-1">{awaitingCount}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Disabled until written approval</p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Failed Connections</p>
          <p className="text-2xl font-bold text-red-700 tabular-nums mt-1">{failedCount}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{recentErrorLogs.length} logged notices/errors</p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Products Imported</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{totalImported}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Across {connectors.length} regional sources</p>
        </div>
      </div>

      {/* Main Connector Management Directory */}
      <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              East African Marketplace Connector Architecture
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compliance-gated ingestion for RW, KE, UG, TZ, BI & CD. Never scrapes restricted sites; test every connector before activation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', `All (${connectors.length})`],
                ['connected', `Connected (${connectedCount})`],
                ['awaiting', `Awaiting Auth (${awaitingCount})`],
                ['failed', `Failed (${failedCount})`],
                ['demo', `DEMO (${demoCount})`],
              ] as [StatusFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
            <select
              aria-label="Filter connectors by country"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="">All Countries</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {filteredConnectors.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No marketplace connectors match the active status or country filter.
            </div>
          ) : (
            filteredConnectors.map((con) => {
              const freshness = formatDataFreshness(con.lastSuccessAt, con.scanIntervalMinutes);
              const authStatus = con.compliance?.authorizationStatus ?? 'awaiting_authorization';
              const isComplianceOpen = expandedComplianceId === con.id;
              const isEditing = editingId === con.id;
              const isBusy = busyId === con.id;

              return (
                <div key={con.id} className="p-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{con.name}</span>
                        <span className="text-[11px] font-mono px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded">
                          {con.countryCode}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">{con.id}</span>

                        {con.isDemoSource || authStatus === 'demo_only' ? (
                          <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 rounded">
                            DEMO
                          </span>
                        ) : null}

                        {authStatus === 'authorized' && con.isEnabled ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                            <ShieldCheck className="w-3 h-3" />
                            Connected
                          </span>
                        ) : authStatus === 'restricted' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-800 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                            <ShieldAlert className="w-3 h-3" />
                            Restricted
                          </span>
                        ) : authStatus === 'awaiting_authorization' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                            <Clock className="w-3 h-3" />
                            Awaiting Authorisation
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                            {con.isEnabled ? con.status : 'Disabled'}
                          </span>
                        )}

                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                            freshness.tone === 'fresh'
                              ? 'bg-emerald-50 text-emerald-700'
                              : freshness.tone === 'aging'
                                ? 'bg-amber-50 text-amber-700'
                                : freshness.tone === 'stale'
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          Freshness: {freshness.label}
                        </span>

                        {con.lastTestPassed ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3 h-3" />
                            Tested
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">Untested</span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600">{con.statusNote}</p>

                      {/* Technical & Operational Telemetry Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] text-slate-600 tabular-nums">
                        <div>
                          <span className="text-slate-400 block">Adapter & Format</span>
                          <span className="font-medium text-slate-800">
                            {ACCESS_MODE_LABELS[con.accessMode] ?? con.accessMode} ·{' '}
                            {FORMAT_LABELS[con.extractionConfig?.format ?? 'json_feed'] ?? con.extractionConfig?.format}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Products Imported</span>
                          <span className="font-semibold text-slate-900">
                            {con.importedProductCount ?? 0} listings
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Last Successful Sync</span>
                          <span className="font-medium text-slate-800">
                            {formatDateShort(con.lastSuccessAt)} ({freshness.ageText})
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Sync, Rate & Retries</span>
                          <span className="font-medium text-slate-800">
                            Every {con.scanIntervalMinutes >= 60 ? `${Math.round(con.scanIntervalMinutes / 60)}h` : `${con.scanIntervalMinutes}m`} ·{' '}
                            {con.maxRequestsPerMinute}/min · {con.autoRetry ? `${con.maxRetries ?? 3}x retry` : 'no retry'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span>
                          Auth: <strong className="font-mono text-slate-700">{con.authConfig?.type ?? 'none'}</strong>
                          {con.authConfig?.envVarName ? (
                            <>
                              {' '}
                              (<span className="font-mono">{con.authConfig.envVarName}</span>:{' '}
                              <span className={con.authConfig.configured ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                                {con.authConfig.configured ? 'set' : 'unset'}
                              </span>
                              )
                            </>
                          ) : null}
                        </span>
                        <span>
                          Endpoint:{' '}
                          <span className="font-mono text-slate-700">
                            {con.endpointUrl || 'Not configured'}
                          </span>
                        </span>
                      </div>

                      {con.lastError ? (
                        <p className="text-[11px] text-red-700 bg-red-50/70 border border-red-100 rounded px-2.5 py-1.5">
                          <strong>Last Error:</strong> {con.lastError}
                          {con.consecutiveFailures > 0 ? ` (${con.consecutiveFailures} consecutive failures)` : ''}
                        </p>
                      ) : null}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedComplianceId(isComplianceOpen ? null : con.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap"
                      >
                        Compliance
                        {isComplianceOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(con))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        Config
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runDryRunTest(con, true)}
                        title="Validate adapter with authorised DEMO test payload before enabling"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg whitespace-nowrap"
                      >
                        <TestTube2 className="w-3.5 h-3.5" />
                        Test Sample
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runDryRunTest(con, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg whitespace-nowrap"
                      >
                        <FlaskConical className="w-3.5 h-3.5" />
                        Test Live
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => toggleEnabled(con)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap disabled:opacity-50 ${
                          con.isEnabled
                            ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                            : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {con.isEnabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runLiveSync(con)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Run Sync
                      </button>
                    </div>
                  </div>

                  {/* Expandable 8-Point Compliance Assessment */}
                  {isComplianceOpen && con.compliance ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-semibold text-slate-900">
                          8-Point Source Compliance Assessment — {con.name} ({con.countryCode})
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          Reviewed {formatDateShort(con.compliance.lastReviewedAt)}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">1. Operational Status</span>
                          <span className="font-semibold text-slate-900 capitalize">{con.compliance.operationalStatus}</span>
                          <p className="text-[11px] text-slate-600 mt-0.5">{con.compliance.operationalNote}</p>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">2. Official API</span>
                          <span className="font-semibold text-slate-900">{con.compliance.hasOfficialApi ? 'Available (Restricted/Partner)' : 'No Public API'}</span>
                          <p className="text-[11px] text-slate-600 mt-0.5">{con.compliance.officialApiNote}</p>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">3. Affiliate Programme</span>
                          <span className="font-semibold text-slate-900">{con.compliance.hasAffiliateProgram ? 'Yes' : 'No Public Program'}</span>
                          <p className="text-[11px] text-slate-600 mt-0.5">{con.compliance.affiliateProgramNote}</p>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">4. Merchant Feeds</span>
                          <span className="font-semibold text-slate-900">{con.compliance.hasMerchantFeeds ? 'Supported' : 'Not Publicly Exposed'}</span>
                          <p className="text-[11px] text-slate-600 mt-0.5">{con.compliance.merchantFeedsNote}</p>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">5. Written Permission</span>
                          <span className="font-semibold text-slate-900">
                            {con.compliance.writtenPermissionRequired ? 'Required before activation' : 'Not required (First-party)'}
                          </span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">6. Automated Collection</span>
                          <span className={con.compliance.automatedCollectionPermitted ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                            {con.compliance.automatedCollectionPermitted ? 'Permitted via Feed/API' : 'Not Permitted (No Scraping)'}
                          </span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">7. Images & Descriptions</span>
                          <span className="font-semibold text-slate-900 capitalize">
                            {con.compliance.imagesAndDescriptionsPolicy.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <span className="text-[11px] text-slate-500 block">8. Referral URLs</span>
                          <span className="font-semibold text-slate-900 capitalize">
                            {con.compliance.referralUrlsPolicy.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded px-3 py-2">
                        <strong>Recommended Integration Path:</strong> {con.compliance.recommendedIntegrationPath}
                      </p>
                    </div>
                  ) : null}

                  {/* Inline Configuration Editor */}
                  {isEditing ? (
                    <form
                      onSubmit={(e) => saveConnectorConfig(e, con)}
                      className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
                    >
                      <h4 className="font-semibold text-slate-900">Configure Connector — {con.name}</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Authorised Feed / API Endpoint URL
                          </label>
                          <input
                            type="url"
                            value={editEndpoint}
                            onChange={(e) => setEditEndpoint(e.target.value)}
                            placeholder="https://partner.example.co.ke/products.xml"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Authorisation Status
                          </label>
                          <select
                            value={editAuthStatus}
                            onChange={(e) => setEditAuthStatus(e.target.value as ConnectorAuthorizationStatus)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            <option value="awaiting_authorization">Awaiting Authorisation</option>
                            <option value="authorized">Authorised (Permission Confirmed)</option>
                            <option value="restricted">Restricted (Do Not Collect)</option>
                            <option value="demo_only">DEMO Only</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Extraction Format
                          </label>
                          <select
                            value={editFormat}
                            onChange={(e) => setEditFormat(e.target.value as ConnectorExtractionFormat)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            {Object.entries(FORMAT_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Auth Type
                          </label>
                          <select
                            value={editAuthType}
                            onChange={(e) => setEditAuthType(e.target.value as ConnectorAuthConfig['type'])}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            <option value="none">None</option>
                            <option value="bearer_env">Bearer Token (Env Var)</option>
                            <option value="header_env">Header API Key (Env Var)</option>
                            <option value="query_env">Query Param (Env Var)</option>
                            <option value="basic_env">Basic Auth (Env Var)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Server Secret Env Var
                          </label>
                          <input
                            value={editEnvVar}
                            disabled={editAuthType === 'none'}
                            onChange={(e) => setEditEnvVar(e.target.value.toUpperCase())}
                            placeholder="PARTNER_API_TOKEN"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Sync Interval (minutes)
                          </label>
                          <input
                            type="number"
                            min={15}
                            value={editInterval}
                            onChange={(e) => setEditInterval(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Rate Limit (req / min)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={editRpm}
                            onChange={(e) => setEditRpm(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                          />
                        </div>
                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <label className="block text-[11px] font-medium text-slate-700 mb-1">
                              Max Retries
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={6}
                              value={editMaxRetries}
                              onChange={(e) => setEditMaxRetries(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                            />
                          </div>
                          <div className="flex-1">
                            <label className="block text-[11px] font-medium text-slate-700 mb-1">
                              Backoff (s)
                            </label>
                            <input
                              type="number"
                              min={5}
                              max={300}
                              value={editBackoff}
                              onChange={(e) => setEditBackoff(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={editAutoRetry}
                            onChange={(e) => setEditAutoRetry(e.target.checked)}
                          />
                          Enable exponential backoff auto-retry on transient HTTP 429/5xx errors
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Connector Test Verification Result */}
      {testResult ? (
        <div
          className={`border rounded-xl p-5 space-y-3 ${
            testResult.reachable
              ? 'bg-emerald-50/60 border-emerald-200'
              : 'bg-amber-50/60 border-amber-200'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-slate-700" />
                Connector Verification Result — {testResult.connectorName}
                {testResult.testMode === 'authorized_sample_payload' ? (
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 rounded">
                    DEMO Sample Dry-Run
                  </span>
                ) : null}
              </h3>
              <p className="text-xs text-slate-700 mt-1">{testResult.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setTestResult(null)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs bg-white/80 p-3 rounded-lg border border-slate-200">
            <div>
              <span className="text-slate-500 block">Status</span>
              <span className="font-semibold text-slate-900">{testResult.reachable ? 'Passed' : 'Failed / Blocked'}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Adapter</span>
              <span className="font-semibold text-slate-900 truncate block">{testResult.adapterUsed ?? 'Standard'}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Robots Policy</span>
              <span className="font-semibold text-slate-900">
                {testResult.robotsAllowed ? 'Permitted' : 'Blocked'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">HTTP Status</span>
              <span className="font-semibold text-slate-900 tabular-nums">{testResult.httpStatus ?? '—'}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Extracted Items</span>
              <span className="font-semibold text-slate-900 tabular-nums">{testResult.extractedCount}</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-600">{testResult.robotsReason}</p>
          {testResult.sampleItems.length > 0 ? (
            <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
              {testResult.sampleItems.map((sample) => (
                <div key={sample.externalId} className="px-3 py-2 flex items-center justify-between gap-4">
                  <span className="font-medium text-slate-900 truncate">{sample.title}</span>
                  <span className="font-mono text-slate-700 whitespace-nowrap tabular-nums">
                    {sample.price.toLocaleString()} {sample.currency} · {sample.availability}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Connector Error & Warning Logs */}
      <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Connector Error & Compliance Logs</h3>
          <span className="text-xs text-slate-500 tabular-nums">{recentErrorLogs.length} entries</span>
        </div>
        <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
          {recentErrorLogs.length === 0 ? (
            <p className="p-4 text-slate-500">No connector errors recorded.</p>
          ) : (
            recentErrorLogs.slice(0, 20).map((entry) => (
              <div key={entry.id} className="px-5 py-2.5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span
                    className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded mr-2 ${
                      entry.level === 'error'
                        ? 'bg-red-100 text-red-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span className="font-semibold text-slate-900">{entry.connectorName}</span>
                  {entry.countryCode ? (
                    <span className="text-slate-400 font-mono ml-1">[{entry.countryCode}]</span>
                  ) : null}
                  <p className="text-slate-600 mt-0.5">{entry.message}</p>
                </div>
                <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                  {formatDateShort(entry.at)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Register New Modular Connector Form */}
      <form onSubmit={registerConnector} className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Register Authorised Marketplace Source</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            New external connectors register as disabled (Awaiting Authorisation) until compliance is confirmed and a dry-run test passes.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label htmlFor="c-name" className="block text-xs font-medium text-slate-700 mb-1">
              Marketplace / Retailer Name
            </label>
            <input
              id="c-name"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nairobi Electronics Shopify Store"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="c-country" className="block text-xs font-medium text-slate-700 mb-1">
              Country Market
            </label>
            <select
              id="c-country"
              value={newCountry}
              onChange={(e) => setNewCountry(e.target.value as CountryCode)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="c-mode" className="block text-xs font-medium text-slate-700 mb-1">
              Connector Type
            </label>
            <select
              id="c-mode"
              value={newMode}
              onChange={(e) => {
                const mode = e.target.value as ConnectorAccessMode;
                setNewMode(mode);
                if (mode === 'xml_feed') setNewFormat('xml_feed');
                else if (mode === 'csv_import') setNewFormat('csv_url');
                else if (mode === 'shopify_integration') setNewFormat('shopify_json');
                else if (mode === 'woocommerce_integration') setNewFormat('woocommerce_store');
                else if (mode === 'official_api') setNewFormat('official_api_json');
                else if (mode === 'merchant_feed') setNewFormat('merchant_feed');
                else if (mode === 'vendor_portal') setNewFormat('vendor_portal');
                else setNewFormat('json_feed');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="official_api">Official API</option>
              <option value="authorized_feed">Authorised JSON Feed</option>
              <option value="xml_feed">XML Feed</option>
              <option value="csv_import">CSV Import</option>
              <option value="shopify_integration">Shopify Integration</option>
              <option value="woocommerce_integration">WooCommerce Integration</option>
              <option value="merchant_feed">Merchant-Submitted Product Feed</option>
              <option value="vendor_portal">Direct Vendor Portal</option>
            </select>
          </div>
          <div>
            <label htmlFor="c-base" className="block text-xs font-medium text-slate-700 mb-1">
              Base Store URL
            </label>
            <input
              id="c-base"
              type="url"
              required
              value={newBaseUrl}
              onChange={(e) => setNewBaseUrl(e.target.value)}
              placeholder="https://store.example.co.ke"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="c-ep" className="block text-xs font-medium text-slate-700 mb-1">
              Authorised Endpoint URL (optional)
            </label>
            <input
              id="c-ep"
              type="url"
              value={newEndpoint}
              onChange={(e) => setNewEndpoint(e.target.value)}
              placeholder="https://store.example.co.ke/products.json"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="c-format" className="block text-xs font-medium text-slate-700 mb-1">
              Parser Format
            </label>
            <select
              id="c-format"
              value={newFormat}
              onChange={(e) => setNewFormat(e.target.value as ConnectorExtractionFormat)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {Object.entries(FORMAT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="c-auth" className="block text-xs font-medium text-slate-700 mb-1">
              Authentication Mode
            </label>
            <select
              id="c-auth"
              value={newAuthType}
              onChange={(e) => setNewAuthType(e.target.value as ConnectorAuthConfig['type'])}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="none">No Secret / Authorised Feed</option>
              <option value="bearer_env">Bearer Token (Env Var)</option>
              <option value="header_env">Custom Header Key (Env Var)</option>
              <option value="query_env">Query Parameter (Env Var)</option>
              <option value="basic_env">Basic Auth (Env Var)</option>
            </select>
          </div>
          <div>
            <label htmlFor="c-interval" className="block text-xs font-medium text-slate-700 mb-1">
              Sync Frequency (minutes)
            </label>
            <input
              id="c-interval"
              type="number"
              min={15}
              value={newInterval}
              onChange={(e) => setNewInterval(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="c-rpm" className="block text-xs font-medium text-slate-700 mb-1">
                Rate/min
              </label>
              <input
                id="c-rpm"
                type="number"
                min={1}
                max={120}
                value={newRpm}
                onChange={(e) => setNewRpm(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="c-retries" className="block text-xs font-medium text-slate-700 mb-1">
                Max Retries
              </label>
              <input
                id="c-retries"
                type="number"
                min={1}
                max={6}
                value={newMaxRetries}
                onChange={(e) => setNewMaxRetries(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>
          {newAuthType !== 'none' ? (
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="c-env" className="block text-xs font-medium text-slate-700 mb-1">
                Server Environment Variable Name (secrets stay strictly on the server)
              </label>
              <input
                id="c-env"
                required
                value={newEnvVar}
                onChange={(e) => setNewEnvVar(e.target.value.toUpperCase())}
                placeholder="PARTNER_STORE_API_TOKEN"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={newIsDemo}
              onChange={(e) => setNewIsDemo(e.target.checked)}
            />
            Mark source as DEMO (all imported listings visibly tagged DEMO)
          </label>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            Register Marketplace Connector
          </button>
        </div>
      </form>
    </div>
  );
}
