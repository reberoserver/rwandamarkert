import { useEffect, useState } from 'react';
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
  const [deliveryPopoverOpen, setDeliveryPopoverOpen] = useState(false);
  const copy = getStorefrontCopy(language);

  const enabledCountries = countries.filter((c) => c.isEnabled);
  const activeCountryName = selectedCountry
    ? enabledCountries.find((c) => c.code === selectedCountry)?.name ?? selectedCountry
    : copy.allAfrica;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMegaMenuOpen(false);
        setMobileDrawerOpen(false);
        setDeliveryPopoverOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function handleSearchFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMegaMenuOpen(false);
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
    <header className="relative z-40 text-white select-none">
      {/* Row 1: Dark Navy Utility Header */}
      <div className="bg-[#131921] border-b border-white/10">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2 flex flex-wrap lg:flex-nowrap items-center gap-2.5 lg:gap-3">
          {/* Mobile Menu Button + MarketHub Brand */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open department menu"
              className="lg:hidden p-1.5 -ml-1 rounded hover:bg-white/10 text-white"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMegaMenuOpen(false);
                onNavigate('home');
              }}
              className="flex items-center gap-2 px-1.5 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70 text-left shrink-0"
            >
              <span className="w-7 h-7 rounded bg-[#febd69] text-[#131921] flex items-center justify-center font-display font-bold text-sm tracking-tight shrink-0">
                RM
              </span>
              <span className="font-display font-bold text-base sm:text-lg tracking-tight whitespace-nowrap text-white">
                Rwanda MarketHub
              </span>
            </button>
          </div>

          {/* Delivery Destination Selector (Desktop) */}
          <div className="relative hidden md:block shrink-0">
            <button
              type="button"
              onClick={() => setDeliveryPopoverOpen((v) => !v)}
              aria-expanded={deliveryPopoverOpen}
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

            {deliveryPopoverOpen ? (
              <div
                role="dialog"
                aria-label="Choose delivery destination and currency"
                className="absolute left-0 top-full mt-1.5 w-72 bg-white text-[#0f1111] rounded shadow-xl border border-slate-200 p-4 z-50 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <p className="text-xs font-bold text-[#0f1111]">Choose your destination country</p>
                  <button
                    type="button"
                    onClick={() => setDeliveryPopoverOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                    aria-label="Close delivery selector"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-slate-600">
                  Delivery estimates, seller availability, and default currency update automatically.
                </p>
                <div className="space-y-1.5">
                  <label htmlFor="header-country-select" className="block text-[11px] font-semibold text-slate-700">
                    Destination Market
                  </label>
                  <select
                    id="header-country-select"
                    value={selectedCountry}
                    onChange={(e) => {
                      onCountryChange(e.target.value as CountryCode | '');
                      setDeliveryPopoverOpen(false);
                    }}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded bg-white text-[#0f1111]"
                  >
                    <option value="">All Africa (Cross-Border View)</option>
                    {enabledCountries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.defaultCurrency})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="header-currency-select" className="block text-[11px] font-semibold text-slate-700">
                    Display Currency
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

          {/* Prominent Search Bar (Category Selector + Query Input + Amber Search Button) */}
          <form
            onSubmit={handleSearchFormSubmit}
            className="order-last lg:order-none w-full lg:flex-1 flex items-stretch h-10 rounded overflow-hidden bg-white focus-within:ring-2 focus-within:ring-[#f90]"
          >
            <select
              aria-label="Search department"
              value={searchDepartmentSlug}
              onChange={(e) => onSearchDepartmentChange(e.target.value)}
              className="hidden sm:block max-w-[155px] px-2.5 text-xs font-medium bg-[#e6e6e6] hover:bg-[#d5d9d9] text-[#0f1111] border-r border-slate-300 focus:outline-none truncate"
            >
              <option value="">All</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
              <option value="__imports__">International Imports</option>
            </select>

            <input
              type="search"
              aria-label="Search Rwanda MarketHub"
              value={searchQuery}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder={copy.searchPlaceholder}
              className="flex-1 px-3 text-sm text-[#0f1111] placeholder:text-slate-500 focus:outline-none min-w-0"
            />

            <button
              type="submit"
              aria-label="Search"
              className="px-4 bg-[#febd69] hover:bg-[#f3a847] text-[#131921] flex items-center justify-center transition-colors shrink-0"
            >
              <Search className="w-5 h-5" strokeWidth={2.25} />
            </button>
          </form>

          {/* Right Utility Controls: Language, Account, Orders & Saved, Compare, Cart */}
          <div className="ml-auto flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Language Selector */}
            <div className="hidden xl:flex items-center gap-1 px-1.5 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70">
              <Globe className="w-3.5 h-3.5 text-slate-300" />
              <select
                aria-label="Storefront language"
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
              className="px-2 py-1 rounded hover:outline hover:outline-1 hover:outline-white/70 text-left leading-tight shrink-0"
            >
              <span className="hidden sm:block text-[11px] text-slate-300 whitespace-nowrap truncate max-w-[120px]">
                {user ? `Hello, ${user.fullName?.split(' ')[0] || user.email}` : copy.helloSignIn}
              </span>
              <span className="flex items-center gap-1 text-xs font-bold text-white whitespace-nowrap">
                <User className="w-3.5 h-3.5 sm:hidden" />
                <span className="hidden sm:inline">{copy.accountAndLists}</span>
                <span className="sm:hidden">{user ? 'Account' : 'Sign in'}</span>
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
                {ordersCount} orders · {favoritesCount} saved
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
              aria-label={`Compare ${compareCount} selected products`}
              className="hidden md:flex items-center gap-1.5 px-2 py-1.5 rounded hover:outline hover:outline-1 hover:outline-white/70 text-xs font-bold whitespace-nowrap shrink-0 tabular-nums"
            >
              <Scale className="w-4 h-4 text-[#febd69]" />
              <span>{copy.compare}</span>
              <span className="text-[#febd69]">({compareCount})</span>
            </button>

            {/* Cart */}
            <button
              type="button"
              onClick={() => onOpenWorkspace('customer')}
              aria-label={`Shopping cart with ${cartCount} items`}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded hover:outline hover:outline-1 hover:outline-white/70 text-xs font-bold whitespace-nowrap shrink-0 tabular-nums"
            >
              <ShoppingCart className="w-5 h-5 text-[#febd69]" />
              <span className="text-[#febd69] text-sm">{cartCount}</span>
              <span className="hidden sm:inline">{copy.cart}</span>
            </button>
          </div>
        </div>

        {/* Mobile Compact Destination & Currency Strip */}
        <div className="md:hidden relative bg-[#1b2430] px-3 py-1.5 flex items-center justify-between gap-2 text-xs border-t border-white/10">
          <button
            type="button"
            onClick={() => setDeliveryPopoverOpen((v) => !v)}
            className="flex items-center gap-1.5 text-slate-200 truncate"
          >
            <MapPin className="w-3.5 h-3.5 text-[#febd69] shrink-0" />
            <span className="truncate">
              {copy.deliverTo} <strong className="text-white">{activeCountryName}</strong>
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Mobile currency selector"
              value={selectedCurrency}
              onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
              className="bg-[#232f3e] text-white text-[11px] font-semibold px-2 py-0.5 rounded border border-white/20"
            >
              {currencies.map((curr) => (
                <option key={curr.code} value={curr.code}>
                  {curr.code}
                </option>
              ))}
            </select>
            <select
              aria-label="Mobile language selector"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as StorefrontLanguage)}
              className="bg-[#232f3e] text-white text-[11px] font-semibold px-1.5 py-0.5 rounded border border-white/20"
            >
              <option value="en">EN</option>
              <option value="fr">FR</option>
              <option value="rw">RW</option>
            </select>
          </div>

          {deliveryPopoverOpen ? (
            <div
              role="dialog"
              aria-label="Mobile destination selector"
              className="absolute left-3 right-3 top-full mt-1 bg-white text-[#0f1111] rounded shadow-xl border border-slate-200 p-3 z-50 space-y-2"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <p className="text-xs font-bold">Choose destination country</p>
                <button
                  type="button"
                  onClick={() => setDeliveryPopoverOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                  aria-label="Close mobile destination selector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <select
                aria-label="Mobile country selector"
                value={selectedCountry}
                onChange={(e) => {
                  onCountryChange(e.target.value as CountryCode | '');
                  setDeliveryPopoverOpen(false);
                }}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded bg-white text-[#0f1111]"
              >
                <option value="">All Africa (Cross-Border View)</option>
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
        aria-label="Department and marketplace navigation"
        className="bg-[#232f3e] border-b border-black/20 text-[11.5px]"
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 flex items-center justify-between gap-0.5 overflow-x-auto rmh-rail-scroll py-1.5">
          <button
            type="button"
            onClick={() => setMegaMenuOpen((v) => !v)}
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
          aria-label="Shop by Department Mega-Menu"
          className="absolute left-0 right-0 top-full bg-white text-[#0f1111] shadow-2xl border-b border-slate-300 z-50"
        >
          <div className="max-w-[1440px] mx-auto px-5 py-6 grid grid-cols-1 md:grid-cols-4 gap-6 text-xs">
            <div>
              <h3 className="text-sm font-bold text-[#0f1111] mb-2.5 border-b border-slate-200 pb-1.5">
                Shop Indexed Departments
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
                    Browse Full Catalog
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
                Retail Aisles &amp; Categories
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
                East African Delivery &amp; Comparison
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
                    International Imports &amp; Landed Duty Calculator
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
                    Multi-Country Price Comparison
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
                    Verified Vendor Stores &amp; Connectors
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
                    East African Market Intelligence &amp; Reports
                  </button>
                </li>
              </ul>
            </div>

            <div className="bg-[#f7f8f8] border border-slate-200 rounded p-4 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#0f1111]">Destination &amp; Portals</p>
                <p className="text-[11px] text-slate-600 mt-1">
                  Active destination: <strong>{activeCountryName}</strong> ({selectedCurrency})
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
                  Vendor Portal
                </button>
                <button
                  type="button"
                  onClick={() => setMegaMenuOpen(false)}
                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded bg-white hover:bg-slate-100"
                >
                  Close Menu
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
            role="dialog"
            aria-label="Mobile navigation drawer"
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
                {user ? `Hello, ${user.fullName || user.email}` : 'Hello, Sign in'}
              </button>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close mobile menu"
                className="p-1 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-5 text-sm">
              <div>
                <h3 className="font-bold text-[#0f1111] mb-2">Shop by Department</h3>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onSelectDepartmentLink({});
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 font-medium text-[#007185]"
                  >
                    All Products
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
                <h3 className="font-bold text-[#0f1111] mb-2">Programs &amp; Intelligence</h3>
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
                    Verified Vendor Stores
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h3 className="font-bold text-[#0f1111] mb-2">Portals &amp; Account</h3>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenWorkspace('customer');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    Customer Dashboard &amp; Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenWorkspace('vendor');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    Vendor Dashboard ({copy.sellOnMarketHub})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenWorkspace('admin');
                    }}
                    className="w-full text-left py-2 px-2 rounded hover:bg-slate-100 text-slate-700"
                  >
                    Administrator Console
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
