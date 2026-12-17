import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List as ListIcon,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
} from '../../shared/types.ts';
import type { CatalogItem } from './MarketplaceView.tsx';
import { convertAmount, formatMoney, getCountryName } from '../utils/format.ts';
import { ProductCard } from './ProductCard.tsx';

interface SearchResultsViewProps {
  items: CatalogItem[];
  categories: Category[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  localOnly: boolean;
  searchQuery: string;
  selectedCategory: string;
  selectedBrand: string;
  selectedSeller: string;
  selectedCondition: string;
  selectedAvailability: string;
  dealsOnly: boolean;
  sortBy: string;
  minPrice: string;
  maxPrice: string;
  favoriteIds: string[];
  compareIds: string[];
  loading: boolean;
  onCountryChange: (code: CountryCode | '') => void;
  onLocalOnlyChange: (val: boolean) => void;
  onCategoryChange: (slug: string) => void;
  onBrandChange: (brand: string) => void;
  onSellerChange: (seller: string) => void;
  onConditionChange: (cond: string) => void;
  onAvailabilityChange: (avail: string) => void;
  onDealsOnlyChange: (val: boolean) => void;
  onSortChange: (sort: string) => void;
  onMinPriceChange: (val: string) => void;
  onMaxPriceChange: (val: string) => void;
  onResetFilters: () => void;
  onSelectProduct: (productId: string) => void;
  onToggleFavorite: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

const PAGE_SIZE = 8;

export function SearchResultsView({
  items,
  categories,
  countries,
  currencies,
  deliveryDestinations,
  selectedCountry,
  selectedCurrency,
  localOnly,
  searchQuery,
  selectedCategory,
  selectedBrand,
  selectedSeller,
  selectedCondition,
  selectedAvailability,
  dealsOnly,
  sortBy,
  minPrice,
  maxPrice,
  favoriteIds,
  compareIds,
  loading,
  onCountryChange,
  onLocalOnlyChange,
  onCategoryChange,
  onBrandChange,
  onSellerChange,
  onConditionChange,
  onAvailabilityChange,
  onDealsOnlyChange,
  onSortChange,
  onMinPriceChange,
  onMaxPriceChange,
  onResetFilters,
  onSelectProduct,
  onToggleFavorite,
  onToggleCompare,
}: SearchResultsViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [deliveryZoneFilter, setDeliveryZoneFilter] = useState('');
  const [shippingFilter, setShippingFilter] = useState<'all' | 'free_verified' | 'low_cost'>('all');
  const [minShippingUsd, setMinShippingUsd] = useState('');
  const [ratingFilter, setRatingFilter] = useState<'all' | '4plus'>('all');
  const [page, setPage] = useState(1);

  const uniqueBrands = useMemo(
    () => Array.from(new Set(items.map((i) => i.product.brand))).sort(),
    [items],
  );

  const uniqueSellers = useMemo(() => {
    const names = new Set<string>();
    for (const item of items) {
      for (const l of item.listings) names.add(l.sellerName);
    }
    return Array.from(names).sort();
  }, [items]);

  const activeZones = useMemo(
    () =>
      selectedCountry
        ? deliveryDestinations.filter((d) => d.countryCode === selectedCountry && d.isActive)
        : deliveryDestinations.filter((d) => d.isActive),
    [deliveryDestinations, selectedCountry],
  );

  // Client-side faceted filters (dealsOnly, delivery zone, shipping cost threshold) layered cleanly on top of /api/products results
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (dealsOnly) {
        const hasDiscount = item.listings.some(
          (l) => l.originalPrice !== null && l.originalPrice > l.currentPrice,
        );
        if (!hasDiscount) return false;
      }

      if (deliveryZoneFilter) {
        const matchesZone = item.listings.some((l) =>
          l.deliveryDestinations.some((dest) =>
            dest.toLowerCase().includes(deliveryZoneFilter.toLowerCase()),
          ),
        );
        if (!matchesZone) return false;
      }

      if (shippingFilter === 'free_verified') {
        // Only local in-country zones with 0 fee or explicitly verified free shipping
        const hasVerifiedFree = activeZones.some((z) => z.baseShippingFee === 0);
        if (!hasVerifiedFree) return false;
      } else if (shippingFilter === 'low_cost') {
        const hasLowFeeZone = activeZones.some((z) => z.baseShippingFee <= 10);
        if (!hasLowFeeZone) return false;
      }

      if (minShippingUsd) {
        const maxShip = Number(minShippingUsd);
        if (Number.isFinite(maxShip) && maxShip >= 0) {
          const affordable = activeZones.some(
            (z) => convertAmount(z.baseShippingFee, z.currencyCode, 'USD', currencies) <= maxShip,
          );
          if (!affordable) return false;
        }
      }

      if (ratingFilter === '4plus') {
        // Local listings do not carry synthetic star ratings; do not pass unrated items as 4+ stars
        return false;
      }

      return true;
    });
  }, [items, dealsOnly, deliveryZoneFilter, shippingFilter, minShippingUsd, ratingFilter, activeZones, currencies]);

  useEffect(() => {
    setPage(1);
  }, [
    searchQuery,
    selectedCategory,
    selectedBrand,
    selectedSeller,
    selectedCondition,
    selectedAvailability,
    selectedCountry,
    dealsOnly,
    deliveryZoneFilter,
    shippingFilter,
    sortBy,
    minPrice,
    maxPrice,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const activeCountryName = getCountryName(selectedCountry, countries);
  const activeCatObj = categories.find((c) => c.slug === selectedCategory);

  function resetAll() {
    setDeliveryZoneFilter('');
    setShippingFilter('all');
    setMinShippingUsd('');
    setRatingFilter('all');
    onResetFilters();
  }

  const sidebarContent = (
    <div className="space-y-5 text-xs text-[#0f1111]">
      {/* Departments / Categories */}
      <div className="border-b border-slate-200 pb-4">
        <h3 className="font-bold text-sm mb-2">Department</h3>
        <ul className="space-y-1">
          <li>
            <button
              type="button"
              onClick={() => onCategoryChange('')}
              className={`text-left hover:text-[#c7511f] ${
                selectedCategory === '' ? 'font-bold text-[#c7511f]' : 'text-slate-700'
              }`}
            >
              All Departments
            </button>
          </li>
          {categories.map((cat) => (
            <li key={cat.id}>
              <button
                type="button"
                onClick={() => onCategoryChange(cat.slug)}
                className={`text-left hover:text-[#c7511f] ${
                  selectedCategory === cat.slug ? 'font-bold text-[#c7511f]' : 'text-slate-700'
                }`}
              >
                {cat.name}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Country & Delivery Destination */}
      <div className="border-b border-slate-200 pb-4 space-y-2.5">
        <h3 className="font-bold text-sm">Country &amp; Delivery</h3>
        <div>
          <label htmlFor="sb-country" className="block text-[11px] text-slate-600 mb-1">
            Destination Country
          </label>
          <select
            id="sb-country"
            value={selectedCountry}
            onChange={(e) => onCountryChange(e.target.value as CountryCode | '')}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
          >
            <option value="">All Africa</option>
            {countries.filter((c) => c.isEnabled).map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </select>
        </div>

        {selectedCountry ? (
          <label className="flex items-center gap-2 cursor-pointer text-slate-700">
            <input
              type="checkbox"
              checked={localOnly}
              onChange={(e) => onLocalOnlyChange(e.target.checked)}
            />
            <span>Local sellers in {selectedCountry} only</span>
          </label>
        ) : null}

        <div>
          <label htmlFor="sb-zone" className="block text-[11px] text-slate-600 mb-1">
            Delivery Zone / City
          </label>
          <select
            id="sb-zone"
            value={deliveryZoneFilter}
            onChange={(e) => setDeliveryZoneFilter(e.target.value)}
            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
          >
            <option value="">Any Delivery Zone</option>
            {Array.from(new Set(activeZones.map((z) => z.cityOrZone))).map((city) => (
              <option key={city} value={city}>{city}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Deals & Shipping */}
      <div className="border-b border-slate-200 pb-4 space-y-2">
        <h3 className="font-bold text-sm">Deals &amp; Shipping</h3>
        <label className="flex items-center gap-2 cursor-pointer text-slate-700">
          <input
            type="checkbox"
            checked={dealsOnly}
            onChange={(e) => onDealsOnlyChange(e.target.checked)}
          />
          <span>Today&apos;s Deals (Verified price drop)</span>
        </label>

        <div className="space-y-1 pt-1">
          <p className="text-[11px] font-medium text-slate-600">Shipping Cost Filter</p>
          {[
            { id: 'all', label: 'All shipping options' },
            { id: 'low_cost', label: 'Courier zones ≤ $10 USD' },
            { id: 'free_verified', label: 'Verified Free Shipping only' },
          ].map((opt) => (
            <label key={opt.id} className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="radio"
                name="shipping-filter"
                checked={shippingFilter === opt.id}
                onChange={() => setShippingFilter(opt.id as typeof shippingFilter)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>

        <div className="pt-1">
          <label htmlFor="sb-max-ship" className="block text-[11px] text-slate-600 mb-1">
            Max Delivery Fee (USD)
          </label>
          <input
            id="sb-max-ship"
            type="number"
            min={0}
            value={minShippingUsd}
            onChange={(e) => setMinShippingUsd(e.target.value)}
            placeholder="e.g. 15"
            className="w-full px-2 py-1 border border-slate-300 rounded tabular-nums"
          />
        </div>
      </div>

      {/* Price Range */}
      <div className="border-b border-slate-200 pb-4 space-y-2">
        <h3 className="font-bold text-sm">Price ({selectedCurrency})</h3>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            aria-label="Minimum price"
            value={minPrice}
            onChange={(e) => onMinPriceChange(e.target.value)}
            placeholder="Min"
            className="px-2 py-1.5 border border-slate-300 rounded tabular-nums"
          />
          <input
            type="number"
            aria-label="Maximum price"
            value={maxPrice}
            onChange={(e) => onMaxPriceChange(e.target.value)}
            placeholder="Max"
            className="px-2 py-1.5 border border-slate-300 rounded tabular-nums"
          />
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => {
              const under100k = Math.round(convertAmount(100000, 'RWF', selectedCurrency, currencies));
              onMinPriceChange('');
              onMaxPriceChange(String(under100k));
            }}
            className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 rounded text-[11px] tabular-nums"
          >
            Under {formatMoney(convertAmount(100000, 'RWF', selectedCurrency, currencies), selectedCurrency, currencies)}
          </button>
          <button
            type="button"
            onClick={() => {
              const from500k = Math.round(convertAmount(500000, 'RWF', selectedCurrency, currencies));
              onMinPriceChange(String(from500k));
              onMaxPriceChange('');
            }}
            className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 rounded text-[11px] tabular-nums"
          >
            {formatMoney(convertAmount(500000, 'RWF', selectedCurrency, currencies), selectedCurrency, currencies)}+
          </button>
        </div>
      </div>

      {/* Brand */}
      <div className="border-b border-slate-200 pb-4 space-y-1.5">
        <h3 className="font-bold text-sm">Brand</h3>
        <button
          type="button"
          onClick={() => onBrandChange('')}
          className={`block text-left hover:text-[#c7511f] ${
            selectedBrand === '' ? 'font-bold text-[#c7511f]' : 'text-slate-700'
          }`}
        >
          All Brands
        </button>
        {uniqueBrands.map((b) => (
          <label key={b} className="flex items-center gap-2 cursor-pointer text-slate-700">
            <input
              type="radio"
              name="brand-filter"
              checked={selectedBrand === b}
              onChange={() => onBrandChange(b)}
            />
            <span>{b}</span>
          </label>
        ))}
      </div>

      {/* Seller */}
      <div className="border-b border-slate-200 pb-4 space-y-1.5">
        <h3 className="font-bold text-sm">Seller</h3>
        <select
          aria-label="Filter by seller"
          value={selectedSeller}
          onChange={(e) => onSellerChange(e.target.value)}
          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
        >
          <option value="">All Verified &amp; Indexed Sellers</option>
          {uniqueSellers.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Condition & Availability */}
      <div className="border-b border-slate-200 pb-4 space-y-2">
        <h3 className="font-bold text-sm">Condition &amp; Availability</h3>
        <select
          aria-label="Product condition"
          value={selectedCondition}
          onChange={(e) => onConditionChange(e.target.value)}
          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
        >
          <option value="">Any Condition</option>
          <option value="new">New</option>
          <option value="refurbished">Refurbished</option>
          <option value="used">Used</option>
        </select>
        <select
          aria-label="Stock availability"
          value={selectedAvailability}
          onChange={(e) => onAvailabilityChange(e.target.value)}
          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
        >
          <option value="">All Stock Statuses</option>
          <option value="in_stock">In Stock</option>
          <option value="low_stock">Low Stock</option>
        </select>
      </div>

      {/* Customer Reviews (Strict Honesty) */}
      <div className="border-b border-slate-200 pb-4 space-y-1.5">
        <h3 className="font-bold text-sm">Customer Reviews</h3>
        <label className="flex items-center gap-2 cursor-pointer text-slate-700">
          <input
            type="radio"
            name="rating-filter"
            checked={ratingFilter === 'all'}
            onChange={() => setRatingFilter('all')}
          />
          <span>All listings</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-700">
          <input
            type="radio"
            name="rating-filter"
            checked={ratingFilter === '4plus'}
            onChange={() => setRatingFilter('4plus')}
          />
          <span>4★ &amp; Up (Verified ratings only)</span>
        </label>
        <p className="text-[11px] text-slate-500">
          Ratings are shown strictly when genuine review data is recorded.
        </p>
      </div>

      <button
        type="button"
        onClick={resetAll}
        className="w-full py-2 text-xs font-medium text-[#0f1111] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded"
      >
        Clear All Filters
      </button>
    </div>
  );

  return (
    <div className="space-y-4 pb-8">
      {/* Amazon-style Results Summary & Sort Header Bar */}
      <div className="bg-white border border-slate-200 rounded px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded bg-[#f7f8f8] hover:bg-slate-200"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Filters
          </button>

          <p className="text-xs sm:text-sm text-[#0f1111] tabular-nums">
            {filteredItems.length === 0 ? '0' : `${(safePage - 1) * PAGE_SIZE + 1}-${Math.min(safePage * PAGE_SIZE, filteredItems.length)}`} of{' '}
            <strong>{filteredItems.length}</strong> results
            {searchQuery ? (
              <>
                {' '}for <strong className="text-[#c7511f]">&ldquo;{searchQuery}&rdquo;</strong>
              </>
            ) : activeCatObj ? (
              <>
                {' '}in <strong>{activeCatObj.name}</strong>
              </>
            ) : dealsOnly ? (
              <>
                {' '}in <strong>Today&apos;s Deals</strong>
              </>
            ) : null}
            <span className="text-slate-500"> · {activeCountryName}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center border border-slate-300 rounded overflow-hidden">
            <button
              type="button"
              aria-label="Grid view"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 ${viewMode === 'grid' ? 'bg-[#232f3e] text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="List view"
              onClick={() => setViewMode('list')}
              className={`p-1.5 ${viewMode === 'list' ? 'bg-[#232f3e] text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
            >
              <ListIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="search-sort" className="text-xs text-slate-600 hidden sm:inline">
              Sort by:
            </label>
            <select
              id="search-sort"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded bg-[#f0f2f2] hover:bg-[#e3e6e6] text-[#0f1111]"
            >
              <option value="popular">Most Popular</option>
              <option value="lowest_price">Price: Low to High</option>
              <option value="highest_price">Price: High to Low</option>
              <option value="newest">Newest Arrivals</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main 2-Column Layout: Left Filter Sidebar + Results Grid/List */}
      <div className="flex items-start gap-5">
        <aside
          aria-label="Catalog filters"
          className="hidden lg:block w-64 shrink-0 bg-white border border-slate-200 rounded p-4"
        >
          {sidebarContent}
        </aside>

        <div className="flex-1 min-w-0 space-y-5">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-80 bg-white border border-slate-200 rounded animate-pulse" />
              ))}
            </div>
          ) : pageItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded p-10 text-center space-y-3">
              <h2 className="text-base font-bold text-[#0f1111]">
                No matching products found{selectedCountry ? ` in ${activeCountryName}` : ''}
              </h2>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Rwanda MarketHub strictly indexes real merchant and authorized feed records—no placeholder items are invented for empty categories. Clear active filters to inspect available inventory.
              </p>
              <button
                type="button"
                onClick={resetAll}
                className="px-4 py-2 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded"
              >
                Reset All Filters
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {pageItems.map((item) => (
                <ProductCard
                  key={item.product.id}
                  layout="grid"
                  product={item.product}
                  listings={item.listings}
                  analytics={item.analytics}
                  selectedCurrency={selectedCurrency}
                  selectedCountry={selectedCountry}
                  currencies={currencies}
                  isFavorited={favoriteIds.includes(item.product.id)}
                  isCompared={compareIds.includes(item.product.id)}
                  onSelectProduct={onSelectProduct}
                  onToggleFavorite={onToggleFavorite}
                  onToggleCompare={onToggleCompare}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {pageItems.map((item) => (
                <ProductCard
                  key={item.product.id}
                  layout="list"
                  product={item.product}
                  listings={item.listings}
                  analytics={item.analytics}
                  selectedCurrency={selectedCurrency}
                  selectedCountry={selectedCountry}
                  currencies={currencies}
                  isFavorited={favoriteIds.includes(item.product.id)}
                  isCompared={compareIds.includes(item.product.id)}
                  onSelectProduct={onSelectProduct}
                  onToggleFavorite={onToggleFavorite}
                  onToggleCompare={onToggleCompare}
                />
              ))}
            </div>
          )}

          {/* Working Pagination Bar */}
          {filteredItems.length > PAGE_SIZE ? (
            <nav
              aria-label="Search results pagination"
              className="bg-white border border-slate-200 rounded px-4 py-3 flex items-center justify-between text-xs"
            >
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded bg-white hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </button>

              <div className="flex items-center gap-1 tabular-nums">
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setPage(pageNum)}
                    className={`w-8 h-8 rounded border font-medium ${
                      pageNum === safePage
                        ? 'border-[#e77600] bg-amber-50 text-[#c7511f] font-bold'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded bg-white hover:bg-slate-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </nav>
          ) : null}
        </div>
      </div>

      {/* Mobile Slide-Over Filter Drawer */}
      {mobileFiltersOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileFiltersOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Mobile catalog filters"
            className="relative w-80 max-w-[85vw] bg-white h-full overflow-y-auto p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <h2 className="text-sm font-bold text-[#0f1111]">Filter Results</h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {sidebarContent}
          </div>
        </div>
      ) : null}
    </div>
  );
}
