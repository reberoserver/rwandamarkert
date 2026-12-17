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
import { getStorefrontCopy, getViewsCopy, type StorefrontLanguage } from '../utils/i18n.ts';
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
  language?: StorefrontLanguage;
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
  language = 'en',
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
  const copy = getStorefrontCopy(language);
  const vc = getViewsCopy(language);

  const uniqueBrands = Array.from(new Set(items.map((i) => i.product.brand))).sort();
  const totalListingsCount = items.reduce((acc, i) => acc + i.listings.length, 0);
  const activeConnectorCount = connectors.filter((c) => c.status === 'active').length;
  const activeCountryObj = selectedCountry
    ? countries.find((c) => c.code === selectedCountry)
    : undefined;
  const activeCountryName = getCountryName(selectedCountry, countries, language);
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
            {vc.verifiedStoresConnectorsTitle} — {activeCountryName}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            {vc.verifiedStoresConnectorsDesc}
          </p>
        </div>

        <section>
          <h2 className="text-lg font-semibold text-slate-900 mb-4">
            {vc.registeredStoresHeading}{' '}
            {selectedCountry ? `${vc.servingPrefix} ${activeCountryName}` : vc.acrossEastCentralAfrica} ({storesForMarket.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {storesForMarket.map((store) => (
              <div key={store.id} className="border border-slate-200 bg-white rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-emerald-700 font-medium">
                    {store.locationLabel} · {store.countryCode}
                    {store.deliveryDestinations.length > 1 ? ` · ${vc.crossBorderDeliveryTag}` : ` · ${vc.localFulfillmentTag}`}
                  </p>
                  <h3 className="text-base font-semibold text-slate-900 mt-1">{store.name}</h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{store.description}</p>
                  {store.deliveryDestinations.length > 0 ? (
                    <p className="text-xs text-slate-500 mt-2">
                      {vc.deliversToLabel} {store.deliveryDestinations.join(', ')}
                    </p>
                  ) : null}
                </div>
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    {vc.originLabel} {getCountryName(store.countryCode, countries, language)}
                  </span>
                  <a
                    href={safeExternalHref(store.websiteUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    {vc.visitStorefrontLink}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-slate-900 mb-4">{vc.regionalSourceRegistryTitle}</h2>
          <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{vc.marketplaceSourceCol}</th>
                    <th className="py-3 px-4">{vc.countryCol}</th>
                    <th className="py-3 px-4">{vc.integrationModeCol}</th>
                    <th className="py-3 px-4">{vc.operationalStatusCol}</th>
                    <th className="py-3 px-4">{vc.detailsCol}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {connectors.map((con) => (
                    <tr key={con.id}>
                      <td className="py-3.5 px-4 font-medium text-slate-900">{con.name}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {getCountryName(con.countryCode, countries, language)} ({con.countryCode})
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
                          {con.status === 'active'
                            ? vc.statusActive
                            : con.status === 'unavailable'
                              ? vc.statusUnavailable
                              : con.status}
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
                    ? `${activeCountryName} (${selectedCountry}) · ${vc.regionalPriceIntelligenceTag}`
                    : vc.eastCentralAfricaIntelTag}
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight text-balance">
                  {vc.everyMarketplaceOneSearch}
                </h1>
                <p className="text-base text-slate-600 max-w-xl leading-relaxed">
                  {vc.marketplaceExploreSubtitlePrefix} {activeCountryName} {vc.marketplaceExploreSubtitleSuffix}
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
                    aria-label={vc.searchProductsAcrossAria}
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder={vc.searchPlaceholderShort}
                    className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  {showFilters ? vc.hideFiltersBtn : vc.filterCatalogBtn}
                </button>
              </form>
            </div>

            <div className="lg:col-span-5 min-h-[240px] bg-slate-100">
              <img
                src="/src/assets/images/hero_kigali_commerce_1797525952109.jpg"
                alt={copy.hero1ImageAlt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {/* 4-column observed index strip below hero */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.productsInPrefix} {activeCountryName}</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{items.length}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.availableSellerOffersLabel}</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{totalListingsCount}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.activeSourcesLabel}</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{activeConnectorCount}</p>
            </div>
            <div className="border border-slate-200 bg-white rounded-xl p-4">
              <p className="text-xs text-slate-500">{vc.displayCurrencyLabel}</p>
              <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">{selectedCurrency}</p>
            </div>
          </div>
        </section>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {vc.compareSellersHeading} — {activeCountryName}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {vc.compareSellersPageDesc} {activeCountryName}.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label={vc.filterCatalogAria}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={vc.searchShortPlaceholder}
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
              <strong className="text-slate-900">{activeCountryName}</strong> · {vc.defaultLabel}{' '}
              {activeCountryObj.defaultCurrency}
              {activeCountryObj.taxConfig
                ? ` · ${activeCountryObj.taxConfig.taxLabel} (${vc.vatLabel} ${activeCountryObj.taxConfig.vatRatePercent}%, ${vc.dutyLabel} ${activeCountryObj.taxConfig.importDutyPercent}%)`
                : ''}{' '}
              · {activeZones.length} {vc.deliveryZonesLabel}
            </>
          ) : (
            <>
              <strong className="text-slate-900">{copy.allAfrica}</strong> ·{' '}
              {countries.filter((c) => c.isEnabled).length} {vc.activeMarketsLabel} · {activeZones.length} {vc.deliveryZonesLabel}
            </>
          )}
          {' · '}FX: {fxProviderConfig?.providerName ?? 'ExchangeRate-API'} (
          {fxProviderConfig?.lastSyncAt ? `${vc.syncedLabel} ${formatDateShort(fxProviderConfig.lastSyncAt, language)}` : vc.indicativeDbRates})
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
              {vc.allShippingToPrefix} {selectedCountry}
            </button>
            <button
              type="button"
              onClick={() => onLocalOnlyChange(true)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                localOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {vc.localSellersOnlyBtn}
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
              {vc.allCategoriesOpt}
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
              {vc.sortShortLabel}
            </label>
            <select
              id="catalog-sort"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="popular">{vc.mostSearchedOpt}</option>
              <option value="lowest_price">{vc.lowestPriceOpt}</option>
              <option value="highest_price">{vc.highestPriceOpt}</option>
              <option value="newest">{vc.newestListingsOpt}</option>
            </select>
          </div>
        </div>

        {/* Expandable Faceted Filter Bar */}
        {showFilters ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 p-4 border border-slate-200 bg-white rounded-xl">
            <div>
              <label htmlFor="filter-brand" className="block text-xs font-medium text-slate-600 mb-1">{vc.brandLabel}</label>
              <select
                id="filter-brand"
                value={selectedBrand}
                onChange={(e) => onBrandChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">{vc.allBrandsOpt}</option>
                {uniqueBrands.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="filter-cond" className="block text-xs font-medium text-slate-600 mb-1">{vc.conditionLabel}</label>
              <select
                id="filter-cond"
                value={selectedCondition}
                onChange={(e) => onConditionChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">{vc.anyConditionOpt}</option>
                <option value="new">{vc.newOpt}</option>
                <option value="refurbished">{vc.refurbishedOpt}</option>
                <option value="used">{vc.usedOpt}</option>
              </select>
            </div>
            <div>
              <label htmlFor="filter-avail" className="block text-xs font-medium text-slate-600 mb-1">{vc.availabilityLabel}</label>
              <select
                id="filter-avail"
                value={selectedAvailability}
                onChange={(e) => onAvailabilityChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">{vc.allAvailabilityOpt}</option>
                <option value="in_stock">{vc.inStockOpt}</option>
                <option value="low_stock">{vc.lowStockOpt}</option>
              </select>
            </div>
            <div>
              <label htmlFor="filter-min" className="block text-xs font-medium text-slate-600 mb-1">
                {copy.minLabel} ({selectedCurrency})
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
                {copy.maxLabel} ({selectedCurrency})
              </label>
              <input
                id="filter-max"
                type="number"
                value={maxPrice}
                onChange={(e) => onMaxPriceChange(e.target.value)}
                placeholder={copy.maxLabel}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={onResetFilters}
                className="w-full py-1.5 px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {vc.resetFiltersBtn}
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
            {vc.noMatchingProductsFound}{selectedCountry ? ` ${vc.inCountryPrefix} ${activeCountryName}` : ''}
          </p>
          <p className="text-sm text-slate-600">
            {vc.clearFiltersPrompt}
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            {vc.clearAllFiltersBtn}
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
                        title={allDemoListings ? vc.demoTooltipAll : vc.demoTooltipPartial}
                        className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-mono font-bold tracking-wider uppercase bg-amber-100 text-amber-900 border border-amber-300 rounded"
                      >
                        {allDemoListings ? 'DEMO' : vc.includesDemoBadge}
                      </span>
                    ) : null}
                  </div>

                  <div className="p-5 space-y-2.5">
                    <p className="text-xs text-slate-500">
                      {product.brand} · {listings.length} {listings.length === 1 ? vc.offerSingular : vc.offerPlural}
                      {selectedCountry ? ` · ${localCount} ${vc.localShortTag}` : ''}
                      {cheapestListing ? ` · ${formatListingTypeLabel(cheapestListing.listingType, language)}` : ''}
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
                        {vc.fromLabel} ({selectedCurrency} {vc.indicativeLabel})
                      </span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">
                        {analytics.cheapestPrice !== null
                          ? formatMoney(analytics.cheapestPrice, selectedCurrency, currencies)
                          : copy.unavailableLabel}
                      </span>
                      {cheapestListing && cheapestListing.currencyCode !== selectedCurrency ? (
                        <span className="text-[11px] font-mono text-slate-500 block tabular-nums">
                          {vc.origShortLabel} {formatMoney(cheapestListing.currentPrice, cheapestListing.currencyCode, currencies)} ({cheapestListing.sellerCountryCode || cheapestListing.countryCode})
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
                          <span className="text-[11px] text-slate-500 block">{vc.marketAvgLabel}</span>
                          <span className="text-xs font-medium text-slate-600 tabular-nums">
                            {formatMoney(analytics.averagePrice, selectedCurrency, currencies)}
                          </span>
                        </>
                      ) : cheapestListing ? (
                        <span className="text-[11px] text-emerald-700 font-medium block">
                          {cheapestListing.deliveryDestinations?.[0] || formatProvenance(cheapestListing.dataProvenance, language)}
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
                      {vc.compareSellersBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(product.id)}
                      aria-label={`${vc.saveToFavoritesAriaPrefix} ${product.name}`}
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
                      aria-label={`${vc.addToComparisonAriaPrefix} ${product.name}`}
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
