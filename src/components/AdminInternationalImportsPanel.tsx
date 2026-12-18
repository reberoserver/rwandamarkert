import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Globe,
  Play,
  ShieldCheck,
} from 'lucide-react';
import type {
  EastAfricaImportCountry,
  InternationalCategory,
  InternationalCountryImportConfig,
  InternationalSupplier,
  InternationalSyncLog,
} from '../../shared/types.ts';
import { formatDateShort, safeExternalHref } from '../utils/format.ts';

interface AdminImportsOverview {
  suppliers: InternationalSupplier[];
  categories: InternationalCategory[];
  countryConfigs: InternationalCountryImportConfig[];
  totalProducts: number;
  syncLogs: InternationalSyncLog[];
}

interface AdminInternationalImportsPanelProps {
  authToken: string;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshStorefront?: () => Promise<void>;
}

export function AdminInternationalImportsPanel({
  authToken,
  onFeedback,
  onError,
  onRefreshStorefront,
}: AdminInternationalImportsPanelProps) {
  const [data, setData] = useState<AdminImportsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncCountry, setSyncCountry] = useState<EastAfricaImportCountry>('RW');
  const [syncKeywords, setSyncKeywords] = useState('electronics');

  // Supplier credential env-var editor
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [editAppKeyEnv, setEditAppKeyEnv] = useState('');
  const [editAppSecretEnv, setEditAppSecretEnv] = useState('');
  const [editTrackingEnv, setEditTrackingEnv] = useState('');
  const [editEndpointUrl, setEditEndpointUrl] = useState('');

  // New category form
  const [newCatName, setNewCatName] = useState('');
  const [newCatAeId, setNewCatAeId] = useState('');

  // Country import cost editor
  const [editingCountry, setEditingCountry] = useState<EastAfricaImportCountry | null>(null);
  const [editDuty, setEditDuty] = useState('25');
  const [editVat, setEditVat] = useState('18');
  const [editOtherUsd, setEditOtherUsd] = useState('12');
  const [editOtherLabel, setEditOtherLabel] = useState('');
  const [editDeMinimis, setEditDeMinimis] = useState('0');
  const [editCustomsNotes, setEditCustomsNotes] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/imports/overview', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load international imports admin data.');
      setData(json as AdminImportsOverview);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load international imports configuration.');
    } finally {
      setLoading(false);
    }
  }, [authToken, onError]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function toggleSupplier(sup: InternationalSupplier) {
    setBusyId(sup.id);
    try {
      const resp = await fetch(`/api/admin/imports/suppliers/${encodeURIComponent(sup.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ isEnabled: !sup.isEnabled }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to update supplier status.');
      await loadOverview();
      if (onRefreshStorefront) await onRefreshStorefront();
      onFeedback(`${json.supplier.name} is now ${json.supplier.isEnabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to toggle supplier.');
    } finally {
      setBusyId(null);
    }
  }

  function startEditSupplier(sup: InternationalSupplier) {
    setEditingSupplierId(sup.id);
    setEditAppKeyEnv(sup.credentialConfig.appKeyEnvVar);
    setEditAppSecretEnv(sup.credentialConfig.appSecretEnvVar);
    setEditTrackingEnv(sup.credentialConfig.trackingIdEnvVar);
    setEditEndpointUrl(sup.endpointUrl || '');
  }

  async function saveSupplierConfig(e: React.FormEvent, sup: InternationalSupplier) {
    e.preventDefault();
    setBusyId(sup.id);
    try {
      const resp = await fetch(`/api/admin/imports/suppliers/${encodeURIComponent(sup.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          appKeyEnvVar: editAppKeyEnv.trim().toUpperCase(),
          appSecretEnvVar: editAppSecretEnv.trim().toUpperCase(),
          trackingIdEnvVar: editTrackingEnv.trim().toUpperCase(),
          endpointUrl: sup.supplierType === 'authorized_affiliate_feed' ? editEndpointUrl.trim() : undefined,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save supplier credentials configuration.');
      setEditingSupplierId(null);
      await loadOverview();
      onFeedback(`Saved server environment variable mapping for "${json.supplier.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save supplier configuration.');
    } finally {
      setBusyId(null);
    }
  }

  async function testSupplier(sup: InternationalSupplier) {
    setBusyId(sup.id);
    try {
      const resp = await fetch(`/api/admin/imports/suppliers/${encodeURIComponent(sup.id)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ destinationCountry: syncCountry, verifyLiveApi: true }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Adapter test failed.');
      await loadOverview();
      if (json.passed) {
        onFeedback(json.message);
      } else {
        onError(json.message);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Adapter test failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function syncSupplier(sup: InternationalSupplier) {
    setBusyId(sup.id);
    try {
      const resp = await fetch(`/api/admin/imports/suppliers/${encodeURIComponent(sup.id)}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          destinationCountry: syncCountry,
          keywords: syncKeywords,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Supplier sync failed.');
      await loadOverview();
      if (onRefreshStorefront) await onRefreshStorefront();
      if (json.log?.status === 'missing_credentials') {
        onError(json.log.message);
      } else {
        onFeedback(json.log?.message || 'Supplier sync finished.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Supplier sync failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const resp = await fetch('/api/admin/imports/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          name: newCatName.trim(),
          aliexpressCategoryId: newCatAeId.trim() || undefined,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to add category.');
      setNewCatName('');
      setNewCatAeId('');
      await loadOverview();
      if (onRefreshStorefront) await onRefreshStorefront();
      onFeedback(`Added international category "${json.category.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to add category.');
    }
  }

  async function toggleCategory(cat: InternationalCategory) {
    try {
      const resp = await fetch(`/api/admin/imports/categories/${encodeURIComponent(cat.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ isActive: !cat.isActive }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update category.');
      await loadOverview();
      if (onRefreshStorefront) await onRefreshStorefront();
      onFeedback(`Updated category "${cat.name}" (${json.category.isActive ? 'Active' : 'Hidden'}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update category.');
    }
  }

  function startEditCountry(cfg: InternationalCountryImportConfig) {
    setEditingCountry(cfg.countryCode);
    setEditDuty(String(cfg.importDutyPercent));
    setEditVat(String(cfg.vatPercent));
    setEditOtherUsd(String(cfg.otherFeesUsd));
    setEditOtherLabel(cfg.otherFeesLabel);
    setEditDeMinimis(String(cfg.deMinimisThresholdUsd));
    setEditCustomsNotes(cfg.customsNotes);
  }

  async function saveCountryImportConfig(e: React.FormEvent, code: EastAfricaImportCountry) {
    e.preventDefault();
    try {
      const resp = await fetch(`/api/admin/imports/countries/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          importDutyPercent: Number(editDuty),
          vatPercent: Number(editVat),
          otherFeesUsd: Number(editOtherUsd),
          otherFeesLabel: editOtherLabel,
          deMinimisThresholdUsd: Number(editDeMinimis),
          customsNotes: editCustomsNotes,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save import cost assumptions.');
      setEditingCountry(null);
      await loadOverview();
      onFeedback(`Updated import duty, VAT, and clearance fees for ${json.countryConfig.countryName}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save country import config.');
    }
  }

  async function toggleCountryEnabled(cfg: InternationalCountryImportConfig) {
    try {
      const resp = await fetch(`/api/admin/imports/countries/${encodeURIComponent(cfg.countryCode)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ isEnabled: !cfg.isEnabled }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update country status.');
      await loadOverview();
      if (onRefreshStorefront) await onRefreshStorefront();
      onFeedback(`International imports for ${cfg.countryName} are now ${json.countryConfig.isEnabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to toggle destination country.');
    }
  }

  if (loading || !data) {
    return <div className="h-64 bg-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Active Suppliers</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {data.suppliers.filter((s) => s.isEnabled).length} / {data.suppliers.length}
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Imported Products</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.totalProducts}</p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Enabled Destinations</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {data.countryConfigs.filter((c) => c.isEnabled).length} / {data.countryConfigs.length}
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-xl p-4">
          <p className="text-xs text-slate-500">Sync Events</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.syncLogs.length}</p>
        </div>
      </div>

      {/* 1. International Suppliers & Official AliExpress Affiliate Adapter */}
      <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-700" />
              International Affiliate Suppliers &amp; Credentials
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Credentials are referenced solely by server environment variable names — secrets are never saved in the database or exposed to the browser.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Test or sync target country"
              value={syncCountry}
              onChange={(e) => setSyncCountry(e.target.value as EastAfricaImportCountry)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              {data.countryConfigs.map((c) => (
                <option key={c.countryCode} value={c.countryCode}>
                  Target: {c.countryName} ({c.countryCode})
                </option>
              ))}
            </select>
            <input
              value={syncKeywords}
              onChange={(e) => setSyncKeywords(e.target.value)}
              placeholder="Sync keywords"
              className="w-36 px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-700"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {data.suppliers.map((sup) => {
            const portalHref = safeExternalHref(sup.portalUrl);
            const isEditing = editingSupplierId === sup.id;

            return (
              <div key={sup.id} className="p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{sup.name}</span>
                      {sup.isDemo ? (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-950 border border-amber-300 rounded">
                          DEMO
                        </span>
                      ) : null}
                      <span
                        className={`text-xs font-medium ${
                          sup.status === 'active'
                            ? 'text-emerald-700'
                            : sup.status === 'error'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        · {sup.status.replace(/_/g, ' ')}
                      </span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        · {sup.productCount} products
                      </span>
                    </div>

                    <p className="text-xs text-slate-600">{sup.statusNote}</p>

                    {!sup.isDemo ? (
                      <div className="text-[11px] font-mono text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                        {sup.credentialConfig.appKeyEnvVar ? (
                          <span className={sup.credentialConfig.appKeyConfigured ? 'text-emerald-700' : 'text-amber-800'}>
                            {sup.credentialConfig.appKeyEnvVar}: {sup.credentialConfig.appKeyConfigured ? 'Configured' : 'Missing'}
                          </span>
                        ) : null}
                        {sup.credentialConfig.appSecretEnvVar ? (
                          <span className={sup.credentialConfig.appSecretConfigured ? 'text-emerald-700' : 'text-amber-800'}>
                            {sup.credentialConfig.appSecretEnvVar}: {sup.credentialConfig.appSecretConfigured ? 'Configured' : 'Missing'}
                          </span>
                        ) : null}
                        {sup.credentialConfig.trackingIdEnvVar ? (
                          <span className={sup.credentialConfig.trackingIdConfigured ? 'text-emerald-700' : 'text-amber-800'}>
                            {sup.credentialConfig.trackingIdEnvVar}: {sup.credentialConfig.trackingIdConfigured ? 'Configured' : 'Missing'}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="text-[11px] text-slate-400 tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>Last sync: {formatDateShort(sup.lastSyncAt)}</span>
                      <span>Last success: {formatDateShort(sup.lastSuccessAt)}</span>
                      {portalHref ? (
                        <a
                          href={portalHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                        >
                          Official Portal <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null}
                    </div>

                    {sup.lastError ? (
                      <p className="text-[11px] text-amber-800 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {sup.lastError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!sup.isDemo ? (
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingSupplierId(null) : startEditSupplier(sup))}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        {isEditing ? 'Close' : 'Credentials'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busyId === sup.id}
                      onClick={() => testSupplier(sup)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      Test Adapter
                    </button>
                    <button
                      type="button"
                      disabled={busyId === sup.id}
                      onClick={() => syncSupplier(sup)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Sync
                    </button>
                    <button
                      type="button"
                      disabled={busyId === sup.id}
                      onClick={() => toggleSupplier(sup)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                        sup.isEnabled
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {sup.isEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                </div>

                {/* Official AliExpress Capabilities & Compliance Reference */}
                {sup.supplierType === 'aliexpress_iop' ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1.5">
                    <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      Official AliExpress Open Platform (IOP) Specification
                    </p>
                    <p className="text-slate-600">
                      <strong>Gateway:</strong> <code className="font-mono">{sup.apiGatewayUrl}</code> ·{' '}
                      <strong>Methods:</strong> <code className="font-mono">{sup.capabilities.officialApis.join(', ')}</code>
                    </p>
                    <p className="text-slate-600">
                      <strong>Authorisation:</strong> {sup.capabilities.authorizationRequirements}
                    </p>
                    <p className="text-slate-600">
                      <strong>Images &amp; Affiliate Links:</strong> {sup.capabilities.imageUsagePolicy}
                    </p>
                  </div>
                ) : null}

                {/* Secure Env-Var Mapping Editor */}
                {isEditing ? (
                  <form
                    onSubmit={(e) => saveSupplierConfig(e, sup)}
                    className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                  >
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">App Key / Token Env Var</label>
                      <input
                        value={editAppKeyEnv}
                        onChange={(e) => setEditAppKeyEnv(e.target.value.toUpperCase())}
                        placeholder="ALIEXPRESS_APP_KEY"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">App Secret Env Var</label>
                      <input
                        value={editAppSecretEnv}
                        onChange={(e) => setEditAppSecretEnv(e.target.value.toUpperCase())}
                        placeholder="ALIEXPRESS_APP_SECRET"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Tracking ID Env Var</label>
                      <input
                        value={editTrackingEnv}
                        onChange={(e) => setEditTrackingEnv(e.target.value.toUpperCase())}
                        placeholder="ALIEXPRESS_TRACKING_ID"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    {sup.supplierType === 'authorized_affiliate_feed' ? (
                      <div className="sm:col-span-3">
                        <label className="block font-medium text-slate-700 mb-1">Authorised HTTPS Feed URL</label>
                        <input
                          type="url"
                          value={editEndpointUrl}
                          onChange={(e) => setEditEndpointUrl(e.target.value)}
                          placeholder="https://partner.example.com/affiliate-feed.json"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                        />
                      </div>
                    ) : null}
                    <div className="sm:col-span-3 flex items-center justify-between gap-3">
                      <span className="text-[11px] text-slate-500">
                        Only server environment variable names are stored here; set actual secret values in your server runtime environment.
                      </span>
                      <button
                        type="submit"
                        className="px-4 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                      >
                        Save Env Mapping
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Country-Specific Import Cost Assumptions */}
      <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Destination Countries &amp; Indicative Import Cost Assumptions
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure duty rates, VAT/tax rates, and local clearance/handling fees used in the International Imports Landed Cost Estimator.
          </p>
        </div>

        <div className="divide-y divide-slate-100 text-sm">
          {data.countryConfigs.map((cfg) => (
            <div key={cfg.countryCode} className="py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">
                    {cfg.countryName} ({cfg.countryCode}) · {cfg.defaultCurrency}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    Duty: {cfg.importDutyPercent}% · VAT/Tax: {cfg.vatPercent}% · Other fees: ${cfg.otherFeesUsd} USD ({cfg.otherFeesLabel}) · {cfg.taxAuthorityLabel}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      editingCountry === cfg.countryCode ? setEditingCountry(null) : startEditCountry(cfg)
                    }
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg"
                  >
                    {editingCountry === cfg.countryCode ? 'Close' : 'Edit Rates'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleCountryEnabled(cfg)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                      cfg.isEnabled ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {cfg.isEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>

              {editingCountry === cfg.countryCode ? (
                <form
                  onSubmit={(e) => saveCountryImportConfig(e, cfg.countryCode)}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                >
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Import Duty (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={editDuty}
                      onChange={(e) => setEditDuty(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">VAT / Import Tax (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={editVat}
                      onChange={(e) => setEditVat(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Other Fees (USD)</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={editOtherUsd}
                      onChange={(e) => setEditOtherUsd(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">Other Fees Label</label>
                    <input
                      value={editOtherLabel}
                      onChange={(e) => setEditOtherLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">De Minimis Duty Threshold (USD)</label>
                    <input
                      type="number"
                      step="1"
                      min={0}
                      value={editDeMinimis}
                      onChange={(e) => setEditDeMinimis(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-medium text-slate-700 mb-1">Customs &amp; Clearance Notes</label>
                    <input
                      value={editCustomsNotes}
                      onChange={(e) => setEditCustomsNotes(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      className="px-4 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      Save {cfg.countryName} Import Assumptions
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      {/* 3. International Import Categories */}
      <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
        <h3 className="text-base font-semibold text-slate-900">International Import Categories</h3>
        <form onSubmit={addCategory} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
          <input
            required
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="Category name (e.g. Smart Home & Security)"
            className="sm:col-span-3 px-3 py-2 border border-slate-300 rounded-lg"
          />
          <input
            value={newCatAeId}
            onChange={(e) => setNewCatAeId(e.target.value)}
            placeholder="AliExpress Category ID (optional)"
            className="sm:col-span-2 px-3 py-2 border border-slate-300 rounded-lg font-mono"
          />
          <button
            type="submit"
            className="px-4 py-2 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            Add Category
          </button>
        </form>
        <div className="divide-y divide-slate-100 text-xs">
          {data.categories.map((cat) => (
            <div key={cat.id} className="py-2.5 flex items-center justify-between gap-4">
              <div>
                <span className="font-semibold text-slate-900">{cat.name}</span>
                <span className="text-slate-400 font-mono ml-2">
                  {cat.slug}
                  {cat.aliexpressCategoryId ? ` · AliExpress #${cat.aliexpressCategoryId}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => toggleCategory(cat)}
                className={`px-2.5 py-1 rounded font-medium ${
                  cat.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {cat.isActive ? 'Active' : 'Hidden'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 4. International Sync Logs */}
      <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
        <h3 className="text-base font-semibold text-slate-900">International Supplier Sync Logs</h3>
        <div className="divide-y divide-slate-100 text-xs">
          {data.syncLogs.slice(0, 15).map((log) => (
            <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{log.supplierName}</span>
                  <span className="font-mono text-slate-500">[{log.destinationCountry}]</span>
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      log.status === 'completed'
                        ? 'text-emerald-700'
                        : log.status === 'failed'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {log.status === 'completed' ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}
                    {log.status.replace(/_/g, ' ')}
                  </span>
                  <span className="text-slate-500 tabular-nums">· {log.productsSynced} synced</span>
                </div>
                <p className="text-slate-600">{log.message}</p>
              </div>
              <span className="text-slate-400 whitespace-nowrap tabular-nums">
                {formatDateShort(log.createdAt)} · {log.actorEmail}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
