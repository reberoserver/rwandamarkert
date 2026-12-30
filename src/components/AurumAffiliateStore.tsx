import { useEffect, useState } from 'react';

type Product = {
  id: string; title: string; description?: string; imageUrl: string; images?: string[];
  price: number; currency: string; affiliateUrl: string; categoryName?: string;
  rating?: number | null; reviewCount?: number | null; shippingStatus?: string;
  shippingVerified?: boolean; shippingMessage?: string;
};
type Category = { categoryId: string; categoryName: string };

const money = (price: number, currency: string) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD',
}).format(price);

export default function AurumAffiliateStore() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { fetch('/api/aurum/categories').then(async (r) => {
    if (!r.ok) throw new Error('Categories are temporarily unavailable.');
    const data = await r.json(); setCategories(data.categories ?? []);
  }).catch(() => setCategories([])); }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true); setError('');
      const params = new URLSearchParams({ q: query, page: '1' });
      if (category) params.set('category', category);
      try {
        const response = await fetch(`/api/aurum/products?${params}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Products could not be loaded.');
        setProducts(data.products ?? []);
      } catch (err) {
        if (!controller.signal.aborted) { setProducts([]); setError(err instanceof Error ? err.message : 'Products could not be loaded.'); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, category]);

  async function openProduct(product: Product) {
    setSelected(product);
    try {
      const response = await fetch(`/api/aurum/products/${encodeURIComponent(product.id)}`);
      const data = await response.json();
      if (response.ok && data.product) setSelected(data.product);
    } catch { /* Existing live search result remains usable. */ }
  }

  return <main className="min-h-screen bg-[#fbfaf7] text-stone-900">
    <div className="border-b border-amber-900/10 bg-white"><div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5">
      <a href="/aurum" className="text-2xl font-semibold tracking-[0.22em] text-stone-900">AURUM</a>
      <span className="text-xs uppercase tracking-[0.18em] text-stone-500">Curated finds Â· Rwanda</span>
    </div></div>
    <section className="mx-auto max-w-7xl px-5 pb-8 pt-12 md:pt-16">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-800">Discover something worth keeping</p>
      <h1 className="mt-3 max-w-3xl text-4xl font-medium leading-tight md:text-6xl">Thoughtful finds for everyday living.</h1>
      <p className="mt-4 max-w-xl text-base leading-7 text-stone-600">Explore products from AliExpress selected for Aurum shoppers in Rwanda.</p>
      <p className="mt-5 max-w-3xl rounded-lg border border-amber-800/15 bg-amber-50/70 px-4 py-3 text-sm leading-6 text-stone-700"><strong>Affiliate disclosure:</strong> Aurum may earn a commission when you buy through product links. Your price is set by AliExpress. Aurum does not take payment or fulfill orders.</p>
    </section>
    <section className="mx-auto max-w-7xl px-5 pb-16">
      <div className="mb-7 flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="aurum-search">Search products</label>
        <input id="aurum-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className="min-h-12 flex-1 rounded-lg border border-stone-300 bg-white px-4 outline-none focus:border-amber-700" />
        <label className="sr-only" htmlFor="aurum-category">Category</label>
        <select id="aurum-category" value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-12 rounded-lg border border-stone-300 bg-white px-4 sm:min-w-56">
          <option value="">All categories</option>{categories.map((item) => <option key={item.categoryId} value={item.categoryId}>{item.categoryName}</option>)}
        </select>
      </div>
      {loading && <p className="py-12 text-center text-stone-500">Finding productsâ€¦</p>}
      {!loading && error && <p role="status" className="rounded-lg bg-white p-8 text-center text-stone-600">{error}</p>}
      {!loading && !error && products.length === 0 && <p className="rounded-lg bg-white p-8 text-center text-stone-600">No affiliate products found. Try another search.</p>}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((product) => <article key={product.id} className="overflow-hidden rounded-xl border border-stone-200 bg-white">
          <button onClick={() => void openProduct(product)} className="block w-full text-left" aria-label={`View ${product.title}`}>
            <div className="aspect-square bg-stone-100"><img src={product.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" /></div>
            <div className="p-4"><h2 className="line-clamp-2 min-h-12 text-sm font-medium leading-6">{product.title}</h2><p className="mt-3 text-lg font-semibold">{money(product.price, product.currency)}</p></div>
          </button>
          <div className="px-4 pb-4"><a href={product.affiliateUrl} target="_blank" rel="sponsored noreferrer" className="block rounded-md bg-stone-900 px-4 py-3 text-center text-sm font-medium text-white hover:bg-stone-700">View on AliExpress â†—</a></div>
        </article>)}
      </div>
    </section>
    {selected && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5" role="presentation" onClick={() => setSelected(null)}>
      <section role="dialog" aria-modal="true" aria-labelledby="aurum-product-title" className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl md:p-7" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => setSelected(null)} className="float-right rounded px-3 py-1 text-2xl text-stone-500" aria-label="Close product details">Ã—</button>
        <div className="grid gap-6 md:grid-cols-2"><img src={selected.imageUrl} alt="" className="aspect-square w-full rounded-lg bg-stone-100 object-cover" />
          <div><p className="text-xs uppercase tracking-widest text-amber-800">{selected.categoryName || 'Aurum selection'}</p><h2 id="aurum-product-title" className="mt-3 text-2xl font-medium">{selected.title}</h2><p className="mt-4 text-xl font-semibold">{money(selected.price, selected.currency)}</p>
            {selected.description && <p className="mt-4 max-h-36 overflow-auto text-sm leading-6 text-stone-600">{selected.description}</p>}
            <p className="mt-4 rounded-md bg-stone-50 p-3 text-sm text-stone-600">{selected.shippingVerified ? 'Shipping details verified by AliExpress.' : 'Shipping to Rwanda is currently unverified. Confirm delivery options on AliExpress before ordering.'}</p>
            <a href={selected.affiliateUrl} target="_blank" rel="sponsored noreferrer" className="mt-5 block rounded-md bg-stone-900 px-4 py-3 text-center text-sm font-medium text-white">Continue to AliExpress â†—</a>
            <p className="mt-3 text-xs leading-5 text-stone-500">Aurum may earn a commission from this link. Checkout, payment, delivery and returns are handled by AliExpress and the seller.</p>
          </div>
        </div>
      </section>
    </div>}
    <footer className="border-t border-stone-200 bg-white"><div className="mx-auto max-w-7xl px-5 py-7 text-xs leading-5 text-stone-500">Aurum is an AliExpress affiliate storefront. Product prices and availability can change. Review final price, shipping, delivery estimates and seller terms on AliExpress. Aurum does not process orders.</div></footer>
  </main>;
}

