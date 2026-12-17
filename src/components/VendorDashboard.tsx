import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  FileText,
  ImagePlus,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Store as StoreIcon,
  Trash2,
  Upload,
} from 'lucide-react';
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
  ProductVariantOption,
  PublicUser,
  Store,
  SubscriptionPlan,
  Vendor,
  VendorAnalyticsReport,
  VendorIntegration,
  VendorIntegrationPlatform,
  VendorVerificationDocument,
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

type VendorTab = 'overview' | 'store' | 'products' | 'feeds' | 'orders' | 'plans';

const SAMPLE_CSV = [
  'title,brand,category,price,currency,condition,stock,url,description,listing_type,available_countries,delivery_destinations',
  '"Infinix Note 40 Pro 256GB",Infinix,smartphones,385000,RWF,new,18,https://kigaliheightstech.rw/infinix-note-40-pro,"AMOLED 120Hz display 256GB storage dual SIM",local_stock,"RW|BI","Kigali City|Bujumbura"',
  '"HP EliteBook 840 G10 i7 16GB 512GB",HP,laptops,1290000,RWF,new,6,https://kigaliheightstech.rw/hp-840-g10,"14-inch business ultrabook Intel Core i7 16GB RAM 512GB SSD",cross_border,"RW|KE|UG|BI|CD","Kigali City|Nairobi|Kampala|Goma"',
].join('\n');

const SAMPLE_INTEGRATION_JSON: Record<VendorIntegrationPlatform, string> = {
  shopify: JSON.stringify(
    {
      products: [
        {
          id: 902101,
          title: 'Tecno Camon 30 Pro 5G 256GB',
          vendor: 'Tecno',
          product_type: 'smartphones',
          handle: 'tecno-camon-30-pro-5g-256gb',
          body_html: '50MP OIS Sony IMX890 camera, 144Hz AMOLED, 256GB storage.',
          variants: [{ price: '445000', available: true, inventory_quantity: 9 }],
        },
      ],
    },
    null,
    2,
  ),
  woocommerce: JSON.stringify(
    [
      {
        id: 4012,
        name: 'Lenovo ThinkPad E14 Gen 5 16GB 512GB',
        permalink: 'https://shop.example.co.ke/product/thinkpad-e14-gen5',
        short_description: '14-inch FHD business laptop, Core i5, 16GB RAM, 512GB NVMe.',
        is_in_stock: true,
        prices: { price: '9850000', currency_code: 'KES', currency_minor_unit: 2 },
        categories: [{ slug: 'laptops', name: 'Laptops' }],
      },
    ],
    null,
    2,
  ),
  authorized_json_feed: JSON.stringify(
    {
      items: [
        {
          id: 'feed-item-101',
          title: 'Anker Solix C800 Portable Power Station 768Wh',
          brand: 'Anker',
          category: 'solar-energy',
          price: 685000,
          currency: 'RWF',
          stock: 7,
          url: 'https://kigaliheightstech.rw/anker-solix-c800',
          description: '768Wh LiFePO4 battery with 1200W AC output for backup power.',
        },
      ],
    },
    null,
    2,
  ),
  json_feed: JSON.stringify(
    {
      items: [
        {
          id: 'feed-item-101',
          title: 'Anker Solix C800 Portable Power Station 768Wh',
          brand: 'Anker',
          category: 'solar-energy',
          price: 685000,
          currency: 'RWF',
          stock: 7,
          url: 'https://kigaliheightstech.rw/anker-solix-c800',
          description: '768Wh LiFePO4 battery with 1200W AC output for backup power.',
        },
      ],
    },
    null,
    2,
  ),
};

const VISIBILITY_LABELS: Record<NonNullable<SubscriptionPlan['listingVisibility']>, string> = {
  standard: 'Standard Catalog Ranking',
  priority: 'Priority Regional Ranking',
  featured: 'Featured Category Placement',
  enterprise_spotlight: 'Enterprise Multi-Country Spotlight',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Unable to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function verificationLabel(status?: Vendor['verificationStatus']): string {
  if (!status) return 'Not Registered';
  if (status === 'approved' || status === 'verified') return 'Verified';
  if (status === 'pending') return 'Pending Review';
  if (status === 'rejected') return 'Rejected';
  if (status === 'suspended') return 'Suspended';
  return status;
}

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
  const [uploading, setUploading] = useState(false);

  // Live analytics & store integrations fetched from backend
  const [analytics, setAnalytics] = useState<VendorAnalyticsReport | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [integrations, setIntegrations] = useState<VendorIntegration[]>([]);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [sampleSyncId, setSampleSyncId] = useState<string | null>(null);
  const [sampleSyncPayload, setSampleSyncPayload] = useState('');

  const enabledCountries: CountryRegion[] =
    countries.filter((c) => c.isEnabled).length > 0 ? countries.filter((c) => c.isEnabled) : countries;

  // Store & registration state
  const [businessName, setBusinessName] = useState(vendor?.businessName ?? '');
  const [storeName, setStoreName] = useState(store?.name ?? '');
  const [registrationNumber, setRegistrationNumber] = useState(vendor?.registrationNumber ?? '');
  const [taxId, setTaxId] = useState(vendor?.taxId ?? '');
  const [contactEmail, setContactEmail] = useState(vendor?.contactEmail ?? user?.email ?? '');
  const [contactPhone, setContactPhone] = useState(vendor?.contactPhone ?? '+250 788 000 000');
  const [city, setCity] = useState(vendor?.city ?? 'Kigali');
  const [businessAddress, setBusinessAddress] = useState(vendor?.businessAddress ?? store?.businessAddress ?? '');
  const [countryCode, setCountryCode] = useState<CountryCode>(vendor?.countryCode ?? 'RW');
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    vendor?.defaultCurrency ?? store?.defaultCurrency ?? 'RWF',
  );
  const [supportedCountries, setSupportedCountries] = useState<CountryCode[]>(
    vendor?.supportedCountries?.length ? vendor.supportedCountries : [vendor?.countryCode ?? 'RW'],
  );
  const [crossBorderEnabled, setCrossBorderEnabled] = useState<boolean>(vendor?.crossBorderEnabled ?? false);
  const [storeDestinationsText, setStoreDestinationsText] = useState(
    store?.deliveryDestinations?.join(', ') ?? 'Kigali City, Huye, Musanze',
  );
  const [productCategoryIds, setProductCategoryIds] = useState<string[]>(
    vendor?.productCategoryIds?.length ? vendor.productCategoryIds : store?.productCategoryIds ?? [],
  );
  const [logoUrl, setLogoUrl] = useState(vendor?.logoUrl ?? store?.logoUrl ?? '');
  const [verificationDocuments, setVerificationDocuments] = useState<VendorVerificationDocument[]>(
    vendor?.verificationDocuments ?? [],
  );
  const [docType, setDocType] = useState<VendorVerificationDocument['documentType']>('business_registration');
  const [websiteUrl, setWebsiteUrl] = useState(store?.websiteUrl ?? 'https://kigaliheightstech.rw');
  const [storeDesc, setStoreDesc] = useState(store?.description ?? '');

  // Single product & variants state
  const [prodName, setProdName] = useState('');
  const [prodBrand, setProdBrand] = useState('');
  const [prodModelCode, setProdModelCode] = useState('');
  const [prodGtin, setProdGtin] = useState('');
  const [prodColor, setProdColor] = useState('');
  const [prodSize, setProdSize] = useState('');
  const [prodPackaging, setProdPackaging] = useState('');
  const [prodCategory, setProdCategory] = useState(categories[0]?.id ?? 'cat-smartphones');
  const [prodPrice, setProdPrice] = useState('');
  const [prodCurrency, setProdCurrency] = useState<CurrencyCode>(
    vendor?.defaultCurrency ?? store?.defaultCurrency ?? 'RWF',
  );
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
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodVariants, setProdVariants] = useState<ProductVariantOption[]>([]);

  // Store integration form state
  const [intPlatform, setIntPlatform] = useState<VendorIntegrationPlatform>('woocommerce');
  const [intLabel, setIntLabel] = useState('');
  const [intUrl, setIntUrl] = useState('');
  const [intAuthEnv, setIntAuthEnv] = useState('');
  const [intFreq, setIntFreq] = useState('720');

  // CSV Import
  const [csvText, setCsvText] = useState(SAMPLE_CSV);

  // Sync local form state when vendor/store props update
  useEffect(() => {
    if (vendor) {
      setBusinessName(vendor.businessName);
      setRegistrationNumber(vendor.registrationNumber);
      setTaxId(vendor.taxId ?? '');
      setContactEmail(vendor.contactEmail);
      setContactPhone(vendor.contactPhone);
      setCity(vendor.city);
      setBusinessAddress(vendor.businessAddress ?? '');
      setCountryCode(vendor.countryCode);
      if (vendor.defaultCurrency) {
        setDefaultCurrency(vendor.defaultCurrency);
        setProdCurrency(vendor.defaultCurrency);
      }
      if (vendor.supportedCountries?.length) {
        setSupportedCountries(vendor.supportedCountries);
        setProdCountries(vendor.supportedCountries);
      }
      setCrossBorderEnabled(Boolean(vendor.crossBorderEnabled));
      if (vendor.productCategoryIds) setProductCategoryIds(vendor.productCategoryIds);
      if (vendor.logoUrl) setLogoUrl(vendor.logoUrl);
      if (vendor.verificationDocuments) setVerificationDocuments(vendor.verificationDocuments);
    }
    if (store) {
      setStoreName(store.name);
      setWebsiteUrl(store.websiteUrl);
      setStoreDesc(store.description);
      if (store.deliveryDestinations?.length) {
        setStoreDestinationsText(store.deliveryDestinations.join(', '));
        setProdDestinationsText(store.deliveryDestinations.join(', '));
      }
    }
  }, [vendor, store]);

  const loadVendorExtras = useCallback(async () => {
    if (!authToken) return;
    setAnalyticsLoading(true);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [anaRes, intRes] = await Promise.all([
        fetch('/api/vendor/analytics', { headers }),
        fetch('/api/vendor/integrations', { headers }),
      ]);
      if (anaRes.ok) {
        setAnalytics((await anaRes.json()) as VendorAnalyticsReport);
      } else {
        setAnalytics(null);
      }
      if (intRes.ok) {
        const json = await intRes.json();
        setIntegrations(Array.isArray(json.integrations) ? json.integrations : []);
      }
    } catch {
      // Keep UI resilient if optional telemetry fails
    } finally {
      setAnalyticsLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    if (authToken && user && (user.role === 'vendor' || user.role === 'admin' || user.role === 'super_admin')) {
      void loadVendorExtras();
    }
  }, [authToken, user, loadVendorExtras]);

  if (!user || !authToken || (user.role !== 'vendor' && user.role !== 'admin' && user.role !== 'super_admin')) {
    return (
      <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900">East African Merchant & Vendor Portal</h1>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          Register your business across Rwanda, Kenya, Uganda, Tanzania, Burundi, or DRC to manage products, variants, CSV/Shopify/WooCommerce feeds, and live price-comparison analytics.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          Sign In or Register as Merchant
        </button>
      </div>
    );
  }

  const selectedCountryObj = enabledCountries.find((c) => c.code === countryCode);
  const allowedCurrenciesForCountry: CurrencyCode[] =
    selectedCountryObj?.supportedCurrencies?.length
      ? selectedCountryObj.supportedCurrencies
      : [selectedCountryObj?.defaultCurrency ?? 'RWF', 'USD'];

  const activePlan =
    subscriptionPlans.find((p) => p.id === vendor?.subscriptionPlanId) ?? subscriptionPlans[0] ?? null;

  function handleCountryChange(nextCode: CountryCode) {
    setCountryCode(nextCode);
    const countryObj = enabledCountries.find((c) => c.code === nextCode);
    if (countryObj) {
      setDefaultCurrency(countryObj.defaultCurrency);
      setProdCurrency(countryObj.defaultCurrency);
    }
    setSupportedCountries((prev) => Array.from(new Set([nextCode, ...prev])));
  }

  function toggleCountryInList(list: CountryCode[], target: CountryCode): CountryCode[] {
    if (list.includes(target)) {
      const next = list.filter((c) => c !== target);
      return next.length > 0 ? next : [target];
    }
    return [...list, target];
  }

  function toggleCategoryId(catId: string) {
    setProductCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  }

  async function uploadVendorFile(file: File, purpose: 'logo' | 'product' | 'document') {
    setError(null);
    setUploading(true);
    try {
      if (file.size > 2 * 1024 * 1024) {
        throw new Error('File exceeds the 2 MB upload limit.');
      }
      const dataBase64 = await readFileAsBase64(file);
      const resp = await fetch('/api/vendor/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          purpose,
          fileName: file.name,
          mimeType: file.type,
          dataBase64,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Upload failed.');
      return json as { url: string; fileName: string; mimeType: string; sizeBytes: number };
    } finally {
      setUploading(false);
    }
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadVendorFile(file, 'logo');
      setLogoUrl(uploaded.url);
      setFeedback('Logo uploaded. Save your business profile to apply it to your storefront.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Logo upload failed.');
    }
  }

  async function handleDocumentFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadVendorFile(file, 'document');
      const newDoc: VendorVerificationDocument = {
        id: `doc-${Date.now()}`,
        documentType: docType,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        url: uploaded.url,
        uploadedAt: new Date().toISOString(),
      };
      setVerificationDocuments((prev) => [...prev, newDoc]);
      setFeedback(`Uploaded "${uploaded.fileName}". Save your business profile to attach it for review.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed.');
    }
  }

  async function handleProductImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await uploadVendorFile(file, 'product');
      setProdImageUrl(uploaded.url);
      setFeedback('Product image uploaded and ready to publish.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Product image upload failed.');
    }
  }

  async function downloadProtectedDoc(doc: VendorVerificationDocument) {
    setError(null);
    try {
      const resp = await fetch(doc.url, { headers: { Authorization: `Bearer ${authToken}` } });
      if (!resp.ok) throw new Error('Unable to download document.');
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = doc.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download document.');
    }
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
          taxId,
          contactEmail,
          contactPhone,
          city,
          businessAddress,
          countryCode,
          defaultCurrency,
          supportedCountries: Array.from(new Set([countryCode, ...supportedCountries])),
          crossBorderEnabled,
          deliveryDestinations,
          productCategoryIds,
          logoUrl,
          verificationDocuments,
          websiteUrl,
          description: storeDesc,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Failed to save store.');
      await onRefreshData();
      await loadVendorExtras();
      setFeedback('Business profile and verification details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save store.');
    }
  }

  function addBlankVariant() {
    setProdVariants((prev) => [
      ...prev,
      {
        id: `var-${Date.now()}-${prev.length}`,
        label: '',
        sku: '',
        color: '',
        storage: '',
        ram: '',
        size: '',
        price: Number(prodPrice) > 0 ? Number(prodPrice) : 10000,
        stockQuantity: 5,
      },
    ]);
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
      const validVariants = prodVariants.filter((v) => v.label.trim().length > 0 && v.price > 0);
      const resp = await fetch('/api/vendor/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          name: prodName,
          brand: prodBrand,
          modelCode: prodModelCode || undefined,
          gtin: prodGtin || undefined,
          color: prodColor || undefined,
          sizeLabel: prodSize || undefined,
          packaging: prodPackaging || undefined,
          categoryId: prodCategory,
          price: Number(prodPrice),
          currencyCode: prodCurrency,
          condition: prodCondition,
          stockQuantity: Number(prodStock),
          productUrl: prodUrl,
          imageUrl: prodImageUrl || undefined,
          variants: validVariants,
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
      setProdModelCode('');
      setProdGtin('');
      setProdColor('');
      setProdSize('');
      setProdPackaging('');
      setProdPrice('');
      setProdImageUrl('');
      setProdDesc('');
      setProdVariants([]);
      await onRefreshData();
      await loadVendorExtras();
      setFeedback(
        json.listing?.isApproved
          ? `Published "${json.product.name}" live to the marketplace.`
          : `Saved "${json.product.name}" as pending until your merchant store is verified by an administrator.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish product.');
    }
  }

  async function updateListingInline(
    listingId: string,
    patch: { currentPrice?: number; stockQuantity?: number; imageUrl?: string; variants?: ProductVariantOption[] },
  ) {
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch(`/api/vendor/listings/${encodeURIComponent(listingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(patch),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Update failed.');
      await onRefreshData();
      await loadVendorExtras();
      setFeedback('Updated product listing (price history snapshot recorded when price or stock changed).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function saveIntegration(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/vendor/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          platform: intPlatform,
          label: intLabel,
          endpointUrl: intUrl,
          authHeaderEnv: intAuthEnv || undefined,
          syncFrequencyMinutes: Number(intFreq) || 720,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to save store integration.');
      setIntLabel('');
      setIntUrl('');
      setIntAuthEnv('');
      await loadVendorExtras();
      setFeedback(`Connected ${json.integration.platform} feed "${json.integration.label}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save store integration.');
    }
  }

  async function syncIntegration(integrationId: string, samplePayload?: string) {
    setError(null);
    setFeedback(null);
    setSyncingId(integrationId);
    try {
      const resp = await fetch(`/api/vendor/integrations/${encodeURIComponent(integrationId)}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(samplePayload ? { samplePayload } : {}),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Feed synchronization failed.');
      setSampleSyncId(null);
      await onRefreshData();
      await loadVendorExtras();
      setFeedback(
        `Synced ${json.importedCount} products (${json.duplicatesSkipped} duplicates skipped).${
          json.errors?.length ? ` Note: ${json.errors[0]}` : ''
        }`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Feed synchronization failed.');
    } finally {
      setSyncingId(null);
    }
  }

  async function removeIntegration(integrationId: string) {
    setError(null);
    try {
      const resp = await fetch(`/api/vendor/integrations/${encodeURIComponent(integrationId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to remove integration.');
      await loadVendorExtras();
      setFeedback('Removed store feed integration.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove integration.');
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
      await loadVendorExtras();
      setFeedback(
        `Imported ${json.importedCount} product listings (${json.duplicatesSkipped} duplicates skipped).${
          json.errors?.length ? ` Warnings: ${json.errors[0]}` : ''
        }`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed.');
    }
  }

  async function handleCsvFileLoad(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setFeedback(`Loaded ${file.name} into the CSV importer. Review rows and click Import.`);
  }

  async function selectSubscriptionPlan(planId: string) {
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/vendor/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ planId }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Unable to switch subscription plan.');
      await onRefreshData();
      await loadVendorExtras();
      const chosen = subscriptionPlans.find((p) => p.id === planId);
      setFeedback(`Updated merchant subscription to ${chosen?.name ?? planId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription plan.');
    }
  }

  const navItems: { id: VendorTab; label: string }[] = [
    { id: 'overview', label: 'Overview & Analytics' },
    { id: 'store', label: 'Business & Verification' },
    { id: 'products', label: `Products & Variants (${vendorListings.length})` },
    { id: 'feeds', label: `Feeds & CSV (${integrations.length})` },
    { id: 'orders', label: `Orders (${vendorOrders.length})` },
    { id: 'plans', label: 'Subscription Plans' },
  ];

  const vStatus = vendor?.verificationStatus;
  const isBlocked = vStatus === 'rejected' || vStatus === 'suspended';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-3 border border-slate-200 bg-white rounded-xl p-3 space-y-1">
        <div className="px-3 py-2.5 mb-2 border-b border-slate-100 flex items-center gap-3">
          {vendor?.logoUrl || store?.logoUrl ? (
            <img
              src={vendor?.logoUrl || store?.logoUrl}
              alt={store?.name ?? vendor?.businessName ?? 'Store logo'}
              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shrink-0">
              <StoreIcon className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">
              {store?.name ?? vendor?.businessName ?? user.fullName}
            </p>
            <p className="text-xs text-slate-500">
              {vendor ? `${vendor.countryCode} · ${vendor.defaultCurrency ?? 'RWF'}` : 'Unregistered'} ·{' '}
              <span
                className={
                  vStatus === 'verified' || vStatus === 'approved'
                    ? 'text-emerald-700 font-medium'
                    : isBlocked
                      ? 'text-red-700 font-medium'
                      : 'text-amber-700 font-medium'
                }
              >
                {verificationLabel(vStatus)}
              </span>
            </p>
          </div>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTab(item.id);
              setError(null);
              setFeedback(null);
            }}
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
          <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xl" role="alert">
            {error}
          </div>
        ) : null}

        {isBlocked ? (
          <div className="p-4 border border-red-200 bg-red-50 rounded-xl text-xs text-red-800 space-y-1">
            <p className="font-semibold">
              Store Status: {verificationLabel(vStatus)} — Publishing and feed sync are paused.
            </p>
            {vendor?.verificationNote ? <p>Administrator note: {vendor.verificationNote}</p> : null}
          </div>
        ) : vStatus === 'pending' ? (
          <div className="p-4 border border-amber-200 bg-amber-50 rounded-xl text-xs text-amber-900 space-y-1">
            <p className="font-semibold">
              Verification Pending — You can upload your catalog now; listings publish publicly once an administrator approves your store.
            </p>
            {vendor?.verificationNote ? <p>Review note: {vendor.verificationNote}</p> : null}
          </div>
        ) : null}

        {tab === 'overview' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Product Views</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                  {(analytics?.totals.productViews ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Search Appearances</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                  {(analytics?.totals.searchAppearances ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Customer Clicks</p>
                <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                  {(analytics?.totals.customerClicks ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">Listings / Plan Cap</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                  {vendorListings.length}
                  <span className="text-xs font-normal text-slate-500">
                    {' '}
                    / {activePlan?.maxListings ?? 25}
                  </span>
                </p>
              </div>
              <div className="border border-slate-200 bg-white rounded-xl p-4">
                <p className="text-xs text-slate-500">#1 Lowest Price</p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                  {analytics?.pricePositionSummary.cheapestCount ?? 0}
                  <span className="text-xs font-normal text-slate-500">
                    {' '}
                    of {analytics?.pricePositionSummary.comparedProductsCount ?? 0}
                  </span>
                </p>
              </div>
            </div>

            <div className="border border-slate-200 bg-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-700" />
                  Inventory Health & Plan Utilization
                </h2>
                <p className="text-xs text-slate-600 tabular-nums">
                  In stock: <strong>{analytics?.inventoryStatus.inStock ?? 0}</strong> · Low stock:{' '}
                  <strong className="text-amber-700">{analytics?.inventoryStatus.lowStock ?? 0}</strong> · Out of stock:{' '}
                  <strong className="text-red-700">{analytics?.inventoryStatus.outOfStock ?? 0}</strong> · Total units:{' '}
                  <strong>{analytics?.inventoryStatus.totalUnits ?? 0}</strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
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
                  onClick={() => setTab('feeds')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Connect Store Feed
                </button>
                <button
                  type="button"
                  onClick={() => void loadVendorExtras()}
                  disabled={analyticsLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            {analytics && analytics.popularProducts.length > 0 ? (
              <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Popular Products & Price Comparison Position</h3>
                  <span className="text-xs text-slate-500">
                    Active Plan: {analytics.planUsage.planName} ({VISIBILITY_LABELS[analytics.planUsage.listingVisibility]})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2.5 px-4">Product</th>
                        <th className="py-2.5 px-4 text-right">Your Price</th>
                        <th className="py-2.5 px-4 text-right">Market Rank</th>
                        <th className="py-2.5 px-4 text-right">vs Cheapest</th>
                        <th className="py-2.5 px-4 text-right">Views</th>
                        <th className="py-2.5 px-4 text-right">Searches</th>
                        <th className="py-2.5 px-4 text-right">Clicks</th>
                        <th className="py-2.5 px-4">Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.popularProducts.map((item) => (
                        <tr key={item.listingId}>
                          <td className="py-3 px-4 font-medium text-slate-900">{item.productName}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatMoney(item.currentPrice, item.currencyCode, currencies)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            <span className={item.priceRank === 1 ? 'text-emerald-700 font-semibold' : 'text-slate-700'}>
                              #{item.priceRank} of {item.totalCompetingOffers}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {item.deltaVsCheapestPercent !== null ? (
                              <span
                                className={
                                  item.deltaVsCheapestPercent === 0
                                    ? 'text-emerald-700 font-semibold'
                                    : item.deltaVsCheapestPercent > 10
                                      ? 'text-red-700'
                                      : 'text-slate-700'
                                }
                              >
                                {item.deltaVsCheapestPercent === 0 ? 'Cheapest' : `+${item.deltaVsCheapestPercent}%`}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-700">{item.views.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-700">
                            {item.searchAppearances.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                            {item.customerClicks.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 capitalize text-slate-600">
                            {item.availability.replace(/_/g, ' ')}
                            {item.stockQuantity !== null ? ` (${item.stockQuantity})` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="border border-slate-200 bg-white rounded-xl p-6 text-sm text-slate-600">
                {vendor
                  ? 'Publish your first product listing or sync a store feed to track product views, search appearances, clicks, and price comparison rank.'
                  : 'Complete your Business & Verification profile to unlock merchant analytics and store publishing.'}
              </div>
            )}

            {analytics && analytics.inventoryAlerts.length > 0 ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Inventory Alerts</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {analytics.inventoryAlerts.map((alert) => (
                    <div key={alert.listingId} className="py-2.5 flex items-center justify-between gap-4">
                      <span className="font-medium text-slate-900">{alert.productName}</span>
                      <span className={alert.availability === 'out_of_stock' ? 'text-red-700 font-semibold' : 'text-amber-700 font-medium'}>
                        {alert.availability === 'out_of_stock'
                          ? 'Out of stock (0 units)'
                          : `Low stock (${alert.stockQuantity ?? 0} remaining)`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === 'store' ? (
          <form onSubmit={saveStoreProfile} className="border border-slate-200 bg-white rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <StoreIcon className="w-4 h-4 text-emerald-700" />
                  East African Business Registration & Store Verification
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Register your business in any supported East African country with its assigned operating currency, logo, and compliance documents.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-600">
                Verification: <strong>{verificationLabel(vStatus)}</strong>
              </span>
            </div>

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
                <label htmlFor="v-country" className="block text-xs font-medium text-slate-700 mb-1">Merchant Country</label>
                <select
                  id="v-country"
                  value={countryCode}
                  onChange={(e) => handleCountryChange(e.target.value as CountryCode)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {enabledCountries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="v-currency" className="block text-xs font-medium text-slate-700 mb-1">Assigned Merchant Currency</label>
                <select
                  id="v-currency"
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {allowedCurrenciesForCountry.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="v-city" className="block text-xs font-medium text-slate-700 mb-1">City / District</label>
                <input id="v-city" required value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-address" className="block text-xs font-medium text-slate-700 mb-1">Business Physical Address</label>
                <input id="v-address" value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} placeholder="Street, building, floor, commercial district" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-email" className="block text-xs font-medium text-slate-700 mb-1">Business Contact Email</label>
                <input id="v-email" type="email" required value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-phone" className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
                <input id="v-phone" required value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-rdb" className="block text-xs font-medium text-slate-700 mb-1">Business Registration Number (RDB / BRS / URSB / BRELA / RCCM)</label>
                <input id="v-rdb" value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} placeholder="RDB-10488291 (where applicable)" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="v-tin" className="block text-xs font-medium text-slate-700 mb-1">Tax Identification Number (Optional)</label>
                <input id="v-tin" value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="TIN / KRA PIN" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="v-url" className="block text-xs font-medium text-slate-700 mb-1">Store Website URL</label>
                <input id="v-url" type="url" required value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="v-desc" className="block text-xs font-medium text-slate-700 mb-1">Store Description</label>
                <textarea id="v-desc" rows={3} value={storeDesc} onChange={(e) => setStoreDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-slate-700 mb-1.5">Product Categories Sold</span>
                <div className="flex flex-wrap gap-2">
                  {categories.map((cat) => {
                    const active = productCategoryIds.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => toggleCategoryId(cat.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'bg-emerald-50 border-emerald-700 text-emerald-800'
                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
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
                  placeholder="Kigali City, Nairobi Metro, Kampala Central, Bujumbura"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {/* Store Logo Upload */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                <span className="block text-xs font-semibold text-slate-800">Store Logo (PNG, JPEG, WebP · max 2 MB)</span>
                <div className="flex items-center gap-3">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Business logo preview" className="w-12 h-12 rounded-lg object-cover border border-slate-200" />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                      <ImagePlus className="w-5 h-5" />
                    </div>
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Uploading...' : 'Upload Logo'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoFileChange} className="hidden" />
                  </label>
                  {logoUrl ? (
                    <button type="button" onClick={() => setLogoUrl('')} className="text-xs text-slate-500 hover:text-red-700">
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Verification Documents Upload */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                <span className="block text-xs font-semibold text-slate-800">Verification Documents (PDF, PNG, JPEG · max 2 MB)</span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Document type"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as VendorVerificationDocument['documentType'])}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="business_registration">Business Registration</option>
                    <option value="tax_certificate">Tax Certificate</option>
                    <option value="trade_license">Trade License</option>
                    <option value="owner_id">Director / Owner ID</option>
                    <option value="other">Other Supporting Doc</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                    <FileText className="w-3.5 h-3.5" />
                    {uploading ? 'Uploading...' : 'Add Document'}
                    <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={handleDocumentFileChange} className="hidden" />
                  </label>
                </div>
                {verificationDocuments.length > 0 ? (
                  <ul className="divide-y divide-slate-100 text-xs">
                    {verificationDocuments.map((doc) => (
                      <li key={doc.id} className="py-1.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void downloadProtectedDoc(doc)}
                          className="text-emerald-700 hover:underline truncate text-left"
                        >
                          {doc.fileName} ({doc.documentType.replace(/_/g, ' ')})
                        </button>
                        <button
                          type="button"
                          onClick={() => setVerificationDocuments((prev) => prev.filter((d) => d.id !== doc.id))}
                          className="text-slate-400 hover:text-red-700"
                          aria-label={`Remove ${doc.fileName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500">No verification documents uploaded yet.</p>
                )}
              </div>
            </div>

            <button type="submit" className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg">
              Save Business Profile & Submit for Verification
            </button>
          </form>
        ) : null}

        {tab === 'products' ? (
          <div className="space-y-6">
            <form onSubmit={createProduct} className="border border-slate-200 bg-white rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">Add Product Manually & Configure Variants</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {vendorListings.length} / {activePlan?.maxListings ?? 25} plan slots used
                </span>
              </div>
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
                  <label htmlFor="p-sku" className="block text-xs font-medium text-slate-700 mb-1">Model / SKU</label>
                  <input id="p-sku" value={prodModelCode} onChange={(e) => setProdModelCode(e.target.value)} placeholder="SM-S928B" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="p-gtin" className="block text-xs font-medium text-slate-700 mb-1">GTIN / EAN / UPC (Optional)</label>
                  <input id="p-gtin" value={prodGtin} onChange={(e) => setProdGtin(e.target.value)} placeholder="8806095308722" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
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
                  <label htmlFor="p-color" className="block text-xs font-medium text-slate-700 mb-1">Colour (Optional)</label>
                  <input id="p-color" value={prodColor} onChange={(e) => setProdColor(e.target.value)} placeholder="Titanium Gray" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="p-size" className="block text-xs font-medium text-slate-700 mb-1">Size / Weight (Optional)</label>
                  <input id="p-size" value={prodSize} onChange={(e) => setProdSize(e.target.value)} placeholder="6.8-inch / 250g" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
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
                  <label htmlFor="p-pack" className="block text-xs font-medium text-slate-700 mb-1">Packaging (Optional)</label>
                  <input id="p-pack" value={prodPackaging} onChange={(e) => setProdPackaging(e.target.value)} placeholder="Sealed Retail Box" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="p-url" className="block text-xs font-medium text-slate-700 mb-1">Product URL</label>
                  <input id="p-url" type="url" required value={prodUrl} onChange={(e) => setProdUrl(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>

                {/* Product Image Upload */}
                <div className="sm:col-span-3 flex flex-wrap items-center gap-3 border border-slate-200 rounded-lg p-3 bg-slate-50">
                  {prodImageUrl ? (
                    <img src={prodImageUrl} alt="Product preview" className="w-12 h-12 rounded-lg object-cover border border-slate-200" />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-400">
                      <ImagePlus className="w-5 h-5" />
                    </div>
                  )}
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-xs font-medium text-slate-800">Product Image (PNG, JPEG, WebP · max 2 MB)</p>
                    <p className="text-[11px] text-slate-500">Upload a genuine photo directly to display across marketplace search and comparison tables.</p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Uploading...' : 'Upload Image'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleProductImageChange} className="hidden" />
                  </label>
                </div>

                <div className="sm:col-span-3">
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

              {/* Variants Builder */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-emerald-700" />
                      Product Variants (Optional · up to {activePlan?.maxVariantsPerProduct ?? 10})
                    </h3>
                    <p className="text-[11px] text-slate-500">Define storage, RAM, colour, or size options with individual SKU, price, and stock.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addBlankVariant}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Variant
                  </button>
                </div>
                {prodVariants.map((variant, idx) => (
                  <div key={variant.id} className="grid grid-cols-2 sm:grid-cols-6 gap-2 p-3 border border-slate-200 rounded-lg bg-slate-50">
                    <input
                      placeholder="Label (e.g. 256GB Black)"
                      value={variant.label}
                      onChange={(e) =>
                        setProdVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, label: e.target.value } : v)))
                      }
                      className="col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      placeholder="SKU"
                      value={variant.sku ?? ''}
                      onChange={(e) =>
                        setProdVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, sku: e.target.value } : v)))
                      }
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      placeholder="Storage / Size"
                      value={variant.storage ?? ''}
                      onChange={(e) =>
                        setProdVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, storage: e.target.value } : v)))
                      }
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Price"
                      value={variant.price}
                      onChange={(e) =>
                        setProdVariants((prev) =>
                          prev.map((v, i) => (i === idx ? { ...v, price: Number(e.target.value) } : v)),
                        )
                      }
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        placeholder="Qty"
                        value={variant.stockQuantity}
                        onChange={(e) =>
                          setProdVariants((prev) =>
                            prev.map((v, i) => (i === idx ? { ...v, stockQuantity: Number(e.target.value) } : v)),
                          )
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setProdVariants((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-slate-400 hover:text-red-700"
                        aria-label="Remove variant"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={isBlocked}
                className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg"
              >
                Publish Product Listing
              </button>
            </form>

            <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">Manage Store Inventory, Prices, Images & Variants</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                      <th className="py-2.5 px-4">Listing & Variants</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Price</th>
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
                        onUploadImage={(file) => uploadVendorFile(file, 'product')}
                      />
                    ))}
                    {vendorListings.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-4 text-center text-xs text-slate-500">
                          No products published yet. Use the form above, import a CSV, or connect your WooCommerce/Shopify feed.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'feeds' ? (
          <div className="space-y-6">
            <form onSubmit={saveIntegration} className="border border-slate-200 bg-white rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-emerald-700" />
                  Connect WooCommerce, Shopify, or Authorised JSON Feed
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Synchronize genuine product catalogs directly from your store platform. Optional API tokens are referenced via server environment variables rather than stored in the database.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="int-platform" className="block text-xs font-medium text-slate-700 mb-1">Platform</label>
                  <select
                    id="int-platform"
                    value={intPlatform}
                    onChange={(e) => setIntPlatform(e.target.value as VendorIntegrationPlatform)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="woocommerce">WooCommerce Store API</option>
                    <option value="shopify">Shopify Storefront JSON</option>
                    <option value="authorized_json_feed">Authorised Merchant JSON Feed</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="int-label" className="block text-xs font-medium text-slate-700 mb-1">Connection Label</label>
                  <input
                    id="int-label"
                    required
                    value={intLabel}
                    onChange={(e) => setIntLabel(e.target.value)}
                    placeholder="Nairobi Flagship WooCommerce"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="int-url" className="block text-xs font-medium text-slate-700 mb-1">Store Domain or Feed Endpoint URL</label>
                  <input
                    id="int-url"
                    type="url"
                    required
                    value={intUrl}
                    onChange={(e) => setIntUrl(e.target.value)}
                    placeholder={
                      intPlatform === 'woocommerce'
                        ? 'https://mystore.co.ke (auto-resolves /wp-json/wc/store/v1/products)'
                        : intPlatform === 'shopify'
                          ? 'https://mystore.myshopify.com (auto-resolves /products.json)'
                          : 'https://mystore.rw/feeds/products.json'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="int-env" className="block text-xs font-medium text-slate-700 mb-1">Server Auth Env Var (Optional)</label>
                  <input
                    id="int-env"
                    value={intAuthEnv}
                    onChange={(e) => setIntAuthEnv(e.target.value)}
                    placeholder="MY_STORE_FEED_TOKEN"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="int-freq" className="block text-xs font-medium text-slate-700 mb-1">Sync Frequency (Minutes)</label>
                  <input
                    id="int-freq"
                    type="number"
                    min={30}
                    max={10080}
                    value={intFreq}
                    onChange={(e) => setIntFreq(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isBlocked}
                className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg"
              >
                Save Store Feed Connection
              </button>
            </form>

            {integrations.length > 0 ? (
              <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900">Connected Store Integrations</h3>
                <div className="divide-y divide-slate-100">
                  {integrations.map((item) => (
                    <div key={item.id} className="py-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {item.label}{' '}
                            <span className="text-xs font-normal text-slate-500">({item.platform.replace(/_/g, ' ')})</span>
                          </p>
                          <p className="text-xs font-mono text-slate-500 truncate">{item.endpointUrl}</p>
                          <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                            Status: <strong>{item.lastStatus.replace(/_/g, ' ')}</strong> · Imported: {item.importedCount} · Last sync:{' '}
                            {item.lastSyncAt ? new Date(item.lastSyncAt).toLocaleString() : 'Never'}
                            {item.lastError ? <span className="text-red-700"> · Error: {item.lastError}</span> : null}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={syncingId === item.id || isBlocked}
                            onClick={() => void syncIntegration(item.id)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg"
                          >
                            {syncingId === item.id ? 'Syncing...' : 'Sync Live Feed'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (sampleSyncId === item.id) {
                                setSampleSyncId(null);
                              } else {
                                setSampleSyncId(item.id);
                                setSampleSyncPayload(SAMPLE_INTEGRATION_JSON[item.platform]);
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg"
                          >
                            Import JSON Export
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeIntegration(item.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700"
                            aria-label={`Remove ${item.label}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      {sampleSyncId === item.id ? (
                        <div className="p-3 border border-slate-200 rounded-lg bg-slate-50 space-y-2">
                          <p className="text-xs text-slate-600">
                            Paste an exported {item.platform.replace(/_/g, ' ')} JSON payload from your store to test mapping and import listings:
                          </p>
                          <textarea
                            rows={6}
                            value={sampleSyncPayload}
                            onChange={(e) => setSampleSyncPayload(e.target.value)}
                            className="w-full p-2.5 font-mono text-xs border border-slate-300 rounded-lg bg-white"
                          />
                          <button
                            type="button"
                            disabled={syncingId === item.id}
                            onClick={() => void syncIntegration(item.id, sampleSyncPayload)}
                            className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                          >
                            Validate & Import Payload
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <form onSubmit={runCsvImport} className="border border-slate-200 bg-white rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Bulk CSV Product Import</h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Headers: <code className="font-mono">title,brand,category,price,currency,condition,stock,url,description</code> (+ optional <code className="font-mono">listing_type,available_countries,delivery_destinations</code>).
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Load .CSV File
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFileLoad} className="hidden" />
                </label>
              </div>
              <textarea
                rows={7}
                aria-label="CSV product rows"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full p-3 font-mono text-xs border border-slate-300 rounded-lg bg-slate-50"
              />
              <button
                type="submit"
                disabled={isBlocked}
                className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 rounded-lg"
              >
                Validate & Import CSV Rows
              </button>
            </form>
          </div>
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
                      <p className="font-semibold text-slate-900">
                        {o.totalAmount.toLocaleString()} {o.currencyCode}
                      </p>
                      <p className="text-xs text-slate-500">
                        Fee: {o.commissionAmount.toLocaleString()} {o.currencyCode}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'plans' ? (
          <div className="space-y-4">
            <div className="border border-slate-200 bg-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Merchant Subscription Plans</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configurable product limits, listing visibility tiers, and store feed integrations for East African merchants.
                </p>
              </div>
              {activePlan ? (
                <div className="text-right text-xs tabular-nums">
                  <p className="font-semibold text-slate-900">Current: {activePlan.name}</p>
                  <p className="text-slate-500">
                    Usage: {vendorListings.length} / {activePlan.maxListings} products
                  </p>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {subscriptionPlans
                .filter((p) => p.isActive !== false)
                .map((plan) => {
                  const isCurrent = vendor?.subscriptionPlanId === plan.id;
                  return (
                    <div
                      key={plan.id}
                      className={`border rounded-xl p-5 bg-white flex flex-col justify-between gap-4 ${
                        isCurrent ? 'border-emerald-700' : 'border-slate-200'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium text-emerald-700">{plan.targetAudience}</p>
                          {isCurrent ? (
                            <span className="text-xs font-semibold text-emerald-800">Active Plan</span>
                          ) : null}
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 mt-1">{plan.name}</h3>
                        <p className="text-2xl font-bold text-slate-900 tabular-nums mt-2">
                          {plan.monthlyPriceRwf === 0
                            ? plan.trialDays
                              ? `Free (${plan.trialDays}-day trial)`
                              : 'Free'
                            : `${plan.monthlyPriceRwf.toLocaleString()} RWF/mo`}
                        </p>
                        <ul className="mt-4 space-y-1.5 text-xs text-slate-600 tabular-nums">
                          <li>Product limit: up to {plan.maxListings.toLocaleString()} listings</li>
                          <li>
                            Listing visibility:{' '}
                            {VISIBILITY_LABELS[plan.listingVisibility ?? 'standard']}
                          </li>
                          <li>Variants per product: up to {plan.maxVariantsPerProduct ?? 5}</li>
                          <li>Bulk CSV import: {plan.csvBulkImport ? 'Included' : 'Not included'}</li>
                          <li>
                            WooCommerce / Shopify / JSON feeds:{' '}
                            {plan.feedIntegrationsEnabled ? 'Included' : 'Upgrade required'}
                          </li>
                          <li>Market intelligence: {plan.marketIntelAccess ? 'Full access' : 'Basic'}</li>
                          <li>Platform commission: {plan.commissionRatePercent}%</li>
                        </ul>
                      </div>
                      <button
                        type="button"
                        disabled={isCurrent || !vendor}
                        onClick={() => void selectSubscriptionPlan(plan.id)}
                        className={`w-full py-2 text-xs font-medium rounded-lg transition-colors ${
                          isCurrent
                            ? 'bg-emerald-50 text-emerald-800 cursor-default'
                            : 'bg-slate-900 hover:bg-slate-800 text-white disabled:bg-slate-300'
                        }`}
                      >
                        {isCurrent ? 'Current Plan' : vendor ? `Switch to ${plan.name}` : 'Register Store First'}
                      </button>
                    </div>
                  );
                })}
            </div>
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
  onUploadImage,
}: {
  listing: ProductListing;
  currencies: CurrencyInfo[];
  onSave: (
    id: string,
    patch: { currentPrice?: number; stockQuantity?: number; imageUrl?: string; variants?: ProductVariantOption[] },
  ) => Promise<void>;
  onUploadImage: (file: File) => Promise<{ url: string }>;
}) {
  const [price, setPrice] = useState(String(listing.currentPrice));
  const [stock, setStock] = useState(String(listing.stockQuantity ?? 10));
  const [showVariants, setShowVariants] = useState(false);
  const [variants, setVariants] = useState<ProductVariantOption[]>(listing.variants ?? []);

  async function handleRowImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const uploaded = await onUploadImage(file);
    await onSave(listing.id, { imageUrl: uploaded.url });
  }

  return (
    <>
      <tr>
        <td className="py-3 px-4 font-medium text-slate-900">
          <div className="flex items-center gap-3">
            {listing.imageUrl ? (
              <img src={listing.imageUrl} alt={listing.rawTitle} className="w-9 h-9 rounded object-cover border border-slate-200 shrink-0" />
            ) : null}
            <div>
              <div>{listing.rawTitle}</div>
              <div className="text-xs font-normal text-slate-500">
                {formatListingTypeLabel(listing.listingType)} · Ships to:{' '}
                {(listing.availableCountries?.length ? listing.availableCountries : [listing.countryCode]).join(', ')}
                {listing.variants?.length ? ` · ${listing.variants.length} variants` : ''}
              </div>
            </div>
          </div>
        </td>
        <td className="py-3 px-4 text-xs">
          <div className="capitalize text-slate-700">{listing.availability.replace(/_/g, ' ')}</div>
          <div className={listing.isApproved ? 'text-emerald-700' : 'text-amber-700'}>
            {listing.isApproved ? 'Live' : 'Pending Approval'}
          </div>
        </td>
        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
          {formatMoney(listing.currentPrice, listing.currencyCode, currencies)}
        </td>
        <td className="py-3 px-4 text-right">
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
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
            <label className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded cursor-pointer">
              Photo
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleRowImageUpload} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setShowVariants((prev) => !prev)}
              className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded"
            >
              Variants
            </button>
            <button
              type="button"
              onClick={() => onSave(listing.id, { currentPrice: Number(price), stockQuantity: Number(stock) })}
              className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded"
            >
              Save
            </button>
          </div>
        </td>
      </tr>
      {showVariants ? (
        <tr className="bg-slate-50">
          <td colSpan={4} className="px-4 py-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">Variants for {listing.rawTitle}</span>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    { id: `var-${Date.now()}`, label: '', sku: '', storage: '', price: listing.currentPrice, stockQuantity: 5 },
                  ])
                }
                className="text-xs font-medium text-emerald-700 hover:underline"
              >
                + Add Option
              </button>
            </div>
            {variants.map((v, idx) => (
              <div key={v.id} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <input
                  placeholder="Label"
                  value={v.label}
                  onChange={(e) => setVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                />
                <input
                  placeholder="SKU"
                  value={v.sku ?? ''}
                  onChange={(e) => setVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x)))}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Price"
                  value={v.price}
                  onChange={(e) => setVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) } : x)))}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Stock"
                  value={v.stockQuantity}
                  onChange={(e) => setVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, stockQuantity: Number(e.target.value) } : x)))}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-xs text-red-700 hover:underline text-left"
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={async () => {
                await onSave(listing.id, { variants });
                setShowVariants(false);
              }}
              className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              Save Variants
            </button>
          </td>
        </tr>
      ) : null}
    </>
  );
}
