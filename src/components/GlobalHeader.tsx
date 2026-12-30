import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Globe,
  Heart,
  MapPin,
  Menu,
  Scale,
  Search,
  ShoppingCart,
  Store as StoreIcon,
  User,
  X,
} from 'lucide-react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  PublicUser,
} from '../../shared/types.ts';
import { getStorefrontCopy, type StorefrontLanguage } from '../utils/i18n.ts';
import { useDialogFocus } from '../utils/useDialogFocus.ts';

export type MainNav = 'home' | 'search' | 'imports' | 'compare' | 'trends' | 'stores' | 'workspace';

interface GlobalHeaderProps {
  nav: MainNav;
  user: PublicUser | null;
  categories: Category[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  language: StorefrontLanguage;
  searchQuery: string;
  searchDepartmentSlug: string;
  favoritesCount: number;
  ordersCount: number;
  compareCount: number;
  cartCount: number;
  onNavigate: (target: MainNav) => void;
  onOpenWorkspace: (tab: 'customer' | 'vendor' | 'admin') => void;
  onOpenAuth: () => void;
  onCountryChange: (code: CountryCode | '') => void;
  onCurrencyChange: (code: CurrencyCode) => void;
  onLanguageChange: (lang: StorefrontLanguage) => void;
  onSearchDepartmentChange: (slug: string) => void;
  onSearchInputChange: (q: string) => void;
  onSearchSubmit: (e?: React.FormEvent, override?: { q?: string; category?: string; sort?: string }) => void;
  onSelectDepartmentLink: (opts: { category?: string; q?: string; dealsOnly?: boolean }) => void;
}

const DEPARTMENT_LINKS: Array<{
  id: string;
  labelKey: keyof ReturnType<typeof getStorefrontCopy>;
  categorySlug?: string;
  searchTerm?: string;
  dealsOnly?: boolean;
}> = [
  { id: 'deals', labelKey: 'todaysDeals', dealsOnly: true },
  { id: 'electronics', labelKey: 'electronics', categorySlug: 'smartphones' },
  { id: 'phones_computers', labelKey: 'phonesAndComputers', categorySlug: 'laptops' },
  { id: 'fashion', labelKey: 'fashion', searchTerm: 'fashion' },
  { id: 'home_kitchen', labelKey: 'homeAndKitchen', categorySlug: 'home-appliances' },
  { id: 'health_beauty', labelKey: 'healthAndBeauty', searchTerm: 'health' },
  { id: 'automotive', labelKey: 'automotive', searchTerm: 'automotive' },
  { id: 'tools', labelKey: 'toolsAndEquipment', categorySlug: 'solar-energy' },
];

export function GlobalHeader({
  nav,
  user,
  categories,
  countries,
  currencies,
  selectedCountry,
  selectedCurrency,
  language,
  searchQuery,
  searchDepartmentSlug,
  favoritesCount,
  ordersCount,
  compareCount,
  cartCount,
  onNavigate,
  onOpenWorkspace,
  onOpenAuth,
  onCountryChange,
  onCurrencyChange,
  onLanguageChange,
  onSearchDepartmentChange,
  onSearchInputChange,
  onSearchSubmit,
  onSelectDepartmentLink,
}: GlobalHeaderProps) {
  const [megaMenuOpen, setMegaMenuOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [deliveryPopoverMode, setDeliveryPopoverMode] = useState<'desktop' | 'mobile' | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const desktopDeliveryBtnRef = useRef<HTMLButtonElement>(null);
  const desktopDeliveryPopoverRef = useRef<HTMLDivElement>(null);
  const desktopDeliveryCloseRef = useRef<HTMLButtonElement>(null);
  const mobileDeliveryBtnRef = useRef<HTMLButtonElement>(null);
  const mobileDeliveryPopoverRef = useRef<HTMLDivElement>(null);
  const mobileDeliveryCloseRef = useRef<HTMLButtonElement>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const mobileDrawerCloseRef = useRef<HTMLButtonElement>(null);
  const copy = getStorefrontCopy(language);

  useDialogFocus({
    isOpen: deliveryPopoverMode === 'desktop',
    onClose: () => setDeliveryPopoverMode(null),
    containerRef: desktopDeliveryPopoverRef,
    initialFocusRef: desktopDeliveryCloseRef,
    restoreFocusRef: desktopDeliveryBtnRef,
  });

  useDialogFocus({
    isOpen: deliveryPopoverMode === 'mobile',
    onClose: () => setDeliveryPopoverMode(null),
    containerRef: mobileDeliveryPopoverRef,
    initialFocusRef: mobileDeliveryCloseRef,
    restoreFocusRef: mobileDeliveryBtnRef,
  });

  useDialogFocus({
    isOpen: mobileDrawerOpen,
    onClose: () => setMobileDrawerOpen(false),
    containerRef: mobileDrawerRef,
    initialFocusRef: mobileDrawerCloseRef,
    restoreFocusRef: mobileMenuBtnRef,
  });

  const enabledCountries = countries.filter((c) => c.isEnabled);
  const activeCountryName = selectedCountry
    ? enabledCountries.find((c) => c.code === selectedCountry)?.name ?? selectedCountry
    : copy.allAfrica;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMegaMenuOpen(false);
      }
    }
    function onPointerDown(e: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMegaMenuOpen(false);
        setDeliveryPopoverMode(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  function handleSearchFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMegaMenuOpen(false);
    setDeliveryPopoverMode(null);
    if (searchDepartmentSlug === '__imports__') {
      onNavigate('imports');
      return;
    }
    onSearchSubmit(e, {
      q: searchQuery,
      category: searchDepartmentSlug,
    });
  }

  return (
    <header ref={headerRef} className="relative z-40 text-white select-none">
      {/* Row 1: Dark Navy Utility Header */}
      <div className="bg-[#131921] border-b border-white/10">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2 flex flex-wrap lg:flex-nowrap items-center gap-2 lg:gap-3">
          {/* Mobile Menu Trigger + Original MarketHub Brand */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              ref={mobileMenuBtnRef}
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={copy.openDepartmentMenuAria}
              aria-expanded={mobileDrawerOpen}
              className="lg:hidden p-1.5 -ml-1 rounded hover:bg-white/10 text-white"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMegaMenuOpen(false);
                setDeliveryPopoverMode(null);
                onNavigate('home');
              }}
              className="flex items-center gap-2 px-1.5 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70 text-left shrink-0"
            >
              <span className="w-7 h-7 rounded bg-[#febd69] text-[#131921] flex items-center justify-center font-display font-bold text-sm tracking-tight shrink-0">
                RM
              </span>
              <span className="font-display font-bold text-sm sm:text-base lg:text-lg tracking-tight whitespace-nowrap text-white">
                Rwanda MarketHub
              </span>
            </button>
            <a href="/" className="ml-1 hidden shrink-0 rounded border border-transparent px-2 py-2 text-xs font-semibold text-white hover:border-white xl:block">Aurum Finds</a>
          </div>

          {/* Delivery Destination & Currency Selector (Desktop / Tablet) */}
          <div className="relative hidden md:block shrink-0">
            <button
              ref={desktopDeliveryBtnRef}
              type="button"
              onClick={() => {
                setMegaMenuOpen(false);
                setDeliveryPopoverMode((v) => (v === 'desktop' ? null : 'desktop'));
              }}
              aria-expanded={deliveryPopoverMode === 'desktop'}
              className="flex items-center gap-1.5 px-2 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70 text-left"
            >
              <MapPin className="w-4 h-4 text-[#febd69] shrink-0 mt-1" />
              <div className="leading-tight">
                <span className="block text-[11px] text-slate-300 whitespace-nowrap">{copy.deliverTo}</span>
                <span className="block text-xs font-bold text-white whitespace-nowrap">
                  {activeCountryName} ({selectedCurrency})
                </span>
              </div>
            </button>

            {deliveryPopoverMode === 'desktop' ? (
              <div
                ref={desktopDeliveryPopoverRef}
                role="dialog"
                aria-modal="true"
                aria-label={copy.chooseDeliveryCurrencyAria}
                className="absolute left-0 top-full mt-1.5 w-72 bg-white text-[#0f1111] rounded shadow-xl border border-slate-200 p-4 z-50 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <p className="text-xs font-bold text-[#0f1111]">{copy.destinationCountryLabel}</p>
                  <button
                    ref={desktopDeliveryCloseRef}
                    type="button"
                    onClick={() => setDeliveryPopoverMode(null)}
                    className="text-slate-400 hover:text-slate-700"
                    aria-label={copy.closeDeliverySelectorAria}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="header-country-select" className="block text-[11px] font-semibold text-slate-700">
                    {copy.destinationCountryLabel}
                  </label>
                  <select
                    id="header-country-select"
                    value={selectedCountry}
                    onChange={(e) => {
                      onCountryChange(e.target.value as CountryCode | '');
                      setDeliveryPopoverMode(null);
                    }}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded bg-white text-[#0f1111]"
                  >
                    <option value="">{copy.allAfrica}</option>
                    {enabledCountries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.defaultCurrency})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="header-currency-select" className="block text-[11px] font-semibold text-slate-700">
                    {copy.currencyLabel}
                  </label>
                  <select
                    id="header-currency-select"
                    value={selectedCurrency}
                    onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded bg-white text-[#0f1111]"
                  >
                    {currencies.map((curr) => (
                      <option key={curr.code} value={curr.code}>
                        {curr.code} — {curr.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}
          </div>

          {/* Dominant Search Bar (Department Selector + Query Input + Amber Search CTA) */}
          <form
            onSubmit={handleSearchFormSubmit}
            className="order-last lg:order-none w-full lg:flex-1 lg:min-w-[280px] flex items-stretch h-10 rounded overflow-hidden bg-white shadow-xs focus-within:ring-2 focus-within:ring-[#f90]"
          >
            <select
              aria-label={copy.searchDepartmentAria}
              value={searchDepartmentSlug}
              onChange={(e) => onSearchDepartmentChange(e.target.value)}
              className="hidden sm:block max-w-[148px] px-2.5 text-xs font-medium bg-[#e6e6e6] hover:bg-[#d5d9d9] text-[#0f1111] border-r border-slate-300 focus:outline-none truncate"
            >
              <option value="">{copy.searchDepartmentAll}</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
              <option value="__imports__">{copy.internationalImports}</option>
            </select>

            <input
              type="search"
              aria-label={copy.searchStorefrontAria}
              value={searchQuery}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder={copy.searchPlaceholder}
              className="flex-1 px-3 text-sm text-[#0f1111] placeholder:text-slate-500 focus:outline-none min-w-0"
            />

            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchInputChange('')}
                aria-label={copy.clearSearchLabel}
                className="px-2 text-slate-500 hover:text-[#0f1111] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            ) : null}

            <button
              type="submit"
              aria-label={copy.searchBtnAria}
              className="px-3.5 sm:px-4 bg-[#febd69] hover:bg-[#f3a847] text-[#131921] flex items-center justify-center transition-colors shrink-0"
            >
              <Search className="w-5 h-5" strokeWidth={2.25} />
            </button>
          </form>

          {/* Right Utility Controls */}
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Language Selector (EN / FR / RW) */}
            <div className="hidden lg:flex items-center gap-1 px-1.5 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70">
              <Globe className="w-3.5 h-3.5 text-slate-300" />
              <select
                aria-label={copy.storefrontLanguageAria}
                value={language}
                onChange={(e) => onLanguageChange(e.target.value as StorefrontLanguage)}
                className="bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
              >
                <option value="en" className="text-slate-900">EN</option>
                <option value="fr" className="text-slate-900">FR</option>
                <option value="rw" className="text-slate-900">RW</option>
              </select>
            </div>

            {/* Account & Sign-In */}
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  onOpenAuth();
                } else if (user.role === 'vendor') {
                  onOpenWorkspace('vendor');
                } else if (user.role === 'admin' || user.role === 'super_admin') {
                  onOpenWorkspace('admin');
                } else {
                  onOpenWorkspace('customer');
                }
              }}
              className="px-1.5 sm:px-2 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70 text-left leading-tight shrink-0"
            >
              <span className="hidden sm:block text-[11px] text-slate-300 whitespace-nowrap truncate max-w-[115px]">
                {user ? `${copy.helloPrefix} ${user.fullName?.split(' ')[0] || user.email}` : copy.helloSignIn}
              </span>
              <span className="flex items-center gap-1 text-xs font-bold text-white whitespace-nowrap">
                <User className="w-3.5 h-3.5 sm:hidden" />
                <span className="hidden sm:inline">{copy.accountAndLists}</span>
                <span className="sm:hidden">{user ? copy.accountAndLists.split(' ')[0] : copy.signInShort}</span>
              </span>
            </button>

            {/* Orders & Saved */}
            <button
              type="button"
              onClick={() => {
                if (!user) onOpenAuth();
                else onOpenWorkspace('customer');
              }}
              className="hidden sm:flex flex-col px-2 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70 text-left leading-tight shrink-0"
            >
              <span className="text-[11px] text-slate-300 whitespace-nowrap tabular-nums">
                {ordersCount} {copy.ordersWord} · {favoritesCount} {copy.savedWord}
              </span>
              <span className="text-xs font-bold text-white whitespace-nowrap inline-flex items-center gap-1">
                <Heart className="w-3 h-3 text-[#febd69]" />
                {copy.ordersAndSaved}
              </span>
            </button>

            {/* Compare Shortlist */}
            <button
              type="button"
              onClick={() => onNavigate('compare')}
              aria-label={`${copy.compare} (${compareCount})`}
              className="hidden md:flex items-center gap-1 px-2 py-1.5 rounded hover:outline hover:outline-1 hover:outline-white/70 text-xs font-bold whitespace-nowrap shrink-0 tabular-nums"
            >
              <Scale className="w-4 h-4 text-[#febd69]" />
              <span className="hidden xl:inline">{copy.compare}</span>
              <span className="text-[#febd69]">({compareCount})</span>
            </button>

            {/* Cart */}
            <button
              type="button"
              onClick={() => onOpenWorkspace('customer')}
              aria-label={`${copy.cart} (${cartCount})`}
              className="flex items-center gap-1 px-1.5 sm:px-2 py-1.5 rounded hover:outline hover:outline-1 hover:outline-white/70 text-xs font-bold whitespace-nowrap shrink-0 tabular-nums"
            >
              <ShoppingCart className="w-5 h-5 text-[#febd69]" />
              <span className="text-[#febd69] text-sm">{cartCount}</span>
              <span className="hidden sm:inline">{copy.cart}</span>
            </button>
          </div>
        </div>

        {/* Mobile Compact Destination, Currency & Language Strip */}
        <div className="md:hidden relative bg-[#1b2430] px-3 py-1.5 flex items-center justify-between gap-2 text-xs border-t border-white/10">
          <button
            ref={mobileDeliveryBtnRef}
            type="button"
            onClick={() => setDeliveryPopoverMode((v) => (v === 'mobile' ? null : 'mobile'))}
            aria-expanded={deliveryPopoverMode === 'mobile'}
            className="flex items-center gap-1 text-slate-200 truncate min-w-0"
          >
            <MapPin className="w-3.5 h-3.5 text-[#febd69] shrink-0" />
            <span className="truncate">
              {copy.deliverTo} <strong className="text-white">{activeCountryName}</strong>
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              aria-label={copy.mobileCurrencyAria}
              value={selectedCurrency}
              onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
              className="bg-[#232f3e] text-white text-[11px] font-semibold px-1.5 py-0.5 rounded border border-white/20"
            >
              {currencies.map((curr) => (
                <option key={curr.code} value={curr.code}>
                  {curr.code}
                </option>
              ))}
            </select>
            <select
              aria-label={copy.mobileLanguageAria}
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as StorefrontLanguage)}
              className="bg-[#232f3e] text-white text-[11px] font-semibold px-1.5 py-0.5 rounded border border-white/20"
            >
              <option value="en">EN</option>
              <option value="fr">FR</option>
              <option value="rw">RW</option>
            </select>
          </div>

          {deliveryPopoverMode === 'mobile' ? (
            <div
              ref={mobileDeliveryPopoverRef}
              role="dialog"
              aria-modal="true"
              aria-label={copy.mobileDestinationAria}
              className="absolute left-3 right-3 top-full mt-1 bg-white text-[#0f1111] rounded shadow-xl border border-slate-200 p-3 z-50 space-y-2"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <p className="text-xs font-bold">{copy.destinationCountryLabel}</p>
                <button
                  ref={mobileDeliveryCloseRef}
                  type="button"
                  onClick={() => setDeliveryPopoverMode(null)}
                  className="text-slate-400 hover:text-slate-700"
                  aria-label={copy.closeMobileDestinationAria}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <select
                aria-label={copy.mobileCountryAria}
                value={selectedCountry}
                onChange={(e) => {
                  onCountryChange(e.target.value as CountryCode | '');
                  setDeliveryPopoverMode(null);
                }}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded bg-white text-[#0f1111]"
              >
                <option value="">{copy.allAfrica}</option>
                {enabledCountries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.defaultCurrency})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </div>

      {/* Row 2: Secondary Department Navigation Bar (#232f3e) */}
      <nav
        aria-label={copy.departmentNavAria}
        className="bg-[#232f3e] border-b border-black/20 text-[11.5px]"
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 flex items-center justify-between gap-0.5 overflow-x-auto rmh-rail-scroll py-1.5">
          <button
            type="button"
            onClick={() => {
              setDeliveryPopoverMode(null);
              setMegaMenuOpen((v) => !v);
            }}
            aria-expanded={megaMenuOpen}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded font-bold whitespace-nowrap shrink-0 transition-colors ${
              megaMenuOpen ? 'bg-white text-[#131921]' : 'hover:outline hover:outline-1 hover:outline-white/70 text-white'
            }`}
          >
            <Menu className="w-4 h-4" />
            {copy.allDepartments}
          </button>

          {DEPARTMENT_LINKS.map((dept) => (
            <button
              key={dept.id}
              type="button"
              onClick={() => {
                setMegaMenuOpen(false);
                onSelectDepartmentLink({
                  category: dept.categorySlug,
                  q: dept.searchTerm,
                  dealsOnly: dept.dealsOnly,
                });
              }}
              className="px-1.5 py-1 rounded font-medium text-slate-100 hover:outline hover:outline-1 hover:outline-white/70 whitespace-nowrap shrink-0"
            >
              {copy[dept.labelKey]}
            </button>
          ))}

          <button
            type="button"
            onClick={() => {
              setMegaMenuOpen(false);
              onNavigate('imports');
            }}
            className={`px-1.5 py-1 rounded font-semibold whitespace-nowrap shrink-0 ${
              nav === 'imports'
                ? 'bg-[#febd69] text-[#131921]'
                : 'text-[#febd69] hover:outline hover:outline-1 hover:outline-[#febd69]'
            }`}
          >
            {copy.internationalImports}
          </button>

          <button
            type="button"
            onClick={() => {
              setMegaMenuOpen(false);
              onNavigate('compare');
            }}
            className={`px-1.5 py-1 rounded font-medium whitespace-nowrap shrink-0 ${
              nav === 'compare'
                ? 'bg-white text-[#131921]'
                : 'text-slate-100 hover:outline hover:outline-1 hover:outline-white/70'
            }`}
          >
            {copy.comparePrices}
          </button>

          <button
            type="button"
            onClick={() => {
              setMegaMenuOpen(false);
              onNavigate('trends');
            }}
            className={`px-1.5 py-1 rounded font-medium whitespace-nowrap shrink-0 ${
              nav === 'trends'
                ? 'bg-white text-[#131921]'
                : 'text-slate-100 hover:outline hover:outline-1 hover:outline-white/70'
            }`}
          >
            {copy.marketIntelligence}
          </button>

          <button
            type="button"
            onClick={() => {
              setMegaMenuOpen(false);
              onOpenWorkspace('vendor');
            }}
            className="px-1.5 py-1 rounded font-medium text-slate-100 hover:outline hover:outline-1 hover:outline-white/70 whitespace-nowrap shrink-0"
          >
            {copy.sellOnMarketHub}
          </button>
        </div>
      </nav>

      {/* Desktop Responsive Department Mega-Menu */}
      {megaMenuOpen ? (
        <div
          role="region"
          aria-label={copy.megaMenuAria}
          className="absolute left-0 right-0 top-full bg-white text-[#0f1111] shadow-2xl border-b border-slate-300 z-50"
        >
          <div className="max-w-[1440px] mx-auto px-5 py-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-xs">
            <div>
              <h3 className="text-sm font-bold text-[#0f1111] mb-2.5 border-b border-slate-200 pb-1.5">
                {copy.shopIndexedDepartments}
              </h3>
              <ul className="space-y-1.5">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMegaMenuOpen(false);
                      onSelectDepartmentLink({});
                    }}
                    className="font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
                  >
                    {copy.browseFullCatalog}
                  </button>
                </li>
                {categories.map((cat) => (
                  <li key={cat.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setMegaMenuOpen(false);
                        onSelectDepartmentLink({ category: cat.slug });
                      }}
                      className="text-slate-700 hover:text-[#c7511f] hover:underline"
                    >
                      {cat.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#0f1111] mb-2.5 border-b border-slate-200 pb-1.5">
                {copy.retailAisles}
              </h3>
              <ul className="space-y-1.5">
                {DEPARTMENT_LINKS.map((dept) => (
                  <li key={dept.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setMegaMenuOpen(false);
                        onSelectDepartmentLink({
                          category: dept.categorySlug,
                          q: dept.searchTerm,
                          dealsOnly: dept.dealsOnly,
                        });
                      }}
                      className="text-slate-700 hover:text-[#c7511f] hover:underline"
                    >
                      {copy[dept.labelKey]}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#0f1111] mb-2.5 border-b border-slate-200 pb-1.5">
                {copy.eastAfricanDelivery}
              </h3>
              <ul className="space-y-1.5">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMegaMenuOpen(false);
                      onNavigate('imports');
                    }}
                    className="font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
                  >
                    {copy.internationalImports}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMegaMenuOpen(false);
                      onNavigate('compare');
                    }}
                    className="text-slate-700 hover:text-[#c7511f] hover:underline"
                  >
                    {copy.comparePrices}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMegaMenuOpen(false);
                      onNavigate('stores');
                    }}
                    className="text-slate-700 hover:text-[#c7511f] hover:underline inline-flex items-center gap-1"
                  >
                    <StoreIcon className="w-3.5 h-3.5" />
                    {copy.verifiedStoresTitle}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMegaMenuOpen(false);
                      onNavigate('trends');
                    }}
                    className="text-slate-700 hover:text-[#c7511f] hover:underline"
                  >
                    {copy.marketIntelligence}
                  </button>
                </li>
              </ul>
            </div>

            <div className="bg-[#f7f8f8] border border-slate-200 rounded p-4 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#0f1111]">{copy.destinationAndPortals}</p>
                <p className="text-[11px] text-slate-600 mt-1">
                  <strong>{activeCountryName}</strong> ({selectedCurrency})
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {enabledCountries.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => onCountryChange(c.code)}
                      className={`px-2 py-1 text-[11px] rounded border ${
                        selectedCountry === c.code
                          ? 'bg-[#131921] text-white border-[#131921]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {c.code}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMegaMenuOpen(false);
                    onOpenWorkspace('vendor');
                  }}
                  className="text-xs font-semibold text-[#007185] hover:underline"
                >
                  {copy.vendorPortal}
                </button>
                <button
                  type="button"
                  onClick={() => setMegaMenuOpen(false)}
                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded bg-white hover:bg-slate-100"
                >
                  {copy.closeMenu}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mobile Slide-Over Department & Account Drawer */}
      {mobileDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={copy.mobileNavDrawerAria}
            className="relative w-80 max-w-[85vw] bg-white text-[#0f1111] h-full overflow-y-auto shadow-2xl flex flex-col"
          >
            <div className="bg-[#232f3e] text-white px-4 py-3.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  if (!user) onOpenAuth();
                  else onOpenWorkspace('customer');
                }}
                className="flex items-center gap-2 font-bold text-sm"
              >
                <User className="w-5 h-5 text-[#febd69]" />
                {user ? `${copy.helloPrefix} ${user.fullName || user.email}` : copy.helloSignIn}
              </button>
              <button
                ref={mobileDrawerCloseRef}
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label={copy.closeMobileMenuAria}
                className="p-1 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-5 text-sm">
              <div>
                <h3 className="font-bold text-[#0f1111] mb-2">{copy.shopByDepartment}</h3>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onSelectDepartmentLink({});
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 font-medium text-[#007185]"
                  >
                    {copy.allProducts}
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setMobileDrawerOpen(false);
                        onSelectDepartmentLink({ category: cat.slug });
                      }}
                      className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h3 className="font-bold text-[#0f1111] mb-2">{copy.programsAndIntel}</h3>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onNavigate('imports');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.internationalImports}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onNavigate('compare');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.comparePrices}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onNavigate('trends');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.marketIntelligence}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onNavigate('stores');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.verifiedStoresTitle}
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h3 className="font-bold text-[#0f1111] mb-2">{copy.portalsAndAccount}</h3>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenWorkspace('customer');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.ordersAndSaved}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenWorkspace('vendor');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.vendorPortal} ({copy.sellOnMarketHub})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenWorkspace('admin');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    {copy.adminConsole}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}

