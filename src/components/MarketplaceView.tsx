import { useState } from 'react';
import { Search, SlidersHorizontal, ArrowUpRight, Heart, Scale } from 'lucide-react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  FxProviderConfig,
  MarketplaceConnector,
  PriceAnalyticsSummary,
  Product,
  ProductListing,
  Store,
} from '../../shared/types.ts';
import {
  convertAmount,
  formatDateShort,
  formatListingTypeLabel,
  formatMoney,
  formatProvenance,
  getCountryName,
  safeExternalHref,
} from '../utils/format.ts';
import { ProductVisual } from './ProductVisual.tsx';

export interface CatalogItem {
  product: Product;
  listings: ProductListing[];
  analytics: PriceAnalyticsSummary;
}

interface MarketplaceViewProps {
  mode: 'explore' | 'compare' | 'stores';
  items: CatalogItem[];
  categories: Category[];
  stores: Store[];
  connectors: MarketplaceConnector[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  fxProviderConfig?: FxProviderConfig | null;
  selectedCurrency: CurrencyCode;
  selectedCountry: CountryCode | '';
  localOnly: boolean;
  searchQuery: string;
  selectedCategory: string;
  selectedBrand: string;
  selectedCondition: string;
  selectedAvailability: string;
  sortBy: string;
  minPrice: string;
  maxPrice: string;
  favoriteIds: string[];
  compareIds: string[];
  loading: boolean;
  onLocalOnlyChange: (val: boolean) => void;
  onSearchChange: (q: string) => void;
  onCategoryChange: (slug: string) => void;
  onBrandChange: (brand: string) => void;
  onConditionChange: (cond: string) => void;
  onAvailabilityChange: (avail: string) => void;
  onSortChange: (sort: string) => void;
  onMinPriceChange: (val: string) => void;
  onMaxPriceChange: (val: string) => void;
  onResetFilters: () => void;
  onSelectProduct: (productId: string) => void;
  onToggleFavorite: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

export function MarketplaceView({
  mode,
  items,
  categories,
  stores,
  connectors,
  countries,
  currencies,
  deliveryDestinations,
  fxProviderConfig,
  selectedCurrency,
  selectedCountry,
  localOnly,
  searchQuery,
  selectedCategory,
  selectedBrand,
  selectedCondition,
  selectedAvailability,
  sortBy,
  minPrice,
  maxPrice,
  favoriteIds,
  compareIds,
  loading,
  onLocalOnlyChange,
  onSearchChange,
  onCategoryChange,
  onBrandChange,
  onConditionChange,
  onAvailabilityChange,
  onSortChange,
  onMinPriceChange,
  onMaxPriceChange,
  onResetFilters,
  onSelectProduct,
  onToggleFavorite,
  onToggleCompare,
}: MarketplaceViewProps) {
  const [showFilters, setShowFilters] = useState(false);

  const uniqueBrands = Array.from(new Set(items.map((i) => i.product.brand))).sort();
  const totalListingsCount = items.reduce((acc, i) => acc + i.listings.length, 0);
  const activeConnectorCount = connectors.filter((c) => c.status === 'active').length;
  const activeCountryObj = selectedCountry
    ? countries.find((c) => c.code === selectedCountry)
    : undefined;
  const activeCountryName = getCountryName(selectedCountry, countries);
  const activeZones = selectedCountry
    ? deliveryDestinations.filter((d) => d.countryCode === selectedCountry && d.isActive)
    : deliveryDestinations.filter((d) => d.isActive);

  const storesForMarket = selectedCountry
    ? stores.filter(
        (s) =>
          s.countryCode === selectedCountry ||
          s.deliveryDestinations.some(
            (dest) =>
              activeZones.some((z) => z.cityOrZone.toLowerCase().includes(dest.toLowerCase())) ||
              dest.toLowerCase().includes(activeCountryName.toLowerCase()),
          ),
      )
    : stores;

  if (mode === 'stores') {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Verified Stores & Marketplace Connectors — {activeCountryName}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Every source on Rwanda MarketHub states its country origin, supported shipping destinations, and connector health transparently. Unavailable external marketplaces are never simulated with fabricated products.
          </p>
        </div>

        <section>
          <h2 className="text-lg font-semibold text-slate-900 mb-4">
            Registered Stores {selectedCountry ? `Serving ${activeCountryName}` : 'Across East & Central Africa'} ({storesForMarket.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {storesForMarket.map((store) => (
              <div key={store.id} className="border border-slate-200 bg-white rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-emerald-700 font-medium">
                    {store.locationLabel} · {store.countryCode}
                    {store.deliveryDestinations.length > 1 ? ' · Cross-Border Delivery' : ' · Local Fulfillment'}
                  </p>
                  <h3 className="text-base font-semibold text-slate-900 mt-1">{store.name}</h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{store.description}</p>
                  {store.deliveryDestinations.length > 0 ? (
                    <p className="text-xs text-slate-500 mt-2">
                      Delivers to: {store.deliveryDestinations.join(', ')}
                    </p>
                  ) : null}
                </div>
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Origin: {getCountryName(store.countryCode, countries)}</span>
                  <a
                    href={safeExternalHref(store.websiteUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Visit Storefront
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-900 mb-4">Regional Marketplace Source Registry</h2>
          <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Marketplace Source</th>
                    <th className="py-3 px-4">Country</th>
                    <th className="py-3 px-4">Integration Mode</th>
                    <th className="py-3 px-4">Operational Status</th>
                    <th className="py-3 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {connectors.map((con) => (
                    <tr key={con.id}>
                      <td className="py-3.5 px-4 font-medium text-slate-900">{con.name}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {getCountryName(con.countryCode, countries)} ({con.countryCode})
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">{con.accessMode.replace(/_/g, ' ')}</td>
                      <td className="py-3.5 px-4 text-xs font-medium">
                        <span
                          className={
                            con.status === 'active'
                              ? 'text-emerald-700'
                              : con.status === 'unavailable'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }
                        >
                          {con.status === 'active' ? 'Active' : con.status === 'unavailable' ? 'Unavailable' : con.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 max-w-md">{con.statusNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Hero Split Showcase (Explore landing) */}
      {mode === 'explore' ? (
        <section className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wide text-emerald-700">
                  {selectedCountry
                    ? `${activeCountryName} (${selectedCountry}) · Regional Price Intelligence`
                    : 'East & Central Africa Market Intelligence'}
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight text-balance">
                  Every Marketplace. One Search.
                </h1>
                <p className="text-base text-slate-600 max-w-xl leading-relaxed">
                  Compare local and cross-border seller prices for {activeCountryName} across Rwanda, Kenya, Uganda, Tanzania, Burundi, and DRC with transparent FX conversion and landed cost estimates.
                </p>
              </div>

              <form
                onSubmit={(e) => e.preventDefault()}
                className="flex flex-col sm:flex-row gap-2.5 max-w-xl"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    aria-label="Search products across marketplaces"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Search Samsung S24, MacBook M3, Starlink, Coffee..."
                    className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  {showFilters ? 'Hide Filters' : 'Filter Catalog'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-5 min-h-[240px] bg-slate-100">
              <img
                src="/src/assets/images/hero_kigali_commerce_1797525952109.jpg"
                alt="Modern Kigali retail showroom and e-commerce fulfillment studio"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {/* 4-column observed index strip below hero */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Products in {activeCountryName}</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{items.length}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Available Seller Offers</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{totalListingsCount}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Active Sources</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{activeConnectorCount}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">Display Currency</p>
              <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">{selectedCurrency}</p>
            </div>
          </div>
        </section>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Compare Prices Across Sellers — {activeCountryName}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Click any product to inspect local vs cross-border quotes, original currencies, and delivery estimates for {activeCountryName}.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Filter comparison catalog"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search products..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            />
          </div>
        </div>
      )}

      {/* Active Market Context & Seller Scope Bar */}
      <div className="border border-slate-200 bg-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600 tabular-nums">
          {activeCountryObj ? (
            <>
              <strong className="text-slate-900">{activeCountryObj.name}</strong> · Default{' '}
              {activeCountryObj.defaultCurrency}
              {activeCountryObj.taxConfig
                ? ` · ${activeCountryObj.taxConfig.taxLabel} (VAT ${activeCountryObj.taxConfig.vatRatePercent}%, Duty ${activeCountryObj.taxConfig.importDutyPercent}%)`
                : ''}{' '}
              · {activeZones.length} Delivery Zones
            </>
          ) : (
            <>
              <strong className="text-slate-900">All Africa</strong> ·{' '}
              {countries.filter((c) => c.isEnabled).length} Active Markets · {activeZones.length} Delivery Zones
            </>
          )}
          {' · '}FX: {fxProviderConfig?.providerName ?? 'ExchangeRate-API'} (
          {fxProviderConfig?.lastSyncAt ? `Synced ${formatDateShort(fxProviderConfig.lastSyncAt)}` : 'Indicative DB rates'})
        </p>

        {selectedCountry ? (
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onLocalOnlyChange(false)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                !localOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Shipping to {selectedCountry}
            </button>
            <button
              type="button"
              onClick={() => onLocalOnlyChange(true)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                localOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Local Sellers Only
            </button>
          </div>
        ) : null}
      </div>

      {/* Category Segmented Controls & Sort */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onCategoryChange('')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                selectedCategory === '' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange(cat.slug)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selectedCategory === cat.slug
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="catalog-sort" className="text-xs font-medium text-slate-500">
              Sort
            </label>
            <select
              id="catalog-sort"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="popular">Most Searched</option>
              <option value="lowest_price">Lowest Price</option>
              <option value="highest_price">Highest Price</option>
              <option value="newest">Newest Listings</option>
            </select>
          </div>
        </div>

        {/* Expandable Faceted Filter Bar */}
        {showFilters ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 p-4 border border-slate-200 bg-white rounded-xl">
            <div>
              <label htmlFor="filter-brand" className="block text-xs font-medium text-slate-600 mb-1">Brand</label>
              <select
                id="filter-brand"
                value={selectedBrand}
                onChange={(e) => onBrandChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Brands</option>
                {uniqueBrands.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="filter-cond" className="block text-xs font-medium text-slate-600 mb-1">Condition</label>
              <select
                id="filter-cond"
                value={selectedCondition}
                onChange={(e) => onConditionChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Any Condition</option>
                <option value="new">New</option>
                <option value="refurbished">Refurbished</option>
                <option value="used">Used</option>
              </select>
            </div>
            <div>
              <label htmlFor="filter-avail" className="block text-xs font-medium text-slate-600 mb-1">Availability</label>
              <select
                id="filter-avail"
                value={selectedAvailability}
                onChange={(e) => onAvailabilityChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Availability</option>
                <option value="in_stock">In Stock</option>
                <option value="low_stock">Low Stock</option>
              </select>
            </div>
            <div>
              <label htmlFor="filter-min" className="block text-xs font-medium text-slate-600 mb-1">
                Min ({selectedCurrency})
              </label>
              <input
                id="filter-min"
                type="number"
                value={minPrice}
                onChange={(e) => onMinPriceChange(e.target.value)}
                placeholder="0"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="filter-max" className="block text-xs font-medium text-slate-600 mb-1">
                Max ({selectedCurrency})
              </label>
              <input
                id="filter-max"
                type="number"
                value={maxPrice}
                onChange={(e) => onMaxPriceChange(e.target.value)}
                placeholder="Any"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={onResetFilters}
                className="w-full py-1.5 px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Reset Filters
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-96 bg-slate-200/70 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">
            No matching products found{selectedCountry ? ` in ${selectedCountry}` : ''}
          </p>
          <p className="text-sm text-slate-600">
            Try clearing active price, condition, or category filters to inspect the full indexed catalog.
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            Clear All Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map(({ product, listings, analytics }) => {
            const cheapestListing =
              listings.find((l) => l.id === analytics.cheapestListingId) ??
              [...listings].sort(
                (a, b) =>
                  convertAmount(a.currentPrice, a.currencyCode, selectedCurrency, currencies) -
                  convertAmount(b.currentPrice, b.currencyCode, selectedCurrency, currencies),
              )[0];
            const isFav = favoriteIds.includes(product.id);
            const isCmp = compareIds.includes(product.id);
            const localCount = analytics.localOfferCount ?? 0;
            const hasDemoListing = listings.some((l) => l.dataProvenance === 'demo_catalog');
            const allDemoListings = listings.length > 0 && listings.every((l) => l.dataProvenance === 'demo_catalog');

            return (
              <article
                key={product.id}
                className="border border-slate-200 bg-white rounded-xl overflow-hidden flex flex-col justify-between hover:-translate-y-0.5 hover:shadow-md transition-all duration-150"
              >
                <div>
                  <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                    <ProductVisual
                      src={product.images[0]}
                      alt={product.name}
                      brand={product.brand}
                      modelCode={product.modelCode}
                      className="w-full h-full"
                    />
                    {hasDemoListing ? (
                      <span
                        title={
                          allDemoListings
                            ? 'Demonstration catalog listing — not scraped from live third-party marketplaces.'
                            : 'Includes demonstration catalog offers alongside verified listings.'
                        }
                        className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-mono font-bold tracking-wider uppercase bg-amber-100 text-amber-900 border border-amber-300 rounded"
                      >
                        {allDemoListings ? 'DEMO' : 'Includes DEMO'}
                      </span>
                    ) : null}
                  </div>

                  <div className="p-5 space-y-2.5">
                    <p className="text-xs text-slate-500">
                      {product.brand} · {listings.length} {listings.length === 1 ? 'Offer' : 'Offers'}
                      {selectedCountry ? ` · ${localCount} Local` : ''}
                      {cheapestListing ? ` · ${formatListingTypeLabel(cheapestListing.listingType)}` : ''}
                    </p>
                    <h2 className="text-base font-semibold text-slate-900 leading-snug">
                      {product.name}
                    </h2>
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {product.description}
                    </p>
                  </div>
                </div>

                <div className="px-5 pb-5 pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-slate-500 block">
                        From ({selectedCurrency} indicative)
                      </span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">
                        {analytics.cheapestPrice !== null
                          ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                          : 'Unavailable'}
                      </span>
                      {cheapestListing && cheapestListing.currencyCode !== selectedCurrency ? (
                        <span className="text-[11px] font-mono text-slate-500 block tabular-nums">
                          Orig: {formatMoney(cheapestListing.currentPrice, cheapestListing.currencyCode, currencies)} ({cheapestListing.sellerCountryCode || cheapestListing.countryCode})
                        </span>
                      ) : cheapestListing ? (
                        <span className="text-[11px] text-slate-500 block">
                          {cheapestListing.sellerLocation}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-right">
                      {analytics.averagePrice !== null && listings.length > 1 ? (
                        <>
                          <span className="text-[11px] text-slate-500 block">Market Avg</span>
                          <span className="text-xs font-medium text-slate-600 tabular-nums">
                            {formatMoney(analytics.averagePrice, selectedCurrency, currencies)}
                          </span>
                        </>
                      ) : cheapestListing ? (
                        <span className="text-[11px] text-emerald-700 font-medium block">
                          {cheapestListing.deliveryDestinations?.[0] || formatProvenance(cheapestListing.dataProvenance)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product.id)}
                      className="flex-1 py-2 px-3 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Compare Sellers
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(product.id)}
                      aria-label={`Save ${product.name} to favorites`}
                      className={`p-2 rounded-lg border transition-colors ${
                        isFav
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isFav ? 'fill-emerald-700' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleCompare(product.id)}
                      aria-label={`Add ${product.name} to comparison list`}
                      className={`p-2 rounded-lg border transition-colors ${
                        isCmp
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Scale className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
