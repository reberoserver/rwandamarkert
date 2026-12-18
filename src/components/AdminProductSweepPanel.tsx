import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  FolderTree,
  Package,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Truck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AvailabilityStatus,
  Category,
  CurrencyInfo,
  DiscoveryCategoryConfig,
  DiscoveryEngineStatus,
  DiscoveryRunRecord,
  ImportVisibilityDiagnosticReport,
  ImportVisibilityRepairResult,
  InternationalCategory,
  PublicationHistoryEntry,
  RwandaShippingStatus,
  SupplierStatusHistoryEntry,
  SweepAnalyticsSummary,
  SweepConfig,
  SweepImportedProduct,
  SweepJob,
  SweepMonitorAlert,
  SweepPublishMode,
  SweepRoundingMode,
  WorkerLockRecord,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney, safeExternalHref } from '../utils/format.ts';
import { useDialogFocus } from '../utils/useDialogFocus.ts';

interface MarketplaceProductRef {
  id: string;
  name: string;
  brand: string;
  categoryId: string;
}

interface CredentialStatusSummary {
  hasAppKey: boolean;
  hasAppSecret: boolean;
  hasTrackingId: boolean;
  allCredentialsConfigured: boolean;
  missingEnvVars: string[];
  gatewayUrl: string;
  portalUrl: string;
  openPlatformUrl: string;
}

interface SweepOverviewResponse {
  config: SweepConfig;
  analytics: SweepAnalyticsSummary;
  diagnostics?: ImportVisibilityDiagnosticReport;
  jobs: SweepJob[];
  items: SweepImportedProduct[];
  alerts: SweepMonitorAlert[];
  categories: InternationalCategory[];
  canonicalCategories?: Category[];
  marketplaceProducts?: MarketplaceProductRef[];
  discoveryCategories?: DiscoveryCategoryConfig[];
  discoveryRuns?: DiscoveryRunRecord[];
  credentialStatus?: CredentialStatusSummary;
  workerLockStatus?: WorkerLockRecord | null;
  publicationHistory?: PublicationHistoryEntry[];
  supplierStatusHistory?: SupplierStatusHistoryEntry[];
}

interface AdminProductSweepPanelProps {
  authToken: string;
  currencies: CurrencyInfo[];
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshStorefront: () => Promise<void>;
}

type AdminSweepTab =
  | 'catalog'
  | 'exceptions'
  | 'rejected_shipping'
  | 'categories'
  | 'config'
  | 'runs';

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

const ENGINE_STATUS_BADGE: Record<
  DiscoveryEngineStatus,
  { label: string; className: string }
> = {
  RUNNING: {
    label: 'RUNNING AUTONOMOUSLY',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
  PAUSED: {
    label: 'PAUSED',
    className: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  NEEDS_CONFIGURATION: {
    label: 'NEEDS API CONFIGURATION',
    className: 'bg-red-50 text-red-800 border-red-300',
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
  const [activeTab, setActiveTab] = useState<AdminSweepTab>('catalog');
  const [engineBusy, setEngineBusy] = useState(false);
  const [runningDiscovery, setRunningDiscovery] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [checkingVisibility, setCheckingVisibility] = useState(false);
  const [repairingLinks, setRepairingLinks] = useState(false);
  const [togglingDemo, setTogglingDemo] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [reverifyingItemId, setReverifyingItemId] = useState<string | null>(null);
  const [connectionTestResult, setConnectionTestResult] = useState<{
    passed: boolean;
    authorized?: boolean;
    isLiveVerification?: boolean;
    diagnosticState?: string;
    productQueryVerified?: boolean;
    affiliateLinkVerified?: boolean;
    rwandaShippingVerified?: boolean;
    sampleShippingStatus?: string | null;
    productsPublishedDuringTest?: number;
    responseStatus?: number | null;
    supportedMethods?: string[];
    missingPermissions?: string[];
    methodChecks?: Array<{
      method: string;
      required: boolean;
      supported: boolean;
      status: string;
      httpStatus: number | null;
      apiCode: string | null;
      message: string;
    }>;
    message: string;
  } | null>(null);
  const [retryingRunId, setRetryingRunId] = useState<string | null>(null);
  const [lastRepairResult, setLastRepairResult] = useState<ImportVisibilityRepairResult | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [actionItemId, setActionItemId] = useState<string | null>(null);
  const [showManualSweep, setShowManualSweep] = useState(false);

  // Manual Sweep Secondary Tool Inputs
  const [urlsText, setUrlsText] = useState('');
  const [categoryOverride, setCategoryOverride] = useState('');
  const [markupOverride, setMarkupOverride] = useState('');
  const [sweepingManual, setSweepingManual] = useState(false);

  // Catalog Filters
  const [searchQ, setSearchQ] = useState('');
  const [shippingFilter, setShippingFilter] = useState<'' | RwandaShippingStatus>('');
  const [statusFilter, setStatusFilter] = useState('');

  // Exception Resolution Drafts per item ID
  const [exceptionDrafts, setExceptionDrafts] = useState<
    Record<string, { categoryId: string; matchProductId: string }>
  >({});

  // Category Management Drafts
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catKeywordsDraft, setCatKeywordsDraft] = useState('');
  const [catAliIdDraft, setCatAliIdDraft] = useState('');
  const [catTargetSlugDraft, setCatTargetSlugDraft] = useState('');
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatAliId, setNewCatAliId] = useState('');
  const [newCatKeywords, setNewCatKeywords] = useState('');

  // One-Time Autonomous & Markup Configuration Draft
  const [defaultMarkupInput, setDefaultMarkupInput] = useState('15');
  const [roundingMode, setRoundingMode] = useState<SweepRoundingMode>('none');
  const [publishingMode, setPublishingMode] = useState<SweepPublishMode>('AUTO_PUBLISH');
  const [requireFreeRwanda, setRequireFreeRwanda] = useState(true);
  const [discoveryInterval, setDiscoveryInterval] = useState('180');
  const [productsPerRun, setProductsPerRun] = useState('25');
  const [productsPerCategory, setProductsPerCategory] = useState('5');
  const [dailyApiRequestLimit, setDailyApiRequestLimit] = useState('1000');
  const [minQualityScore, setMinQualityScore] = useState('0.55');
  const [maxImportedProducts, setMaxImportedProducts] = useState('2000');
  const [enableDuplicateDetection, setEnableDuplicateDetection] = useState(true);
  const [maxRetryAttempts, setMaxRetryAttempts] = useState('3');
  const [retryBackoffMinutes, setRetryBackoffMinutes] = useState('15');
  const [minPriceUsd, setMinPriceUsd] = useState('');
  const [maxPriceUsd, setMaxPriceUsd] = useState('');
  const [minSellerRating, setMinSellerRating] = useState('');
  const [minReviewCount, setMinReviewCount] = useState('');
  const [maxDeliveryDays, setMaxDeliveryDays] = useState('');
  const [monitorInterval, setMonitorInterval] = useState('360');
  const [maxRpm, setMaxRpm] = useState('12');
  const [recalcExisting, setRecalcExisting] = useState(false);
  const [catOverrideSlug, setCatOverrideSlug] = useState('');
  const [catOverridePct, setCatOverridePct] = useState('');
  const [catOverrides, setCatOverrides] = useState<Record<string, number>>({});

  // Edit Item Modal State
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
  const [editAvailability, setEditAvailability] = useState<AvailabilityStatus>('in_stock');
  const [editAffiliateUrl, setEditAffiliateUrl] = useState('');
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
      if (!resp.ok) throw new Error(json.error || 'Failed to load Autonomous Product Sweep console.');
      const payload = json as SweepOverviewResponse;
      setOverview(payload);

      const cfg = payload.config;
      setDefaultMarkupInput(String(cfg.defaultMarkupPercent));
      setRoundingMode(cfg.roundingMode);
      setPublishingMode(cfg.publishingMode);
      setRequireFreeRwanda(cfg.autoPublishRequireFreeRwanda);
      setDiscoveryInterval(String(cfg.discoveryIntervalMinutes ?? 180));
      setProductsPerRun(String(cfg.productsPerRun ?? 25));
      setProductsPerCategory(String(cfg.productsPerCategory ?? 5));
      setDailyApiRequestLimit(String(cfg.dailyApiRequestLimit ?? 1000));
      setMinQualityScore(String(cfg.minQualityScore ?? 0.55));
      setMaxImportedProducts(String(cfg.maxImportedProducts ?? 2000));
      setEnableDuplicateDetection(cfg.enableDuplicateDetection !== false);
      setMaxRetryAttempts(String(cfg.maxRetryAttempts ?? 3));
      setRetryBackoffMinutes(String(cfg.retryBackoffMinutes ?? 15));
      setMinPriceUsd(cfg.minSupplierPriceUsd != null ? String(cfg.minSupplierPriceUsd) : '');
      setMaxPriceUsd(cfg.maxSupplierPriceUsd != null ? String(cfg.maxSupplierPriceUsd) : '');
      setMinSellerRating(cfg.minSellerRating != null ? String(cfg.minSellerRating) : '');
      setMinReviewCount(cfg.minReviewCount != null ? String(cfg.minReviewCount) : '');
      setMaxDeliveryDays(cfg.maxDeliveryDays != null ? String(cfg.maxDeliveryDays) : '');
      setMonitorInterval(String(cfg.monitorIntervalMinutes));
      setMaxRpm(String(cfg.maxRequestsPerMinute));
      setCatOverrides(cfg.categoryMarkupOverrides ?? {});
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load Autonomous Product Sweep data.');
    } finally {
      setLoading(false);
    }
  }, [authToken, shippingFilter, statusFilter, searchQ, onError]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleEngineAction(action: 'start' | 'pause' | 'resume') {
    setEngineBusy(true);
    try {
      const resp = await fetch(`/api/admin/sweep/engine/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ runNow: false }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || `Failed to ${action} discovery engine.`);
      onFeedback(
        action === 'pause'
          ? 'Autonomous AliExpress discovery engine paused.'
          : 'Autonomous AliExpress discovery engine is now RUNNING.',
      );
      await loadOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : `Unable to ${action} discovery engine.`);
      await loadOverview();
    } finally {
      setEngineBusy(false);
    }
  }

  async function handleRunAutonomousDiscovery() {
    setRunningDiscovery(true);
    try {
      const resp = await fetch('/api/admin/sweep/discovery/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({}),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Discovery cycle failed.');
      if (json.status === 'awaiting_credentials') {
        onError(json.message || 'AliExpress Affiliate API credentials are required before running live discovery.');
      } else {
        onFeedback(
          json.message ||
            `Discovery run complete: ${json.discoveredCount} discovered, ${json.freeRwandaCount} free to RW, ${json.publishedCount} published.`,
        );
      }
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to trigger discovery cycle.');
    } finally {
      setRunningDiscovery(false);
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

  async function handleTestAliExpressConnection() {
    setTestingConnection(true);
    try {
      const resp = await fetch('/api/admin/sweep/aliexpress/live-test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ destinationCountry: 'RW' }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'AliExpress live API test failed.');
      const passed = Boolean(json.passed);
      const message = String(json.message || 'Live API test completed.');
      setConnectionTestResult({
        passed,
        authorized: typeof json.authorized === 'boolean' ? json.authorized : undefined,
        isLiveVerification: typeof json.isLiveVerification === 'boolean' ? json.isLiveVerification : undefined,
        diagnosticState: typeof json.diagnosticState === 'string' ? json.diagnosticState : undefined,
        productQueryVerified: Boolean(json.productQueryVerified),
        affiliateLinkVerified: Boolean(json.affiliateLinkVerified),
        rwandaShippingVerified: Boolean(json.rwandaShippingVerified),
        sampleShippingStatus: typeof json.sampleShippingStatus === 'string' ? json.sampleShippingStatus : null,
        productsPublishedDuringTest:
          typeof json.productsPublishedDuringTest === 'number' ? json.productsPublishedDuringTest : 0,
        responseStatus: typeof json.responseStatus === 'number' ? json.responseStatus : null,
        supportedMethods: Array.isArray(json.supportedMethods) ? json.supportedMethods : [],
        missingPermissions: Array.isArray(json.missingPermissions) ? json.missingPermissions : [],
        methodChecks: Array.isArray(json.methodChecks) ? json.methodChecks : [],
        message,
      });
      if (passed) {
        onFeedback(message);
      } else {
        onError(message);
      }
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AliExpress live API test failed.';
      setConnectionTestResult({ passed: false, message: msg });
      onError(msg);
    } finally {
      setTestingConnection(false);
    }
  }

  async function handleReverifyItemShipping(itemId: string) {
    setReverifyingItemId(itemId);
    try {
      const resp = await fetch(`/api/admin/sweep/items/${encodeURIComponent(itemId)}/reverify-shipping`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ destinationCountry: 'RW' }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Shipping re-verification failed.');
      onFeedback(String(json.message || 'Rwanda shipping re-verification completed.'));
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to re-verify Rwanda shipping.');
    } finally {
      setReverifyingItemId(null);
    }
  }

  async function handleRetryDiscoveryRun(runId: string) {
    setRetryingRunId(runId);
    try {
      const resp = await fetch(`/api/admin/sweep/runs/${encodeURIComponent(runId)}/retry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to retry discovery run.');
      onFeedback(
        json.message ||
          `Retry complete: status=${json.status}, discovered=${json.discoveredCount}, published=${json.publishedCount}.`,
      );
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to retry discovery run.');
    } finally {
      setRetryingRunId(null);
    }
  }

  async function handleCheckVisibility() {
    setCheckingVisibility(true);
    try {
      const resp = await fetch('/api/admin/sweep/diagnostics/check', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Import visibility diagnostic check failed.');
      const report = json.report as ImportVisibilityDiagnosticReport;
      onFeedback(
        report.healthy
          ? `Visibility check passed: ${report.visibleInPublicCatalogCount}/${report.publishedCount} published import(s) live in public catalogue.`
          : `Visibility check found ${report.missingFromPublicCatalogCount} published import(s) missing from public catalogue.`,
      );
      await loadOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to check public catalogue visibility.');
    } finally {
      setCheckingVisibility(false);
    }
  }

  async function handleRepairLinks() {
    setRepairingLinks(true);
    try {
      const resp = await fetch('/api/admin/sweep/diagnostics/repair', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Catalogue link repair failed.');
      const result = json as ImportVisibilityRepairResult;
      setLastRepairResult(result);
      onFeedback(
        `Repair complete: ${result.repairedCount} repaired, ${result.alreadyHealthyCount} already healthy${
          result.skippedCount > 0 ? `, ${result.skippedCount} skipped` : ''
        }.`,
      );
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to repair missing catalogue links.');
    } finally {
      setRepairingLinks(false);
    }
  }

  async function handleToggleDemoCatalog(nextEnabled: boolean) {
    setTogglingDemo(true);
    try {
      const resp = await fetch('/api/admin/imports/demo/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update DEMO reference catalog.');
      onFeedback(
        nextEnabled
          ? `DEMO reference catalog enabled (${json.demoCount ?? 22} labelled DEMO items visible in International Imports).`
          : 'DEMO reference catalog hidden from storefront. Only genuine imported products remain visible.',
      );
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to toggle DEMO reference catalog.');
    } finally {
      setTogglingDemo(false);
    }
  }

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
          discoveryIntervalMinutes: Number(discoveryInterval),
          productsPerRun: Number(productsPerRun),
          productsPerCategory: Number(productsPerCategory),
          dailyApiRequestLimit: Number(dailyApiRequestLimit),
          minQualityScore: Number(minQualityScore),
          maxImportedProducts: Number(maxImportedProducts),
          enableDuplicateDetection,
          maxRetryAttempts: Number(maxRetryAttempts),
          retryBackoffMinutes: Number(retryBackoffMinutes),
          destinationCountry: 'RW',
          minSupplierPriceUsd: minPriceUsd.trim() ? Number(minPriceUsd) : null,
          maxSupplierPriceUsd: maxPriceUsd.trim() ? Number(maxPriceUsd) : null,
          minSellerRating: minSellerRating.trim() ? Number(minSellerRating) : null,
          minReviewCount: minReviewCount.trim() ? Number(minReviewCount) : null,
          maxDeliveryDays: maxDeliveryDays.trim() ? Number(maxDeliveryDays) : null,
          monitorIntervalMinutes: Number(monitorInterval),
          maxRequestsPerMinute: Number(maxRpm),
          categoryMarkupOverrides: catOverrides,
          recalculateExisting: recalcExisting,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save Autonomous Sweep configuration.');
      onFeedback(
        `Saved Autonomous Discovery & Pricing configuration (+${json.config.defaultMarkupPercent}% markup, ${json.config.publishingMode}${
          json.recalculatedCount > 0 ? `, recalculated ${json.recalculatedCount} item(s)` : ''
        }).`,
      );
      setRecalcExisting(false);
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleManualUrlSweep(e: React.FormEvent) {
    e.preventDefault();
    if (!urlsText.trim()) {
      onError('Paste at least one HTTPS product, store, category, collection, or authorized feed URL.');
      return;
    }
    setSweepingManual(true);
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
      if (!resp.ok) throw new Error(json.error || 'Manual sweep failed.');

      const importedCount = Array.isArray(json.importedItems) ? json.importedItems.length : 0;
      const dups = Number(json.duplicatesSkipped ?? 0);
      const failed = Number(json.failedCount ?? 0);
      const firstErr = json.jobs?.find((j: SweepJob) => j.errorMessage)?.errorMessage;

      if (importedCount === 0 && failed > 0 && firstErr) {
        onError(firstErr);
      } else {
        onFeedback(
          `Manual URL Sweep complete: ${importedCount} extracted, ${dups} duplicate(s) skipped, ${failed} failed/blocked.`,
        );
      }
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Manual URL sweep request failed.');
    } finally {
      setSweepingManual(false);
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

  async function handleResolveException(
    item: SweepImportedProduct,
    action: 'approve_publish' | 'reject',
  ) {
    setActionItemId(item.id);
    try {
      const draft = exceptionDrafts[item.id];
      const resp = await fetch(
        `/api/admin/sweep/items/${encodeURIComponent(item.id)}/resolve-exception`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            action,
            categoryId: draft?.categoryId || item.categoryId,
            matchProductId:
              draft?.matchProductId || item.candidateMatchProductId || 'new',
          }),
        },
      );
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to resolve exception item.');
      onFeedback(
        action === 'reject'
          ? `Rejected "${item.title}" from Exception Queue.`
          : `Resolved & published "${item.title}" to MarketHub catalog.`,
      );
      await loadOverview();
      await onRefreshStorefront();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to resolve exception item.');
    } finally {
      setActionItemId(null);
    }
  }

  async function toggleDiscoveryCategory(cat: DiscoveryCategoryConfig) {
    try {
      const resp = await fetch(`/api/admin/sweep/categories/${encodeURIComponent(cat.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ isEnabled: !cat.isEnabled }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to toggle discovery category.');
      onFeedback(`${cat.name} ${json.category.isEnabled ? 'enabled' : 'disabled'} for autonomous discovery.`);
      await loadOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update discovery category.');
    }
  }

  async function saveCategoryEdit(catId: string) {
    try {
      const resp = await fetch(`/api/admin/sweep/categories/${encodeURIComponent(catId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          keywords: catKeywordsDraft,
          aliexpressCategoryId: catAliIdDraft.trim() || null,
          markethubCategorySlug: catTargetSlugDraft,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update discovery category.');
      onFeedback(`Updated discovery category "${json.category.name}".`);
      setEditingCatId(null);
      await loadOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update discovery category.');
    }
  }

  async function handleAddDiscoveryCategory(e: React.FormEvent) {
    e.preventDefault();
    try {
      const resp = await fetch('/api/admin/sweep/categories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: newCatName,
          markethubCategorySlug: newCatSlug || 'electronics',
          aliexpressCategoryId: newCatAliId.trim() || null,
          keywords: newCatKeywords,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to add discovery category.');
      onFeedback(`Added discovery category "${json.category.name}".`);
      setShowAddCategory(false);
      setNewCatName('');
      setNewCatSlug('');
      setNewCatAliId('');
      setNewCatKeywords('');
      await loadOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to add discovery category.');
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
    setEditAvailability(item.availability);
    setEditAffiliateUrl(item.affiliateUrl);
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
          availability: editAvailability,
          affiliateUrl: editAffiliateUrl,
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
      if (resp.ok) await loadOverview();
    } catch {
      // non-fatal dismiss
    }
  }

  if (loading && !overview) {
    return <div className="h-64 bg-slate-200 rounded-xl animate-pulse" />;
  }

  const config = overview?.config;
  const analytics = overview?.analytics;
  const diagnostics = overview?.diagnostics;
  const creds = overview?.credentialStatus;
  const allItems = overview?.items ?? [];
  const unresolvedAlerts = (overview?.alerts ?? []).filter((a) => !a.resolved);
  const discoveryCategories = overview?.discoveryCategories ?? [];
  const canonicalCategories = overview?.canonicalCategories ?? [];
  const marketplaceProducts = overview?.marketplaceProducts ?? [];
  const discoveryRuns = overview?.discoveryRuns ?? [];
  const workerLockStatus = overview?.workerLockStatus ?? null;
  const publicationHistory = overview?.publicationHistory ?? [];
  const supplierStatusHistory = overview?.supplierStatusHistory ?? [];

  const exceptionItems = allItems.filter((i) => i.importStatus === 'exception_review');
  const rejectedShippingItems = allItems.filter((i) => i.importStatus === 'rejected_shipping');
  const catalogQueueItems = allItems.filter(
    (i) => i.importStatus !== 'exception_review' && i.importStatus !== 'rejected_shipping',
  );

  const visibleCatalogCount =
    diagnostics?.visibleInPublicCatalogCount ?? analytics?.visibleInPublicCatalogCount ?? analytics?.published ?? 0;
  const missingCatalogCount =
    diagnostics?.missingFromPublicCatalogCount ?? analytics?.missingFromPublicCatalogCount ?? 0;

  const engineBadge = ENGINE_STATUS_BADGE[config?.engineStatus ?? 'NEEDS_CONFIGURATION'];
  const latestRun = discoveryRuns[0] ?? null;
  const workerRuntimeState: 'running' | 'locked' | 'failing' | 'idle' =
    latestRun?.status === 'running' || runningDiscovery
      ? 'running'
      : workerLockStatus
        ? 'locked'
        : latestRun?.status === 'failed' || latestRun?.status === 'rate_limited' || Boolean(config?.lastDiscoveryError)
          ? 'failing'
          : 'idle';
  const workerStateLabel =
    workerRuntimeState === 'running'
      ? 'Running'
      : workerRuntimeState === 'locked'
        ? `Locked (${workerLockStatus?.workerId ?? 'active'})`
        : workerRuntimeState === 'failing'
          ? 'Failing'
          : 'Idle';
  const workerStateClass =
    workerRuntimeState === 'running'
      ? 'text-blue-700'
      : workerRuntimeState === 'locked'
        ? 'text-amber-800'
        : workerRuntimeState === 'failing'
          ? 'text-rose-700'
          : 'text-emerald-700';

  return (
    <div className="space-y-6">
      {/* 1. Autonomous Engine Control & Health Banner */}
      <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-bold text-[#0f1111]">
                Autonomous AliExpress Discovery & Publishing Engine
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-bold border rounded ${engineBadge.className}`}
              >
                <Activity className="w-3.5 h-3.5" />
                {engineBadge.label}
              </span>
            </div>
            <p className="text-xs text-slate-600 max-w-3xl">
              Autonomously discovers AliExpress catalog items by category, strictly verifies <strong>FREE SHIPPING TO RWANDA</strong> ($0 freight), applies MarketHub’s <strong>+{config?.defaultMarkupPercent ?? 15}%</strong> markup, classifies & deduplicates against local vendors, and auto-publishes qualifying listings.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-0.5">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3" />
                Last Discovery: <strong>{config?.lastDiscoveryAt ? formatDateShort(config.lastDiscoveryAt) : 'Not yet run'}</strong>
              </span>
              <span>
                Next Scheduled: <strong>{config?.nextDiscoveryAt ? formatDateShort(config.nextDiscoveryAt) : 'Pending configuration'}</strong>
              </span>
              <span>
                Mode: <strong>{config?.publishingMode ?? 'AUTO_PUBLISH'}</strong>
              </span>
              <span>
                Daily API Usage:{' '}
                <strong className="tabular-nums">
                  {config?.dailyApiRequestsUsed ?? 0} / {config?.dailyApiRequestLimit ?? 1000}
                </strong>
              </span>
              <span>
                Worker Status:{' '}
                <strong className={workerStateClass}>{workerStateLabel}</strong>
              </span>
              <span>
                Worker Lock:{' '}
                <strong className={workerLockStatus ? 'text-amber-800' : 'text-emerald-700'}>
                  {workerLockStatus ? `Locked (${workerLockStatus.workerId})` : 'Available'}
                </strong>
              </span>
              {config?.apiQuotaRemaining != null ? (
                <span>
                  API Quota Remaining: <strong className="tabular-nums">{config.apiQuotaRemaining}</strong>
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {config?.engineStatus === 'RUNNING' ? (
              <button
                type="button"
                disabled={engineBusy}
                onClick={() => handleEngineAction('pause')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg disabled:opacity-50"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause Engine
              </button>
            ) : (
              <button
                type="button"
                disabled={engineBusy}
                onClick={() => handleEngineAction(config?.engineStatus === 'PAUSED' ? 'resume' : 'start')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded-lg disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {config?.engineStatus === 'PAUSED' ? 'Resume Engine' : 'Start Autonomous Engine'}
              </button>
            )}
            <button
              type="button"
              disabled={runningDiscovery}
              onClick={handleRunAutonomousDiscovery}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningDiscovery ? 'animate-spin' : ''}`} />
              {runningDiscovery ? 'Discovering...' : 'Run Discovery Now'}
            </button>
            <button
              type="button"
              disabled={monitoring}
              onClick={handleRunMonitor}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50"
            >
              <Truck className="w-3.5 h-3.5" />
              {monitoring ? 'Checking RW...' : 'Verify Prices & RW Shipping'}
            </button>
            <button
              type="button"
              disabled={testingConnection}
              onClick={handleTestAliExpressConnection}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-50"
            >
              <Activity className="w-3.5 h-3.5" />
              {testingConnection ? 'Testing API...' : 'Test AliExpress Connection'}
            </button>
          </div>
        </div>

        {connectionTestResult ? (
          <div
            className={`border rounded-lg px-3.5 py-2.5 text-xs space-y-2 ${
              connectionTestResult.passed
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>AliExpress Live API Diagnostic (Read-Only):</strong> {connectionTestResult.message}
              </span>
              {connectionTestResult.diagnosticState ? (
                <span className="px-2 py-0.5 rounded bg-white/80 border border-current/20 font-mono text-[10px] uppercase">
                  {connectionTestResult.diagnosticState}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] opacity-90">
              {typeof connectionTestResult.authorized === 'boolean' ? (
                <span>Authorized: <strong>{connectionTestResult.authorized ? 'Yes' : 'No'}</strong></span>
              ) : null}
              {typeof connectionTestResult.productQueryVerified === 'boolean' ? (
                <span>Product Query: <strong>{connectionTestResult.productQueryVerified ? 'Verified' : 'No'}</strong></span>
              ) : null}
              {typeof connectionTestResult.affiliateLinkVerified === 'boolean' ? (
                <span>Affiliate Link: <strong>{connectionTestResult.affiliateLinkVerified ? 'Verified' : 'Unverified'}</strong></span>
              ) : null}
              {typeof connectionTestResult.rwandaShippingVerified === 'boolean' ? (
                <span>
                  RW Shipping: <strong>{connectionTestResult.rwandaShippingVerified ? (connectionTestResult.sampleShippingStatus || 'Verified') : 'SHIPPING_UNVERIFIED'}</strong>
                </span>
              ) : null}
              {connectionTestResult.responseStatus !== null && connectionTestResult.responseStatus !== undefined ? (
                <span>HTTP Status: <strong className="tabular-nums">{connectionTestResult.responseStatus}</strong></span>
              ) : null}
              <span>Published During Test: <strong className="tabular-nums">{connectionTestResult.productsPublishedDuringTest ?? 0}</strong></span>
              {connectionTestResult.missingPermissions && connectionTestResult.missingPermissions.length > 0 ? (
                <span>Missing Permissions: <span className="font-mono">{connectionTestResult.missingPermissions.join(', ')}</span></span>
              ) : null}
            </div>
            {connectionTestResult.methodChecks && connectionTestResult.methodChecks.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 pt-1">
                {connectionTestResult.methodChecks.map((check) => (
                  <div
                    key={check.method}
                    className="flex flex-col gap-0.5 rounded bg-white/80 border border-slate-200/80 px-2.5 py-1.5 text-[11px] text-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold truncate">{check.method}</span>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded font-mono text-[9px] uppercase ${
                          check.status === 'supported'
                            ? 'bg-emerald-100 text-emerald-800'
                            : check.status === 'permission_denied' || check.status === 'auth_failed'
                              ? 'bg-red-100 text-red-800'
                              : check.status === 'rate_limited'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {check.status.replace('_', ' ')}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-600">{check.message}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Missing Official AliExpress API Credentials Warning */}
        {creds && !creds.allCredentialsConfigured ? (
          <div className="border border-red-200 bg-red-50/70 rounded-lg p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-red-900">
              <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" />
              Official AliExpress Affiliate API Credentials Required
            </div>
            <p className="text-red-800">
              Live discovery is cleanly halted (no synthetic or simulated products will be generated). Set the following server environment variables in your VPS/cPanel or `.env` configuration and restart:
            </p>
            <div className="flex flex-wrap gap-2 font-mono text-[11px]">
              {creds.missingEnvVars.map((envName) => (
                <span key={envName} className="px-2 py-1 bg-white border border-red-200 rounded text-red-900 font-semibold">
                  {envName}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px]">
              <a
                href={creds.portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#007185] hover:underline"
              >
                AliExpress Affiliate Portal
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={creds.openPlatformUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#007185] hover:underline"
              >
                AliExpress Open Platform Console
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        ) : null}

        {creds?.allCredentialsConfigured && !config?.lastDiscoveryAt ? (
          <div className="border border-sky-200 bg-sky-50/70 rounded-lg px-3.5 py-2.5 text-xs text-sky-900">
            Official AliExpress Affiliate API credentials are configured. Live discovery has not completed a scheduled or manual run yet — existing valid and demo catalogue items remain visible until your first discovery cycle runs.
          </div>
        ) : null}

        {config?.lastDiscoveryError && creds?.allCredentialsConfigured ? (
          <div className="border border-amber-200 bg-amber-50 rounded-lg px-3.5 py-2.5 text-xs text-amber-900">
            Last Cycle Notice: {config.lastDiscoveryError}
          </div>
        ) : null}

        {/* Full 14-Count Catalogue Visibility Pipeline Diagnostic */}
        {diagnostics ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="font-semibold text-[#0f1111]">
                14-Point Catalogue Visibility Pipeline ({diagnostics.storageMode === 'postgres' ? 'PostgreSQL' : 'Preview Store'})
              </p>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 tabular-nums">
                <span>
                  Genuine: <strong className="text-[#0f1111]">{diagnostics.genuineCount}</strong>
                </span>
                <span>
                  DEMO Reference:{' '}
                  <strong className={diagnostics.demoEnabled ? 'text-amber-800' : 'text-slate-500'}>
                    {diagnostics.demoCount} ({diagnostics.demoEnabled ? 'Visible' : 'Hidden'})
                  </strong>
                </span>
                <span>
                  Last Successful Discovery:{' '}
                  <strong>
                    {diagnostics.lastSuccessfulDiscoveryRun
                      ? `${formatDateShort(diagnostics.lastSuccessfulDiscoveryRun.finishedAt ?? diagnostics.lastSuccessfulDiscoveryRun.startedAt)} (${diagnostics.lastSuccessfulDiscoveryRun.publishedCount} pub)`
                      : 'None recorded'}
                  </strong>
                </span>
                <span>
                  Last Successful Publication:{' '}
                  <strong>
                    {diagnostics.lastSuccessfulPublication
                      ? `${formatDateShort(diagnostics.lastSuccessfulPublication.publishedAt)} (${diagnostics.lastSuccessfulPublication.title.slice(0, 28)})`
                      : 'None recorded'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
              {(
                [
                  { key: 'discovered', label: '1. Discovered', tone: 'slate' },
                  { key: 'extracted', label: '2. Extracted OK', tone: 'slate' },
                  { key: 'savedToPostgres', label: '3. Saved in DB', tone: 'slate' },
                  { key: 'awaitingValidation', label: '4. Awaiting Review', tone: 'amber' },
                  { key: 'rejected', label: '5. Rejected', tone: 'red' },
                  { key: 'verifiedFreeRwanda', label: '6. Free RW Ship', tone: 'emerald' },
                  { key: 'paidShipping', label: '7. Paid Shipping', tone: 'slate' },
                  { key: 'unverifiedShipping', label: '8. Unverified Ship', tone: 'amber' },
                  { key: 'approvedForPublication', label: '9. Approved', tone: 'emerald' },
                  { key: 'published', label: '10. Published', tone: 'emerald' },
                  { key: 'linkedToCanonicalProducts', label: '11. Canonical Linked', tone: 'emerald' },
                  { key: 'approvedListings', label: '12. Approved Listings', tone: 'emerald' },
                  { key: 'returnedByPublicApi', label: '13. Public API', tone: 'emerald' },
                  { key: 'visibleToStorefront', label: '14. Storefront Visible', tone: 'emerald' },
                ] as Array<{
                  key: keyof typeof diagnostics.counts;
                  label: string;
                  tone: 'slate' | 'amber' | 'red' | 'emerald';
                }>
              ).map((metric) => {
                const val = diagnostics.counts[metric.key];
                const sourceQuery = diagnostics.countSources?.[metric.key] ?? '';
                const toneCls =
                  metric.tone === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50/40 text-emerald-900'
                    : metric.tone === 'amber'
                      ? 'border-amber-200 bg-amber-50/40 text-amber-900'
                      : metric.tone === 'red'
                        ? 'border-red-200 bg-red-50/40 text-red-900'
                        : 'border-slate-200 bg-white text-slate-900';
                return (
                  <div
                    key={metric.key}
                    title={sourceQuery}
                    className={`border rounded-lg p-2.5 flex flex-col justify-between gap-1 ${toneCls}`}
                  >
                    <p className="text-[11px] font-medium leading-tight">{metric.label}</p>
                    <p className="text-lg font-bold tabular-nums">{val}</p>
                    <p className="text-[9px] font-mono text-slate-500 line-clamp-2" title={sourceQuery}>
                      {sourceQuery}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ) : analytics ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs pt-1">
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Discovered</p>
              <p className="text-lg font-bold text-[#0f1111] tabular-nums mt-0.5">{analytics.discoveredTotal}</p>
            </div>
            <div className="border border-amber-200 bg-amber-50/40 rounded-lg p-3">
              <p className="text-amber-900 font-medium">Awaiting Approval</p>
              <p className="text-lg font-bold text-amber-800 tabular-nums mt-0.5">{analytics.awaitingApproval}</p>
            </div>
            <div className="border border-emerald-200 rounded-lg p-3">
              <p className="text-slate-600">Published</p>
              <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">{analytics.published}</p>
            </div>
            <div className="border border-emerald-200 bg-emerald-50/50 rounded-lg p-3">
              <p className="text-emerald-800 font-medium">Visible in Public Catalogue</p>
              <p className="text-lg font-bold text-emerald-800 tabular-nums mt-0.5">{visibleCatalogCount}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-slate-500">Failed Imports</p>
              <p className="text-lg font-bold text-red-700 tabular-nums mt-0.5">{analytics.failedImportsCount}</p>
            </div>
          </div>
        ) : null}

        {/* Actionable Pipeline Errors */}
        {diagnostics && diagnostics.actionableErrors.length > 0 ? (
          <div className="border border-amber-300 bg-amber-50/70 rounded-lg p-3.5 space-y-1.5 text-xs">
            <p className="font-semibold text-amber-950 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              Actionable Visibility &amp; Pipeline Notices ({diagnostics.actionableErrors.length})
            </p>
            <ul className="list-disc pl-5 space-y-1 text-amber-900">
              {diagnostics.actionableErrors.map((errMsg, idx) => (
                <li key={idx}>{errMsg}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Public Catalogue Visibility Diagnostic, Repair & DEMO Toggle Bar */}
        <div className="border border-slate-200 bg-slate-50/70 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <p className="font-semibold text-[#0f1111]">
              Unified Catalogue Visibility Diagnostic ({diagnostics?.storageMode === 'postgres' ? 'PostgreSQL' : 'Preview Store'})
            </p>
            <p className="text-slate-600">
              {missingCatalogCount === 0
                ? `All ${visibleCatalogCount} published genuine import(s) + ${diagnostics?.demoEnabled ? diagnostics.demoCount : 0} DEMO item(s) active in public API. Theoretical markup: $${analytics?.totalTheoreticalMarkupUsd.toFixed(2) ?? '0.00'} (+${config?.defaultMarkupPercent ?? 15}%).`
                : `${missingCatalogCount} published import(s) are missing unified catalogue links or public API visibility. Run safe repair to restore links without duplicating records.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={togglingDemo}
              onClick={() => handleToggleDemoCatalog(!(diagnostics?.demoEnabled ?? true))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-lg border disabled:opacity-50 ${
                diagnostics?.demoEnabled
                  ? 'bg-amber-100 text-amber-950 border-amber-300 hover:bg-amber-200'
                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {diagnostics?.demoEnabled
                ? `Hide DEMO Catalog (${diagnostics?.demoCount ?? 22})`
                : `Show DEMO Catalog (${diagnostics?.demoCount ?? 22})`}
            </button>
            <button
              type="button"
              disabled={checkingVisibility}
              onClick={handleCheckVisibility}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" />
              {checkingVisibility ? 'Checking...' : 'Check Public Visibility'}
            </button>
            <button
              type="button"
              disabled={repairingLinks}
              onClick={handleRepairLinks}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-lg disabled:opacity-50 ${
                missingCatalogCount > 0
                  ? 'text-white bg-emerald-700 hover:bg-emerald-800'
                  : 'text-slate-700 bg-slate-200 hover:bg-slate-300'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${repairingLinks ? 'animate-spin' : ''}`} />
              {repairingLinks ? 'Repairing...' : 'Repair Missing Links'}
            </button>
          </div>
        </div>

        {diagnostics && diagnostics.issues.length > 0 ? (
          <div className="border border-red-200 bg-red-50/50 rounded-lg p-3 space-y-1.5 text-xs">
            <p className="font-semibold text-red-900">
              Published Items Missing Public Visibility ({diagnostics.issues.length})
            </p>
            {diagnostics.issues.slice(0, 6).map((issue) => (
              <div key={issue.sweepItemId} className="bg-white border border-red-200 rounded px-2.5 py-1.5 text-slate-700">
                <strong className="text-slate-900">{issue.title}</strong> ({issue.sweepItemId}): {issue.reasons.join(' ')}
              </div>
            ))}
          </div>
        ) : null}

        {lastRepairResult && lastRepairResult.repairedCount > 0 ? (
          <div className="border border-emerald-200 bg-emerald-50/60 rounded-lg px-3 py-2 text-xs text-emerald-900">
            Repaired {lastRepairResult.repairedCount} catalogue link(s); {lastRepairResult.alreadyHealthyCount} already healthy.
          </div>
        ) : null}

        {analytics ? (
          <p className="text-[11px] text-slate-500">{analytics.theoreticalMarkupDisclaimer}</p>
        ) : null}
      </section>

      {/* Monitoring Alerts */}
      {unresolvedAlerts.length > 0 ? (
        <section className="border border-amber-200 bg-amber-50/70 rounded-xl p-4 space-y-2">
          <p className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-700" />
            Shipping & Availability Monitoring Alerts ({unresolvedAlerts.length})
          </p>
          <div className="space-y-1.5">
            {unresolvedAlerts.slice(0, 6).map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2 text-xs"
              >
                <div>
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

      {/* Primary Autonomous Tabs */}
      <nav aria-label="Autonomous Discovery Sections" className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {(
          [
            { id: 'catalog', label: `Live & Pending Catalog (${catalogQueueItems.length})` },
            { id: 'exceptions', label: `Exception Review Queue (${exceptionItems.length})` },
            { id: 'rejected_shipping', label: `Rejected Shipping (${rejectedShippingItems.length})` },
            { id: 'categories', label: `Discovery Categories (${discoveryCategories.length})` },
            { id: 'config', label: 'One-Time Configuration' },
            { id: 'runs', label: `Runs & Audit Logs (${discoveryRuns.length})` },
          ] as Array<{ id: AdminSweepTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              activeTab === tab.id
                ? 'bg-[#0f1111] text-white border-[#0f1111]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* TAB 1: Live & Pending Catalog */}
      {activeTab === 'catalog' ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0f1111]">
                Catalog Queue ({catalogQueueItems.length})
              </h3>
              <p className="text-xs text-slate-500">
                Auto-published and manually reviewed AliExpress & partner listings synced into unified MarketHub search and International Imports.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search discovered products"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search title, SKU, seller..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  setShippingFilter((prev) => (prev === 'FREE_TO_RWANDA' ? '' : 'FREE_TO_RWANDA'))
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  shippingFilter === 'FREE_TO_RWANDA'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                Free to Rwanda Only
              </button>
              <select
                aria-label="Filter by import status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Catalog Statuses</option>
                <option value="published">Published Live</option>
                <option value="pending_review">Pending Review</option>
                <option value="approved">Approved</option>
                <option value="unavailable">Unavailable</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {catalogQueueItems.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No discovered catalog products match the active filter yet. Configure AliExpress Affiliate credentials and start the Autonomous Engine, or use the optional Manual URL Sweep below.
            </div>
          ) : (
            <div className="space-y-3">
              {catalogQueueItems.map((item) => {
                const badge = SHIPPING_BADGE_MAP[item.rwandaShippingStatus];
                const sourceHref = safeExternalHref(item.affiliateUrl || item.sourceUrl);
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
                          {item.workflowStage ? (
                            <span className="px-2 py-0.5 text-[10px] font-mono bg-sky-50 text-sky-800 border border-sky-200 rounded">
                              {item.workflowStage}
                            </span>
                          ) : null}
                          <span className="text-[11px] text-slate-500">
                            {item.categoryName} · {item.sellerName || item.supplierPlatform}
                          </span>
                        </div>

                        <h4 className="text-sm font-semibold text-[#0f1111] line-clamp-2">
                          {item.title}
                        </h4>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
                          <span className="text-slate-600">
                            Supplier:{' '}
                            <strong className="text-[#0f1111] font-mono">
                              {formatMoney(item.supplierPrice, item.supplierCurrency, currencies)}
                            </strong>
                          </span>
                          <span className="text-emerald-800">
                            MarketHub (+{item.markupPercent}%):{' '}
                            <strong className="font-mono">
                              {formatMoney(item.displayedPrice, item.displayedCurrency, currencies)}
                            </strong>
                          </span>
                          {item.qualityScore != null ? (
                            <span className="text-slate-600">
                              Quality: <strong>{(item.qualityScore * 100).toFixed(0)}%</strong>
                            </span>
                          ) : null}
                          {item.affiliateCommissionRate != null ? (
                            <span className="text-slate-600">
                              Commission: <strong>{item.affiliateCommissionRate.toFixed(1)}%</strong>
                            </span>
                          ) : null}
                          {item.estimatedDeliveryMinDays != null ? (
                            <span className="text-slate-500">
                              ETA: {item.estimatedDeliveryMinDays}-{item.estimatedDeliveryMaxDays ?? item.estimatedDeliveryMinDays}d ({item.shippingMethod})
                            </span>
                          ) : null}
                          {item.sellerRating != null ? (
                            <span className="text-slate-600">
                              Rating: {item.sellerRating.toFixed(1)}
                              {item.reviewCount != null ? ` (${item.reviewCount})` : ''}
                            </span>
                          ) : null}
                        </div>

                        {sourceHref ? (
                          <a
                            href={sourceHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#007185] hover:underline"
                          >
                            Supplier / Affiliate Listing
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : null}
                      </div>
                    </div>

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
                          disabled={busy || reverifyingItemId === item.id}
                          onClick={() => handleReverifyItemShipping(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-800 bg-sky-50 hover:bg-sky-100 rounded-lg border border-sky-200 disabled:opacity-50"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          {reverifyingItemId === item.id ? 'Checking...' : 'Re-verify RW'}
                        </button>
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
                        Verified {formatDateShort(item.lastCheckedAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 2: Exception Review Queue */}
      {activeTab === 'exceptions' ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#0f1111]">
              Exception Review Queue ({exceptionItems.length})
            </h3>
            <p className="text-xs text-slate-500">
              Products held for admin confirmation due to uncertain category classification or mid-confidence canonical product matching (0.45–0.79).
            </p>
          </div>

          {exceptionItems.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No items require exception review right now. High-confidence matches and clean categories publish automatically.
            </div>
          ) : (
            <div className="space-y-3">
              {exceptionItems.map((item) => {
                const draft = exceptionDrafts[item.id] ?? {
                  categoryId: item.categoryId,
                  matchProductId: item.candidateMatchProductId || 'new',
                };
                const busy = actionItemId === item.id;
                return (
                  <div key={item.id} className="border border-amber-200 bg-amber-50/30 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="px-2 py-0.5 bg-amber-100 text-amber-900 font-semibold rounded">
                            EXCEPTION REVIEW
                          </span>
                          {item.classificationConfidence != null ? (
                            <span className="text-slate-600">
                              Category Confidence: <strong>{(item.classificationConfidence * 100).toFixed(0)}%</strong>
                            </span>
                          ) : null}
                          {item.matchConfidence != null ? (
                            <span className="text-slate-600">
                              Product Match Score: <strong>{(item.matchConfidence * 100).toFixed(0)}%</strong>
                            </span>
                          ) : null}
                        </div>
                        <h4 className="text-sm font-semibold text-[#0f1111]">{item.title}</h4>
                        <p className="text-xs text-amber-900">
                          Reason: {item.exceptionReason || 'Manual verification requested before publishing.'}
                        </p>
                        <p className="text-xs text-slate-600 tabular-nums">
                          Supplier: {formatMoney(item.supplierPrice, item.supplierCurrency, currencies)} →{' '}
                          <strong>MarketHub (+{item.markupPercent}%): {formatMoney(item.displayedPrice, item.displayedCurrency, currencies)}</strong>
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Assign Canonical MarketHub Category
                        </label>
                        <select
                          value={draft.categoryId}
                          onChange={(e) =>
                            setExceptionDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, categoryId: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                        >
                          {canonicalCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          Canonical Product Matching
                        </label>
                        <select
                          value={draft.matchProductId}
                          onChange={(e) =>
                            setExceptionDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, matchProductId: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="new">Create Separate Canonical Product</option>
                          {marketplaceProducts.map((mp) => (
                            <option key={mp.id} value={mp.id}>
                              Attach to: {mp.brand} — {mp.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleResolveException(item, 'reject')}
                        className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg disabled:opacity-50"
                      >
                        Reject Item
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleResolveException(item, 'approve_publish')}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
                      >
                        Approve & Publish
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 3: Rejected Shipping */}
      {activeTab === 'rejected_shipping' ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#0f1111]">
              Rejected Non-Free / Unverified Rwanda Shipping ({rejectedShippingItems.length})
            </h3>
            <p className="text-xs text-slate-500">
              Audit trail of discovered AliExpress products blocked from publishing because shipping to Rwanda (`RW`) was paid, unavailable, or lacked authoritative zero-cost verification.
            </p>
          </div>

          {rejectedShippingItems.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No rejected shipping items recorded.
            </div>
          ) : (
            <div className="space-y-3">
              {rejectedShippingItems.map((item) => {
                const badge = SHIPPING_BADGE_MAP[item.rwandaShippingStatus];
                const ev = item.shippingEvidence;
                return (
                  <div key={item.id} className="border border-red-200 bg-red-50/25 rounded-xl p-4 flex flex-col md:flex-row justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 text-[10px] font-semibold border rounded ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {item.categoryName} · ID: {item.supplierProductId}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-[#0f1111]">{item.title}</h4>
                      <p className="text-xs text-red-800">
                        {item.validationErrors.join(' ') || 'Did not meet FREE_TO_RWANDA requirements.'}
                      </p>
                      {ev ? (
                        <p className="text-[11px] text-slate-600 font-mono">
                          Evidence: dest={ev.destinationCountry} · carrier={ev.shippingMethod} · fee=
                          {ev.shippingCost != null ? `${ev.shippingCost} ${ev.shippingCurrency}` : 'unverified'} · checked=
                          {formatDateShort(ev.checkedAt)}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-start gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        Inspect / Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => runItemAction(item.id, 'delete')}
                        className="px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 4: Discovery Categories */}
      {activeTab === 'categories' ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0f1111] flex items-center gap-1.5">
                <FolderTree className="w-4 h-4 text-[#007185]" />
                Configured Discovery Categories ({discoveryCategories.length})
              </h3>
              <p className="text-xs text-slate-500">
                Category-scoped discovery targets across phones, computing, home & kitchen, fashion, beauty, baby, sports, automotive, tools, toys, office, and pet supplies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddCategory((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Category
            </button>
          </div>

          {showAddCategory ? (
            <form onSubmit={handleAddDiscoveryCategory} className="border border-slate-200 bg-[#f7f8f8] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                required
                placeholder="Category Display Name"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              />
              <select
                value={newCatSlug}
                onChange={(e) => setNewCatSlug(e.target.value)}
                className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Target MarketHub Category...</option>
                {canonicalCategories.map((cc) => (
                  <option key={cc.id} value={cc.slug}>
                    {cc.name}
                  </option>
                ))}
              </select>
              <input
                placeholder="AliExpress Category ID (optional)"
                value={newCatAliId}
                onChange={(e) => setNewCatAliId(e.target.value)}
                className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
              />
              <div className="flex gap-2">
                <input
                  required
                  placeholder="Keywords (comma separated)"
                  value={newCatKeywords}
                  onChange={(e) => setNewCatKeywords(e.target.value)}
                  className="flex-1 px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="submit"
                  className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {discoveryCategories.map((cat) => {
              const isEditing = editingCatId === cat.id;
              return (
                <div key={cat.id} className="p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-2 font-semibold text-[#0f1111] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cat.isEnabled}
                            onChange={() => toggleDiscoveryCategory(cat)}
                            className="rounded border-slate-300 text-emerald-700"
                          />
                          {cat.name}
                        </label>
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded font-mono text-[10px]">
                          MarketHub: {cat.markethubCategorySlug}
                        </span>
                        {cat.aliexpressCategoryId ? (
                          <span className="px-2 py-0.5 bg-sky-50 text-sky-800 rounded font-mono text-[10px]">
                            AliExpress ID: {cat.aliexpressCategoryId}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Keywords: {cat.keywords || '—'} · Last Run: {cat.lastItemCount} found ({cat.lastFreeRwandaCount} free to RW)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) {
                          setEditingCatId(null);
                        } else {
                          setEditingCatId(cat.id);
                          setCatKeywordsDraft(cat.keywords);
                          setCatAliIdDraft(cat.aliexpressCategoryId ?? '');
                          setCatTargetSlugDraft(cat.markethubCategorySlug);
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                    >
                      {isEditing ? 'Cancel' : 'Edit Mapping'}
                    </button>
                  </div>

                  {isEditing ? (
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-2">
                      <select
                        value={catTargetSlugDraft}
                        onChange={(e) => setCatTargetSlugDraft(e.target.value)}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        {canonicalCategories.map((cc) => (
                          <option key={cc.id} value={cc.slug}>
                            {cc.name}
                          </option>
                        ))}
                      </select>
                      <input
                        placeholder="AliExpress Category ID"
                        value={catAliIdDraft}
                        onChange={(e) => setCatAliIdDraft(e.target.value)}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                      />
                      <input
                        placeholder="Keywords (comma separated)"
                        value={catKeywordsDraft}
                        onChange={(e) => setCatKeywordsDraft(e.target.value)}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => saveCategoryEdit(cat.id)}
                        className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        Update Category
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* TAB 5: One-Time Configuration */}
      {activeTab === 'config' ? (
        <form
          onSubmit={handleSaveConfig}
          className="border border-slate-200 bg-white rounded-xl p-5 space-y-5"
        >
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#007185]" />
            <h3 className="text-sm font-bold text-[#0f1111]">
              One-Time Autonomous Discovery, 15% Markup & Quality Policy
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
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
                <option value="AUTO_PUBLISH">Auto-Publish (Strict Validation)</option>
                <option value="MANUAL_APPROVAL">Manual Approval Queue</option>
              </select>
            </div>
            <div>
              <label htmlFor="sweep-discovery-interval" className="block font-medium text-slate-700 mb-1">
                Discovery Interval (minutes)
              </label>
              <input
                id="sweep-discovery-interval"
                type="number"
                min="15"
                max="10080"
                value={discoveryInterval}
                onChange={(e) => setDiscoveryInterval(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="sweep-products-per-run" className="block font-medium text-slate-700 mb-1">
                Target Products Per Run
              </label>
              <input
                id="sweep-products-per-run"
                type="number"
                min="1"
                max="200"
                value={productsPerRun}
                onChange={(e) => setProductsPerRun(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-min-price" className="block font-medium text-slate-700 mb-1">
                Min Supplier Price (USD)
              </label>
              <input
                id="sweep-min-price"
                type="number"
                min="0"
                step="0.5"
                placeholder="Optional"
                value={minPriceUsd}
                onChange={(e) => setMinPriceUsd(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-max-price" className="block font-medium text-slate-700 mb-1">
                Max Supplier Price (USD)
              </label>
              <input
                id="sweep-max-price"
                type="number"
                min="0"
                step="1"
                placeholder="Optional"
                value={maxPriceUsd}
                onChange={(e) => setMaxPriceUsd(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-min-rating" className="block font-medium text-slate-700 mb-1">
                Min Seller Rating (0–5)
              </label>
              <input
                id="sweep-min-rating"
                type="number"
                min="0"
                max="5"
                step="0.1"
                placeholder="Optional"
                value={minSellerRating}
                onChange={(e) => setMinSellerRating(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="sweep-min-reviews" className="block font-medium text-slate-700 mb-1">
                Min Review Count
              </label>
              <input
                id="sweep-min-reviews"
                type="number"
                min="0"
                placeholder="Optional"
                value={minReviewCount}
                onChange={(e) => setMinReviewCount(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-max-delivery" className="block font-medium text-slate-700 mb-1">
                Max Delivery Days to RW
              </label>
              <input
                id="sweep-max-delivery"
                type="number"
                min="1"
                placeholder="Optional"
                value={maxDeliveryDays}
                onChange={(e) => setMaxDeliveryDays(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-monitor-interval" className="block font-medium text-slate-700 mb-1">
                Price Monitor Interval (min)
              </label>
              <input
                id="sweep-monitor-interval"
                type="number"
                min="15"
                value={monitorInterval}
                onChange={(e) => setMonitorInterval(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-max-rpm" className="block font-medium text-slate-700 mb-1">
                API Rate Limit (req/min)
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
            <div>
              <label htmlFor="sweep-products-per-cat" className="block font-medium text-slate-700 mb-1">
                Products Per Category
              </label>
              <input
                id="sweep-products-per-cat"
                type="number"
                min="1"
                max="50"
                value={productsPerCategory}
                onChange={(e) => setProductsPerCategory(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-daily-api-limit" className="block font-medium text-slate-700 mb-1">
                Daily API Request Limit
              </label>
              <input
                id="sweep-daily-api-limit"
                type="number"
                min="10"
                max="100000"
                value={dailyApiRequestLimit}
                onChange={(e) => setDailyApiRequestLimit(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-min-quality" className="block font-medium text-slate-700 mb-1">
                Min Quality Score (0–1)
              </label>
              <input
                id="sweep-min-quality"
                type="number"
                min="0"
                max="1"
                step="0.05"
                value={minQualityScore}
                onChange={(e) => setMinQualityScore(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-max-imported" className="block font-medium text-slate-700 mb-1">
                Max Imported Products Cap
              </label>
              <input
                id="sweep-max-imported"
                type="number"
                min="1"
                max="50000"
                value={maxImportedProducts}
                onChange={(e) => setMaxImportedProducts(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-max-retries" className="block font-medium text-slate-700 mb-1">
                Max Retry Attempts
              </label>
              <input
                id="sweep-max-retries"
                type="number"
                min="1"
                max="10"
                value={maxRetryAttempts}
                onChange={(e) => setMaxRetryAttempts(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sweep-retry-backoff" className="block font-medium text-slate-700 mb-1">
                Retry Backoff (minutes)
              </label>
              <input
                id="sweep-retry-backoff"
                type="number"
                min="1"
                max="1440"
                value={retryBackoffMinutes}
                onChange={(e) => setRetryBackoffMinutes(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Category Markup Overrides */}
          <div className="border-t border-slate-100 pt-3 space-y-2">
            <p className="text-xs font-medium text-slate-700">Category-Specific Markup Overrides</p>
            <div className="flex flex-wrap gap-2 text-xs max-w-xl">
              <select
                aria-label="Category for markup override"
                value={catOverrideSlug}
                onChange={(e) => setCatOverrideSlug(e.target.value)}
                className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select category...</option>
                {canonicalCategories.map((cat) => (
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
                className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg"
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
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-medium"
              >
                Add Override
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
              Strictly require verified FREE_TO_RWANDA before auto-publishing
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={enableDuplicateDetection}
                onChange={(e) => setEnableDuplicateDetection(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              Enable duplicate detection (canonical URL, supplier product ID &amp; GTIN)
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
            className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
          >
            {savingConfig ? 'Saving...' : 'Save Configuration'}
          </button>
        </form>
      ) : null}

      {/* TAB 6: Discovery Runs & Audit History */}
      {activeTab === 'runs' ? (
        <section className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0f1111]">
            Autonomous Discovery Run History ({discoveryRuns.length})
          </h3>

          {discoveryRuns.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No autonomous discovery runs have completed yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {discoveryRuns.map((run) => (
                <div key={run.id} className="py-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">{run.id}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">
                        {run.triggerSource} · worker: {run.workerId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          run.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : run.status === 'rate_limited'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {run.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(run.status === 'failed' || run.status === 'partial' || run.status === 'rate_limited') ? (
                        <button
                          type="button"
                          disabled={retryingRunId === run.id}
                          onClick={() => handleRetryDiscoveryRun(run.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded border border-slate-300 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${retryingRunId === run.id ? 'animate-spin' : ''}`} />
                          {retryingRunId === run.id ? 'Retrying...' : 'Retry Run'}
                        </button>
                      ) : null}
                      <span className="text-slate-500">{formatDateShort(run.startedAt)}</span>
                    </div>
                  </div>
                  <p className="text-slate-600 tabular-nums">
                    Categories: {run.categoriesCompleted}/{run.categoriesTotal} · Discovered: {run.discoveredCount} · Free RW: {run.freeRwandaCount} · Rejected Shipping: {run.rejectedShippingCount} · Published: {run.publishedCount} · Exceptions: {run.exceptionCount} · Duplicates: {run.duplicateCount}
                  </p>
                  {run.errorMessage ? <p className="text-red-700">{run.errorMessage}</p> : null}
                </div>
              ))}
            </div>
          )}

          {publicationHistory.length > 0 ? (
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h4 className="text-xs font-bold text-[#0f1111]">
                Recent Publication &amp; Workflow Audit ({publicationHistory.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-[11px]">
                {publicationHistory.slice(0, 12).map((entry) => (
                  <div key={entry.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="font-semibold text-slate-900">{entry.action}</span>
                      <span className="text-slate-500 ml-2">Item {entry.sweepItemId}</span>
                      {entry.reason ? <p className="text-slate-600">{entry.reason}</p> : null}
                    </div>
                    <span className="text-slate-400">
                      {entry.actor} · {formatDateShort(entry.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {supplierStatusHistory.length > 0 ? (
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h4 className="text-xs font-bold text-[#0f1111]">
                Supplier Status &amp; Shipping Transitions ({supplierStatusHistory.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-[11px]">
                {supplierStatusHistory.slice(0, 12).map((entry) => (
                  <div key={entry.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="font-semibold text-slate-900">
                        {entry.previousShippingStatus ?? '—'} → {entry.nextShippingStatus ?? '—'}
                      </span>
                      <span className="text-slate-500 ml-2">
                        {entry.previousStatus ?? '—'} → {entry.nextStatus}
                      </span>
                      {entry.note ? <p className="text-slate-600">{entry.note}</p> : null}
                    </div>
                    <span className="text-slate-400">{formatDateShort(entry.recordedAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Secondary Optional Tool: Manual URL Sweep (Collapsed by default) */}
      <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowManualSweep((prev) => !prev)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left bg-[#f7f8f8] hover:bg-slate-100 transition-colors"
        >
          <div>
            <span className="text-xs font-bold text-[#0f1111]">
              Optional Secondary Tool: Manual URL Sweep
            </span>
            <p className="text-[11px] text-slate-500">
              Ad-hoc import for individual AliExpress product URLs or authorized HTTPS partner feeds outside scheduled autonomous discovery.
            </p>
          </div>
          {showManualSweep ? (
            <ChevronDown className="w-4 h-4 text-slate-600" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-600" />
          )}
        </button>

        {showManualSweep ? (
          <form onSubmit={handleManualUrlSweep} className="p-5 space-y-4 border-t border-slate-200">
            <div>
              <label htmlFor="sweep-urls-input" className="block text-xs font-medium text-slate-700 mb-1">
                Target URLs (HTTPS, one per line)
              </label>
              <textarea
                id="sweep-urls-input"
                rows={3}
                value={urlsText}
                onChange={(e) => setUrlsText(e.target.value)}
                placeholder="https://www.aliexpress.com/item/1005006888999.html"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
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
                  {canonicalCategories.map((cat) => (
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

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={sweepingManual}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {sweepingManual ? 'Sweeping...' : 'Run Manual URL Sweep'}
              </button>
            </div>
          </form>
        ) : null}
      </section>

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
                Edit Discovered Product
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
                    {canonicalCategories.map((c) => (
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
              <div className="grid grid-cols-2 gap-3">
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
                <div>
                  <label htmlFor="edit-sw-avail" className="block font-medium text-slate-700 mb-1">
                    Stock Availability
                  </label>
                  <select
                    id="edit-sw-avail"
                    value={editAvailability}
                    onChange={(e) => setEditAvailability(e.target.value as AvailabilityStatus)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="in_stock">In Stock</option>
                    <option value="low_stock">Low Stock</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="unavailable">Unavailable</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="edit-sw-aff" className="block font-medium text-slate-700 mb-1">
                  Affiliate / Purchase URL (HTTPS)
                </label>
                <input
                  id="edit-sw-aff"
                  type="url"
                  value={editAffiliateUrl}
                  onChange={(e) => setEditAffiliateUrl(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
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
