import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  FavoriteItem,
  FxProviderConfig,
  MarketplaceConnector,
  NotificationItem,
  OrderRecord,
  PriceAlertItem,
  Product,
  ProductListing,
  PublicUser,
  Store,
  SubscriptionPlan,
  SystemSettings,
  Vendor,
} from '../shared/types.ts';
import { AuthModal } from './components/AuthModal.tsx';
import type { CartEntry } from './components/CustomerDashboard.tsx';
import type { CatalogItem } from './components/MarketplaceView.tsx';
import { GlobalHeader, type MainNav } from './components/GlobalHeader.tsx';
import { HomePageView } from './components/HomePageView.tsx';
import { SearchResultsView } from './components/SearchResultsView.tsx';
import { getStorefrontCopy, getViewsCopy, type StorefrontLanguage } from './utils/i18n.ts';

const CustomerDashboard = lazy(() =>
  import('./components/CustomerDashboard.tsx').then((m) => ({ default: m.CustomerDashboard })),
);
const VendorDashboard = lazy(() =>
  import('./components/VendorDashboard.tsx').then((m) => ({ default: m.VendorDashboard })),
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard.tsx').then((m) => ({ default: m.AdminDashboard })),
);
const MarketplaceView = lazy(() =>
  import('./components/MarketplaceView.tsx').then((m) => ({ default: m.MarketplaceView })),
);
const ProductDetailView = lazy(() =>
  import('./components/ProductDetailModal.tsx').then((m) => ({ default: m.ProductDetailView })),
);
const TrendsView = lazy(() =>
  import('./components/TrendsView.tsx').then((m) => ({ default: m.TrendsView })),
);
const InternationalImportsView = lazy(() =>
  import('./components/InternationalImportsView.tsx').then((m) => ({
    default: m.InternationalImportsView,
  })),
);
const RegionalComparisonView = lazy(() =>
  import('./components/RegionalComparisonView.tsx').then((m) => ({
    default: m.RegionalComparisonView,
  })),
);

type WorkspaceTab = 'customer' | 'vendor' | 'admin';

export default function App() {
  const [nav, setNav] = useState<MainNav>('home');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('customer');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  // Regional, currency & language state (saved as non-sensitive UI preferences, Rwanda RW default)
  const [selectedCountry, setSelectedCountry] = useState<CountryCode | ''>(() => {
    const saved = localStorage.getItem('rmh_country');
    return saved === null ? 'RW' : (saved as CountryCode | '');
  });
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(() => {
    const saved = localStorage.getItem('rmh_currency');
    return (saved as CurrencyCode) || 'RWF';
  });
  const [language, setLanguage] = useState<StorefrontLanguage>(() => {
    const saved = localStorage.getItem('rmh_lang');
    return saved === 'fr' || saved === 'rw' ? saved : 'en';
  });
  const [localOnly, setLocalOnly] = useState(false);

  // Search & catalog filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDepartmentSlug, setSearchDepartmentSlug] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedBrand, setSelectedBrand] = useState('');
  const [selectedSeller, setSelectedSeller] = useState('');
  const [selectedCondition, setSelectedCondition] = useState('');
  const [selectedAvailability, setSelectedAvailability] = useState('');
  const [dealsOnly, setDealsOnly] = useState(false);
  const [sortBy, setSortBy] = useState('popular');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');

  // Bootstrap & catalog state
  const [countries, setCountries] = useState<CountryRegion[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyInfo[]>([]);
  const [deliveryDestinations, setDeliveryDestinations] = useState<DeliveryDestination[]>([]);
  const [fxProviderConfig, setFxProviderConfig] = useState<FxProviderConfig | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [connectors, setConnectors] = useState<MarketplaceConnector[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>([]);
  const [allListings, setAllListings] = useState<ProductListing[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  // Auth state (Bearer token held strictly in memory, never in localStorage)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register' | 'admin'>('login');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlertItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [vendorStore, setVendorStore] = useState<Store | null>(null);
  const [vendorOrders, setVendorOrders] = useState<OrderRecord[]>([]);

  // Local comparison list, recently viewed, and platform cart
  const [compareIds, setCompareIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('rmh_compare') || '[]') as string[];
    } catch {
      return [];
    }
  });
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('rmh_recent') || '[]') as string[];
    } catch {
      return [];
    }
  });
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem('rmh_country', selectedCountry);
  }, [selectedCountry]);

  useEffect(() => {
    localStorage.setItem('rmh_currency', selectedCurrency);
  }, [selectedCurrency]);

  useEffect(() => {
    localStorage.setItem('rmh_lang', language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    localStorage.setItem('rmh_compare', JSON.stringify(compareIds));
  }, [compareIds]);

  useEffect(() => {
    localStorage.setItem('rmh_recent', JSON.stringify(recentlyViewedIds));
  }, [recentlyViewedIds]);

  const loadBootstrap = useCallback(async () => {
    try {
      setBootstrapError(null);
      const resp = await fetch('/api/bootstrap');
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to load marketplace metadata.');
      const nextCountries: CountryRegion[] = data.countries ?? [];
      setCountries(nextCountries);
      setCurrencies(data.currencies ?? []);
      setDeliveryDestinations(data.deliveryDestinations ?? []);
      setFxProviderConfig(data.fxProviderConfig ?? null);
      setCategories(data.categories ?? []);
      setStores(data.stores ?? []);
      setConnectors(data.connectors ?? []);
      setSubscriptionPlans(data.subscriptionPlans ?? []);
      setAllListings(data.listings ?? []);
      setSettings(data.settings ?? null);

      const enabled = nextCountries.filter((c) => c.isEnabled);
      setSelectedCountry((prev) => {
        if (prev === '' || enabled.some((c) => c.code === prev)) return prev;
        setSelectedCurrency('RWF');
        return 'RW';
      });
    } catch (err) {
      setBootstrapError(err instanceof Error ? err.message : 'Unable to reach Rwanda MarketHub API.');
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const params = new URLSearchParams({
        currency: selectedCurrency,
        sort: sortBy,
      });
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory) params.set('category', selectedCategory);
      if (selectedBrand) params.set('brand', selectedBrand);
      if (selectedSeller) params.set('seller', selectedSeller);
      if (selectedCountry) params.set('country', selectedCountry);
      if (localOnly && selectedCountry) params.set('localOnly', 'true');
      if (selectedCondition) params.set('condition', selectedCondition);
      if (selectedAvailability) params.set('availability', selectedAvailability);
      if (minPrice) params.set('minPrice', minPrice);
      if (maxPrice) params.set('maxPrice', maxPrice);

      const resp = await fetch(`/api/products?${params.toString()}`);
      const data = await resp.json();
      if (resp.ok) {
        setCatalog(data.items ?? []);
      }
    } finally {
      setCatalogLoading(false);
    }
  }, [
    selectedCurrency,
    sortBy,
    searchQuery,
    selectedCategory,
    selectedBrand,
    selectedSeller,
    selectedCountry,
    localOnly,
    selectedCondition,
    selectedAvailability,
    minPrice,
    maxPrice,
  ]);

  const loadUserProfile = useCallback(async (token: string) => {
    const resp = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return;
    const data = await resp.json();
    setUser(data.user);
    setFavorites(data.favorites ?? []);
    setPriceAlerts(data.priceAlerts ?? []);
    setNotifications(data.notifications ?? []);
    setOrders(data.orders ?? []);
    setVendor(data.vendor ?? null);
    setVendorStore(data.store ?? null);
    setVendorOrders(data.vendorOrders ?? []);
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  function handleAuthSuccess(token: string, loggedUser: PublicUser) {
    setAuthToken(token);
    setUser(loggedUser);
    loadUserProfile(token);
    if (loggedUser.role === 'admin' || loggedUser.role === 'super_admin') {
      setWorkspaceTab('admin');
      setNav('workspace');
      setSelectedProductId(null);
    } else if (loggedUser.role === 'vendor') {
      setWorkspaceTab('vendor');
      setNav('workspace');
      setSelectedProductId(null);
    }
  }

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
    setFavorites([]);
    setPriceAlerts([]);
    setNotifications([]);
    setOrders([]);
    setVendor(null);
    setVendorStore(null);
    setVendorOrders([]);
    setCart([]);
  }

  const openProduct = useCallback((productId: string) => {
    setSelectedProductId(productId);
    setRecentlyViewedIds((prev) => [productId, ...prev.filter((id) => id !== productId)].slice(0, 12));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateTo = useCallback((target: MainNav) => {
    setNav(target);
    setSelectedProductId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openWorkspace = useCallback((tab: WorkspaceTab) => {
    setWorkspaceTab(tab);
    setNav('workspace');
    setSelectedProductId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openSearchWith = useCallback((opts: {
    q?: string;
    category?: string;
    brand?: string;
    seller?: string;
    sort?: string;
    dealsOnly?: boolean;
  }) => {
    setSearchQuery(opts.q ?? '');
    setSelectedCategory(opts.category ?? '');
    setSearchDepartmentSlug(opts.category ?? '');
    setSelectedBrand(opts.brand ?? '');
    setSelectedSeller(opts.seller ?? '');
    setSelectedCondition('');
    setSelectedAvailability('');
    setMinPrice('');
    setMaxPrice('');
    setDealsOnly(Boolean(opts.dealsOnly));
    setSortBy(opts.sort ?? 'popular');
    setNav('search');
    setSelectedProductId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  function handleHeaderSearchSubmit(
    _e?: React.FormEvent,
    override?: { q?: string; category?: string; sort?: string },
  ) {
    const nextQ = override?.q !== undefined ? override.q : searchQuery;
    const nextCategory = override?.category !== undefined ? override.category : searchDepartmentSlug;
    setSearchQuery(nextQ);
    setSelectedCategory(nextCategory === '__imports__' ? '' : nextCategory);
    setSelectedBrand('');
    setSelectedSeller('');
    setDealsOnly(false);
    if (override?.sort) setSortBy(override.sort);
    setNav('search');
    setSelectedProductId(null);
  }

  const toggleFavorite = useCallback(async (productId: string) => {
    if (!authToken) {
      setAuthModalOpen(true);
      return;
    }
    const resp = await fetch('/api/customer/favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ productId }),
    });
    if (resp.ok) {
      const data = await resp.json();
      setFavorites(data.favorites ?? []);
    }
  }, [authToken]);

  const toggleCompare = useCallback((productId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      return [productId, ...prev].slice(0, 4);
    });
  }, []);

  const handleOpenAuth = useCallback(() => setAuthModalOpen(true), []);
  const handleNavigateImports = useCallback(() => navigateTo('imports'), [navigateTo]);
  const handleNavigateCompare = useCallback(() => navigateTo('compare'), [navigateTo]);
  const handleNavigateTrends = useCallback(() => navigateTo('trends'), [navigateTo]);
  const handleNavigateStores = useCallback(() => navigateTo('stores'), [navigateTo]);
  const handleCategoryChange = useCallback((slug: string) => {
    setSelectedCategory(slug);
    setSearchDepartmentSlug(slug);
  }, []);

  async function createPriceAlert(productId: string, targetPrice: number, currencyCode: CurrencyCode) {
    if (!authToken) {
      setAuthModalOpen(true);
      return;
    }
    const resp = await fetch('/api/customer/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ productId, targetPrice, currencyCode }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Failed to save price alert.');
    setPriceAlerts(data.priceAlerts ?? []);
  }

  async function deletePriceAlert(alertId: string) {
    if (!authToken) return;
    const resp = await fetch(`/api/customer/alerts/${encodeURIComponent(alertId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (resp.ok) {
      setPriceAlerts((prev) => prev.filter((a) => a.id !== alertId));
    }
  }

  async function markNotificationsRead() {
    if (!authToken) return;
    const resp = await fetch('/api/customer/notifications/read', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (resp.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    }
  }

  function addToCart(listing: ProductListing, product: Product) {
    setCart((prev) => {
      const existing = prev.find((c) => c.listing.id === listing.id);
      if (existing) {
        return prev.map((c) =>
          c.listing.id === listing.id ? { ...c, quantity: c.quantity + 1 } : c,
        );
      }
      return [...prev, { listing, product, quantity: 1 }];
    });
    const currentVc = getViewsCopy(language);
    setBannerNotice(`${currentVc.addedToCartPrefix}${product.name}${currentVc.addedToCartSuffix}`);
    setTimeout(() => setBannerNotice(null), 3500);
  }

  function updateCartQty(listingId: string, qty: number) {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.listing.id !== listingId));
      return;
    }
    setCart((prev) => prev.map((c) => (c.listing.id === listingId ? { ...c, quantity: qty } : c)));
  }

  async function reportListing(listingId: string, reason: string) {
    if (!authToken) {
      setAuthModalOpen(true);
      return;
    }
    const resp = await fetch(`/api/listings/${encodeURIComponent(listingId)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ reason }),
    });
    if (resp.ok) {
      setBannerNotice(getViewsCopy(language).listingReportSubmitted);
      setTimeout(() => setBannerNotice(null), 3500);
    }
  }

  const handleCountryChange = useCallback((nextCode: CountryCode | '') => {
    setSelectedCountry(nextCode);
    if (!nextCode) {
      setLocalOnly(false);
      setSelectedCurrency('RWF');
      return;
    }
    const countryMeta = countries.find((c) => c.code === nextCode);
    if (countryMeta?.defaultCurrency) {
      setSelectedCurrency(countryMeta.defaultCurrency);
    }
  }, [countries]);

  function resetFilters() {
    setSearchQuery('');
    setSelectedCategory('');
    setSearchDepartmentSlug('');
    setSelectedBrand('');
    setSelectedSeller('');
    setSelectedCondition('');
    setSelectedAvailability('');
    setDealsOnly(false);
    setMinPrice('');
    setMaxPrice('');
    setLocalOnly(false);
    setSortBy('popular');
  }

  const vendorListings = vendorStore
    ? allListings.filter((l) => l.storeId === vendorStore.id)
    : [];

  const totalCartItems = cart.reduce((acc, item) => acc + item.quantity, 0);
  const copy = getStorefrontCopy(language);
  const vc = getViewsCopy(language);

  return (
    <div className="min-h-screen flex flex-col bg-[#eaeded] text-[#0f1111]">
      <GlobalHeader
        nav={nav}
        user={user}
        categories={categories}
        countries={countries}
        currencies={currencies}
        selectedCountry={selectedCountry}
        selectedCurrency={selectedCurrency}
        language={language}
        searchQuery={searchQuery}
        searchDepartmentSlug={searchDepartmentSlug}
        favoritesCount={favorites.length}
        ordersCount={orders.length}
        compareCount={compareIds.length}
        cartCount={totalCartItems}
        onNavigate={navigateTo}
        onOpenWorkspace={openWorkspace}
        onOpenAuth={() => setAuthModalOpen(true)}
        onCountryChange={handleCountryChange}
        onCurrencyChange={setSelectedCurrency}
        onLanguageChange={setLanguage}
        onSearchDepartmentChange={setSearchDepartmentSlug}
        onSearchInputChange={setSearchQuery}
        onSearchSubmit={handleHeaderSearchSubmit}
        onSelectDepartmentLink={(opts) => openSearchWith(opts)}
      />

      {settings?.activeAdBannerText && nav === 'home' && !selectedProductId ? (
        <div className="bg-white border-b border-slate-200 text-xs text-slate-700">
          <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="truncate">{settings.activeAdBannerText}</p>
            <span className="text-[11px] text-slate-500">
              {fxProviderConfig?.providerName ? `FX: ${fxProviderConfig.providerName}` : vc.multiCurrencyCatalog}
            </span>
          </div>
        </div>
      ) : null}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-5 py-4 space-y-5">
        {bootstrapError ? (
          <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-sm rounded" role="alert">
            {bootstrapError}
          </div>
        ) : null}

        {bannerNotice ? (
          <div className="p-3.5 border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-medium rounded">
            {bannerNotice}
          </div>
        ) : null}

        <Suspense fallback={<div className="h-64 bg-slate-200/70 rounded-xl animate-pulse" />}>
        {selectedProductId ? (
          <ProductDetailView
            productId={selectedProductId}
            selectedCountry={selectedCountry}
            selectedCurrency={selectedCurrency}
            language={language}
            countries={countries}
            currencies={currencies}
            deliveryDestinations={deliveryDestinations}
            isFavorited={favorites.some((f) => f.productId === selectedProductId)}
            isCompared={compareIds.includes(selectedProductId)}
            isAuthenticated={Boolean(authToken)}
            onBack={() => setSelectedProductId(null)}
            onToggleFavorite={toggleFavorite}
            onToggleCompare={toggleCompare}
            onCreateAlert={createPriceAlert}
            onAddToCart={addToCart}
            onReportListing={reportListing}
            onRequireAuth={handleOpenAuth}
          />
        ) : nav === 'home' ? (
          <HomePageView
            items={catalog}
            categories={categories}
            stores={stores}
            countries={countries}
            currencies={currencies}
            selectedCountry={selectedCountry}
            selectedCurrency={selectedCurrency}
            language={language}
            favoriteIds={favorites.map((f) => f.productId)}
            compareIds={compareIds}
            recentlyViewedIds={recentlyViewedIds}
            loading={catalogLoading}
            catalogVersion={catalogVersion}
            isAuthenticated={Boolean(authToken)}
            onSelectProduct={openProduct}
            onToggleFavorite={toggleFavorite}
            onToggleCompare={toggleCompare}
            onOpenSearch={openSearchWith}
            onNavigateImports={handleNavigateImports}
            onNavigateCompare={handleNavigateCompare}
            onNavigateIntelligence={handleNavigateTrends}
            onNavigateStores={handleNavigateStores}
            onRequireAuth={handleOpenAuth}
          />
        ) : nav === 'search' ? (
          <SearchResultsView
            items={catalog}
            categories={categories}
            countries={countries}
            currencies={currencies}
            deliveryDestinations={deliveryDestinations}
            selectedCountry={selectedCountry}
            selectedCurrency={selectedCurrency}
            language={language}
            localOnly={localOnly}
            searchQuery={searchQuery}
            selectedCategory={selectedCategory}
            selectedBrand={selectedBrand}
            selectedSeller={selectedSeller}
            selectedCondition={selectedCondition}
            selectedAvailability={selectedAvailability}
            dealsOnly={dealsOnly}
            sortBy={sortBy}
            minPrice={minPrice}
            maxPrice={maxPrice}
            favoriteIds={favorites.map((f) => f.productId)}
            compareIds={compareIds}
            loading={catalogLoading}
            onCountryChange={handleCountryChange}
            onLocalOnlyChange={setLocalOnly}
            onSearchQueryChange={setSearchQuery}
            onCategoryChange={handleCategoryChange}
            onBrandChange={setSelectedBrand}
            onSellerChange={setSelectedSeller}
            onConditionChange={setSelectedCondition}
            onAvailabilityChange={setSelectedAvailability}
            onDealsOnlyChange={setDealsOnly}
            onSortChange={setSortBy}
            onMinPriceChange={setMinPrice}
            onMaxPriceChange={setMaxPrice}
            onResetFilters={resetFilters}
            onSelectProduct={openProduct}
            onToggleFavorite={toggleFavorite}
            onToggleCompare={toggleCompare}
          />
        ) : nav === 'imports' ? (
          <InternationalImportsView
            initialCountry={selectedCountry || 'RW'}
            displayCurrency={selectedCurrency}
            currencies={currencies}
            language={language}
            catalogVersion={catalogVersion}
            onCurrencyChange={setSelectedCurrency}
          />
        ) : nav === 'compare' ? (
          <RegionalComparisonView
            catalog={catalog}
            compareIds={compareIds}
            countries={countries}
            currencies={currencies}
            selectedCountry={selectedCountry}
            selectedCurrency={selectedCurrency}
            language={language}
            onSelectProduct={openProduct}
            onToggleCompare={toggleCompare}
          />
        ) : nav === 'trends' ? (
          <TrendsView
            selectedCurrency={selectedCurrency}
            selectedCountry={selectedCountry}
            countries={countries}
            currencies={currencies}
            language={language}
            authToken={authToken}
            onSelectProduct={openProduct}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        ) : nav === 'workspace' ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-200 bg-white rounded p-4">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setWorkspaceTab('customer')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    workspaceTab === 'customer' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {vc.customerDashboardTab}
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab('vendor')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    workspaceTab === 'vendor' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {vc.vendorDashboardTab}
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab('admin')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    workspaceTab === 'admin' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {vc.superAdminTab}
                </button>
              </div>

              {user ? (
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-slate-500">
                    {vc.signedInAsPrefix} <strong className="text-slate-900">{user.email}</strong> ({user.role.replace(/_/g, ' ')})
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="px-3 py-1.5 font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    {vc.signOutBtn}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded"
                >
                  {vc.signInSwitchAccountBtn}
                </button>
              )}
            </div>

            {workspaceTab === 'customer' ? (
              <CustomerDashboard
                user={user}
                catalog={catalog}
                countries={countries}
                currencies={currencies}
                deliveryDestinations={deliveryDestinations}
                selectedCountry={selectedCountry}
                selectedCurrency={selectedCurrency}
                language={language}
                favorites={favorites}
                priceAlerts={priceAlerts}
                notifications={notifications}
                orders={orders}
                compareIds={compareIds}
                recentlyViewedIds={recentlyViewedIds}
                cart={cart}
                authToken={authToken}
                onRequireAuth={() => setAuthModalOpen(true)}
                onSelectProduct={openProduct}
                onToggleFavorite={toggleFavorite}
                onDeleteAlert={deletePriceAlert}
                onToggleCompare={toggleCompare}
                onUpdateCartQty={updateCartQty}
                onClearCart={() => setCart([])}
                onMarkNotificationsRead={markNotificationsRead}
                onOrderCreated={async () => {
                  if (authToken) await loadUserProfile(authToken);
                }}
              />
            ) : workspaceTab === 'vendor' ? (
              <VendorDashboard
                user={user}
                vendor={vendor}
                store={vendorStore}
                vendorListings={vendorListings}
                vendorOrders={vendorOrders}
                categories={categories}
                countries={countries}
                currencies={currencies}
                subscriptionPlans={subscriptionPlans}
                authToken={authToken}
                onRequireAuth={() => setAuthModalOpen(true)}
                onRefreshData={async () => {
                  await loadBootstrap();
                  await loadCatalog();
                  setCatalogVersion((v) => v + 1);
                  if (authToken) await loadUserProfile(authToken);
                }}
              />
            ) : (
              <AdminDashboard
                user={user}
                authToken={authToken}
                onRequireAuth={() => {
                  setAuthModalTab('admin');
                  setAuthModalOpen(true);
                }}
                onBootstrapRefresh={async () => {
                  await loadBootstrap();
                  await loadCatalog();
                  setCatalogVersion((v) => v + 1);
                }}
              />
            )}
          </div>
        ) : (
          <MarketplaceView
            mode="stores"
            items={catalog}
            categories={categories}
            stores={stores}
            connectors={connectors}
            countries={countries}
            currencies={currencies}
            deliveryDestinations={deliveryDestinations}
            fxProviderConfig={fxProviderConfig}
            selectedCurrency={selectedCurrency}
            selectedCountry={selectedCountry}
            language={language}
            localOnly={localOnly}
            searchQuery={searchQuery}
            selectedCategory={selectedCategory}
            selectedBrand={selectedBrand}
            selectedCondition={selectedCondition}
            selectedAvailability={selectedAvailability}
            sortBy={sortBy}
            minPrice={minPrice}
            maxPrice={maxPrice}
            favoriteIds={favorites.map((f) => f.productId)}
            compareIds={compareIds}
            loading={catalogLoading}
            onLocalOnlyChange={setLocalOnly}
            onSearchChange={setSearchQuery}
            onCategoryChange={setSelectedCategory}
            onBrandChange={setSelectedBrand}
            onConditionChange={setSelectedCondition}
            onAvailabilityChange={setSelectedAvailability}
            onSortChange={setSortBy}
            onMinPriceChange={setMinPrice}
            onMaxPriceChange={setMaxPrice}
            onResetFilters={resetFilters}
            onSelectProduct={openProduct}
            onToggleFavorite={toggleFavorite}
            onToggleCompare={toggleCompare}
          />
        )}
        </Suspense>
      </main>

      <footer className="mt-8 text-white">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="w-full py-3 bg-[#37475a] hover:bg-[#485769] text-xs font-medium text-white transition-colors"
        >
          {copy.backToTop}
        </button>

        <div className="bg-[#232f3e] border-b border-white/10">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8 grid grid-cols-2 md:grid-cols-4 gap-6 text-xs">
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-white">{copy.footerShopTitle}</h2>
              <ul className="space-y-1.5 text-slate-300">
                <li>
                  <button type="button" onClick={() => navigateTo('home')} className="hover:underline text-left">
                    {copy.allProducts}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openSearchWith({ dealsOnly: true })}
                    className="hover:underline text-left"
                  >
                    {copy.todaysDeals}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openSearchWith({ sort: 'newest' })}
                    className="hover:underline text-left"
                  >
                    {copy.newArrivalsTitle}
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigateTo('stores')} className="hover:underline text-left">
                    {copy.verifiedStoresTitle}
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-bold text-white">{copy.footerRegionalTitle}</h2>
              <ul className="space-y-1.5 text-slate-300">
                <li>
                  <button type="button" onClick={() => navigateTo('imports')} className="hover:underline text-left">
                    {copy.internationalImports}
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigateTo('compare')} className="hover:underline text-left">
                    {copy.comparePrices}
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigateTo('trends')} className="hover:underline text-left">
                    {copy.marketIntelligence}
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-bold text-white">{copy.footerSellTitle}</h2>
              <ul className="space-y-1.5 text-slate-300">
                <li>
                  <button type="button" onClick={() => openWorkspace('vendor')} className="hover:underline text-left">
                    {copy.sellOnMarketHub}
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => openWorkspace('admin')} className="hover:underline text-left">
                    {copy.accountAndLists}
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => openWorkspace('customer')} className="hover:underline text-left">
                    {copy.ordersAndSaved}
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-bold text-white">{copy.footerSettingsTitle}</h2>
              <p className="text-slate-300 leading-relaxed">
                {copy.deliverTo}: <strong className="text-white">{selectedCountry || copy.allAfrica}</strong> ·{' '}
                <strong className="text-white">{selectedCurrency}</strong>
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {copy.footerDisclaimer}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-[#131921] py-4 px-4 text-center text-[11px] text-slate-400">
          {copy.footerTagline}
        </div>
      </footer>

      <AuthModal
        isOpen={authModalOpen}
        initialTab={authModalTab}
        countries={countries}
        defaultCountry={selectedCountry}
        language={language}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalTab('login');
        }}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
