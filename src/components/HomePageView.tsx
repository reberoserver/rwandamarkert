import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Globe,
  Scale,
  Star,
  Store as StoreIcon,
  TrendingUp,
} from 'lucide-react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  InternationalCatalogItem,
  MarketIntelligenceDashboardPayload,
  Store,
} from '../../shared/types.ts';
import type { CatalogItem } from './MarketplaceView.tsx';
import { convertAmount, formatMoney, getCountryName } from '../utils/format.ts';
import { ProductCard } from './ProductCard.tsx';
import { ProductVisual } from './ProductVisual.tsx';

interface HomePageViewProps {
  items: CatalogItem[];
  categories: Category[];
  stores: Store[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  selectedCountry: CountryCode | '';
  selectedCurrency: CurrencyCode;
  favoriteIds: string[];
  compareIds: string[];
  recentlyViewedIds: string[];
  loading: boolean;
  isAuthenticated: boolean;
  onSelectProduct: (productId: string) => void;
  onToggleFavorite: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
  onOpenSearch: (opts: {
    q?: string;
    category?: string;
    brand?: string;
    seller?: string;
    sort?: string;
    dealsOnly?: boolean;
  }) => void;
  onNavigateImports: () => void;
  onNavigateCompare: () => void;
  onNavigateIntelligence: () => void;
  onNavigateStores: () => void;
  onRequireAuth: () => void;
}

interface HeroCampaign {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  imageUrl: string;
  imageAlt: string;
  action: () => void;
}

export function HomePageView({
  items,
  categories,
  stores,
  countries,
  currencies,
  selectedCountry,
  selectedCurrency,
  favoriteIds,
  compareIds,
  recentlyViewedIds,
  loading,
  isAuthenticated,
  onSelectProduct,
  onToggleFavorite,
  onToggleCompare,
  onOpenSearch,
  onNavigateImports,
  onNavigateCompare,
  onNavigateIntelligence,
  onNavigateStores,
  onRequireAuth,
}: HomePageViewProps) {
  const [heroIndex, setHeroIndex] = useState(0);
  const [intlItems, setIntlItems] = useState<InternationalCatalogItem[]>([]);
  const [intelligence, setIntelligence] = useState<MarketIntelligenceDashboardPayload | null>(null);

  const activeCountryName = selectedCountry
    ? getCountryName(selectedCountry, countries)
    : 'East Africa';

  useEffect(() => {
    let active = true;
    const dest = selectedCountry || 'RW';

    fetch(`/api/imports/products?country=${encodeURIComponent(dest)}&currency=${encodeURIComponent(selectedCurrency)}&sort=best_value`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.items) {
          setIntlItems(json.items as InternationalCatalogItem[]);
        }
      })
      .catch(() => undefined);

    const intelParams = new URLSearchParams({
      country: selectedCountry || 'ALL',
      currency: selectedCurrency,
    });
    fetch(`/api/intelligence/dashboard?${intelParams.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.popularByCountry) {
          setIntelligence(json as MarketIntelligenceDashboardPayload);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [selectedCountry, selectedCurrency]);

  const campaigns: HeroCampaign[] = useMemo(
    () => [
      {
        id: 'camp-kigali',
        eyebrow: `${activeCountryName} Retail Marketplace`,
        title: 'Compare Verified Local & Regional Prices in One Search',
        subtitle: `Explore smartphones, laptops, solar backup hardware, and Rwandan origin goods priced transparently in ${selectedCurrency}.`,
        ctaLabel: 'Shop All Deals',
        imageUrl: '/src/assets/images/hero_kigali_commerce_1797525952109.jpg',
        imageAlt: 'Rwanda MarketHub retail electronics and commerce showcase',
        action: () => onOpenSearch({ dealsOnly: true }),
      },
      {
        id: 'camp-tech',
        eyebrow: 'Smartphones, Laptops & Audio',
        title: 'Side-by-Side Offers From Verified East African Merchants',
        subtitle: 'Check real-time seller stock, original seller currencies, and estimated cross-border delivery fees before you buy.',
        ctaLabel: 'Browse Electronics',
        imageUrl: '/src/assets/images/hero_ea_tech_deals_1797535522490.jpg',
        imageAlt: 'Flagship smartphones, aluminum laptops, and wireless headphones on slate display',
        action: () => onOpenSearch({ category: 'smartphones' }),
      },
      {
        id: 'camp-solar',
        eyebrow: 'Solar, Home & International Imports',
        title: 'Cross-Border Imports With Transparent Duty & VAT Estimates',
        subtitle: 'Compare local Rwanda & East African stock directly against approved global suppliers with customs breakdowns.',
        ctaLabel: 'Explore Imports',
        imageUrl: '/src/assets/images/hero_solar_home_hub_1797535523640.jpg',
        imageAlt: 'Hybrid solar power inverters and backup energy stations in an East African showroom',
        action: onNavigateImports,
      },
    ],
    [activeCountryName, selectedCurrency, onOpenSearch, onNavigateImports],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % campaigns.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [campaigns.length]);

  const activeCampaign = campaigns[heroIndex % campaigns.length];

  // Section C: Today's Deals (strictly listings with genuine originalPrice > currentPrice)
  const dealsItems = useMemo(
    () =>
      items.filter((item) =>
        item.listings.some((l) => l.originalPrice !== null && l.originalPrice > l.currentPrice),
      ),
    [items],
  );

  // Section D: Popular in Selected Country (ranked by genuine searchCount / country intelligence)
  const popularInCountryItems = useMemo(() => {
    const popIds = (intelligence?.popularByCountry ?? [])
      .filter((p) => !selectedCountry || p.countryCode === selectedCountry)
      .map((p) => p.productId);
    return [...items].sort((a, b) => {
      const idxA = popIds.indexOf(a.product.id);
      const idxB = popIds.indexOf(b.product.id);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return b.product.searchCount - a.product.searchCount;
    });
  }, [items, intelligence, selectedCountry]);

  // Section E: Compare Prices (multi-seller offers)
  const multiSellerCompareItems = useMemo(
    () => items.filter((item) => item.listings.length >= 2).slice(0, 4),
    [items],
  );

  // Section G: Trending in East Africa (cross-country demand & price spread)
  const trendingEastAfrica = useMemo(() => {
    const crossIds = new Set(
      (intelligence?.crossCountryPriceDifferences ?? [])
        .filter((c) => c.byCountry.length >= 2)
        .map((c) => c.productId),
    );
    const ranked = [...items].sort((a, b) => {
      const aCross = crossIds.has(a.product.id) ? 1 : 0;
      const bCross = crossIds.has(b.product.id) ? 1 : 0;
      if (aCross !== bCross) return bCross - aCross;
      return b.product.viewCount - a.product.viewCount;
    });
    return ranked.slice(0, 8);
  }, [items, intelligence]);

  // Section H: Recommended for You (strictly when real activity exists)
  const recommendedItems = useMemo(() => {
    if (recentlyViewedIds.length === 0 && favoriteIds.length === 0) return [];
    const seedIds = new Set([...recentlyViewedIds, ...favoriteIds]);
    const activeItems = items.filter((i) => seedIds.has(i.product.id));
    const seedCategories = new Set(activeItems.map((i) => i.product.categoryId));
    const seedBrands = new Set(activeItems.map((i) => i.product.brand));
    return items
      .filter((i) => seedCategories.has(i.product.categoryId) || seedBrands.has(i.product.brand))
      .slice(0, 6);
  }, [items, recentlyViewedIds, favoriteIds]);

  // Section I: New Arrivals (newest timestamped products)
  const newArrivals = useMemo(
    () =>
      [...items]
        .sort((a, b) => Date.parse(b.product.createdAt) - Date.parse(a.product.createdAt))
        .slice(0, 8),
    [items],
  );

  // Section J: Popular Brands (genuine catalog + brandPopularity metrics)
  const popularBrands = useMemo(() => {
    const map = new Map<string, { brand: string; productCount: number; minPrice: number | null; sampleImg?: string }>();
    for (const item of items) {
      const existing = map.get(item.product.brand);
      const price = item.analytics.cheapestPrice;
      if (!existing) {
        map.set(item.product.brand, {
          brand: item.product.brand,
          productCount: 1,
          minPrice: price,
          sampleImg: item.product.images[0],
        });
      } else {
        existing.productCount += 1;
        if (price !== null && (existing.minPrice === null || price < existing.minPrice)) {
          existing.minPrice = price;
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.productCount - a.productCount);
  }, [items]);

  // Department 4-card quad showcase mapping to real categories & products
  const departmentQuadCards = useMemo(() => {
    const findImageForCategory = (slug: string, fallback: string) => {
      const cat = categories.find((c) => c.slug === slug);
      const match = cat ? items.find((i) => i.product.categoryId === cat.id) : undefined;
      return match?.product.images[0] || fallback;
    };

    return [
      {
        title: 'Phones & Computing',
        subtitle: 'Smartphones, laptops & accessories',
        cards: [
          {
            label: 'Smartphones',
            img: findImageForCategory('smartphones', '/src/assets/images/prod_samsung_s24_1797525952153.jpg'),
            action: () => onOpenSearch({ category: 'smartphones' }),
          },
          {
            label: 'Laptops',
            img: findImageForCategory('laptops', '/src/assets/images/prod_macbook_pro_1797525953140.jpg'),
            action: () => onOpenSearch({ category: 'laptops' }),
          },
          {
            label: 'Audio Gear',
            img: findImageForCategory('audio', '/src/assets/images/prod_sony_headphones_1797525950526.jpg'),
            action: () => onOpenSearch({ category: 'audio' }),
          },
          {
            label: 'Display Tech',
            img: findImageForCategory('home-appliances', '/src/assets/images/import_mini_projector_1797531195828.jpg'),
            action: () => onOpenSearch({ category: 'home-appliances' }),
          },
        ],
        ctaLabel: 'Shop all electronics',
        onCta: () => onOpenSearch({}),
      },
      {
        title: 'Energy, Home & Rwanda Origin',
        subtitle: 'Verified local & regional suppliers',
        cards: [
          {
            label: 'Solar Backup',
            img: findImageForCategory('solar-energy', '/src/assets/images/prod_solar_inverter_1797525950401.jpg'),
            action: () => onOpenSearch({ category: 'solar-energy' }),
          },
          {
            label: 'Rwanda Coffee',
            img: findImageForCategory('rwanda-origin', '/src/assets/images/prod_rwanda_coffee_1797525950069.jpg'),
            action: () => onOpenSearch({ category: 'rwanda-origin' }),
          },
          {
            label: 'GaN Chargers',
            img: '/src/assets/images/import_gan_charger_1797531194633.jpg',
            action: onNavigateImports,
          },
          {
            label: 'Wearables',
            img: '/src/assets/images/import_smartwatch_pro_1797531193868.jpg',
            action: onNavigateImports,
          },
        ],
        ctaLabel: 'Explore local & import items',
        onCta: () => onOpenSearch({}),
      },
      {
        title: `Today's Price Drops (${dealsItems.length})`,
        subtitle: 'Verified original vs. current price savings',
        singleHero: dealsItems[0]?.product.images[0] || '/src/assets/images/prod_samsung_s24_1797525952153.jpg',
        singleCaption: dealsItems[0]
          ? `${dealsItems[0].product.name} — from ${
              dealsItems[0].analytics.cheapestPrice !== null
                ? formatMoney(dealsItems[0].analytics.cheapestPrice, selectedCurrency, currencies)
                : ''
            }`
          : 'Inspect verified price reductions across sellers',
        ctaLabel: 'See all deals',
        onCta: () => onOpenSearch({ dealsOnly: true }),
      },
      {
        title: 'International Imports',
        subtitle: `Duty, VAT & shipping estimated for ${activeCountryName}`,
        singleHero: '/src/assets/images/imports_hero_logistics_1797531193716.jpg',
        singleCaption: `${intlItems.length} global supplier items with landed cost breakdown`,
        ctaLabel: 'Open Imports Hub',
        onCta: onNavigateImports,
      },
    ];
  }, [categories, items, dealsItems, intlItems.length, activeCountryName, selectedCurrency, currencies, onOpenSearch, onNavigateImports]);

  return (
    <div className="space-y-6 pb-8">
      {/* SECTION A — Hero Promotion (Full-Bleed Carousel with Measured Scrim) */}
      <section aria-label="Featured promotions" className="relative bg-[#131921] rounded-md overflow-hidden border border-slate-300">
        <div className="relative h-[335px] sm:h-[360px] lg:h-[400px] w-full">
          <img
            src={activeCampaign.imageUrl}
            alt={activeCampaign.imageAlt}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#131921]/95 via-[#131921]/75 to-transparent"
            aria-hidden="true"
          />

          <div className="absolute inset-0 flex items-center">
            <div className="max-w-2xl px-10 sm:px-14 pb-6 sm:pb-0 space-y-2.5 sm:space-y-3 text-white">
              <p className="text-xs font-semibold tracking-wide text-[#febd69]">
                {activeCampaign.eyebrow}
              </p>
              <h1 className="text-xl sm:text-3xl lg:text-4xl font-bold leading-tight text-balance">
                {activeCampaign.title}
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 max-w-lg leading-relaxed">
                {activeCampaign.subtitle}
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={activeCampaign.action}
                  className="px-4 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-[#131921] bg-[#ffd814] hover:bg-[#f7ca00] rounded transition-colors"
                >
                  {activeCampaign.ctaLabel}
                </button>
                <button
                  type="button"
                  onClick={onNavigateCompare}
                  className="px-3.5 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-white bg-white/15 hover:bg-white/25 border border-white/30 rounded transition-colors"
                >
                  Compare Regional Prices
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHeroIndex((prev) => (prev - 1 + campaigns.length) % campaigns.length)}
            aria-label="Previous campaign"
            className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-14 bg-black/40 hover:bg-black/65 text-white rounded flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setHeroIndex((prev) => (prev + 1) % campaigns.length)}
            aria-label="Next campaign"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-14 bg-black/40 hover:bg-black/65 text-white rounded flex items-center justify-center transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {/* Campaign Switcher Dots */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
            {campaigns.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                aria-label={`View campaign ${idx + 1}: ${c.title}`}
                onClick={() => setHeroIndex(idx)}
                className={`h-2 rounded-sm transition-all ${
                  heroIndex === idx ? 'w-6 bg-[#febd69]' : 'w-2 bg-white/50 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* SECTION B — Category Shopping Grid (Amazon 4-Column Department Cards) */}
      <section aria-label="Shop by department" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {departmentQuadCards.map((card) => (
          <div
            key={card.title}
            className="bg-white border border-slate-200 rounded p-4 flex flex-col justify-between gap-3"
          >
            <div>
              <h2 className="text-base font-bold text-[#0f1111]">{card.title}</h2>
              <p className="text-xs text-slate-600 mt-0.5">{card.subtitle}</p>
            </div>

            {card.cards ? (
              <div className="grid grid-cols-2 gap-2.5">
                {card.cards.map((sub) => (
                  <button
                    key={sub.label}
                    type="button"
                    onClick={sub.action}
                    className="text-left group focus-visible:outline-none"
                  >
                    <div className="aspect-[4/3] bg-[#f7f8f8] rounded-sm overflow-hidden border border-slate-100">
                      <img
                        src={sub.img}
                        alt={sub.label}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                      />
                    </div>
                    <span className="block text-[11px] font-medium text-[#0f1111] mt-1 group-hover:text-[#c7511f] truncate">
                      {sub.label}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={card.onCta}
                className="text-left group space-y-2 focus-visible:outline-none"
              >
                <div className="aspect-[4/3] bg-[#f7f8f8] rounded-sm overflow-hidden border border-slate-100">
                  <img
                    src={card.singleHero}
                    alt={card.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                  />
                </div>
                <p className="text-xs text-slate-700 line-clamp-2">{card.singleCaption}</p>
              </button>
            )}

            <button
              type="button"
              onClick={card.onCta}
              className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline text-left inline-flex items-center gap-1"
            >
              {card.ctaLabel}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </section>

      {/* SECTION C — Today's Deals (Horizontal Scrolling Rail) */}
      <section aria-label="Today's Deals" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-bold text-[#0f1111]">Today&apos;s Deals</h2>
            <span className="text-xs text-slate-600">
              Verified listings with documented price reductions
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenSearch({ dealsOnly: true })}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            See all deals
          </button>
        </div>

        {loading ? (
          <div className="flex gap-4 overflow-hidden">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="w-60 h-72 bg-slate-100 rounded animate-pulse shrink-0" />
            ))}
          </div>
        ) : dealsItems.length === 0 ? (
          <p className="text-xs text-slate-600 py-2">
            No active price-reduced offers match your current country filter.{' '}
            <button
              type="button"
              onClick={() => onOpenSearch({})}
              className="text-[#007185] font-semibold hover:underline"
            >
              Browse all verified offers
            </button>
          </p>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto pb-2 rmh-rail-scroll">
            {dealsItems.map((item) => (
              <ProductCard
                key={item.product.id}
                layout="rail"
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
      </section>

      {/* SECTION D — Popular in Selected Country / Rwanda */}
      <section aria-label={`Popular in ${activeCountryName}`} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-bold text-[#0f1111]">
              Popular in {activeCountryName}
            </h2>
            <span className="text-xs text-slate-600">
              Ranked from genuine platform search &amp; seller offer records
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenSearch({ sort: 'popular' })}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            View full catalog ({items.length})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {popularInCountryItems.slice(0, 8).map((item) => (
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
      </section>

      {/* SECTION E — Compare Prices Across Merchants */}
      <section aria-label="Compare prices across merchants" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <Scale className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">Compare Prices Across Sellers</h2>
            <span className="text-xs text-slate-600">
              Same canonical SKU across local and cross-border merchants
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateCompare}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            Open side-by-side comparison
          </button>
        </div>

        {multiSellerCompareItems.length === 0 ? (
          <p className="text-xs text-slate-600">No multi-seller products matched the current country filter.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {multiSellerCompareItems.map(({ product, listings, analytics }) => {
              const sorted = [...listings].sort(
                (a, b) =>
                  convertAmount(a.currentPrice, a.currencyCode, selectedCurrency, currencies) -
                  convertAmount(b.currentPrice, b.currencyCode, selectedCurrency, currencies),
              );
              return (
                <div
                  key={product.id}
                  className="border border-slate-200 rounded p-3.5 flex flex-col sm:flex-row gap-3.5 bg-[#fafafa]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectProduct(product.id)}
                    className="sm:w-32 aspect-[4/3] bg-white rounded border border-slate-200 overflow-hidden shrink-0"
                  >
                    <ProductVisual
                      src={product.images[0]}
                      alt={product.name}
                      brand={product.brand}
                      modelCode={product.modelCode}
                      lazy
                      className="w-full h-full"
                    />
                  </button>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product.id)}
                        className="text-sm font-bold text-[#0f1111] hover:text-[#c7511f] text-left line-clamp-1"
                      >
                        {product.name}
                      </button>
                      <span className="text-[11px] font-semibold text-[#007600] whitespace-nowrap tabular-nums">
                        {analytics.priceSpreadPercent}% spread
                      </span>
                    </div>

                    <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded text-xs">
                      {sorted.slice(0, 3).map((l, idx) => {
                        const conv = convertAmount(l.currentPrice, l.currencyCode, selectedCurrency, currencies);
                        return (
                          <div key={l.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2 tabular-nums">
                            <span className="truncate text-slate-700">
                              <strong className={idx === 0 ? 'text-[#007600]' : 'text-[#0f1111]'}>
                                {l.sellerName}
                              </strong>{' '}
                              ({l.sellerCountryCode || l.countryCode})
                            </span>
                            <span className={`font-bold shrink-0 ${idx === 0 ? 'text-[#007600]' : 'text-[#0f1111]'}`}>
                              {formatMoney(conv, selectedCurrency, currencies)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500 tabular-nums">
                        {listings.length} total sellers · Avg{' '}
                        {analytics.averagePrice !== null
                          ? formatMoney(analytics.averagePrice, selectedCurrency, currencies)
                          : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product.id)}
                        className="font-semibold text-[#007185] hover:underline"
                      >
                        Compare all offers →
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION F — International Imports */}
      <section aria-label="International Imports" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <Globe className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">International Imports</h2>
            <span className="text-xs text-slate-600">
              Approved global suppliers with estimated duty &amp; VAT landed costs
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateImports}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            Explore International Imports ({intlItems.length})
          </button>
        </div>

        {intlItems.length === 0 ? (
          <p className="text-xs text-slate-600">Loading approved global import catalog...</p>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto pb-2 rmh-rail-scroll">
            {intlItems.slice(0, 8).map((item) => (
              <div
                key={item.product.id}
                className="w-[240px] sm:w-[252px] shrink-0 border border-slate-200 rounded bg-white flex flex-col justify-between hover:border-slate-300"
              >
                <div>
                  <button
                    type="button"
                    onClick={onNavigateImports}
                    className="w-full aspect-[4/3] bg-[#f7f8f8] overflow-hidden relative block"
                  >
                    <ProductVisual
                      src={item.product.imageUrl}
                      alt={item.product.title}
                      brand={item.supplier.name}
                      lazy
                      className="w-full h-full"
                    />
                    {item.supplier.isDemo ? (
                      <span className="absolute top-2 left-2 px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase bg-amber-100 text-amber-900 rounded-sm">
                        DEMO FEED
                      </span>
                    ) : null}
                  </button>
                  <div className="p-3 space-y-1">
                    <p className="text-[11px] text-sky-800 font-medium truncate">
                      {item.supplier.name} · {item.product.categoryName}
                    </p>
                    <h3 className="text-sm font-medium text-[#0f1111] line-clamp-2 leading-snug">
                      <button type="button" onClick={onNavigateImports} className="text-left hover:text-[#c7511f]">
                        {item.product.title}
                      </button>
                    </h3>
                    {item.product.rating !== null ? (
                      <div className="flex items-center gap-1 text-xs text-slate-700 tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-[#ffa41c] text-[#de7921]" />
                        <span className="font-medium">{item.product.rating.toFixed(1)}</span>
                        {item.product.orderVolume ? (
                          <span className="text-slate-500">({item.product.orderVolume} orders)</span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="pt-1 tabular-nums">
                      <p className="text-base font-bold text-[#0f1111]">
                        {formatMoney(item.convertedPrice, item.displayCurrency, currencies)}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Est. Landed: {formatMoney(item.landedCost.totalIndicativeCostConverted, item.displayCurrency, currencies)}
                      </p>
                      {item.shipping.shippingVerified && item.shipping.freeShippingEligible ? (
                        <p className="text-[11px] font-semibold text-[#007600]">Verified Free Shipping</p>
                      ) : item.shipping.estimatedDeliveryMinDays ? (
                        <p className="text-[11px] text-slate-500">
                          {item.shipping.estimatedDeliveryMinDays}-{item.shipping.estimatedDeliveryMaxDays}d delivery
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="px-3 pb-3">
                  <button
                    type="button"
                    onClick={onNavigateImports}
                    className="w-full py-1.5 text-xs font-medium text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded transition-colors"
                  >
                    Inspect Landed Cost
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION G — Trending in East Africa */}
      <section aria-label="Trending in East Africa" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <TrendingUp className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">Trending in East Africa</h2>
            <span className="text-xs text-slate-600">
              Cross-border demand across RW, KE, UG, TZ, BI &amp; CD
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateIntelligence}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            Open Market Intelligence Dashboard
          </button>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-2 rmh-rail-scroll">
          {trendingEastAfrica.map((item) => (
            <ProductCard
              key={item.product.id}
              layout="rail"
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
      </section>

      {/* SECTION H — Recommended for You (Strictly shown when real activity exists) */}
      <section aria-label="Recommended for you" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-[#0f1111]">Recommended for You</h2>
          {recommendedItems.length > 0 ? (
            <span className="text-xs text-slate-600">
              Based on your saved items &amp; recently viewed products
            </span>
          ) : null}
        </div>

        {recommendedItems.length > 0 ? (
          <div className="flex gap-3.5 overflow-x-auto pb-2 rmh-rail-scroll">
            {recommendedItems.map((item) => (
              <ProductCard
                key={item.product.id}
                layout="rail"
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
          <div className="py-4 px-4 bg-[#f7f8f8] border border-slate-200 rounded flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-700">
              {isAuthenticated
                ? 'View or save products as you shop to build personalized recommendations in your account.'
                : 'Sign in or browse products to unlock personalized recommendations based on genuine viewing and saved activity.'}
            </p>
            {!isAuthenticated ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-4 py-1.5 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded whitespace-nowrap shrink-0"
              >
                Sign in for personalized picks
              </button>
            ) : null}
          </div>
        )}
      </section>

      {/* SECTION I — New Arrivals */}
      <section aria-label="New Arrivals" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-[#0f1111]">New Arrivals</h2>
          <button
            type="button"
            onClick={() => onOpenSearch({ sort: 'newest' })}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            Browse newest indexed listings
          </button>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-2 rmh-rail-scroll">
          {newArrivals.map((item) => (
            <ProductCard
              key={item.product.id}
              layout="rail"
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
      </section>

      {/* SECTION J — Popular Brands */}
      <section aria-label="Popular Brands" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-[#0f1111]">Popular Brands</h2>
          <span className="text-xs text-slate-600">Select a brand to filter verified offers</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
          {popularBrands.map((b) => (
            <button
              key={b.brand}
              type="button"
              onClick={() => onOpenSearch({ brand: b.brand })}
              className="border border-slate-200 hover:border-[#e77600] rounded p-3 text-left bg-[#fafafa] hover:bg-white transition-colors flex flex-col justify-between gap-2"
            >
              <div className="aspect-[4/3] bg-white rounded border border-slate-100 overflow-hidden">
                <ProductVisual src={b.sampleImg} alt={b.brand} brand={b.brand} lazy className="w-full h-full" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#0f1111] truncate">{b.brand}</p>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  {b.productCount} {b.productCount === 1 ? 'product' : 'products'}
                </p>
                {b.minPrice !== null ? (
                  <p className="text-[11px] font-medium text-[#007185] tabular-nums">
                    From {formatMoney(b.minPrice, selectedCurrency, currencies)}
                  </p>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* SECTION K — Featured Verified Vendor Stores */}
      <section aria-label="Verified Vendor Stores" className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <StoreIcon className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">Verified Vendor Stores</h2>
            <span className="text-xs text-slate-600">Trusted local &amp; regional sellers</span>
          </div>
          <button
            type="button"
            onClick={onNavigateStores}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            View Store &amp; Source Registry ({stores.length})
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {stores.map((store) => (
            <div
              key={store.id}
              className="border border-slate-200 rounded p-4 flex flex-col justify-between gap-3 bg-[#fafafa]"
            >
              <div>
                <p className="text-[11px] font-semibold text-[#007600]">
                  Verified Merchant · {store.locationLabel} ({store.countryCode})
                </p>
                <h3 className="text-sm font-bold text-[#0f1111] mt-1">{store.name}</h3>
                <p className="text-xs text-slate-600 mt-1 line-clamp-2">{store.description}</p>
                {store.deliveryDestinations.length > 0 ? (
                  <p className="text-[11px] text-slate-500 mt-2">
                    Delivers to: {store.deliveryDestinations.join(', ')}
                  </p>
                ) : null}
              </div>
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => onOpenSearch({ seller: store.name })}
                  className="font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
                >
                  Shop store listings →
                </button>
                <button
                  type="button"
                  onClick={onNavigateStores}
                  className="text-slate-600 hover:text-[#0f1111]"
                >
                  Store details
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
