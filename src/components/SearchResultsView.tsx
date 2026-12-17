import { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  convertAmount,
  estimateLandedCostClient,
  extractProductCardTelemetry,
  formatMoney,
  getCountryName,
} from '../utils/format.ts';
import { getStorefrontCopy, type StorefrontLanguage } from '../utils/i18n.ts';
import { useDialogFocus } from '../utils/useDialogFocus.ts';
import { ProductCard } from './ProductCard.tsx';

interface SearchResultsViewProps {
  items: CatalogItem[];
  categories: Category[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  language: StorefrontLanguage;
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
  onSearchQueryChange: (q: string) => void;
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
  language,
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
  onSearchQueryChange,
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
  const [maxShippingUsd, setMaxShippingUsd] = useState('');
  const [ratingFilter, setRatingFilter] = useState<'all' | '4plus'>('all');
  const [page, setPage] = useState(1);

  const mobileFiltersBtnRef = useRef<HTMLButtonElement>(null);
  const mobileFiltersRef = useRef<HTMLDivElement>(null);
  const mobileFiltersCloseRef = useRef<HTMLButtonElement>(null);

  useDialogFocus({
    isOpen: mobileFiltersOpen,
    onClose: () => setMobileFiltersOpen(false),
    containerRef: mobileFiltersRef,
    initialFocusRef: mobileFiltersCloseRef,
    restoreFocusRef: mobileFiltersBtnRef,
  });

  const copy = getStorefrontCopy(language);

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

  const destCountryMeta = useMemo(
    () =>
      selectedCountry
        ? countries.find((c) => c.code === selectedCountry)
        : countries.find((c) => c.code === 'RW') ?? countries[0],
    [countries, selectedCountry],
  );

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
        const hasVerifiedFree =
          item.listings.length > 0 &&
          item.listings.some((l) => {
            const landed = estimateLandedCostClient(
              l,
              destCountryMeta,
              'USD',
              currencies,
              deliveryDestinations,
              language,
            );
            return landed.shippingFeeDisplay === 0;
          });
        if (!hasVerifiedFree) return false;
      } else if (shippingFilter === 'low_cost') {
        const hasLowFeeZone =
          item.listings.length > 0 &&
          item.listings.some((l) => {
            const landed = estimateLandedCostClient(
              l,
              destCountryMeta,
              'USD',
              currencies,
              deliveryDestinations,
              language,
            );
            return landed.shippingFeeDisplay <= 10;
          });
        if (!hasLowFeeZone) return false;
      }

      if (maxShippingUsd.trim()) {
        const maxShip = Number(maxShippingUsd);
        if (Number.isFinite(maxShip) && maxShip >= 0) {
          const affordable =
            item.listings.length > 0 &&
            item.listings.some((l) => {
              const landed = estimateLandedCostClient(
                l,
                destCountryMeta,
                'USD',
                currencies,
                deliveryDestinations,
                language,
              );
              return landed.shippingFeeDisplay <= maxShip;
            });
          if (!affordable) return false;
        }
      }

      if (ratingFilter === '4plus') {
        const hasFourPlus = item.listings.some((l) => l.sellerRating != null && l.sellerRating >= 4);
        if (!hasFourPlus) return false;
      }

      return true;
    });
  }, [
    items,
    dealsOnly,
    deliveryZoneFilter,
    shippingFilter,
    maxShippingUsd,
    ratingFilter,
    destCountryMeta,
    currencies,
    deliveryDestinations,
    language,
  ]);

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
    localOnly,
    dealsOnly,
    deliveryZoneFilter,
    shippingFilter,
    maxShippingUsd,
    ratingFilter,
    sortBy,
    minPrice,
    maxPrice,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const activeCountryName = selectedCountry
    ? getCountryName(selectedCountry, countries, language)
    : copy.allAfrica;
  const activeCatObj = categories.find((c) => c.slug === selectedCategory);

  function resetAll() {
    setDeliveryZoneFilter('');
    setShippingFilter('all');
    setMaxShippingUsd('');
    setRatingFilter('all');
    onResetFilters();
  }

  // Individual removable active filter tags
  const activeFilterChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (searchQuery.trim()) {
    activeFilterChips.push({
      key: 'q',
      label: `"${searchQuery.trim()}"`,
      onRemove: () => onSearchQueryChange(''),
    });
  }
  if (selectedCategory) {
    activeFilterChips.push({
      key: 'cat',
      label: `${copy.departmentHeading}: ${activeCatObj?.name ?? selectedCategory}`,
      onRemove: () => onCategoryChange(''),
    });
  }
  if (localOnly && selectedCountry) {
    activeFilterChips.push({
      key: 'local',
      label: `${copy.localSellersOnlyLabel} (${selectedCountry})`,
      onRemove: () => onLocalOnlyChange(false),
    });
  }
  if (deliveryZoneFilter) {
    activeFilterChips.push({
      key: 'zone',
      label: `${copy.deliveryZoneLabel}: ${deliveryZoneFilter}`,
      onRemove: () => setDeliveryZoneFilter(''),
    });
  }
  if (dealsOnly) {
    activeFilterChips.push({
      key: 'deals',
      label: copy.todaysDeals,
      onRemove: () => onDealsOnlyChange(false),
    });
  }
  if (shippingFilter !== 'all') {
    activeFilterChips.push({
      key: 'ship',
      label: shippingFilter === 'free_verified' ? copy.verifiedFreeShipping : copy.shippingLowCostChip,
      onRemove: () => setShippingFilter('all'),
    });
  }
  if (maxShippingUsd) {
    activeFilterChips.push({
      key: 'maxship',
      label: `${copy.maxShippingChipPrefix}${maxShippingUsd}`,
      onRemove: () => setMaxShippingUsd(''),
    });
  }
  if (minPrice) {
    activeFilterChips.push({
      key: 'minp',
      label: `${copy.minLabel}: ${minPrice} ${selectedCurrency}`,
      onRemove: () => onMinPriceChange(''),
    });
  }
  if (maxPrice) {
    activeFilterChips.push({
      key: 'maxp',
      label: `${copy.maxLabel}: ${maxPrice} ${selectedCurrency}`,
      onRemove: () => onMaxPriceChange(''),
    });
  }
  if (selectedBrand) {
    activeFilterChips.push({
      key: 'brand',
      label: `${copy.brandHeading}: ${selectedBrand}`,
      onRemove: () => onBrandChange(''),
    });
  }
  if (selectedSeller) {
    activeFilterChips.push({
      key: 'seller',
      label: `${copy.sellerHeading}: ${selectedSeller}`,
      onRemove: () => onSellerChange(''),
    });
  }
  if (selectedCondition) {
    activeFilterChips.push({
      key: 'cond',
      label:
        selectedCondition === 'new'
          ? copy.conditionNew
          : selectedCondition === 'refurbished'
            ? copy.conditionRefurbished
            : copy.conditionUsed,
      onRemove: () => onConditionChange(''),
    });
  }
  if (selectedAvailability) {
    activeFilterChips.push({
      key: 'avail',
      label: selectedAvailability === 'in_stock' ? copy.inStock : copy.lowStock,
      onRemove: () => onAvailabilityChange(''),
    });
  }
  if (ratingFilter === '4plus') {
    activeFilterChips.push({
      key: 'rating',
      label: copy.fourStarsUp,
      onRemove: () => setRatingFilter('all'),
    });
  }

  const sidebarContent = (
    <div className="space-y-4 text-xs text-[#0f1111]">
      {/* Departments */}
      <div className="border-b border-slate-200 pb-3.5">
        <h3 className="font-bold text-[13px] mb-2 text-[#0f1111]">{copy.departmentHeading}</h3>
        <ul className="space-y-1.5">
          <li>
            <button
              type="button"
              onClick={() => onCategoryChange('')}
              className={`text-left hover:text-[#c7511f] ${
                selectedCategory === '' ? 'font-bold text-[#c7511f]' : 'text-slate-700'
              }`}
            >
              {copy.allDepartments}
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
      <div className="border-b border-slate-200 pb-3.5 space-y-2.5">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.countryDeliveryHeading}</h3>
        <div>
          <label htmlFor="sb-country" className="block text-[11px] font-medium text-slate-600 mb-1">
            {copy.destinationCountryLabel}
          </label>
          <select
            id="sb-country"
            value={selectedCountry}
            onChange={(e) => onCountryChange(e.target.value as CountryCode | '')}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs"
          >
            <option value="">{copy.allAfrica}</option>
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
            <span>{copy.localSellersOnlyLabel} ({selectedCountry})</span>
          </label>
        ) : null}

        <div>
          <label htmlFor="sb-zone" className="block text-[11px] font-medium text-slate-600 mb-1">
            {copy.deliveryZoneLabel}
          </label>
          <select
            id="sb-zone"
            value={deliveryZoneFilter}
            onChange={(e) => setDeliveryZoneFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs"
          >
            <option value="">{copy.anyDeliveryZone}</option>
            {Array.from(new Set(activeZones.map((z) => z.cityOrZone))).map((city) => (
              <option key={city} value={city}>{city}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Deals & Shipping */}
      <div className="border-b border-slate-200 pb-3.5 space-y-2">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.dealsShippingHeading}</h3>
        <label className="flex items-center gap-2 cursor-pointer text-slate-700">
          <input
            type="checkbox"
            checked={dealsOnly}
            onChange={(e) => onDealsOnlyChange(e.target.checked)}
          />
          <span>{copy.todaysDeals}</span>
        </label>

        <div className="space-y-1 pt-1">
          {[
            { id: 'all', label: copy.allShippingOptions },
            { id: 'low_cost', label: copy.courierLowCost },
            { id: 'free_verified', label: copy.verifiedFreeShipping },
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
          <label htmlFor="sb-max-ship" className="block text-[11px] font-medium text-slate-600 mb-1">
            {copy.maxDeliveryFeeUsd}
          </label>
          <input
            id="sb-max-ship"
            type="number"
            min={0}
            value={maxShippingUsd}
            onChange={(e) => setMaxShippingUsd(e.target.value)}
            placeholder={copy.exampleFeePlaceholder}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded tabular-nums"
          />
        </div>
      </div>

      {/* Price Range */}
      <div className="border-b border-slate-200 pb-3.5 space-y-2">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.priceHeading} ({selectedCurrency})</h3>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            aria-label={copy.minLabel}
            value={minPrice}
            onChange={(e) => onMinPriceChange(e.target.value)}
            placeholder={copy.minLabel}
            className="px-2 py-1.5 border border-slate-300 rounded tabular-nums"
          />
          <input
            type="number"
            aria-label={copy.maxLabel}
            value={maxPrice}
            onChange={(e) => onMaxPriceChange(e.target.value)}
            placeholder={copy.maxLabel}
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
            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded text-[11px] tabular-nums"
          >
            &le; {formatMoney(convertAmount(100000, 'RWF', selectedCurrency, currencies), selectedCurrency, currencies)}
          </button>
          <button
            type="button"
            onClick={() => {
              const from500k = Math.round(convertAmount(500000, 'RWF', selectedCurrency, currencies));
              onMinPriceChange(String(from500k));
              onMaxPriceChange('');
            }}
            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded text-[11px] tabular-nums"
          >
            {formatMoney(convertAmount(500000, 'RWF', selectedCurrency, currencies), selectedCurrency, currencies)}+
          </button>
        </div>
      </div>

      {/* Brand (Brand names stay untranslated) */}
      <div className="border-b border-slate-200 pb-3.5 space-y-1.5">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.brandHeading}</h3>
        <button
          type="button"
          onClick={() => onBrandChange('')}
          className={`block text-left hover:text-[#c7511f] ${
            selectedBrand === '' ? 'font-bold text-[#c7511f]' : 'text-slate-700'
          }`}
        >
          {copy.allBrands}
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
      <div className="border-b border-slate-200 pb-3.5 space-y-1.5">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.sellerHeading}</h3>
        <select
          aria-label={copy.filterBySellerAria}
          value={selectedSeller}
          onChange={(e) => onSellerChange(e.target.value)}
          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs"
        >
          <option value="">{copy.allSellers}</option>
          {uniqueSellers.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Condition & Availability */}
      <div className="border-b border-slate-200 pb-3.5 space-y-2">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.conditionAvailHeading}</h3>
        <select
          aria-label={copy.conditionAvailHeading}
          value={selectedCondition}
          onChange={(e) => onConditionChange(e.target.value)}
          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs"
        >
          <option value="">{copy.anyCondition}</option>
          <option value="new">{copy.conditionNew}</option>
          <option value="refurbished">{copy.conditionRefurbished}</option>
          <option value="used">{copy.conditionUsed}</option>
        </select>
        <select
          aria-label={copy.availabilityCol}
          value={selectedAvailability}
          onChange={(e) => onAvailabilityChange(e.target.value)}
          className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs"
        >
          <option value="">{copy.allStockStatuses}</option>
          <option value="in_stock">{copy.inStock}</option>
          <option value="low_stock">{copy.lowStock}</option>
        </select>
      </div>

      {/* Customer Reviews (Strict Honesty) */}
      <div className="border-b border-slate-200 pb-3.5 space-y-1.5">
        <h3 className="font-bold text-[13px] text-[#0f1111]">{copy.reviewsHeading}</h3>
        <label className="flex items-center gap-2 cursor-pointer text-slate-700">
          <input
            type="radio"
            name="rating-filter"
            checked={ratingFilter === 'all'}
            onChange={() => setRatingFilter('all')}
          />
          <span>{copy.allProducts}</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-700">
          <input
            type="radio"
            name="rating-filter"
            checked={ratingFilter === '4plus'}
            onChange={() => setRatingFilter('4plus')}
          />
          <span>{copy.fourStarsUp}</span>
        </label>
        <p className="text-[11px] text-slate-500 leading-relaxed">{copy.reviewsHonestyNote}</p>
      </div>

      <button
        type="button"
        onClick={resetAll}
        className="w-full py-2 text-xs font-semibold text-[#0f1111] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded"
      >
        {copy.clearAllFilters}
      </button>
    </div>
  );

  return (
    <div className="space-y-3.5 pb-8">
      {/* Results Summary & Sort Header Bar */}
      <div className="bg-white border border-slate-200 rounded px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            ref={mobileFiltersBtnRef}
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            aria-expanded={mobileFiltersOpen}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded bg-[#f7f8f8] hover:bg-slate-200 shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {copy.filtersBtn}
            {activeFilterChips.length > 0 ? (
              <span className="font-mono text-[#c7511f]">({activeFilterChips.length})</span>
            ) : null}
          </button>

          <p className="text-xs sm:text-sm text-[#0f1111] tabular-nums truncate">
            {filteredItems.length === 0
              ? '0'
              : `${(safePage - 1) * PAGE_SIZE + 1}-${Math.min(safePage * PAGE_SIZE, filteredItems.length)}`}{' '}
            / <strong>{filteredItems.length}</strong> {copy.resultsLabel}
            {searchQuery ? (
              <>
                {' '}
                {copy.resultsFor} <strong className="text-[#c7511f]">&ldquo;{searchQuery}&rdquo;</strong>
              </>
            ) : activeCatObj ? (
              <> · <strong>{activeCatObj.name}</strong></>
            ) : dealsOnly ? (
              <> · <strong>{copy.todaysDeals}</strong></>
            ) : null}
            <span className="text-slate-500"> · {activeCountryName}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center border border-slate-300 rounded overflow-hidden">
            <button
              type="button"
              aria-label={copy.gridViewLabel}
              onClick={() => setViewMode('grid')}
              className={`p-1.5 ${viewMode === 'grid' ? 'bg-[#232f3e] text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label={copy.listViewLabel}
              onClick={() => setViewMode('list')}
              className={`p-1.5 ${viewMode === 'list' ? 'bg-[#232f3e] text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
            >
              <ListIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="search-sort" className="text-xs text-slate-600 hidden sm:inline">
              {copy.sortByLabel}
            </label>
            <select
              id="search-sort"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded bg-[#f0f2f2] hover:bg-[#e3e6e6] text-[#0f1111]"
            >
              <option value="popular">{copy.sortPopular}</option>
              <option value="lowest_price">{copy.sortLowestPrice}</option>
              <option value="highest_price">{copy.sortHighestPrice}</option>
              <option value="newest">{copy.sortNewest}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Removable Active Filters Bar */}
      {activeFilterChips.length > 0 ? (
        <div
          aria-label={copy.activeSearchFiltersAria}
          className="bg-white border border-slate-200 rounded px-3.5 py-2 flex flex-wrap items-center gap-2 text-xs"
        >
          <span className="text-slate-500 font-medium">{copy.activeFiltersLabel}</span>
          {activeFilterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              aria-label={`${copy.removeFilterPrefix} ${chip.label}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 bg-[#f7f8f8] hover:bg-slate-200 text-[#0f1111] font-medium transition-colors"
            >
              <span>{chip.label}</span>
              <X className="w-3 h-3 text-slate-500" />
            </button>
          ))}
          <button
            type="button"
            onClick={resetAll}
            className="ml-auto text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.clearAllFilters}
          </button>
        </div>
      ) : null}

      {/* Main 2-Column Layout: Left Filter Sidebar + Results Grid/List */}
      <div className="flex items-start gap-5">
        <aside
          aria-label={copy.catalogFiltersAria}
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
                {copy.noResultsTitle}{selectedCountry ? ` (${activeCountryName})` : ''}
              </h2>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                {copy.noResultsSubtitle}
              </p>
              <button
                type="button"
                onClick={resetAll}
                className="px-4 py-2 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded"
              >
                {copy.clearAllFilters}
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {pageItems.map((item) => {
                const cardMeta = extractProductCardTelemetry(item.listings, language);
                return (
                  <ProductCard
                    key={item.product.id}
                    layout="grid"
                    language={language}
                    product={item.product}
                    listings={item.listings}
                    analytics={item.analytics}
                    selectedCurrency={selectedCurrency}
                    selectedCountry={selectedCountry}
                    currencies={currencies}
                    freeShippingVerified={cardMeta.freeShippingVerified}
                    deliveryLabel={cardMeta.deliveryLabel}
                    genuineRating={cardMeta.genuineRating}
                    genuineReviewCount={cardMeta.genuineReviewCount}
                    isFavorited={favoriteIds.includes(item.product.id)}
                    isCompared={compareIds.includes(item.product.id)}
                    onSelectProduct={onSelectProduct}
                    onToggleFavorite={onToggleFavorite}
                    onToggleCompare={onToggleCompare}
                  />
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {pageItems.map((item) => {
                const cardMeta = extractProductCardTelemetry(item.listings, language);
                return (
                  <ProductCard
                    key={item.product.id}
                    layout="list"
                    language={language}
                    product={item.product}
                    listings={item.listings}
                    analytics={item.analytics}
                    selectedCurrency={selectedCurrency}
                    selectedCountry={selectedCountry}
                    currencies={currencies}
                    freeShippingVerified={cardMeta.freeShippingVerified}
                    deliveryLabel={cardMeta.deliveryLabel}
                    genuineRating={cardMeta.genuineRating}
                    genuineReviewCount={cardMeta.genuineReviewCount}
                    isFavorited={favoriteIds.includes(item.product.id)}
                    isCompared={compareIds.includes(item.product.id)}
                    onSelectProduct={onSelectProduct}
                    onToggleFavorite={onToggleFavorite}
                    onToggleCompare={onToggleCompare}
                  />
                );
              })}
            </div>
          )}

          {/* Pagination Bar */}
          {filteredItems.length > PAGE_SIZE ? (
            <nav
              aria-label={copy.searchPaginationAria}
              className="bg-white border border-slate-200 rounded px-4 py-3 flex items-center justify-between text-xs"
            >
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded bg-white hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {copy.previousPage}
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
                {copy.nextPage}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </nav>
          ) : null}
        </div>
      </div>

      {/* Mobile Slide-Over Filter Drawer with Sticky Results Action Footer */}
      {mobileFiltersOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileFiltersOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={mobileFiltersRef}
            role="dialog"
            aria-modal="true"
            aria-label={copy.mobileCatalogFiltersAria}
            className="relative w-80 max-w-[85vw] bg-white h-full flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-bold text-[#0f1111]">{copy.filtersBtn}</h2>
              <button
                ref={mobileFiltersCloseRef}
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label={copy.closeMenu}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">{sidebarContent}</div>
            <div className="border-t border-slate-200 p-3 bg-[#f7f8f8] flex items-center gap-2">
              <button
                type="button"
                onClick={resetAll}
                className="px-3 py-2 text-xs font-medium border border-slate-300 rounded bg-white hover:bg-slate-100"
              >
                {copy.clearAllFilters}
              </button>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="flex-1 py-2 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded"
              >
                {filteredItems.length} {copy.resultsLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
