import { useEffect, useState } from 'react';
import {
  Shield,
  Sparkles,
  CheckCircle2,
  XCircle,
  Download,
  FileText,
  Store as StoreIcon,
} from 'lucide-react';
import type {
  AdminCountryScope,
  AuditLogEntry,
  BiSubscriptionStatus,
  BusinessIntelligencePlan,
  BusinessIntelligenceSubscription,
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  FxProviderConfig,
  FxRateHistoryEntry,
  IntelligenceReportExport,
  ListingVisibilityTier,
  MarketplaceConnector,
  OrderRecord,
  Product,
  ProductListing,
  ProductMatchRecord,
  PublicUser,
  ScanJob,
  Store,
  SubscriptionPlan,
  SystemSettings,
  UserRole,
  Vendor,
  VendorVerificationDocument,
  VendorVerificationStatus,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney } from '../utils/format.ts';
import { ConnectorManagerPanel } from './ConnectorManagerPanel.tsx';
import { AdminInternationalImportsPanel } from './AdminInternationalImportsPanel.tsx';
import { AdminProductSweepPanel } from './AdminProductSweepPanel.tsx';
import { BusinessReportsPanel } from './BusinessReportsPanel.tsx';

interface AdminOverviewPayload {
  users: PublicUser[];
  vendors: Vendor[];
  stores: Store[];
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
  deliveryDestinations: DeliveryDestination[];
  fxProviderConfig: FxProviderConfig;
  fxRateHistory: FxRateHistoryEntry[];
  subscriptionPlans: SubscriptionPlan[];
  businessIntelligencePlans: BusinessIntelligencePlan[];
  businessIntelligenceSubscriptions: BusinessIntelligenceSubscription[];
  intelligenceReportExports: IntelligenceReportExport[];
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
  | 'international_imports'
  | 'product_sweep'
  | 'scan_history'
  | 'matching'
  | 'vendors'
  | 'products'
  | 'users'
  | 'bi_subscriptions'
  | 'bi_reports'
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

  // Country editor & creation
  const [editingCountryCode, setEditingCountryCode] = useState<CountryCode | null>(null);
  const [countryDefaultCurrency, setCountryDefaultCurrency] = useState<CurrencyCode>('RWF');
  const [countrySupportedText, setCountrySupportedText] = useState('RWF, USD');
  const [countryTaxLabel, setCountryTaxLabel] = useState('');
  const [countryVatRate, setCountryVatRate] = useState('18');
  const [countryDutyRate, setCountryDutyRate] = useState('25');
  const [countryClearingFee, setCountryClearingFee] = useState('12');
  const [countryDeliveryNotes, setCountryDeliveryNotes] = useState('');

  const [newCountryCode, setNewCountryCode] = useState('');
  const [newCountryName, setNewCountryName] = useState('');
  const [newCountryCurrency, setNewCountryCurrency] = useState('');
  const [newCountryDialCode, setNewCountryDialCode] = useState('+251');
  const [newCountryTaxLabel, setNewCountryTaxLabel] = useState('');
  const [newCountryVat, setNewCountryVat] = useState('15');
  const [newCountryDuty, setNewCountryDuty] = useState('20');
  const [newCountryDeliveryNotes, setNewCountryDeliveryNotes] = useState('');

  // Delivery destination creation
  const [destCountryCode, setDestCountryCode] = useState<CountryCode>('RW');
  const [destCityOrZone, setDestCityOrZone] = useState('');
  const [destCarrierName, setDestCarrierName] = useState('');
  const [destDaysMin, setDestDaysMin] = useState('1');
  const [destDaysMax, setDestDaysMax] = useState('3');
  const [destShippingFee, setDestShippingFee] = useState('6');
  const [destCrossBorder, setDestCrossBorder] = useState(true);

  // FX Provider Config
  const [fxProviderName, setFxProviderName] = useState('');
  const [fxEndpointUrl, setFxEndpointUrl] = useState('');
  const [fxBaseCurrency, setFxBaseCurrency] = useState<CurrencyCode>('USD');
  const [fxRefreshInterval, setFxRefreshInterval] = useState('360');
  const [fxAuthEnv, setFxAuthEnv] = useState('');
  const [fxEnabled, setFxEnabled] = useState(true);
  const [fxSyncing, setFxSyncing] = useState(false);

  // User Country Scope editor
  const [scopeUserId, setScopeUserId] = useState<string | null>(null);
  const [scopeCountryCode, setScopeCountryCode] = useState<CountryCode | '*'>('RW');
  const [scopeSettingsPerm, setScopeSettingsPerm] = useState(true);
  const [scopeListingsPerm, setScopeListingsPerm] = useState(true);
  const [scopeVendorsPerm, setScopeVendorsPerm] = useState(true);
  const [scopeConnectorsPerm, setScopeConnectorsPerm] = useState(false);

  // Vendor verification & subscription plan editor state
  const [vendorReviewNotes, setVendorReviewNotes] = useState<Record<string, string>>({});
  const [vendorPlanDrafts, setVendorPlanDrafts] = useState<Record<string, string>>({});
  const [vendorCheckoutDrafts, setVendorCheckoutDrafts] = useState<Record<string, boolean>>({});
  const [planDrafts, setPlanDrafts] = useState<
    Record<
      string,
      {
        monthlyPriceRwf: string;
        maxListings: string;
        listingVisibility: ListingVisibilityTier;
        commissionRatePercent: string;
        maxVariantsPerProduct: string;
        csvBulkImport: boolean;
        feedIntegrationsEnabled: boolean;
        isActive: boolean;
      }
    >
  >({});
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [savingVendorId, setSavingVendorId] = useState<string | null>(null);

  // Business Intelligence Subscription Admin Editor & Embedded Report Filters
  const [biTargetUserId, setBiTargetUserId] = useState('');
  const [biPlanId, setBiPlanId] = useState('bi-analyst-pro');
  const [biStatus, setBiStatus] = useState<BiSubscriptionStatus>('active');
  const [biOrganizationName, setBiOrganizationName] = useState('');
  const [biBillingCycle, setBiBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [biExpiresAt, setBiExpiresAt] = useState('');
  const [savingBiSub, setSavingBiSub] = useState(false);

  const [adminReportCountry, setAdminReportCountry] = useState<CountryCode | 'ALL'>('ALL');
  const [adminReportCurrency, setAdminReportCurrency] = useState<CurrencyCode>('RWF');
  const [adminReportDateFrom, setAdminReportDateFrom] = useState('');
  const [adminReportDateTo, setAdminReportDateTo] = useState('');
  const [adminReportVerifiedOnly, setAdminReportVerifiedOnly] = useState(false);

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
      const payload = json as AdminOverviewPayload;
      setData(payload);
      if (payload.fxProviderConfig) {
        setFxProviderName(payload.fxProviderConfig.providerName);
        setFxEndpointUrl(payload.fxProviderConfig.endpointUrl);
        setFxBaseCurrency(payload.fxProviderConfig.baseCurrency);
        setFxRefreshInterval(String(payload.fxProviderConfig.refreshIntervalMinutes));
        setFxAuthEnv(payload.fxProviderConfig.authHeaderEnv ?? '');
        setFxEnabled(payload.fxProviderConfig.isEnabled);
      }
      const nextNotes: Record<string, string> = {};
      const nextVendorPlans: Record<string, string> = {};
      const nextVendorCheckout: Record<string, boolean> = {};
      for (const v of payload.vendors) {
        nextNotes[v.id] = v.verificationNote ?? '';
        nextVendorPlans[v.id] = v.subscriptionPlanId;
        nextVendorCheckout[v.id] = v.internalCheckoutEnabled;
      }
      setVendorReviewNotes(nextNotes);
      setVendorPlanDrafts(nextVendorPlans);
      setVendorCheckoutDrafts(nextVendorCheckout);

      const nextPlanDrafts: typeof planDrafts = {};
      for (const p of payload.subscriptionPlans) {
        nextPlanDrafts[p.id] = {
          monthlyPriceRwf: String(p.monthlyPriceRwf),
          maxListings: String(p.maxListings),
          listingVisibility: p.listingVisibility ?? 'standard',
          commissionRatePercent: String(p.commissionRatePercent),
          maxVariantsPerProduct: String(p.maxVariantsPerProduct ?? 10),
          csvBulkImport: Boolean(p.csvBulkImport),
          feedIntegrationsEnabled: Boolean(p.feedIntegrationsEnabled),
          isActive: p.isActive !== false,
        };
      }
      setPlanDrafts(nextPlanDrafts);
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

  async function updateVendor(
    id: string,
    verificationStatus: VendorVerificationStatus,
    internalCheckoutEnabled: boolean,
    options?: {
      verificationNote?: string;
      storeApproved?: boolean;
      subscriptionPlanId?: string;
    },
  ) {
    setError(null);
    setFeedback(null);
    setSavingVendorId(id);
    try {
      const resp = await fetch(`/api/admin/vendors/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          verificationStatus,
          internalCheckoutEnabled,
          verificationNote: options?.verificationNote,
          storeApproved: options?.storeApproved,
          subscriptionPlanId: options?.subscriptionPlanId,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setError(json.error || 'Failed to update vendor.');
        return;
      }
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Updated vendor status to ${verificationStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update vendor.');
    } finally {
      setSavingVendorId(null);
    }
  }

  async function saveSubscriptionPlan(planId: string) {
    const draft = planDrafts[planId];
    if (!draft) return;
    setError(null);
    setFeedback(null);
    setSavingPlanId(planId);
    try {
      const resp = await fetch(`/api/admin/subscription-plans/${encodeURIComponent(planId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          monthlyPriceRwf: Number(draft.monthlyPriceRwf),
          maxListings: Number(draft.maxListings),
          listingVisibility: draft.listingVisibility,
          commissionRatePercent: Number(draft.commissionRatePercent),
          maxVariantsPerProduct: Number(draft.maxVariantsPerProduct),
          csvBulkImport: draft.csvBulkImport,
          feedIntegrationsEnabled: draft.feedIntegrationsEnabled,
          isActive: draft.isActive,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setError(json.error || 'Failed to update subscription plan.');
        return;
      }
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Saved subscription plan configuration (${json.plan?.name ?? planId}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update subscription plan.');
    } finally {
      setSavingPlanId(null);
    }
  }

  async function downloadVendorDocument(doc: VendorVerificationDocument) {
    if (!authToken) return;
    setError(null);
    try {
      const resp = await fetch(doc.url, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        throw new Error(errJson.error || 'Unable to download verification document.');
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = doc.fileName || 'verification-document';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download document.');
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

  async function toggleCountry(country: CountryRegion) {
    setError(null);
    setFeedback(null);
    const resp = await fetch(`/api/admin/countries/${encodeURIComponent(country.code)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ isEnabled: !country.isEnabled }),
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to update country status.');
      return;
    }
    await loadOverview();
    await onBootstrapRefresh();
    setFeedback(`Updated regional availability for ${country.name} (${country.code}).`);
  }

  function startEditCountry(c: CountryRegion) {
    setEditingCountryCode(c.code);
    setCountryDefaultCurrency(c.defaultCurrency);
    setCountrySupportedText((c.supportedCurrencies ?? [c.defaultCurrency]).join(', '));
    setCountryTaxLabel(c.taxConfig?.taxLabel ?? `${c.code} VAT & Customs`);
    setCountryVatRate(String(c.taxConfig?.vatRatePercent ?? 18));
    setCountryDutyRate(String(c.taxConfig?.importDutyPercent ?? 25));
    setCountryClearingFee(String(c.taxConfig?.clearingFeeUsd ?? 12));
    setCountryDeliveryNotes(c.deliveryNotes ?? '');
  }

  async function saveCountryConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCountryCode) return;
    setError(null);
    setFeedback(null);
    try {
      const supportedCurrencies = countrySupportedText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const resp = await fetch(`/api/admin/countries/${encodeURIComponent(editingCountryCode)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          defaultCurrency: countryDefaultCurrency,
          supportedCurrencies: Array.from(new Set([countryDefaultCurrency, ...supportedCurrencies])),
          deliveryNotes: countryDeliveryNotes,
          taxConfig: {
            taxLabel: countryTaxLabel,
            vatRatePercent: Number(countryVatRate),
            importDutyPercent: Number(countryDutyRate),
            clearingFeeUsd: Number(countryClearingFee),
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save country configuration.');
      setEditingCountryCode(null);
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Updated tax, currency, and delivery settings for ${json.country.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save country configuration.');
    }
  }

  async function addNewCountry(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const code = newCountryCode.trim().toUpperCase();
      const defaultCurrency = newCountryCurrency.trim().toUpperCase() || 'USD';
      const resp = await fetch('/api/admin/countries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          code,
          name: newCountryName.trim(),
          defaultCurrency,
          supportedCurrencies: [defaultCurrency, 'USD'],
          dialCode: newCountryDialCode.trim() || '+250',
          deliveryNotes: newCountryDeliveryNotes.trim() || undefined,
          taxConfig: {
            taxLabel: newCountryTaxLabel.trim() || `${code} VAT & Customs`,
            vatRatePercent: Number(newCountryVat),
            importDutyPercent: Number(newCountryDuty),
            clearingFeeUsd: 15,
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to add country.');
      setNewCountryCode('');
      setNewCountryName('');
      setNewCountryCurrency('');
      setNewCountryTaxLabel('');
      setNewCountryDeliveryNotes('');
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Added market ${json.country.name} (${json.country.code}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add country.');
    }
  }

  async function addDeliveryDestination(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/delivery-destinations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          countryCode: destCountryCode,
          cityOrZone: destCityOrZone.trim(),
          regionType: destCrossBorder ? 'cross_border' : 'domestic',
          carrierName: destCarrierName.trim() || 'Regional Express Logistics',
          estimatedDaysMin: Number(destDaysMin),
          estimatedDaysMax: Number(destDaysMax),
          baseShippingFee: Number(destShippingFee),
          currencyCode: 'USD',
          cashOnDelivery: !destCrossBorder,
          isActive: true,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to create delivery zone.');
      setDestCityOrZone('');
      setDestCarrierName('');
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback(`Saved delivery destination "${json.destination.cityOrZone}" (${json.destination.countryCode}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save delivery zone.');
    }
  }

  async function toggleDeliveryActive(dest: DeliveryDestination) {
    setError(null);
    const resp = await fetch(`/api/admin/delivery-destinations/${encodeURIComponent(dest.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ isActive: !dest.isActive }),
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to update delivery destination.');
      return;
    }
    await loadOverview();
    await onBootstrapRefresh();
  }

  async function removeDeliveryDestination(dest: DeliveryDestination) {
    setError(null);
    const resp = await fetch(`/api/admin/delivery-destinations/${encodeURIComponent(dest.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to remove delivery destination.');
      return;
    }
    await loadOverview();
    await onBootstrapRefresh();
    setFeedback(`Removed delivery destination "${dest.cityOrZone}".`);
  }

  async function saveFxConfig(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/admin/fx/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          providerName: fxProviderName,
          endpointUrl: fxEndpointUrl,
          baseCurrency: fxBaseCurrency,
          refreshIntervalMinutes: Number(fxRefreshInterval),
          authHeaderEnv: fxAuthEnv,
          isEnabled: fxEnabled,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to update FX provider config.');
      await loadOverview();
      await onBootstrapRefresh();
      setFeedback('Saved FX provider configuration.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save FX config.');
    }
  }

  async function syncFxRatesNow() {
    setError(null);
    setFeedback(null);
    setFxSyncing(true);
    try {
      const resp = await fetch('/api/admin/fx/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      await loadOverview();
      await onBootstrapRefresh();
      if (!resp.ok) throw new Error(json.error || 'FX sync failed.');
      setFeedback(json.message || 'Synchronized live exchange rates.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync exchange rates.');
    } finally {
      setFxSyncing(false);
    }
  }

  async function updateUserRole(targetUser: PublicUser, role: UserRole) {
    setError(null);
    const resp = await fetch(`/api/admin/users/${encodeURIComponent(targetUser.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ role }),
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to update role.');
      return;
    }
    await loadOverview();
    setFeedback(`Updated role for ${targetUser.email} to ${role}.`);
  }

  async function saveUserCountryScope(e: React.FormEvent, targetUser: PublicUser) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const existingScopes = (targetUser.countryScopes ?? []).filter(
      (s) => s.countryCode !== scopeCountryCode,
    );
    const nextScopes: Omit<AdminCountryScope, 'userId'>[] = [
      ...existingScopes.map((s) => ({
        countryCode: s.countryCode,
        canManageSettings: s.canManageSettings,
        canModerateListings: s.canModerateListings,
        canVerifyVendors: s.canVerifyVendors,
        canManageConnectors: s.canManageConnectors,
      })),
      {
        countryCode: scopeCountryCode,
        canManageSettings: scopeSettingsPerm,
        canModerateListings: scopeListingsPerm,
        canVerifyVendors: scopeVendorsPerm,
        canManageConnectors: scopeConnectorsPerm,
      },
    ];
    const resp = await fetch(`/api/admin/users/${encodeURIComponent(targetUser.id)}/country-scopes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ scopes: nextScopes }),
    });
    const json = await resp.json();
    if (!resp.ok) {
      setError(json.error || 'Failed to assign country scope.');
      return;
    }
    setScopeUserId(null);
    await loadOverview();
    setFeedback(`Updated country permissions for ${targetUser.email}.`);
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

  async function saveBiSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!biTargetUserId) {
      setError('Select a user account to assign or update a Business Intelligence subscription.');
      return;
    }
    setError(null);
    setFeedback(null);
    setSavingBiSub(true);
    try {
      const resp = await fetch(`/api/admin/intelligence/subscriptions/${encodeURIComponent(biTargetUserId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          planId: biPlanId,
          status: biStatus,
          organizationName: biOrganizationName.trim() || undefined,
          billingCycle: biBillingCycle,
          expiresAt: biExpiresAt ? new Date(`${biExpiresAt}T23:59:59Z`).toISOString() : null,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json.error || 'Failed to save Business Intelligence subscription.');
      }
      await loadOverview();
      setFeedback(
        `Saved BI subscription (${json.subscription?.planId ?? biPlanId} · ${json.subscription?.status ?? biStatus}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save BI subscription.');
    } finally {
      setSavingBiSub(false);
    }
  }

  async function quickUpdateBiStatus(sub: BusinessIntelligenceSubscription, nextStatus: BiSubscriptionStatus) {
    setError(null);
    setFeedback(null);
    setSavingBiSub(true);
    try {
      const resp = await fetch(`/api/admin/intelligence/subscriptions/${encodeURIComponent(sub.userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          planId: sub.planId,
          status: nextStatus,
          organizationName: sub.organizationName,
          billingCycle: sub.billingCycle,
          expiresAt: sub.expiresAt,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json.error || 'Failed to update BI subscription status.');
      }
      await loadOverview();
      setFeedback(`Updated BI subscription for ${sub.userEmail ?? sub.userId} to ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update BI subscription.');
    } finally {
      setSavingBiSub(false);
    }
  }

  const sidebarItems: { id: AdminSection; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'bi_reports', label: 'Executive BI Reports' },
    { id: 'bi_subscriptions', label: 'BI Subscriptions & Exports' },
    { id: 'marketplaces', label: 'Marketplaces & Scanner' },
    { id: 'international_imports', label: 'International Imports' },
    { id: 'product_sweep', label: 'Product Sweep' },
    { id: 'scan_history', label: 'Scan History & Logs' },
    { id: 'matching', label: 'AI Product Matching' },
    { id: 'vendors', label: 'Vendors & Approvals' },
    { id: 'products', label: 'Listings & Moderation' },
    { id: 'users', label: 'Users & Country Roles' },
    { id: 'categories', label: 'Categories' },
    { id: 'regional', label: 'Countries, Delivery & FX' },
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
                      {data.connectors.filter((c) => c.status === 'active' && c.isEnabled).length} / {data.connectors.length}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {data.connectors.filter((c) => c.compliance?.authorizationStatus === 'awaiting_authorization').length}{' '}
                      awaiting auth ·{' '}
                      {data.connectors.filter((c) => c.status === 'error' || c.consecutiveFailures > 0).length} failed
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
              <ConnectorManagerPanel
                connectors={data.connectors}
                countries={data.countries}
                scanJobs={data.scanJobs}
                authToken={authToken}
                onRefresh={async () => {
                  await loadOverview();
                  await onBootstrapRefresh();
                }}
                onFeedback={(msg) => {
                  setError(null);
                  setFeedback(msg);
                }}
                onError={(msg) => {
                  setFeedback(null);
                  setError(msg);
                }}
              />
            ) : null}

            {section === 'international_imports' ? (
              <AdminInternationalImportsPanel
                authToken={authToken ?? ''}
                onFeedback={(msg) => {
                  setError(null);
                  setFeedback(msg);
                }}
                onError={(msg) => {
                  setFeedback(null);
                  setError(msg);
                }}
                onRefreshStorefront={async () => {
                  await loadOverview();
                  await onBootstrapRefresh();
                }}
              />
            ) : null}

            {section === 'product_sweep' ? (
              <AdminProductSweepPanel
                authToken={authToken ?? ''}
                currencies={data.currencies}
                onFeedback={(msg) => {
                  setError(null);
                  setFeedback(msg);
                }}
                onError={(msg) => {
                  setFeedback(null);
                  setError(msg);
                }}
                onRefreshStorefront={async () => {
                  await loadOverview();
                  await onBootstrapRefresh();
                }}
              />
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
              <div className="space-y-6">
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        East African Vendor Applications & Verification ({data.vendors.length})
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Review merchant registration records, documents, country currency assignments, and storefront approvals.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
                      <span>
                        Verified:{' '}
                        <strong className="text-emerald-700">
                          {data.vendors.filter((v) => v.verificationStatus === 'verified' || v.verificationStatus === 'approved').length}
                        </strong>
                      </span>
                      <span>
                        Pending:{' '}
                        <strong className="text-amber-700">
                          {data.vendors.filter((v) => v.verificationStatus === 'pending').length}
                        </strong>
                      </span>
                      <span>
                        Rejected/Suspended:{' '}
                        <strong className="text-red-700">
                          {data.vendors.filter((v) => v.verificationStatus === 'rejected' || v.verificationStatus === 'suspended').length}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-200">
                    {data.vendors.map((v) => {
                      const store = (data.stores ?? []).find((s) => s.vendorId === v.id);
                      const status = v.verificationStatus === 'approved' ? 'verified' : v.verificationStatus;
                      const statusColor =
                        status === 'verified'
                          ? 'text-emerald-700'
                          : status === 'pending'
                            ? 'text-amber-700'
                            : 'text-red-700';
                      const reviewNote = vendorReviewNotes[v.id] ?? v.verificationNote ?? '';
                      const selectedPlanId = vendorPlanDrafts[v.id] ?? v.subscriptionPlanId;
                      const checkoutEnabled = vendorCheckoutDrafts[v.id] ?? v.internalCheckoutEnabled;
                      const isSaving = savingVendorId === v.id;

                      return (
                        <div key={v.id} className="py-5 space-y-4">
                          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                            <div className="flex items-start gap-3.5 min-w-0">
                              <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                                {v.logoUrl ? (
                                  <img
                                    src={v.logoUrl}
                                    alt={`${v.businessName} logo`}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <StoreIcon className="w-5 h-5 text-slate-400" />
                                )}
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-slate-900">{v.businessName}</p>
                                  <span className={`text-xs font-semibold uppercase tracking-wide ${statusColor}`}>
                                    {status}
                                  </span>
                                  {store ? (
                                    <span className="text-xs text-slate-500">
                                      · Store: <strong className="text-slate-700">{store.name}</strong> (
                                      {store.isApproved ? 'Store Live' : 'Store Pending'})
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-400">· No storefront configured yet</span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-600">
                                  {v.city}, {v.countryCode} · Currency:{' '}
                                  <strong className="text-slate-800">{v.defaultCurrency ?? 'RWF'}</strong>
                                  {v.businessAddress ? ` · ${v.businessAddress}` : ''}
                                </p>
                                <p className="text-xs text-slate-500">
                                  Reg #: {v.registrationNumber || 'Not provided'}
                                  {v.taxId ? ` · Tax ID: ${v.taxId}` : ''} · Contact: {v.contactEmail || '—'}
                                  {v.contactPhone ? ` · ${v.contactPhone}` : ''}
                                </p>
                                {store?.description ? (
                                  <p className="text-xs text-slate-600 line-clamp-2 max-w-2xl">
                                    {store.description}
                                  </p>
                                ) : null}
                                {v.productCategoryIds && v.productCategoryIds.length > 0 ? (
                                  <p className="text-xs text-slate-500">
                                    Categories:{' '}
                                    <span className="text-slate-700">
                                      {v.productCategoryIds
                                        .map((cid) => data.categories.find((c) => c.id === cid || c.slug === cid)?.name ?? cid)
                                        .join(', ')}
                                    </span>
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0">
                              <div className="flex items-center gap-2 text-xs">
                                <label className="text-slate-500" htmlFor={`vendor-plan-${v.id}`}>
                                  Plan:
                                </label>
                                <select
                                  id={`vendor-plan-${v.id}`}
                                  value={selectedPlanId}
                                  onChange={(e) =>
                                    setVendorPlanDrafts((prev) => ({ ...prev, [v.id]: e.target.value }))
                                  }
                                  className="px-2 py-1 border border-slate-300 rounded-lg bg-white text-slate-800"
                                >
                                  {data.subscriptionPlans.map((plan) => (
                                    <option key={plan.id} value={plan.id}>
                                      {plan.name} ({plan.maxListings} listings)
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checkoutEnabled}
                                  onChange={(e) =>
                                    setVendorCheckoutDrafts((prev) => ({
                                      ...prev,
                                      [v.id]: e.target.checked,
                                    }))
                                  }
                                />
                                Enable Internal Checkout
                              </label>
                            </div>
                          </div>

                          {/* Verification Documents */}
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                            <p className="text-xs font-medium text-slate-700">
                              Verification Documents ({v.verificationDocuments?.length ?? 0})
                            </p>
                            {v.verificationDocuments && v.verificationDocuments.length > 0 ? (
                              <div className="flex flex-wrap gap-2">
                                {v.verificationDocuments.map((doc) => (
                                  <button
                                    key={doc.id}
                                    type="button"
                                    onClick={() => downloadVendorDocument(doc)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-400 rounded-lg"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                                    <span>{doc.label || doc.fileName}</span>
                                    <Download className="w-3 h-3 text-slate-400" />
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-slate-500">
                                No verification documents uploaded yet.
                              </p>
                            )}
                          </div>

                          {/* Review Note & Status Actions */}
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <input
                              type="text"
                              value={reviewNote}
                              onChange={(e) =>
                                setVendorReviewNotes((prev) => ({ ...prev, [v.id]: e.target.value }))
                              }
                              placeholder="Reviewer note (shown to merchant on status change)..."
                              className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  updateVendor(v.id, 'verified', checkoutEnabled, {
                                    verificationNote: reviewNote,
                                    storeApproved: true,
                                    subscriptionPlanId: selectedPlanId,
                                  })
                                }
                                className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                              >
                                Verify & Approve Store
                              </button>
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  updateVendor(v.id, 'pending', false, {
                                    verificationNote: reviewNote,
                                    storeApproved: false,
                                    subscriptionPlanId: selectedPlanId,
                                  })
                                }
                                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg"
                              >
                                Set Pending
                              </button>
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  updateVendor(v.id, 'rejected', false, {
                                    verificationNote: reviewNote,
                                    storeApproved: false,
                                    subscriptionPlanId: selectedPlanId,
                                  })
                                }
                                className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 disabled:opacity-50 rounded-lg"
                              >
                                Reject
                              </button>
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  updateVendor(v.id, 'suspended', false, {
                                    verificationNote: reviewNote,
                                    storeApproved: false,
                                    subscriptionPlanId: selectedPlanId,
                                  })
                                }
                                className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 rounded-lg"
                              >
                                Suspend
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Configurable Subscription Plans */}
                {user.role === 'super_admin' ||
                user.countryScopes?.some((s) => s.countryCode === '*' && s.canManageSettings) ? (
                  <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h2 className="text-base font-semibold text-slate-900">
                        Merchant Subscription Plans & Listing Visibility
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Configure product limits, search/comparison visibility tiers, variant allowances, and feed access per plan.
                      </p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                            <th className="py-2.5 px-4">Plan Tier</th>
                            <th className="py-2.5 px-3">Monthly (RWF)</th>
                            <th className="py-2.5 px-3">Product Limit</th>
                            <th className="py-2.5 px-3">Visibility Tier</th>
                            <th className="py-2.5 px-3">Max Variants</th>
                            <th className="py-2.5 px-3">Commission %</th>
                            <th className="py-2.5 px-3">CSV / Feeds</th>
                            <th className="py-2.5 px-4 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.subscriptionPlans.map((plan) => {
                            const draft = planDrafts[plan.id];
                            if (!draft) return null;
                            return (
                              <tr key={plan.id}>
                                <td className="py-3 px-4">
                                  <p className="font-semibold text-slate-900">{plan.name}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {plan.tier ?? plan.id}
                                    {(plan.trialDays ?? 0) > 0 ? ` · ${plan.trialDays}d trial` : ''}
                                  </p>
                                </td>
                                <td className="py-3 px-3">
                                  <input
                                    type="number"
                                    min={0}
                                    aria-label={`${plan.name} monthly price RWF`}
                                    value={draft.monthlyPriceRwf}
                                    onChange={(e) =>
                                      setPlanDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: { ...draft, monthlyPriceRwf: e.target.value },
                                      }))
                                    }
                                    className="w-24 px-2 py-1 border border-slate-300 rounded text-right tabular-nums"
                                  />
                                </td>
                                <td className="py-3 px-3">
                                  <input
                                    type="number"
                                    min={1}
                                    aria-label={`${plan.name} max listings`}
                                    value={draft.maxListings}
                                    onChange={(e) =>
                                      setPlanDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: { ...draft, maxListings: e.target.value },
                                      }))
                                    }
                                    className="w-20 px-2 py-1 border border-slate-300 rounded text-right tabular-nums"
                                  />
                                </td>
                                <td className="py-3 px-3">
                                  <select
                                    aria-label={`${plan.name} visibility`}
                                    value={draft.listingVisibility}
                                    onChange={(e) =>
                                      setPlanDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: {
                                          ...draft,
                                          listingVisibility: e.target.value as ListingVisibilityTier,
                                        },
                                      }))
                                    }
                                    className="px-2 py-1 border border-slate-300 rounded bg-white"
                                  >
                                    <option value="standard">Standard</option>
                                    <option value="priority">Priority</option>
                                    <option value="featured">Featured</option>
                                    <option value="enterprise_spotlight">Enterprise Spotlight</option>
                                  </select>
                                </td>
                                <td className="py-3 px-3">
                                  <input
                                    type="number"
                                    min={1}
                                    aria-label={`${plan.name} max variants`}
                                    value={draft.maxVariantsPerProduct}
                                    onChange={(e) =>
                                      setPlanDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: { ...draft, maxVariantsPerProduct: e.target.value },
                                      }))
                                    }
                                    className="w-16 px-2 py-1 border border-slate-300 rounded text-right tabular-nums"
                                  />
                                </td>
                                <td className="py-3 px-3">
                                  <input
                                    type="number"
                                    step="0.5"
                                    min={0}
                                    max={50}
                                    aria-label={`${plan.name} commission rate`}
                                    value={draft.commissionRatePercent}
                                    onChange={(e) =>
                                      setPlanDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: { ...draft, commissionRatePercent: e.target.value },
                                      }))
                                    }
                                    className="w-16 px-2 py-1 border border-slate-300 rounded text-right tabular-nums"
                                  />
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-3">
                                    <label className="inline-flex items-center gap-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={draft.csvBulkImport}
                                        onChange={(e) =>
                                          setPlanDrafts((prev) => ({
                                            ...prev,
                                            [plan.id]: { ...draft, csvBulkImport: e.target.checked },
                                          }))
                                        }
                                      />
                                      CSV
                                    </label>
                                    <label className="inline-flex items-center gap-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={draft.feedIntegrationsEnabled}
                                        onChange={(e) =>
                                          setPlanDrafts((prev) => ({
                                            ...prev,
                                            [plan.id]: {
                                              ...draft,
                                              feedIntegrationsEnabled: e.target.checked,
                                            },
                                          }))
                                        }
                                      />
                                      Feeds
                                    </label>
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <button
                                    type="button"
                                    disabled={savingPlanId === plan.id}
                                    onClick={() => saveSubscriptionPlan(plan.id)}
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg"
                                  >
                                    {savingPlanId === plan.id ? 'Saving...' : 'Save Plan'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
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
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Platform Users & Country Permissions ({data.users.length})</h2>
                <div className="divide-y divide-slate-100 text-sm">
                  {data.users.map((u) => (
                    <div key={u.id} className="py-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="font-medium text-slate-900">{u.fullName}</p>
                          <p className="text-xs text-slate-500">
                            {u.email} · Home: {u.countryCode} · Role: {u.role}
                            {u.countryScopes?.length
                              ? ` · Scopes: ${u.countryScopes.map((s) => s.countryCode).join(', ')}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`text-xs font-medium ${u.isActive ? 'text-emerald-700' : 'text-red-600'}`}>
                            {u.isActive ? 'Active' : 'Suspended'}
                          </span>
                          {user.role === 'super_admin' && u.role !== 'super_admin' ? (
                            <>
                              <select
                                aria-label={`Role for ${u.email}`}
                                value={u.role}
                                onChange={(e) => updateUserRole(u, e.target.value as UserRole)}
                                className="px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                              >
                                <option value="customer">customer</option>
                                <option value="vendor">vendor</option>
                                <option value="market_researcher">market_researcher</option>
                                <option value="admin">admin</option>
                              </select>
                              {u.role === 'admin' ? (
                                <button
                                  type="button"
                                  onClick={() => setScopeUserId(scopeUserId === u.id ? null : u.id)}
                                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                                >
                                  Country Scopes
                                </button>
                              ) : null}
                            </>
                          ) : null}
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

                      {scopeUserId === u.id && user.role === 'super_admin' ? (
                        <form
                          onSubmit={(e) => saveUserCountryScope(e, u)}
                          className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            <label htmlFor={`scope-c-${u.id}`} className="font-medium text-slate-700">
                              Assign Country Scope:
                            </label>
                            <select
                              id={`scope-c-${u.id}`}
                              value={scopeCountryCode}
                              onChange={(e) => setScopeCountryCode(e.target.value as CountryCode | '*')}
                              className="px-2.5 py-1 border border-slate-300 rounded bg-white"
                            >
                              <option value="*">All Markets (*)</option>
                              {data.countries.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.name} ({c.code})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex flex-wrap gap-4">
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" checked={scopeSettingsPerm} onChange={(e) => setScopeSettingsPerm(e.target.checked)} />
                              Country & Delivery Settings
                            </label>
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" checked={scopeListingsPerm} onChange={(e) => setScopeListingsPerm(e.target.checked)} />
                              Moderate Listings
                            </label>
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" checked={scopeVendorsPerm} onChange={(e) => setScopeVendorsPerm(e.target.checked)} />
                              Verify Vendors
                            </label>
                            <label className="flex items-center gap-1.5">
                              <input type="checkbox" checked={scopeConnectorsPerm} onChange={(e) => setScopeConnectorsPerm(e.target.checked)} />
                              Manage Connectors
                            </label>
                          </div>
                          <div className="flex gap-2">
                            <button type="submit" className="px-3 py-1.5 bg-emerald-700 text-white font-medium rounded-lg">
                              Save Scope
                            </button>
                            <button type="button" onClick={() => setScopeUserId(null)} className="px-3 py-1.5 text-slate-600">
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {section === 'bi_reports' ? (
              <div className="space-y-4">
                <div className="border border-slate-200 bg-white rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Executive Business Intelligence Reports</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Authorized administrator view of all 8 verified market reports and downloadable CSV exports.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label="Admin report country"
                      value={adminReportCountry}
                      onChange={(e) => setAdminReportCountry(e.target.value as CountryCode | 'ALL')}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">All Countries</option>
                      {data.countries.map((c) => (
                        <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                      ))}
                    </select>
                    <select
                      aria-label="Admin report currency"
                      value={adminReportCurrency}
                      onChange={(e) => setAdminReportCurrency(e.target.value as CurrencyCode)}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      {data.currencies.map((curr) => (
                        <option key={curr.code} value={curr.code}>{curr.code}</option>
                      ))}
                    </select>
                    <input
                      type="date"
                      aria-label="Admin report start date"
                      value={adminReportDateFrom}
                      onChange={(e) => setAdminReportDateFrom(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                    <input
                      type="date"
                      aria-label="Admin report end date"
                      value={adminReportDateTo}
                      onChange={(e) => setAdminReportDateTo(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                    <label className="flex items-center gap-1.5 text-slate-700 px-2">
                      <input
                        type="checkbox"
                        checked={adminReportVerifiedOnly}
                        onChange={(e) => setAdminReportVerifiedOnly(e.target.checked)}
                      />
                      Verified only
                    </label>
                  </div>
                </div>

                <BusinessReportsPanel
                  authToken={authToken}
                  countryFilter={adminReportCountry}
                  currency={adminReportCurrency}
                  currencies={data.currencies}
                  dateFrom={adminReportDateFrom}
                  dateTo={adminReportDateTo}
                  verifiedOnly={adminReportVerifiedOnly}
                  initialSubTab="reports"
                  onRequireAuth={onRequireAuth}
                />
              </div>
            ) : null}

            {section === 'bi_subscriptions' ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">Active BI Subscribers</p>
                    <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                      {(data.businessIntelligenceSubscriptions ?? []).filter(
                        (s) => s.status === 'active' || s.status === 'trialing',
                      ).length}
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">BI Tiers Configured</p>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                      {(data.businessIntelligencePlans ?? []).length}
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-white rounded-xl p-4">
                    <p className="text-xs text-slate-500">CSV Report Exports Logged</p>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                      {(data.intelligenceReportExports ?? []).length}
                    </p>
                  </div>
                </div>

                {/* Grant or Update User BI Subscription */}
                <form
                  onSubmit={saveBiSubscription}
                  className="border border-slate-200 bg-white rounded-xl p-5 space-y-4"
                >
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Manage Business Intelligence Subscriptions
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Assign paid Business Intelligence subscriptions, enterprise trials, or revoke report export access for user accounts.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label htmlFor="bi-user" className="block font-medium text-slate-700 mb-1">
                        User Account
                      </label>
                      <select
                        id="bi-user"
                        required
                        value={biTargetUserId}
                        onChange={(e) => setBiTargetUserId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Select user...</option>
                        {data.users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.email} ({u.role})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bi-plan" className="block font-medium text-slate-700 mb-1">
                        BI Plan Tier
                      </label>
                      <select
                        id="bi-plan"
                        value={biPlanId}
                        onChange={(e) => setBiPlanId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        {(data.businessIntelligencePlans ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatMoney(p.monthlyPriceRwf, 'RWF', data.currencies)}/mo)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bi-status" className="block font-medium text-slate-700 mb-1">
                        Subscription Status
                      </label>
                      <select
                        id="bi-status"
                        value={biStatus}
                        onChange={(e) => setBiStatus(e.target.value as BiSubscriptionStatus)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="active">active</option>
                        <option value="trialing">trialing</option>
                        <option value="past_due">past_due</option>
                        <option value="pending_payment">pending_payment</option>
                        <option value="canceled">canceled</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bi-org" className="block font-medium text-slate-700 mb-1">
                        Organization Name
                      </label>
                      <input
                        id="bi-org"
                        value={biOrganizationName}
                        onChange={(e) => setBiOrganizationName(e.target.value)}
                        placeholder="e.g. Kigali Retail Advisory"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="bi-cycle" className="block font-medium text-slate-700 mb-1">
                        Billing Cycle
                      </label>
                      <select
                        id="bi-cycle"
                        value={biBillingCycle}
                        onChange={(e) => setBiBillingCycle(e.target.value as 'monthly' | 'annual')}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="monthly">monthly</option>
                        <option value="annual">annual</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bi-expiry" className="block font-medium text-slate-700 mb-1">
                        Expires On (optional)
                      </label>
                      <input
                        id="bi-expiry"
                        type="date"
                        value={biExpiresAt}
                        onChange={(e) => setBiExpiresAt(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={savingBiSub}
                    className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                  >
                    {savingBiSub ? 'Saving BI Subscription...' : 'Save BI Subscription'}
                  </button>
                </form>

                {/* Active & Historical BI Subscriptions */}
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Business Intelligence Subscribers ({(data.businessIntelligenceSubscriptions ?? []).length})
                  </h3>
                  {(data.businessIntelligenceSubscriptions ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">No Business Intelligence subscriptions recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3 font-medium">Subscriber</th>
                            <th className="py-2 pr-3 font-medium">Organization</th>
                            <th className="py-2 pr-3 font-medium">Plan</th>
                            <th className="py-2 pr-3 font-medium">Status</th>
                            <th className="py-2 pr-3 font-medium">Expires</th>
                            <th className="py-2 font-medium text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {(data.businessIntelligenceSubscriptions ?? []).map((sub) => (
                            <tr key={sub.id}>
                              <td className="py-2.5 pr-3">
                                <p className="font-medium text-slate-900">{sub.userEmail || sub.userId}</p>
                                <p className="text-[11px] text-slate-500">{sub.paymentProvider}</p>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-700">{sub.organizationName}</td>
                              <td className="py-2.5 pr-3 font-medium text-slate-900">
                                {sub.planName || sub.planId} ({sub.billingCycle})
                              </td>
                              <td className="py-2.5 pr-3">
                                <span
                                  className={`font-semibold ${
                                    sub.status === 'active' || sub.status === 'trialing'
                                      ? 'text-emerald-700'
                                      : sub.status === 'canceled'
                                        ? 'text-red-700'
                                        : 'text-amber-700'
                                  }`}
                                >
                                  {sub.status}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">
                                {sub.expiresAt ? formatDateShort(sub.expiresAt) : 'No expiry'}
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBiTargetUserId(sub.userId);
                                    setBiPlanId(sub.planId);
                                    setBiStatus(sub.status);
                                    setBiOrganizationName(sub.organizationName);
                                    setBiBillingCycle(sub.billingCycle);
                                    setBiExpiresAt(sub.expiresAt ? sub.expiresAt.slice(0, 10) : '');
                                  }}
                                  className="px-2.5 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                {sub.status !== 'canceled' ? (
                                  <button
                                    type="button"
                                    disabled={savingBiSub}
                                    onClick={() => quickUpdateBiStatus(sub, 'canceled')}
                                    className="px-2.5 py-1 bg-red-50 text-red-700 rounded hover:bg-red-100"
                                  >
                                    Revoke
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={savingBiSub}
                                    onClick={() => quickUpdateBiStatus(sub, 'active')}
                                    className="px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100"
                                  >
                                    Reactivate
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* CSV Report Export Audit Log */}
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Intelligence CSV Report Export Log ({(data.intelligenceReportExports ?? []).length})
                  </h3>
                  {(data.intelligenceReportExports ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">No CSV report exports recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3 font-medium">Actor</th>
                            <th className="py-2 pr-3 font-medium">Report</th>
                            <th className="py-2 pr-3 font-medium">Scope</th>
                            <th className="py-2 pr-3 font-medium">Rows</th>
                            <th className="py-2 font-medium text-right">Exported</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {(data.intelligenceReportExports ?? []).map((exp) => (
                            <tr key={exp.id}>
                              <td className="py-2 pr-3 font-medium text-slate-900">{exp.actorEmail}</td>
                              <td className="py-2 pr-3 font-mono text-slate-700">{exp.reportType}</td>
                              <td className="py-2 pr-3 text-slate-600">
                                {exp.countryCode} · {exp.currencyCode}
                              </td>
                              <td className="py-2 pr-3 text-slate-700">{exp.rowCount}</td>
                              <td className="py-2 text-right text-slate-500 whitespace-nowrap">
                                {formatDateShort(exp.exportedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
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
                {/* 1. Country Market Management */}
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Country Market Management</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Enable or disable country markets, set default and supported currencies, and configure tax/import-duty formulas. Rwanda (RW) remains active as the default launch market.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 text-sm">
                    {data.countries.map((c) => (
                      <div key={c.code} className="py-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-medium text-slate-900">
                              {c.name} ({c.code}) · {c.dialCode}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              Default: {c.defaultCurrency} · Supported: {(c.supportedCurrencies ?? [c.defaultCurrency]).join(', ')} ·{' '}
                              {c.taxConfig?.taxLabel ?? 'VAT'}: {c.taxConfig?.vatRatePercent ?? 18}% VAT,{' '}
                              {c.taxConfig?.importDutyPercent ?? 25}% Duty · {c.launchPhase}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                editingCountryCode === c.code ? setEditingCountryCode(null) : startEditCountry(c)
                              }
                              className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg"
                            >
                              {editingCountryCode === c.code ? 'Close Editor' : 'Configure'}
                            </button>
                            <button
                              type="button"
                              disabled={c.code === 'RW'}
                              onClick={() => toggleCountry(c)}
                              className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                                c.isEnabled ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {c.isEnabled ? 'Enabled' : 'Disabled'}
                            </button>
                          </div>
                        </div>

                        {editingCountryCode === c.code ? (
                          <form
                            onSubmit={saveCountryConfig}
                            className="p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
                          >
                            <div>
                              <label className="block font-medium text-slate-700 mb-1">Default Currency</label>
                              <select
                                value={countryDefaultCurrency}
                                onChange={(e) => setCountryDefaultCurrency(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                              >
                                {data.currencies.map((curr) => (
                                  <option key={curr.code} value={curr.code}>{curr.code}</option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block font-medium text-slate-700 mb-1">
                                Supported Currencies (comma-separated, e.g. CDF, USD)
                              </label>
                              <input
                                value={countrySupportedText}
                                onChange={(e) => setCountrySupportedText(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                              />
                            </div>
                            <div>
                              <label className="block font-medium text-slate-700 mb-1">Tax Authority Label</label>
                              <input
                                value={countryTaxLabel}
                                onChange={(e) => setCountryTaxLabel(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                              />
                            </div>
                            <div>
                              <label className="block font-medium text-slate-700 mb-1">VAT (%)</label>
                              <input
                                type="number"
                                step="0.1"
                                value={countryVatRate}
                                onChange={(e) => setCountryVatRate(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block font-medium text-slate-700 mb-1">Import Duty (%)</label>
                              <input
                                type="number"
                                step="0.1"
                                value={countryDutyRate}
                                onChange={(e) => setCountryDutyRate(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block font-medium text-slate-700 mb-1">Clearing Fee (USD)</label>
                              <input
                                type="number"
                                step="0.5"
                                value={countryClearingFee}
                                onChange={(e) => setCountryClearingFee(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block font-medium text-slate-700 mb-1">Delivery Notes</label>
                              <input
                                value={countryDeliveryNotes}
                                onChange={(e) => setCountryDeliveryNotes(e.target.value)}
                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                              />
                            </div>
                            <div className="sm:col-span-3 flex gap-2">
                              <button
                                type="submit"
                                className="px-4 py-1.5 bg-emerald-700 text-white font-medium rounded-lg"
                              >
                                Save Country Config
                              </button>
                            </div>
                          </form>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  {/* Add Country Form */}
                  <form onSubmit={addNewCountry} className="pt-4 border-t border-slate-200 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">Add Expansion Country</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                      <input
                        required
                        maxLength={3}
                        value={newCountryCode}
                        onChange={(e) => setNewCountryCode(e.target.value.toUpperCase())}
                        placeholder="ISO Code (e.g. ET)"
                        className="px-3 py-2 border border-slate-300 rounded-lg font-mono"
                      />
                      <input
                        required
                        value={newCountryName}
                        onChange={(e) => setNewCountryName(e.target.value)}
                        placeholder="Country Name (e.g. Ethiopia)"
                        className="px-3 py-2 border border-slate-300 rounded-lg"
                      />
                      <input
                        required
                        maxLength={5}
                        value={newCountryCurrency}
                        onChange={(e) => setNewCountryCurrency(e.target.value.toUpperCase())}
                        placeholder="Default Currency (e.g. ETB)"
                        className="px-3 py-2 border border-slate-300 rounded-lg font-mono"
                      />
                      <input
                        value={newCountryDialCode}
                        onChange={(e) => setNewCountryDialCode(e.target.value)}
                        placeholder="Dial Code (+251)"
                        className="px-3 py-2 border border-slate-300 rounded-lg"
                      />
                      <input
                        value={newCountryTaxLabel}
                        onChange={(e) => setNewCountryTaxLabel(e.target.value)}
                        placeholder="Tax Authority Label"
                        className="px-3 py-2 border border-slate-300 rounded-lg"
                      />
                      <input
                        type="number"
                        step="0.1"
                        value={newCountryVat}
                        onChange={(e) => setNewCountryVat(e.target.value)}
                        placeholder="VAT %"
                        className="px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                      />
                      <input
                        type="number"
                        step="0.1"
                        value={newCountryDuty}
                        onChange={(e) => setNewCountryDuty(e.target.value)}
                        placeholder="Duty %"
                        className="px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                      >
                        Add Country Market
                      </button>
                    </div>
                  </form>
                </div>

                {/* 2. Delivery Destinations Manager */}
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">Delivery Destinations & Shipping Zones</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configure city hubs, estimated courier timelines, and base USD shipping fees used in landed cost comparisons.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 text-xs">
                    {data.deliveryDestinations.map((dest) => (
                      <div key={dest.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 tabular-nums">
                        <div>
                          <span className="font-semibold text-slate-900">
                            {dest.cityOrZone} ({dest.countryCode})
                          </span>
                          <span className="text-slate-500 ml-2">
                            {dest.carrierName} · {dest.estimatedDaysMin}-{dest.estimatedDaysMax} days · {dest.baseShippingFee} {dest.currencyCode} ·{' '}
                            {dest.regionType === 'cross_border'
                              ? 'Cross-border corridor'
                              : dest.regionType === 'international_hub'
                                ? 'International hub'
                                : 'Domestic zone'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleDeliveryActive(dest)}
                            className={`px-2.5 py-1 rounded font-medium ${
                              dest.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {dest.isActive ? 'Active' : 'Paused'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeDeliveryDestination(dest)}
                            className="px-2.5 py-1 rounded text-red-700 bg-red-50 hover:bg-red-100 font-medium"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={addDeliveryDestination} className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
                    <select
                      aria-label="Destination country"
                      value={destCountryCode}
                      onChange={(e) => setDestCountryCode(e.target.value as CountryCode)}
                      className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      {data.countries.map((c) => (
                        <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                      ))}
                    </select>
                    <input
                      required
                      value={destCityOrZone}
                      onChange={(e) => setDestCityOrZone(e.target.value)}
                      placeholder="City / Zone (e.g. Gisenyi)"
                      className="px-2.5 py-2 border border-slate-300 rounded-lg"
                    />
                    <input
                      value={destCarrierName}
                      onChange={(e) => setDestCarrierName(e.target.value)}
                      placeholder="Carrier Name"
                      className="px-2.5 py-2 border border-slate-300 rounded-lg"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={1}
                        aria-label="Min days"
                        value={destDaysMin}
                        onChange={(e) => setDestDaysMin(e.target.value)}
                        className="w-1/2 px-2 py-2 border border-slate-300 rounded-lg tabular-nums"
                      />
                      <input
                        type="number"
                        min={1}
                        aria-label="Max days"
                        value={destDaysMax}
                        onChange={(e) => setDestDaysMax(e.target.value)}
                        className="w-1/2 px-2 py-2 border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      aria-label="Shipping fee USD"
                      value={destShippingFee}
                      onChange={(e) => setDestShippingFee(e.target.value)}
                      placeholder="Fee USD"
                      className="px-2.5 py-2 border border-slate-300 rounded-lg tabular-nums"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      Add Zone
                    </button>
                    <label className="sm:col-span-6 flex items-center gap-2 text-slate-600">
                      <input
                        type="checkbox"
                        checked={destCrossBorder}
                        onChange={(e) => setDestCrossBorder(e.target.checked)}
                      />
                      Allow cross-border regional deliveries to this zone
                    </label>
                  </form>
                </div>

                {/* 3. Configurable Exchange-Rate Provider & Live Sync */}
                <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Exchange-Rate Provider & Live FX Sync
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        Status: {data.fxProviderConfig?.lastStatus ?? 'never_synced'} · Last sync:{' '}
                        {formatDateShort(data.fxProviderConfig?.lastSyncAt)}
                        {data.fxProviderConfig?.lastError ? ` · Note: ${data.fxProviderConfig.lastError}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={fxSyncing}
                      onClick={syncFxRatesNow}
                      className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                    >
                      {fxSyncing ? 'Syncing Rates...' : 'Sync Live FX Rates Now'}
                    </button>
                  </div>

                  <form onSubmit={saveFxConfig} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Provider Name</label>
                      <input
                        value={fxProviderName}
                        onChange={(e) => setFxProviderName(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700 mb-1">Provider JSON Endpoint URL</label>
                      <input
                        type="url"
                        value={fxEndpointUrl}
                        onChange={(e) => setFxEndpointUrl(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Provider Base Currency</label>
                      <input
                        value={fxBaseCurrency}
                        onChange={(e) => setFxBaseCurrency(e.target.value.toUpperCase())}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Refresh Interval (mins)</label>
                      <input
                        type="number"
                        min={5}
                        value={fxRefreshInterval}
                        onChange={(e) => setFxRefreshInterval(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Auth Env Var (optional)</label>
                      <input
                        value={fxAuthEnv}
                        onChange={(e) => setFxAuthEnv(e.target.value.toUpperCase())}
                        placeholder="FX_API_KEY"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="flex items-center gap-2 text-slate-700">
                        <input
                          type="checkbox"
                          checked={fxEnabled}
                          onChange={(e) => setFxEnabled(e.target.checked)}
                        />
                        Enable automated background/startup FX refresh when stale
                      </label>
                      <button
                        type="submit"
                        className="px-4 py-1.5 font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                      >
                        Save FX Provider Config
                      </button>
                    </div>
                  </form>

                  <div className="divide-y divide-slate-100 text-xs">
                    {data.currencies.map((curr) => (
                      <div key={curr.code} className="py-2.5 flex flex-wrap justify-between gap-2 tabular-nums">
                        <span className="font-medium text-slate-900">
                          {curr.code} — {curr.name}
                        </span>
                        <span className="font-mono text-slate-600">
                          1 RWF = {curr.rateFromRwf.toFixed(6)} {curr.code} · {curr.source} · {formatDateShort(curr.updatedAt)}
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
