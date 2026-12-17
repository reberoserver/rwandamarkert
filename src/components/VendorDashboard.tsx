import { useState } from 'react';
import { Upload, Plus, Store as StoreIcon, CheckCircle2 } from 'lucide-react';
import type {
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  ListingType,
  OrderRecord,
  ProductCondition,
  ProductListing,
  PublicUser,
  Store,
  SubscriptionPlan,
  Vendor,
} from '../../shared/types.ts';
import { formatListingTypeLabel, formatMoney } from '../utils/format.ts';

interface VendorDashboardProps {
  user: PublicUser | null;
  vendor: Vendor | null;
  store: Store | null;
  vendorListings: ProductListing[];
  vendorOrders: OrderRecord[];
  categories: Category[];
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  subscriptionPlans: SubscriptionPlan[];
  authToken: string | null;
  onRequireAuth: () => void;
  onRefreshData: () => Promise<void>;
}

type VendorTab = 'overview' | 'store' | 'products' | 'csv' | 'orders' | 'plans';

const SAMPLE_CSV = [
  'title,brand,category,price,currency,condition,stock,url,description,listing_type,available_countries,delivery_destinations',
  '"Infinix Note 40 Pro 256GB",Infinix,smartphones,385000,RWF,new,18,https://kigaliheightstech.rw/infinix-note-40-pro,"AMOLED 120Hz display 256GB storage dual SIM",local_stock,"RW|BI","Kigali City|Bujumbura"',
  '"HP EliteBook 840 G10 i7 16GB 512GB",HP,laptops,1290000,RWF,new,6,https://kigaliheightstech.rw/hp-840-g10,"14-inch business ultrabook Intel Core i7 16GB RAM 512GB SSD",cross_border,"RW|KE|UG|BI|CD","Kigali City|Nairobi|Kampala|Goma"',
].join('\n');

export function VendorDashboard({
  user,
  vendor,
  store,
  vendorListings,
  vendorOrders,
  categories,
  countries,
  currencies,
  subscriptionPlans,
  authToken,
  onRequireAuth,
  onRefreshData,
}: VendorDashboardProps) {
  const [tab, setTab] = useState<VendorTab>('overview');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enabledCountries =
    countries.filter((c) => c.isEnabled).length > 0
      ? countries.filter((c) => c.isEnabled)
      : ([
          { code: 'RW', name: 'Rwanda', defaultCurrency: 'RWF' },
          { code: 'KE', name: 'Kenya', defaultCurrency: 'KES' },
          { code: 'UG', name: 'Uganda', defaultCurrency: 'UGX' },
          { code: 'TZ', name: 'Tanzania', defaultCurrency: 'TZS' },
          { code: 'BI', name: 'Burundi', defaultCurrency: 'BIF' },
          { code: 'CD', name: 'Democratic Republic of Congo', defaultCurrency: 'CDF' },
        ] as Pick<CountryRegion, 'code' | 'name' | 'defaultCurrency'>[]);

  // Store registration state
  const [businessName, setBusinessName] = useState(vendor?.businessName ?? '');
  const [storeName, setStoreName] = useState(store?.name ?? '');
  const [registrationNumber, setRegistrationNumber] = useState(vendor?.registrationNumber ?? '');
  const [contactPhone, setContactPhone] = useState(vendor?.contactPhone ?? '+250 788 000 000');
  const [city, setCity] = useState(vendor?.city ?? 'Kigali');
  const [countryCode, setCountryCode] = useState<CountryCode>(vendor?.countryCode ?? 'RW');
  const [supportedCountries, setSupportedCountries] = useState<CountryCode[]>(
    vendor?.supportedCountries?.length ? vendor.supportedCountries : [vendor?.countryCode ?? 'RW'],
  );
  const [crossBorderEnabled, setCrossBorderEnabled] = useState<boolean>(
    vendor?.crossBorderEnabled ?? false,
  );
  const [storeDestinationsText, setStoreDestinationsText] = useState(
    store?.deliveryDestinations?.join(', ') ?? 'Kigali City, Huye, Musanze',
  );
  const [websiteUrl, setWebsiteUrl] = useState(store?.websiteUrl ?? 'https://kigaliheightstech.rw');
  const [storeDesc, setStoreDesc] = useState(store?.description ?? '');

  // Single product upload state
  const [prodName, setProdName] = useState('');
  const [prodBrand, setProdBrand] = useState('');
  const [prodCategory, setProdCategory] = useState(categories[0]?.id ?? 'cat-smartphones');
  const [prodPrice, setProdPrice] = useState('');
  const [prodCurrency, setProdCurrency] = useState<CurrencyCode>('RWF');
  const [prodCondition, setProdCondition] = useState<ProductCondition>('new');
  const [prodStock, setProdStock] = useState('10');
  const [prodListingType, setProdListingType] = useState<ListingType>('local_stock');
  const [prodCountries, setProdCountries] = useState<CountryCode[]>(
    vendor?.supportedCountries?.length ? vendor.supportedCountries : [vendor?.countryCode ?? 'RW'],
  );
  const [prodDestinationsText, setProdDestinationsText] = useState(
    store?.deliveryDestinations?.join(', ') ?? 'Kigali City',
  );
  const [prodUrl, setProdUrl] = useState(store?.websiteUrl ?? 'https://kigaliheightstech.rw');
  const [prodDesc, setProdDesc] = useState('');

  // CSV Import
  const [csvText, setCsvText] = useState(SAMPLE_CSV);

  if (!user || !authToken || (user.role !== 'vendor' && user.role !== 'admin' && user.role !== 'super_admin')) {
    return (
      <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">Vendor & Store Management Portal</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Sign in with a Vendor account or use the Demo Vendor evaluation session to manage store verification, upload products, run bulk CSV imports, and update prices.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          Sign In as Vendor
        </button>
      </div>
    );
  }

  function toggleCountryInList(list: CountryCode[], target: CountryCode): CountryCode[] {
    if (list.includes(target)) {
      const next = list.filter((c) => c !== target);
      return next.length > 0 ? next : [target];
    }
    return [...list, target];
  }

  async function saveStoreProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const deliveryDestinations = storeDestinationsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const resp = await fetch('/api/vendor/store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          businessName,
          storeName,
          registrationNumber,
          contactPhone,
          city,
          countryCode,
          supportedCountries: Array.from(new Set([countryCode, ...supportedCountries])),
          crossBorderEnabled,
          deliveryDestinations,
          websiteUrl,
          description: storeDesc,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save store.');
      await onRefreshData();
      setFeedback('Store profile saved and submitted for verification.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save store.');
    }
  }

  async function createProduct(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const deliveryDestinations = prodDestinationsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const resp = await fetch('/api/vendor/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          name: prodName,
          brand: prodBrand,
          categoryId: prodCategory,
          price: Number(prodPrice),
          currencyCode: prodCurrency,
          condition: prodCondition,
          stockQuantity: Number(prodStock),
          productUrl: prodUrl,
          description: prodDesc,
          listingType: prodListingType,
          availableCountries: prodCountries,
          deliveryDestinations,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to publish product.');
      setProdName('');
      setProdBrand('');
      setProdPrice('');
      setProdDesc('');
      await onRefreshData();
      setFeedback(`Published "${json.product.name}" to the marketplace.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish product.');
    }
  }

  async function runCsvImport(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/vendor/import-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ csvText }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'CSV import failed.');
      await onRefreshData();
      setFeedback(
        `Imported ${json.importedCount} product listings.${
          json.errors?.length ? ` (${json.errors.length} row warnings)` : ''
        }`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed.');
    }
  }

  async function updateListingInline(listingId: string, price: number, stock: number) {
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch(`/api/vendor/listings/${encodeURIComponent(listingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ currentPrice: price, stockQuantity: stock }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Update failed.');
      await onRefreshData();
      setFeedback('Updated price and inventory (price history snapshot recorded).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  const navItems: { id: VendorTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'store', label: 'My Store & KYC' },
    { id: 'products', label: `Products & Inventory (${vendorListings.length})` },
    { id: 'csv', label: 'Bulk CSV Import' },
    { id: 'orders', label: `Orders (${vendorOrders.length})` },
    { id: 'plans', label: 'Plans & Billing' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-3 border border-slate-200 bg-white rounded-xl p-3 space-y-1">
        <div className="px-3 py-2 mb-2 border-b border-slate-100">
          <p className="text-sm font-semibold text-slate-900">{store?.name ?? vendor?.businessName ?? user.fullName}</p>
          <p className="text-xs text-slate-500 capitalize">
            Status: {vendor?.verificationStatus ?? 'Not Registered'}
          </p>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => { setTab(item.id); setError(null); setFeedback(null); }}
            className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              tab === item.id
                ? 'bg-emerald-50 text-emerald-800'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </aside>

      <div className="lg:col-span-9 space-y-6">
        {feedback ? (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </div>
        ) : null}
        {error ? (
          <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl">
            {error}
          </div>
        ) : null}

        {tab === 'overview' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Verification</p>
                <p className="text-lg font-bold text-slate-900 capitalize mt-1">
                  {vendor?.verificationStatus ?? 'Unregistered'}
                </p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Active Listings</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{vendorListings.length}</p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Platform Orders</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{vendorOrders.length}</p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Direct Checkout</p>
                <p className="text-lg font-bold text-emerald-700 mt-1">
                  {vendor?.internalCheckoutEnabled ? 'Enabled' : 'External Only'}
                </p>
              </div>
            </div>

            <div className="border border-slate-200 bg-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Quick Actions</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Publish individual listings or upload a CSV inventory sheet to join price comparisons immediately.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTab('products')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Product
                </button>
                <button
                  type="button"
                  onClick={() => setTab('csv')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'store' ? (
          <form onSubmit={saveStoreProfile} className="border border-slate-200 bg-white rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <StoreIcon className="w-4 h-4 text-emerald-700" />
              Business Registration & Store Profile
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="v-biz" className="block text-xs font-medium text-slate-700 mb-1">Registered Business Name</label>
                <input id="v-biz" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-store" className="block text-xs font-medium text-slate-700 mb-1">Public Storefront Name</label>
                <input id="v-store" required value={storeName} onChange={(e) => setStoreName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-rdb" className="block text-xs font-medium text-slate-700 mb-1">RDB / Business Registration ID</label>
                <input id="v-rdb" value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} placeholder="RDB-10488291" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-phone" className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
                <input id="v-phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-city" className="block text-xs font-medium text-slate-700 mb-1">City / District</label>
                <input id="v-city" value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-country" className="block text-xs font-medium text-slate-700 mb-1">Seller Home Country</label>
                <select id="v-country" value={countryCode} onChange={(e) => setCountryCode(e.target.value as CountryCode)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  {enabledCountries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-slate-700 mb-1.5">Countries Where Store Ships / Operates</span>
                <div className="flex flex-wrap gap-2">
                  {enabledCountries.map((c) => {
                    const active = supportedCountries.includes(c.code);
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => setSupportedCountries((prev) => toggleCountryInList(prev, c.code))}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'bg-emerald-50 border-emerald-700 text-emerald-800'
                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {c.name} ({c.code})
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-4 border border-slate-200 rounded-lg px-3.5 py-2.5 bg-slate-50">
                <label htmlFor="v-cross-border" className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    id="v-cross-border"
                    type="checkbox"
                    checked={crossBorderEnabled}
                    onChange={(e) => setCrossBorderEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-700"
                  />
                  Enable cross-border regional shipping outside {countryCode}
                </label>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="v-dest" className="block text-xs font-medium text-slate-700 mb-1">Delivery Destinations (comma-separated cities/zones)</label>
                <input
                  id="v-dest"
                  value={storeDestinationsText}
                  onChange={(e) => setStoreDestinationsText(e.target.value)}
                  placeholder="Kigali City, Musanze, Bujumbura, Kampala"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="v-url" className="block text-xs font-medium text-slate-700 mb-1">Store Website URL</label>
                <input id="v-url" type="url" required value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="v-desc" className="block text-xs font-medium text-slate-700 mb-1">Store Description</label>
                <textarea id="v-desc" rows={3} value={storeDesc} onChange={(e) => setStoreDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
            </div>
            <button type="submit" className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg">
              Save Store Profile
            </button>
          </form>
        ) : null}

        {tab === 'products' ? (
          <div className="space-y-6">
            <form onSubmit={createProduct} className="border border-slate-200 bg-white rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Publish New Product Listing</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="p-name" className="block text-xs font-medium text-slate-700 mb-1">Product Title</label>
                  <input id="p-name" required minLength={3} value={prodName} onChange={(e) => setProdName(e.target.value)} placeholder="Samsung Galaxy S24 Ultra 256GB" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="p-brand" className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
                  <input id="p-brand" required minLength={2} value={prodBrand} onChange={(e) => setProdBrand(e.target.value)} placeholder="Samsung" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="p-cat" className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select id="p-cat" value={prodCategory} onChange={(e) => setProdCategory(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="p-price" className="block text-xs font-medium text-slate-700 mb-1">Price</label>
                  <input id="p-price" type="number" min={1} required value={prodPrice} onChange={(e) => setProdPrice(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums" />
                </div>
                <div>
                  <label htmlFor="p-curr" className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                  <select id="p-curr" value={prodCurrency} onChange={(e) => setProdCurrency(e.target.value as CurrencyCode)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="p-cond" className="block text-xs font-medium text-slate-700 mb-1">Condition</label>
                  <select id="p-cond" value={prodCondition} onChange={(e) => setProdCondition(e.target.value as ProductCondition)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    <option value="new">New</option>
                    <option value="refurbished">Refurbished</option>
                    <option value="used">Used</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="p-stock" className="block text-xs font-medium text-slate-700 mb-1">Stock Quantity</label>
                  <input id="p-stock" type="number" min={0} required value={prodStock} onChange={(e) => setProdStock(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums" />
                </div>
                <div>
                  <label htmlFor="p-ltype" className="block text-xs font-medium text-slate-700 mb-1">Listing Type</label>
                  <select id="p-ltype" value={prodListingType} onChange={(e) => setProdListingType(e.target.value as ListingType)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                    <option value="local_stock">Local Stock</option>
                    <option value="cross_border">Cross-Border Regional</option>
                    <option value="international_import">International Import</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="p-url" className="block text-xs font-medium text-slate-700 mb-1">Product URL</label>
                  <input id="p-url" type="url" required value={prodUrl} onChange={(e) => setProdUrl(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="p-dest" className="block text-xs font-medium text-slate-700 mb-1">Delivery Destinations</label>
                  <input id="p-dest" value={prodDestinationsText} onChange={(e) => setProdDestinationsText(e.target.value)} placeholder="Kigali City, Bujumbura, Goma" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="sm:col-span-3">
                  <span className="block text-xs font-medium text-slate-700 mb-1.5">Available Countries</span>
                  <div className="flex flex-wrap gap-2">
                    {enabledCountries.map((c) => {
                      const active = prodCountries.includes(c.code);
                      return (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => setProdCountries((prev) => toggleCountryInList(prev, c.code))}
                          className={`px-3 py-1 text-xs font-medium rounded-lg border transition-colors ${
                            active
                              ? 'bg-emerald-50 border-emerald-700 text-emerald-800'
                              : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {c.name} ({c.code})
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="p-desc" className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                  <textarea id="p-desc" rows={2} required minLength={5} value={prodDesc} onChange={(e) => setProdDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
              </div>
              <button type="submit" className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg">
                Publish Product Listing
              </button>
            </form>

            <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">Manage Store Inventory & Prices</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                      <th className="py-2.5 px-4">Listing Title & Reach</th>
                      <th className="py-2.5 px-4">Availability</th>
                      <th className="py-2.5 px-4 text-right">Current Price</th>
                      <th className="py-2.5 px-4 text-right">Quick Update</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vendorListings.map((l) => (
                      <VendorInventoryRow
                        key={l.id}
                        listing={l}
                        currencies={currencies}
                        onSave={updateListingInline}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'csv' ? (
          <form onSubmit={runCsvImport} className="border border-slate-200 bg-white rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Bulk CSV Product Import</h2>
            <p className="text-xs text-slate-600">
              Required headers: <code className="font-mono">title,brand,category,price,currency,condition,stock,url,description</code>. Optional multi-country headers: <code className="font-mono">listing_type,available_countries,delivery_destinations</code>. Supported currencies include <code className="font-mono">RWF,KES,UGX,TZS,BIF,CDF,USD</code>.
            </p>
            <textarea
              rows={7}
              aria-label="CSV product rows"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 font-mono text-xs border border-slate-300 rounded-lg bg-slate-50"
            />
            <button type="submit" className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg">
              Validate & Import CSV Rows
            </button>
          </form>
        ) : null}

        {tab === 'orders' ? (
          <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Vendor Orders</h2>
            {vendorOrders.length === 0 ? (
              <p className="text-sm text-slate-500">No internal checkout orders received yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {vendorOrders.map((o) => (
                  <div key={o.id} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-mono font-semibold text-slate-900">{o.orderNumber}</p>
                      <p className="text-xs text-slate-500">
                        {o.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-semibold text-slate-900">{o.totalAmount.toLocaleString()} {o.currencyCode}</p>
                      <p className="text-xs text-slate-500">Fee: {o.commissionAmount.toLocaleString()} {o.currencyCode}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'plans' ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {subscriptionPlans.map((plan) => {
              const isCurrent = vendor?.subscriptionPlanId === plan.id;
              return (
                <div key={plan.id} className={`border rounded-xl p-5 bg-white ${isCurrent ? 'border-emerald-700' : 'border-slate-200'}`}>
                  <p className="text-xs font-medium text-emerald-700">{plan.targetAudience}</p>
                  <h3 className="text-lg font-bold text-slate-900 mt-1">{plan.name}</h3>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums mt-3">
                    {plan.monthlyPriceRwf === 0 ? 'Free' : `${plan.monthlyPriceRwf.toLocaleString()} RWF/mo`}
                  </p>
                  <ul className="mt-4 space-y-1.5 text-xs text-slate-600">
                    <li>Up to {plan.maxListings} listings</li>
                    <li>Bulk CSV import: {plan.csvBulkImport ? 'Included' : 'Not included'}</li>
                    <li>Market intelligence: {plan.marketIntelAccess ? 'Included' : 'Basic'}</li>
                    <li>Platform commission: {plan.commissionRatePercent}%</li>
                  </ul>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function VendorInventoryRow({
  listing,
  currencies,
  onSave,
}: {
  listing: ProductListing;
  currencies: CurrencyInfo[];
  onSave: (id: string, price: number, stock: number) => Promise<void>;
}) {
  const [price, setPrice] = useState(String(listing.currentPrice));
  const [stock, setStock] = useState(String(listing.stockQuantity ?? 10));

  return (
    <tr>
      <td className="py-3 px-4 font-medium text-slate-900">
        <div>{listing.rawTitle}</div>
        <div className="text-xs font-normal text-slate-500">
          {formatListingTypeLabel(listing.listingType)} · Ships to:{' '}
          {(listing.availableCountries?.length ? listing.availableCountries : [listing.countryCode]).join(', ')}
        </div>
      </td>
      <td className="py-3 px-4 text-xs text-slate-600 capitalize">{listing.availability.replace(/_/g, ' ')}</td>
      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
        {formatMoney(listing.currentPrice, listing.currencyCode, currencies)}
      </td>
      <td className="py-3 px-4 text-right">
        <div className="inline-flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            aria-label={`Price for ${listing.rawTitle}`}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-24 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums"
          />
          <input
            type="number"
            min={0}
            aria-label={`Stock for ${listing.rawTitle}`}
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            className="w-16 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums"
          />
          <button
            type="button"
            onClick={() => onSave(listing.id, Number(price), Number(stock))}
            className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded"
          >
            Save
          </button>
        </div>
      </td>
    </tr>
  );
}
