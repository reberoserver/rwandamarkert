import { useEffect, useState } from 'react';
import {
  Play,
  Shield,
  Sparkles,
  CheckCircle2,
  FlaskConical,
  XCircle,
  AlertCircle,
} from 'lucide-react';
import type {
  AuditLogEntry,
  Category,
  ConnectorAuthConfig,
  ConnectorExtractionFormat,
  ConnectorTestResult,
  CountryRegion,
  CurrencyInfo,
  MarketplaceConnector,
  OrderRecord,
  Product,
  ProductListing,
  ProductMatchRecord,
  PublicUser,
  ScanJob,
  SubscriptionPlan,
  SystemSettings,
  Vendor,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney } from '../utils/format.ts';

interface AdminOverviewPayload {
  users: PublicUser[];
  vendors: Vendor[];
  products: Product[];
  listings: ProductListing[];
  connectors: MarketplaceConnector[];
  scanJobs: ScanJob[];
  productMatches: ProductMatchRecord[];
  orders: OrderRecord[];
  auditLogs: AuditLogEntry[];
  categories: Category[];
  currencies: CurrencyInfo[];
  countries: CountryRegion[];
  subscriptionPlans: SubscriptionPlan[];
  settings: SystemSettings;
}

interface AdminDashboardProps {
  user: PublicUser | null;
  authToken: string | null;
  onRequireAuth: () => void;
  onBootstrapRefresh: () => Promise<void>;
}

type AdminSection =
  | 'overview'
  | 'marketplaces'
  | 'scan_history'
  | 'matching'
  | 'vendors'
  | 'products'
  | 'users'
  | 'categories'
  | 'regional'
  | 'settings'
  | 'audit';

export function AdminDashboard({
  user,
  authToken,
  onRequireAuth,
  onBootstrapRefresh,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add Marketplace Connector form
  const [newConnName, setNewConnName] = useState('');
  const [newConnBaseUrl, setNewConnBaseUrl] = useState('');
  const [newConnEndpoint, setNewConnEndpoint] = useState('');
  const [newConnMode, setNewConnMode] = useState<MarketplaceConnector['accessMode']>('authorized_feed');
  const [newConnFormat, setNewConnFormat] = useState<ConnectorExtractionFormat>('json_feed');
  const [newConnAuthType, setNewConnAuthType] = useState<ConnectorAuthConfig['type']>('none');
  const [newConnEnvVar, setNewConnEnvVar] = useState('');

  // Connector dry-run test output
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectorTestResult | null>(null);

  // AI Matching Sandbox
  const [matchTitleA, setMatchTitleA] = useState('Samsung Galaxy S24 Ultra 256GB');
  const [matchTitleB, setMatchTitleB] = useState('Samsung S24 Ultra 256 GB Smartphone');
  const [matchOutput, setMatchOutput] = useState<{
    shouldGroup: boolean;
    confidence: number;
    aiMode: string;
    rationale: string;
    mismatchReason: string | null;
    imageSimilarity?: number | null;
  } | null>(null);

  // New Category
  const [newCategoryName, setNewCategoryName] = useState('');

  const isAdmin = Boolean(user && (user.role === 'admin' || user.role === 'super_admin'));

  async function loadOverview() {
    if (!authToken || !isAdmin) return;
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to load admin console.');
      setData(json as AdminOverviewPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, isAdmin]);

  if (!isAdmin || !authToken || !user) {
    return (
      <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-4">
        <Shield className="w-8 h-8 text-slate-700 mx-auto" />
        <h1 className="text-xl font-bold text-slate-900">Super Admin Governance Console</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Sign in via the Super Admin tab (or complete the first-run Super Admin password claim if not yet configured) to manage connectors, scanners, vendors, and audit logs.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
        >
          Open Super Admin Sign In
        </button>
      </div>
    );
  }

  async function runScanner(connectorId: string) {
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/scanner/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ connectorId }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Scanner failed.');
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(
        `Scan job ${json.job.id} finished (${json.job.status}): ${json.job.productsDiscovered} new, ${json.job.productsUpdated} updated, ${json.job.stockChangesDetected ?? 0} stock updates.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan execution failed.');
    }
  }

  async function testConnectorDryRun(connectorId: string) {
    setError(null);
    setFeedback(null);
    setTestingId(connectorId);
    try {
      const resp = await fetch(`/api/admin/connectors/${encodeURIComponent(connectorId)}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Connector test failed.');
      setTestResult(json.result as ConnectorTestResult);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connector test failed.');
    } finally {
      setTestingId(null);
    }
  }

  async function cancelScanJob(jobId: string) {
    setError(null);
    const resp = await fetch(`/api/scanner/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to cancel scan job.');
      return;
    }
    await loadOverview();
    setFeedback(`Cancellation requested for scan job ${jobId}.`);
  }

  async function addConnector(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/connectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          name: newConnName,
          baseUrl: newConnBaseUrl,
          endpointUrl: newConnEndpoint,
          accessMode: newConnMode,
          extractionConfig: { format: newConnFormat },
          authConfig:
            newConnAuthType === 'none'
              ? { type: 'none' }
              : { type: newConnAuthType, envVarName: newConnEnvVar.trim() },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to add connector.');
      setNewConnName('');
      setNewConnBaseUrl('');
      setNewConnEndpoint('');
      setNewConnEnvVar('');
      setNewConnAuthType('none');
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Added marketplace connector "${json.connector.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add connector.');
    }
  }

  async function testAiMatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const resp = await fetch('/api/ai/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          titleA: matchTitleA,
          descriptionA: matchTitleA,
          titleB: matchTitleB,
          descriptionB: matchTitleB,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Match evaluation failed.');
      setMatchOutput(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Match evaluation failed.');
    }
  }

  async function updateVendor(id: string, verificationStatus: string, internalCheckoutEnabled: boolean) {
    setError(null);
    setFeedback(null);
    const resp = await fetch(`/api/admin/vendors/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ verificationStatus, internalCheckoutEnabled }),
    });
    if (resp.ok) {
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Updated vendor status to ${verificationStatus}.`);
    }
  }

  async function toggleUserActive(targetUser: PublicUser) {
    setError(null);
    const resp = await fetch(`/api/admin/users/${encodeURIComponent(targetUser.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ isActive: !targetUser.isActive }),
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to update user account.');
      return;
    }
    await loadOverview();
    setFeedback(`Updated account status for ${targetUser.email}.`);
  }

  async function moderateListing(id: string, patch: Partial<ProductListing>) {
    const resp = await fetch(`/api/admin/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(patch),
    });
    if (resp.ok) {
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback('Updated listing moderation flags.');
    }
  }

  async function decideMatch(id: string, status: 'approved' | 'rejected') {
    const resp = await fetch(`/api/admin/matches/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ status }),
    });
    if (resp.ok) {
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Product match marked ${status}.`);
    }
  }

  async function toggleCountry(code: string) {
    const resp = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ toggleCountryCode: code }),
    });
    if (resp.ok) {
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Updated regional availability for ${code}.`);
    }
  }

  async function toggleSettingFlag(key: 'internalCheckoutEnabled' | 'schedulerEnabled' | 'sponsoredPlacementEnabled') {
    if (!data) return;
    const resp = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ [key]: !data.settings[key] }),
    });
    if (resp.ok) {
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Updated platform setting ${key}.`);
    }
  }

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    const resp = await fetch('/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ name: newCategoryName }),
    });
    if (resp.ok) {
      setNewCategoryName('');
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback('Category created.');
    }
  }

  const sidebarItems: { id: AdminSection; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'marketplaces', label: 'Marketplaces & Scanner' },
    { id: 'scan_history', label: 'Scan History & Logs' },
    { id: 'matching', label: 'AI Product Matching' },
    { id: 'vendors', label: 'Vendors & Approvals' },
    { id: 'products', label: 'Listings & Moderation' },
    { id: 'users', label: 'Users & Roles' },
    { id: 'categories', label: 'Categories' },
    { id: 'regional', label: 'Currencies & Africa Expansion' },
    { id: 'settings', label: 'Revenue & System Settings' },
    { id: 'audit', label: 'Audit Logs' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-3 border border-slate-200 bg-white rounded-xl p-3 space-y-1">
        <div className="px-3 py-2 mb-2 border-b border-slate-100">
          <p className="text-sm font-semibold text-slate-900">Super Admin Console</p>
          <p className="text-xs text-slate-500 truncate">{user.email}</p>
        </div>
        {sidebarItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setSection(item.id);
              setError(null);
              setFeedback(null);
            }}
            className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              section === item.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </aside>

      <div className="lg:col-span-9 space-y-6">
        {feedback ? (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </div>
        ) : null}
        {error ? (
          <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">
            {error}
          </div>
        ) : null}

        {loading || !data ? (
          <div className="h-64 bg-slate-200 rounded-xl animate-pulse" />
        ) : (
          <>
            {section === 'overview' ? (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">Total Users</p>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.users.length}</p>
                  </div>
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">Vendors</p>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.vendors.length}</p>
                  </div>
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">Active Connectors</p>
                    <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                      {data.connectors.filter((c) => c.status === 'active').length} / {data.connectors.length}
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">Audit Events</p>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.auditLogs.length}</p>
                  </div>
                </div>

                <div className="border border-slate-200 bg-white rounded-xl p-5">
                  <h2 className="text-sm font-semibold text-slate-900 mb-3">Latest Administrative Audit Events</h2>
                  <div className="divide-y divide-slate-100 text-xs">
                    {data.auditLogs.slice(0, 6).map((a) => (
                      <div key={a.id} className="py-2.5 flex items-center justify-between gap-4">
                        <div>
                          <span className="font-mono font-semibold text-slate-800">{a.action}</span>
                          <span className="text-slate-600 ml-2">{a.details}</span>
                        </div>
                        <span className="text-slate-400 whitespace-nowrap">{formatDateShort(a.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {section === 'marketplaces' ? (
              <div className="space-y-6">
                <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h2 className="text-base font-semibold text-slate-900">Marketplace Connectors & Live Scanner</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Inspect health metrics, run non-mutating connector tests, or trigger persistent scan jobs.
                    </p>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {data.connectors.map((con) => (
                      <div key={con.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">{con.name}</span>
                            <span
                              className={`text-xs font-medium ${
                                con.status === 'active'
                                  ? 'text-emerald-700'
                                  : con.status === 'error'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              · {con.status}
                            </span>
                            {con.consecutiveFailures > 0 ? (
                              <span className="text-[11px] font-medium text-red-600">
                                ({con.consecutiveFailures} failures)
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-slate-600">{con.statusNote}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            Mode: {con.accessMode} · Format: {con.extractionConfig?.format ?? 'json_feed'} · Auth:{' '}
                            {con.authConfig?.type ?? 'none'}
                            {con.authConfig?.envVarName ? ` (${con.authConfig.envVarName})` : ''} · Max{' '}
                            {con.maxProductsPerScan} items · {con.maxRequestsPerMinute} req/min
                          </p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            Last scan: {formatDateShort(con.lastScanAt)} · Last success:{' '}
                            {formatDateShort(con.lastSuccessAt)}
                            {con.lastError ? ` · Error: ${con.lastError}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={testingId === con.id}
                            onClick={() => testConnectorDryRun(con.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg whitespace-nowrap"
                          >
                            <FlaskConical className="w-3.5 h-3.5" />
                            {testingId === con.id ? 'Testing...' : 'Test Connector'}
                          </button>
                          <button
                            type="button"
                            onClick={() => runScanner(con.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Run Scan
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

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
                          Connector Test Result — {testResult.connectorName}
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
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-white/80 p-3 rounded-lg border border-slate-200">
                      <div>
                        <span className="text-slate-500 block">Reachable</span>
                        <span className="font-semibold text-slate-900">{testResult.reachable ? 'Yes' : 'No'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Robots Policy</span>
                        <span className="font-semibold text-slate-900">
                          {testResult.robotsAllowed ? 'Permitted' : 'Blocked / Unavailable'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">HTTP Status</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {testResult.httpStatus ?? '—'}
                        </span>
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

                <form onSubmit={addConnector} className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900">Add Marketplace Source</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="c-name" className="block text-xs font-medium text-slate-700 mb-1">
                        Marketplace Name
                      </label>
                      <input
                        id="c-name"
                        required
                        value={newConnName}
                        onChange={(e) => setNewConnName(e.target.value)}
                        placeholder="Kigali Partner Store"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="c-mode" className="block text-xs font-medium text-slate-700 mb-1">
                        Access Mode
                      </label>
                      <select
                        id="c-mode"
                        value={newConnMode}
                        onChange={(e) => setNewConnMode(e.target.value as MarketplaceConnector['accessMode'])}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="authorized_feed">Authorized JSON/CSV Feed</option>
                        <option value="official_api">Official Partner API</option>
                        <option value="authorized_public">Authorized Public Endpoint</option>
                        <option value="csv_import">Remote CSV Import</option>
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
                        value={newConnBaseUrl}
                        onChange={(e) => setNewConnBaseUrl(e.target.value)}
                        placeholder="https://partnerstore.rw"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="c-ep" className="block text-xs font-medium text-slate-700 mb-1">
                        Authorized Endpoint URL (optional)
                      </label>
                      <input
                        id="c-ep"
                        type="url"
                        value={newConnEndpoint}
                        onChange={(e) => setNewConnEndpoint(e.target.value)}
                        placeholder="https://partnerstore.rw/feed.json"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="c-format" className="block text-xs font-medium text-slate-700 mb-1">
                        Extraction Format
                      </label>
                      <select
                        id="c-format"
                        value={newConnFormat}
                        onChange={(e) => setNewConnFormat(e.target.value as ConnectorExtractionFormat)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="json_feed">JSON Product Feed</option>
                        <option value="shopify_json">Shopify /products.json</option>
                        <option value="woocommerce_store">WooCommerce Store API</option>
                        <option value="json_ld">HTML Schema.org JSON-LD</option>
                        <option value="csv_url">Remote CSV Feed</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="c-auth" className="block text-xs font-medium text-slate-700 mb-1">
                        Credential Auth Mode
                      </label>
                      <select
                        id="c-auth"
                        value={newConnAuthType}
                        onChange={(e) => setNewConnAuthType(e.target.value as ConnectorAuthConfig['type'])}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="none">No Secret / Public Authorized</option>
                        <option value="bearer_env">Bearer Token (Env Var)</option>
                        <option value="header_env">Custom Header Key (Env Var)</option>
                        <option value="query_env">Query Parameter Token (Env Var)</option>
                        <option value="basic_env">Basic Auth (Env Var)</option>
                      </select>
                    </div>
                    {newConnAuthType !== 'none' ? (
                      <div className="sm:col-span-2">
                        <label htmlFor="c-env" className="block text-xs font-medium text-slate-700 mb-1">
                          Server Env Variable Name (e.g. PARTNER_STORE_TOKEN — never store secrets directly)
                        </label>
                        <input
                          id="c-env"
                          required
                          value={newConnEnvVar}
                          onChange={(e) => setNewConnEnvVar(e.target.value.toUpperCase())}
                          placeholder="PARTNER_FEED_API_KEY"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    Register Marketplace Connector
                  </button>
                </form>
              </div>
            ) : null}

            {section === 'scan_history' ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Scanner Job Queue, History & Logs</h2>
                <div className="space-y-4">
                  {data.scanJobs.map((job) => (
                    <div key={job.id} className="border border-slate-200 rounded-lg p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-semibold text-slate-900">{job.connectorName}</span>
                          <span className="ml-2 text-xs text-slate-500">
                            ({job.triggerSource} · attempt {job.attemptCount}/{job.maxAttempts})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs font-medium ${
                              job.status === 'completed'
                                ? 'text-emerald-700'
                                : job.status === 'failed' || job.status === 'cancelled'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {job.status} · {formatDateShort(job.startedAt)}
                          </span>
                          {(job.status === 'queued' || job.status === 'running') && !job.cancelRequested ? (
                            <button
                              type="button"
                              onClick={() => cancelScanJob(job.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Cancel
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 tabular-nums">
                        New: {job.productsDiscovered} · Updated: {job.productsUpdated} · Price Changes:{' '}
                        {job.priceChangesDetected} · Stock Changes: {job.stockChangesDetected ?? 0} · Duplicates Skipped:{' '}
                        {job.duplicatesSkipped ?? 0}
                        {job.nextRetryAt ? ` · Retry at: ${formatDateShort(job.nextRetryAt)}` : ''}
                      </p>
                      <div className="bg-slate-50 rounded p-2.5 space-y-1 text-[11px] font-mono text-slate-600">
                        {job.logs.map((l) => (
                          <div key={l.id}>
                            [{l.level.toUpperCase()}] {l.message}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {section === 'matching' ? (
              <div className="space-y-6">
                <form onSubmit={testAiMatch} className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-700" />
                    AI Product Matching & Spec Conflict Verification
                  </h2>
                  <p className="text-xs text-slate-600">
                    Test product equivalence across vendors. Hardware capacity, memory, screen size, weight, volume, and model tier mismatches are strictly blocked from grouping.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="m-a" className="block text-xs font-medium text-slate-700 mb-1">
                        Listing Title A
                      </label>
                      <input
                        id="m-a"
                        required
                        value={matchTitleA}
                        onChange={(e) => setMatchTitleA(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="m-b" className="block text-xs font-medium text-slate-700 mb-1">
                        Listing Title B
                      </label>
                      <input
                        id="m-b"
                        required
                        value={matchTitleB}
                        onChange={(e) => setMatchTitleB(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      Evaluate Product Match
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMatchTitleA('Samsung Galaxy S24 Ultra 256GB');
                        setMatchTitleB('Samsung Galaxy S24 Ultra 512GB');
                      }}
                      className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                    >
                      Load Spec Mismatch Example (256GB vs 512GB)
                    </button>
                  </div>

                  {matchOutput ? (
                    <div
                      className={`p-4 rounded-lg border text-xs space-y-1 ${
                        matchOutput.shouldGroup
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-amber-50 border-amber-200'
                      }`}
                    >
                      <p className="font-semibold text-slate-900">
                        Decision: {matchOutput.shouldGroup ? 'Group Into Canonical Product' : 'Keep Separate (Do Not Merge)'}{' '}
                        · Confidence: {Math.round(matchOutput.confidence * 100)}% · Engine: {matchOutput.aiMode}
                      </p>
                      <p className="text-slate-700">{matchOutput.rationale}</p>
                    </div>
                  ) : null}
                </form>

                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Match Review Queue</h3>
                  <div className="divide-y divide-slate-100 text-sm">
                    {data.productMatches.map((m) => (
                      <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="font-medium text-slate-900">{m.candidateTitle}</p>
                          <p className="text-xs text-slate-500">
                            Confidence: {Math.round(m.confidenceScore * 100)}%
                            {m.imageSimilarity !== null && m.imageSimilarity !== undefined
                              ? ` · Image Similarity: ${Math.round(m.imageSimilarity * 100)}%`
                              : ''}
                            {' · '}Status: {m.status} · {m.rationale}
                            {m.reviewedByEmail ? ` · Reviewed by ${m.reviewedByEmail}` : ''}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => decideMatch(m.id, 'approved')}
                            className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 rounded-lg"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => decideMatch(m.id, 'rejected')}
                            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 rounded-lg"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {section === 'vendors' ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Vendor Registrations & Verification</h2>
                <div className="divide-y divide-slate-100">
                  {data.vendors.map((v) => (
                    <div key={v.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{v.businessName}</p>
                        <p className="text-xs text-slate-500">
                          {v.registrationNumber} · {v.city}, {v.countryCode} · Status: {v.verificationStatus} · Internal Checkout:{' '}
                          {v.internalCheckoutEnabled ? 'Yes' : 'No'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => updateVendor(v.id, 'approved', true)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        >
                          Approve & Enable Checkout
                        </button>
                        <button
                          type="button"
                          onClick={() => updateVendor(v.id, 'rejected', false)}
                          className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {section === 'products' ? (
              <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">Listings Moderation & Sponsored Placements</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2.5 px-4">Listing</th>
                        <th className="py-2.5 px-4">Seller</th>
                        <th className="py-2.5 px-4 text-right">Price</th>
                        <th className="py-2.5 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.listings.map((l) => (
                        <tr key={l.id}>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {l.rawTitle}
                            {l.isReported ? <span className="ml-2 text-red-600 font-semibold">(Reported)</span> : null}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{l.sellerName}</td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {formatMoney(l.currentPrice, l.currencyCode, data.currencies)}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => moderateListing(l.id, { isApproved: !l.isApproved })}
                              className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50"
                            >
                              {l.isApproved ? 'Hide' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              onClick={() => moderateListing(l.id, { isSponsored: !l.isSponsored })}
                              className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50"
                            >
                              {l.isSponsored ? 'Unsponsor' : 'Sponsor'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {section === 'users' ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                <h2 className="text-base font-semibold text-slate-900">Platform Users & Roles ({data.users.length})</h2>
                <div className="divide-y divide-slate-100 text-sm">
                  {data.users.map((u) => (
                    <div key={u.id} className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900">{u.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {u.email} · Role: {u.role}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`text-xs font-medium ${u.isActive ? 'text-emerald-700' : 'text-red-600'}`}>
                          {u.isActive ? 'Active' : 'Suspended'}
                        </span>
                        {u.role !== 'super_admin' ? (
                          <button
                            type="button"
                            onClick={() => toggleUserActive(u)}
                            className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                          >
                            {u.isActive ? 'Suspend' : 'Reactivate'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {section === 'categories' ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Product Categories</h2>
                <form onSubmit={createCategory} className="flex gap-2">
                  <input
                    required
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="New category name..."
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    Add Category
                  </button>
                </form>
                <div className="divide-y divide-slate-100 text-sm">
                  {data.categories.map((c) => (
                    <div key={c.id} className="py-2.5 flex justify-between">
                      <span className="font-medium text-slate-900">{c.name}</span>
                      <span className="text-xs font-mono text-slate-400">{c.slug}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {section === 'regional' ? (
              <div className="space-y-6">
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900">Regional African Market Expansion</h2>
                  <div className="divide-y divide-slate-100 text-sm">
                    {data.countries.map((c) => (
                      <div key={c.code} className="py-3 flex items-center justify-between">
                        <div>
                          <p className="font-medium text-slate-900">
                            {c.name} ({c.code})
                          </p>
                          <p className="text-xs text-slate-500">
                            Default Currency: {c.defaultCurrency} · {c.launchPhase}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={c.code === 'RW'}
                          onClick={() => toggleCountry(c.code)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                            c.isEnabled ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {c.isEnabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Exchange Rates (Normalized to RWF)</h3>
                  <div className="divide-y divide-slate-100 text-xs">
                    {data.currencies.map((curr) => (
                      <div key={curr.code} className="py-2.5 flex justify-between tabular-nums">
                        <span className="font-medium text-slate-900">
                          {curr.code} — {curr.name}
                        </span>
                        <span className="font-mono text-slate-600">
                          1 RWF = {curr.rateFromRwf.toFixed(6)} {curr.code} ({curr.source})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {section === 'settings' ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Revenue Model & Platform Settings</h2>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="border border-slate-200 rounded-lg p-3">
                    <dt className="text-xs text-slate-500">Default Transaction Commission</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums mt-0.5">
                      {data.settings.defaultCommissionPercent}%
                    </dd>
                  </div>
                  <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                    <div>
                      <dt className="text-xs text-slate-500">Internal Checkout Foundation</dt>
                      <dd className="font-semibold text-slate-900 mt-0.5">
                        {data.settings.internalCheckoutEnabled ? 'Enabled' : 'Disabled'}
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSettingFlag('internalCheckoutEnabled')}
                      className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      Toggle
                    </button>
                  </div>
                  <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                    <div>
                      <dt className="text-xs text-slate-500">Background Worker Scheduler</dt>
                      <dd className="font-semibold text-slate-900 mt-0.5">
                        {data.settings.schedulerEnabled ? 'Enabled' : 'Paused'}
                      </dd>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSettingFlag('schedulerEnabled')}
                      className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      Toggle
                    </button>
                  </div>
                  <div className="border border-slate-200 rounded-lg p-3">
                    <dt className="text-xs text-slate-500">Platform Orders Recorded</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums mt-0.5">{data.orders.length}</dd>
                  </div>
                </dl>
              </div>
            ) : null}

            {section === 'audit' ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                <h2 className="text-base font-semibold text-slate-900">Immutable Administrative Audit Trail</h2>
                <div className="divide-y divide-slate-100 text-xs">
                  {data.auditLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                        <span className="text-slate-500 ml-2">by {log.actorEmail}</span>
                        <p className="text-slate-700 mt-0.5">{log.details}</p>
                      </div>
                      <span className="text-slate-400 whitespace-nowrap">{formatDateShort(log.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
