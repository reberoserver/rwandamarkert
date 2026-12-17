import { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  convertAmount,
  extractProductCardTelemetry,
  formatMoney,
  getCountryName,
} from '../utils/format.ts';
import { getStorefrontCopy, type StorefrontLanguage } from '../utils/i18n.ts';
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
  language: StorefrontLanguage;
  favoriteIds: string[];
  compareIds: string[];
  recentlyViewedIds: string[];
  loading: boolean;
  catalogVersion?: number;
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

function ScrollableRail({
  ariaLabel,
  leftPrefix,
  rightPrefix,
  children,
}: {
  ariaLabel: string;
  leftPrefix: string;
  rightPrefix: string;
  children: React.ReactNode;
}) {
  const railRef = useRef<HTMLDivElement>(null);

  function scrollByOffset(delta: number) {
    railRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  }

  return (
    <div className="relative group/rail">
      <button
        type="button"
        onClick={() => scrollByOffset(-520)}
        aria-label={`${leftPrefix} ${ariaLabel}`}
        className="hidden md:flex items-center justify-center w-9 h-16 bg-white/95 hover:bg-white border border-slate-300 shadow-md rounded text-slate-800 absolute left-1 top-1/2 -translate-y-1/2 z-10 opacity-0 group-hover/rail:opacity-100 focus:opacity-100 transition-opacity"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>

      <div
        ref={railRef}
        className="flex items-stretch gap-3.5 overflow-x-auto pb-2 rmh-rail-scroll"
      >
        {children}
      </div>

      <button
        type="button"
        onClick={() => scrollByOffset(520)}
        aria-label={`${rightPrefix} ${ariaLabel}`}
        className="hidden md:flex items-center justify-center w-9 h-16 bg-white/95 hover:bg-white border border-slate-300 shadow-md rounded text-slate-800 absolute right-1 top-1/2 -translate-y-1/2 z-10 opacity-0 group-hover/rail:opacity-100 focus:opacity-100 transition-opacity"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
}

export function HomePageView({
  items,
  categories,
  stores,
  countries,
  currencies,
  selectedCountry,
  selectedCurrency,
  language,
  favoriteIds,
  compareIds,
  recentlyViewedIds,
  loading,
  catalogVersion = 0,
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
  const [intlLoading, setIntlLoading] = useState(true);
  const [intelligence, setIntelligence] = useState<MarketIntelligenceDashboardPayload | null>(null);
  const copy = getStorefrontCopy(language);

  const activeCountryName = selectedCountry
    ? getCountryName(selectedCountry, countries, language)
    : copy.allAfrica;

  useEffect(() => {
    let active = true;
    const dest = selectedCountry || 'RW';
    setIntlLoading(true);

    fetch(
      `/api/imports/products?country=${encodeURIComponent(dest)}&currency=${encodeURIComponent(selectedCurrency)}&sort=best_value`,
      { cache: 'no-store' },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.items) {
          setIntlItems(json.items as InternationalCatalogItem[]);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setIntlLoading(false);
      });

    const intelParams = new URLSearchParams({
      country: selectedCountry || 'ALL',
      currency: selectedCurrency,
    });
    fetch(`/api/intelligence/dashboard?${intelParams.toString()}`, { cache: 'no-store' })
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
  }, [selectedCountry, selectedCurrency, catalogVersion]);

  const campaigns: HeroCampaign[] = useMemo(
    () => [
      {
        id: 'camp-kigali',
        eyebrow: `${activeCountryName} · ${copy.hero1Eyebrow}`,
        title: copy.hero1Title,
        subtitle: `${copy.hero1Subtitle} (${selectedCurrency}).`,
        ctaLabel: copy.hero1Cta,
        imageUrl: '/src/assets/images/hero_kigali_commerce_1797525952109.jpg',
        imageAlt: copy.hero1ImageAlt,
        action: () => onOpenSearch({ dealsOnly: true }),
      },
      {
        id: 'camp-tech',
        eyebrow: copy.hero2Eyebrow,
        title: copy.hero2Title,
        subtitle: copy.hero2Subtitle,
        ctaLabel: copy.hero2Cta,
        imageUrl: '/src/assets/images/hero_ea_tech_deals_1797535522490.jpg',
        imageAlt: copy.hero2ImageAlt,
        action: () => onOpenSearch({ category: 'smartphones' }),
      },
      {
        id: 'camp-solar',
        eyebrow: copy.hero3Eyebrow,
        title: copy.hero3Title,
        subtitle: copy.hero3Subtitle,
        ctaLabel: copy.hero3Cta,
        imageUrl: '/src/assets/images/hero_solar_home_hub_1797535523640.jpg',
        imageAlt: copy.hero3ImageAlt,
        action: onNavigateImports,
      },
    ],
    [activeCountryName, selectedCurrency, copy, onOpenSearch, onNavigateImports],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % campaigns.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [campaigns.length]);

  const activeCampaign = campaigns[heroIndex % campaigns.length];

  // Section C: Today's Deals (strictly verified originalPrice > currentPrice)
  const dealsItems = useMemo(
    () =>
      items.filter((item) =>
        item.listings.some((l) => l.originalPrice !== null && l.originalPrice > l.currentPrice),
      ),
    [items],
  );

  // Section D: Popular in Selected Country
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

  // Section G: Trending in East Africa
  const trendingEastAfrica = useMemo(() => {
    const crossIds = new Set(
      (intelligence?.crossCountryPriceDifferences ?? [])
        .filter((c) => c.byCountry.length >= 2)
        .map((c) => c.productId),
    );
    return [...items]
      .sort((a, b) => {
        const aCross = crossIds.has(a.product.id) ? 1 : 0;
        const bCross = crossIds.has(b.product.id) ? 1 : 0;
        if (aCross !== bCross) return bCross - aCross;
        return b.product.viewCount - a.product.viewCount;
      })
      .slice(0, 8);
  }, [items, intelligence]);

  // Section H: Recommended for You (strictly from genuine activity)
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

  // Section I: New Arrivals
  const newArrivals = useMemo(
    () =>
      [...items]
        .sort((a, b) => Date.parse(b.product.createdAt) - Date.parse(a.product.createdAt))
        .slice(0, 8),
    [items],
  );

  // Section J: Popular Brands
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

  // Section B: 4-Column Department Quad Cards
  const departmentQuadCards = useMemo(() => {
    const findImageForCategory = (slug: string, fallback: string) => {
      const cat = categories.find((c) => c.slug === slug);
      const match = cat ? items.find((i) => i.product.categoryId === cat.id) : undefined;
      return match?.product.images[0] || fallback;
    };

    return [
      {
        title: copy.quadPhonesTitle,
        subtitle: copy.quadPhonesSub,
        cards: [
          {
            label: copy.electronics,
            img: findImageForCategory('smartphones', '/src/assets/images/prod_samsung_s24_1797525952153.jpg'),
            action: () => onOpenSearch({ category: 'smartphones' }),
          },
          {
            label: copy.phonesAndComputers,
            img: findImageForCategory('laptops', '/src/assets/images/prod_macbook_pro_1797525953140.jpg'),
            action: () => onOpenSearch({ category: 'laptops' }),
          },
          {
            label: copy.audioLabel,
            img: findImageForCategory('audio', '/src/assets/images/prod_sony_headphones_1797525950526.jpg'),
            action: () => onOpenSearch({ category: 'audio' }),
          },
          {
            label: copy.homeAndKitchen,
            img: findImageForCategory('home-appliances', '/src/assets/images/import_mini_projector_1797531195828.jpg'),
            action: () => onOpenSearch({ category: 'home-appliances' }),
          },
        ],
        ctaLabel: copy.quadPhonesCta,
        onCta: () => onOpenSearch({}),
      },
      {
        title: copy.quadEnergyTitle,
        subtitle: copy.quadEnergySub,
        cards: [
          {
            label: copy.solarBackupLabel,
            img: findImageForCategory('solar-energy', '/src/assets/images/prod_solar_inverter_1797525950401.jpg'),
            action: () => onOpenSearch({ category: 'solar-energy' }),
          },
          {
            label: copy.rwandaCoffeeLabel,
            img: findImageForCategory('rwanda-origin', '/src/assets/images/prod_rwanda_coffee_1797525950069.jpg'),
            action: () => onOpenSearch({ category: 'rwanda-origin' }),
          },
          {
            label: copy.ganChargersLabel,
            img: '/src/assets/images/import_gan_charger_1797531194633.jpg',
            action: onNavigateImports,
          },
          {
            label: copy.wearablesLabel,
            img: '/src/assets/images/import_smartwatch_pro_1797531193868.jpg',
            action: onNavigateImports,
          },
        ],
        ctaLabel: copy.quadEnergyCta,
        onCta: () => onOpenSearch({}),
      },
      {
        title: `${copy.quadDealsTitle} (${dealsItems.length})`,
        subtitle: copy.quadDealsSub,
        singleHero: dealsItems[0]?.product.images[0] || '/src/assets/images/prod_samsung_s24_1797525952153.jpg',
        singleCaption: dealsItems[0]
          ? `${dealsItems[0].product.name} — ${
              dealsItems[0].analytics.cheapestPrice !== null
                ? formatMoney(dealsItems[0].analytics.cheapestPrice, selectedCurrency, currencies)
                : ''
            }`
          : copy.todaysDealsSubtitle,
        ctaLabel: copy.quadDealsCta,
        onCta: () => onOpenSearch({ dealsOnly: true }),
      },
      {
        title: copy.quadImportsTitle,
        subtitle: `${copy.quadImportsSub} ${activeCountryName}`,
        singleHero: '/src/assets/images/imports_hero_logistics_1797531193716.jpg',
        singleCaption: `${intlItems.length} ${copy.globalSupplierItemsLabel}`,
        ctaLabel: copy.quadImportsCta,
        onCta: onNavigateImports,
      },
    ];
  }, [categories, items, dealsItems, intlItems.length, activeCountryName, selectedCurrency, currencies, copy, onOpenSearch, onNavigateImports]);

  return (
    <div className="space-y-5 sm:space-y-6 pb-8">
      {/* SECTION A — Hero Promotion (Full-Width Carousel with High-Contrast Scrim) */}
      <section
        aria-label={copy.featuredPromotionsAria}
        className="relative bg-[#131921] rounded-md overflow-hidden border border-slate-300 shadow-xs"
      >
        <div className="relative min-h-[345px] sm:h-[360px] lg:h-[400px] w-full flex items-center">
          <img
            src={activeCampaign.imageUrl}
            alt={activeCampaign.imageAlt}
            width={1440}
            height={400}
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#0f141b]/95 via-[#131921]/82 to-[#131921]/30"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-2xl px-10 sm:px-14 pt-6 pb-12 sm:py-0 space-y-2.5 sm:space-y-3 text-white">
            <p className="text-[11px] sm:text-xs font-semibold tracking-wide text-[#febd69]">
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
                className="px-3.5 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-white bg-black/35 hover:bg-black/55 border border-white/40 rounded transition-colors"
              >
                {copy.compareRegionalPrices}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHeroIndex((prev) => (prev - 1 + campaigns.length) % campaigns.length)}
            aria-label={copy.previousCampaignAria}
            className="absolute left-1.5 sm:left-2 top-1/2 -translate-y-1/2 z-10 w-8 sm:w-9 h-12 sm:h-14 bg-black/45 hover:bg-black/70 text-white rounded flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setHeroIndex((prev) => (prev + 1) % campaigns.length)}
            aria-label={copy.nextCampaignAria}
            className="absolute right-1.5 sm:right-2 top-1/2 -translate-y-1/2 z-10 w-8 sm:w-9 h-12 sm:h-14 bg-black/45 hover:bg-black/70 text-white rounded flex items-center justify-center transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2">
            {campaigns.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                aria-label={`${copy.viewCampaignAriaPrefix} ${idx + 1}: ${c.title}`}
                onClick={() => setHeroIndex(idx)}
                className={`h-2 rounded-sm transition-all ${
                  heroIndex === idx ? 'w-6 bg-[#febd69]' : 'w-2 bg-white/55 hover:bg-white/85'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* SECTION B — Category Shopping Grid (Consistent 4-Column Department Cards) */}
      <section aria-label={copy.shopByDepartmentAria} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {departmentQuadCards.map((card) => (
          <div
            key={card.title}
            className="bg-white border border-slate-200 rounded p-4 flex flex-col justify-between gap-3 h-full"
          >
            <div>
              <h2 className="text-base font-bold text-[#0f1111] leading-snug">{card.title}</h2>
              <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">{card.subtitle}</p>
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
                        width={320}
                        height={240}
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
                className="text-left group space-y-2 focus-visible:outline-none flex-1 flex flex-col justify-between"
              >
                <div className="aspect-[4/3] bg-[#f7f8f8] rounded-sm overflow-hidden border border-slate-100 w-full">
                  <img
                    src={card.singleHero}
                    alt={card.title}
                    width={480}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                  />
                </div>
                <p className="text-xs text-slate-700 line-clamp-2 min-h-[2rem]">{card.singleCaption}</p>
              </button>
            )}

            <button
              type="button"
              onClick={card.onCta}
              className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline text-left inline-flex items-center gap-1 pt-1"
            >
              {card.ctaLabel}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </section>

      {/* SECTION C — Today's Deals (Horizontal Scrolling Rail) */}
      <section aria-label={copy.todaysDeals} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-lg font-bold text-[#0f1111]">{copy.todaysDeals}</h2>
            <span className="text-xs text-slate-600">{copy.todaysDealsSubtitle}</span>
          </div>
          <button
            type="button"
            onClick={() => onOpenSearch({ dealsOnly: true })}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.seeAllDeals}
          </button>
        </div>

        {loading ? (
          <div className="flex gap-4 overflow-hidden">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="w-60 h-72 bg-slate-100 rounded animate-pulse shrink-0" />
            ))}
          </div>
        ) : dealsItems.length === 0 ? (
          <div className="bg-[#f7f8f8] border border-slate-200 rounded p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <p className="text-slate-600">{copy.noResultsTitle} ({activeCountryName})</p>
            <button
              type="button"
              onClick={() => onOpenSearch({})}
              className="text-[#007185] font-semibold hover:underline"
            >
              {copy.browseFullCatalog} →
            </button>
          </div>
        ) : (
          <ScrollableRail
            ariaLabel={copy.todaysDeals}
            leftPrefix={copy.scrollLeftAriaPrefix}
            rightPrefix={copy.scrollRightAriaPrefix}
          >
            {dealsItems.map((item) => {
              const cardMeta = extractProductCardTelemetry(item.listings, language);
              return (
                <ProductCard
                  key={item.product.id}
                  layout="rail"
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
          </ScrollableRail>
        )}
      </section>

      {/* SECTION D — Popular in Selected Country / Rwanda */}
      <section aria-label={`${copy.popularInPrefix} ${activeCountryName}`} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-lg font-bold text-[#0f1111]">
              {copy.popularInPrefix} {activeCountryName}
            </h2>
            <span className="text-xs text-slate-600">{copy.popularSubtitle}</span>
          </div>
          <button
            type="button"
            onClick={() => onOpenSearch({ sort: 'popular' })}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.viewFullCatalog} ({items.length})
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-80 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : popularInCountryItems.length === 0 ? (
          <div className="bg-[#f7f8f8] border border-slate-200 rounded p-6 text-center space-y-2 text-xs">
            <p className="font-semibold text-[#0f1111]">{copy.noResultsTitle} ({activeCountryName})</p>
            <p className="text-slate-600">{copy.noResultsSubtitle}</p>
            <button
              type="button"
              onClick={() => onOpenSearch({})}
              className="px-3.5 py-1.5 font-semibold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded"
            >
              {copy.browseFullCatalog}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {popularInCountryItems.slice(0, 8).map((item) => {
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
        )}
      </section>

      {/* SECTION E — Compare Prices Across Sellers */}
      <section aria-label={copy.compareSellersTitle} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <Scale className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">{copy.compareSellersTitle}</h2>
            <span className="text-xs text-slate-600">{copy.compareSellersSubtitle}</span>
          </div>
          <button
            type="button"
            onClick={onNavigateCompare}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.openSideBySide}
          </button>
        </div>

        {multiSellerCompareItems.length === 0 ? (
          <div className="bg-[#f7f8f8] border border-slate-200 rounded p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <p className="text-slate-600">{copy.noResultsTitle} ({activeCountryName})</p>
            <button
              type="button"
              onClick={onNavigateCompare}
              className="text-[#007185] font-semibold hover:underline"
            >
              {copy.openSideBySide} →
            </button>
          </div>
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
                        {analytics.priceSpreadPercent}%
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
                        {listings.length} {copy.offersLabel} · {copy.avgLabel}{' '}
                        {analytics.averagePrice !== null
                          ? formatMoney(analytics.averagePrice, selectedCurrency, currencies)
                          : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product.id)}
                        className="font-semibold text-[#007185] hover:underline"
                      >
                        {copy.compareOffersBtn} →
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
      <section aria-label={copy.internationalImports} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <Globe className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">{copy.internationalImports}</h2>
            <span className="text-xs text-slate-600">{copy.intlImportsSubtitle}</span>
          </div>
          <button
            type="button"
            onClick={onNavigateImports}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.exploreIntlImports} ({intlItems.length})
          </button>
        </div>

        {intlLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="w-60 h-72 bg-slate-100 rounded animate-pulse shrink-0" />
            ))}
          </div>
        ) : intlItems.length === 0 ? (
          <div className="bg-[#f7f8f8] border border-slate-200 rounded p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <p className="text-slate-600">{copy.noResultsTitle} ({activeCountryName})</p>
            <button
              type="button"
              onClick={onNavigateImports}
              className="text-[#007185] font-semibold hover:underline"
            >
              {copy.exploreIntlImports} →
            </button>
          </div>
        ) : (
          <ScrollableRail
            ariaLabel={copy.internationalImports}
            leftPrefix={copy.scrollLeftAriaPrefix}
            rightPrefix={copy.scrollRightAriaPrefix}
          >
            {intlItems.slice(0, 8).map((item) => (
              <div
                key={item.product.id}
                className="w-[244px] sm:w-[256px] shrink-0 border border-slate-200 rounded bg-white flex flex-col justify-between hover:border-slate-300 h-full"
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
                        DEMO
                      </span>
                    ) : null}
                  </button>
                  <div className="p-3 space-y-1">
                    <p className="text-[11px] text-sky-800 font-medium truncate">
                      {item.supplier.name} · {item.product.categoryName}
                    </p>
                    <h3 className="text-sm font-medium text-[#0f1111] line-clamp-2 leading-snug min-h-[2.5rem]">
                      <button type="button" onClick={onNavigateImports} className="text-left hover:text-[#c7511f]">
                        {item.product.title}
                      </button>
                    </h3>
                    {item.product.rating !== null ? (
                      <div className="flex items-center gap-1 text-xs text-slate-700 tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-[#ffa41c] text-[#de7921]" />
                        <span className="font-medium">{item.product.rating.toFixed(1)}</span>
                        {item.product.orderVolume ? (
                          <span className="text-slate-500">({item.product.orderVolume})</span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="pt-1 tabular-nums">
                      <p className="text-base font-bold text-[#0f1111]">
                        {formatMoney(item.convertedPrice, item.displayCurrency, currencies)}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {copy.estLandedLabel} {formatMoney(item.landedCost.totalIndicativeCostConverted, item.displayCurrency, currencies)}
                      </p>
                      {item.shipping.shippingVerified && item.shipping.freeShippingEligible ? (
                        <p className="text-[11px] font-semibold text-[#007600]">{copy.verifiedFreeShipping}</p>
                      ) : item.shipping.estimatedDeliveryMinDays ? (
                        <p className="text-[11px] text-slate-500">
                          {item.shipping.estimatedDeliveryMinDays}-{item.shipping.estimatedDeliveryMaxDays}d
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="px-3 pb-3">
                  <button
                    type="button"
                    onClick={onNavigateImports}
                    className="w-full py-1.5 text-xs font-semibold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded transition-colors"
                  >
                    {copy.quadImportsCta}
                  </button>
                </div>
              </div>
            ))}
          </ScrollableRail>
        )}
      </section>

      {/* SECTION G — Trending in East Africa */}
      <section aria-label={copy.trendingEATitle} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <TrendingUp className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">{copy.trendingEATitle}</h2>
            <span className="text-xs text-slate-600">{copy.trendingEASubtitle}</span>
          </div>
          <button
            type="button"
            onClick={onNavigateIntelligence}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.openIntelDashboard}
          </button>
        </div>

        {trendingEastAfrica.length === 0 ? (
          <p className="text-xs text-slate-600">{copy.noResultsTitle}</p>
        ) : (
          <ScrollableRail
            ariaLabel={copy.trendingEATitle}
            leftPrefix={copy.scrollLeftAriaPrefix}
            rightPrefix={copy.scrollRightAriaPrefix}
          >
            {trendingEastAfrica.map((item) => {
              const cardMeta = extractProductCardTelemetry(item.listings, language);
              return (
                <ProductCard
                  key={item.product.id}
                  layout="rail"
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
          </ScrollableRail>
        )}
      </section>

      {/* SECTION H — Recommended for You */}
      <section aria-label={copy.recommendedTitle} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <h2 className="text-lg font-bold text-[#0f1111]">{copy.recommendedTitle}</h2>
          {recommendedItems.length > 0 ? (
            <span className="text-xs text-slate-600">{copy.recommendedSubtitle}</span>
          ) : null}
        </div>

        {recommendedItems.length > 0 ? (
          <ScrollableRail
            ariaLabel={copy.recommendedTitle}
            leftPrefix={copy.scrollLeftAriaPrefix}
            rightPrefix={copy.scrollRightAriaPrefix}
          >
            {recommendedItems.map((item) => {
              const cardMeta = extractProductCardTelemetry(item.listings, language);
              return (
                <ProductCard
                  key={item.product.id}
                  layout="rail"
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
          </ScrollableRail>
        ) : (
          <div className="py-4 px-4 bg-[#f7f8f8] border border-slate-200 rounded flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-700">
              {isAuthenticated ? copy.recommendedSignedInEmpty : copy.recommendedGuestEmpty}
            </p>
            {!isAuthenticated ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-4 py-1.5 text-xs font-bold text-[#0f1111] bg-[#ffd814] hover:bg-[#f7ca00] border border-[#fcd200] rounded whitespace-nowrap shrink-0"
              >
                {copy.signInForPicks}
              </button>
            ) : null}
          </div>
        )}
      </section>

      {/* SECTION I — New Arrivals */}
      <section aria-label={copy.newArrivalsTitle} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <h2 className="text-lg font-bold text-[#0f1111]">{copy.newArrivalsTitle}</h2>
          <button
            type="button"
            onClick={() => onOpenSearch({ sort: 'newest' })}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.browseNewest}
          </button>
        </div>

        {newArrivals.length === 0 ? (
          <p className="text-xs text-slate-600">{copy.noResultsTitle}</p>
        ) : (
          <ScrollableRail
            ariaLabel={copy.newArrivalsTitle}
            leftPrefix={copy.scrollLeftAriaPrefix}
            rightPrefix={copy.scrollRightAriaPrefix}
          >
            {newArrivals.map((item) => {
              const cardMeta = extractProductCardTelemetry(item.listings, language);
              return (
                <ProductCard
                  key={item.product.id}
                  layout="rail"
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
          </ScrollableRail>
        )}
      </section>

      {/* SECTION J — Popular Brands (Brand names strictly untranslated) */}
      <section aria-label={copy.popularBrandsTitle} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <h2 className="text-lg font-bold text-[#0f1111]">{copy.popularBrandsTitle}</h2>
          <span className="text-xs text-slate-600">{copy.popularBrandsSubtitle}</span>
        </div>

        {popularBrands.length === 0 ? (
          <p className="text-xs text-slate-600">{copy.noResultsTitle}</p>
        ) : (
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
                  <p className="text-[11px] text-slate-600 tabular-nums">{b.productCount} {copy.skuWord}</p>
                  {b.minPrice !== null ? (
                    <p className="text-[11px] font-semibold text-[#007185] tabular-nums">
                      {formatMoney(b.minPrice, selectedCurrency, currencies)}
                    </p>
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* SECTION K — Featured Verified Vendor Stores */}
      <section aria-label={copy.verifiedStoresTitle} className="bg-white border border-slate-200 rounded p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <StoreIcon className="w-4 h-4 text-[#007185] self-center shrink-0" />
            <h2 className="text-lg font-bold text-[#0f1111]">{copy.verifiedStoresTitle}</h2>
            <span className="text-xs text-slate-600">{copy.verifiedStoresSubtitle}</span>
          </div>
          <button
            type="button"
            onClick={onNavigateStores}
            className="text-xs font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
          >
            {copy.viewRegistry} ({stores.length})
          </button>
        </div>

        {stores.length === 0 ? (
          <p className="text-xs text-slate-600">{copy.noResultsTitle}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {stores.map((store) => (
              <div
                key={store.id}
                className="border border-slate-200 rounded p-4 flex flex-col justify-between gap-3 bg-[#fafafa]"
              >
                <div>
                  <p className="text-[11px] font-semibold text-[#007600]">
                    {store.locationLabel} ({store.countryCode})
                  </p>
                  <h3 className="text-sm font-bold text-[#0f1111] mt-1">{store.name}</h3>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">{store.description}</p>
                  {store.deliveryDestinations.length > 0 ? (
                    <p className="text-[11px] text-slate-500 mt-2">
                      {copy.deliversToPrefix}: {store.deliveryDestinations.join(', ')}
                    </p>
                  ) : null}
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenSearch({ seller: store.name })}
                    className="font-semibold text-[#007185] hover:text-[#c7511f] hover:underline"
                  >
                    {copy.shopStoreListings} →
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateStores}
                    className="text-slate-600 hover:text-[#0f1111]"
                  >
                    {copy.storeDetails}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
