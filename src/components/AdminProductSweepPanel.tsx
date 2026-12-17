import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Package,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CurrencyInfo,
  InternationalCategory,
  RwandaShippingStatus,
  SweepAnalyticsSummary,
  SweepConfig,
  SweepImportedProduct,
  SweepJob,
  SweepMonitorAlert,
  SweepPublishMode,
  SweepRoundingMode,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney, safeExternalHref } from '../utils/format.ts';
import { useDialogFocus } from '../utils/useDialogFocus.ts';

interface SweepOverviewResponse {
  config: SweepConfig;
  analytics: SweepAnalyticsSummary;
  jobs: SweepJob[];
  items: SweepImportedProduct[];
  alerts: SweepMonitorAlert[];
  categories: InternationalCategory[];
}

interface AdminProductSweepPanelProps {
  authToken: string;
  currencies: CurrencyInfo[];
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshStorefront: () => Promise<void>;
}

const SHIPPING_BADGE_MAP: Record<
  RwandaShippingStatus,
  { label: string; className: string }
> = {
  FREE_TO_RWANDA: {
    label: 'FREE TO RWANDA',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  PAID_SHIPPING: {
    label: 'PAID SHIPPING',
    className: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  SHIPPING_UNAVAILABLE: {
    label: 'SHIPPING UNAVAILABLE',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  SHIPPING_UNVERIFIED: {
    label: 'SHIPPING UNVERIFIED',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

export function AdminProductSweepPanel({
  authToken,
  currencies,
  onFeedback,
  onError,
  onRefreshStorefront,
}: AdminProductSweepPanelProps) {
  const [overview, setOverview] = useState<SweepOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [actionItemId, setActionItemId] = useState<string | null>(null);

  // Sweep Launcher Inputs
  const [urlsText, setUrlsText] = useState('');
  const [categoryOverride, setCategoryOverride] = useState('');
  const [markupOverride, setMarkupOverride] = useState('');

  // Queue Filters
  const [searchQ, setSearchQ] = useState('');
  const [shippingFilter, setShippingFilter] = useState<'' | RwandaShippingStatus>('');
  const [statusFilter, setStatusFilter] = useState('');

  // Pricing & Publishing Config Draft
  const [defaultMarkupInput, setDefaultMarkupInput] = useState('15');
  const [roundingMode, setRoundingMode] = useState<SweepRoundingMode>('none');
  const [publishingMode, setPublishingMode] = useState<SweepPublishMode>('MANUAL_APPROVAL');
  const [requireFreeRwanda, setRequireFreeRwanda] = useState(false);
  const [monitorInterval, setMonitorInterval] = useState('360');
  const [maxRpm, setMaxRpm] = useState('12');
  const [recalcExisting, setRecalcExisting] = useState(false);
  const [catOverrideSlug, setCatOverrideSlug] = useState('');
  const [catOverridePct, setCatOverridePct] = useState('');
  const [catOverrides, setCatOverrides] = useState<Record<string, number>>({});

  // Edit Modal State
  const [editingItem, setEditingItem] = useState<SweepImportedProduct | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSupplierPrice, setEditSupplierPrice] = useState('');
  const [editMarkupPercent, setEditMarkupPercent] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editShippingCost, setEditShippingCost] = useState('');
  const [editShippingVerified, setEditShippingVerified] = useState(false);
  const [editFreeEligible, setEditFreeEligible] = useState(false);
  const [editShipsToRwanda, setEditShipsToRwanda] = useState(true);
  const [editMethod, setEditMethod] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const editDialogRef = useRef<HTMLDivElement>(null);
  const editCloseBtnRef = useRef<HTMLButtonElement>(null);

  useDialogFocus({
    isOpen: Boolean(editingItem),
    onClose: () => setEditingItem(null),
    containerRef: editDialogRef,
    initialFocusRef: editCloseBtnRef,
  });

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (shippingFilter) params.set('shippingStatus', shippingFilter);
      if (statusFilter) params.set('importStatus', statusFilter);
      if (searchQ.trim()) params.set('q', searchQ.trim());

      const resp = await fetch(`/api/admin/sweep/overview?${params.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load Product Sweep console.');
      const payload = json as SweepOverviewResponse;
      setOverview(payload);

      setDefaultMarkupInput(String(payload.config.defaultMarkupPercent));
      setRoundingMode(payload.config.roundingMode);
      setPublishingMode(payload.config.publishingMode);
      setRequireFreeRwanda(payload.config.autoPublishRequireFreeRwanda);
      setMonitorInterval(String(payload.config.monitorIntervalMinutes));
      setMaxRpm(String(payload.config.maxRequestsPerMinute));
      setCatOverrides(payload.config.categoryMarkupOverrides ?? {});
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load Product Sweep data.');
    } finally {
      setLoading(false);
    }
  }, [authToken, shippingFilter, statusFilter, searchQ, onError]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const resp = await fetch('/api/admin/sweep/config', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          defaultMarkupPercent: Number(defaultMarkupInput),
          roundingMode,
          publishingMode,
          autoPublishRequireFreeRwanda: requireFreeRwanda,
          monitorIntervalMinutes: Number(monitorInterval),
          maxRequestsPerMinute: Number(maxRpm),
          categoryMarkupOverrides: catOverrides,
          recalculateExisting: recalcExisting,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save Product Sweep configuration.');
      onFeedback(
        `Saved Product Sweep policy (${json.config.defaultMarkupPercent}% default markup, mode: ${json.config.publishingMode}${
          json.recalculatedCount > 0 ? `, recalculated ${json.recalculatedCount} item(s)` : ''
        }).`,
      );
      setRecalcExisting(false);
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update sweep configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleRunSweep(e: React.FormEvent) {
    e.preventDefault();
    if (!urlsText.trim()) {
      onError('Paste at least one HTTPS product, store, category, collection, or authorized feed URL.');
      return;
    }
    setSweeping(true);
    try {
      const resp = await fetch('/api/admin/sweep/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          urlsText,
          categoryId: categoryOverride || undefined,
          overrideMarkupPercent: markupOverride.trim() ? Number(markupOverride) : undefined,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Sweep execution failed.');

      const importedCount = Array.isArray(json.importedItems) ? json.importedItems.length : 0;
      const dups = Number(json.duplicatesSkipped ?? 0);
      const failed = Number(json.failedCount ?? 0);
      const firstErr = json.jobs?.find((j: SweepJob) => j.errorMessage)?.errorMessage;

      if (importedCount === 0 && failed > 0 && firstErr) {
        onError(firstErr);
      } else {
        onFeedback(
          `Sweep complete: ${importedCount} item(s) extracted, ${dups} duplicate(s) skipped, ${failed} failed/blocked.`,
        );
      }
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Product sweep request failed.');
    } finally {
      setSweeping(false);
    }
  }

  async function handleRunMonitor() {
    setMonitoring(true);
    try {
      const resp = await fetch('/api/admin/sweep/monitor/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Monitoring refresh failed.');
      onFeedback(
        `Monitoring check finished: ${json.checkedCount} checked, ${json.priceUpdates} price updates, ${json.shippingWithdrawals} free-shipping withdrawals, ${json.unavailableCount} marked unavailable.`,
      );
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to execute monitoring pass.');
    } finally {
      setMonitoring(false);
    }
  }

  async function runItemAction(
    id: string,
    endpoint: 'approve' | 'reject' | 'publish' | 'delete',
    body?: Record<string, unknown>,
  ) {
    setActionItemId(id);
    try {
      const method = endpoint === 'delete' ? 'DELETE' : 'POST';
      const url =
        endpoint === 'delete'
          ? `/api/admin/sweep/items/${encodeURIComponent(id)}`
          : `/api/admin/sweep/items/${encodeURIComponent(id)}/${endpoint}`;
      const resp = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || `Action ${endpoint} failed.`);
      onFeedback(`Item ${endpoint === 'delete' ? 'deleted' : `${endpoint}d`} successfully.`);
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : `Failed to ${endpoint} item.`);
    } finally {
      setActionItemId(null);
    }
  }

  function openEditModal(item: SweepImportedProduct) {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditDescription(item.description);
    setEditSupplierPrice(String(item.supplierPrice));
    setEditMarkupPercent(String(item.markupPercent));
    setEditCategoryId(item.categoryId);
    setEditImageUrl(item.imageUrl);
    setEditShippingCost(item.shippingCost !== null ? String(item.shippingCost) : '');
    setEditShippingVerified(
      item.rwandaShippingStatus === 'FREE_TO_RWANDA' || item.rwandaShippingStatus === 'PAID_SHIPPING',
    );
    setEditFreeEligible(item.freeShippingEligible);
    setEditShipsToRwanda(item.rwandaShippingStatus !== 'SHIPPING_UNAVAILABLE');
    setEditMethod(item.shippingMethod);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    setEditSaving(true);
    try {
      const resp = await fetch(`/api/admin/sweep/items/${encodeURIComponent(editingItem.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          title: editTitle,
          description: editDescription,
          supplierPrice: Number(editSupplierPrice),
          markupPercent: Number(editMarkupPercent),
          categoryId: editCategoryId,
          imageUrl: editImageUrl,
          shippingCost: editShippingCost.trim() === '' ? null : Number(editShippingCost),
          shippingVerified: editShippingVerified,
          freeShippingEligible: editFreeEligible,
          shipsToRwanda: editShipsToRwanda,
          shippingMethod: editMethod,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to save edits.');
      onFeedback(`Updated "${json.item.title}" (${json.item.displayedPrice} ${json.item.displayedCurrency}).`);
      setEditingItem(null);
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save product edits.');
    } finally {
      setEditSaving(false);
    }
  }

  async function resolveAlert(alertId: string) {
    try {
      const resp = await fetch(`/api/admin/sweep/alerts/${encodeURIComponent(alertId)}/resolve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (resp.ok) {
        await loadOverview();
      }
    } catch {
      // ignore non-fatal dismiss
    }
  }

  if (loading && !overview) {
    return <div className="h-64 bg-slate-200 rounded-xl animate-pulse" />;
  }

  const analytics = overview?.analytics;
  const unresolvedAlerts = (overview?.alerts ?? []).filter((a) => !a.resolved);

  return (
    <div className="space-y-6">
      {/* Analytics Overview */}
      {analytics ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Product Sweep & Auto-Publishing Analytics
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {analytics.theoreticalMarkupDisclaimer}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunMonitor}
              disabled={monitoring}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${monitoring ? 'animate-spin' : ''}`} />
              {monitoring ? 'Checking Suppliers...' : 'Run Price & Shipping Check'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Total Swept</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">{analytics.totalSwept}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Successfully Imported</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">{analytics.successfullyImported}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Awaiting Approval</p>
              <p className="text-lg font-bold text-amber-800 tabular-nums mt-0.5">{analytics.awaitingApproval}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Published Live</p>
              <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">{analytics.published}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Duplicates Blocked</p>
              <p className="text-lg font-bold text-slate-700 tabular-nums mt-0.5">{analytics.duplicatesDetected}</p>
            </div>
            <div className="border border-emerald-200 bg-emerald-50/50 rounded-lg p-3">
              <p className="text-emerald-800 font-medium">Free to Rwanda</p>
              <p className="text-lg font-bold text-emerald-800 tabular-nums mt-0.5">{analytics.freeToRwandaCount}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Paid Shipping</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">{analytics.paidShippingCount}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Failed Imports</p>
              <p className="text-lg font-bold text-red-700 tabular-nums mt-0.5">{analytics.failedImportsCount}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Avg Supplier / Display</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums mt-1">
                ${analytics.averageSupplierPriceUsd.toFixed(2)} / ${analytics.averageDisplayedPriceUsd.toFixed(2)}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Theoretical Markup Value</p>
              <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                ${analytics.totalTheoreticalMarkupUsd.toFixed(2)}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Monitoring Alerts */}
      {unresolvedAlerts.length > 0 ? (
        <section className="border border-amber-200 bg-amber-50/70 rounded-xl p-4 space-y-2.5">
          <p className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-700" />
            Monitoring Alerts ({unresolvedAlerts.length})
          </p>
          <div className="space-y-2">
            {unresolvedAlerts.slice(0, 6).map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs"
              >
                <div className="space-y-0.5">
                  <span className="font-semibold text-slate-900">{alert.alertType.replace(/_/g, ' ')}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-700">{alert.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => resolveAlert(alert.id)}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Sweep Launcher & Pricing Config */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleRunSweep}
          className="xl:col-span-7 border border-slate-200 bg-white rounded-xl p-5 space-y-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Sweep Supplier & Product URLs
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Paste individual product URLs, supplier store URLs, category URLs, collection URLs, or authorized HTTPS JSON/XML supplier feed URLs (one per line). MarketHub uses official AliExpress Affiliate IOP APIs or authorized partner feeds and never bypasses CAPTCHAs or login gates.
            </p>
          </div>

          <div>
            <label htmlFor="sweep-urls-input" className="block text-xs font-medium text-slate-700 mb-1">
              Target URLs (HTTPS)
            </label>
            <textarea
              id="sweep-urls-input"
              rows={4}
              value={urlsText}
              onChange={(e) => setUrlsText(e.target.value)}
              placeholder={`https://www.aliexpress.com/item/1005006888999.html\nhttps://www.aliexpress.com/category/509/power-banks.html\nhttps://partner.example.com/feeds/markethub.json`}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sweep-cat-override" className="block text-xs font-medium text-slate-700 mb-1">
                Category Override (Optional)
              </label>
              <select
                id="sweep-cat-override"
                value={categoryOverride}
                onChange={(e) => setCategoryOverride(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Auto-detect from source</option>
                {(overview?.categories ?? []).map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sweep-markup-override" className="block text-xs font-medium text-slate-700 mb-1">
                Batch Markup % Override (Optional)
              </label>
              <input
                id="sweep-markup-override"
                type="number"
                min="0"
                max="500"
                step="0.5"
                value={markupOverride}
                onChange={(e) => setMarkupOverride(e.target.value)}
                placeholder={`Default (${defaultMarkupInput}%)`}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500">
              Destination verification target: <strong>Rwanda (RW)</strong>
            </span>
            <button
              type="submit"
              disabled={sweeping}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {sweeping ? 'Sweeping...' : 'Sweep'}
            </button>
          </div>
        </form>

        {/* Pricing & Publishing Rules */}
        <form
          onSubmit={handleSaveConfig}
          className="xl:col-span-5 border border-slate-200 bg-white rounded-xl p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-900">
            15% Markup & Publishing Policy
          </h3>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="sweep-default-markup" className="block font-medium text-slate-700 mb-1">
                Default Markup (%)
              </label>
              <input
                id="sweep-default-markup"
                type="number"
                min="0"
                max="500"
                step="0.5"
                value={defaultMarkupInput}
                onChange={(e) => setDefaultMarkupInput(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-rounding" className="block font-medium text-slate-700 mb-1">
                Rounding Rule
              </label>
              <select
                id="sweep-rounding"
                value={roundingMode}
                onChange={(e) => setRoundingMode(e.target.value as SweepRoundingMode)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="none">Exact Currency Decimals</option>
                <option value="nearest_whole">Nearest Whole Unit</option>
                <option value="nearest_10">Nearest 10</option>
                <option value="nearest_100">Nearest 100</option>
                <option value="psychological_99">.99 Ending</option>
              </select>
            </div>
            <div>
              <label htmlFor="sweep-publish-mode" className="block font-medium text-slate-700 mb-1">
                Publishing Mode
              </label>
              <select
                id="sweep-publish-mode"
                value={publishingMode}
                onChange={(e) => setPublishingMode(e.target.value as SweepPublishMode)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="MANUAL_APPROVAL">Manual Approval (Default)</option>
                <option value="AUTO_PUBLISH">Auto-Publish (Strict Validation)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sweep-max-rpm" className="block font-medium text-slate-700 mb-1">
                Rate Limit (req/min)
              </label>
              <input
                id="sweep-max-rpm"
                type="number"
                min="1"
                max="120"
                value={maxRpm}
                onChange={(e) => setMaxRpm(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Category-specific markup override quick builder */}
          <div className="border-t border-slate-100 pt-3 space-y-2">
            <p className="text-[11px] font-medium text-slate-700">Category Markup Overrides</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <select
                aria-label="Category for markup override"
                value={catOverrideSlug}
                onChange={(e) => setCatOverrideSlug(e.target.value)}
                className="flex-1 min-w-[140px] px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select category...</option>
                {(overview?.categories ?? []).map((cat) => (
                  <option key={cat.id} value={cat.slug}>
                    {cat.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                max="500"
                step="0.5"
                placeholder="%"
                aria-label="Category override percentage"
                value={catOverridePct}
                onChange={(e) => setCatOverridePct(e.target.value)}
                className="w-20 px-2 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={() => {
                  if (!catOverrideSlug || catOverridePct === '') return;
                  setCatOverrides((prev) => ({
                    ...prev,
                    [catOverrideSlug]: Number(catOverridePct),
                  }));
                  setCatOverridePct('');
                }}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-medium"
              >
                Add
              </button>
            </div>
            {Object.keys(catOverrides).length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(catOverrides).map(([slug, pct]) => (
                  <span
                    key={slug}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-slate-100 text-slate-700 rounded border border-slate-200"
                  >
                    {slug}: {pct}%
                    <button
                      type="button"
                      aria-label={`Remove ${slug} override`}
                      onClick={() =>
                        setCatOverrides((prev) => {
                          const next = { ...prev };
                          delete next[slug];
                          return next;
                        })
                      }
                      className="text-slate-500 hover:text-red-700"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-2 text-xs text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={requireFreeRwanda}
                onChange={(e) => setRequireFreeRwanda(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              Require verified FREE_TO_RWANDA for Auto-Publish
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={recalcExisting}
                onChange={(e) => setRecalcExisting(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              Recalculate existing swept items when saving
            </label>
          </div>

          <button
            type="submit"
            disabled={savingConfig}
            className="w-full px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
          >
            {savingConfig ? 'Saving Policy...' : 'Save Pricing & Publishing Policy'}
          </button>
        </form>
      </div>

      {/* Review & Publishing Queue */}
      <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Import Review & Publishing Queue ({overview?.items.length ?? 0})
            </h3>
            <p className="text-xs text-slate-500">
              Review supplier base prices, MarketHub +{defaultMarkupInput}% prices, and verified Rwanda shipping eligibility before publishing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search swept products"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search title, SKU, seller..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <select
              aria-label="Filter by Rwanda shipping status"
              value={shippingFilter}
              onChange={(e) => setShippingFilter(e.target.value as '' | RwandaShippingStatus)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Shipping Statuses</option>
              <option value="FREE_TO_RWANDA">Free Shipping to Rwanda (Verified)</option>
              <option value="PAID_SHIPPING">Paid Shipping</option>
              <option value="SHIPPING_UNVERIFIED">Shipping Unverified</option>
              <option value="SHIPPING_UNAVAILABLE">Shipping Unavailable</option>
            </select>
            <select
              aria-label="Filter by import status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Import Statuses</option>
              <option value="pending_review">Pending Review</option>
              <option value="approved">Approved</option>
              <option value="published">Published</option>
              <option value="rejected">Rejected</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </div>
        </div>

        {(overview?.items.length ?? 0) === 0 ? (
          <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            No swept products match the current filter. Paste AliExpress Affiliate or authorized HTTPS feed URLs above to start sweeping.
          </div>
        ) : (
          <div className="space-y-3">
            {(overview?.items ?? []).map((item) => {
              const badge = SHIPPING_BADGE_MAP[item.rwandaShippingStatus];
              const sourceHref = safeExternalHref(item.sourceUrl);
              const busy = actionItemId === item.id;
              return (
                <div
                  key={item.id}
                  className="border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row gap-4 justify-between"
                >
                  <div className="flex gap-3.5 min-w-0">
                    <div className="w-20 h-20 rounded-lg bg-slate-100 border border-slate-200 shrink-0 overflow-hidden flex items-center justify-center">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-6 h-6 text-slate-400" />
                      )}
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold border rounded ${badge.className}`}
                        >
                          <Truck className="w-3 h-3" />
                          {badge.label}
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded uppercase">
                          {item.importStatus.replace(/_/g, ' ')}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {item.categoryName} · {item.sellerName || item.supplierPlatform}
                        </span>
                      </div>

                      <h4 className="text-sm font-semibold text-slate-900 line-clamp-2">
                        {item.title}
                      </h4>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
                        <span className="text-slate-600">
                          Supplier:{' '}
                          <strong className="text-slate-900 font-mono">
                            {formatMoney(item.supplierPrice, item.supplierCurrency, currencies)}
                          </strong>
                        </span>
                        <span className="text-emerald-800">
                          MarketHub (+{item.markupPercent}%):{' '}
                          <strong className="font-mono">
                            {formatMoney(item.displayedPrice, item.displayedCurrency, currencies)}
                          </strong>
                        </span>
                        <span className="text-slate-500">
                          Shipping:{' '}
                          {item.rwandaShippingStatus === 'FREE_TO_RWANDA'
                            ? 'Verified $0.00'
                            : item.shippingCost !== null
                              ? `${item.shippingCost} ${item.shippingCurrency}`
                              : 'Unverified'}
                        </span>
                        {item.sku ? <span className="text-slate-500">SKU: {item.sku}</span> : null}
                      </div>

                      {item.availableSizes.length > 0 || item.availableColors.length > 0 ? (
                        <p className="text-[11px] text-slate-500">
                          {item.availableSizes.length > 0 ? `Sizes: ${item.availableSizes.join(', ')} ` : ''}
                          {item.availableColors.length > 0 ? `· Colors: ${item.availableColors.join(', ')}` : ''}
                        </p>
                      ) : null}

                      {item.validationErrors.length > 0 ? (
                        <p className="text-[11px] text-amber-800">
                          Notes: {item.validationErrors.join(' ')}
                        </p>
                      ) : null}

                      {sourceHref ? (
                        <a
                          href={sourceHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-700 hover:text-emerald-800"
                        >
                          Original Supplier Listing
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>

                  {/* Queue Item Actions */}
                  <div className="flex flex-wrap lg:flex-col items-start lg:items-end justify-end gap-1.5 shrink-0">
                    <div className="flex flex-wrap gap-1.5">
                      {item.importStatus === 'pending_review' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runItemAction(item.id, 'approve')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve
                        </button>
                      ) : null}
                      {item.importStatus !== 'published' && item.availability !== 'unavailable' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runItemAction(item.id, 'publish')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Publish
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 rounded-lg">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Live
                        </span>
                      )}
                      {item.importStatus !== 'rejected' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runItemAction(item.id, 'reject')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditModal(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runItemAction(item.id, 'delete')}
                        aria-label={`Delete ${item.title}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                    <span className="text-[10px] text-slate-400 tabular-nums">
                      Checked {formatDateShort(item.lastCheckedAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Sweep Jobs */}
      {(overview?.jobs.length ?? 0) > 0 ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Recent Sweep Jobs</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {(overview?.jobs ?? []).slice(0, 12).map((job) => (
              <div key={job.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-mono text-slate-800 truncate">{job.sourceUrl}</p>
                  <p className="text-slate-500">
                    Platform: <strong>{job.sourcePlatform}</strong> ({job.sourceType}) · Found: {job.itemsFound} · Imported: {job.itemsImported} · Duplicates: {job.duplicatesDetected} · Free RW: {job.freeRwandaCount}
                    {job.errorMessage ? ` · ${job.errorMessage}` : ''}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-medium shrink-0 self-start ${
                    job.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700'
                      : job.status === 'awaiting_credentials'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-red-50 text-red-700'
                  }`}
                >
                  {job.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Edit Swept Item Accessible Modal */}
      {editingItem ? (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sweep-edit-title"
          ref={editDialogRef}
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <h3 id="sweep-edit-title" className="text-base font-semibold text-slate-900">
                Edit Swept Product
              </h3>
              <button
                ref={editCloseBtnRef}
                type="button"
                aria-label="Close edit dialog"
                onClick={() => setEditingItem(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="edit-sw-title" className="block font-medium text-slate-700 mb-1">
                  Product Title
                </label>
                <input
                  id="edit-sw-title"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="edit-sw-desc" className="block font-medium text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  id="edit-sw-desc"
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-sw-price" className="block font-medium text-slate-700 mb-1">
                    Supplier Price ({editingItem.supplierCurrency})
                  </label>
                  <input
                    id="edit-sw-price"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={editSupplierPrice}
                    onChange={(e) => setEditSupplierPrice(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="edit-sw-markup" className="block font-medium text-slate-700 mb-1">
                    Markup (%)
                  </label>
                  <input
                    id="edit-sw-markup"
                    type="number"
                    min="0"
                    max="500"
                    step="0.5"
                    required
                    value={editMarkupPercent}
                    onChange={(e) => setEditMarkupPercent(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-sw-cat" className="block font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    id="edit-sw-cat"
                    value={editCategoryId}
                    onChange={(e) => setEditCategoryId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {(overview?.categories ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-sw-shipcost" className="block font-medium text-slate-700 mb-1">
                    RW Shipping Cost ({editingItem.shippingCurrency})
                  </label>
                  <input
                    id="edit-sw-shipcost"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Empty if unverified"
                    value={editShippingCost}
                    onChange={(e) => setEditShippingCost(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="edit-sw-img" className="block font-medium text-slate-700 mb-1">
                  Image URL (HTTPS)
                </label>
                <input
                  id="edit-sw-img"
                  type="url"
                  value={editImageUrl}
                  onChange={(e) => setEditImageUrl(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label htmlFor="edit-sw-method" className="block font-medium text-slate-700 mb-1">
                  Shipping Carrier / Method
                </label>
                <input
                  id="edit-sw-method"
                  value={editMethod}
                  onChange={(e) => setEditMethod(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editShipsToRwanda}
                    onChange={(e) => setEditShipsToRwanda(e.target.checked)}
                  />
                  Ships to Rwanda (RW)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editShippingVerified}
                    onChange={(e) => setEditShippingVerified(e.target.checked)}
                  />
                  Shipping cost & carrier verified by supplier
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editFreeEligible}
                    onChange={(e) => setEditFreeEligible(e.target.checked)}
                  />
                  Free shipping eligible (requires $0 verified cost)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
              >
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
