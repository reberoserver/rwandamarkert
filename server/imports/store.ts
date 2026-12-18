import fs from 'node:fs';
import path from 'node:path';
import type {
  AliExpressConnectionDiagnostic,
  DiscoveryCategoryConfig,
  DiscoveryRunRecord,
  EastAfricaImportCountry,
  InternationalCategory,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalSupplier,
  InternationalSyncLog,
  PublicationHistoryEntry,
  SupplierStatusHistoryEntry,
  SweepConfig,
  SweepImportedProduct,
  SweepJob,
  SweepMonitorAlert,
  SweepPriceHistoryEntry,
  WorkerLockRecord,
} from '../../shared/types.ts';
import {
  ALIEXPRESS_OFFICIAL_GATEWAY,
  ALIEXPRESS_OFFICIAL_METHODS,
  ALIEXPRESS_OPEN_PLATFORM_URL,
  ALIEXPRESS_PORTAL_URL,
  inspectAliExpressAutonomousCredentials,
  inspectSupplierCredentials,
  runAliExpressAdapterSelfTest,
  syncAliExpressProductsForCountry,
  testAliExpressGatewayConnection,
} from './aliexpress-adapter.ts';
import { isEastAfricaImportCountry } from './estimator.ts';
import { buildDefaultSweepConfig } from './markup.ts';

interface InternationalImportsSnapshot {
  suppliers: InternationalSupplier[];
  categories: InternationalCategory[];
  countryConfigs: InternationalCountryImportConfig[];
  products: InternationalImportProduct[];
  syncLogs: InternationalSyncLog[];
  sweepConfig: SweepConfig;
  discoveryCategories: DiscoveryCategoryConfig[];
  discoveryRuns: DiscoveryRunRecord[];
  sweepJobs: SweepJob[];
  sweepItems: SweepImportedProduct[];
  sweepHistory: SweepPriceHistoryEntry[];
  sweepAlerts: SweepMonitorAlert[];
  publicationHistory: PublicationHistoryEntry[];
  supplierStatusHistory: SupplierStatusHistoryEntry[];
  workerLock: WorkerLockRecord | null;
}

export function buildDefaultDiscoveryCategories(): DiscoveryCategoryConfig[] {
  return [
    { id: 'dcat-phones-electronics', slug: 'phones-electronics', name: 'Phones & Electronics', aliexpressCategoryId: '509', markethubCategorySlug: 'smartphones', keywords: 'smartphone tablet charger powerbank', isEnabled: true, sortOrder: 1, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-computers-accessories', slug: 'computers-accessories', name: 'Computers & Accessories', aliexpressCategoryId: '7', markethubCategorySlug: 'laptops', keywords: 'laptop hub ssd mouse keyboard', isEnabled: true, sortOrder: 2, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-home-kitchen', slug: 'home-kitchen', name: 'Home & Kitchen', aliexpressCategoryId: '15', markethubCategorySlug: 'home-appliances', keywords: 'kitchen appliance blender kettle projector', isEnabled: true, sortOrder: 3, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-fashion-clothing', slug: 'fashion-clothing', name: 'Fashion & Clothing', aliexpressCategoryId: '3', markethubCategorySlug: 'fashion-clothing', keywords: 'jacket dress shirt apparel', isEnabled: true, sortOrder: 4, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-shoes-accessories', slug: 'shoes-accessories', name: 'Shoes & Bags', aliexpressCategoryId: '322', markethubCategorySlug: 'shoes-accessories', keywords: 'sneakers boots sandals leather belt handbag backpack', isEnabled: true, sortOrder: 5, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-beauty-personal-care', slug: 'beauty-personal-care', name: 'Beauty & Personal Care', aliexpressCategoryId: '66', markethubCategorySlug: 'beauty-personal-care', keywords: 'skincare serum hair dryer trimmer', isEnabled: true, sortOrder: 6, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-baby-childrens', slug: 'baby-childrens-products', name: "Baby & Children's Products", aliexpressCategoryId: '1501', markethubCategorySlug: 'baby-childrens-products', keywords: 'baby monitor stroller carrier feeding', isEnabled: true, sortOrder: 7, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-sports-outdoor', slug: 'sports-outdoor', name: 'Sports & Outdoor', aliexpressCategoryId: '18', markethubCategorySlug: 'sports-outdoor', keywords: 'fitness camping cycling headlamp bottle', isEnabled: true, sortOrder: 8, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-automotive-accessories', slug: 'automotive-accessories', name: 'Automotive Accessories', aliexpressCategoryId: '34', markethubCategorySlug: 'automotive-accessories', keywords: 'dashcam tire inflator car charger obd2', isEnabled: true, sortOrder: 9, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-tools-hardware', slug: 'tools-hardware', name: 'Tools & Hardware', aliexpressCategoryId: '1420', markethubCategorySlug: 'tools-hardware', keywords: 'cordless drill multimeter screwdriver toolkit', isEnabled: true, sortOrder: 10, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-toys-hobbies', slug: 'toys-hobbies', name: 'Toys & Hobbies', aliexpressCategoryId: '26', markethubCategorySlug: 'toys-hobbies', keywords: 'educational building blocks rc drone puzzle', isEnabled: true, sortOrder: 11, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-office-supplies', slug: 'office-supplies', name: 'Office Supplies', aliexpressCategoryId: '21', markethubCategorySlug: 'office-supplies', keywords: 'label printer desk lamp ergonomic stand', isEnabled: true, sortOrder: 12, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: 'dcat-pet-supplies', slug: 'pet-supplies', name: 'Pet Supplies', aliexpressCategoryId: '200003498', markethubCategorySlug: 'pet-supplies', keywords: 'pet feeder grooming collar leash', isEnabled: true, sortOrder: 13, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
  ];
}

export function buildDefaultCategories(): InternationalCategory[] {
  return [
    {
      id: 'icat-electronics',
      slug: 'power-and-charging',
      name: 'Power & GaN Charging',
      aliexpressCategoryId: '509',
      isActive: true,
      displayOrder: 1,
    },
    {
      id: 'icat-wearables',
      slug: 'smart-wearables',
      name: 'Smartwatches & Wearables',
      aliexpressCategoryId: '44',
      isActive: true,
      displayOrder: 2,
    },
    {
      id: 'icat-audio-video',
      slug: 'audio-and-projection',
      name: 'Audio & Portable Projection',
      aliexpressCategoryId: '637',
      isActive: true,
      displayOrder: 3,
    },
    {
      id: 'icat-solar',
      slug: 'solar-and-backup-power',
      name: 'Solar & Backup Power',
      aliexpressCategoryId: '13',
      isActive: true,
      displayOrder: 4,
    },
    {
      id: 'icat-computing',
      slug: 'computing-peripherals',
      name: 'Computing & Workstations',
      aliexpressCategoryId: '7',
      isActive: true,
      displayOrder: 5,
    },
    {
      id: 'icat-smartphones',
      slug: 'smartphones',
      name: 'Phones & Electronics',
      aliexpressCategoryId: '509',
      isActive: true,
      displayOrder: 6,
    },
    {
      id: 'icat-appliances',
      slug: 'home-appliances',
      name: 'Home & Kitchen',
      aliexpressCategoryId: '15',
      isActive: true,
      displayOrder: 7,
    },
    {
      id: 'icat-fashion',
      slug: 'fashion-clothing',
      name: 'Fashion & Clothing',
      aliexpressCategoryId: '3',
      isActive: true,
      displayOrder: 8,
    },
    {
      id: 'icat-shoes',
      slug: 'shoes-accessories',
      name: 'Shoes & Bags',
      aliexpressCategoryId: '322',
      isActive: true,
      displayOrder: 9,
    },
    {
      id: 'icat-beauty',
      slug: 'beauty-personal-care',
      name: 'Beauty & Personal Care',
      aliexpressCategoryId: '66',
      isActive: true,
      displayOrder: 10,
    },
    {
      id: 'icat-baby',
      slug: 'baby-childrens-products',
      name: "Baby & Children's Products",
      aliexpressCategoryId: '1501',
      isActive: true,
      displayOrder: 11,
    },
    {
      id: 'icat-sports',
      slug: 'sports-outdoor',
      name: 'Sports & Outdoor',
      aliexpressCategoryId: '18',
      isActive: true,
      displayOrder: 12,
    },
    {
      id: 'icat-automotive',
      slug: 'automotive-accessories',
      name: 'Automotive Accessories',
      aliexpressCategoryId: '34',
      isActive: true,
      displayOrder: 13,
    },
    {
      id: 'icat-tools',
      slug: 'tools-hardware',
      name: 'Tools & Hardware',
      aliexpressCategoryId: '1420',
      isActive: true,
      displayOrder: 14,
    },
    {
      id: 'icat-toys',
      slug: 'toys-hobbies',
      name: 'Toys & Hobbies',
      aliexpressCategoryId: '26',
      isActive: true,
      displayOrder: 15,
    },
    {
      id: 'icat-office',
      slug: 'office-supplies',
      name: 'Office Supplies',
      aliexpressCategoryId: '21',
      isActive: true,
      displayOrder: 16,
    },
    {
      id: 'icat-pets',
      slug: 'pet-supplies',
      name: 'Pet Supplies',
      aliexpressCategoryId: '200003498',
      isActive: true,
      displayOrder: 17,
    },
  ];
}

export function buildDefaultCountryConfigs(now: string): InternationalCountryImportConfig[] {
  return [
    {
      countryCode: 'RW',
      countryName: 'Rwanda',
      defaultCurrency: 'RWF',
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 12,
      otherFeesLabel: 'Estimated Kigali Customs Clearance & Postal Handling',
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: 'RRA (Rwanda Revenue Authority)',
      customsNotes: 'EAC CET duty bands (0%–25%) plus 18% VAT; ICT hardware may qualify for lower tariff schedules upon customs declaration.',
      updatedAt: now,
    },
    {
      countryCode: 'KE',
      countryName: 'Kenya',
      defaultCurrency: 'KES',
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 16,
      otherFeesUsd: 10,
      otherFeesLabel: 'Estimated JKIA / KRA IDF & Handling Fee',
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: 'KRA (Kenya Revenue Authority)',
      customsNotes: 'EAC CET duty plus 16% VAT, Import Declaration Fee (IDF), and Railway Development Levy where applicable.',
      updatedAt: now,
    },
    {
      countryCode: 'UG',
      countryName: 'Uganda',
      defaultCurrency: 'UGX',
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 12,
      otherFeesLabel: 'Estimated Entebbe Customs Clearance & Handling',
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: 'URA (Uganda Revenue Authority)',
      customsNotes: 'EAC CET import duty plus 18% VAT and withholding tax considerations on commercial shipments.',
      updatedAt: now,
    },
    {
      countryCode: 'TZ',
      countryName: 'Tanzania',
      defaultCurrency: 'TZS',
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 14,
      otherFeesLabel: 'Estimated Dar es Salaam Customs & Clearance Fee',
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: 'TRA (Tanzania Revenue Authority)',
      customsNotes: 'EAC CET duty plus 18% VAT on CIF value and local customs processing fees.',
      updatedAt: now,
    },
    {
      countryCode: 'BI',
      countryName: 'Burundi',
      defaultCurrency: 'BIF',
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 16,
      otherFeesLabel: 'Estimated Bujumbura Customs & Transit Clearance',
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: 'OBR (Office Burundais des Recettes)',
      customsNotes: 'EAC CET duty plus 18% VAT; transit handling varies by courier corridor.',
      updatedAt: now,
    },
    {
      countryCode: 'CD',
      countryName: 'Democratic Republic of Congo',
      defaultCurrency: 'CDF',
      isEnabled: true,
      importDutyPercent: 20,
      vatPercent: 16,
      otherFeesUsd: 22,
      otherFeesLabel: 'Estimated DGDA Customs Clearance & Corridor Handling',
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: 'DGDA (Direction Générale des Douanes et Accises)',
      customsNotes: 'Import duty (typically 10%–20%) plus 16% TVA; clearance timelines vary across Kinshasa, Goma, and Lubumbashi.',
      updatedAt: now,
    },
  ];
}

export function buildDefaultSuppliers(now: string): InternationalSupplier[] {
  const aeCreds = inspectSupplierCredentials(
    'ALIEXPRESS_APP_KEY',
    'ALIEXPRESS_APP_SECRET',
    'ALIEXPRESS_TRACKING_ID',
    false,
  );
  const partnerCreds = inspectSupplierCredentials(
    'INTL_PARTNER_FEED_TOKEN',
    '',
    '',
    false,
  );

  return [
    {
      id: 'sup-aliexpress',
      slug: 'aliexpress-affiliate',
      name: 'AliExpress Affiliate (Official IOP API)',
      supplierType: 'aliexpress_iop',
      portalUrl: ALIEXPRESS_PORTAL_URL,
      apiGatewayUrl: ALIEXPRESS_OFFICIAL_GATEWAY,
      endpointUrl: ALIEXPRESS_OFFICIAL_GATEWAY,
      isEnabled: false,
      isDemo: false,
      status: aeCreds.allCredentialsConfigured ? 'paused' : 'awaiting_credentials',
      statusNote: aeCreds.allCredentialsConfigured
        ? 'AliExpress IOP credentials detected in server environment. Run a test or sync before enabling.'
        : 'Awaiting approved AliExpress Affiliate Portal account and Open Platform API credentials (ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, ALIEXPRESS_TRACKING_ID).',
      credentialConfig: aeCreds,
      capabilities: {
        officialApis: [...ALIEXPRESS_OFFICIAL_METHODS],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy:
          'Product images and descriptions obtained through the official AliExpress Affiliate API may be displayed strictly to promote AliExpress listings via valid affiliate links; no scraping or misleading brand impersonation.',
        shippingFieldsAvailable: [
          'ship_to_country (ISO-2 destination filter)',
          'freight / shipping_cost (destination freight fee)',
          'free_shipping (verified free-shipping flag)',
          'estimated_delivery (carrier transit window)',
          'service_name (carrier / shipping tier)',
        ],
        authorizationRequirements: `Apply at ${ALIEXPRESS_PORTAL_URL} with an active website/channel, complete identity verification, then register an Affiliate App at ${ALIEXPRESS_OPEN_PLATFORM_URL} to obtain App Key, App Secret, and Tracking ID.`,
      },
      productCount: 0,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastError: aeCreds.allCredentialsConfigured
        ? null
        : `Missing server environment variables: ${aeCreds.missingEnvVars.join(', ')}`,
    },
    {
      id: 'sup-intl-partner',
      slug: 'authorized-global-feed',
      name: 'Authorised International Affiliate Feed (JSON / XML)',
      supplierType: 'authorized_affiliate_feed',
      portalUrl: 'https://rwandamarkethub.rw/international-partners',
      apiGatewayUrl: '',
      endpointUrl: '',
      isEnabled: false,
      isDemo: false,
      status: 'awaiting_credentials',
      statusNote:
        'Reusable adapter for additional authorised international affiliate suppliers providing destination-verified JSON/XML product and shipping feeds.',
      credentialConfig: partnerCreds,
      capabilities: {
        officialApis: ['Authorised Affiliate JSON Feed', 'Authorised Google Shopping XML Feed'],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: 'Requires written partner permission and verified HTTPS image URLs.',
        shippingFieldsAvailable: ['destinationCountry', 'shippingCost', 'freeShippingEligible', 'estimatedDeliveryDays'],
        authorizationRequirements: 'Requires signed affiliate partner agreement, HTTPS feed URL, and server-side INTL_PARTNER_FEED_TOKEN.',
      },
      productCount: 0,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastError: 'No authorised international partner feed URL configured yet.',
    },
    {
      id: 'sup-demo-intl',
      slug: 'demo-international-reference',
      name: 'DEMO: Reference International Supplier (Sample Data)',
      supplierType: 'demo_reference',
      portalUrl: ALIEXPRESS_PORTAL_URL,
      apiGatewayUrl: '',
      endpointUrl: '',
      isEnabled: true,
      isDemo: true,
      status: 'active',
      statusNote:
        'Clearly marked DEMO sample international catalogue illustrating country-specific shipping verification, free shipping rules, and landed-cost estimates while official AliExpress API credentials are pending.',
      credentialConfig: inspectSupplierCredentials('', '', '', true),
      capabilities: {
        officialApis: ['Internal DEMO Reference Catalogue (Not Live Supplier Pricing)'],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: 'Uses local Rwanda MarketHub studio preview imagery.',
        shippingFieldsAvailable: ['destinationCountry', 'shippingVerified', 'freeShippingEligible', 'freeShippingCondition', 'estimatedDeliveryDays'],
        authorizationRequirements: 'DEMO preview only — disable in Admin once live AliExpress Affiliate API credentials are active.',
      },
      productCount: 22,
      lastSyncAt: now,
      lastSuccessAt: now,
      lastError: null,
    },
  ];
}

function computeDemoPricingFromDisplay(displayedUsd: number) {
  const displayedPrice = Number(displayedUsd.toFixed(2));
  const supplierPrice = Number((displayedPrice / 1.15).toFixed(2));
  const markupAmount = Number((displayedPrice - supplierPrice).toFixed(2));
  return {
    supplierPrice,
    supplierCurrency: 'USD' as const,
    markupPercent: 15,
    markupAmount,
    displayedPrice,
    originalPrice: displayedPrice,
    originalCurrency: 'USD' as const,
  };
}

function buildExtraDemoProduct(input: {
  id: string;
  externalProductId: string;
  title: string;
  description: string;
  imageUrl: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  supplierPriceUsd: number;
  rwFree: boolean;
  rwShippingCostUsd?: number;
  rwMinOrderUsd?: number | null;
  rwCarrier: string;
  rwDays: [number, number];
  rwVerified?: boolean;
  availability?: 'in_stock' | 'low_stock';
  rating?: number;
  orderVolume?: number;
  availableSizes?: string[];
  availableColors?: string[];
  now: string;
}): InternationalImportProduct {
  const supplierPrice = Number(input.supplierPriceUsd.toFixed(2));
  const displayedPrice = Number((supplierPrice * 1.15).toFixed(2));
  const markupAmount = Number((displayedPrice - supplierPrice).toFixed(2));
  const rwVerified = input.rwVerified ?? true;
  const rwCost = !rwVerified ? null : input.rwFree ? 0 : (input.rwShippingCostUsd ?? 8.5);
  const keCost = input.rwFree ? 0 : Number(((input.rwShippingCostUsd ?? 8.5) * 0.85).toFixed(2));

  return {
    id: input.id,
    externalProductId: input.externalProductId,
    supplierId: 'sup-demo-intl',
    supplierName: 'DEMO: Reference International Supplier (Sample Data)',
    isDemo: true,
    isSweepImported: false,
    isPublished: true,
    title: input.title,
    description: input.description,
    imageUrl: input.imageUrl,
    categoryId: input.categoryId,
    categorySlug: input.categorySlug,
    categoryName: input.categoryName,
    originalPrice: displayedPrice,
    originalCurrency: 'USD',
    supplierPrice,
    supplierCurrency: 'USD',
    markupPercent: 15,
    markupAmount,
    displayedPrice,
    rwandaShippingStatus: !rwVerified
      ? 'SHIPPING_UNVERIFIED'
      : input.rwFree
        ? 'FREE_TO_RWANDA'
        : 'PAID_SHIPPING',
    sellerName: 'DEMO Global Reference Hub',
    sellerRating: input.rating ?? 4.7,
    availableSizes: input.availableSizes,
    availableColors: input.availableColors,
    productUrl: `https://www.aliexpress.com/?demo=${encodeURIComponent(input.id)}`,
    affiliateUrl: `https://portals.aliexpress.com/?demo=${encodeURIComponent(input.id)}`,
    availability: input.availability ?? 'in_stock',
    rating: input.rating ?? 4.7,
    orderVolume: input.orderVolume ?? 640,
    lastVerifiedAt: input.now,
    shippingOptions: {
      RW: {
        destinationCountry: 'RW',
        shipsToDestination: true,
        shippingVerified: rwVerified,
        shippingCost: rwCost,
        shippingCurrency: 'USD',
        freeShippingEligible: Boolean(rwVerified && input.rwFree && rwCost === 0),
        freeShippingCondition:
          rwVerified && input.rwFree
            ? input.rwMinOrderUsd
              ? `Verified free shipping on orders over $${input.rwMinOrderUsd}`
              : 'Verified free shipping to Rwanda'
            : null,
        freeShippingMinOrderUsd: input.rwMinOrderUsd ?? null,
        estimatedDeliveryMinDays: rwVerified ? input.rwDays[0] : null,
        estimatedDeliveryMaxDays: rwVerified ? input.rwDays[1] : null,
        carrierOrMethod: input.rwCarrier,
        isFastDelivery: rwVerified && input.rwDays[1] <= 12,
        lastVerifiedAt: input.now,
      },
      KE: {
        destinationCountry: 'KE',
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: keCost,
        shippingCurrency: 'USD',
        freeShippingEligible: input.rwFree,
        freeShippingCondition: input.rwFree ? 'Verified free shipping to Kenya' : null,
        freeShippingMinOrderUsd: input.rwMinOrderUsd ?? null,
        estimatedDeliveryMinDays: Math.max(5, input.rwDays[0] - 2),
        estimatedDeliveryMaxDays: Math.max(9, input.rwDays[1] - 2),
        carrierOrMethod: input.rwCarrier,
        isFastDelivery: input.rwDays[1] <= 12,
        lastVerifiedAt: input.now,
      },
      UG: {
        destinationCountry: 'UG',
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: input.rwFree ? 0 : Number(((input.rwShippingCostUsd ?? 8.5) + 1.5).toFixed(2)),
        shippingCurrency: 'USD',
        freeShippingEligible: input.rwFree,
        freeShippingCondition: input.rwFree ? 'Verified free shipping on orders over $35' : null,
        freeShippingMinOrderUsd: input.rwFree ? 35 : null,
        estimatedDeliveryMinDays: input.rwDays[0] + 1,
        estimatedDeliveryMaxDays: input.rwDays[1] + 2,
        carrierOrMethod: 'Standard Tracked Air',
        isFastDelivery: false,
        lastVerifiedAt: input.now,
      },
      TZ: {
        destinationCountry: 'TZ',
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: input.rwFree ? 0 : Number(((input.rwShippingCostUsd ?? 8.5) + 1.0).toFixed(2)),
        shippingCurrency: 'USD',
        freeShippingEligible: input.rwFree,
        freeShippingCondition: input.rwFree ? 'Verified free shipping to Tanzania' : null,
        freeShippingMinOrderUsd: null,
        estimatedDeliveryMinDays: input.rwDays[0] + 1,
        estimatedDeliveryMaxDays: input.rwDays[1] + 2,
        carrierOrMethod: 'Standard Tracked Air',
        isFastDelivery: false,
        lastVerifiedAt: input.now,
      },
    },
  };
}

/**
 * Explicitly marked DEMO reference international products with realistic asymmetric
 * East African destination shipping coverage. Never claims to be live AliExpress pricing.
 */
export function buildDemoInternationalProducts(now: string): InternationalImportProduct[] {
  return [
    {
      id: 'intl-demo-gan-140w',
      externalProductId: 'DEMO-INTL-GAN140',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO 140W GaN 4-Port USB-C PD 3.1 Desktop Fast Charger + 2m Cable',
      description:
        'DEMO sample listing — Compact 140W GaN multi-port charger supporting laptops, tablets, and smartphones with universal 100–240V input.',
      imageUrl: '/src/assets/images/import_gan_charger_1797531194633.jpg',
      categoryId: 'icat-electronics',
      categorySlug: 'power-and-charging',
      categoryName: 'Power & GaN Charging',
      ...computeDemoPricingFromDisplay(54.0),
      rwandaShippingStatus: 'FREE_TO_RWANDA',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.8,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-gan-140w',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-gan-140w',
      availability: 'in_stock',
      rating: 4.8,
      orderVolume: 1420,
      lastVerifiedAt: now,
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Rwanda (all orders)',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: 'Direct Air Express Standard',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Kenya (all orders)',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 7,
          estimatedDeliveryMaxDays: 11,
          carrierOrMethod: 'Direct Air Express Standard',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $35',
          freeShippingMinOrderUsd: 35,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: 'Standard Tracked Air Mail',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $35',
          freeShippingMinOrderUsd: 35,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 17,
          carrierOrMethod: 'Standard Tracked Air Mail',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        BI: {
          destinationCountry: 'BI',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 9.5,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 18,
          estimatedDeliveryMaxDays: 28,
          carrierOrMethod: 'Registered International Parcel',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        CD: {
          destinationCountry: 'CD',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 14.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 16,
          estimatedDeliveryMaxDays: 26,
          carrierOrMethod: 'Tracked Air Courier',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-smartwatch-ti',
      externalProductId: 'DEMO-INTL-WATCHTI',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO Titanium Dual-Band GPS Adventure Smartwatch (5ATM, 14-Day Battery)',
      description:
        'DEMO sample listing — Brushed titanium bezel GPS smartwatch with AMOLED display, barometric altimeter, and offline trail maps.',
      imageUrl: '/src/assets/images/import_smartwatch_pro_1797531193868.jpg',
      categoryId: 'icat-wearables',
      categorySlug: 'smart-wearables',
      categoryName: 'Smartwatches & Wearables',
      ...computeDemoPricingFromDisplay(129.0),
      rwandaShippingStatus: 'FREE_TO_RWANDA',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.7,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-smartwatch-ti',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-smartwatch-ti',
      availability: 'in_stock',
      rating: 4.7,
      orderVolume: 860,
      lastVerifiedAt: now,
      // Deliberately ships ONLY to RW, KE, UG, TZ (does NOT ship to BI or CD)
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $50',
          freeShippingMinOrderUsd: 50,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 15,
          carrierOrMethod: 'International Priority Line',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $50',
          freeShippingMinOrderUsd: 50,
          estimatedDeliveryMinDays: 7,
          estimatedDeliveryMaxDays: 10,
          carrierOrMethod: 'Nairobi Express Air Line',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 8.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 19,
          carrierOrMethod: 'Standard Air Parcel',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 11.5,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: 'DHL Express East Africa',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-projector-hd',
      externalProductId: 'DEMO-INTL-PROJ1080',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO Portable 1080p Smart LED Mini Projector with Auto-Keystone & Wi-Fi 6',
      description:
        'DEMO sample listing — Compact anodized aluminum cylindrical projector supporting 1080p native playback, dual-band Wi-Fi, and HDMI input.',
      imageUrl: '/src/assets/images/import_mini_projector_1797531195828.jpg',
      categoryId: 'icat-audio-video',
      categorySlug: 'audio-and-projection',
      categoryName: 'Audio & Portable Projection',
      ...computeDemoPricingFromDisplay(168.0),
      rwandaShippingStatus: 'PAID_SHIPPING',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.6,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-projector-hd',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-projector-hd',
      availability: 'in_stock',
      rating: 4.6,
      orderVolume: 510,
      lastVerifiedAt: now,
      // Ships to RW, KE, UG, TZ, CD (NOT BI)
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 16.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 6,
          estimatedDeliveryMaxDays: 10,
          carrierOrMethod: 'DHL Express Air Freight',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 14.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 5,
          estimatedDeliveryMaxDays: 9,
          carrierOrMethod: 'DHL Express Air Freight',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 18.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 14,
          carrierOrMethod: 'Express Air Courier',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 17.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 14,
          carrierOrMethod: 'Express Air Courier',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        CD: {
          destinationCountry: 'CD',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 24.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: 'Air Express Corridor',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-anc-headphones',
      externalProductId: 'DEMO-INTL-ANC500',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO Hybrid ANC Over-Ear Studio Headphones (LDAC, 60-Hour Battery)',
      description:
        'DEMO sample listing — Wireless active noise-cancelling studio headphones with multipoint Bluetooth 5.3 and USB-C fast charging.',
      imageUrl: '/src/assets/images/prod_sony_headphones_1797525950526.jpg',
      categoryId: 'icat-audio-video',
      categorySlug: 'audio-and-projection',
      categoryName: 'Audio & Portable Projection',
      ...computeDemoPricingFromDisplay(89.0),
      rwandaShippingStatus: 'FREE_TO_RWANDA',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.9,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-anc-headphones',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-anc-headphones',
      availability: 'in_stock',
      rating: 4.9,
      orderVolume: 2340,
      lastVerifiedAt: now,
      // Includes an explicitly UNVERIFIED delivery option for CD to demonstrate clear unverified labeling
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Rwanda',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 16,
          carrierOrMethod: 'Standard Tracked Air',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Kenya',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: 'Direct Air Standard',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 6.5,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 13,
          estimatedDeliveryMaxDays: 20,
          carrierOrMethod: 'Tracked Air Parcel',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 5.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: 'Tracked Air Parcel',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        BI: {
          destinationCountry: 'BI',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $75',
          freeShippingMinOrderUsd: 75,
          estimatedDeliveryMinDays: 16,
          estimatedDeliveryMaxDays: 25,
          carrierOrMethod: 'Registered International Air',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        CD: {
          destinationCountry: 'CD',
          shipsToDestination: true,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: 'Carrier quote confirmed at supplier checkout',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-solar-mppt',
      externalProductId: 'DEMO-INTL-MPPT3K',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO 3000W Pure Sine Wave Hybrid MPPT Solar Inverter (24V / 80A)',
      description:
        'DEMO sample listing — Off-grid hybrid solar inverter with integrated 80A MPPT charge controller, LCD telemetry, and LiFePO4 battery support.',
      imageUrl: '/src/assets/images/prod_solar_inverter_1797525950401.jpg',
      categoryId: 'icat-solar',
      categorySlug: 'solar-and-backup-power',
      categoryName: 'Solar & Backup Power',
      ...computeDemoPricingFromDisplay(285.0),
      rwandaShippingStatus: 'PAID_SHIPPING',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.7,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-solar-mppt',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-solar-mppt',
      availability: 'in_stock',
      rating: 4.7,
      orderVolume: 390,
      lastVerifiedAt: now,
      // Heavy cargo: ships only to RW, KE, UG, TZ (does NOT ship to BI or CD)
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 48.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 15,
          estimatedDeliveryMaxDays: 24,
          carrierOrMethod: 'Heavy Parcel Air/Road Corridor',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 39.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 20,
          carrierOrMethod: 'Heavy Parcel Freight Line',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 45.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 14,
          estimatedDeliveryMaxDays: 22,
          carrierOrMethod: 'Heavy Parcel Freight Line',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 42.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 14,
          estimatedDeliveryMaxDays: 22,
          carrierOrMethod: 'Heavy Parcel Freight Line',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-usbc-dock',
      externalProductId: 'DEMO-INTL-DOCK11',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO 11-in-1 Aluminum USB-C Dual 4K HDMI Workstation Hub (100W PD, Gigabit LAN)',
      description:
        'DEMO sample listing — CNC aluminum docking station with dual HDMI, 1Gbps Ethernet, SD/TF card slots, and 100W pass-through charging.',
      imageUrl: '/src/assets/images/prod_macbook_pro_1797525953140.jpg',
      categoryId: 'icat-computing',
      categorySlug: 'computing-peripherals',
      categoryName: 'Computing & Workstations',
      ...computeDemoPricingFromDisplay(38.5),
      rwandaShippingStatus: 'FREE_TO_RWANDA',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.8,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-usbc-dock',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-usbc-dock',
      availability: 'in_stock',
      rating: 4.8,
      orderVolume: 3120,
      lastVerifiedAt: now,
      // Verified unconditional free shipping across all 6 East African markets
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Rwanda',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 15,
          carrierOrMethod: 'Standard Air Small Packet',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Kenya',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: 'Direct Air Small Packet',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Uganda',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 17,
          carrierOrMethod: 'Standard Air Small Packet',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Tanzania',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 16,
          carrierOrMethod: 'Standard Air Small Packet',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        BI: {
          destinationCountry: 'BI',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to Burundi',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 16,
          estimatedDeliveryMaxDays: 24,
          carrierOrMethod: 'Registered Air Packet',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        CD: {
          destinationCountry: 'CD',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping to DRC',
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 15,
          estimatedDeliveryMaxDays: 23,
          carrierOrMethod: 'Registered Air Packet',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-phone-gimbal',
      externalProductId: 'DEMO-INTL-GIMBAL3X',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO 3-Axis Foldable Smartphone Gimbal Stabilizer with AI Face Tracking',
      description:
        'DEMO sample listing — Magnetic quick-mount 3-axis smartphone stabilizer with built-in fill light and extension rod for content creators.',
      imageUrl: '/src/assets/images/prod_samsung_s24_1797525952153.jpg',
      categoryId: 'icat-electronics',
      categorySlug: 'power-and-charging',
      categoryName: 'Power & GaN Charging',
      ...computeDemoPricingFromDisplay(67.0),
      rwandaShippingStatus: 'FREE_TO_RWANDA',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.6,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-phone-gimbal',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-phone-gimbal',
      availability: 'in_stock',
      rating: 4.6,
      orderVolume: 940,
      lastVerifiedAt: now,
      // Ships to RW, KE, UG, BI (does NOT ship to TZ or CD)
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $60',
          freeShippingMinOrderUsd: 60,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 14,
          carrierOrMethod: 'Standard Air Priority',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 4.5,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 6,
          estimatedDeliveryMaxDays: 10,
          carrierOrMethod: 'Express Air Courier',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: 'USD',
          freeShippingEligible: true,
          freeShippingCondition: 'Verified free shipping on orders over $60',
          freeShippingMinOrderUsd: 60,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: 'Standard Tracked Air',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        BI: {
          destinationCountry: 'BI',
          shipsToDestination: true,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: 'Shipping fee confirmed at checkout',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    {
      id: 'intl-demo-lifepo4-pack',
      externalProductId: 'DEMO-INTL-LIFEPO4',
      supplierId: 'sup-demo-intl',
      supplierName: 'DEMO: Reference International Supplier (Sample Data)',
      isDemo: true,
      title: 'DEMO 300Wh LiFePO4 Portable Backup Power Station (AC 220V + Solar Input)',
      description:
        'DEMO sample listing — Long-cycle LiFePO4 portable power station with pure sine wave 220V AC outlet, USB-C PD 100W, and solar panel charging.',
      imageUrl: '/src/assets/images/prod_solar_inverter_1797525950401.jpg',
      categoryId: 'icat-solar',
      categorySlug: 'solar-and-backup-power',
      categoryName: 'Solar & Backup Power',
      ...computeDemoPricingFromDisplay(219.0),
      rwandaShippingStatus: 'SHIPPING_UNAVAILABLE',
      sellerName: 'DEMO Global Reference Hub',
      sellerRating: 4.8,
      productUrl: 'https://www.aliexpress.com/?demo=intl-demo-lifepo4-pack',
      affiliateUrl: 'https://portals.aliexpress.com/?demo=intl-demo-lifepo4-pack',
      availability: 'low_stock',
      rating: 4.8,
      orderVolume: 430,
      lastVerifiedAt: now,
      // Battery cargo restrictions: ships to KE, TZ, UG, CD (NOT RW or BI)
      shippingOptions: {
        KE: {
          destinationCountry: 'KE',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 29.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: 'Specialized Battery Air Freight',
          isFastDelivery: true,
          lastVerifiedAt: now,
        },
        UG: {
          destinationCountry: 'UG',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 34.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 13,
          estimatedDeliveryMaxDays: 21,
          carrierOrMethod: 'Specialized Battery Freight',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        TZ: {
          destinationCountry: 'TZ',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 31.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 19,
          carrierOrMethod: 'Specialized Battery Freight',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
        CD: {
          destinationCountry: 'CD',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 39.0,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 14,
          estimatedDeliveryMaxDays: 24,
          carrierOrMethod: 'Specialized Battery Air Corridor',
          isFastDelivery: false,
          lastVerifiedAt: now,
        },
      },
    },
    // 14 additional multi-category DEMO products (all deliverable to Rwanda, realistic mix of Free & Paid shipping)
    buildExtraDemoProduct({
      id: 'intl-demo-phone-rugged-5g',
      externalProductId: 'DEMO-INTL-PHONE5G',
      title: 'DEMO 6.7" AMOLED 5G Smartphone (8GB/256GB, Dual SIM, 50MP OIS)',
      description: 'DEMO sample listing — Unlocked global 5G dual-SIM smartphone with 120Hz AMOLED screen and 5000mAh fast charge.',
      imageUrl: '/src/assets/images/prod_samsung_s24_1797525952153.jpg',
      categoryId: 'icat-smartphones',
      categorySlug: 'smartphones',
      categoryName: 'Phones & Electronics',
      supplierPriceUsd: 240,
      rwFree: true,
      rwCarrier: 'Priority Tracked Air Standard',
      rwDays: [9, 14],
      orderVolume: 1850,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-espresso-grinder',
      externalProductId: 'DEMO-INTL-COFFEE2',
      title: 'DEMO Stainless Conical Burr Electric Coffee Grinder & Digital Scale Set',
      description: 'DEMO sample listing — 38-step precision conical burr coffee grinder ideal for Rwanda single-origin espresso and pour-over.',
      imageUrl: '/src/assets/images/prod_rwanda_coffee_1797525950069.jpg',
      categoryId: 'icat-appliances',
      categorySlug: 'home-appliances',
      categoryName: 'Home & Kitchen',
      supplierPriceUsd: 58,
      rwFree: true,
      rwCarrier: 'Standard Tracked Air Parcel',
      rwDays: [10, 16],
      orderVolume: 920,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-airfryer-5l',
      externalProductId: 'DEMO-INTL-AIRFRY5',
      title: 'DEMO 5.5L Digital Oil-Free Smart Air Fryer (220V EU Plug, Stainless Basket)',
      description: 'DEMO sample listing — Touch-control 1500W digital air fryer with viewing window and non-stick dishwasher-safe basket.',
      imageUrl: '/src/assets/images/hero_kigali_commerce_1797525952109.jpg',
      categoryId: 'icat-appliances',
      categorySlug: 'home-appliances',
      categoryName: 'Home & Kitchen',
      supplierPriceUsd: 68,
      rwFree: false,
      rwShippingCostUsd: 14.5,
      rwCarrier: 'EAC Air/Road Parcel Line',
      rwDays: [11, 18],
      orderVolume: 710,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-waterproof-jacket',
      externalProductId: 'DEMO-INTL-JACKET3',
      title: 'DEMO Lightweight Breathable Rain Shell Jacket (Windproof, Unisex S–XXL)',
      description: 'DEMO sample listing — Packable seam-sealed waterproof commuter shell built for Kigali highland rainy seasons.',
      imageUrl: '/src/assets/images/imports_hero_logistics_1797531193716.jpg',
      categoryId: 'icat-fashion',
      categorySlug: 'fashion-clothing',
      categoryName: 'Fashion & Clothing',
      supplierPriceUsd: 28,
      rwFree: true,
      rwCarrier: 'AliExpress Standard Air',
      rwDays: [10, 15],
      availableSizes: ['S', 'M', 'L', 'XL', 'XXL'],
      availableColors: ['Forest Navy', 'Charcoal', 'Olive'],
      orderVolume: 2150,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-trail-sneakers',
      externalProductId: 'DEMO-INTL-SHOES42',
      title: 'DEMO All-Terrain Breathable Trail Running Sneakers (EU 39–45, Anti-Slip Sole)',
      description: 'DEMO sample listing — Cushioned EVA midsole outdoor running shoes with reinforced toe cap and grip outsole.',
      imageUrl: '/src/assets/images/hero_ea_tech_deals_1797535522490.jpg',
      categoryId: 'icat-shoes',
      categorySlug: 'shoes-accessories',
      categoryName: 'Shoes & Bags',
      supplierPriceUsd: 34,
      rwFree: true,
      rwCarrier: 'Standard Tracked Small Packet',
      rwDays: [11, 16],
      availableSizes: ['39', '40', '41', '42', '43', '44', '45'],
      availableColors: ['Black/Orange', 'Slate Grey'],
      orderVolume: 1640,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-ionic-hairdryer',
      externalProductId: 'DEMO-INTL-BEAUTY1',
      title: 'DEMO High-Speed Brushless Ionic Hair Dryer (110,000 RPM, Low Noise 220V)',
      description: 'DEMO sample listing — Compact magnetic-nozzle ionic blow dryer with smart heat control protecting hair health.',
      imageUrl: '/src/assets/images/hero_kigali_commerce_1797525952109.jpg',
      categoryId: 'icat-beauty',
      categorySlug: 'beauty-personal-care',
      categoryName: 'Beauty & Personal Care',
      supplierPriceUsd: 42,
      rwFree: true,
      rwCarrier: 'Direct Air Express Standard',
      rwDays: [8, 12],
      orderVolume: 1380,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-baby-monitor-hd',
      externalProductId: 'DEMO-INTL-BABYCAM',
      title: 'DEMO 2K Pan-Tilt Wi-Fi Baby Monitor Camera with Night Vision & Two-Way Audio',
      description: 'DEMO sample listing — Cry-detection nursery camera with temperature sensor, lullabies, and encrypted app stream.',
      imageUrl: '/src/assets/images/import_mini_projector_1797531195828.jpg',
      categoryId: 'icat-baby',
      categorySlug: 'baby-childrens-products',
      categoryName: "Baby & Children's Products",
      supplierPriceUsd: 36,
      rwFree: true,
      rwCarrier: 'Standard Tracked Air',
      rwDays: [9, 14],
      orderVolume: 1120,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-solar-headlamp',
      externalProductId: 'DEMO-INTL-SPORTL',
      title: 'DEMO Rechargeable Waterproof LED Cycling & Hiking Headlamp (1200 Lumens, USB-C)',
      description: 'DEMO sample listing — IPX6 weatherproof aluminum bike headlight and hiking lamp with battery power bank output.',
      imageUrl: '/src/assets/images/hero_solar_home_hub_1797535523640.jpg',
      categoryId: 'icat-sports',
      categorySlug: 'sports-outdoor',
      categoryName: 'Sports & Outdoor',
      supplierPriceUsd: 22,
      rwFree: true,
      rwCarrier: 'Standard Air Small Packet',
      rwDays: [10, 15],
      orderVolume: 2740,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-car-tire-inflator',
      externalProductId: 'DEMO-INTL-AUTOPUMP',
      title: 'DEMO Cordless 150 PSI Digital Car Tire Inflator & Jump Starter (12V)',
      description: 'DEMO sample listing — Portable auto-shutoff air compressor with LED emergency beacon and USB-C power bank.',
      imageUrl: '/src/assets/images/import_gan_charger_1797531194633.jpg',
      categoryId: 'icat-automotive',
      categorySlug: 'automotive-accessories',
      categoryName: 'Automotive Accessories',
      supplierPriceUsd: 44,
      rwFree: false,
      rwShippingCostUsd: 6.5,
      rwCarrier: 'Registered Air Courier',
      rwDays: [10, 15],
      orderVolume: 1590,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-cordless-drill',
      externalProductId: 'DEMO-INTL-TOOL21V',
      title: 'DEMO 21V Brushless Cordless Drill Driver Kit (2 Batteries, 32-Piece Bits)',
      description: 'DEMO sample listing — Heavy-duty brushless hammer drill with dual 2.0Ah packs and hard workshop carry case.',
      imageUrl: '/src/assets/images/hero_solar_home_hub_1797535523640.jpg',
      categoryId: 'icat-tools',
      categorySlug: 'tools-hardware',
      categoryName: 'Tools & Hardware',
      supplierPriceUsd: 62,
      rwFree: false,
      rwShippingCostUsd: 12.0,
      rwCarrier: 'Tool Cargo Air Corridor',
      rwDays: [12, 19],
      orderVolume: 830,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-stem-robotics-kit',
      externalProductId: 'DEMO-INTL-STEMTOY',
      title: 'DEMO Solar & Mechanical STEM 12-in-1 Robotics Building Kit (Ages 8+)',
      description: 'DEMO sample listing — Educational engineering assembly kit powered by miniature solar panel for young builders.',
      imageUrl: '/src/assets/images/hero_ea_tech_deals_1797535522490.jpg',
      categoryId: 'icat-toys',
      categorySlug: 'toys-hobbies',
      categoryName: 'Toys & Hobbies',
      supplierPriceUsd: 24,
      rwFree: true,
      rwCarrier: 'Standard Air Small Packet',
      rwDays: [10, 15],
      orderVolume: 1470,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-thermal-label-printer',
      externalProductId: 'DEMO-INTL-OFFICEPR',
      title: 'DEMO Bluetooth Thermal Shipping & Barcode Label Printer (108mm, USB/Mobile)',
      description: 'DEMO sample listing — Inkless high-speed thermal label printer for e-commerce warehouses and retail POS.',
      imageUrl: '/src/assets/images/prod_macbook_pro_1797525953140.jpg',
      categoryId: 'icat-office',
      categorySlug: 'office-supplies',
      categoryName: 'Office Supplies',
      supplierPriceUsd: 49,
      rwFree: true,
      rwCarrier: 'Direct Air Express Standard',
      rwDays: [8, 12],
      orderVolume: 1210,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-smart-pet-feeder',
      externalProductId: 'DEMO-INTL-PET4L',
      title: 'DEMO 4L Wi-Fi Automatic Pet Feeder with Dual Power Supply & Portion Timer',
      description: 'DEMO sample listing — Stainless bowl programmable pet food dispenser with backup battery compartment.',
      imageUrl: '/src/assets/images/imports_hero_logistics_1797531193716.jpg',
      categoryId: 'icat-pets',
      categorySlug: 'pet-supplies',
      categoryName: 'Pet Supplies',
      supplierPriceUsd: 46,
      rwFree: true,
      rwCarrier: 'Standard Tracked Air',
      rwDays: [10, 16],
      orderVolume: 680,
      now,
    }),
    buildExtraDemoProduct({
      id: 'intl-demo-nvme-enclosure',
      externalProductId: 'DEMO-INTL-NVME10G',
      title: 'DEMO 10Gbps Tool-Free USB-C M.2 NVMe & SATA SSD Aluminum Enclosure',
      description: 'DEMO sample listing — High-speed portable SSD enclosure with thermal pad and USB-C to C/A braided cable.',
      imageUrl: '/src/assets/images/import_gan_charger_1797531194633.jpg',
      categoryId: 'icat-computing',
      categorySlug: 'computing-peripherals',
      categoryName: 'Computing & Workstations',
      supplierPriceUsd: 19,
      rwFree: true,
      rwCarrier: 'AliExpress Choice Air',
      rwDays: [7, 11],
      orderVolume: 4280,
      now,
    }),
  ];
}

function isRunningInTestRunner(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    process.execArgv.some((arg) => arg.includes('--test')) ||
    process.argv.some((arg) => arg.includes('--test') || /\.test\.(?:ts|tsx|js|mjs)$/.test(arg))
  );
}

export class InternationalImportsStore {
  private state: InternationalImportsSnapshot;
  private filePath: string | null;

  constructor(persistToDisk = !isRunningInTestRunner()) {
    this.filePath = persistToDisk
      ? path.resolve(process.cwd(), 'data', 'markethub-imports.json')
      : null;
    this.state = this.loadInitial();
  }

  private createFreshState(): InternationalImportsSnapshot {
    const now = new Date().toISOString();
    const suppliers = buildDefaultSuppliers(now);
    const products = buildDemoInternationalProducts(now);
    return {
      suppliers,
      categories: buildDefaultCategories(),
      countryConfigs: buildDefaultCountryConfigs(now),
      products,
      syncLogs: [
        {
          id: `isync-init-ae`,
          supplierId: 'sup-aliexpress',
          supplierName: 'AliExpress Affiliate (Official IOP API)',
          destinationCountry: 'ALL',
          status: suppliers[0].credentialConfig.allCredentialsConfigured ? 'dry_run' : 'missing_credentials',
          productsSynced: 0,
          message: suppliers[0].credentialConfig.allCredentialsConfigured
            ? 'AliExpress Affiliate credentials detected in server environment; ready for administrator sync.'
            : `AliExpress Affiliate API not yet active — configure ${suppliers[0].credentialConfig.missingEnvVars.join(', ')} in server environment after approval at ${ALIEXPRESS_PORTAL_URL}.`,
          actorEmail: 'system',
          createdAt: now,
        },
      ],
      sweepConfig: buildDefaultSweepConfig(now),
      discoveryCategories: buildDefaultDiscoveryCategories(),
      discoveryRuns: [],
      sweepJobs: [],
      sweepItems: [],
      sweepHistory: [],
      sweepAlerts: [],
      publicationHistory: [],
      supplierStatusHistory: [],
      workerLock: null,
    };
  }

  private loadInitial(): InternationalImportsSnapshot {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<InternationalImportsSnapshot>;
        const fresh = this.createFreshState();
        const defaultCats = buildDefaultDiscoveryCategories();
        const loadedCats = Array.isArray(parsed.discoveryCategories) ? parsed.discoveryCategories : [];
        const existingSlugs = new Set(loadedCats.map((c) => c.slug));
        const mergedDiscoveryCategories = [
          ...loadedCats,
          ...defaultCats.filter((c) => !existingSlugs.has(c.slug)),
        ].sort((a, b) => a.sortOrder - b.sortOrder);

        // Merge expanded international categories without losing any admin-created categories
        const loadedIntlCats = Array.isArray(parsed.categories) && parsed.categories.length > 0 ? parsed.categories : fresh.categories;
        const existingIntlCatIds = new Set(loadedIntlCats.map((c) => c.id));
        const mergedIntlCategories = [
          ...loadedIntlCats,
          ...fresh.categories.filter((c) => !existingIntlCatIds.has(c.id)),
        ].sort((a, b) => a.displayOrder - b.displayOrder);

        // Upgrade stale DEMO products (keeping admin toggle on sup-demo-intl and ALL non-demo products intact)
        const parsedProducts = Array.isArray(parsed.products) ? parsed.products : [];
        const nonDemoProducts = parsedProducts.filter((p) => !p.isDemo && p.supplierId !== 'sup-demo-intl');
        const parsedDemoProducts = parsedProducts.filter((p) => p.isDemo || p.supplierId === 'sup-demo-intl');
        const hasUpgradedDemo =
          parsedDemoProducts.length >= fresh.products.length &&
          parsedDemoProducts.every((p) => p.productUrl && p.productUrl !== 'https://www.aliexpress.com/');
        const mergedProducts = hasUpgradedDemo
          ? [...nonDemoProducts, ...parsedDemoProducts]
          : [...nonDemoProducts, ...fresh.products];

        return {
          suppliers: Array.isArray(parsed.suppliers) && parsed.suppliers.length > 0 ? parsed.suppliers : fresh.suppliers,
          categories: mergedIntlCategories,
          countryConfigs:
            Array.isArray(parsed.countryConfigs) && parsed.countryConfigs.length > 0
              ? parsed.countryConfigs
              : fresh.countryConfigs,
          products: mergedProducts,
          syncLogs: Array.isArray(parsed.syncLogs) ? parsed.syncLogs : fresh.syncLogs,
          sweepConfig: parsed.sweepConfig
            ? { ...fresh.sweepConfig, ...parsed.sweepConfig }
            : fresh.sweepConfig,
          discoveryCategories: mergedDiscoveryCategories,
          discoveryRuns: Array.isArray(parsed.discoveryRuns) ? parsed.discoveryRuns : [],
          sweepJobs: Array.isArray(parsed.sweepJobs) ? parsed.sweepJobs : [],
          sweepItems: Array.isArray(parsed.sweepItems) ? parsed.sweepItems : [],
          sweepHistory: Array.isArray(parsed.sweepHistory) ? parsed.sweepHistory : [],
          sweepAlerts: Array.isArray(parsed.sweepAlerts) ? parsed.sweepAlerts : [],
          publicationHistory: Array.isArray(parsed.publicationHistory) ? parsed.publicationHistory : [],
          supplierStatusHistory: Array.isArray(parsed.supplierStatusHistory) ? parsed.supplierStatusHistory : [],
          workerLock: parsed.workerLock ?? null,
        };
      } catch {
        return this.createFreshState();
      }
    }
    return this.createFreshState();
  }

  private persist(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
    } catch {
      // Safe fallback to in-memory persistence in read-only environments
    }
  }

  private enrichSuppliers(): InternationalSupplier[] {
    const counts = new Map<string, number>();
    for (const p of this.state.products) {
      counts.set(p.supplierId, (counts.get(p.supplierId) ?? 0) + 1);
    }
    return this.state.suppliers.map((s) => {
      const creds = inspectSupplierCredentials(
        s.credentialConfig.appKeyEnvVar,
        s.credentialConfig.appSecretEnvVar,
        s.credentialConfig.trackingIdEnvVar,
        s.isDemo,
      );
      let status = s.status;
      if (!s.isDemo && !creds.allCredentialsConfigured) {
        status = 'awaiting_credentials';
      }
      return {
        ...s,
        status,
        credentialConfig: creds,
        productCount: counts.get(s.id) ?? 0,
      };
    });
  }

  getSuppliers(): InternationalSupplier[] {
    return this.enrichSuppliers();
  }

  getSupplierById(id: string): InternationalSupplier | undefined {
    return this.enrichSuppliers().find((s) => s.id === id);
  }

  getCategories(): InternationalCategory[] {
    return [...this.state.categories].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getCountryConfigs(): InternationalCountryImportConfig[] {
    return [...this.state.countryConfigs];
  }

  getCountryConfig(code: EastAfricaImportCountry): InternationalCountryImportConfig | undefined {
    return this.state.countryConfigs.find((c) => c.countryCode === code);
  }

  getProducts(): InternationalImportProduct[] {
    return [...this.state.products];
  }

  getProductById(id: string): InternationalImportProduct | undefined {
    return this.state.products.find((p) => p.id === id);
  }

  getSyncLogs(): InternationalSyncLog[] {
    return [...this.state.syncLogs].slice(0, 60);
  }

  updateSupplier(
    id: string,
    patch: {
      isEnabled?: boolean;
      endpointUrl?: string;
      appKeyEnvVar?: string;
      appSecretEnvVar?: string;
      trackingIdEnvVar?: string;
      statusNote?: string;
    },
  ): InternationalSupplier | null {
    const idx = this.state.suppliers.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const current = this.state.suppliers[idx];

    const nextAppKeyEnv =
      patch.appKeyEnvVar !== undefined ? patch.appKeyEnvVar.trim() : current.credentialConfig.appKeyEnvVar;
    const nextSecretEnv =
      patch.appSecretEnvVar !== undefined ? patch.appSecretEnvVar.trim() : current.credentialConfig.appSecretEnvVar;
    const nextTrackingEnv =
      patch.trackingIdEnvVar !== undefined ? patch.trackingIdEnvVar.trim() : current.credentialConfig.trackingIdEnvVar;

    const nextCreds = inspectSupplierCredentials(
      nextAppKeyEnv,
      nextSecretEnv,
      nextTrackingEnv,
      current.isDemo,
    );

    if (patch.isEnabled === true && !current.isDemo && !nextCreds.allCredentialsConfigured) {
      throw new Error(
        `Cannot enable "${current.name}" until required server environment variables are configured: ${nextCreds.missingEnvVars.join(', ')}.`,
      );
    }

    const nextEnabled = typeof patch.isEnabled === 'boolean' ? patch.isEnabled : current.isEnabled;
    const nextStatus = current.isDemo
      ? nextEnabled
        ? 'active'
        : 'paused'
      : !nextCreds.allCredentialsConfigured
        ? 'awaiting_credentials'
        : nextEnabled
          ? 'active'
          : 'paused';

    const updated: InternationalSupplier = {
      ...current,
      endpointUrl: patch.endpointUrl !== undefined ? patch.endpointUrl.trim() : current.endpointUrl,
      isEnabled: nextEnabled,
      status: nextStatus,
      statusNote: patch.statusNote !== undefined ? patch.statusNote.trim() : current.statusNote,
      credentialConfig: nextCreds,
      lastError: !current.isDemo && !nextCreds.allCredentialsConfigured
        ? `Missing server environment variables: ${nextCreds.missingEnvVars.join(', ')}`
        : nextEnabled
          ? null
          : current.lastError,
    };

    this.state.suppliers[idx] = updated;
    this.persist();
    return this.getSupplierById(id) ?? updated;
  }

  createCategory(input: { name: string; aliexpressCategoryId?: string }): InternationalCategory {
    const cleanName = input.name.trim();
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const existing = this.state.categories.find((c) => c.slug === slug);
    if (existing) {
      throw new Error(`International category "${cleanName}" already exists.`);
    }
    const created: InternationalCategory = {
      id: `icat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      slug,
      name: cleanName,
      aliexpressCategoryId: input.aliexpressCategoryId?.trim() || null,
      isActive: true,
      displayOrder: this.state.categories.length + 1,
    };
    this.state.categories.push(created);
    this.persist();
    return created;
  }

  updateCategory(
    id: string,
    patch: { name?: string; isActive?: boolean; aliexpressCategoryId?: string | null },
  ): InternationalCategory | null {
    const idx = this.state.categories.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const cur = this.state.categories[idx];
    const updated: InternationalCategory = {
      ...cur,
      name: patch.name !== undefined && patch.name.trim().length >= 2 ? patch.name.trim() : cur.name,
      isActive: typeof patch.isActive === 'boolean' ? patch.isActive : cur.isActive,
      aliexpressCategoryId:
        patch.aliexpressCategoryId !== undefined
          ? patch.aliexpressCategoryId?.trim() || null
          : cur.aliexpressCategoryId,
    };
    this.state.categories[idx] = updated;
    this.persist();
    return updated;
  }

  updateCountryConfig(
    code: string,
    patch: Partial<
      Pick<
        InternationalCountryImportConfig,
        | 'isEnabled'
        | 'importDutyPercent'
        | 'vatPercent'
        | 'otherFeesUsd'
        | 'otherFeesLabel'
        | 'deMinimisThresholdUsd'
        | 'taxAuthorityLabel'
        | 'customsNotes'
      >
    >,
  ): InternationalCountryImportConfig | null {
    const upper = code.trim().toUpperCase();
    if (!isEastAfricaImportCountry(upper)) return null;
    const idx = this.state.countryConfigs.findIndex((c) => c.countryCode === upper);
    if (idx === -1) return null;
    const cur = this.state.countryConfigs[idx];

    const updated: InternationalCountryImportConfig = {
      ...cur,
      isEnabled: typeof patch.isEnabled === 'boolean' ? patch.isEnabled : cur.isEnabled,
      importDutyPercent:
        patch.importDutyPercent !== undefined && Number.isFinite(patch.importDutyPercent)
          ? Math.max(0, Math.min(100, Number(patch.importDutyPercent)))
          : cur.importDutyPercent,
      vatPercent:
        patch.vatPercent !== undefined && Number.isFinite(patch.vatPercent)
          ? Math.max(0, Math.min(100, Number(patch.vatPercent)))
          : cur.vatPercent,
      otherFeesUsd:
        patch.otherFeesUsd !== undefined && Number.isFinite(patch.otherFeesUsd)
          ? Math.max(0, Math.min(500, Number(patch.otherFeesUsd)))
          : cur.otherFeesUsd,
      otherFeesLabel:
        patch.otherFeesLabel !== undefined && patch.otherFeesLabel.trim()
          ? patch.otherFeesLabel.trim().slice(0, 120)
          : cur.otherFeesLabel,
      deMinimisThresholdUsd:
        patch.deMinimisThresholdUsd !== undefined && Number.isFinite(patch.deMinimisThresholdUsd)
          ? Math.max(0, Math.min(1000, Number(patch.deMinimisThresholdUsd)))
          : cur.deMinimisThresholdUsd,
      taxAuthorityLabel:
        patch.taxAuthorityLabel !== undefined && patch.taxAuthorityLabel.trim()
          ? patch.taxAuthorityLabel.trim().slice(0, 120)
          : cur.taxAuthorityLabel,
      customsNotes:
        patch.customsNotes !== undefined ? patch.customsNotes.trim().slice(0, 400) : cur.customsNotes,
      updatedAt: new Date().toISOString(),
    };
    this.state.countryConfigs[idx] = updated;
    this.persist();
    return updated;
  }

  async testSupplierAdapter(
    supplierId: string,
    destinationCountry: EastAfricaImportCountry,
    actorEmail: string,
    options: { verifyLiveApi?: boolean } = {},
  ): Promise<{
    supplier: InternationalSupplier;
    passed: boolean;
    credentialsConfigured: boolean;
    missingEnvVars: string[];
    authorized: boolean;
    isLiveVerification: boolean;
    diagnosticState: NonNullable<AliExpressConnectionDiagnostic['diagnosticState']>;
    productQueryVerified: boolean;
    affiliateLinkVerified: boolean;
    rwandaShippingVerified: boolean;
    rateLimited: boolean;
    sampleProductId: string | null;
    sampleShippingStatus: AliExpressConnectionDiagnostic['sampleShippingStatus'];
    productsPublishedDuringTest: number;
    responseStatus: number | null;
    supportedMethods: string[];
    unavailableMethods: AliExpressConnectionDiagnostic['unavailableMethods'];
    missingPermissions: string[];
    methodChecks: AliExpressConnectionDiagnostic['methodChecks'];
    message: string;
    log: InternationalSyncLog;
  }> {
    const supplier = this.getSupplierById(supplierId);
    if (!supplier) {
      throw new Error('International supplier not found.');
    }

    const now = new Date().toISOString();
    let passed = false;
    let message = '';
    let authorized = false;
    let isLiveVerification = false;
    let diagnosticState: NonNullable<AliExpressConnectionDiagnostic['diagnosticState']> = 'error';
    let productQueryVerified = false;
    let affiliateLinkVerified = false;
    let rwandaShippingVerified = false;
    let rateLimited = false;
    let sampleProductId: string | null = null;
    let sampleShippingStatus: AliExpressConnectionDiagnostic['sampleShippingStatus'] = null;
    let responseStatus: number | null = null;
    let supportedMethods: string[] = [];
    let unavailableMethods: AliExpressConnectionDiagnostic['unavailableMethods'] = [];
    let missingPermissions: string[] = [...supplier.credentialConfig.missingEnvVars];
    let methodChecks: AliExpressConnectionDiagnostic['methodChecks'] = [];

    if (supplier.supplierType === 'aliexpress_iop') {
      if (options.verifyLiveApi || process.env.NODE_ENV === 'production') {
        const liveDiagnostic = await testAliExpressGatewayConnection({ destinationCountry });
        passed = liveDiagnostic.passed;
        authorized = liveDiagnostic.authorized;
        isLiveVerification = Boolean(liveDiagnostic.isLiveVerification);
        diagnosticState = liveDiagnostic.diagnosticState ?? (passed ? 'verified' : 'error');
        productQueryVerified = Boolean(liveDiagnostic.productQueryVerified);
        affiliateLinkVerified = Boolean(liveDiagnostic.affiliateLinkVerified);
        rwandaShippingVerified = Boolean(liveDiagnostic.rwandaShippingVerified);
        rateLimited = Boolean(liveDiagnostic.rateLimited);
        sampleProductId = liveDiagnostic.sampleProductId ?? null;
        sampleShippingStatus = liveDiagnostic.sampleShippingStatus ?? null;
        responseStatus = liveDiagnostic.responseStatus;
        supportedMethods = liveDiagnostic.supportedMethods;
        unavailableMethods = liveDiagnostic.unavailableMethods;
        missingPermissions = liveDiagnostic.missingPermissions;
        methodChecks = liveDiagnostic.methodChecks;
        message = liveDiagnostic.message;
      } else {
        const selfTest = runAliExpressAdapterSelfTest(destinationCountry);
        passed = selfTest.passed;
        authorized = false;
        isLiveVerification = false;
        diagnosticState = supplier.credentialConfig.allCredentialsConfigured ? 'partial' : 'missing_credentials';
        supportedMethods = [];
        unavailableMethods = [];
        missingPermissions = [...supplier.credentialConfig.missingEnvVars];
        message = supplier.credentialConfig.allCredentialsConfigured
          ? `${selfTest.message} Credentials are configured in server environment (non-live parser dry-run).`
          : `${selfTest.message} Missing credentials: ${supplier.credentialConfig.missingEnvVars.join(', ')}.`;
      }
    } else if (supplier.supplierType === 'demo_reference') {
      const count = this.state.products.filter(
        (p) => p.supplierId === supplier.id && p.shippingOptions[destinationCountry]?.shipsToDestination,
      ).length;
      passed = count > 0;
      authorized = true;
      isLiveVerification = false;
      diagnosticState = passed ? 'verified' : 'error';
      message = `DEMO reference supplier healthy: ${count} sample product(s) with shipping rules for ${destinationCountry}.`;
    } else {
      passed = Boolean(supplier.endpointUrl && supplier.credentialConfig.allCredentialsConfigured);
      authorized = passed;
      isLiveVerification = false;
      diagnosticState = passed ? 'verified' : 'missing_credentials';
      message = passed
        ? 'Authorised international partner feed endpoint and credentials are configured.'
        : 'Configure an authorised HTTPS partner feed URL and INTL_PARTNER_FEED_TOKEN before enabling.';
    }

    const log: InternationalSyncLog = {
      id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      supplierId: supplier.id,
      supplierName: supplier.name,
      destinationCountry,
      status: 'dry_run',
      productsSynced: 0,
      message,
      actorEmail,
      createdAt: now,
    };
    this.state.syncLogs.unshift(log);
    this.state.syncLogs = this.state.syncLogs.slice(0, 60);
    this.persist();

    return {
      supplier: this.getSupplierById(supplierId) ?? supplier,
      passed,
      credentialsConfigured: supplier.credentialConfig.allCredentialsConfigured,
      missingEnvVars: supplier.credentialConfig.missingEnvVars,
      authorized,
      isLiveVerification,
      diagnosticState,
      productQueryVerified,
      affiliateLinkVerified,
      rwandaShippingVerified,
      rateLimited,
      sampleProductId,
      sampleShippingStatus,
      productsPublishedDuringTest: 0,
      responseStatus,
      supportedMethods,
      unavailableMethods,
      missingPermissions,
      methodChecks,
      message,
      log,
    };
  }

  async syncSupplier(input: {
    supplierId: string;
    destinationCountry: EastAfricaImportCountry;
    keywords?: string;
    categoryId?: string;
    actorEmail: string;
  }): Promise<{
    supplier: InternationalSupplier;
    log: InternationalSyncLog;
    syncedCount: number;
    missingEnvVars: string[];
  }> {
    const idx = this.state.suppliers.findIndex((s) => s.id === input.supplierId);
    if (idx === -1) {
      throw new Error('International supplier not found.');
    }
    const supplier = this.getSupplierById(input.supplierId)!;
    const now = new Date().toISOString();

    if (supplier.supplierType === 'demo_reference') {
      const demoCount = this.state.products.filter((p) => p.supplierId === supplier.id).length;
      this.state.suppliers[idx] = {
        ...this.state.suppliers[idx],
        lastSyncAt: now,
        lastSuccessAt: now,
        lastError: null,
      };
      const log: InternationalSyncLog = {
        id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        supplierId: supplier.id,
        supplierName: supplier.name,
        destinationCountry: input.destinationCountry,
        status: 'completed',
        productsSynced: demoCount,
        message: `Verified ${demoCount} DEMO reference international products (marked DEMO sample data).`,
        actorEmail: input.actorEmail,
        createdAt: now,
      };
      this.state.syncLogs.unshift(log);
      this.persist();
      return {
        supplier: this.getSupplierById(supplier.id)!,
        log,
        syncedCount: demoCount,
        missingEnvVars: [],
      };
    }

    if (supplier.supplierType === 'aliexpress_iop') {
      const cat =
        this.state.categories.find((c) => c.id === input.categoryId) ?? this.state.categories[0];
      const result = await syncAliExpressProductsForCountry({
        supplier,
        destinationCountry: input.destinationCountry,
        keywords: input.keywords || 'electronics',
        categoryId: cat.id,
        categorySlug: cat.slug,
        categoryName: cat.name,
      });

      if (result.ok && result.products.length > 0) {
        // Merge destination-verified shipping entries into existing or new products
        for (const incoming of result.products) {
          const existingIdx = this.state.products.findIndex((p) => p.id === incoming.id);
          if (existingIdx >= 0) {
            const existing = this.state.products[existingIdx];
            this.state.products[existingIdx] = {
              ...incoming,
              shippingOptions: {
                ...existing.shippingOptions,
                ...incoming.shippingOptions,
              },
            };
          } else {
            this.state.products.push(incoming);
          }
        }
      }

      this.state.suppliers[idx] = {
        ...this.state.suppliers[idx],
        lastSyncAt: now,
        lastSuccessAt: result.ok ? now : this.state.suppliers[idx].lastSuccessAt,
        lastError: result.ok ? null : result.message,
        status:
          result.status === 'missing_credentials'
            ? 'awaiting_credentials'
            : result.ok
              ? 'active'
              : 'error',
      };

      const log: InternationalSyncLog = {
        id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        supplierId: supplier.id,
        supplierName: supplier.name,
        destinationCountry: input.destinationCountry,
        status: result.status,
        productsSynced: result.products.length,
        message: result.message,
        actorEmail: input.actorEmail,
        createdAt: now,
      };
      this.state.syncLogs.unshift(log);
      this.state.syncLogs = this.state.syncLogs.slice(0, 60);
      this.persist();

      return {
        supplier: this.getSupplierById(supplier.id)!,
        log,
        syncedCount: result.products.length,
        missingEnvVars: result.missingEnvVars,
      };
    }

    // Generic authorised partner feed
    const missing = supplier.credentialConfig.missingEnvVars;
    const msg =
      missing.length > 0 || !supplier.endpointUrl
        ? `Authorised international feed not configured. Provide an HTTPS feed endpoint and ${missing.join(', ') || 'server token'}.`
        : 'Authorised international partner feed sync requires a configured JSON/XML partner endpoint.';
    const log: InternationalSyncLog = {
      id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      supplierId: supplier.id,
      supplierName: supplier.name,
      destinationCountry: input.destinationCountry,
      status: 'missing_credentials',
      productsSynced: 0,
      message: msg,
      actorEmail: input.actorEmail,
      createdAt: now,
    };
    this.state.suppliers[idx] = {
      ...this.state.suppliers[idx],
      lastSyncAt: now,
      lastError: msg,
    };
    this.state.syncLogs.unshift(log);
    this.persist();

    return {
      supplier: this.getSupplierById(supplier.id)!,
      log,
      syncedCount: 0,
      missingEnvVars: missing,
    };
  }

  // =========================================================================
  // Product Sweep & Auto-Publishing Persistence Methods
  // =========================================================================

  getSweepConfig(): SweepConfig {
    const creds = inspectAliExpressAutonomousCredentials();
    const cur = this.state.sweepConfig;
    const engineStatus =
      !creds.allCredentialsConfigured
        ? 'NEEDS_CONFIGURATION'
        : cur.engineStatus === 'NEEDS_CONFIGURATION'
          ? 'PAUSED'
          : cur.engineStatus;
    return {
      ...cur,
      engineStatus,
      categoryMarkupOverrides: { ...cur.categoryMarkupOverrides },
    };
  }

  updateSweepConfig(patch: Partial<SweepConfig>, actorEmail: string): SweepConfig {
    const cur = this.state.sweepConfig;
    const creds = inspectAliExpressAutonomousCredentials();
    const nextOverrides =
      patch.categoryMarkupOverrides && typeof patch.categoryMarkupOverrides === 'object'
        ? Object.fromEntries(
            Object.entries(patch.categoryMarkupOverrides)
              .filter(([k, v]) => Boolean(k.trim()) && Number.isFinite(Number(v)) && Number(v) >= 0)
              .map(([k, v]) => [k.trim(), Number(Number(v).toFixed(2))]),
          )
        : cur.categoryMarkupOverrides;

    let nextEngineStatus = patch.engineStatus ?? cur.engineStatus;
    if (nextEngineStatus === 'RUNNING' && !creds.allCredentialsConfigured) {
      nextEngineStatus = 'NEEDS_CONFIGURATION';
    }

    const optNum = (val: number | null | undefined, curVal: number | null, min: number, max: number) => {
      if (val === undefined) return curVal;
      if (val === null || val === ('' as unknown as number)) return null;
      const n = Number(val);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : curVal;
    };

    const updated: SweepConfig = {
      defaultMarkupPercent:
        patch.defaultMarkupPercent !== undefined && Number.isFinite(patch.defaultMarkupPercent)
          ? Number(Math.max(0, Math.min(500, patch.defaultMarkupPercent)).toFixed(2))
          : cur.defaultMarkupPercent,
      roundingMode: patch.roundingMode ?? cur.roundingMode,
      categoryMarkupOverrides: nextOverrides,
      publishingMode: patch.publishingMode ?? cur.publishingMode,
      autoPublishRequireFreeRwanda:
        typeof patch.autoPublishRequireFreeRwanda === 'boolean'
          ? patch.autoPublishRequireFreeRwanda
          : cur.autoPublishRequireFreeRwanda,
      monitorIntervalMinutes:
        patch.monitorIntervalMinutes !== undefined && Number.isFinite(patch.monitorIntervalMinutes)
          ? Math.max(15, Math.floor(patch.monitorIntervalMinutes))
          : cur.monitorIntervalMinutes,
      maxRequestsPerMinute:
        patch.maxRequestsPerMinute !== undefined && Number.isFinite(patch.maxRequestsPerMinute)
          ? Math.max(1, Math.min(120, Math.floor(patch.maxRequestsPerMinute)))
          : cur.maxRequestsPerMinute,
      engineStatus: nextEngineStatus,
      discoveryIntervalMinutes:
        patch.discoveryIntervalMinutes !== undefined && Number.isFinite(patch.discoveryIntervalMinutes)
          ? Math.max(15, Math.min(10080, Math.floor(patch.discoveryIntervalMinutes)))
          : cur.discoveryIntervalMinutes,
      productsPerRun:
        patch.productsPerRun !== undefined && Number.isFinite(patch.productsPerRun)
          ? Math.max(1, Math.min(200, Math.floor(patch.productsPerRun)))
          : cur.productsPerRun,
      productsPerCategory:
        patch.productsPerCategory !== undefined && Number.isFinite(patch.productsPerCategory)
          ? Math.max(1, Math.min(50, Math.floor(patch.productsPerCategory)))
          : cur.productsPerCategory,
      dailyApiRequestLimit:
        patch.dailyApiRequestLimit !== undefined && Number.isFinite(patch.dailyApiRequestLimit)
          ? Math.max(10, Math.min(100000, Math.floor(patch.dailyApiRequestLimit)))
          : cur.dailyApiRequestLimit,
      dailyApiRequestsUsed:
        patch.dailyApiRequestsUsed !== undefined && Number.isFinite(patch.dailyApiRequestsUsed)
          ? Math.max(0, Math.floor(patch.dailyApiRequestsUsed))
          : cur.dailyApiRequestsUsed,
      dailyQuotaResetAt:
        patch.dailyQuotaResetAt !== undefined ? patch.dailyQuotaResetAt : cur.dailyQuotaResetAt,
      minQualityScore:
        patch.minQualityScore !== undefined && patch.minQualityScore !== null && Number.isFinite(patch.minQualityScore)
          ? Number(Math.max(0, Math.min(1, patch.minQualityScore)).toFixed(2))
          : (cur.minQualityScore ?? 0.45),
      maxImportedProducts:
        patch.maxImportedProducts !== undefined && patch.maxImportedProducts !== null && Number.isFinite(patch.maxImportedProducts)
          ? Math.max(1, Math.min(50000, Math.floor(patch.maxImportedProducts)))
          : (cur.maxImportedProducts ?? 500),
      enableDuplicateDetection:
        typeof patch.enableDuplicateDetection === 'boolean'
          ? patch.enableDuplicateDetection
          : cur.enableDuplicateDetection,
      maxRetryAttempts:
        patch.maxRetryAttempts !== undefined && Number.isFinite(patch.maxRetryAttempts)
          ? Math.max(1, Math.min(10, Math.floor(patch.maxRetryAttempts)))
          : cur.maxRetryAttempts,
      retryBackoffMinutes:
        patch.retryBackoffMinutes !== undefined && Number.isFinite(patch.retryBackoffMinutes)
          ? Math.max(1, Math.min(1440, Math.floor(patch.retryBackoffMinutes)))
          : cur.retryBackoffMinutes,
      destinationCountry: patch.destinationCountry ?? cur.destinationCountry ?? 'RW',
      minSupplierPriceUsd: optNum(patch.minSupplierPriceUsd, cur.minSupplierPriceUsd, 0, 100000),
      maxSupplierPriceUsd: optNum(patch.maxSupplierPriceUsd, cur.maxSupplierPriceUsd, 0, 100000),
      minSellerRating: optNum(patch.minSellerRating, cur.minSellerRating, 0, 5),
      minReviewCount: optNum(patch.minReviewCount, cur.minReviewCount, 0, 1000000),
      maxDeliveryDays: optNum(patch.maxDeliveryDays, cur.maxDeliveryDays, 1, 365),
      lastDiscoveryAt: patch.lastDiscoveryAt !== undefined ? patch.lastDiscoveryAt : cur.lastDiscoveryAt,
      nextDiscoveryAt: patch.nextDiscoveryAt !== undefined ? patch.nextDiscoveryAt : cur.nextDiscoveryAt,
      lastDiscoveryError: patch.lastDiscoveryError !== undefined ? patch.lastDiscoveryError : cur.lastDiscoveryError,
      apiQuotaRemaining: patch.apiQuotaRemaining !== undefined ? patch.apiQuotaRemaining : cur.apiQuotaRemaining,
      apiQuotaResetAt: patch.apiQuotaResetAt !== undefined ? patch.apiQuotaResetAt : cur.apiQuotaResetAt,
      schedulerHeartbeatAt: patch.schedulerHeartbeatAt !== undefined ? patch.schedulerHeartbeatAt : cur.schedulerHeartbeatAt,
      updatedBy: actorEmail,
      updatedAt: new Date().toISOString(),
    };
    this.state.sweepConfig = updated;
    this.persist();
    return this.getSweepConfig();
  }

  getDiscoveryCategories(): DiscoveryCategoryConfig[] {
    return [...this.state.discoveryCategories].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  createDiscoveryCategory(input: {
    name: string;
    aliexpressCategoryId: string;
    markethubCategorySlug: string;
    keywords?: string;
    isEnabled?: boolean;
  }): DiscoveryCategoryConfig {
    const cleanName = input.name.trim();
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (this.state.discoveryCategories.some((c) => c.slug === slug)) {
      throw new Error(`Discovery category "${cleanName}" already exists.`);
    }
    const created: DiscoveryCategoryConfig = {
      id: `dcat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      slug,
      name: cleanName,
      aliexpressCategoryId: input.aliexpressCategoryId.trim(),
      markethubCategorySlug: input.markethubCategorySlug.trim(),
      keywords: (input.keywords ?? '').trim(),
      isEnabled: input.isEnabled ?? true,
      sortOrder: this.state.discoveryCategories.length + 1,
      lastDiscoveredAt: null,
      lastItemCount: 0,
      lastFreeRwandaCount: 0,
    };
    this.state.discoveryCategories.push(created);
    this.persist();
    return created;
  }

  updateDiscoveryCategory(
    id: string,
    patch: Partial<
      Pick<
        DiscoveryCategoryConfig,
        | 'name'
        | 'aliexpressCategoryId'
        | 'markethubCategorySlug'
        | 'keywords'
        | 'isEnabled'
        | 'sortOrder'
        | 'lastDiscoveredAt'
        | 'lastItemCount'
        | 'lastFreeRwandaCount'
      >
    >,
  ): DiscoveryCategoryConfig | null {
    const idx = this.state.discoveryCategories.findIndex((c) => c.id === id || c.slug === id);
    if (idx === -1) return null;
    const cur = this.state.discoveryCategories[idx];
    const updated: DiscoveryCategoryConfig = {
      ...cur,
      name: patch.name !== undefined && patch.name.trim().length >= 2 ? patch.name.trim() : cur.name,
      aliexpressCategoryId:
        patch.aliexpressCategoryId !== undefined
          ? patch.aliexpressCategoryId.trim()
          : cur.aliexpressCategoryId,
      markethubCategorySlug:
        patch.markethubCategorySlug !== undefined
          ? patch.markethubCategorySlug.trim()
          : cur.markethubCategorySlug,
      keywords: patch.keywords !== undefined ? patch.keywords.trim() : cur.keywords,
      isEnabled: typeof patch.isEnabled === 'boolean' ? patch.isEnabled : cur.isEnabled,
      sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : cur.sortOrder,
      lastDiscoveredAt: patch.lastDiscoveredAt !== undefined ? patch.lastDiscoveredAt : cur.lastDiscoveredAt,
      lastItemCount: patch.lastItemCount !== undefined ? patch.lastItemCount : cur.lastItemCount,
      lastFreeRwandaCount:
        patch.lastFreeRwandaCount !== undefined ? patch.lastFreeRwandaCount : cur.lastFreeRwandaCount,
    };
    this.state.discoveryCategories[idx] = updated;
    this.persist();
    return updated;
  }

  getDiscoveryRuns(): DiscoveryRunRecord[] {
    return [...this.state.discoveryRuns];
  }

  getDiscoveryRunById(id: string): DiscoveryRunRecord | undefined {
    return this.state.discoveryRuns.find((r) => r.id === id);
  }

  recoverStaleDiscoveryRuns(nowMs = Date.now()): number {
    let recovered = 0;
    const nowIso = new Date(nowMs).toISOString();
    this.state.discoveryRuns = this.state.discoveryRuns.map((run) => {
      if (run.status === 'running' && Date.parse(run.lockExpiresAt) <= nowMs) {
        recovered += 1;
        return {
          ...run,
          status: 'failed',
          errorMessage: run.errorMessage || 'Worker lock expired before completion; recovered automatically.',
          finishedAt: nowIso,
          logs: [
            ...run.logs,
            {
              timestamp: nowIso,
              level: 'warn',
              message: `Recovered stale discovery lock held by worker ${run.workerId}.`,
            },
          ],
        };
      }
      return run;
    });
    if (recovered > 0) this.persist();
    return recovered;
  }

  tryAcquireDiscoveryLock(input: {
    workerId: string;
    triggerSource: DiscoveryRunRecord['triggerSource'];
    idempotencyKey: string;
    categoriesTotal: number;
    lockTtlMs?: number;
    nowMs?: number;
  }): { acquired: boolean; existingRun?: DiscoveryRunRecord; run?: DiscoveryRunRecord } {
    const nowMs = input.nowMs ?? Date.now();
    this.recoverStaleDiscoveryRuns(nowMs);

    const existingIdem = this.state.discoveryRuns.find((r) => r.idempotencyKey === input.idempotencyKey);
    if (existingIdem) {
      return { acquired: false, existingRun: existingIdem };
    }

    const active = this.state.discoveryRuns.find((r) => r.status === 'running');
    if (active) {
      return { acquired: false, existingRun: active };
    }

    const nowIso = new Date(nowMs).toISOString();
    const lockExpiresAt = new Date(nowMs + Math.max(30_000, input.lockTtlMs ?? 300_000)).toISOString();
    const run: DiscoveryRunRecord = {
      id: `drun-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      workerId: input.workerId,
      triggerSource: input.triggerSource,
      idempotencyKey: input.idempotencyKey,
      status: 'running',
      lockExpiresAt,
      categoriesTotal: input.categoriesTotal,
      categoriesCompleted: 0,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      unavailableCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      errorMessage: null,
      logs: [
        {
          timestamp: nowIso,
          level: 'info',
          message: `Worker "${input.workerId}" acquired discovery lock (${input.triggerSource}).`,
        },
      ],
      startedAt: nowIso,
      finishedAt: null,
    };
    this.state.discoveryRuns.unshift(run);
    this.state.discoveryRuns = this.state.discoveryRuns.slice(0, 120);
    this.persist();
    return { acquired: true, run };
  }

  updateDiscoveryRun(id: string, patch: Partial<DiscoveryRunRecord>): DiscoveryRunRecord | null {
    const idx = this.state.discoveryRuns.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    this.state.discoveryRuns[idx] = { ...this.state.discoveryRuns[idx], ...patch };
    this.persist();
    return this.state.discoveryRuns[idx];
  }

  getSweepJobs(): SweepJob[] {
    return [...this.state.sweepJobs];
  }

  addSweepJob(job: SweepJob): SweepJob {
    this.state.sweepJobs.unshift(job);
    this.state.sweepJobs = this.state.sweepJobs.slice(0, 120);
    this.persist();
    return job;
  }

  updateSweepJob(id: string, patch: Partial<SweepJob>): SweepJob | null {
    const idx = this.state.sweepJobs.findIndex((j) => j.id === id);
    if (idx === -1) return null;
    this.state.sweepJobs[idx] = { ...this.state.sweepJobs[idx], ...patch };
    this.persist();
    return this.state.sweepJobs[idx];
  }

  getSweepItems(): SweepImportedProduct[] {
    return [...this.state.sweepItems];
  }

  getSweepItemById(id: string): SweepImportedProduct | undefined {
    return this.state.sweepItems.find((item) => item.id === id);
  }

  upsertSweepItem(item: SweepImportedProduct): SweepImportedProduct {
    const idx = this.state.sweepItems.findIndex((x) => x.id === item.id);
    if (idx >= 0) {
      this.state.sweepItems[idx] = item;
    } else {
      this.state.sweepItems.unshift(item);
    }
    this.persist();
    return item;
  }

  removeSweepItem(id: string): SweepImportedProduct | null {
    const idx = this.state.sweepItems.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    const [removed] = this.state.sweepItems.splice(idx, 1);
    if (removed.publishedProductId) {
      this.removePublishedSweepProduct(removed.publishedProductId);
    }
    this.persist();
    return removed;
  }

  getSweepHistory(importedProductId?: string): SweepPriceHistoryEntry[] {
    const list = importedProductId
      ? this.state.sweepHistory.filter((h) => h.importedProductId === importedProductId)
      : this.state.sweepHistory;
    return [...list];
  }

  appendSweepHistory(entry: SweepPriceHistoryEntry): void {
    this.state.sweepHistory.unshift(entry);
    this.state.sweepHistory = this.state.sweepHistory.slice(0, 800);
    this.persist();
  }

  getSweepAlerts(): SweepMonitorAlert[] {
    return [...this.state.sweepAlerts];
  }

  addSweepAlert(alert: SweepMonitorAlert): void {
    this.state.sweepAlerts.unshift(alert);
    this.state.sweepAlerts = this.state.sweepAlerts.slice(0, 200);
    this.persist();
  }

  resolveSweepAlert(id: string): SweepMonitorAlert | null {
    const idx = this.state.sweepAlerts.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    this.state.sweepAlerts[idx] = { ...this.state.sweepAlerts[idx], resolved: true };
    this.persist();
    return this.state.sweepAlerts[idx];
  }

  upsertPublishedSweepProduct(product: InternationalImportProduct): InternationalImportProduct {
    const idx = this.state.products.findIndex((p) => p.id === product.id);
    if (idx >= 0) {
      this.state.products[idx] = product;
    } else {
      this.state.products.unshift(product);
    }

    // Ensure the supplier for a published sweep product is active/visible in the storefront catalog
    const supIdx = this.state.suppliers.findIndex((s) => s.id === product.supplierId);
    if (supIdx >= 0 && !this.state.suppliers[supIdx].isEnabled && product.isSweepImported) {
      this.state.suppliers[supIdx] = {
        ...this.state.suppliers[supIdx],
        isEnabled: true,
        status: 'active',
        lastSyncAt: product.lastVerifiedAt,
        lastSuccessAt: product.lastVerifiedAt,
        lastError: null,
      };
    }

    this.persist();
    return product;
  }

  removePublishedSweepProduct(productId: string): boolean {
    const before = this.state.products.length;
    this.state.products = this.state.products.filter((p) => p.id !== productId);
    if (this.state.products.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  setDemoCatalogEnabled(enabled: boolean): InternationalSupplier | null {
    return this.updateSupplier('sup-demo-intl', { isEnabled: enabled });
  }

  getPublicationHistory(sweepItemId?: string): PublicationHistoryEntry[] {
    const list = sweepItemId
      ? this.state.publicationHistory.filter((h) => h.sweepItemId === sweepItemId)
      : this.state.publicationHistory;
    return [...list];
  }

  appendPublicationHistory(entry: PublicationHistoryEntry): void {
    this.state.publicationHistory.unshift(entry);
    this.state.publicationHistory = this.state.publicationHistory.slice(0, 500);
    this.persist();
  }

  getSupplierStatusHistory(sweepItemId?: string): SupplierStatusHistoryEntry[] {
    const list = sweepItemId
      ? this.state.supplierStatusHistory.filter((h) => h.sweepItemId === sweepItemId)
      : this.state.supplierStatusHistory;
    return [...list];
  }

  appendSupplierStatusHistory(entry: SupplierStatusHistoryEntry): void {
    this.state.supplierStatusHistory.unshift(entry);
    this.state.supplierStatusHistory = this.state.supplierStatusHistory.slice(0, 500);
    this.persist();
  }

  getWorkerLock(lockName = 'autonomous_discovery_worker', nowMs = Date.now()): WorkerLockRecord | null {
    const cur = this.state.workerLock;
    if (!cur || cur.lockName !== lockName) return null;
    if (Date.parse(cur.expiresAt) <= nowMs) {
      this.state.workerLock = null;
      this.persist();
      return null;
    }
    return { ...cur };
  }

  acquireWorkerLock(input: {
    lockName?: string;
    lockKey?: string;
    workerId?: string;
    ownerId?: string;
    ttlMs?: number;
    runId?: string | null;
    nowMs?: number;
  }): { acquired: boolean; lock: WorkerLockRecord } {
    const lockName = input.lockName || input.lockKey || 'autonomous_discovery_worker';
    const workerId = input.workerId || input.ownerId || 'worker';
    const nowMs = input.nowMs ?? Date.now();
    const cur = this.state.workerLock;
    if (cur && cur.lockName === lockName && Date.parse(cur.expiresAt) > nowMs && cur.workerId !== workerId) {
      return { acquired: false, lock: { ...cur } };
    }
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + Math.max(30_000, input.ttlMs ?? 300_000)).toISOString();
    const nextLock: WorkerLockRecord = {
      lockName,
      workerId,
      acquiredAt: cur && cur.workerId === workerId && Date.parse(cur.expiresAt) > nowMs ? cur.acquiredAt : nowIso,
      expiresAt: expiresIso,
      runId: input.runId !== undefined ? input.runId : cur?.runId ?? null,
    };
    this.state.workerLock = nextLock;
    this.persist();
    return { acquired: true, lock: { ...nextLock } };
  }

  releaseWorkerLock(lockName = 'autonomous_discovery_worker', workerId?: string): boolean {
    const cur = this.state.workerLock;
    if (!cur || cur.lockName !== lockName) return false;
    if (workerId && cur.workerId !== workerId) return false;
    this.state.workerLock = null;
    this.persist();
    return true;
  }

  hydrateFromPostgresSnapshot(snapshot: {
    suppliers?: Array<{ externalId: string; isEnabled: boolean; status?: InternationalSupplier['status']; statusNote?: string; lastError?: string | null }>;
    demoProducts?: InternationalImportProduct[];
    sweepConfig?: SweepConfig;
    discoveryCategories?: DiscoveryCategoryConfig[];
    discoveryRuns?: DiscoveryRunRecord[];
    sweepJobs?: SweepJob[];
    sweepItems?: SweepImportedProduct[];
    sweepHistory?: SweepPriceHistoryEntry[];
    sweepAlerts?: SweepMonitorAlert[];
    publicationHistory?: PublicationHistoryEntry[];
    supplierStatusHistory?: SupplierStatusHistoryEntry[];
    workerLock?: WorkerLockRecord | null;
    countryConfigs?: InternationalCountryImportConfig[];
  }): void {
    if (snapshot.suppliers && snapshot.suppliers.length > 0) {
      const byExt = new Map(snapshot.suppliers.map((s) => [s.externalId, s]));
      this.state.suppliers = this.state.suppliers.map((sup) => {
        const pgSup = byExt.get(sup.id);
        if (!pgSup) return sup;
        return {
          ...sup,
          isEnabled: pgSup.isEnabled,
          status: pgSup.status ?? sup.status,
          statusNote: pgSup.statusNote ?? sup.statusNote,
          lastError: pgSup.lastError !== undefined ? pgSup.lastError : sup.lastError,
        };
      });
    }
    if (snapshot.demoProducts && snapshot.demoProducts.length > 0) {
      const nonDemo = this.state.products.filter((p) => !p.isDemo && p.supplierId !== 'sup-demo-intl');
      this.state.products = [...nonDemo, ...snapshot.demoProducts];
    }
    if (snapshot.sweepConfig) {
      this.state.sweepConfig = { ...this.state.sweepConfig, ...snapshot.sweepConfig };
    }
    if (snapshot.discoveryCategories && snapshot.discoveryCategories.length > 0) {
      this.state.discoveryCategories = snapshot.discoveryCategories;
    }
    if (snapshot.discoveryRuns) {
      this.state.discoveryRuns = snapshot.discoveryRuns;
    }
    if (snapshot.sweepJobs) {
      this.state.sweepJobs = snapshot.sweepJobs;
    }
    if (snapshot.sweepItems) {
      this.state.sweepItems = snapshot.sweepItems;
    }
    if (snapshot.sweepHistory) {
      this.state.sweepHistory = snapshot.sweepHistory;
    }
    if (snapshot.sweepAlerts) {
      this.state.sweepAlerts = snapshot.sweepAlerts;
    }
    if (snapshot.publicationHistory) {
      this.state.publicationHistory = snapshot.publicationHistory;
    }
    if (snapshot.supplierStatusHistory) {
      this.state.supplierStatusHistory = snapshot.supplierStatusHistory;
    }
    if (snapshot.workerLock !== undefined) {
      this.state.workerLock = snapshot.workerLock;
    }
    if (snapshot.countryConfigs && snapshot.countryConfigs.length > 0) {
      this.state.countryConfigs = snapshot.countryConfigs;
    }
  }
}

let activeImportsStore: InternationalImportsStore | null = null;

export function getInternationalImportsStore(): InternationalImportsStore {
  if (!activeImportsStore) {
    activeImportsStore = new InternationalImportsStore();
  }
  return activeImportsStore;
}

export function setInternationalImportsStoreForTest(store: InternationalImportsStore | null): void {
  activeImportsStore = store;
}
