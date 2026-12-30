import { useEffect, useMemo, useState } from 'react';
import { Search, SlidersHorizontal, MapPin, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';

type Product = {
  id: string; title: string; description?: string; imageUrl: string; images?: string[];
  price: number; currency: string; affiliateUrl: string; categoryName?: string;
  rating?: number | null; reviewCount?: number | null; shippingStatus?: string;
  shippingVerified?: boolean; shippingMessage?: string;
  shipsToDestination?: boolean; shippingCost?: number | null; shippingCurrency?: string;
  estimatedDeliveryMinDays?: number | null; estimatedDeliveryMaxDays?: number | null;
};
type Category = { categoryId: string; categoryName: string };
type SortMode = 'featured' | 'price-low' | 'price-high' | 'rating';
const PAGE_SIZE = 24;
const money = (price: number, currency: string) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD',
}).format(price);

export default function AurumAffiliateStore() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortMode>('featured');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minRating, setMinRating] = useState('');
  const [deliveryDays, setDeliveryDays] = useState('');
  const [freeShippingOnly, setFreeShippingOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Aurum | AliExpress finds for Rwanda';
    fetch('/api/aurum/categories').then(async (r) => {
      if (!r.ok) throw new Error('Categories are temporarily unavailable.');
      const data = await r.json();
      const rows = (data.categories ?? []) as Category[];
      setCategories(rows.filter((row) => row.categoryId && row.categoryName));
    }).catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true); setError('');
      const params = new URLSearchParams({ q: query, page: String(page) });
      if (category) params.set('category', category);
      if (minPrice.trim()) params.set('minPrice', minPrice);
      if (maxPrice.trim()) params.set('maxPrice', maxPrice);
      if (deliveryDays) params.set('deliveryDays', deliveryDays);
      params.set('sort', sort === 'price-low' ? 'SALE_PRICE_ASC' : sort === 'price-high' ? 'SALE_PRICE_DESC' : 'LAST_VOLUME_DESC');
      try {
        const response = await fetch(`/api/aurum/products?${params}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Products could not be loaded.');
        setProducts(data.products ?? []); setTotal(Number(data.total) || 0);
      } catch (err) {
        if (!controller.signal.aborted) { setProducts([]); setTotal(0); setError(err instanceof Error ? err.message : 'Products could not be loaded.'); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, category, page, minPrice, maxPrice, deliveryDays, sort]);

  async function openProduct(product: Product) {
    setSelected(product);
    try {
      const response = await fetch(`/api/aurum/products/${encodeURIComponent(product.id)}`);
      const data = await response.json();
      if (response.ok && data.product) {
        setSelected(data.product);
        setProducts((current) => current.map((item) => item.id === data.product.id ? { ...item, ...data.product } : item));
      }
    } catch { /* Keep the live search result available when details are rate limited. */ }
  }

  const visibleProducts = useMemo(() => {
    const min = minPrice.trim() ? Number(minPrice) : null;
    const max = maxPrice.trim() ? Number(maxPrice) : null;
    const rating = minRating ? Number(minRating) : null;
    const rows = products.filter((product) => {
      if (min !== null && Number.isFinite(min) && product.price < min) return false;
      if (max !== null && Number.isFinite(max) && product.price > max) return false;
      if (rating !== null && (product.rating == null || product.rating < rating)) return false;
      if (freeShippingOnly && !(product.shippingVerified && product.shippingStatus === 'FREE_TO_RWANDA')) return false;
      return true;
    });
    if (sort === 'price-low') return [...rows].sort((a, b) => a.price - b.price);
    if (sort === 'price-high') return [...rows].sort((a, b) => b.price - a.price);
    if (sort === 'rating') return [...rows].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    return rows;
  }, [products, minPrice, maxPrice, minRating, freeShippingOnly, sort]);

  const pages = Math.max(1, Math.min(100, Math.ceil(total / PAGE_SIZE)));
  const resetPage = () => setPage(1);
  const clearFilters = () => { setMinPrice(''); setMaxPrice(''); setMinRating(''); setDeliveryDays(''); setFreeShippingOnly(false); setSort('featured'); setPage(1); };

  return <main className="min-h-screen bg-[#eaeded] text-[#0f1111]">
    <header className="sticky top-0 z-40 text-white shadow-md">
      <div className="bg-[#131921]">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-3 px-3 py-2 lg:flex-nowrap lg:px-5">
          <a href="/" aria-label="Aurum home" className="shrink-0 rounded border border-transparent px-2 py-2 text-2xl font-bold tracking-[0.15em] hover:border-white">AURUM</a>
          <div className="hidden shrink-0 items-center gap-2 rounded border border-transparent px-2 py-1.5 text-sm lg:flex"><MapPin className="h-4 w-4" /><span><small className="block leading-3 text-slate-300">Deliver to</small><strong>Rwanda</strong></span></div>
          <form className="order-3 flex min-w-0 flex-1 overflow-hidden rounded-md focus-within:ring-2 focus-within:ring-amber-400 lg:order-none" onSubmit={(event) => event.preventDefault()}>
            <label className="sr-only" htmlFor="aurum-search">Search Aurum products</label>
            <input id="aurum-search" value={query} onChange={(e) => { setQuery(e.target.value); resetPage(); }} placeholder="Search products, brands and more" className="min-h-11 min-w-0 flex-1 bg-white px-4 text-sm text-slate-900 outline-none" />
            <button type="submit" aria-label="Search products" className="grid w-12 shrink-0 place-items-center bg-[#febd69] text-slate-900 hover:bg-[#f3a847]"><Search className="h-5 w-5" /></button>
          </form>
          <a href="/markethub" className="order-2 whitespace-nowrap rounded border border-transparent px-2 py-2 text-sm font-semibold hover:border-white lg:order-none">Rwanda MarketHub</a>
        </div>
      </div>
      <nav aria-label="Aurum departments" className="bg-[#232f3e]"><div className="mx-auto flex max-w-[1500px] items-center gap-1 overflow-x-auto px-3 py-2 text-sm lg:px-5">
        <span className="mr-2 flex shrink-0 items-center gap-1 font-semibold"><SlidersHorizontal className="h-4 w-4" /> Explore</span>
        {['All finds', 'Home & Living', 'Electronics', 'Fashion', 'Beauty', 'Tools', 'Sports', 'Toys'].map((label) => <button key={label} type="button" onClick={() => { setQuery(label === 'All finds' ? '' : label); setCategory(''); resetPage(); }} className="shrink-0 rounded border border-transparent px-3 py-1.5 hover:border-white">{label}</button>)}
      </div></nav>
    </header>

    <section className="mx-auto max-w-[1500px] px-3 pt-4 lg:px-5">
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#dbe7e8] via-[#f2eee5] to-[#f5dfc2] px-6 py-8 md:px-10 md:py-12">
        <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-900">Aurum · curated finds for Rwanda</p><h1 className="mt-2 text-3xl font-bold leading-tight md:text-5xl">Find something you’ll love.</h1><p className="mt-3 max-w-xl text-sm leading-6 text-slate-700 md:text-base">Browse live AliExpress offers and open the seller’s page for current price, delivery and checkout details.</p><p className="mt-4 inline-block rounded-md border border-amber-900/15 bg-white/75 px-3 py-2 text-xs leading-5 text-slate-700"><strong>Affiliate disclosure:</strong> Aurum may earn a commission from qualifying product links. AliExpress handles checkout, payment, delivery and returns.</p></div>
      </div>
    </section>

    <section className="mx-auto max-w-[1500px] px-3 pb-12 pt-5 lg:px-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white px-4 py-3 shadow-sm">
        <div><h2 className="text-lg font-bold">{query ? `Results for “${query}”` : 'Popular finds'}</h2><p className="text-xs text-slate-600">Live AliExpress affiliate listings · delivery and final price are confirmed by the seller</p></div>
        <div className="flex items-center gap-2"><button type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} className="flex items-center gap-2 rounded border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 lg:hidden"><SlidersHorizontal className="h-4 w-4" /> Filters</button><label className="flex items-center gap-2 text-sm"><span className="hidden sm:inline">Sort by</span><select value={sort} onChange={(e) => setSort(e.target.value as SortMode)} className="rounded border border-slate-300 bg-white px-2 py-2"><option value="featured">Featured</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="rating">Customer rating</option></select></label></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[245px_minmax(0,1fr)]">
        <aside className={`${filtersOpen ? 'block' : 'hidden'} h-fit rounded-lg bg-white p-4 shadow-sm lg:block`} aria-label="Product filters">
          <div className="mb-4 flex items-center justify-between"><h3 className="font-bold">Refine your search</h3><button type="button" onClick={clearFilters} className="text-xs font-semibold text-[#007185] hover:underline">Clear</button></div>
          <label htmlFor="aurum-category" className="mb-1 block text-sm font-semibold">Department</label>
          <select id="aurum-category" value={category} onChange={(e) => { setCategory(e.target.value); resetPage(); }} className="mb-5 min-h-10 w-full rounded border border-slate-300 bg-white px-2 text-sm"><option value="">All departments</option>{categories.map((item) => <option key={item.categoryId} value={item.categoryId}>{item.categoryName}</option>)}</select>
          <fieldset className="mb-5"><legend className="mb-2 text-sm font-semibold">Price (USD)</legend><div className="flex items-center gap-2"><label className="sr-only" htmlFor="aurum-min-price">Minimum price</label><input id="aurum-min-price" inputMode="decimal" value={minPrice} onChange={(e) => { setMinPrice(e.target.value); resetPage(); }} placeholder="Min" className="w-full rounded border border-slate-300 px-2 py-2 text-sm" /><span className="text-slate-400">–</span><label className="sr-only" htmlFor="aurum-max-price">Maximum price</label><input id="aurum-max-price" inputMode="decimal" value={maxPrice} onChange={(e) => { setMaxPrice(e.target.value); resetPage(); }} placeholder="Max" className="w-full rounded border border-slate-300 px-2 py-2 text-sm" /></div></fieldset>
          <label htmlFor="aurum-rating" className="mb-1 block text-sm font-semibold">Customer rating</label><select id="aurum-rating" value={minRating} onChange={(e) => setMinRating(e.target.value)} className="mb-5 min-h-10 w-full rounded border border-slate-300 bg-white px-2 text-sm"><option value="">Any rating</option><option value="4">4 stars & up</option><option value="4.5">4.5 stars & up</option></select>
          <label htmlFor="aurum-delivery" className="mb-1 block text-sm font-semibold">Estimated delivery</label><select id="aurum-delivery" value={deliveryDays} onChange={(e) => { setDeliveryDays(e.target.value); resetPage(); }} className="mb-5 min-h-10 w-full rounded border border-slate-300 bg-white px-2 text-sm"><option value="">Any estimate</option><option value="3">Within 3 days</option><option value="5">Within 5 days</option><option value="7">Within 7 days</option><option value="10">Within 10 days</option></select>
          <label className="flex cursor-pointer items-start gap-2 text-sm"><input type="checkbox" checked={freeShippingOnly} onChange={(e) => setFreeShippingOnly(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#007185]" /><span><strong className="block">Free shipping to Rwanda</strong><span className="text-xs leading-5 text-slate-600">Show only when AliExpress verifies it</span></span></label>
          {freeShippingOnly && <p className="mt-3 rounded bg-amber-50 p-2 text-xs leading-5 text-amber-900">Shipping is checked when you open a product. Search results remain unverified until checked, and only confirmed $0 shipping qualifies here.</p>}
        </aside>

        <div className="min-w-0">
          {loading && <p className="rounded-lg bg-white p-12 text-center text-slate-600">Finding live products…</p>}
          {!loading && error && <p role="status" className="rounded-lg bg-white p-8 text-center text-slate-600">{error}</p>}
          {!loading && !error && visibleProducts.length === 0 && <p className="rounded-lg bg-white p-10 text-center text-slate-600">No products match these filters on this page. Try clearing a filter or changing your search.</p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {!loading && visibleProducts.map((product) => <article key={product.id} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition hover:shadow-md">
              <button type="button" onClick={() => void openProduct(product)} className="flex flex-1 flex-col text-left" aria-label={`View ${product.title}`}>
                <div className="aspect-square w-full bg-slate-100"><img src={product.imageUrl} alt="" loading="lazy" className="h-full w-full object-contain mix-blend-multiply" /></div>
                <div className="flex flex-1 flex-col p-3"><p className="line-clamp-2 min-h-10 text-sm leading-5 text-[#0f1111]">{product.title}</p><p className="mt-2 text-lg font-bold">{money(product.price, product.currency)}</p>{product.rating != null && <p className="mt-1 text-xs text-amber-700">★ {product.rating.toFixed(1)}{product.reviewCount ? ` · ${product.reviewCount.toLocaleString()} reviews` : ''}</p>}<p className="mt-2 text-xs text-slate-600">{product.shippingVerified && product.shippingStatus === 'FREE_TO_RWANDA' ? 'Verified free shipping to Rwanda' : product.shippingVerified && product.shippingStatus === 'PAID_SHIPPING' ? `Shipping verified: ${money(product.shippingCost ?? 0, product.shippingCurrency ?? 'USD')}` : product.shippingVerified && product.shippingStatus === 'SHIPPING_UNAVAILABLE' ? 'Verified: does not ship to Rwanda' : 'Shipping to Rwanda: not checked yet'}</p></div>
              </button>
              <div className="px-3 pb-3"><a href={product.affiliateUrl} target="_blank" rel="sponsored noreferrer" className="flex min-h-9 items-center justify-center gap-1 rounded-full bg-[#ffd814] px-3 text-center text-xs font-semibold text-[#0f1111] hover:bg-[#f7ca00]">View on AliExpress <ExternalLink className="h-3.5 w-3.5" /></a></div>
            </article>)}
          </div>
          {!loading && !error && total > PAGE_SIZE && <nav aria-label="Product pages" className="mt-5 flex items-center justify-center gap-3 rounded-lg bg-white p-3"><button type="button" disabled={page <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))} className="flex items-center gap-1 rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-40"><ChevronLeft className="h-4 w-4" /> Previous</button><span className="text-sm text-slate-600">Page {page} of {pages}</span><button type="button" disabled={page >= pages} onClick={() => setPage((n) => Math.min(pages, n + 1))} className="flex items-center gap-1 rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-40">Next <ChevronRight className="h-4 w-4" /></button></nav>}
        </div>
      </div>
    </section>

    {selected && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-5" role="presentation" onClick={() => setSelected(null)}><section role="dialog" aria-modal="true" aria-labelledby="aurum-product-title" className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl md:p-7" onClick={(e) => e.stopPropagation()}><button type="button" onClick={() => setSelected(null)} className="float-right rounded p-2 text-slate-500 hover:bg-slate-100" aria-label="Close product details"><X className="h-5 w-5" /></button><div className="grid gap-6 md:grid-cols-2"><img src={selected.imageUrl} alt="" className="aspect-square w-full rounded-lg bg-slate-100 object-contain" /><div><p className="text-xs font-semibold uppercase tracking-widest text-[#007185]">{selected.categoryName || 'Aurum selection'}</p><h2 id="aurum-product-title" className="mt-3 text-2xl font-bold">{selected.title}</h2><p className="mt-4 text-2xl font-semibold">{money(selected.price, selected.currency)}</p><p className={`mt-4 rounded-md p-3 text-sm leading-6 ${selected.shippingVerified && selected.shippingStatus === 'FREE_TO_RWANDA' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-slate-700'}`}>{selected.shippingVerified && selected.shippingStatus === 'FREE_TO_RWANDA' ? 'Free shipping to Rwanda verified by AliExpress.' : selected.shippingVerified && selected.shippingStatus === 'PAID_SHIPPING' ? `Shipping to Rwanda verified at ${money(selected.shippingCost ?? 0, selected.shippingCurrency ?? 'USD')}.` : selected.shippingVerified && selected.shippingStatus === 'SHIPPING_UNAVAILABLE' ? 'AliExpress verified that this item does not ship to Rwanda.' : `${selected.shippingMessage || 'Shipping to Rwanda could not be verified.'} Confirm shipping and final price on AliExpress before ordering.`}{selected.estimatedDeliveryMinDays != null && ` Estimated delivery: ${selected.estimatedDeliveryMinDays}${selected.estimatedDeliveryMaxDays != null && selected.estimatedDeliveryMaxDays !== selected.estimatedDeliveryMinDays ? `–${selected.estimatedDeliveryMaxDays}` : ''} days.`}</p>{selected.description && <p className="mt-4 max-h-36 overflow-auto text-sm leading-6 text-slate-600">{selected.description}</p>}<a href={selected.affiliateUrl} target="_blank" rel="sponsored noreferrer" className="mt-5 flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#ffd814] px-4 text-center text-sm font-semibold text-[#0f1111] hover:bg-[#f7ca00]">Continue to AliExpress <ExternalLink className="h-4 w-4" /></a><p className="mt-3 text-xs leading-5 text-slate-500">Aurum may earn a commission from this affiliate link. Checkout, payment, shipping and returns are handled by AliExpress and the seller.</p></div></div></section></div>}

    <footer className="border-t border-slate-300 bg-[#232f3e] text-slate-200"><div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs"><span>Aurum is an AliExpress affiliate storefront. Product prices and availability can change.</span><a href="/markethub" className="font-semibold text-white underline decoration-slate-400 underline-offset-4">Visit Rwanda MarketHub <ChevronDown className="inline h-3 w-3 -rotate-90" /></a></div></footer>
  </main>;
}

