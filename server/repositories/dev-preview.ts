import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminCountryScope,
  AvailabilityStatus,
  BiSubscriptionStatus,
  BusinessIntelAccessStatus,
  BusinessIntelligencePlan,
  BusinessIntelligenceSubscription,
  BusinessReportKey,
  Category,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  DeliveryDestination,
  FxProviderConfig,
  IntelligenceReportExport,
  ListingType,
  MarketplaceConnector,
  OrderRecord,
  PriceHistoryEntry,
  Product,
  ProductListing,
  ProductMatchRecord,
  ScanJob,
  ScanLogEntry,
  SubscriptionPlan,
  UserAccount,
  UserRole,
  Vendor,
  VendorAnalyticsReport,
  VendorIntegration,
} from '../../shared/types.ts';
import { areDemoAccountsEnabled, hashPassword, toPublicUser } from '../auth.ts';
import {
  computePriceAnalytics,
  computeProductMatchScore,
  convertCurrency,
  detectDuplicateListing,
  isListingAvailableInCountry,
  normalizeBrandName,
  parseCsvListings,
  validateSafeExternalUrl,
} from '../domain.ts';
import {
  buildVendorAnalyticsReport,
  canonicalizeVerificationStatus,
  canVendorPublishProducts,
  normalizeMerchantIntegrationUrl,
  resolveVendorCountryAndCurrency,
  sanitizeProductVariants,
} from '../vendor-portal.ts';
import { getEquivalentCategoryTokens } from '../imports/unified-publisher.ts';
import { buildCoreReferenceData } from '../../database/seed.ts';
import type {
  AdminOverviewData,
  BootstrapPayload,
  CountryConfigPatch,
  MarketHubDatabase,
  MarketHubRepository,
  ProductDetailResult,
  ProductSearchQuery,
  ProductSearchResultItem,
  TrendsResult,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'markethub-db.json');

function isRunningInTestRunner(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    process.execArgv.some((arg) => arg.includes('--test')) ||
    process.argv.some((arg) => arg.includes('--test') || /\.test\.(?:ts|tsx|js|mjs)$/.test(arg))
  );
}

export function buildDevPreviewDatabase(): MarketHubDatabase {
  const now = new Date().toISOString();
  const d = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400_000).toISOString();
  const core = buildCoreReferenceData();

  const users: UserAccount[] = [];
  const vendors: Vendor[] = [];
  const stores: MarketHubDatabase['stores'] = [];
  const favorites: MarketHubDatabase['favorites'] = [];
  const priceAlerts: MarketHubDatabase['priceAlerts'] = [];
  const notifications: MarketHubDatabase['notifications'] = [];
  const orders: OrderRecord[] = [];

  if (areDemoAccountsEnabled()) {
    const demoCustomer: UserAccount = {
      id: 'usr-customer-1',
      email: 'customer@markethub.rw',
      passwordHash: hashPassword('CustomerDemo2026!'),
      fullName: 'Aline Uwase',
      role: 'customer',
      countryCode: 'RW',
      preferredCurrency: 'RWF',
      isActive: true,
      createdAt: d(30),
    };
    const demoVendorUser: UserAccount = {
      id: 'usr-vendor-1',
      email: 'vendor@kigalitech.rw',
      passwordHash: hashPassword('VendorDemo2026!'),
      fullName: 'Jean-Paul Mugisha',
      role: 'vendor',
      countryCode: 'RW',
      preferredCurrency: 'RWF',
      isActive: true,
      createdAt: d(25),
    };
    const demoVendorUser2: UserAccount = {
      id: 'usr-vendor-2',
      email: 'hello@kivuroasters.rw',
      passwordHash: hashPassword('RoasterDemo2026!'),
      fullName: 'Diane Mukamana',
      role: 'vendor',
      countryCode: 'RW',
      preferredCurrency: 'RWF',
      isActive: true,
      createdAt: d(20),
    };
    const demoResearcher: UserAccount = {
      id: 'usr-researcher-1',
      email: 'analyst@markethub.rw',
      passwordHash: hashPassword('AnalystDemo2026!'),
      fullName: 'Eric Nshimiyimana',
      role: 'market_researcher',
      countryCode: 'RW',
      preferredCurrency: 'USD',
      isActive: true,
      createdAt: d(18),
    };
    users.push(demoCustomer, demoVendorUser, demoVendorUser2, demoResearcher);

    vendors.push(
      {
        id: 'vnd-1',
        ownerUserId: demoVendorUser.id,
        businessName: 'Kigali Heights Tech Ltd',
        registrationNumber: 'RDB-10488291',
        taxId: 'TIN-104882910',
        contactEmail: 'vendor@kigalitech.rw',
        contactPhone: '+250 788 301 440',
        countryCode: 'RW',
        defaultCurrency: 'RWF',
        supportedCountries: ['RW', 'BI', 'CD'],
        crossBorderEnabled: true,
        city: 'Kigali',
        businessAddress: 'KG 7 Ave, Kigali Heights, 2nd Floor, Gasabo, Kigali',
        productCategoryIds: ['cat-smartphones', 'cat-laptops', 'cat-electronics'],
        verificationDocuments: [],
        verificationStatus: 'verified',
        verifiedAt: d(24),
        verifiedByEmail: 'admin@rwandamarkethub.rw',
        internalCheckoutEnabled: true,
        subscriptionPlanId: 'plan-enterprise',
        subscriptionStatus: 'active',
        createdAt: d(25),
      },
      {
        id: 'vnd-2',
        ownerUserId: demoVendorUser2.id,
        businessName: 'Kivu Specialty Roasters Co.',
        registrationNumber: 'RDB-10934118',
        taxId: 'TIN-109341182',
        contactEmail: 'hello@kivuroasters.rw',
        contactPhone: '+250 788 519 204',
        countryCode: 'RW',
        defaultCurrency: 'RWF',
        supportedCountries: ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'],
        crossBorderEnabled: true,
        city: 'Rubavu',
        businessAddress: 'Avenue de la Production, Gisenyi, Rubavu',
        productCategoryIds: ['cat-agro'],
        verificationDocuments: [],
        verificationStatus: 'verified',
        verifiedAt: d(19),
        verifiedByEmail: 'admin@rwandamarkethub.rw',
        internalCheckoutEnabled: true,
        subscriptionPlanId: 'plan-professional',
        subscriptionStatus: 'active',
        createdAt: d(20),
      },
      {
        id: 'vnd-3',
        ownerUserId: demoResearcher.id,
        businessName: 'Nyamirambo Solar & Electronics',
        registrationNumber: 'RDB-11204559',
        contactEmail: 'sales@nyamirambosolar.rw',
        contactPhone: '+250 783 412 880',
        countryCode: 'RW',
        defaultCurrency: 'RWF',
        supportedCountries: ['RW', 'BI'],
        crossBorderEnabled: false,
        city: 'Kigali',
        businessAddress: 'KN 2 Ave, Nyamirambo, Kigali',
        productCategoryIds: ['cat-solar', 'cat-electronics'],
        verificationDocuments: [],
        verificationStatus: 'pending',
        internalCheckoutEnabled: false,
        subscriptionPlanId: 'plan-free-trial',
        subscriptionStatus: 'trial',
        trialEndsAt: new Date(Date.now() + 27 * 86400_000).toISOString(),
        createdAt: d(3),
      },
    );

    stores.push(
      {
        id: 'str-1',
        vendorId: 'vnd-1',
        name: 'Kigali Heights Tech',
        slug: 'kigali-heights-tech',
        description: 'Verified Kigali retail store for flagship phones, workstations, and enterprise accessories.',
        websiteUrl: 'https://kigaliheightstech.rw',
        locationLabel: 'Kigali, Gasabo',
        businessAddress: 'KG 7 Ave, Kigali Heights, 2nd Floor, Gasabo, Kigali',
        contactEmail: 'vendor@kigalitech.rw',
        contactPhone: '+250 788 301 440',
        countryCode: 'RW',
        defaultCurrency: 'RWF',
        deliveryDestinations: ['Kigali City', 'Rubavu & Western Corridor', 'Bujumbura Mairie', 'Goma Border Hub'],
        productCategoryIds: ['cat-smartphones', 'cat-laptops', 'cat-electronics'],
        isActive: true,
        isApproved: true,
        approvedAt: d(24),
        createdAt: d(25),
      },
      {
        id: 'str-2',
        vendorId: 'vnd-2',
        name: 'Kivu Roasters Direct',
        slug: 'kivu-roasters-direct',
        description: 'Single-origin Bourbon coffee roasted weekly in Rubavu and stocked across Kigali & EAC.',
        websiteUrl: 'https://kivuroasters.rw',
        locationLabel: 'Rubavu & Kigali',
        businessAddress: 'Avenue de la Production, Gisenyi, Rubavu',
        contactEmail: 'hello@kivuroasters.rw',
        contactPhone: '+250 788 519 204',
        countryCode: 'RW',
        defaultCurrency: 'RWF',
        deliveryDestinations: ['Kigali City', 'Rubavu & Western Corridor', 'Nairobi Metro', 'Kampala Central'],
        productCategoryIds: ['cat-agro'],
        isActive: true,
        isApproved: true,
        approvedAt: d(19),
        createdAt: d(20),
      },
      {
        id: 'str-3',
        vendorId: 'vnd-3',
        name: 'Nyamirambo Solar Hub',
        slug: 'nyamirambo-solar-hub',
        description: 'Backup power stations, hybrid inverters, and off-grid energy kits.',
        websiteUrl: 'https://nyamirambosolar.rw',
        locationLabel: 'Kigali, Nyarugenge',
        businessAddress: 'KN 2 Ave, Nyamirambo, Kigali',
        contactEmail: 'sales@nyamirambosolar.rw',
        contactPhone: '+250 783 412 880',
        countryCode: 'RW',
        defaultCurrency: 'RWF',
        deliveryDestinations: ['Kigali City'],
        productCategoryIds: ['cat-solar', 'cat-electronics'],
        isActive: true,
        isApproved: false,
        createdAt: d(3),
      },
    );

    favorites.push(
      { id: 'fav-1', userId: demoCustomer.id, productId: 'prd-s24-ultra-256', createdAt: d(4) },
      { id: 'fav-2', userId: demoCustomer.id, productId: 'prd-solar-station-1024', createdAt: d(2) },
    );
    priceAlerts.push({
      id: 'alt-1',
      userId: demoCustomer.id,
      productId: 'prd-s24-ultra-256',
      targetPrice: 1550000,
      currencyCode: 'RWF',
      isActive: true,
      lastTriggeredAt: null,
      createdAt: d(5),
    });
    notifications.push({
      id: 'ntf-1',
      userId: demoCustomer.id,
      title: 'Price drop observed on Sony WH-1000XM5',
      body: 'Kigali Heights Tech updated Sony WH-1000XM5 from 495,000 RWF to 465,000 RWF.',
      notificationType: 'price_drop',
      isRead: false,
      createdAt: d(1),
    });
    orders.push({
      id: 'ord-1001',
      orderNumber: 'RMH-2026-1001',
      customerUserId: demoCustomer.id,
      vendorId: 'vnd-2',
      status: 'delivered',
      subtotalAmount: 23000,
      commissionAmount: 805,
      totalAmount: 23000,
      currencyCode: 'RWF',
      shippingAddress: 'KG 14 Ave, Kimihurura, Kigali',
      paymentProvider: 'MTN MoMo Rwanda (Internal Checkout Foundation)',
      items: [
        {
          listingId: 'lst-10',
          productName: 'Kivu Roasters Single-Origin Rwanda Bourbon Coffee 250g',
          quantity: 2,
          unitPrice: 11500,
          lineTotal: 23000,
        },
      ],
      createdAt: d(3),
    });
  }

  const products: Product[] = [
    {
      id: 'prd-s24-ultra-256',
      canonicalSlug: 'samsung-galaxy-s24-ultra-256gb',
      name: 'Samsung Galaxy S24 Ultra 256GB',
      brand: 'Samsung',
      manufacturer: 'Samsung Electronics',
      modelCode: 'SM-S928B',
      gtin: '8806095308432',
      normalizedSpecsKey: 'samsung|s24|ultra|256gb|12gb',
      categoryId: 'cat-smartphones',
      description: '6.8-inch Dynamic AMOLED 2X display, Snapdragon 8 Gen 3, 256GB UFS 4.0 storage, 12GB RAM, 200MP quad camera, S Pen.',
      images: ['/src/assets/images/prod_samsung_s24_1797525952153.jpg'],
      specs: { Storage: '256GB', RAM: '12GB', Display: '6.8" AMOLED 120Hz', Network: '5G Dual SIM', GTIN: '8806095308432' },
      searchCount: 560,
      viewCount: 1290,
      isApproved: true,
      createdAt: d(22),
      updatedAt: d(1),
    },
    {
      id: 'prd-s24-ultra-512',
      canonicalSlug: 'samsung-galaxy-s24-ultra-512gb',
      name: 'Samsung Galaxy S24 Ultra 512GB',
      brand: 'Samsung',
      manufacturer: 'Samsung Electronics',
      modelCode: 'SM-S928B-512',
      gtin: '8806095308449',
      normalizedSpecsKey: 'samsung|s24|ultra|512gb|12gb',
      categoryId: 'cat-smartphones',
      description: 'High-capacity 512GB edition of the Galaxy S24 Ultra. Kept separate from 256GB listings by specification checks.',
      images: ['/src/assets/images/prod_samsung_s24_1797525952153.jpg'],
      specs: { Storage: '512GB', RAM: '12GB', Display: '6.8" AMOLED 120Hz', Network: '5G Dual SIM', GTIN: '8806095308449' },
      searchCount: 194,
      viewCount: 540,
      isApproved: true,
      createdAt: d(18),
      updatedAt: d(2),
    },
    {
      id: 'prd-macbook-pro-14-m3',
      canonicalSlug: 'apple-macbook-pro-14-m3-16gb-512gb',
      name: 'Apple MacBook Pro 14-inch M3 16GB 512GB',
      brand: 'Apple',
      modelCode: 'MR7J3',
      normalizedSpecsKey: 'apple|macbook|pro|14inch|m3|16gb|512gb',
      categoryId: 'cat-laptops',
      description: '14.2-inch Liquid Retina XDR display, Apple M3 8-core CPU, 16GB unified memory, 512GB NVMe SSD.',
      images: ['/src/assets/images/prod_macbook_pro_1797525953140.jpg'],
      specs: { Processor: 'Apple M3', RAM: '16GB', Storage: '512GB SSD', Display: '14.2" XDR' },
      searchCount: 328,
      viewCount: 980,
      isApproved: true,
      createdAt: d(20),
      updatedAt: d(1),
    },
    {
      id: 'prd-sony-xm5',
      canonicalSlug: 'sony-wh-1000xm5-wireless-anc',
      name: 'Sony WH-1000XM5 Wireless Noise-Canceling Headphones',
      brand: 'Sony',
      modelCode: 'WH1000XM5',
      normalizedSpecsKey: 'sony|wh1000xm5|anc',
      categoryId: 'cat-audio',
      description: 'Multi-microphone active noise cancellation, 30-hour battery life, multipoint Bluetooth 5.2, USB-C charging.',
      images: ['/src/assets/images/prod_sony_headphones_1797525950526.jpg'],
      specs: { Battery: '30 Hours', Driver: '30mm Carbon', Connectivity: 'Bluetooth 5.2', Weight: '250g' },
      searchCount: 276,
      viewCount: 745,
      isApproved: true,
      createdAt: d(19),
      updatedAt: d(1),
    },
    {
      id: 'prd-kivu-coffee-250',
      canonicalSlug: 'kivu-single-origin-bourbon-250g',
      name: 'Kivu Roasters Single-Origin Rwanda Bourbon Coffee 250g',
      brand: 'Kivu Roasters',
      modelCode: 'KR-NYAM-250',
      normalizedSpecsKey: 'kivu|bourbon|250g',
      categoryId: 'cat-coffee',
      description: 'Nyamasheke anaerobic natural Red Bourbon beans roasted in Rwanda.',
      images: ['/src/assets/images/prod_rwanda_coffee_1797525950069.jpg'],
      specs: { Weight: '250g', Origin: 'Nyamasheke, Rwanda', Roast: 'Medium', Varietal: 'Red Bourbon' },
      searchCount: 215,
      viewCount: 680,
      isApproved: true,
      createdAt: d(16),
      updatedAt: d(1),
    },
    {
      id: 'prd-solar-station-1024',
      canonicalSlug: 'ecoflow-delta-2-1024wh-power-station',
      name: 'EcoFlow DELTA 2 Portable Solar Power Station 1024Wh',
      brand: 'EcoFlow',
      modelCode: 'EFD330-1024',
      normalizedSpecsKey: 'ecoflow|delta2|1024wh',
      categoryId: 'cat-energy',
      description: '1024Wh LiFePO4 battery backup and solar inverter delivering 1800W AC output for Rwanda homes and offices.',
      images: ['/src/assets/images/prod_solar_inverter_1797525950401.jpg'],
      specs: { Capacity: '1024Wh LiFePO4', Output: '1800W AC', SolarInput: '500W Max', Warranty: '5 Years' },
      searchCount: 365,
      viewCount: 1120,
      isApproved: true,
      createdAt: d(15),
      updatedAt: d(1),
    },
    {
      id: 'prd-starlink-kit-rw',
      canonicalSlug: 'starlink-standard-kit-v4',
      name: 'Starlink Standard Actuated Satellite Internet Kit V4',
      brand: 'Starlink',
      modelCode: 'SL-STD-V4',
      normalizedSpecsKey: 'starlink|standard|v4',
      categoryId: 'cat-appliances',
      description: 'Low-latency satellite broadband hardware kit with Wi-Fi 6 dual-band router and IP67 dish.',
      images: [],
      specs: { Band: 'Wi-Fi 6 Dual Band', Rating: 'IP67 Dish', Power: '75W Typical', Coverage: 'Up to 297 m2' },
      searchCount: 489,
      viewCount: 1620,
      isApproved: true,
      createdAt: d(14),
      updatedAt: d(1),
    },
    {
      id: 'prd-logitech-mx3s',
      canonicalSlug: 'logitech-mx-master-3s-mouse',
      name: 'Logitech MX Master 3S Wireless Performance Mouse',
      brand: 'Logitech',
      modelCode: '910-006556',
      normalizedSpecsKey: 'logitech|mx|master|3s',
      categoryId: 'cat-audio',
      description: '8000 DPI Darkfield sensor, quiet clicks, MagSpeed scroll wheel, USB-C rechargeable.',
      images: [],
      specs: { Sensor: '8000 DPI', Connectivity: 'Logi Bolt + Bluetooth', Battery: '70 Days', Color: 'Graphite' },
      searchCount: 142,
      viewCount: 390,
      isApproved: true,
      createdAt: d(10),
      updatedAt: d(2),
    },
  ];

  const listings: ProductListing[] = [
    {
      id: 'lst-1',
      productId: 'prd-s24-ultra-256',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-1',
      sellerName: 'Kigali Heights Tech',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Rubavu & Western Corridor', 'Bujumbura Mairie', 'Goma Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB Titanium Gray',
      productUrl: 'https://kigaliheightstech.rw/products/s24-ultra-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 11,
      currentPrice: 1580000,
      originalPrice: 1690000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(20),
    },
    {
      id: 'lst-2',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-partner-feed',
      sellerName: 'Chic Mall Electronics Kigali',
      sellerLocation: 'Kigali, Nyarugenge',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali City', 'Rubavu & Western Corridor'],
      listingType: 'local_stock',
      rawTitle: 'Samsung S24 Ultra 256 GB Smartphone Dual SIM',
      productUrl: 'https://chicmallelectronics.rw/s24-ultra-256gb',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 6,
      currentPrice: 1645000,
      originalPrice: 1720000,
      currencyCode: 'RWF',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(19),
    },
    {
      id: 'lst-3',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-eac-nairobi',
      sellerName: 'Nairobi Mobile Hub (EAC Cross-Border)',
      sellerLocation: 'Nairobi, Westlands',
      countryCode: 'KE',
      sellerCountryCode: 'KE',
      availableCountries: ['KE', 'UG', 'TZ', 'RW'],
      deliveryDestinations: ['Nairobi Metro', 'Mombasa Port Hub', 'Kampala Central', 'Kigali City'],
      listingType: 'cross_border',
      rawTitle: 'Galaxy S24 Ultra 256GB Official Warranty',
      productUrl: 'https://nairobimobilehub.co.ke/galaxy-s24-ultra-256',
      condition: 'new',
      availability: 'low_stock',
      stockQuantity: 3,
      currentPrice: 146500,
      originalPrice: 158000,
      currencyCode: 'KES',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(1),
      createdAt: d(17),
    },
    {
      id: 'lst-4',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-demo-outlier',
      sellerName: 'Remera Express Gadgets',
      sellerLocation: 'Kigali, Remera',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali City'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB Sealed Box',
      productUrl: 'https://remeraexpress.rw/s24-ultra-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 2,
      currentPrice: 2290000,
      originalPrice: null,
      currencyCode: 'RWF',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(1),
      lastScannedAt: d(1),
      createdAt: d(12),
    },
    {
      id: 'lst-5',
      productId: 'prd-s24-ultra-512',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-1',
      sellerName: 'Kigali Heights Tech',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Bujumbura Mairie', 'Goma Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 512GB Titanium Black',
      productUrl: 'https://kigaliheightstech.rw/products/s24-ultra-512',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 5,
      currentPrice: 1840000,
      originalPrice: 1920000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(18),
    },
    {
      id: 'lst-6',
      productId: 'prd-macbook-pro-14-m3',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-1',
      sellerName: 'Kigali Heights Tech',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'BI', 'CD', 'UG'],
      deliveryDestinations: ['Kigali City', 'Bujumbura Mairie', 'Goma Border Hub', 'Kampala Central'],
      listingType: 'local_stock',
      rawTitle: 'Apple MacBook Pro 14 M3 16GB/512GB Space Black',
      productUrl: 'https://kigaliheightstech.rw/products/mbp-14-m3',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 4,
      currentPrice: 2450000,
      originalPrice: 2620000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: true,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(20),
    },
    {
      id: 'lst-7',
      productId: 'prd-macbook-pro-14-m3',
      marketplaceId: 'mkt-eac-kampala',
      sellerName: 'Kampala Pro Workstations',
      sellerLocation: 'Kampala, Nakasero',
      countryCode: 'UG',
      sellerCountryCode: 'UG',
      availableCountries: ['UG', 'KE', 'RW'],
      deliveryDestinations: ['Kampala Central', 'Nairobi Metro', 'Kigali City'],
      listingType: 'cross_border',
      rawTitle: 'MacBook Pro 14 M3 16GB RAM 512GB SSD',
      productUrl: 'https://kampalapro.ug/macbook-pro-14-m3',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 4,
      currentPrice: 6450000,
      originalPrice: 6800000,
      currencyCode: 'UGX',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(1),
      createdAt: d(14),
    },
    {
      id: 'lst-8',
      productId: 'prd-sony-xm5',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-1',
      sellerName: 'Kigali Heights Tech',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'BI'],
      deliveryDestinations: ['Kigali City', 'Rubavu & Western Corridor', 'Bujumbura Mairie'],
      listingType: 'local_stock',
      rawTitle: 'Sony WH-1000XM5 Wireless ANC Black',
      productUrl: 'https://kigaliheightstech.rw/products/sony-xm5',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 9,
      currentPrice: 465000,
      originalPrice: 510000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(19),
    },
    {
      id: 'lst-9',
      productId: 'prd-sony-xm5',
      marketplaceId: 'mkt-demo-outlier',
      sellerName: 'Kimironko Sound Studio',
      sellerLocation: 'Kigali, Kimironko',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali City'],
      listingType: 'local_stock',
      rawTitle: 'Sony WH-1000XM5 Refurbished Certified',
      productUrl: 'https://kimironkosound.rw/xm5-refurb',
      condition: 'refurbished',
      availability: 'low_stock',
      stockQuantity: 2,
      currentPrice: 385000,
      originalPrice: 460000,
      currencyCode: 'RWF',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(1),
      lastScannedAt: d(1),
      createdAt: d(11),
    },
    {
      id: 'lst-10',
      productId: 'prd-kivu-coffee-250',
      sellerId: 'vnd-2',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-2',
      sellerName: 'Kivu Roasters Direct',
      sellerLocation: 'Rubavu & Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Nairobi Metro', 'Kampala Central', 'Bujumbura Mairie', 'Goma Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'Kivu Single-Origin Rwanda Bourbon 250g Whole Bean',
      productUrl: 'https://kivuroasters.rw/shop/nyamasheke-250g',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 64,
      currentPrice: 11500,
      originalPrice: 13000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(16),
    },
    {
      id: 'lst-11',
      productId: 'prd-solar-station-1024',
      sellerId: 'vnd-3',
      marketplaceId: 'mkt-demo-outlier',
      storeId: 'str-3',
      sellerName: 'Nyamirambo Solar Hub',
      sellerLocation: 'Kigali, Nyarugenge',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Bujumbura Mairie', 'Goma Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'EcoFlow DELTA 2 1024Wh Portable Power Station',
      productUrl: 'https://nyamirambosolar.rw/delta-2-1024',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 7,
      currentPrice: 1290000,
      originalPrice: 1380000,
      currencyCode: 'RWF',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(15),
    },
    {
      id: 'lst-12',
      productId: 'prd-starlink-kit-rw',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-1',
      sellerName: 'Kigali Heights Tech',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'KE', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Nairobi Metro', 'Bujumbura Mairie', 'Goma Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'Starlink Standard V4 Hardware Kit (Rwanda)',
      productUrl: 'https://kigaliheightstech.rw/products/starlink-v4',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 14,
      currentPrice: 585000,
      originalPrice: 630000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(14),
    },
    {
      id: 'lst-13',
      productId: 'prd-logitech-mx3s',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor-portal',
      storeId: 'str-1',
      sellerName: 'Kigali Heights Tech',
      sellerLocation: 'Kigali, Gasabo',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW', 'KE', 'UG'],
      deliveryDestinations: ['Kigali City', 'Nairobi Metro', 'Kampala Central'],
      listingType: 'local_stock',
      rawTitle: 'Logitech MX Master 3S Graphite Wireless',
      productUrl: 'https://kigaliheightstech.rw/products/mx-master-3s',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 12,
      currentPrice: 138000,
      originalPrice: 155000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(10),
    },
    // Multi-country East & Central Africa listings (TZ, BI, CD, International Import)
    {
      id: 'lst-14',
      productId: 'prd-solar-station-1024',
      marketplaceId: 'mkt-eac-dar',
      sellerName: 'Kariakoo Energy Systems Dar',
      sellerLocation: 'Dar es Salaam, Ilala',
      countryCode: 'TZ',
      sellerCountryCode: 'TZ',
      availableCountries: ['TZ', 'KE', 'RW', 'BI'],
      deliveryDestinations: ['Dar es Salaam & Kariakoo Hub', 'Kigali City', 'Bujumbura Mairie'],
      listingType: 'local_stock',
      rawTitle: 'EcoFlow DELTA 2 1024Wh Solar Generator Tanzania',
      productUrl: 'https://kariakooenergy.co.tz/ecoflow-delta-2',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 9,
      currentPrice: 2420000,
      originalPrice: 2590000,
      currencyCode: 'TZS',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(9),
    },
    {
      id: 'lst-15',
      productId: 'prd-starlink-kit-rw',
      marketplaceId: 'mkt-greatlakes-bi',
      sellerName: 'Tanganyika Sat & Telecom Bujumbura',
      sellerLocation: 'Bujumbura Mairie',
      countryCode: 'BI',
      sellerCountryCode: 'BI',
      availableCountries: ['BI', 'CD'],
      deliveryDestinations: ['Bujumbura Mairie', 'Goma & Nord-Kivu Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'Starlink Standard V4 Hardware Kit Burundi',
      productUrl: 'https://tanganyikasat.bi/starlink-v4',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 5,
      currentPrice: 1420000,
      originalPrice: 1550000,
      currencyCode: 'BIF',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(8),
    },
    {
      id: 'lst-16',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-greatlakes-cd',
      sellerName: 'Goma Digital Comptoir DRC',
      sellerLocation: 'Goma, Nord-Kivu',
      countryCode: 'CD',
      sellerCountryCode: 'CD',
      availableCountries: ['CD', 'RW'],
      deliveryDestinations: ['Goma & Nord-Kivu Border Hub', 'Kinshasa Metro Air Cargo'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB Dual SIM (Goma)',
      productUrl: 'https://gomadigital.cd/s24-ultra-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 7,
      currentPrice: 1185,
      originalPrice: 1260,
      currencyCode: 'USD',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(7),
    },
    {
      id: 'lst-17',
      productId: 'prd-sony-xm5',
      marketplaceId: 'mkt-greatlakes-cd',
      sellerName: 'Kinshasa Audio & Tech Hub',
      sellerLocation: 'Kinshasa, Gombe',
      countryCode: 'CD',
      sellerCountryCode: 'CD',
      availableCountries: ['CD'],
      deliveryDestinations: ['Kinshasa Metro Air Cargo', 'Goma & Nord-Kivu Border Hub'],
      listingType: 'local_stock',
      rawTitle: 'Sony WH-1000XM5 Casque Sans Fil Kinshasa',
      productUrl: 'https://kinshasaaudio.cd/sony-wh-1000xm5',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 8,
      currentPrice: 995000,
      originalPrice: 1090000,
      currencyCode: 'CDF',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(6),
    },
    {
      id: 'lst-18',
      productId: 'prd-macbook-pro-14-m3',
      marketplaceId: 'mkt-intl-imports',
      sellerName: 'Dubai Direct Freight Hub (Air Cargo)',
      sellerLocation: 'Dubai JAFZA -> EAC Clearance',
      countryCode: 'RW',
      sellerCountryCode: 'AE',
      availableCountries: ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Nairobi Metro', 'Kampala Central', 'Dar es Salaam', 'Bujumbura', 'Kinshasa Metro'],
      listingType: 'international_import',
      rawTitle: 'Apple MacBook Pro 14 M3 16GB/512GB Direct Import',
      productUrl: 'https://eacimports.markethub.rw/mbp-14-m3-direct',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 15,
      currentPrice: 1620,
      originalPrice: 1750,
      currencyCode: 'USD',
      dataProvenance: 'authorized_feed',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(5),
    },
    {
      id: 'lst-19',
      productId: 'prd-logitech-mx3s',
      marketplaceId: 'mkt-eac-nairobi',
      sellerName: 'Nairobi Peripherals Direct',
      sellerLocation: 'Nairobi, CBD',
      countryCode: 'KE',
      sellerCountryCode: 'KE',
      availableCountries: ['KE', 'UG', 'TZ'],
      deliveryDestinations: ['Nairobi Metro', 'Mombasa Port Hub', 'Kampala Central'],
      listingType: 'local_stock',
      rawTitle: 'Logitech MX Master 3S Wireless Mouse Kenya',
      productUrl: 'https://nairobiperipherals.co.ke/mx-master-3s',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 18,
      currentPrice: 13400,
      originalPrice: 14500,
      currencyCode: 'KES',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(5),
    },
    // Regional comparison DEMO reference offers (UG, TZ, International Import) for flagship S24 Ultra 256GB
    {
      id: 'lst-20',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-eac-kampala',
      sellerName: 'Kampala Central Gadgets (DEMO)',
      sellerLocation: 'Kampala, Kampala Road',
      countryCode: 'UG',
      sellerCountryCode: 'UG',
      availableCountries: ['UG', 'RW', 'KE'],
      deliveryDestinations: ['Kampala Central', 'Kigali City', 'Nairobi Metro'],
      listingType: 'cross_border',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB SM-S928B 5G Dual SIM',
      gtin: '8806095308432',
      modelNumber: 'SM-S928B',
      productUrl: 'https://kampalagadgets.ug/s24-ultra-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 6,
      currentPrice: 4120000,
      originalPrice: 4350000,
      currencyCode: 'UGX',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(11),
    },
    {
      id: 'lst-21',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-eac-dar',
      sellerName: 'Dar Tech Plaza (DEMO)',
      sellerLocation: 'Dar es Salaam, Kariakoo',
      countryCode: 'TZ',
      sellerCountryCode: 'TZ',
      availableCountries: ['TZ', 'KE', 'RW'],
      deliveryDestinations: ['Dar es Salaam & Kariakoo Hub', 'Kigali City'],
      listingType: 'cross_border',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB SM-S928B Official',
      gtin: '8806095308432',
      modelNumber: 'SM-S928B',
      productUrl: 'https://dartechplaza.co.tz/s24-ultra-256',
      condition: 'new',
      availability: 'low_stock',
      stockQuantity: 2,
      currentPrice: 2980000,
      originalPrice: 3150000,
      currencyCode: 'TZS',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(1),
      lastScannedAt: d(1),
      createdAt: d(9),
    },
    {
      id: 'lst-22',
      productId: 'prd-s24-ultra-256',
      marketplaceId: 'mkt-intl-imports',
      sellerName: 'Dubai Direct Freight Hub (Air Cargo)',
      sellerLocation: 'Dubai JAFZA -> EAC Clearance',
      countryCode: 'RW',
      sellerCountryCode: 'AE',
      availableCountries: ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'],
      deliveryDestinations: ['Kigali City', 'Nairobi Metro', 'Kampala Central', 'Dar es Salaam'],
      listingType: 'international_import',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB SM-S928B Direct Import',
      gtin: '8806095308432',
      modelNumber: 'SM-S928B',
      productUrl: 'https://eacimports.markethub.rw/s24-ultra-256-direct',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 12,
      currentPrice: 985,
      originalPrice: 1099,
      currencyCode: 'USD',
      dataProvenance: 'authorized_feed',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(12),
    },
  ];

  const makeHistory = (
    id: string,
    listingId: string,
    productId: string,
    countryCode: CountryCode,
    currencyCode: CurrencyCode,
    prev: number | null,
    next: number,
    normalizedRwf: number,
    source: string,
    recordedAt: string,
    availabilityBefore: PriceHistoryEntry['availabilityBefore'] = 'in_stock',
    availabilityAfter: PriceHistoryEntry['availabilityAfter'] = 'in_stock',
  ): PriceHistoryEntry => ({
    id,
    listingId,
    productId,
    countryCode,
    previousPrice: prev,
    newPrice: next,
    price: next,
    originalCurrency: currencyCode,
    currencyCode,
    normalizedCurrency: 'RWF',
    normalizedRwf,
    source,
    availabilityBefore,
    availabilityAfter,
    recordedAt,
  });

  const priceHistory: PriceHistoryEntry[] = [
    makeHistory('ph-1', 'lst-1', 'prd-s24-ultra-256', 'RW', 'RWF', null, 1710000, 1710000, 'Kigali Heights Tech (Vendor Portal)', d(30)),
    makeHistory('ph-2', 'lst-1', 'prd-s24-ultra-256', 'RW', 'RWF', 1710000, 1690000, 1690000, 'Kigali Heights Tech (Vendor Portal)', d(22)),
    makeHistory('ph-3', 'lst-1', 'prd-s24-ultra-256', 'RW', 'RWF', 1690000, 1650000, 1650000, 'Kigali Heights Tech (Vendor Portal)', d(14)),
    makeHistory('ph-4', 'lst-1', 'prd-s24-ultra-256', 'RW', 'RWF', 1650000, 1615000, 1615000, 'Kigali Heights Tech (Vendor Portal)', d(7)),
    makeHistory('ph-5', 'lst-1', 'prd-s24-ultra-256', 'RW', 'RWF', 1615000, 1580000, 1580000, 'Kigali Heights Tech (Vendor Portal)', d(0)),
    makeHistory('ph-5k', 'lst-3', 'prd-s24-ultra-256', 'KE', 'KES', 158000, 146500, 1567209, 'Nairobi Mobile Hub', d(3), 'in_stock', 'low_stock'),
    makeHistory('ph-5u', 'lst-20', 'prd-s24-ultra-256', 'UG', 'UGX', 4350000, 4120000, 1545000, 'Kampala Central Gadgets (DEMO)', d(4)),
    makeHistory('ph-5t', 'lst-21', 'prd-s24-ultra-256', 'TZ', 'TZS', 3150000, 2980000, 1558000, 'Dar Tech Plaza (DEMO)', d(1), 'in_stock', 'low_stock'),
    makeHistory('ph-5d', 'lst-16', 'prd-s24-ultra-256', 'CD', 'USD', 1260, 1185, 1635300, 'Goma Digital Comptoir DRC', d(2)),
    makeHistory('ph-5-512a', 'lst-5', 'prd-s24-ultra-512', 'RW', 'RWF', null, 1780000, 1780000, 'Kigali Heights Tech (Vendor Portal)', d(14)),
    makeHistory('ph-5-512b', 'lst-5', 'prd-s24-ultra-512', 'RW', 'RWF', 1780000, 1840000, 1840000, 'Kigali Heights Tech (Vendor Portal)', d(1)),
    makeHistory('ph-6', 'lst-6', 'prd-macbook-pro-14-m3', 'RW', 'RWF', null, 2650000, 2650000, 'Kigali Heights Tech (Vendor Portal)', d(25)),
    makeHistory('ph-7', 'lst-6', 'prd-macbook-pro-14-m3', 'RW', 'RWF', 2650000, 2590000, 2590000, 'Kigali Heights Tech (Vendor Portal)', d(15)),
    makeHistory('ph-8', 'lst-6', 'prd-macbook-pro-14-m3', 'RW', 'RWF', 2590000, 2510000, 2510000, 'Kigali Heights Tech (Vendor Portal)', d(6)),
    makeHistory('ph-9', 'lst-6', 'prd-macbook-pro-14-m3', 'RW', 'RWF', 2510000, 2450000, 2450000, 'Kigali Heights Tech (Vendor Portal)', d(0)),
    makeHistory('ph-9u', 'lst-7', 'prd-macbook-pro-14-m3', 'UG', 'UGX', 6800000, 6450000, 2418750, 'Kampala Pro Workstations', d(2)),
    makeHistory('ph-10', 'lst-8', 'prd-sony-xm5', 'RW', 'RWF', null, 515000, 515000, 'Kigali Heights Tech (Vendor Portal)', d(20)),
    makeHistory('ph-11', 'lst-8', 'prd-sony-xm5', 'RW', 'RWF', 515000, 495000, 495000, 'Kigali Heights Tech (Vendor Portal)', d(10)),
    makeHistory('ph-12', 'lst-8', 'prd-sony-xm5', 'RW', 'RWF', 495000, 465000, 465000, 'Kigali Heights Tech (Vendor Portal)', d(0)),
    makeHistory('ph-12r', 'lst-9', 'prd-sony-xm5', 'RW', 'RWF', 410000, 385000, 385000, 'Kimironko Sound Studio', d(2), 'in_stock', 'low_stock'),
    makeHistory('ph-12c', 'lst-17', 'prd-sony-xm5', 'CD', 'CDF', 1090000, 995000, 481789, 'Kinshasa Audio & Tech Hub', d(1)),
    makeHistory('ph-13', 'lst-11', 'prd-solar-station-1024', 'RW', 'RWF', null, 1390000, 1390000, 'Demo Catalog Baseline', d(20)),
    makeHistory('ph-14', 'lst-11', 'prd-solar-station-1024', 'RW', 'RWF', 1390000, 1340000, 1340000, 'Demo Catalog Baseline', d(10)),
    makeHistory('ph-15', 'lst-11', 'prd-solar-station-1024', 'RW', 'RWF', 1340000, 1290000, 1290000, 'Demo Catalog Baseline', d(0)),
    makeHistory('ph-15t', 'lst-14', 'prd-solar-station-1024', 'TZ', 'TZS', 2590000, 2420000, 1265000, 'Kariakoo Energy Systems Dar', d(1)),
    makeHistory('ph-16', 'lst-12', 'prd-starlink-kit-rw', 'RW', 'RWF', null, 630000, 630000, 'Kigali Heights Tech (Vendor Portal)', d(18)),
    makeHistory('ph-17', 'lst-12', 'prd-starlink-kit-rw', 'RW', 'RWF', 630000, 605000, 605000, 'Kigali Heights Tech (Vendor Portal)', d(8)),
    makeHistory('ph-18', 'lst-12', 'prd-starlink-kit-rw', 'RW', 'RWF', 605000, 585000, 585000, 'Kigali Heights Tech (Vendor Portal)', d(0)),
    makeHistory('ph-18b', 'lst-15', 'prd-starlink-kit-rw', 'BI', 'BIF', 1550000, 1420000, 671095, 'Tanganyika Sat & Telecom Bujumbura', d(1)),
  ];

  const productMatches: ProductMatchRecord[] = [
    {
      id: 'mat-1',
      canonicalProductId: 'prd-s24-ultra-256',
      listingId: 'lst-2',
      candidateTitle: 'Samsung S24 Ultra 256 GB Smartphone Dual SIM',
      confidenceScore: 0.94,
      matchMethod: 'deterministic_spec',
      status: 'approved',
      rationale: 'Brand (Samsung), model (S24 Ultra), and storage (256GB) match exactly.',
      createdAt: d(10),
    },
    {
      id: 'mat-2',
      canonicalProductId: 'prd-s24-ultra-256',
      listingId: 'lst-5',
      candidateTitle: 'Samsung Galaxy S24 Ultra 512GB Titanium Black',
      confidenceScore: 0.15,
      matchMethod: 'deterministic_spec',
      status: 'rejected',
      rationale: 'Storage capacity mismatch (256GB vs 512GB) — kept in separate canonical product.',
      createdAt: d(9),
    },
    {
      id: 'mat-3',
      canonicalProductId: 'prd-macbook-pro-14-m3',
      listingId: 'lst-7',
      candidateTitle: 'MacBook Pro 14 M3 16GB RAM 512GB SSD',
      confidenceScore: 0.75,
      matchMethod: 'deterministic_spec',
      status: 'pending_review',
      rationale: 'Cross-border EAC listing matches 14-inch M3 16GB/512GB specs; queued for admin verification.',
      createdAt: d(2),
    },
  ];

  const scanJobs: ScanJob[] = [
    {
      id: 'job-seed-1',
      connectorId: 'con-partner-feed',
      connectorName: 'Rwanda Authorized Partner JSON Feed',
      status: 'completed',
      triggerSource: 'scheduler',
      attemptCount: 1,
      maxAttempts: 3,
      nextRetryAt: null,
      timeoutMs: 15000,
      cancelRequested: false,
      productsDiscovered: 1,
      productsUpdated: 1,
      priceChangesDetected: 1,
      stockChangesDetected: 0,
      duplicatesSkipped: 0,
      unavailableMarked: 0,
      startedAt: d(1),
      finishedAt: d(1),
      logs: [
        { id: 'log-1', scanJobId: 'job-seed-1', level: 'info', message: 'Verified authorized feed endpoint and rate limit budget (30 req/min).', createdAt: d(1) },
        { id: 'log-2', scanJobId: 'job-seed-1', level: 'info', message: 'Recorded price history update on Samsung Galaxy S24 Ultra 256GB.', createdAt: d(1) },
      ],
    },
    {
      id: 'job-seed-2',
      connectorId: 'con-kikuu',
      connectorName: 'Kikuu Rwanda',
      status: 'unavailable',
      triggerSource: 'scheduler',
      attemptCount: 1,
      maxAttempts: 3,
      nextRetryAt: null,
      timeoutMs: 15000,
      cancelRequested: false,
      productsDiscovered: 0,
      productsUpdated: 0,
      priceChangesDetected: 0,
      stockChangesDetected: 0,
      duplicatesSkipped: 0,
      unavailableMarked: 0,
      startedAt: d(2),
      finishedAt: d(2),
      logs: [
        { id: 'log-3', scanJobId: 'job-seed-2', level: 'warn', message: 'kikuu.com/robots.txt declares Disallow: / for automated agents; marked unavailable.', createdAt: d(2) },
      ],
    },
  ];

  return {
    adminCredentialHash: null,
    countries: core.countries,
    currencies: core.currencies,
    deliveryDestinations: core.deliveryDestinations,
    fxProviderConfig: core.fxProviderConfig,
    fxRateHistory: [],
    adminCountryScopes: [],
    categories: core.categories,
    users,
    vendors,
    stores,
    products,
    listings,
    priceHistory,
    productMatches,
    connectors: core.connectors,
    scanJobs,
    favorites,
    priceAlerts,
    searches: [
      { id: 'src-1', queryText: 'Starlink Rwanda', countryCode: 'RW', resultsCount: 1, searchedAt: d(1) },
      { id: 'src-2', queryText: 'Galaxy S24 Ultra 256GB', countryCode: 'RW', resultsCount: 1, searchedAt: d(1) },
      { id: 'src-3', queryText: 'EcoFlow DELTA 2', countryCode: 'TZ', resultsCount: 1, searchedAt: d(0) },
      { id: 'src-4', queryText: 'MacBook Pro M3', countryCode: 'CD', resultsCount: 1, searchedAt: d(0) },
    ],
    notifications,
    subscriptionPlans: core.subscriptionPlans,
    businessIntelligencePlans: core.businessIntelligencePlans,
    businessIntelligenceSubscriptions: areDemoAccountsEnabled()
      ? [
          {
            id: 'bisub-demo-researcher',
            userId: 'usr-researcher-1',
            userEmail: 'analyst@markethub.rw',
            userFullName: 'Eric Nshimiyimana',
            planId: 'bi-analyst-pro',
            planName: 'East Africa Retail Analyst',
            organizationName: 'Kigali Retail Insights Group',
            status: 'active',
            billingCycle: 'monthly',
            paymentProvider: 'MTN MoMo Rwanda',
            paymentReference: 'MOMO-BI-2026-001',
            startedAt: d(15),
            expiresAt: new Date(Date.now() + 180 * 86400_000).toISOString(),
            grantedByAdminEmail: 'admin@rwandamarkethub.rw',
            createdAt: d(15),
            updatedAt: d(15),
          },
        ]
      : [],
    intelligenceReportExports: [],
    vendorIntegrations: [],
    orders,
    auditLogs: [
      {
        id: 'aud-1',
        actorEmail: 'system@rwandamarkethub.rw',
        action: 'INITIALIZE_CATALOG',
        targetType: 'system',
        targetId: 'bootstrap',
        details: `Initialized Rwanda MarketHub multi-country catalog (${now}).`,
        createdAt: d(30),
      },
    ],
    settings: core.settings,
  };
}

function hydrateLegacyDb(db: MarketHubDatabase): MarketHubDatabase {
  const core = buildCoreReferenceData();
  const coreConnById = new Map(core.connectors.map((c) => [c.id, c]));
  const coreCountriesByCode = new Map(core.countries.map((c) => [c.code, c]));
  const coreCurrenciesByCode = new Map(core.currencies.map((c) => [c.code, c]));

  // Upgrade currencies cleanly (adds BIF, CDF without dropping saved FX rates)
  const existingCurrCodes = new Set((db.currencies || []).map((c) => c.code));
  db.currencies = [
    ...(db.currencies || []),
    ...core.currencies.filter((c) => !existingCurrCodes.has(c.code)),
  ];

  // Upgrade countries cleanly (adds BI, CD and missing tax/currency config)
  const existingCountryCodes = new Set((db.countries || []).map((c) => c.code));
  db.countries = [
    ...(db.countries || []).map((c) => {
      const def = coreCountriesByCode.get(c.code);
      return {
        ...c,
        supportedCurrencies: c.supportedCurrencies ?? def?.supportedCurrencies ?? [c.defaultCurrency, 'USD'],
        dialCode: c.dialCode ?? def?.dialCode ?? '+250',
        sortOrder: c.sortOrder ?? def?.sortOrder ?? 10,
        taxConfig: c.taxConfig ?? def?.taxConfig ?? {
          vatRatePercent: 18,
          importDutyPercent: 25,
          clearingFeeUsd: 15,
          taxLabel: 'VAT',
        },
        deliveryNotes: c.deliveryNotes ?? def?.deliveryNotes ?? '',
        // Ensure all 6 launch markets are enabled on initial Phase 3 upgrade if BI/CD wasn't configured yet
        isEnabled: c.isEnabled,
      };
    }),
    ...core.countries.filter((c) => !existingCountryCodes.has(c.code)),
  ].sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

  // If upgrading from Phase 2 where KE/UG/TZ were seeded disabled and BI/CD are newly added, enable launch markets cleanly
  if (!existingCountryCodes.has('BI') || !existingCountryCodes.has('CD')) {
    for (const c of db.countries) {
      if (['RW', 'KE', 'UG', 'TZ', 'BI', 'CD'].includes(c.code)) {
        c.isEnabled = true;
      }
    }
  }

  db.deliveryDestinations = db.deliveryDestinations?.length
    ? db.deliveryDestinations
    : core.deliveryDestinations;

  const existingCategorySlugs = new Set((db.categories || []).map((c) => c.slug.toLowerCase()));
  db.categories = [
    ...(db.categories || []),
    ...core.categories.filter((c) => !existingCategorySlugs.has(c.slug.toLowerCase())),
  ].sort((a, b) => a.sortOrder - b.sortOrder);

  db.fxProviderConfig = db.fxProviderConfig ?? core.fxProviderConfig;
  db.fxRateHistory = db.fxRateHistory ?? [];
  db.adminCountryScopes = db.adminCountryScopes ?? [];

  // Reconcile any missing currency metadata
  db.currencies = db.currencies.map((c) => coreCurrenciesByCode.get(c.code) ? { ...coreCurrenciesByCode.get(c.code)!, ...c } : c);

  const legacyPlanMap: Record<string, string> = {
    'plan-starter': 'plan-basic',
    'plan-growth': 'plan-professional',
    'plan-pro': 'plan-enterprise',
  };
  const corePlanById = new Map(core.subscriptionPlans.map((p) => [p.id, p]));
  const existingPlans = (db.subscriptionPlans || []).filter((p) => !legacyPlanMap[p.id]);
  const existingPlanIds = new Set(existingPlans.map((p) => p.id));
  db.subscriptionPlans = [
    ...existingPlans.map((p) => {
      const def = corePlanById.get(p.id);
      return def ? { ...def, ...p, tier: p.tier ?? def.tier, listingVisibility: p.listingVisibility ?? def.listingVisibility, feedIntegrationsEnabled: p.feedIntegrationsEnabled ?? def.feedIntegrationsEnabled, maxVariantsPerProduct: p.maxVariantsPerProduct ?? def.maxVariantsPerProduct, trialDays: p.trialDays ?? def.trialDays, isActive: p.isActive ?? def.isActive } : p;
    }),
    ...core.subscriptionPlans.filter((p) => !existingPlanIds.has(p.id)),
  ].sort((a, b) => a.monthlyPriceRwf - b.monthlyPriceRwf);

  db.vendorIntegrations = db.vendorIntegrations ?? [];

  db.vendors = (db.vendors || []).map((v) => {
    const countryDefault = db.countries.find((c) => c.code === v.countryCode)?.defaultCurrency ?? 'RWF';
    const mappedPlan = legacyPlanMap[v.subscriptionPlanId] ?? v.subscriptionPlanId ?? 'plan-free-trial';
    const canonicalStatus = canonicalizeVerificationStatus(v.verificationStatus);
    return {
      ...v,
      defaultCurrency: v.defaultCurrency ?? countryDefault,
      supportedCountries: v.supportedCountries ?? [v.countryCode],
      crossBorderEnabled: v.crossBorderEnabled ?? false,
      productCategoryIds: v.productCategoryIds ?? [],
      verificationDocuments: v.verificationDocuments ?? [],
      verificationStatus: canonicalStatus,
      subscriptionPlanId: mappedPlan,
      subscriptionStatus: v.subscriptionStatus ?? (mappedPlan === 'plan-free-trial' ? 'trial' : 'active'),
    };
  });

  db.stores = (db.stores || []).map((s) => {
    const ownerVendor = db.vendors.find((v) => v.id === s.vendorId);
    return {
      ...s,
      deliveryDestinations: s.deliveryDestinations ?? [],
      productCategoryIds: s.productCategoryIds ?? ownerVendor?.productCategoryIds ?? [],
      isApproved: s.isApproved ?? (ownerVendor ? canonicalizeVerificationStatus(ownerVendor.verificationStatus) === 'verified' : true),
    };
  });

  db.listings = (db.listings || []).map((l) => ({
    ...l,
    sellerCountryCode: l.sellerCountryCode ?? l.countryCode ?? 'RW',
    availableCountries: l.availableCountries?.length
      ? l.availableCountries
      : [l.sellerCountryCode ?? l.countryCode ?? 'RW'],
    deliveryDestinations: l.deliveryDestinations ?? [],
    listingType: l.listingType ?? (l.dataProvenance === 'authorized_feed' ? 'authorized_feed' : 'local_stock'),
    lastVerifiedAt: l.lastVerifiedAt ?? l.lastScannedAt,
    clickCount: l.clickCount ?? 0,
    searchAppearances: l.searchAppearances ?? 0,
    variants: l.variants ?? [],
  }));

  db.users = (db.users || []).map((u) => ({
    ...u,
    countryScopes: db.adminCountryScopes.filter((s) => s.userId === u.id),
  }));

  const existingConnIds = new Set((db.connectors || []).map((c) => c.id));
  db.connectors = [
    ...(db.connectors || []).map((c) => {
      const def = coreConnById.get(c.id);
      return {
        ...c,
        name: c.id === 'con-partner-feed' && !c.name.startsWith('DEMO:') && def ? def.name : c.name,
        authConfig: c.authConfig ?? def?.authConfig ?? { type: 'none', configured: false },
        extractionConfig: c.extractionConfig ?? def?.extractionConfig ?? { format: 'json_feed' },
        compliance: c.compliance ?? def?.compliance,
        isDemoSource: c.isDemoSource ?? def?.isDemoSource ?? c.id === 'con-partner-feed',
        maxRetries: c.maxRetries ?? def?.maxRetries ?? 3,
        retryBackoffSeconds: c.retryBackoffSeconds ?? def?.retryBackoffSeconds ?? 15,
        lastTestedAt: c.lastTestedAt ?? def?.lastTestedAt ?? null,
        lastTestPassed: c.lastTestPassed ?? def?.lastTestPassed ?? false,
        lastSuccessAt: c.lastSuccessAt ?? c.lastScanAt ?? null,
        lastError: c.lastError ?? null,
        consecutiveFailures: c.consecutiveFailures ?? 0,
      };
    }),
    ...core.connectors.filter((c) => !existingConnIds.has(c.id)),
  ];

  db.priceHistory = (db.priceHistory || []).map((h) => ({
    ...h,
    countryCode: h.countryCode ?? 'RW',
    previousPrice: h.previousPrice ?? null,
    newPrice: h.newPrice ?? h.price,
    originalCurrency: h.originalCurrency ?? h.currencyCode,
    normalizedCurrency: h.normalizedCurrency ?? 'RWF',
    source: h.source ?? 'Recorded catalog snapshot',
  }));

  db.scanJobs = (db.scanJobs || []).map((j) => ({
    ...j,
    triggerSource: j.triggerSource ?? 'manual',
    attemptCount: j.attemptCount ?? 1,
    maxAttempts: j.maxAttempts ?? 3,
    nextRetryAt: j.nextRetryAt ?? null,
    timeoutMs: j.timeoutMs ?? 15000,
    cancelRequested: Boolean(j.cancelRequested),
    stockChangesDetected: j.stockChangesDetected ?? 0,
    duplicatesSkipped: j.duplicatesSkipped ?? 0,
  }));

  // Backfill newly added product GTIN/manufacturer metadata and regional comparison DEMO offers (UG, TZ, INTL)
  const freshSeed = buildDevPreviewDatabase();
  const seedProductById = new Map(freshSeed.products.map((p) => [p.id, p]));
  db.products = (db.products || []).map((p) => {
    const seedP = seedProductById.get(p.id);
    if (!seedP) return p;
    return {
      ...p,
      manufacturer: p.manufacturer ?? seedP.manufacturer,
      gtin: p.gtin ?? seedP.gtin,
      color: p.color ?? seedP.color,
      sizeLabel: p.sizeLabel ?? seedP.sizeLabel,
      packaging: p.packaging ?? seedP.packaging,
    };
  });

  const existingListingIds = new Set((db.listings || []).map((l) => l.id));
  for (const seedListing of freshSeed.listings) {
    if (['lst-20', 'lst-21', 'lst-22'].includes(seedListing.id) && !existingListingIds.has(seedListing.id)) {
      db.listings.push(seedListing);
    }
  }

  const existingHistoryIds = new Set((db.priceHistory || []).map((h) => h.id));
  for (const seedHist of freshSeed.priceHistory) {
    if (!existingHistoryIds.has(seedHist.id) && (seedHist.productId === 'prd-s24-ultra-512' || seedHist.availabilityBefore !== seedHist.availabilityAfter)) {
      db.priceHistory.push(seedHist);
    }
  }

  db.businessIntelligencePlans = db.businessIntelligencePlans?.length
    ? db.businessIntelligencePlans
    : core.businessIntelligencePlans;
  db.businessIntelligenceSubscriptions = db.businessIntelligenceSubscriptions ?? freshSeed.businessIntelligenceSubscriptions;
  db.intelligenceReportExports = db.intelligenceReportExports ?? [];

  return db;
}

export class DevPreviewRepository implements MarketHubRepository {
  readonly mode = 'dev_preview' as const;
  private cachedDb: MarketHubDatabase | null = null;
  private readonly dbPath: string;

  constructor(dbPath = DB_PATH) {
    this.dbPath = dbPath;
  }

  public getInternalDb(): MarketHubDatabase {
    return this.getDb();
  }

  public saveInternalDb(db: MarketHubDatabase): void {
    this.saveDb(db);
  }

  private getDb(): MarketHubDatabase {
    if (this.cachedDb) return this.cachedDb;
    try {
      if (fs.existsSync(this.dbPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.dbPath, 'utf8')) as MarketHubDatabase;
        this.cachedDb = hydrateLegacyDb(parsed);
        return this.cachedDb;
      }
    } catch (err) {
      console.error('[DevPreviewRepository] Failed to read JSON store, re-initializing:', err);
    }
    this.cachedDb = buildDevPreviewDatabase();
    this.saveDb(this.cachedDb);
    return this.cachedDb;
  }

  private saveDb(db: MarketHubDatabase): void {
    this.cachedDb = db;
    if (this.dbPath === DB_PATH && isRunningInTestRunner()) {
      return;
    }
    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmpPath = `${this.dbPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.dbPath);
    } catch (err) {
      console.warn('[DevPreviewRepository] Disk persistence skipped (running in-memory):', err instanceof Error ? err.message : err);
    }
  }

  private addAudit(db: MarketHubDatabase, actorEmail: string, action: string, targetType: string, targetId: string, details: string) {
    db.auditLogs.unshift({
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actorEmail,
      action,
      targetType,
      targetId,
      details,
      createdAt: new Date().toISOString(),
    });
    if (db.auditLogs.length > 500) db.auditLogs = db.auditLogs.slice(0, 500);
  }

  async healthCheck() {
    this.getDb();
    return { ok: true, mode: this.mode, latencyMs: 1 };
  }

  async getBootstrapData(): Promise<BootstrapPayload> {
    const db = this.getDb();
    return {
      countries: db.countries,
      currencies: db.currencies,
      deliveryDestinations: db.deliveryDestinations,
      fxProviderConfig: db.fxProviderConfig,
      categories: db.categories,
      products: db.products.filter((p) => p.isApproved),
      listings: db.listings.filter((l) => l.isApproved),
      stores: db.stores.filter((s) => s.isActive && s.isApproved !== false),
      vendors: db.vendors
        .filter((v) => canonicalizeVerificationStatus(v.verificationStatus) === 'verified')
        .map((v) => ({
          id: v.id,
          businessName: v.businessName,
          city: v.city,
          countryCode: v.countryCode,
          supportedCountries: v.supportedCountries ?? [v.countryCode],
          crossBorderEnabled: Boolean(v.crossBorderEnabled),
          verificationStatus: v.verificationStatus,
          internalCheckoutEnabled: v.internalCheckoutEnabled,
        })),
      connectors: this.enrichConnectors(db),
      subscriptionPlans: db.subscriptionPlans,
      settings: db.settings,
    };
  }

  private enrichConnectors(db: MarketHubDatabase): MarketplaceConnector[] {
    return db.connectors.map((con) => {
      const importedProductCount = db.listings.filter((l) => {
        if (con.accessMode === 'vendor_portal') {
          const isPortal = l.marketplaceId === 'mkt-vendor-portal' || l.marketplaceId === con.id;
          if (!isPortal) return false;
          if (con.id === 'con-vendor-portal') return true;
          return l.sellerCountryCode === con.countryCode || l.countryCode === con.countryCode;
        }
        return (
          l.marketplaceId === con.id ||
          l.marketplaceId === con.slug ||
          (con.id === 'con-partner-feed' && l.marketplaceId === 'mkt-partner-feed')
        );
      }).length;
      return {
        ...con,
        importedProductCount,
        authConfig: {
          ...con.authConfig,
          configured:
            con.authConfig.type === 'none'
              ? true
              : Boolean(con.authConfig.envVarName && process.env[con.authConfig.envVarName]?.trim()),
        },
      };
    });
  }

  async searchProducts(query: ProductSearchQuery): Promise<ProductSearchResultItem[]> {
    const db = this.getDb();
    const q = (query.q ?? '').trim().toLowerCase();
    const brand = (query.brand ?? '').trim().toLowerCase();
    const seller = (query.seller ?? '').trim().toLowerCase();
    const categoryTokens = query.categorySlug ? getEquivalentCategoryTokens(query.categorySlug) : [];
    const matchedCategoryIds = new Set(
      categoryTokens.length > 0
        ? db.categories
            .filter(
              (c) =>
                categoryTokens.includes(c.slug.toLowerCase()) ||
                categoryTokens.includes(c.id.toLowerCase()),
            )
            .map((c) => c.id)
        : [],
    );

    const results = db.products
      .filter((p) => p.isApproved)
      .map((product) => {
        const productListings = db.listings.filter((l) => {
          if (!l.isApproved || l.productId !== product.id) return false;
          if (query.country) {
            if (query.localOnly) {
              if ((l.sellerCountryCode || l.countryCode) !== query.country) return false;
            } else if (!isListingAvailableInCountry(l, query.country)) {
              return false;
            }
          }
          if (query.condition && l.condition !== query.condition) return false;
          if (query.availability && l.availability !== query.availability) return false;
          if (seller && !l.sellerName.toLowerCase().includes(seller)) return false;
          return true;
        });
        const analytics = computePriceAnalytics(productListings, query.currency, db.currencies, query.country);
        return { product, listings: productListings, analytics };
      })
      .filter(({ product, listings, analytics }) => {
        if (query.categorySlug && !matchedCategoryIds.has(product.categoryId) && !categoryTokens.includes(product.categoryId.toLowerCase())) {
          return false;
        }
        if (brand && product.brand.toLowerCase() !== brand) return false;
        if (q) {
          const haystack = `${product.name} ${product.brand} ${product.modelCode} ${product.description}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        if ((query.country || query.condition || query.availability || seller) && listings.length === 0) return false;
        if (query.minPrice != null && Number.isFinite(query.minPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice < query.minPrice)) {
          return false;
        }
        if (query.maxPrice != null && Number.isFinite(query.maxPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice > query.maxPrice)) {
          return false;
        }
        return true;
      });

    if (q.length >= 2) {
      db.searches.unshift({
        id: `src-${Date.now()}`,
        queryText: q,
        countryCode: (query.country || 'RW') as CountryCode,
        resultsCount: results.length,
        searchedAt: new Date().toISOString(),
      });
      if (db.searches.length > 200) db.searches = db.searches.slice(0, 200);
      for (const item of results.slice(0, 5)) {
        item.product.searchCount += 1;
        for (const lst of item.listings) {
          lst.searchAppearances = (lst.searchAppearances ?? 0) + 1;
        }
      }
      this.saveDb(db);
    }

    results.sort((a, b) => {
      if (query.sort === 'lowest_price') return (a.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER) - (b.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER);
      if (query.sort === 'highest_price') return (b.analytics.cheapestPrice ?? 0) - (a.analytics.cheapestPrice ?? 0);
      if (query.sort === 'newest') return b.product.createdAt.localeCompare(a.product.createdAt);
      return b.product.searchCount - a.product.searchCount;
    });

    return results;
  }

  async getProductDetail(
    idOrSlug: string,
    currency: CurrencyCode,
    country?: CountryCode | '',
  ): Promise<ProductDetailResult | null> {
    const db = this.getDb();
    const product = db.products.find((p) => p.id === idOrSlug || p.canonicalSlug === idOrSlug);
    if (!product) return null;

    product.viewCount += 1;
    this.saveDb(db);

    const allListings = db.listings.filter((l) => l.productId === product.id && l.isApproved);
    const listings = country
      ? allListings.filter((l) => isListingAvailableInCountry(l, country))
      : allListings;
    const analytics = computePriceAnalytics(listings, currency, db.currencies, country);
    const history = db.priceHistory
      .filter((h) => h.productId === product.id && (!country || !h.countryCode || h.countryCode === country || listings.some((l) => l.id === h.listingId)))
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    const category = db.categories.find((c) => c.id === product.categoryId);
    const selectedCountry = country ? db.countries.find((c) => c.code === country) : db.countries.find((c) => c.code === 'RW');
    const deliveryDestinations = db.deliveryDestinations.filter(
      (d) => d.isActive && (!country || d.countryCode === country),
    );
    return { product, category, listings, analytics, history, deliveryDestinations, selectedCountry };
  }

  async getPriceHistory(productId?: string): Promise<PriceHistoryEntry[]> {
    const db = this.getDb();
    const list = productId
      ? db.priceHistory.filter((h) => h.productId === productId)
      : db.priceHistory;
    return [...list].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  }

  async getTrends(currency: CurrencyCode, country?: CountryCode | ''): Promise<TrendsResult> {
    const db = this.getDb();
    const approvedProducts = db.products.filter((p) => p.isApproved);
    const productSummaries = approvedProducts.map((p) => {
      const pListings = db.listings.filter(
        (l) => l.productId === p.id && l.isApproved && isListingAvailableInCountry(l, country),
      );
      const analytics = computePriceAnalytics(pListings, currency, db.currencies, country);
      const history = db.priceHistory
        .filter((h) => h.productId === p.id && (!country || h.countryCode === country || pListings.some((l) => l.id === h.listingId)))
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
      let priceChangePercent = 0;
      if (history.length >= 2) {
        const oldest = history[0].normalizedRwf;
        const newest = history[history.length - 1].normalizedRwf;
        if (oldest > 0) priceChangePercent = Number((((newest - oldest) / oldest) * 100).toFixed(1));
      }
      return { product: p, sellerCount: pListings.length, analytics, priceChangePercent };
    });

    const categoryDistribution = db.categories.map((cat) => {
      const count = approvedProducts.filter((p) => p.categoryId === cat.id).length;
      const listingsCount = db.listings.filter((l) => {
        const prod = approvedProducts.find((p) => p.id === l.productId);
        return prod?.categoryId === cat.id && isListingAvailableInCountry(l, country);
      }).length;
      return { category: cat.name, slug: cat.slug, products: count, listings: listingsCount };
    });

    return {
      mostSearched: [...productSummaries].sort((a, b) => b.product.searchCount - a.product.searchCount).slice(0, 6),
      decreasingPrices: [...productSummaries].filter((s) => s.priceChangePercent < 0).sort((a, b) => a.priceChangePercent - b.priceChangePercent),
      increasingPrices: [...productSummaries].filter((s) => s.priceChangePercent > 0).sort((a, b) => b.priceChangePercent - a.priceChangePercent),
      highCompetition: [...productSummaries].filter((s) => s.sellerCount >= 2).sort((a, b) => b.sellerCount - a.sellerCount),
      limitedAvailability: productSummaries.filter((s) => s.sellerCount === 1),
      newlyDiscovered: [...productSummaries].sort((a, b) => b.product.createdAt.localeCompare(a.product.createdAt)).slice(0, 5),
      categoryDistribution,
      recentSearches: db.searches.slice(0, 10),
      totals: {
        products: approvedProducts.length,
        listings: db.listings.filter((l) => l.isApproved && isListingAvailableInCountry(l, country)).length,
        activeConnectors: db.connectors.filter((c) => c.status === 'active').length,
        totalSearches: approvedProducts.reduce((acc, p) => acc + p.searchCount, 0),
      },
    };
  }

  async getIntelligenceContextData() {
    const db = this.getDb();
    return {
      products: db.products,
      listings: db.listings,
      priceHistory: db.priceHistory,
      categories: db.categories,
      countries: db.countries,
      currencies: db.currencies,
      searches: db.searches,
      vendors: db.vendors,
    };
  }

  async listBusinessIntelligencePlans(): Promise<BusinessIntelligencePlan[]> {
    const db = this.getDb();
    return db.businessIntelligencePlans.filter((p) => p.isActive);
  }

  async getUserBusinessIntelAccess(userId: string, userRole: UserRole): Promise<BusinessIntelAccessStatus> {
    const db = this.getDb();
    if (userRole === 'super_admin' || userRole === 'admin') {
      return {
        hasAccess: true,
        accessReason: 'admin',
        canExportCsv: true,
        planId: 'bi-enterprise-intel',
        planName: 'Administrator Governance Access',
        expiresAt: null,
        subscription: null,
        upgradeRequired: false,
      };
    }

    const nowMs = Date.now();
    const activeSubs = db.businessIntelligenceSubscriptions
      .filter((s) => s.userId === userId && (s.status === 'active' || s.status === 'trialing'))
      .filter((s) => !s.expiresAt || Date.parse(s.expiresAt) > nowMs)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

    for (const sub of activeSubs) {
      const plan = db.businessIntelligencePlans.find((p) => p.id === sub.planId);
      if (plan && plan.reportsEnabled) {
        return {
          hasAccess: true,
          accessReason: 'bi_subscription',
          canExportCsv: plan.csvExportEnabled,
          planId: plan.id,
          planName: plan.name,
          expiresAt: sub.expiresAt,
          subscription: { ...sub, planName: plan.name },
          upgradeRequired: false,
        };
      }
    }

    // Paid vendor plans (monthlyPriceRwf > 0) with marketIntelAccess also qualify
    const vendor = db.vendors.find((v) => v.ownerUserId === userId);
    if (vendor && vendor.subscriptionStatus === 'active') {
      const vendorPlan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId);
      if (vendorPlan && vendorPlan.monthlyPriceRwf > 0 && vendorPlan.marketIntelAccess) {
        return {
          hasAccess: true,
          accessReason: 'vendor_paid_plan',
          canExportCsv: true,
          planId: vendorPlan.id,
          planName: `${vendorPlan.name} Merchant Plan`,
          expiresAt: null,
          subscription: null,
          upgradeRequired: false,
        };
      }
    }

    return {
      hasAccess: false,
      accessReason: 'none',
      canExportCsv: false,
      planId: 'bi-free-preview',
      planName: 'Market Explorer (Free Preview)',
      expiresAt: null,
      subscription: activeSubs[0] ?? null,
      upgradeRequired: true,
    };
  }

  async subscribeBusinessIntelligence(input: {
    userId: string;
    userEmail: string;
    planId: string;
    organizationName: string;
    billingCycle: 'monthly' | 'annual';
    paymentProvider: string;
    paymentReference?: string;
  }): Promise<BusinessIntelligenceSubscription> {
    const db = this.getDb();
    const plan = db.businessIntelligencePlans.find((p) => p.id === input.planId && p.isActive);
    if (!plan) {
      throw new Error('Selected Business Intelligence plan was not found.');
    }
    const user = db.users.find((u) => u.id === input.userId);
    const now = new Date();
    const durationDays = input.billingCycle === 'annual' ? 365 : 30;
    const expiresAt = plan.monthlyPriceRwf > 0
      ? new Date(now.getTime() + durationDays * 86400_000).toISOString()
      : null;

    const existing = db.businessIntelligenceSubscriptions.find((s) => s.userId === input.userId);
    if (existing) {
      existing.planId = plan.id;
      existing.planName = plan.name;
      existing.organizationName = input.organizationName.trim() || user?.fullName || input.userEmail;
      existing.status = 'active';
      existing.billingCycle = input.billingCycle;
      existing.paymentProvider = input.paymentProvider;
      existing.paymentReference = input.paymentReference ?? `BI-${Date.now()}`;
      existing.startedAt = now.toISOString();
      existing.expiresAt = expiresAt;
      existing.updatedAt = now.toISOString();
      this.addAudit(
        db,
        input.userEmail,
        'SUBSCRIBE_BUSINESS_INTEL',
        'bi_subscription',
        existing.id,
        `Subscribed to ${plan.name} (${input.billingCycle}) for "${existing.organizationName}".`,
      );
      this.saveDb(db);
      return existing;
    }

    const sub: BusinessIntelligenceSubscription = {
      id: `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: input.userId,
      userEmail: user?.email ?? input.userEmail,
      userFullName: user?.fullName,
      planId: plan.id,
      planName: plan.name,
      organizationName: input.organizationName.trim() || user?.fullName || input.userEmail,
      status: 'active',
      billingCycle: input.billingCycle,
      paymentProvider: input.paymentProvider,
      paymentReference: input.paymentReference ?? `BI-${Date.now()}`,
      startedAt: now.toISOString(),
      expiresAt,
      grantedByAdminEmail: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    db.businessIntelligenceSubscriptions.unshift(sub);
    this.addAudit(
      db,
      input.userEmail,
      'SUBSCRIBE_BUSINESS_INTEL',
      'bi_subscription',
      sub.id,
      `Activated ${plan.name} (${input.billingCycle}) for "${sub.organizationName}".`,
    );
    this.saveDb(db);
    return sub;
  }

  async adminListBusinessIntelligenceOverview() {
    const db = this.getDb();
    const userById = new Map(db.users.map((u) => [u.id, u]));
    const planById = new Map(db.businessIntelligencePlans.map((p) => [p.id, p]));
    return {
      plans: db.businessIntelligencePlans,
      subscriptions: db.businessIntelligenceSubscriptions.map((s) => {
        const u = userById.get(s.userId);
        const p = planById.get(s.planId);
        return {
          ...s,
          userEmail: s.userEmail ?? u?.email,
          userFullName: s.userFullName ?? u?.fullName,
          planName: s.planName ?? p?.name,
        };
      }),
      exports: db.intelligenceReportExports.slice(0, 100),
    };
  }

  async adminUpdateBusinessIntelligenceSubscription(input: {
    userId: string;
    actorEmail: string;
    planId: string;
    status: BiSubscriptionStatus;
    organizationName?: string;
    billingCycle?: 'monthly' | 'annual';
    expiresAt?: string | null;
  }): Promise<BusinessIntelligenceSubscription> {
    const db = this.getDb();
    const user = db.users.find((u) => u.id === input.userId);
    if (!user) throw new Error('Target user not found.');
    const plan = db.businessIntelligencePlans.find((p) => p.id === input.planId);
    if (!plan) throw new Error('Business Intelligence plan not found.');

    const now = new Date().toISOString();
    let sub = db.businessIntelligenceSubscriptions.find((s) => s.userId === input.userId);
    if (!sub) {
      sub = {
        id: `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: user.id,
        userEmail: user.email,
        userFullName: user.fullName,
        planId: plan.id,
        planName: plan.name,
        organizationName: input.organizationName?.trim() || user.fullName,
        status: input.status,
        billingCycle: input.billingCycle ?? 'monthly',
        paymentProvider: 'Admin Grant',
        paymentReference: null,
        startedAt: now,
        expiresAt: input.expiresAt !== undefined ? input.expiresAt : new Date(Date.now() + 90 * 86400_000).toISOString(),
        grantedByAdminEmail: input.actorEmail,
        createdAt: now,
        updatedAt: now,
      };
      db.businessIntelligenceSubscriptions.unshift(sub);
    } else {
      sub.planId = plan.id;
      sub.planName = plan.name;
      sub.status = input.status;
      if (input.organizationName !== undefined) sub.organizationName = input.organizationName.trim();
      if (input.billingCycle) sub.billingCycle = input.billingCycle;
      if (input.expiresAt !== undefined) sub.expiresAt = input.expiresAt;
      sub.grantedByAdminEmail = input.actorEmail;
      sub.updatedAt = now;
    }

    this.addAudit(
      db,
      input.actorEmail,
      'ADMIN_UPDATE_BI_SUBSCRIPTION',
      'bi_subscription',
      sub.id,
      `Set user=${user.email} plan=${plan.id} status=${input.status}.`,
    );
    this.saveDb(db);
    return sub;
  }

  async recordIntelligenceReportExport(input: {
    userId: string | null;
    actorEmail: string;
    reportType: BusinessReportKey | 'all';
    countryCode: CountryCode | 'ALL';
    currencyCode: CurrencyCode;
    dateFrom: string | null;
    dateTo: string | null;
    rowCount: number;
  }): Promise<IntelligenceReportExport> {
    const db = this.getDb();
    const entry: IntelligenceReportExport = {
      id: `biexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: input.userId,
      actorEmail: input.actorEmail,
      reportType: input.reportType,
      countryCode: input.countryCode,
      currencyCode: input.currencyCode,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      rowCount: input.rowCount,
      exportedAt: new Date().toISOString(),
    };
    db.intelligenceReportExports.unshift(entry);
    db.intelligenceReportExports = db.intelligenceReportExports.slice(0, 250);
    this.addAudit(
      db,
      input.actorEmail,
      'EXPORT_BI_REPORT_CSV',
      'intelligence_report',
      input.reportType,
      `Exported CSV report=${input.reportType}, country=${input.countryCode}, currency=${input.currencyCode}, rows=${input.rowCount}.`,
    );
    this.saveDb(db);
    return entry;
  }

  async getAdminCredentialHash(): Promise<string | null> {
    return this.getDb().adminCredentialHash;
  }

  async claimSuperAdmin(input: { email: string; passwordHash: string; fullName: string }): Promise<UserAccount> {
    const db = this.getDb();
    if (db.adminCredentialHash) throw new Error('Super Admin access has already been claimed.');
    db.adminCredentialHash = input.passwordHash;
    let adminUser = db.users.find((u) => u.role === 'super_admin');
    if (!adminUser) {
      adminUser = {
        id: 'usr-super-admin',
        email: input.email,
        passwordHash: input.passwordHash,
        fullName: input.fullName,
        role: 'super_admin',
        countryCode: 'RW',
        preferredCurrency: 'RWF',
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      db.users.unshift(adminUser);
    } else {
      adminUser.email = input.email;
      adminUser.passwordHash = input.passwordHash;
      adminUser.fullName = input.fullName;
    }
    this.addAudit(db, input.email, 'CLAIM_SUPER_ADMIN', 'user', adminUser.id, 'First-run Super Admin access claimed.');
    this.saveDb(db);
    return adminUser;
  }

  async ensureEnvAdminUser(email: string, passwordHash: string): Promise<UserAccount> {
    const db = this.getDb();
    let adminUser = db.users.find((u) => u.role === 'super_admin');
    if (!adminUser) {
      adminUser = {
        id: 'usr-super-admin',
        email,
        passwordHash,
        fullName: 'Platform Super Admin',
        role: 'super_admin',
        countryCode: 'RW',
        preferredCurrency: 'RWF',
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      db.users.unshift(adminUser);
      this.saveDb(db);
    }
    return adminUser;
  }

  async getUserByEmail(email: string) {
    return this.getDb().users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null;
  }

  async getUserById(userId: string) {
    return this.getDb().users.find((u) => u.id === userId) ?? null;
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    role: UserRole;
    countryCode: CountryCode;
  }): Promise<UserAccount> {
    const db = this.getDb();
    const user: UserAccount = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      role: input.role,
      countryCode: input.countryCode,
      preferredCurrency: 'RWF',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    this.saveDb(db);
    return user;
  }

  async getUserProfileData(userId: string) {
    const db = this.getDb();
    const user = db.users.find((u) => u.id === userId);
    if (!user) return null;
    const vendor = db.vendors.find((v) => v.ownerUserId === user.id) ?? null;
    const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) ?? null : null;
    return {
      user,
      favorites: db.favorites.filter((f) => f.userId === user.id),
      priceAlerts: db.priceAlerts.filter((a) => a.userId === user.id),
      notifications: db.notifications.filter((n) => n.userId === user.id),
      orders: db.orders.filter((o) => o.customerUserId === user.id),
      vendor,
      store,
      vendorOrders: vendor ? db.orders.filter((o) => o.vendorId === vendor.id) : [],
    };
  }

  async toggleFavorite(userId: string, productId: string) {
    const db = this.getDb();
    if (!db.products.some((p) => p.id === productId)) throw new Error('Product not found.');
    const existingIdx = db.favorites.findIndex((f) => f.userId === userId && f.productId === productId);
    let saved = false;
    if (existingIdx >= 0) {
      db.favorites.splice(existingIdx, 1);
    } else {
      db.favorites.unshift({
        id: `fav-${Date.now()}`,
        userId,
        productId,
        createdAt: new Date().toISOString(),
      });
      saved = true;
    }
    this.saveDb(db);
    return { saved, favorites: db.favorites.filter((f) => f.userId === userId) };
  }

  async createPriceAlert(userId: string, productId: string, targetPrice: number, currencyCode: CurrencyCode) {
    const db = this.getDb();
    if (!db.products.some((p) => p.id === productId)) throw new Error('Product not found.');
    const alert = {
      id: `alt-${Date.now()}`,
      userId,
      productId,
      targetPrice,
      currencyCode,
      isActive: true,
      lastTriggeredAt: null,
      createdAt: new Date().toISOString(),
    };
    db.priceAlerts.unshift(alert);
    this.saveDb(db);
    return { alert, priceAlerts: db.priceAlerts.filter((a) => a.userId === userId) };
  }

  async deletePriceAlert(userId: string, alertId: string): Promise<boolean> {
    const db = this.getDb();
    const idx = db.priceAlerts.findIndex((a) => a.id === alertId && a.userId === userId);
    if (idx === -1) return false;
    db.priceAlerts.splice(idx, 1);
    this.saveDb(db);
    return true;
  }

  async markNotificationsRead(userId: string): Promise<void> {
    const db = this.getDb();
    for (const n of db.notifications) if (n.userId === userId) n.isRead = true;
    this.saveDb(db);
  }

  async createAdminNotification(title: string, message: string): Promise<void> {
    const db = this.getDb();
    const admins = db.users.filter((u) => u.role === 'admin' || u.role === 'super_admin');
    const now = new Date().toISOString();
    for (const admin of admins) {
      db.notifications.unshift({
        id: `notif-swp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: admin.id,
        title,
        body: message,
        notificationType: 'scan_alert',
        isRead: false,
        createdAt: now,
      });
    }
    this.saveDb(db);
  }

  async createOrder(input: {
    customerUserId: string;
    items: { listingId: string; quantity: number }[];
    shippingAddress: string;
    paymentProvider: string;
    countryCode?: CountryCode;
  }): Promise<OrderRecord> {
    const db = this.getDb();
    if (!db.settings.internalCheckoutEnabled) throw new Error('Internal marketplace checkout is currently disabled.');

    const orderItems: OrderRecord['items'] = [];
    let subtotalRwf = 0;
    let primaryVendorId = '';

    for (const entry of input.items) {
      const listing = db.listings.find((l) => l.id === entry.listingId && l.isApproved);
      if (!listing) throw new Error(`Listing ${entry.listingId} not found.`);
      if (listing.purchaseChannel !== 'internal_checkout') {
        throw new Error(`Listing "${listing.rawTitle}" is an external seller listing.`);
      }
      if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 50) {
        throw new Error('Invalid item quantity.');
      }
      const store = db.stores.find((s) => s.id === listing.storeId);
      if (store && !primaryVendorId) primaryVendorId = store.vendorId;
      const unitPriceRwf = convertCurrency(listing.currentPrice, listing.currencyCode, 'RWF', db.currencies);
      const lineTotal = unitPriceRwf * entry.quantity;
      subtotalRwf += lineTotal;
      const prod = db.products.find((p) => p.id === listing.productId);
      orderItems.push({
        listingId: listing.id,
        productName: prod?.name ?? listing.rawTitle,
        quantity: entry.quantity,
        unitPrice: unitPriceRwf,
        lineTotal,
      });
    }

    const vendor = db.vendors.find((v) => v.id === primaryVendorId);
    const plan = db.subscriptionPlans.find((p) => p.id === vendor?.subscriptionPlanId);
    const rate = plan?.commissionRatePercent ?? db.settings.defaultCommissionPercent;
    const commissionAmount = Math.round((subtotalRwf * rate) / 100);

    const newOrder: OrderRecord = {
      id: `ord-${Date.now()}`,
      orderNumber: `RMH-${new Date().getFullYear()}-${String(db.orders.length + 1001)}`,
      customerUserId: input.customerUserId,
      vendorId: primaryVendorId || 'vnd-1',
      countryCode: input.countryCode ?? 'RW',
      status: 'pending',
      subtotalAmount: subtotalRwf,
      commissionAmount,
      totalAmount: subtotalRwf,
      currencyCode: 'RWF',
      shippingAddress: input.shippingAddress,
      paymentProvider: input.paymentProvider,
      items: orderItems,
      createdAt: new Date().toISOString(),
    };
    db.orders.unshift(newOrder);
    db.notifications.unshift({
      id: `ntf-${Date.now()}`,
      userId: input.customerUserId,
      title: `Order ${newOrder.orderNumber} Recorded`,
      body: `Total ${subtotalRwf.toLocaleString()} RWF via ${input.paymentProvider}.`,
      notificationType: 'order_update',
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    this.saveDb(db);
    return newOrder;
  }

  async reportListing(listingId: string, actorEmail: string, reason: string): Promise<boolean> {
    const db = this.getDb();
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) return false;
    listing.isReported = true;
    listing.reportReason = reason;
    this.addAudit(db, actorEmail, 'REPORT_LISTING', 'listing', listing.id, reason);
    this.saveDb(db);
    return true;
  }

  async upsertVendorStore(input: Parameters<MarketHubRepository['upsertVendorStore']>[0]) {
    const db = this.getDb();
    const now = new Date().toISOString();
    const { country, currency } = resolveVendorCountryAndCurrency(
      input.countryCode,
      input.defaultCurrency,
      db.countries,
    );
    const supportedCountries = input.supportedCountries?.length
      ? Array.from(new Set([country.code, ...input.supportedCountries]))
      : [country.code];
    const deliveryDestinations = input.deliveryDestinations ?? [];
    const productCategoryIds = Array.isArray(input.productCategoryIds)
      ? input.productCategoryIds.filter((id) => db.categories.some((c) => c.id === id || c.slug === id))
      : undefined;

    const existingVendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
    let vendor: Vendor;
    if (!existingVendor) {
      const trialPlan = db.subscriptionPlans.find((p) => p.id === 'plan-free-trial') ?? db.subscriptionPlans[0];
      const trialDays = trialPlan?.trialDays ?? 30;
      vendor = {
        id: `vnd-${Date.now()}`,
        ownerUserId: input.ownerUserId,
        businessName: input.businessName,
        registrationNumber: input.registrationNumber || 'PENDING-REG',
        taxId: input.taxId || undefined,
        contactEmail: input.contactEmail || input.ownerEmail,
        contactPhone: input.contactPhone,
        countryCode: country.code,
        defaultCurrency: currency,
        supportedCountries,
        crossBorderEnabled: Boolean(input.crossBorderEnabled),
        city: input.city,
        businessAddress: input.businessAddress || '',
        productCategoryIds: productCategoryIds ?? [],
        logoUrl: input.logoUrl || undefined,
        verificationDocuments: input.verificationDocuments ?? [],
        verificationStatus: 'pending',
        internalCheckoutEnabled: false,
        subscriptionPlanId: trialPlan?.id ?? 'plan-free-trial',
        subscriptionStatus: trialDays > 0 ? 'trial' : 'active',
        trialEndsAt: trialDays > 0 ? new Date(Date.now() + trialDays * 86400_000).toISOString() : null,
        createdAt: now,
      };
      db.vendors.unshift(vendor);
    } else {
      vendor = existingVendor;
      vendor.businessName = input.businessName;
      vendor.registrationNumber = input.registrationNumber || vendor.registrationNumber;
      if (input.taxId !== undefined) vendor.taxId = input.taxId || undefined;
      if (input.contactEmail) vendor.contactEmail = input.contactEmail;
      vendor.contactPhone = input.contactPhone || vendor.contactPhone;
      vendor.city = input.city;
      if (input.businessAddress !== undefined) vendor.businessAddress = input.businessAddress;
      vendor.countryCode = country.code;
      vendor.defaultCurrency = currency;
      vendor.supportedCountries = supportedCountries;
      if (typeof input.crossBorderEnabled === 'boolean') vendor.crossBorderEnabled = input.crossBorderEnabled;
      if (productCategoryIds !== undefined) vendor.productCategoryIds = productCategoryIds;
      if (input.logoUrl !== undefined) vendor.logoUrl = input.logoUrl || undefined;
      if (input.verificationDocuments !== undefined) vendor.verificationDocuments = input.verificationDocuments;
    }

    let store = db.stores.find((s) => s.vendorId === vendor.id);
    if (!store) {
      store = {
        id: `str-${Date.now()}`,
        vendorId: vendor.id,
        name: input.storeName,
        slug: `${input.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
        description: input.description,
        websiteUrl: input.websiteUrl,
        logoUrl: input.logoUrl || vendor.logoUrl,
        locationLabel: `${input.city}, ${country.code}`,
        businessAddress: input.businessAddress || vendor.businessAddress,
        contactEmail: input.contactEmail || vendor.contactEmail,
        contactPhone: input.contactPhone || vendor.contactPhone,
        countryCode: country.code,
        defaultCurrency: currency,
        deliveryDestinations,
        productCategoryIds: productCategoryIds ?? vendor.productCategoryIds ?? [],
        isActive: true,
        isApproved: canonicalizeVerificationStatus(vendor.verificationStatus) === 'verified',
        approvedAt: canonicalizeVerificationStatus(vendor.verificationStatus) === 'verified' ? now : null,
        createdAt: now,
      };
      db.stores.unshift(store);
    } else {
      store.name = input.storeName;
      store.description = input.description;
      store.websiteUrl = input.websiteUrl;
      if (input.logoUrl !== undefined) store.logoUrl = input.logoUrl || undefined;
      store.locationLabel = `${input.city}, ${country.code}`;
      if (input.businessAddress !== undefined) store.businessAddress = input.businessAddress;
      if (input.contactEmail) store.contactEmail = input.contactEmail;
      if (input.contactPhone) store.contactPhone = input.contactPhone;
      store.countryCode = country.code;
      store.defaultCurrency = currency;
      if (input.deliveryDestinations) store.deliveryDestinations = deliveryDestinations;
      if (productCategoryIds !== undefined) store.productCategoryIds = productCategoryIds;
    }
    this.saveDb(db);
    return { vendor, store };
  }

  private assertVendorPublishingAllowance(db: MarketHubDatabase, vendor: Vendor | undefined, store: MarketHubDatabase['stores'][number] | undefined, incomingCount = 1) {
    if (!vendor) {
      return { publishLiveImmediately: true, plan: db.subscriptionPlans[0] };
    }
    const policy = canVendorPublishProducts(vendor.verificationStatus);
    if (!policy.allowed) {
      throw new Error(`FORBIDDEN: ${policy.reason}`);
    }
    const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId) ?? db.subscriptionPlans[0];
    if (plan) {
      const currentCount = db.listings.filter(
        (l) => (store && l.storeId === store.id) || l.sellerId === vendor.id,
      ).length;
      if (currentCount + incomingCount > plan.maxListings) {
        throw new Error(
          `PLAN_LIMIT: Your ${plan.name} plan allows up to ${plan.maxListings} products (currently ${currentCount}). Upgrade your subscription plan to publish more listings.`,
        );
      }
    }
    return { publishLiveImmediately: policy.publishLiveImmediately, plan };
  }

  async createVendorProduct(input: Parameters<MarketHubRepository['createVendorProduct']>[0]) {
    const db = this.getDb();
    const vendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
    const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : db.stores[0];
    const { publishLiveImmediately, plan } = this.assertVendorPublishingAllowance(db, vendor, store, 1);
    const now = new Date().toISOString();

    const sanitizedVariants = sanitizeProductVariants(input.variants, plan?.maxVariantsPerProduct ?? 10);

    let bestUncertain: { product: Product; score: ReturnType<typeof computeProductMatchScore> } | null = null;
    let product = db.products.find((p) => {
      const m = computeProductMatchScore(p.name, input.name);
      if (m.compatible && !m.shouldGroup && m.needsHumanReview && !bestUncertain) {
        bestUncertain = { product: p, score: m };
      }
      return m.compatible && m.shouldGroup;
    });

    if (!product) {
      const cat = db.categories.find((c) => c.id === input.categoryId || c.slug === input.categoryId) ?? db.categories[0];
      const specs: Record<string, string> = { Brand: input.brand, Condition: input.condition };
      if (input.color) specs.Color = input.color;
      if (input.sizeLabel) specs.Size = input.sizeLabel;
      if (input.packaging) specs.Packaging = input.packaging;
      product = {
        id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        canonicalSlug: `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
        name: input.name,
        brand: normalizeBrandName(input.brand, input.name) || input.brand,
        modelCode: input.modelCode || 'VENDOR-SKU',
        gtin: input.gtin || undefined,
        color: input.color || undefined,
        sizeLabel: input.sizeLabel || undefined,
        packaging: input.packaging || undefined,
        normalizedSpecsKey: input.name.toLowerCase(),
        categoryId: cat?.id ?? input.categoryId,
        description: input.description,
        images: input.imageUrl ? [input.imageUrl] : [],
        specs,
        searchCount: 1,
        viewCount: 1,
        isApproved: true,
        createdAt: now,
        updatedAt: now,
      };
      db.products.unshift(product);
    } else if (input.imageUrl && product.images.length === 0) {
      product.images = [input.imageUrl];
      product.updatedAt = now;
    }

    const sellerCountry = vendor?.countryCode ?? store?.countryCode ?? 'RW';
    const availableCountries = input.availableCountries?.length
      ? input.availableCountries
      : vendor?.supportedCountries?.length
        ? vendor.supportedCountries
        : [sellerCountry];
    const deliveryDestinations = input.deliveryDestinations?.length
      ? input.deliveryDestinations
      : store?.deliveryDestinations ?? [];

    const listing: ProductListing = {
      id: `lst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      productId: product.id,
      sellerId: vendor?.id,
      marketplaceId: 'mkt-vendor-portal',
      storeId: store?.id,
      sellerName: store?.name ?? vendor?.businessName ?? input.ownerEmail,
      sellerLocation: store?.locationLabel ?? 'Kigali, Rwanda',
      countryCode: sellerCountry,
      sellerCountryCode: sellerCountry,
      availableCountries,
      deliveryDestinations,
      listingType: input.listingType ?? (availableCountries.length > 1 ? 'cross_border' : 'local_stock'),
      rawTitle: input.name,
      productUrl: input.productUrl,
      imageUrl: input.imageUrl || undefined,
      gtin: input.gtin || undefined,
      modelNumber: input.modelCode || undefined,
      color: input.color || undefined,
      sizeLabel: input.sizeLabel || undefined,
      packaging: input.packaging || undefined,
      variants: sanitizedVariants,
      condition: input.condition,
      availability: input.stockQuantity > 0 ? (input.stockQuantity <= 3 ? 'low_stock' : 'in_stock') : 'out_of_stock',
      stockQuantity: Math.max(0, Math.floor(input.stockQuantity)),
      currentPrice: input.price,
      originalPrice: null,
      currencyCode: input.currencyCode,
      dataProvenance: 'verified_vendor',
      purchaseChannel: vendor?.internalCheckoutEnabled ? 'internal_checkout' : 'external_seller',
      isSponsored: false,
      isApproved: publishLiveImmediately,
      clickCount: 0,
      searchAppearances: 0,
      lastVerifiedAt: now,
      lastScannedAt: now,
      createdAt: now,
    };
    db.listings.unshift(listing);
    db.priceHistory.push({
      id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      listingId: listing.id,
      productId: product.id,
      countryCode: sellerCountry,
      previousPrice: null,
      newPrice: input.price,
      price: input.price,
      originalCurrency: input.currencyCode,
      currencyCode: input.currencyCode,
      normalizedCurrency: 'RWF',
      normalizedRwf: convertCurrency(input.price, input.currencyCode, 'RWF', db.currencies),
      source: `${listing.sellerName} (Vendor Portal)`,
      availabilityBefore: null,
      availabilityAfter: listing.availability,
      recordedAt: now,
    });

    let matchQueued = false;
    if (bestUncertain && (bestUncertain as { product: Product; score: ReturnType<typeof computeProductMatchScore> }).product.id !== product.id) {
      const uncertain = bestUncertain as { product: Product; score: ReturnType<typeof computeProductMatchScore> };
      db.productMatches.unshift({
        id: `mat-${Date.now()}`,
        canonicalProductId: uncertain.product.id,
        listingId: listing.id,
        candidateTitle: input.name,
        confidenceScore: uncertain.score.confidence,
        imageSimilarity: uncertain.score.imageSimilarity,
        matchMethod: 'deterministic_spec',
        status: 'pending_review',
        rationale: `Moderate confidence (${Math.round(uncertain.score.confidence * 100)}%) vs "${uncertain.product.name}"; queued for human review.`,
        createdAt: now,
      });
      matchQueued = true;
    }

    this.saveDb(db);
    return { product, listing, matchQueued };
  }

  async importVendorCsv(input: { ownerUserId: string; ownerEmail: string; csvText: string }) {
    const db = this.getDb();
    const parsed = parseCsvListings(input.csvText);
    if (parsed.rows.length === 0) {
      throw new Error(parsed.errors[0] || 'No valid rows found in CSV.');
    }

    const vendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
    const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : db.stores[0];
    const { publishLiveImmediately, plan } = this.assertVendorPublishingAllowance(db, vendor, store, 0);
    if (vendor && plan && !plan.csvBulkImport) {
      throw new Error(`PLAN_LIMIT: CSV bulk import is not enabled on your ${plan.name} plan.`);
    }

    const sellerName = store?.name ?? vendor?.businessName ?? input.ownerEmail;
    const sellerCountry = vendor?.countryCode ?? store?.countryCode ?? 'RW';
    const now = new Date().toISOString();
    let importedCount = 0;
    let duplicatesSkipped = 0;
    const errors = [...parsed.errors];
    const currentCount = vendor
      ? db.listings.filter((l) => (store && l.storeId === store.id) || l.sellerId === vendor.id).length
      : 0;
    const maxListings = plan?.maxListings ?? 10000;

    for (const row of parsed.rows) {
      if (vendor && currentCount + importedCount >= maxListings) {
        errors.push(`Reached ${plan?.name ?? 'plan'} limit of ${maxListings} products; remaining rows skipped.`);
        break;
      }
      const dup = detectDuplicateListing(
        {
          marketplaceId: 'mkt-vendor-portal',
          productUrl: row.productUrl,
          sellerName,
          rawTitle: row.title,
        },
        db.listings,
      );
      if (dup) {
        duplicatesSkipped += 1;
        continue;
      }

      let product = db.products.find((p) => {
        const m = computeProductMatchScore(p.name, row.title);
        return m.compatible && m.shouldGroup;
      });
      if (!product) {
        const cat = db.categories.find((c) => c.slug === row.categorySlug) ?? db.categories[0];
        product = {
          id: `prd-${Date.now()}-${importedCount}`,
          canonicalSlug: `${row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
          name: row.title,
          brand: normalizeBrandName(row.brand, row.title) || row.brand,
          modelCode: `CSV-${importedCount + 1}`,
          normalizedSpecsKey: row.title.toLowerCase(),
          categoryId: cat.id,
          description: row.description,
          images: [],
          specs: { Brand: row.brand, Import: 'CSV Feed' },
          searchCount: 1,
          viewCount: 1,
          isApproved: true,
          createdAt: now,
          updatedAt: now,
        };
        db.products.unshift(product);
      }

      const listingId = `lst-${Date.now()}-${importedCount}`;
      const availability: AvailabilityStatus = row.stockQuantity > 0 ? (row.stockQuantity <= 3 ? 'low_stock' : 'in_stock') : 'out_of_stock';
      db.listings.unshift({
        id: listingId,
        productId: product.id,
        sellerId: vendor?.id,
        marketplaceId: 'mkt-vendor-portal',
        storeId: store?.id,
        sellerName,
        sellerLocation: store?.locationLabel ?? 'Kigali, Rwanda',
        countryCode: sellerCountry,
        sellerCountryCode: sellerCountry,
        availableCountries: row.availableCountries?.length ? row.availableCountries : [sellerCountry],
        deliveryDestinations: row.deliveryDestinations?.length ? row.deliveryDestinations : store?.deliveryDestinations ?? [],
        listingType: row.listingType ?? 'local_stock',
        rawTitle: row.title,
        productUrl: row.productUrl,
        condition: row.condition,
        availability,
        stockQuantity: row.stockQuantity,
        currentPrice: row.price,
        originalPrice: null,
        currencyCode: row.currencyCode,
        dataProvenance: 'verified_vendor',
        purchaseChannel: vendor?.internalCheckoutEnabled ? 'internal_checkout' : 'external_seller',
        isSponsored: false,
        isApproved: publishLiveImmediately,
        clickCount: 0,
        searchAppearances: 0,
        variants: [],
        lastVerifiedAt: now,
        lastScannedAt: now,
        createdAt: now,
      });
      db.priceHistory.push({
        id: `ph-${Date.now()}-${importedCount}`,
        listingId,
        productId: product.id,
        countryCode: sellerCountry,
        previousPrice: null,
        newPrice: row.price,
        price: row.price,
        originalCurrency: row.currencyCode,
        currencyCode: row.currencyCode,
        normalizedCurrency: 'RWF',
        normalizedRwf: convertCurrency(row.price, row.currencyCode, 'RWF', db.currencies),
        source: `${sellerName} (CSV Import)`,
        availabilityBefore: null,
        availabilityAfter: availability,
        recordedAt: now,
      });
      importedCount += 1;
    }

    this.saveDb(db);
    return { importedCount, duplicatesSkipped, errors };
  }

  async updateVendorListing(input: Parameters<MarketHubRepository['updateVendorListing']>[0]): Promise<ProductListing> {
    const db = this.getDb();
    const listing = db.listings.find((l) => l.id === input.listingId);
    if (!listing) throw new Error('Listing not found.');

    let maxVariants = 20;
    if (!input.isAdmin) {
      const vendor = db.vendors.find((v) => v.ownerUserId === input.actorUserId);
      const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : null;
      if (!store || (listing.storeId !== store.id && listing.sellerId !== vendor?.id)) {
        throw new Error('FORBIDDEN: You can only modify your own store listings.');
      }
      if (vendor) {
        const policy = canVendorPublishProducts(vendor.verificationStatus);
        if (!policy.allowed) {
          throw new Error(`FORBIDDEN: ${policy.reason}`);
        }
        const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId);
        maxVariants = plan?.maxVariantsPerProduct ?? 10;
      }
    }

    const now = new Date().toISOString();
    const prevAvailability = listing.availability;
    const prevPrice = listing.currentPrice;
    let nextAvailability = listing.availability;

    if (input.stockQuantity !== undefined) {
      const qty = Math.max(0, Math.floor(input.stockQuantity));
      listing.stockQuantity = qty;
      nextAvailability = qty === 0 ? 'out_of_stock' : qty <= 3 ? 'low_stock' : 'in_stock';
      listing.availability = nextAvailability;
    }

    if (input.imageUrl !== undefined) {
      listing.imageUrl = input.imageUrl || undefined;
      if (input.imageUrl) {
        const prod = db.products.find((p) => p.id === listing.productId);
        if (prod && prod.images.length === 0) {
          prod.images = [input.imageUrl];
        }
      }
    }

    if (input.variants !== undefined) {
      listing.variants = sanitizeProductVariants(input.variants, maxVariants);
    }

    const priceChanged = input.currentPrice !== undefined && input.currentPrice !== prevPrice;
    const availChanged = nextAvailability !== prevAvailability;

    if (priceChanged || availChanged) {
      const nextPrice = input.currentPrice ?? prevPrice;
      if (priceChanged) {
        listing.originalPrice = prevPrice;
        listing.currentPrice = nextPrice;
      }
      db.priceHistory.push({
        id: `ph-${Date.now()}`,
        listingId: listing.id,
        productId: listing.productId,
        countryCode: listing.sellerCountryCode || listing.countryCode,
        previousPrice: prevPrice,
        newPrice: nextPrice,
        price: nextPrice,
        originalCurrency: listing.currencyCode,
        currencyCode: listing.currencyCode,
        normalizedCurrency: 'RWF',
        normalizedRwf: convertCurrency(nextPrice, listing.currencyCode, 'RWF', db.currencies),
        source: `${listing.sellerName} (Vendor Update)`,
        availabilityBefore: prevAvailability,
        availabilityAfter: nextAvailability,
        recordedAt: now,
      });

      if (priceChanged) {
        for (const alert of db.priceAlerts) {
          if (alert.isActive && alert.productId === listing.productId) {
            const converted = convertCurrency(nextPrice, listing.currencyCode, alert.currencyCode, db.currencies);
            if (converted <= alert.targetPrice) {
              alert.lastTriggeredAt = now;
              db.notifications.unshift({
                id: `ntf-${Date.now()}`,
                userId: alert.userId,
                title: `Price Drop Alert: ${listing.rawTitle}`,
                body: `${listing.sellerName} lowered price to ${nextPrice.toLocaleString()} ${listing.currencyCode}.`,
                notificationType: 'price_drop',
                isRead: false,
                createdAt: now,
              });
            }
          }
        }
      }
    }

    listing.lastScannedAt = now;
    listing.lastVerifiedAt = now;
    this.saveDb(db);
    return listing;
  }

  async listVendorIntegrations(ownerUserId: string, isAdmin = false): Promise<VendorIntegration[]> {
    const db = this.getDb();
    if (isAdmin) return db.vendorIntegrations;
    const vendor = db.vendors.find((v) => v.ownerUserId === ownerUserId);
    if (!vendor) return [];
    return db.vendorIntegrations.filter((i) => i.vendorId === vendor.id);
  }

  async upsertVendorIntegration(
    input: Parameters<MarketHubRepository['upsertVendorIntegration']>[0],
  ): Promise<VendorIntegration> {
    const db = this.getDb();
    const vendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
    if (!vendor) {
      throw new Error('Register your merchant profile before connecting a store feed.');
    }
    const store = db.stores.find((s) => s.vendorId === vendor.id);
    if (!store) {
      throw new Error('Store profile not found for this merchant.');
    }
    const policy = canVendorPublishProducts(vendor.verificationStatus);
    if (!policy.allowed) {
      throw new Error(`FORBIDDEN: ${policy.reason}`);
    }
    const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId);
    if (plan && plan.feedIntegrationsEnabled === false) {
      throw new Error(`PLAN_LIMIT: Store feed integrations require Professional, Enterprise, or Free Trial plan.`);
    }

    const normalizedUrl = normalizeMerchantIntegrationUrl(input.platform, input.endpointUrl);
    const now = new Date().toISOString();
    const existing = input.id
      ? db.vendorIntegrations.find((i) => i.id === input.id && i.vendorId === vendor.id)
      : undefined;

    if (existing) {
      existing.platform = input.platform;
      existing.label = input.label.trim().slice(0, 120);
      existing.endpointUrl = normalizedUrl;
      existing.authHeaderEnv = input.authHeaderEnv?.trim() || undefined;
      existing.syncFrequencyMinutes = Math.max(30, Math.min(10080, Number(input.syncFrequencyMinutes ?? existing.syncFrequencyMinutes)));
      existing.isEnabled = input.isEnabled ?? existing.isEnabled;
      existing.updatedAt = now;
      this.saveDb(db);
      return existing;
    }

    const integration: VendorIntegration = {
      id: `vint-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      vendorId: vendor.id,
      storeId: store.id,
      platform: input.platform,
      label: input.label.trim().slice(0, 120),
      endpointUrl: normalizedUrl,
      authHeaderEnv: input.authHeaderEnv?.trim() || undefined,
      syncFrequencyMinutes: Math.max(30, Math.min(10080, Number(input.syncFrequencyMinutes ?? 720))),
      isEnabled: input.isEnabled ?? true,
      lastSyncAt: null,
      lastStatus: 'never_synced',
      lastError: null,
      importedCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    db.vendorIntegrations.unshift(integration);
    this.addAudit(db, input.ownerEmail, 'UPSERT_VENDOR_INTEGRATION', 'vendor_integration', integration.id, `Configured ${integration.platform} integration "${integration.label}".`);
    this.saveDb(db);
    return integration;
  }

  async deleteVendorIntegration(integrationId: string, actorUserId: string, isAdmin: boolean): Promise<boolean> {
    const db = this.getDb();
    const idx = db.vendorIntegrations.findIndex((i) => i.id === integrationId);
    if (idx === -1) return false;
    if (!isAdmin) {
      const vendor = db.vendors.find((v) => v.ownerUserId === actorUserId);
      if (!vendor || db.vendorIntegrations[idx].vendorId !== vendor.id) {
        throw new Error('FORBIDDEN: You can only remove your own store integrations.');
      }
    }
    db.vendorIntegrations.splice(idx, 1);
    this.saveDb(db);
    return true;
  }

  async recordVendorIntegrationSync(
    input: Parameters<MarketHubRepository['recordVendorIntegrationSync']>[0],
  ) {
    const db = this.getDb();
    const integration = db.vendorIntegrations.find((i) => i.id === input.integrationId);
    if (!integration) throw new Error('Store integration not found.');
    const vendor = db.vendors.find((v) => v.id === integration.vendorId);
    if (!vendor) throw new Error('Vendor profile not found.');
    if (!input.isAdmin && vendor.ownerUserId !== input.ownerUserId) {
      throw new Error('FORBIDDEN: You can only sync your own store integrations.');
    }
    const store = db.stores.find((s) => s.id === integration.storeId || s.vendorId === vendor.id);
    const now = new Date().toISOString();

    if (input.errorMessage) {
      integration.lastSyncAt = now;
      integration.lastStatus = 'error';
      integration.lastError = input.errorMessage;
      integration.updatedAt = now;
      this.saveDb(db);
      return { integration, importedCount: 0, duplicatesSkipped: 0, errors: [input.errorMessage] };
    }

    const { publishLiveImmediately, plan } = this.assertVendorPublishingAllowance(db, vendor, store, 0);
    const maxListings = plan?.maxListings ?? 10000;
    const currentCount = db.listings.filter((l) => (store && l.storeId === store.id) || l.sellerId === vendor.id).length;
    const sellerName = store?.name ?? vendor.businessName;
    const sellerCountry = vendor.countryCode;

    let importedCount = 0;
    let duplicatesSkipped = 0;
    const errors: string[] = [];

    for (const item of input.items) {
      if (currentCount + importedCount >= maxListings) {
        errors.push(`Reached ${plan?.name ?? 'plan'} limit of ${maxListings} products.`);
        break;
      }
      const dup = detectDuplicateListing(
        {
          marketplaceId: `vendor-${integration.platform}`,
          productUrl: item.productUrl,
          sellerName,
          rawTitle: item.title,
        },
        db.listings,
      );
      if (dup) {
        duplicatesSkipped += 1;
        continue;
      }
      let product = db.products.find((p) => {
        const m = computeProductMatchScore(p.name, item.title);
        return m.compatible && m.shouldGroup;
      });
      if (!product) {
        const cat = db.categories.find((c) => c.slug === item.categorySlug || c.id === item.categorySlug) ?? db.categories[0];
        product = {
          id: `prd-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 4)}`,
          canonicalSlug: `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`,
          name: item.title,
          brand: normalizeBrandName(item.brand, item.title) || item.brand,
          modelCode: `${integration.platform.toUpperCase()}-${importedCount + 1}`,
          normalizedSpecsKey: item.title.toLowerCase(),
          categoryId: cat.id,
          description: item.description,
          images: item.imageUrl ? [item.imageUrl] : [],
          specs: { Brand: item.brand, Source: integration.platform },
          searchCount: 1,
          viewCount: 1,
          isApproved: true,
          createdAt: now,
          updatedAt: now,
        };
        db.products.unshift(product);
      }

      const availability: AvailabilityStatus =
        item.stockQuantity > 0 ? (item.stockQuantity <= 3 ? 'low_stock' : 'in_stock') : 'out_of_stock';
      const listingId = `lst-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 4)}`;
      db.listings.unshift({
        id: listingId,
        productId: product.id,
        sellerId: vendor.id,
        marketplaceId: `vendor-${integration.platform}`,
        storeId: store?.id,
        externalListingId: item.externalId,
        sellerName,
        sellerLocation: store?.locationLabel ?? `${vendor.city}, ${vendor.countryCode}`,
        countryCode: sellerCountry,
        sellerCountryCode: sellerCountry,
        availableCountries: vendor.supportedCountries?.length ? vendor.supportedCountries : [sellerCountry],
        deliveryDestinations: store?.deliveryDestinations ?? [],
        listingType: 'authorized_feed',
        rawTitle: item.title,
        productUrl: item.productUrl,
        imageUrl: item.imageUrl,
        variants: sanitizeProductVariants(item.variants, plan?.maxVariantsPerProduct ?? 10),
        condition: item.condition,
        availability,
        stockQuantity: item.stockQuantity,
        currentPrice: item.price,
        originalPrice: null,
        currencyCode: item.currency,
        dataProvenance: 'authorized_feed',
        purchaseChannel: vendor.internalCheckoutEnabled ? 'internal_checkout' : 'external_seller',
        isSponsored: false,
        isApproved: publishLiveImmediately,
        clickCount: 0,
        searchAppearances: 0,
        lastVerifiedAt: now,
        lastScannedAt: now,
        createdAt: now,
      });
      db.priceHistory.push({
        id: `ph-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 4)}`,
        listingId,
        productId: product.id,
        countryCode: sellerCountry,
        previousPrice: null,
        newPrice: item.price,
        price: item.price,
        originalCurrency: item.currency,
        currencyCode: item.currency,
        normalizedCurrency: 'RWF',
        normalizedRwf: convertCurrency(item.price, item.currency, 'RWF', db.currencies),
        source: `${sellerName} (${integration.platform})`,
        availabilityBefore: null,
        availabilityAfter: availability,
        recordedAt: now,
      });
      importedCount += 1;
    }

    integration.lastSyncAt = now;
    integration.lastStatus = 'ok';
    integration.lastError = errors.length ? errors[0] : null;
    integration.importedCount = (integration.importedCount ?? 0) + importedCount;
    integration.updatedAt = now;
    this.addAudit(db, input.ownerEmail, 'SYNC_VENDOR_INTEGRATION', 'vendor_integration', integration.id, `Synced ${importedCount} products (${duplicatesSkipped} duplicates skipped) via ${integration.platform}.`);
    this.saveDb(db);
    return { integration, importedCount, duplicatesSkipped, errors };
  }

  async updateVendorSubscriptionPlan(ownerUserId: string, planId: string): Promise<Vendor> {
    const db = this.getDb();
    const vendor = db.vendors.find((v) => v.ownerUserId === ownerUserId);
    if (!vendor) throw new Error('Register your business profile before selecting a subscription plan.');
    const plan = db.subscriptionPlans.find((p) => p.id === planId && p.isActive !== false);
    if (!plan) throw new Error('Subscription plan not found or inactive.');
    vendor.subscriptionPlanId = plan.id;
    vendor.subscriptionStatus = plan.tier === 'free_trial' ? 'trial' : 'active';
    if (plan.tier === 'free_trial' && !vendor.trialEndsAt) {
      vendor.trialEndsAt = new Date(Date.now() + (plan.trialDays ?? 30) * 86400_000).toISOString();
    }
    this.addAudit(db, vendor.contactEmail, 'CHANGE_VENDOR_PLAN', 'vendor', vendor.id, `Switched subscription plan to ${plan.name}.`);
    this.saveDb(db);
    return vendor;
  }

  async getVendorAnalytics(ownerUserId: string): Promise<VendorAnalyticsReport | null> {
    const db = this.getDb();
    const vendor = db.vendors.find((v) => v.ownerUserId === ownerUserId);
    if (!vendor) return null;
    const store = db.stores.find((s) => s.vendorId === vendor.id) ?? null;
    const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId) ?? null;
    return buildVendorAnalyticsReport({
      vendor,
      store,
      plan,
      products: db.products,
      allListings: db.listings,
      currencies: db.currencies,
    });
  }

  async recordListingClick(listingId: string): Promise<boolean> {
    const db = this.getDb();
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) return false;
    listing.clickCount = (listing.clickCount ?? 0) + 1;
    this.saveDb(db);
    return true;
  }

  async listConnectors() {
    const db = this.getDb();
    return this.enrichConnectors(db);
  }

  async getConnector(connectorId: string) {
    const db = this.getDb();
    return this.enrichConnectors(db).find((c) => c.id === connectorId || c.slug === connectorId) ?? null;
  }

  async createConnector(input: Parameters<MarketHubRepository['createConnector']>[0]): Promise<MarketplaceConnector> {
    const db = this.getDb();
    const now = new Date().toISOString();
    const isPortal = input.accessMode === 'vendor_portal';
    const defaultCompliance = {
      operationalStatus: 'unknown' as const,
      operationalNote: 'Newly registered source awaiting verification.',
      hasOfficialApi: input.accessMode === 'official_api',
      officialApiNote: input.accessMode === 'official_api' ? 'Official API configured by administrator.' : 'Unverified.',
      hasAffiliateProgram: false,
      affiliateProgramNote: 'Not specified.',
      hasMerchantFeeds: ['authorized_feed', 'xml_feed', 'csv_import', 'merchant_feed', 'shopify_integration', 'woocommerce_integration'].includes(input.accessMode),
      merchantFeedsNote: 'Configured feed/integration channel.',
      writtenPermissionRequired: !isPortal,
      automatedCollectionPermitted: isPortal,
      imagesAndDescriptionsPolicy: (isPortal ? 'permitted' : 'with_permission') as 'permitted' | 'with_permission' | 'restricted',
      referralUrlsPolicy: (isPortal ? 'permitted' : 'with_permission') as 'permitted' | 'affiliate_only' | 'with_permission' | 'restricted',
      authorizationStatus: (isPortal ? 'authorized' : 'awaiting_authorization') as 'authorized' | 'awaiting_authorization' | 'restricted' | 'demo_only',
      recommendedIntegrationPath: input.endpointUrl
        ? 'Run an authorized test before enabling live synchronization.'
        : 'Confirm written authorization, configure an authorized endpoint URL, and test before activating.',
      lastReviewedAt: now,
    };
    const compliance = input.compliance ? { ...defaultCompliance, ...input.compliance } : defaultCompliance;
    const connector: MarketplaceConnector = {
      id: `con-${Date.now()}`,
      slug: input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: input.name,
      baseUrl: input.baseUrl,
      endpointUrl: input.endpointUrl,
      countryCode: input.countryCode,
      accessMode: input.accessMode,
      status: isPortal ? 'active' : input.endpointUrl ? 'paused' : 'unavailable',
      statusNote: isPortal
        ? 'Direct merchant portal active.'
        : input.endpointUrl
          ? 'Configured by administrator. Test with authorised data before enabling.'
          : 'Awaiting written authorisation and feed/API endpoint.',
      robotsTxtRespected: true,
      scanIntervalMinutes: input.scanIntervalMinutes ?? 1440,
      maxProductsPerScan: input.maxProductsPerScan ?? 100,
      maxRequestsPerMinute: input.maxRequestsPerMinute ?? 10,
      autoRetry: input.autoRetry ?? true,
      maxRetries: input.maxRetries ?? 3,
      retryBackoffSeconds: input.retryBackoffSeconds ?? 15,
      isEnabled: isPortal,
      isDemoSource: Boolean(input.isDemoSource),
      importedProductCount: 0,
      authConfig: input.authConfig ?? { type: 'none', configured: true },
      extractionConfig: input.extractionConfig ?? { format: 'json_feed' },
      compliance,
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: isPortal,
      lastError: null,
      consecutiveFailures: 0,
    };
    db.connectors.push(connector);
    this.addAudit(db, input.actorEmail, 'ADD_CONNECTOR', 'connector', connector.id, `Added marketplace connector "${input.name}" (${input.countryCode}).`);
    this.saveDb(db);
    return connector;
  }

  async updateConnector(connectorId: string, actorEmail: string, patch: Parameters<MarketHubRepository['updateConnector']>[2]) {
    const db = this.getDb();
    const connector = db.connectors.find((c) => c.id === connectorId);
    if (!connector) return null;
    if (patch.endpointUrl !== undefined && connector.slug !== 'rwanda-partner-feed') {
      connector.endpointUrl = patch.endpointUrl;
    }
    if (typeof patch.isEnabled === 'boolean') connector.isEnabled = patch.isEnabled;
    if (patch.status !== undefined) connector.status = patch.status;
    if (patch.statusNote !== undefined) connector.statusNote = patch.statusNote;
    if (patch.scanIntervalMinutes !== undefined) connector.scanIntervalMinutes = patch.scanIntervalMinutes;
    if (patch.maxProductsPerScan !== undefined) connector.maxProductsPerScan = patch.maxProductsPerScan;
    if (patch.maxRequestsPerMinute !== undefined) connector.maxRequestsPerMinute = patch.maxRequestsPerMinute;
    if (typeof patch.autoRetry === 'boolean') connector.autoRetry = patch.autoRetry;
    if (patch.maxRetries !== undefined) connector.maxRetries = patch.maxRetries;
    if (patch.retryBackoffSeconds !== undefined) connector.retryBackoffSeconds = patch.retryBackoffSeconds;
    if (typeof patch.isDemoSource === 'boolean') connector.isDemoSource = patch.isDemoSource;
    if (patch.authConfig) connector.authConfig = patch.authConfig;
    if (patch.extractionConfig) connector.extractionConfig = patch.extractionConfig;
    if (patch.compliance) {
      connector.compliance = {
        operationalStatus: connector.compliance?.operationalStatus ?? 'unknown',
        operationalNote: connector.compliance?.operationalNote ?? '',
        hasOfficialApi: connector.compliance?.hasOfficialApi ?? false,
        officialApiNote: connector.compliance?.officialApiNote ?? '',
        hasAffiliateProgram: connector.compliance?.hasAffiliateProgram ?? false,
        affiliateProgramNote: connector.compliance?.affiliateProgramNote ?? '',
        hasMerchantFeeds: connector.compliance?.hasMerchantFeeds ?? false,
        merchantFeedsNote: connector.compliance?.merchantFeedsNote ?? '',
        writtenPermissionRequired: connector.compliance?.writtenPermissionRequired ?? true,
        automatedCollectionPermitted: connector.compliance?.automatedCollectionPermitted ?? false,
        imagesAndDescriptionsPolicy: connector.compliance?.imagesAndDescriptionsPolicy ?? 'with_permission',
        referralUrlsPolicy: connector.compliance?.referralUrlsPolicy ?? 'with_permission',
        authorizationStatus: connector.compliance?.authorizationStatus ?? 'awaiting_authorization',
        recommendedIntegrationPath: connector.compliance?.recommendedIntegrationPath ?? '',
        lastReviewedAt: new Date().toISOString(),
        ...patch.compliance,
      };
    }
    if (patch.lastTestedAt !== undefined) connector.lastTestedAt = patch.lastTestedAt;
    if (typeof patch.lastTestPassed === 'boolean') connector.lastTestPassed = patch.lastTestPassed;
    if (patch.lastError !== undefined) connector.lastError = patch.lastError;
    if (!actorEmail.startsWith('system:')) {
      this.addAudit(db, actorEmail, 'UPDATE_CONNECTOR', 'connector', connector.id, `Updated connector "${connector.name}".`);
    }
    this.saveDb(db);
    return this.enrichConnectors(db).find((c) => c.id === connector.id) ?? connector;
  }

  async createScanJob(input: Parameters<MarketHubRepository['createScanJob']>[0]): Promise<ScanJob> {
    const db = this.getDb();
    const job: ScanJob = {
      id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      connectorId: input.connectorId,
      connectorName: input.connectorName,
      status: 'queued',
      triggerSource: input.triggerSource,
      attemptCount: 0,
      maxAttempts: input.maxAttempts,
      nextRetryAt: null,
      timeoutMs: input.timeoutMs,
      cancelRequested: false,
      productsDiscovered: 0,
      productsUpdated: 0,
      priceChangesDetected: 0,
      stockChangesDetected: 0,
      duplicatesSkipped: 0,
      unavailableMarked: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      logs: [],
    };
    db.scanJobs.unshift(job);
    if (db.scanJobs.length > 100) db.scanJobs = db.scanJobs.slice(0, 100);
    this.saveDb(db);
    return job;
  }

  async getScanJob(jobId: string) {
    return this.getDb().scanJobs.find((j) => j.id === jobId) ?? null;
  }

  async listDueScanJobs() {
    const now = Date.now();
    return this.getDb().scanJobs.filter(
      (j) => j.status === 'queued' && (!j.nextRetryAt || new Date(j.nextRetryAt).getTime() <= now),
    );
  }

  async claimQueuedScanJob(jobId: string) {
    const db = this.getDb();
    const job = db.scanJobs.find((j) => j.id === jobId && j.status === 'queued');
    if (!job) return null;
    job.status = 'running';
    job.attemptCount += 1;
    job.startedAt = new Date().toISOString();
    this.saveDb(db);
    return job;
  }

  async requestCancelScanJob(jobId: string, actorEmail: string) {
    const db = this.getDb();
    const job = db.scanJobs.find((j) => j.id === jobId);
    if (!job) return null;
    job.cancelRequested = true;
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.finishedAt = new Date().toISOString();
    }
    this.addAudit(db, actorEmail, 'CANCEL_SCAN_JOB', 'scan_job', job.id, `Requested cancellation for scan job ${job.id}.`);
    this.saveDb(db);
    return job;
  }

  async saveScanJobOutcome(input: Parameters<MarketHubRepository['saveScanJobOutcome']>[0]): Promise<ScanJob> {
    const db = this.getDb();
    const jobIdx = db.scanJobs.findIndex((j) => j.id === input.job.id);
    if (jobIdx >= 0) db.scanJobs[jobIdx] = input.job;
    else db.scanJobs.unshift(input.job);
    const con = db.connectors.find((c) => c.id === input.job.connectorId);
    if (con) {
      con.status = input.connectorStatus;
      con.statusNote = input.connectorStatusNote;
      con.lastScanAt = input.job.finishedAt ?? new Date().toISOString();
      con.lastError = input.lastError;
      con.lastSuccessAt = input.lastSuccessAt ?? con.lastSuccessAt;
      con.consecutiveFailures = input.consecutiveFailures;
    }
    this.saveDb(db);
    return input.job;
  }

  async applyScannedListingsBatch(input: Parameters<MarketHubRepository['applyScannedListingsBatch']>[0]) {
    const db = this.getDb();
    const now = new Date().toISOString();
    const limit = Math.min(input.items.length, input.connector.maxProductsPerScan);
    let productsDiscovered = 0;
    let productsUpdated = 0;
    let priceChangesDetected = 0;
    let stockChangesDetected = 0;
    let duplicatesSkipped = 0;
    const logs: ScanLogEntry[] = [];
    const pushLog = (level: ScanLogEntry['level'], message: string) => {
      logs.push({
        id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scanJobId: input.job.id,
        level,
        message,
        createdAt: now,
      });
    };

    const seenExternalIds = new Set<string>();

    for (let i = 0; i < limit; i++) {
      const item = input.items[i];
      if (seenExternalIds.has(item.externalId)) {
        duplicatesSkipped += 1;
        continue;
      }
      seenExternalIds.add(item.externalId);

      const urlCheck = validateSafeExternalUrl(item.productUrl, { allowLocalhost: false });
      if (!urlCheck.valid) {
        pushLog('warn', `Skipped item "${item.title}": invalid URL (${urlCheck.reason}).`);
        continue;
      }

      const existingListing = db.listings.find(
        (l) => l.marketplaceId === input.connector.id && l.externalListingId === item.externalId,
      );

      if (existingListing) {
        const prevPrice = existingListing.currentPrice;
        const prevAvail = existingListing.availability;
        existingListing.lastScannedAt = now;
        existingListing.availability = item.availability;
        if (item.imageUrl) existingListing.imageUrl = item.imageUrl;

        const priceChanged = prevPrice !== item.price;
        const stockChanged = prevAvail !== item.availability;

        if (priceChanged) {
          existingListing.originalPrice = prevPrice;
          existingListing.currentPrice = item.price;
          priceChangesDetected += 1;
        }
        if (stockChanged) {
          stockChangesDetected += 1;
        }

        if (priceChanged || stockChanged) {
          const rwfAmount = convertCurrency(item.price, item.currency, 'RWF', db.currencies);
          db.priceHistory.push({
            id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            listingId: existingListing.id,
            productId: existingListing.productId,
            countryCode: existingListing.sellerCountryCode || item.countryCode,
            previousPrice: prevPrice,
            newPrice: item.price,
            price: item.price,
            originalCurrency: item.currency,
            currencyCode: item.currency,
            normalizedCurrency: 'RWF',
            normalizedRwf: rwfAmount,
            source: input.connector.name,
            availabilityBefore: prevAvail,
            availabilityAfter: item.availability,
            recordedAt: now,
          });

          if (priceChanged) {
            for (const alert of db.priceAlerts) {
              if (alert.isActive && alert.productId === existingListing.productId) {
                const normalizedCurrent = convertCurrency(item.price, item.currency, alert.currencyCode, db.currencies);
                if (normalizedCurrent <= alert.targetPrice) {
                  alert.lastTriggeredAt = now;
                  db.notifications.unshift({
                    id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    userId: alert.userId,
                    title: `Price Alert Triggered: ${item.title}`,
                    body: `${item.sellerName} listed at ${item.price.toLocaleString()} ${item.currency}.`,
                    notificationType: 'price_drop',
                    isRead: false,
                    createdAt: now,
                  });
                }
              }
            }
          }
        }
        existingListing.lastVerifiedAt = now;
        productsUpdated += 1;
        continue;
      }

      // Check cross-feed duplicate by URL or seller+title before creating new listing
      const dup = detectDuplicateListing(
        {
          marketplaceId: input.connector.id,
          externalListingId: item.externalId,
          productUrl: item.productUrl,
          sellerName: item.sellerName,
          rawTitle: item.title,
        },
        db.listings,
      );
      if (dup) {
        duplicatesSkipped += 1;
        continue;
      }

      let bestReviewCandidate: { product: Product; score: ReturnType<typeof computeProductMatchScore> } | null = null;
      let matchedProduct = db.products.find((p) => {
        const score = computeProductMatchScore(p.name, item.title, {
          imageUrlA: p.images[0],
          imageUrlB: item.imageUrl,
        });
        if (score.compatible && !score.shouldGroup && score.needsHumanReview && !bestReviewCandidate) {
          bestReviewCandidate = { product: p, score };
        }
        return score.compatible && score.shouldGroup;
      });

      if (!matchedProduct) {
        const category = db.categories.find((c) => c.slug === item.categorySlug) ?? db.categories[0];
        const slug = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
        matchedProduct = {
          id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          canonicalSlug: slug,
          name: item.title,
          brand: normalizeBrandName(item.brand, item.title) || item.brand,
          modelCode: item.externalId,
          normalizedSpecsKey: item.title.toLowerCase(),
          categoryId: category.id,
          description: item.description,
          images: item.imageUrl ? [item.imageUrl] : [],
          specs: { Source: input.connector.name, Availability: item.availability },
          searchCount: 1,
          viewCount: 1,
          isApproved: true,
          createdAt: now,
          updatedAt: now,
        };
        db.products.unshift(matchedProduct);
        productsDiscovered += 1;
      } else {
        productsUpdated += 1;
      }

      const newListingId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      db.listings.unshift({
        id: newListingId,
        productId: matchedProduct.id,
        marketplaceId: input.connector.id,
        externalListingId: item.externalId,
        sellerName: item.sellerName,
        sellerLocation: item.sellerLocation,
        countryCode: item.countryCode,
        sellerCountryCode: item.countryCode,
        availableCountries: item.availableCountries?.length ? item.availableCountries : [item.countryCode],
        deliveryDestinations: item.deliveryDestinations ?? [],
        listingType: item.listingType ?? 'authorized_feed',
        rawTitle: item.title,
        productUrl: item.productUrl,
        imageUrl: item.imageUrl,
        condition: item.condition,
        availability: item.availability,
        stockQuantity: null,
        currentPrice: item.price,
        originalPrice: null,
        currencyCode: item.currency,
        dataProvenance: input.connector.isDemoSource ? 'demo_catalog' : 'authorized_feed',
        purchaseChannel: 'external_seller',
        isSponsored: false,
        isApproved: true,
        lastVerifiedAt: now,
        lastScannedAt: now,
        createdAt: now,
      });

      const rwfAmount = convertCurrency(item.price, item.currency, 'RWF', db.currencies);
      db.priceHistory.push({
        id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        listingId: newListingId,
        productId: matchedProduct.id,
        countryCode: item.countryCode,
        previousPrice: null,
        newPrice: item.price,
        price: item.price,
        originalCurrency: item.currency,
        currencyCode: item.currency,
        normalizedCurrency: 'RWF',
        normalizedRwf: rwfAmount,
        source: input.connector.name,
        availabilityBefore: null,
        availabilityAfter: item.availability,
        recordedAt: now,
      });

      if (bestReviewCandidate) {
        const rev = bestReviewCandidate as { product: Product; score: ReturnType<typeof computeProductMatchScore> };
        db.productMatches.unshift({
          id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          canonicalProductId: rev.product.id,
          listingId: newListingId,
          candidateTitle: item.title,
          confidenceScore: rev.score.confidence,
          imageSimilarity: rev.score.imageSimilarity,
          matchMethod: 'deterministic_spec',
          status: 'pending_review',
          rationale: `Uncertain match (${Math.round(rev.score.confidence * 100)}%) with "${rev.product.name}"; requires human review.`,
          createdAt: now,
        });
      }
    }

    this.saveDb(db);
    return {
      productsDiscovered,
      productsUpdated,
      priceChangesDetected,
      stockChangesDetected,
      duplicatesSkipped,
      unavailableMarked: 0,
      logs,
    };
  }

  async getMarketBriefStats(country: string) {
    const db = this.getDb();
    const approvedProducts = db.products.filter((p) => p.isApproved);
    const topSearched = [...approvedProducts]
      .sort((a, b) => b.searchCount - a.searchCount)
      .slice(0, 4)
      .map((p) => ({ name: p.name, searches: p.searchCount }));

    const priceDrops = approvedProducts
      .map((p) => {
        const hist = db.priceHistory
          .filter((h) => h.productId === p.id)
          .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
        if (hist.length < 2) return null;
        const oldest = hist[0].normalizedRwf;
        const newest = hist[hist.length - 1].normalizedRwf;
        const dropPercent = oldest > 0 ? Number((((oldest - newest) / oldest) * 100).toFixed(1)) : 0;
        return dropPercent > 0 ? { name: p.name, dropPercent } : null;
      })
      .filter((x): x is { name: string; dropPercent: number } => Boolean(x));

    return {
      country,
      totalProducts: approvedProducts.length,
      totalListings: db.listings.filter((l) => l.isApproved && isListingAvailableInCountry(l, country as CountryCode)).length,
      topSearched,
      priceDrops,
    };
  }

  async getAdminOverview(): Promise<AdminOverviewData> {
    const db = this.getDb();
    return {
      users: db.users.map(toPublicUser),
      vendors: db.vendors,
      stores: db.stores,
      products: db.products,
      listings: db.listings,
      connectors: this.enrichConnectors(db),
      scanJobs: db.scanJobs,
      productMatches: db.productMatches,
      orders: db.orders,
      auditLogs: db.auditLogs,
      categories: db.categories,
      currencies: db.currencies,
      countries: db.countries,
      deliveryDestinations: db.deliveryDestinations,
      fxProviderConfig: db.fxProviderConfig,
      fxRateHistory: db.fxRateHistory,
      subscriptionPlans: db.subscriptionPlans,
      businessIntelligencePlans: db.businessIntelligencePlans,
      businessIntelligenceSubscriptions: db.businessIntelligenceSubscriptions,
      intelligenceReportExports: db.intelligenceReportExports,
      settings: db.settings,
    };
  }

  async getVendorById(vendorId: string) {
    return this.getDb().vendors.find((v) => v.id === vendorId) ?? null;
  }

  async getListingById(listingId: string) {
    return this.getDb().listings.find((l) => l.id === listingId) ?? null;
  }

  async updateVendorStatus(
    vendorId: string,
    actorEmail: string,
    status: Vendor['verificationStatus'],
    internalCheckoutEnabled?: boolean,
    options?: {
      verificationNote?: string;
      storeApproved?: boolean;
      subscriptionPlanId?: string;
    },
  ) {
    const db = this.getDb();
    const vendor = db.vendors.find((v) => v.id === vendorId);
    if (!vendor) return null;
    const now = new Date().toISOString();
    const canonicalStatus = canonicalizeVerificationStatus(status);
    vendor.verificationStatus = canonicalStatus;
    vendor.verifiedByEmail = actorEmail;
    if (canonicalStatus === 'verified') {
      vendor.verifiedAt = now;
    }
    if (options?.verificationNote !== undefined) {
      vendor.verificationNote = options.verificationNote.trim();
    }
    if (typeof internalCheckoutEnabled === 'boolean') {
      vendor.internalCheckoutEnabled = internalCheckoutEnabled;
    }
    if (options?.subscriptionPlanId && db.subscriptionPlans.some((p) => p.id === options.subscriptionPlanId)) {
      vendor.subscriptionPlanId = options.subscriptionPlanId;
    }

    const store = db.stores.find((s) => s.vendorId === vendor.id);
    if (store) {
      const nextStoreApproved =
        typeof options?.storeApproved === 'boolean'
          ? options.storeApproved
          : canonicalStatus === 'verified';
      store.isApproved = nextStoreApproved;
      if (nextStoreApproved && !store.approvedAt) store.approvedAt = now;
    }

    // Automatically approve staged listings on verification or hide listings on suspension/rejection
    for (const lst of db.listings) {
      if (lst.sellerId === vendor.id || (store && lst.storeId === store.id)) {
        if (canonicalStatus === 'verified') {
          lst.isApproved = true;
        } else if (canonicalStatus === 'suspended' || canonicalStatus === 'rejected') {
          lst.isApproved = false;
        }
      }
    }

    this.addAudit(
      db,
      actorEmail,
      'UPDATE_VENDOR_STATUS',
      'vendor',
      vendor.id,
      `Set status=${canonicalStatus}, storeApproved=${store?.isApproved ?? false}, checkout=${vendor.internalCheckoutEnabled}${options?.verificationNote ? `, note="${options.verificationNote}"` : ''}.`,
    );
    this.saveDb(db);
    return vendor;
  }

  async updateSubscriptionPlanConfig(
    planId: string,
    actorEmail: string,
    patch: Parameters<MarketHubRepository['updateSubscriptionPlanConfig']>[2],
  ): Promise<SubscriptionPlan | null> {
    const db = this.getDb();
    const plan = db.subscriptionPlans.find((p) => p.id === planId);
    if (!plan) return null;
    if (patch.name !== undefined && patch.name.trim()) plan.name = patch.name.trim();
    if (patch.targetAudience !== undefined) plan.targetAudience = patch.targetAudience.trim();
    if (patch.monthlyPriceRwf !== undefined && Number.isFinite(patch.monthlyPriceRwf) && patch.monthlyPriceRwf >= 0) {
      plan.monthlyPriceRwf = Math.round(patch.monthlyPriceRwf);
    }
    if (patch.maxListings !== undefined && Number.isFinite(patch.maxListings) && patch.maxListings >= 1) {
      plan.maxListings = Math.floor(patch.maxListings);
    }
    if (patch.listingVisibility !== undefined) plan.listingVisibility = patch.listingVisibility;
    if (typeof patch.csvBulkImport === 'boolean') plan.csvBulkImport = patch.csvBulkImport;
    if (typeof patch.feedIntegrationsEnabled === 'boolean') plan.feedIntegrationsEnabled = patch.feedIntegrationsEnabled;
    if (typeof patch.marketIntelAccess === 'boolean') plan.marketIntelAccess = patch.marketIntelAccess;
    if (patch.maxVariantsPerProduct !== undefined && Number.isFinite(patch.maxVariantsPerProduct) && patch.maxVariantsPerProduct >= 1) {
      plan.maxVariantsPerProduct = Math.floor(patch.maxVariantsPerProduct);
    }
    if (patch.trialDays !== undefined && Number.isFinite(patch.trialDays) && patch.trialDays >= 0) {
      plan.trialDays = Math.floor(patch.trialDays);
    }
    if (patch.commissionRatePercent !== undefined && Number.isFinite(patch.commissionRatePercent) && patch.commissionRatePercent >= 0) {
      plan.commissionRatePercent = Number(patch.commissionRatePercent);
    }
    if (typeof patch.isActive === 'boolean') plan.isActive = patch.isActive;

    this.addAudit(
      db,
      actorEmail,
      'UPDATE_SUBSCRIPTION_PLAN',
      'subscription_plan',
      plan.id,
      `Updated ${plan.name}: maxListings=${plan.maxListings}, visibility=${plan.listingVisibility ?? 'standard'}, price=${plan.monthlyPriceRwf} RWF.`,
    );
    this.saveDb(db);
    return plan;
  }

  async updateUserAccount(userId: string, actorEmail: string, patch: { isActive?: boolean; role?: UserRole }) {
    const db = this.getDb();
    const target = db.users.find((u) => u.id === userId);
    if (!target) return null;
    if (typeof patch.isActive === 'boolean') target.isActive = patch.isActive;
    if (patch.role && ['customer', 'vendor', 'market_researcher', 'admin'].includes(patch.role)) {
      target.role = patch.role;
    }
    this.addAudit(db, actorEmail, 'UPDATE_USER', 'user', target.id, `Updated role=${target.role}, active=${target.isActive}.`);
    this.saveDb(db);
    return toPublicUser(target);
  }

  async setUserCountryScopes(
    userId: string,
    actorEmail: string,
    scopes: Omit<AdminCountryScope, 'userId'>[],
  ) {
    const db = this.getDb();
    const target = db.users.find((u) => u.id === userId);
    if (!target) return null;

    db.adminCountryScopes = db.adminCountryScopes.filter((s) => s.userId !== target.id);
    const nextScopes: AdminCountryScope[] = scopes.map((s) => ({
      userId: target.id,
      countryCode: s.countryCode === '*' ? '*' : String(s.countryCode).toUpperCase(),
      canManageSettings: Boolean(s.canManageSettings),
      canModerateListings: Boolean(s.canModerateListings),
      canVerifyVendors: Boolean(s.canVerifyVendors),
      canManageConnectors: Boolean(s.canManageConnectors),
    }));
    db.adminCountryScopes.push(...nextScopes);
    target.countryScopes = nextScopes;

    this.addAudit(
      db,
      actorEmail,
      'UPDATE_ADMIN_COUNTRY_SCOPES',
      'user',
      target.id,
      `Assigned country scopes: ${nextScopes.map((s) => s.countryCode).join(', ') || 'none'}.`,
    );
    this.saveDb(db);
    return toPublicUser(target);
  }

  async moderateListing(listingId: string, actorEmail: string, patch: { isApproved?: boolean; isSponsored?: boolean; isReported?: boolean }) {
    const db = this.getDb();
    const listing = db.listings.find((l) => l.id === listingId);
    if (!listing) return null;
    if (typeof patch.isApproved === 'boolean') listing.isApproved = patch.isApproved;
    if (typeof patch.isSponsored === 'boolean') listing.isSponsored = patch.isSponsored;
    if (typeof patch.isReported === 'boolean') listing.isReported = patch.isReported;
    this.addAudit(db, actorEmail, 'MODERATE_LISTING', 'listing', listing.id, `Approved=${listing.isApproved}, Sponsored=${listing.isSponsored}.`);
    this.saveDb(db);
    return listing;
  }

  async decideProductMatch(matchId: string, actorEmail: string, status: 'approved' | 'rejected') {
    const db = this.getDb();
    const match = db.productMatches.find((m) => m.id === matchId);
    if (!match) return null;
    match.status = status;
    match.reviewedByEmail = actorEmail;
    match.reviewedAt = new Date().toISOString();
    if (status === 'approved') {
      const listing = db.listings.find((l) => l.id === match.listingId);
      if (listing) listing.productId = match.canonicalProductId;
    }
    this.addAudit(db, actorEmail, 'REVIEW_PRODUCT_MATCH', 'product_match', match.id, `Marked match ${status}.`);
    this.saveDb(db);
    return match;
  }

  async createCategory(actorEmail: string, name: string): Promise<Category> {
    const db = this.getDb();
    const cat: Category = {
      id: `cat-${Date.now()}`,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name,
      sortOrder: db.categories.length + 1,
    };
    db.categories.push(cat);
    this.addAudit(db, actorEmail, 'CREATE_CATEGORY', 'category', cat.id, `Created category "${name}".`);
    this.saveDb(db);
    return cat;
  }

  async updateCountryConfig(
    actorEmail: string,
    countryCode: CountryCode,
    patch: CountryConfigPatch,
  ): Promise<CountryRegion> {
    const db = this.getDb();
    const code = String(countryCode).toUpperCase() as CountryCode;
    let country = db.countries.find((c) => c.code === code);
    if (!country) {
      const defaultCurrency = patch.defaultCurrency ?? 'USD';
      country = {
        code,
        name: patch.name?.trim() || code,
        defaultCurrency,
        supportedCurrencies: patch.supportedCurrencies?.length ? patch.supportedCurrencies : [defaultCurrency, 'USD'],
        isEnabled: patch.isEnabled ?? true,
        launchPhase: patch.launchPhase?.trim() || 'Africa Market Expansion',
        dialCode: patch.dialCode?.trim() || '+250',
        sortOrder: db.countries.length + 1,
        taxConfig: {
          vatRatePercent: patch.taxConfig?.vatRatePercent ?? 18,
          importDutyPercent: patch.taxConfig?.importDutyPercent ?? 25,
          clearingFeeUsd: patch.taxConfig?.clearingFeeUsd ?? 15,
          taxLabel: patch.taxConfig?.taxLabel ?? 'VAT',
        },
        deliveryNotes: patch.deliveryNotes ?? '',
      };
      db.countries.push(country);
      this.addAudit(db, actorEmail, 'CREATE_COUNTRY', 'country', code, `Added new market ${country.name} (${country.defaultCurrency}).`);
    } else {
      if (patch.name?.trim()) country.name = patch.name.trim();
      if (patch.defaultCurrency) {
        country.defaultCurrency = patch.defaultCurrency;
        if (!country.supportedCurrencies.includes(patch.defaultCurrency)) {
          country.supportedCurrencies = [patch.defaultCurrency, ...country.supportedCurrencies];
        }
      }
      if (patch.supportedCurrencies?.length) country.supportedCurrencies = patch.supportedCurrencies;
      if (typeof patch.isEnabled === 'boolean' && code !== 'RW') country.isEnabled = patch.isEnabled;
      if (patch.launchPhase?.trim()) country.launchPhase = patch.launchPhase.trim();
      if (patch.dialCode?.trim()) country.dialCode = patch.dialCode.trim();
      if (typeof patch.deliveryNotes === 'string') country.deliveryNotes = patch.deliveryNotes;
      if (patch.taxConfig) {
        country.taxConfig = {
          ...country.taxConfig,
          ...patch.taxConfig,
        };
      }
      this.addAudit(db, actorEmail, 'UPDATE_COUNTRY', 'country', code, `Updated ${country.name} (${country.defaultCurrency}, enabled=${country.isEnabled}).`);
    }
    this.saveDb(db);
    return country;
  }

  async upsertDeliveryDestination(
    actorEmail: string,
    input: Partial<DeliveryDestination> & { countryCode: CountryCode; cityOrZone: string },
  ): Promise<DeliveryDestination> {
    const db = this.getDb();
    let dest = input.id ? db.deliveryDestinations.find((d) => d.id === input.id) : undefined;
    if (!dest) {
      dest = {
        id: `dst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        countryCode: input.countryCode,
        cityOrZone: input.cityOrZone.trim(),
        regionType: input.regionType ?? 'domestic',
        baseShippingFee: Number.isFinite(input.baseShippingFee) ? Number(input.baseShippingFee) : 0,
        currencyCode:
          input.currencyCode ??
          db.countries.find((c) => c.code === input.countryCode)?.defaultCurrency ??
          'USD',
        estimatedDaysMin: Number.isFinite(input.estimatedDaysMin) ? Number(input.estimatedDaysMin) : 1,
        estimatedDaysMax: Number.isFinite(input.estimatedDaysMax) ? Number(input.estimatedDaysMax) : 3,
        carrierName: input.carrierName?.trim() || 'Regional Express Logistics',
        cashOnDelivery: Boolean(input.cashOnDelivery),
        isActive: input.isActive ?? true,
      };
      db.deliveryDestinations.push(dest);
      this.addAudit(db, actorEmail, 'CREATE_DELIVERY_DESTINATION', 'delivery_destination', dest.id, `Added zone "${dest.cityOrZone}" (${dest.countryCode}).`);
    } else {
      if (input.cityOrZone) dest.cityOrZone = input.cityOrZone.trim();
      if (input.countryCode) dest.countryCode = input.countryCode;
      if (input.regionType) dest.regionType = input.regionType;
      if (input.baseShippingFee !== undefined) dest.baseShippingFee = Number(input.baseShippingFee);
      if (input.currencyCode) dest.currencyCode = input.currencyCode;
      if (input.estimatedDaysMin !== undefined) dest.estimatedDaysMin = Number(input.estimatedDaysMin);
      if (input.estimatedDaysMax !== undefined) dest.estimatedDaysMax = Number(input.estimatedDaysMax);
      if (input.carrierName !== undefined) dest.carrierName = input.carrierName.trim();
      if (typeof input.cashOnDelivery === 'boolean') dest.cashOnDelivery = input.cashOnDelivery;
      if (typeof input.isActive === 'boolean') dest.isActive = input.isActive;
      this.addAudit(db, actorEmail, 'UPDATE_DELIVERY_DESTINATION', 'delivery_destination', dest.id, `Updated zone "${dest.cityOrZone}".`);
    }
    this.saveDb(db);
    return dest;
  }

  async deleteDeliveryDestination(actorEmail: string, destinationId: string): Promise<boolean> {
    const db = this.getDb();
    const idx = db.deliveryDestinations.findIndex((d) => d.id === destinationId);
    if (idx === -1) return false;
    const [removed] = db.deliveryDestinations.splice(idx, 1);
    this.addAudit(db, actorEmail, 'DELETE_DELIVERY_DESTINATION', 'delivery_destination', destinationId, `Removed zone "${removed.cityOrZone}".`);
    this.saveDb(db);
    return true;
  }

  async getFxState() {
    const db = this.getDb();
    return {
      fxProviderConfig: db.fxProviderConfig,
      currencies: db.currencies,
      fxRateHistory: db.fxRateHistory,
    };
  }

  async updateFxProviderConfig(
    actorEmail: string,
    patch: Parameters<MarketHubRepository['updateFxProviderConfig']>[1],
  ): Promise<FxProviderConfig> {
    const db = this.getDb();
    if (patch.providerName?.trim()) db.fxProviderConfig.providerName = patch.providerName.trim();
    if (patch.endpointUrl?.trim()) db.fxProviderConfig.endpointUrl = patch.endpointUrl.trim();
    if (patch.baseCurrency) db.fxProviderConfig.baseCurrency = patch.baseCurrency;
    if (patch.refreshIntervalMinutes !== undefined && Number.isFinite(patch.refreshIntervalMinutes)) {
      db.fxProviderConfig.refreshIntervalMinutes = Math.max(5, Math.floor(patch.refreshIntervalMinutes));
    }
    if (patch.authHeaderEnv !== undefined) {
      db.fxProviderConfig.authHeaderEnv = patch.authHeaderEnv.trim() || undefined;
    }
    if (typeof patch.isEnabled === 'boolean') db.fxProviderConfig.isEnabled = patch.isEnabled;
    this.addAudit(db, actorEmail, 'UPDATE_FX_PROVIDER', 'fx_provider', db.fxProviderConfig.id, `Configured FX provider "${db.fxProviderConfig.providerName}".`);
    this.saveDb(db);
    return db.fxProviderConfig;
  }

  async applySyncedFxRates(
    actorEmail: string,
    input: Parameters<MarketHubRepository['applySyncedFxRates']>[1],
  ) {
    const db = this.getDb();
    if (input.currencies?.length) {
      db.currencies = input.currencies;
    }
    if (input.historyEntries?.length) {
      db.fxRateHistory = [...input.historyEntries, ...db.fxRateHistory].slice(0, 140);
    }
    db.fxProviderConfig.lastStatus = input.status;
    db.fxProviderConfig.lastError = input.error;
    if (input.syncedAt) {
      db.fxProviderConfig.lastSyncAt = input.syncedAt;
    }
    this.addAudit(
      db,
      actorEmail,
      'SYNC_FX_RATES',
      'fx_provider',
      db.fxProviderConfig.id,
      input.error ? `FX sync failed: ${input.error}` : `Synced ${input.historyEntries?.length ?? 0} FX rates.`,
    );
    this.saveDb(db);
    return {
      fxProviderConfig: db.fxProviderConfig,
      currencies: db.currencies,
      fxRateHistory: db.fxRateHistory,
    };
  }

  async updateSystemSettings(actorEmail: string, patch: Parameters<MarketHubRepository['updateSystemSettings']>[1]) {
    const db = this.getDb();
    if (patch.defaultCommissionPercent !== undefined) db.settings.defaultCommissionPercent = patch.defaultCommissionPercent;
    if (typeof patch.internalCheckoutEnabled === 'boolean') db.settings.internalCheckoutEnabled = patch.internalCheckoutEnabled;
    if (typeof patch.sponsoredPlacementEnabled === 'boolean') db.settings.sponsoredPlacementEnabled = patch.sponsoredPlacementEnabled;
    if (typeof patch.schedulerEnabled === 'boolean') db.settings.schedulerEnabled = patch.schedulerEnabled;
    if (typeof patch.activeAdBannerText === 'string') db.settings.activeAdBannerText = patch.activeAdBannerText.slice(0, 220);
    if (patch.toggleCountryCode) {
      const country = db.countries.find((c) => c.code === patch.toggleCountryCode);
      if (country && country.code !== 'RW') country.isEnabled = !country.isEnabled;
    }
    if (patch.currencyRateUpdate) {
      const curr = db.currencies.find((c) => c.code === patch.currencyRateUpdate!.code);
      if (curr && Number.isFinite(patch.currencyRateUpdate.rateFromRwf) && patch.currencyRateUpdate.rateFromRwf > 0) {
        curr.rateFromRwf = patch.currencyRateUpdate.rateFromRwf;
        curr.updatedAt = new Date().toISOString();
      }
    }
    this.addAudit(db, actorEmail, 'UPDATE_SYSTEM_SETTINGS', 'system', 'settings', 'Updated platform governance settings.');
    this.saveDb(db);
    return { settings: db.settings, countries: db.countries, currencies: db.currencies };
  }

  async appendAuditLog(actorEmail: string, action: string, targetType: string, targetId: string, details: string) {
    const db = this.getDb();
    this.addAudit(db, actorEmail, action, targetType, targetId, details);
    this.saveDb(db);
  }
}
