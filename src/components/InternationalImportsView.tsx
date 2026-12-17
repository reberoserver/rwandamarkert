import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Package,
  Scale,
  Search,
  Truck,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  CurrencyInfo,
  EastAfricaImportCountry,
  InternationalCatalogEmptyDiagnostics,
  InternationalCatalogItem,
  InternationalCategory,
  InternationalCountryImportConfig,
} from '../../shared/types.ts';
import { formatDateShort, formatMoney, safeExternalHref } from '../utils/format.ts';
import { getViewsCopy, type StorefrontLanguage } from '../utils/i18n.ts';
import { InternationalProductDetail } from './InternationalProductDetail.tsx';

interface PublicImportSupplier {
  id: string;
  slug: string;
  name: string;
  supplierType: string;
  portalUrl: string;
  isEnabled: boolean;
  isDemo: boolean;
  status: string;
  statusNote: string;
  productCount: number;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
}

interface InternationalImportsViewProps {
  initialCountry: string;
  displayCurrency: CurrencyCode;
  currencies: CurrencyInfo[];
  language?: StorefrontLanguage;
  catalogVersion?: number;
  onCurrencyChange: (currency: CurrencyCode) => void;
}

const VALID_EA_COUNTRIES: EastAfricaImportCountry[] = ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'];
const PAGE_SIZE = 12;

function toEastAfricaCountry(code: string): EastAfricaImportCountry {
  const upper = code.toUpperCase() as EastAfricaImportCountry;
  return VALID_EA_COUNTRIES.includes(upper) ? upper : 'RW';
}

export function InternationalImportsView({
  initialCountry,
  displayCurrency,
  currencies,
  language = 'en',
  catalogVersion = 0,
  onCurrencyChange,
}: InternationalImportsViewProps) {
  const vc = getViewsCopy(language);
  const [destinationCountry, setDestinationCountry] = useState<EastAfricaImportCountry>(() =>
    toEastAfricaCountry(initialCountry),
  );

  useEffect(() => {
    setDestinationCountry(toEastAfricaCountry(initialCountry));
  }, [initialCountry]);
  const [countries, setCountries] = useState<InternationalCountryImportConfig[]>([]);
  const [categories, setCategories] = useState<InternationalCategory[]>([]);
  const [suppliers, setSuppliers] = useState<PublicImportSupplier[]>([]);
  const [liveAliExpressConnected, setLiveAliExpressConnected] = useState(false);
  const [hasSuccessfulDiscoveryRun, setHasSuccessfulDiscoveryRun] = useState(false);

  // Filters, sorting & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [shippingFilter, setShippingFilter] = useState<
    'all' | 'free_shipping' | 'paid_shipping' | 'fast_delivery' | 'unverified_shipping'
  >('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'in_stock' | 'low_stock'>('all');
  const [sortBy, setSortBy] = useState<'best_value' | 'lowest_total' | 'fast_delivery' | 'lowest_price'>('best_value');
  const [page, setPage] = useState(1);

  // Catalogue state
  const [items, setItems] = useState<InternationalCatalogItem[]>([]);
  const [activeCountryConfig, setActiveCountryConfig] = useState<InternationalCountryImportConfig | null>(null);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [totalForDestination, setTotalForDestination] = useState(0);
  const [freeShippingCount, setFreeShippingCount] = useState(0);
  const [fastDeliveryCount, setFastDeliveryCount] = useState(0);
  const [unverifiedShippingCount, setUnverifiedShippingCount] = useState(0);
  const [emptyDiag, setEmptyDiag] = useState<InternationalCatalogEmptyDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Detail & side-by-side comparison state
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showComparePanel, setShowComparePanel] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [failedCardImages, setFailedCardImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPage(1);
  }, [destinationCountry, shippingFilter, availabilityFilter, sortBy, searchQuery, selectedCategory, selectedSupplier]);

  useEffect(() => {
    fetch('/api/imports/bootstrap', { cache: 'no-store' })
      .then(async (resp) => {
        const json = await resp.json();
        if (!resp.ok) throw new Error(json.error || 'Failed to load international imports metadata.');
        setCountries(json.countries ?? []);
        setCategories(json.categories ?? []);
        setSuppliers(json.suppliers ?? []);
        setLiveAliExpressConnected(Boolean(json.liveAliExpressConnected));
        setHasSuccessfulDiscoveryRun(Boolean(json.hasSuccessfulDiscoveryRun));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to initialize International Imports.');
      });
  }, [catalogVersion]);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        country: destinationCountry,
        currency: displayCurrency,
        shipping: shippingFilter,
        availability: availabilityFilter,
        sort: sortBy,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory) params.set('category', selectedCategory);
      if (selectedSupplier) params.set('supplier', selectedSupplier);

      const resp = await fetch(`/api/imports/products?${params.toString()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to load international products.');
      const nextItems = Array.isArray(json.items) ? json.items : [];
      setItems(nextItems);
      setActiveCountryConfig(json.countryConfig ?? null);
      setTotalFiltered(Number(json.total ?? nextItems.length));
      setTotalPages(Math.max(1, Number(json.totalPages ?? 1)));
      if (json.page && Number(json.page) !== page) {
        setPage(Number(json.page));
      }
      setTotalForDestination(Number(json.totalForDestination ?? 0));
      setFreeShippingCount(Number(json.freeShippingCount ?? 0));
      setFastDeliveryCount(Number(json.fastDeliveryCount ?? 0));
      setUnverifiedShippingCount(Number(json.unverifiedShippingCount ?? 0));
      setLiveAliExpressConnected(Boolean(json.liveAliExpressConnected));
      setHasSuccessfulDiscoveryRun(Boolean(json.hasSuccessfulDiscoveryRun));
      setEmptyDiag(json.emptyStateDiagnostics ?? null);

      const metaEnv = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
      if (metaEnv?.DEV) {
        console.debug('[InternationalImports] catalogue loaded', {
          country: destinationCountry,
          page: json.page ?? page,
          total: json.total ?? nextItems.length,
          rendered: nextItems.length,
          demoCount: json.demoCount ?? 0,
          genuineCount: json.genuineCount ?? 0,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load international products.');
      setItems([]);
      setTotalFiltered(0);
    } finally {
      setLoading(false);
    }
  }, [
    destinationCountry,
    displayCurrency,
    shippingFilter,
    availabilityFilter,
    sortBy,
    searchQuery,
    selectedCategory,
    selectedSupplier,
    page,
    catalogVersion,
  ]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  function handleDestinationChange(nextCountry: EastAfricaImportCountry) {
    setDestinationCountry(nextCountry);
    setSelectedProductId(null);
    setPage(1);
    const meta = countries.find((c) => c.countryCode === nextCountry);
    if (meta?.defaultCurrency) {
      onCurrencyChange(meta.defaultCurrency);
    }
  }

  function toggleCompare(productId: string) {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      return [...prev, productId].slice(0, 4);
    });
  }

  const comparedItems = useMemo(
    () => items.filter((item) => compareIds.includes(item.product.id)),
    [items, compareIds],
  );

  const enabledSuppliers = useMemo(
    () => suppliers.filter((s) => s.isEnabled),
    [suppliers],
  );

  if (selectedProductId) {
    return (
      <InternationalProductDetail
        productId={selectedProductId}
        destinationCountry={destinationCountry}
        displayCurrency={displayCurrency}
        currencies={currencies}
        language={language}
        isCompared={compareIds.includes(selectedProductId)}
        onBack={() => setSelectedProductId(null)}
        onToggleCompare={toggleCompare}
        onSelectProduct={(id) => setSelectedProductId(id)}
      />
    );
  }

  const countryLabel = activeCountryConfig?.countryName ?? destinationCountry;
  const daysWord = language === 'fr' ? 'jours' : language === 'rw' ? 'iminsi' : 'days';

  return (
    <div className="space-y-8">
      {/* Split-Screen Editorial Hero */}
      <section className="border border-slate-200 bg-white rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-emerald-700">
              {vc.intlEyebrow}
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight text-balance">
              {vc.intlHeroTitlePrefix} {countryLabel}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
              {vc.intlHeroDesc}
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1 max-w-xs">
                <label htmlFor="imports-destination" className="block text-xs font-medium text-slate-700 mb-1.5">
                  {vc.deliveryDestCountryLabel}
                </label>
                <select
                  id="imports-destination"
                  value={destinationCountry}
                  onChange={(e) => handleDestinationChange(e.target.value as EastAfricaImportCountry)}
                  className="w-full px-3 py-2.5 text-sm font-medium border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {(countries.length > 0
                    ? countries
                    : [
                        { countryCode: 'RW' as const, countryName: 'Rwanda' },
                        { countryCode: 'KE' as const, countryName: 'Kenya' },
                        { countryCode: 'UG' as const, countryName: 'Uganda' },
                        { countryCode: 'TZ' as const, countryName: 'Tanzania' },
                        { countryCode: 'BI' as const, countryName: 'Burundi' },
                        { countryCode: 'CD' as const, countryName: 'Democratic Republic of Congo' },
                      ]
                  ).map((c) => (
                    <option key={c.countryCode} value={c.countryCode}>
                      {c.countryName} ({c.countryCode})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setShippingFilter(shippingFilter === 'free_shipping' ? 'all' : 'free_shipping')}
                className={`px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  shippingFilter === 'free_shipping'
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {shippingFilter === 'free_shipping'
                  ? `${vc.showingFreeShippingBtn} (${freeShippingCount})`
                  : `${vc.browseFreeShippingBtn} (${freeShippingCount})`}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 tabular-nums">
              <span>{totalForDestination} {vc.deliverableItemsForPrefix} {countryLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{freeShippingCount} {vc.verifiedFreeShippingCountLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{fastDeliveryCount} {vc.fastDeliveryCountLabel}</span>
              {unverifiedShippingCount > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 font-medium">{unverifiedShippingCount} {vc.unverifiedShippingLabel.toLowerCase()}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-slate-100">
          {!heroImgFailed ? (
            <img
              src="/src/assets/images/imports_hero_logistics_1797531193716.jpg"
              alt={vc.intlHeroImgAlt}
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-8 text-slate-500">
              <Globe className="w-10 h-10 text-slate-400" />
            </div>
          )}
        </div>
      </section>

      {/* Transparent AliExpress Credential / DEMO Status Notice */}
      {!liveAliExpressConnected ? (
        <div className="border border-slate-200 bg-white rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <p className="font-semibold text-slate-900">
              {vc.aliReadyTitle}
            </p>
            <p className="text-slate-600">
              {vc.aliReadyDescBefore}{' '}
              <strong className="text-amber-900">DEMO</strong>{' '}
              {vc.aliReadyDescAfter}
            </p>
          </div>
          <a
            href="https://portals.aliexpress.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
          >
            {vc.aliExpressPortalsLink}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : !hasSuccessfulDiscoveryRun ? (
        <div className="border border-sky-200 bg-sky-50/70 rounded-xl px-5 py-3 text-xs text-sky-900">
          Live AliExpress Affiliate API credentials are configured. Scheduled discovery has not completed its initial run yet; existing verified and reference catalogue items remain available below.
        </div>
      ) : null}

      {/* Filter & Sort Toolbar */}
      <section className="border border-slate-200 bg-white rounded-xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label={`${vc.searchImportsPlaceholderPrefix} ${countryLabel}`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`${vc.searchImportsPlaceholderPrefix} ${countryLabel}...`}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label={vc.filterByCategoryAria}
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="">{vc.allCategoriesOpt}</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label={vc.filterBySupplierAria}
              value={selectedSupplier}
              onChange={(e) => setSelectedSupplier(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="">{vc.allSuppliersOpt}</option>
              {enabledSuppliers.map((sup) => (
                <option key={sup.id} value={sup.id}>
                  {sup.isDemo ? vc.demoSampleSupplierLabel : sup.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label={vc.sortProductsAria}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="best_value">{vc.bestValueOpt}</option>
              <option value="lowest_total">{vc.lowestTotalPriceOpt}</option>
              <option value="fast_delivery">{vc.fastestDeliveryOpt}</option>
              <option value="lowest_price">{vc.lowestItemPriceOpt}</option>
            </select>
          </div>
        </div>

        {/* Segmented Shipping Filter Controls + Compare Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label={vc.shippingFiltersGroupAria}>
            {(
              [
                { id: 'all', label: vc.allShippingTab },
                { id: 'free_shipping', label: vc.freeShippingTab },
                { id: 'paid_shipping', label: vc.paidShippingTab },
                { id: 'fast_delivery', label: vc.fastDeliveryTab },
                { id: 'unverified_shipping', label: `${vc.unverifiedShippingTab}${unverifiedShippingCount > 0 ? ` (${unverifiedShippingCount})` : ''}` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setShippingFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  shippingFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <select
              aria-label="Filter by availability"
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value as 'all' | 'in_stock' | 'low_stock')}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="all">All Available Stock</option>
              <option value="in_stock">In Stock Only</option>
              <option value="low_stock">Low Stock Only</option>
            </select>

            {(searchQuery || selectedCategory || selectedSupplier || shippingFilter !== 'all' || availabilityFilter !== 'all') ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('');
                  setSelectedSupplier('');
                  setShippingFilter('all');
                  setAvailabilityFilter('all');
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
              >
                {vc.resetFiltersBtn}
              </button>
            ) : null}

            {compareIds.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowComparePanel((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                <Scale className="w-3.5 h-3.5" />
                {showComparePanel ? vc.hideComparisonBtn : `${vc.compareBtn} (${comparedItems.length})`}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Side-by-Side Comparison Matrix */}
      {showComparePanel && comparedItems.length > 0 ? (
        <section className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {vc.sideBySideIntlTitle} ({countryLabel})
            </h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setCompareIds([]);
                  setShowComparePanel(false);
                }}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                {vc.clearAllBtn}
              </button>
              <button
                type="button"
                aria-label={vc.closeComparisonAria}
                onClick={() => setShowComparePanel(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-3 px-4 font-medium">{vc.productCol}</th>
                  <th className="py-3 px-4 font-medium text-right">{vc.itemPriceCol}</th>
                  <th className="py-3 px-4 font-medium">{vc.shippingToPrefix} {destinationCountry}</th>
                  <th className="py-3 px-4 font-medium">{vc.estDeliveryCol}</th>
                  <th className="py-3 px-4 font-medium text-right">{vc.estDutyTaxCol}</th>
                  <th className="py-3 px-4 font-medium text-right">{vc.indicativeTotalCol}</th>
                  <th className="py-3 px-4 font-medium text-right">{vc.actionCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparedItems.map((entry) => {
                  const href = safeExternalHref(entry.product.affiliateUrl || entry.product.productUrl);
                  return (
                    <tr key={entry.product.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 max-w-xs">
                        <button
                          type="button"
                          onClick={() => setSelectedProductId(entry.product.id)}
                          className="font-semibold text-slate-900 hover:text-emerald-700 text-left line-clamp-2"
                        >
                          {entry.product.title}
                        </button>
                        <p className="text-[11px] text-slate-500 mt-0.5">{entry.supplier.name}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatMoney(entry.convertedPrice, entry.displayCurrency, currencies)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {!entry.shipping.shippingVerified ? (
                          <span className="text-amber-800 font-medium">{vc.unverifiedLabel}</span>
                        ) : entry.shipping.freeShippingEligible ? (
                          <span className="text-emerald-700 font-semibold">{vc.freeShippingLabel}</span>
                        ) : (
                          <span className="font-mono tabular-nums text-slate-700">
                            {formatMoney(entry.landedCost.shippingCostConverted, entry.displayCurrency, currencies)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                        {entry.shipping.estimatedDeliveryMinDays !== null &&
                        entry.shipping.estimatedDeliveryMaxDays !== null
                          ? `${entry.shipping.estimatedDeliveryMinDays}–${entry.shipping.estimatedDeliveryMaxDays} ${daysWord}`
                          : vc.unverifiedLabel}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatMoney(
                          entry.landedCost.estimatedDutyConverted +
                            entry.landedCost.estimatedTaxConverted +
                            entry.landedCost.otherFeesConverted,
                          entry.displayCurrency,
                          currencies,
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-emerald-800 whitespace-nowrap">
                        {formatMoney(entry.landedCost.totalIndicativeCostConverted, entry.displayCurrency, currencies)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer sponsored"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                          >
                            {vc.checkoutBtn}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {error ? (
        <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-sm rounded-xl" role="alert">
          {error}
        </div>
      ) : null}

      {/* Product Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-96 bg-slate-200/70 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="border border-slate-200 bg-white rounded-xl p-8 sm:p-10 text-center space-y-4">
          <Package className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900">
              {vc.noIntlProductsTitlePrefix} {countryLabel}
            </h2>
            <p className="text-xs text-slate-600 max-w-lg mx-auto">
              {vc.noIntlProductsDesc}
            </p>
          </div>

          {emptyDiag ? (
            <div className="max-w-xl mx-auto border border-slate-200 bg-slate-50 rounded-lg p-4 text-left text-xs text-slate-700 space-y-1.5">
              <p>
                <strong>AliExpress API Status:</strong>{' '}
                {emptyDiag.aliExpressConfigured
                  ? `Configured (engine ${emptyDiag.engineStatus})`
                  : `Not configured — missing server credentials (${emptyDiag.missingCredentials.join(', ')})`}
              </p>
              <p>
                <strong>Last Discovery Attempt:</strong>{' '}
                {emptyDiag.lastDiscoveryAttemptAt
                  ? formatDateShort(emptyDiag.lastDiscoveryAttemptAt, language)
                  : 'No live discovery run executed yet'}
              </p>
              {emptyDiag.lastDiscoveryError ? (
                <p className="text-amber-800">
                  <strong>Last Run Status:</strong> {emptyDiag.lastDiscoveryError}
                </p>
              ) : null}
              <p>
                <strong>Products Awaiting Verification:</strong> {emptyDiag.awaitingVerificationCount} ·{' '}
                <strong>DEMO Reference Catalogue:</strong> {emptyDiag.demoEnabled ? 'Enabled' : 'Paused in Admin'}
              </p>
            </div>
          ) : null}

          {(searchQuery || selectedCategory || selectedSupplier || shippingFilter !== 'all' || availabilityFilter !== 'all') ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('');
                setSelectedSupplier('');
                setShippingFilter('all');
                setAvailabilityFilter('all');
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              {vc.resetFiltersBtn}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((entry) => {
            const { product, shipping, landedCost, supplier } = entry;
            const isCompared = compareIds.includes(product.id);
            const affiliateHref = safeExternalHref(product.affiliateUrl || product.productUrl);
            const imgBroken = Boolean(failedCardImages[product.id]);

            return (
              <article
                key={product.id}
                className="border border-slate-200 bg-white rounded-xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 hover:border-slate-300"
              >
                <div>
                  {/* 4:3 Studio Product Image */}
                  <button
                    type="button"
                    onClick={() => setSelectedProductId(product.id)}
                    className="relative block w-full aspect-[4/3] bg-slate-100 overflow-hidden text-left"
                  >
                    {product.imageUrl && !imgBroken ? (
                      <img
                        src={product.imageUrl}
                        alt={product.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedCardImages((prev) => ({ ...prev, [product.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-slate-400 bg-slate-100">
                        <Package className="w-8 h-8 mb-1.5" />
                        <span className="text-xs text-center text-slate-500 line-clamp-2">{product.title}</span>
                      </div>
                    )}
                    {product.isDemo ? (
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-bold tracking-wide bg-amber-100/95 text-amber-950 border border-amber-300 rounded">
                        DEMO
                      </span>
                    ) : product.isSweepImported ? (
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-bold tracking-wide bg-emerald-50/95 text-emerald-900 border border-emerald-200 rounded">
                        {vc.verifiedImportBadge}
                      </span>
                    ) : null}
                  </button>

                  <div className="p-5 space-y-3">
                    {/* Clean unboxed metadata */}
                    <div className="text-xs text-slate-500 truncate">
                      <span>{product.categoryName}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>
                        {supplier.isDemo
                          ? vc.demoReferenceLabel
                          : product.sellerName || supplier.name}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedProductId(product.id)}
                      className="block text-left text-base font-semibold text-slate-900 hover:text-emerald-700 leading-snug line-clamp-2"
                    >
                      {product.title}
                    </button>

                    {(product.availableSizes?.length || product.availableColors?.length) ? (
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        {product.availableSizes && product.availableSizes.length > 0 ? (
                          <span>
                            {vc.sizesLabel}: {product.availableSizes.slice(0, 4).join(', ')}
                          </span>
                        ) : null}
                        {product.availableColors && product.availableColors.length > 0 ? (
                          <span>
                            {vc.colorsLabel}: {product.availableColors.slice(0, 4).join(', ')}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Shipping & Delivery Verification Line */}
                    <div className="text-xs space-y-1 pt-1">
                      {!shipping.shippingVerified ? (
                        <p className="flex items-center gap-1.5 text-amber-800 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {vc.unverifiedDeliveryForPrefix} {destinationCountry}
                        </p>
                      ) : shipping.freeShippingEligible ? (
                        <p className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          {vc.freeShippingToPrefix} {destinationCountry}
                          {shipping.isFastDelivery ? ` · ${vc.fastDeliveryTag}` : ''}
                        </p>
                      ) : (
                        <p className="flex items-center gap-1.5 text-slate-700 font-medium tabular-nums">
                          <Truck className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                          {vc.shippingWord} {formatMoney(landedCost.shippingCostConverted, entry.displayCurrency, currencies)}
                          {shipping.isFastDelivery ? ` · ${vc.fastDeliveryTag}` : ''}
                        </p>
                      )}

                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {shipping.estimatedDeliveryMinDays !== null && shipping.estimatedDeliveryMaxDays !== null
                          ? `${shipping.estimatedDeliveryMinDays}–${shipping.estimatedDeliveryMaxDays} ${daysWord}`
                          : vc.transitTimeUnverified}
                        {shipping.freeShippingCondition ? ` · ${shipping.freeShippingCondition}` : ''}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Aligned Price & Action Footer */}
                <div className="px-5 pb-5 pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <p className="text-[11px] text-slate-500">{vc.itemPriceCol}</p>
                      <p className="text-base font-bold text-slate-900 tabular-nums">
                        {formatMoney(entry.convertedPrice, entry.displayCurrency, currencies)}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {formatMoney(product.originalPrice, product.originalCurrency, currencies)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">{vc.estLandedTotalLabel}</p>
                      <p className="text-sm font-mono font-bold text-emerald-800 tabular-nums">
                        {formatMoney(landedCost.totalIndicativeCostConverted, entry.displayCurrency, currencies)}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {vc.verifiedShort} {formatDateShort(shipping.lastVerifiedAt, language)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedProductId(product.id)}
                      className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {vc.costBreakdownBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCompare(product.id)}
                      aria-label={isCompared ? `${vc.removeFromComparisonAriaPrefix} ${product.title}` : `${vc.compareItemAriaPrefix} ${product.title}`}
                      className={`px-2.5 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
                        isCompared
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Scale className="w-3.5 h-3.5" />
                    </button>
                    {affiliateHref ? (
                      <a
                        href={affiliateHref}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        aria-label={`${vc.openSupplierCheckoutAriaPrefix} ${product.title}`}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                      >
                        {vc.buyBtn}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
          </div>

          {totalPages > 1 || totalFiltered > items.length ? (
            <nav
              aria-label="International Imports Pagination"
              className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white rounded-xl px-4 py-3 text-xs"
            >
              <span className="text-slate-600 tabular-nums">
                Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min((page - 1) * PAGE_SIZE + items.length, totalFiltered)} of{' '}
                {totalFiltered} products for {countryLabel}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    aria-current={pageNum === page ? 'page' : undefined}
                    onClick={() => setPage(pageNum)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold tabular-nums ${
                      pageNum === page
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </nav>
          ) : null}
        </div>
      )}

      {/* Indicative Landed Cost Disclaimer Footer */}
      {activeCountryConfig ? (
        <div className="border border-slate-200 bg-white rounded-xl p-4 text-xs text-slate-600 leading-relaxed">
          <strong className="text-slate-900">
            {vc.landedCostAssumptionsPrefix} {activeCountryConfig.countryName}:
          </strong>{' '}
          {vc.landedCostAssumptionsBody1} {activeCountryConfig.importDutyPercent}% {vc.landedCostAssumptionsBody2}{' '}
          {activeCountryConfig.vatPercent}% {vc.landedCostAssumptionsBody3} ${activeCountryConfig.otherFeesUsd} USD (
          {activeCountryConfig.otherFeesLabel}) {vc.landedCostAssumptionsBody4} {activeCountryConfig.taxAuthorityLabel}.{' '}
          {vc.landedCostAssumptionsDisclaimer}
        </div>
      ) : null}
    </div>
  );
}
