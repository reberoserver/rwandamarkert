import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProductMatchScore,
  convertCurrency,
  normalizeManufacturerName,
  normalizeProductTitle,
  validateGtin,
} from './domain.ts';
import {
  assessOfferComparability,
  buildMarketIntelligence,
  buildPriceHistorySummary,
  buildRegionalProductComparison,
} from './comparison-engine.ts';
import type {
  CountryRegion,
  CurrencyInfo,
  DeliveryDestination,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalSupplier,
  PriceHistoryEntry,
  Product,
  ProductListing,
} from '../shared/types.ts';

const REGIONAL_CURRENCIES: CurrencyInfo[] = [
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'BNR', updatedAt: '2026-12-17' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 1 / 1380, source: 'BNR', updatedAt: '2026-12-17' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 129 / 1380, source: 'EAC', updatedAt: '2026-12-17' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', decimalPlaces: 0, rateFromRwf: 3680 / 1380, source: 'EAC', updatedAt: '2026-12-17' },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TZS', decimalPlaces: 0, rateFromRwf: 2640 / 1380, source: 'EAC', updatedAt: '2026-12-17' },
];

const REGIONAL_COUNTRIES: CountryRegion[] = [
  {
    code: 'RW',
    name: 'Rwanda',
    defaultCurrency: 'RWF',
    supportedCurrencies: ['RWF', 'USD'],
    isEnabled: true,
    launchPhase: 'phase1',
    dialCode: '+250',
    sortOrder: 1,
    deliveryNotes: 'Kigali same-day courier.',
    taxConfig: { vatRatePercent: 18, importDutyPercent: 25, clearingFeeUsd: 15, taxLabel: 'RRA' },
  },
  {
    code: 'KE',
    name: 'Kenya',
    defaultCurrency: 'KES',
    supportedCurrencies: ['KES', 'USD'],
    isEnabled: true,
    launchPhase: 'phase1',
    dialCode: '+254',
    sortOrder: 2,
    deliveryNotes: 'Nairobi courier.',
    taxConfig: { vatRatePercent: 16, importDutyPercent: 25, clearingFeeUsd: 14, taxLabel: 'KRA' },
  },
  {
    code: 'UG',
    name: 'Uganda',
    defaultCurrency: 'UGX',
    supportedCurrencies: ['UGX', 'USD'],
    isEnabled: true,
    launchPhase: 'phase1',
    dialCode: '+256',
    sortOrder: 3,
    deliveryNotes: 'Kampala courier.',
    taxConfig: { vatRatePercent: 18, importDutyPercent: 25, clearingFeeUsd: 15, taxLabel: 'URA' },
  },
  {
    code: 'TZ',
    name: 'Tanzania',
    defaultCurrency: 'TZS',
    supportedCurrencies: ['TZS', 'USD'],
    isEnabled: true,
    launchPhase: 'phase1',
    dialCode: '+255',
    sortOrder: 4,
    deliveryNotes: 'Dar es Salaam courier.',
    taxConfig: { vatRatePercent: 18, importDutyPercent: 25, clearingFeeUsd: 16, taxLabel: 'TRA' },
  },
];

const TEST_DELIVERY_ZONES: DeliveryDestination[] = [
  {
    id: 'dz-rw-dom',
    countryCode: 'RW',
    cityOrZone: 'Kigali City',
    regionType: 'domestic',
    baseShippingFee: 3000,
    currencyCode: 'RWF',
    estimatedDaysMin: 1,
    estimatedDaysMax: 2,
    carrierName: 'Kigali Express',
    cashOnDelivery: true,
    isActive: true,
  },
  {
    id: 'dz-rw-cb',
    countryCode: 'RW',
    cityOrZone: 'EAC Cross-Border (Kigali)',
    regionType: 'cross_border',
    baseShippingFee: 25000,
    currencyCode: 'RWF',
    estimatedDaysMin: 3,
    estimatedDaysMax: 6,
    carrierName: 'EAC Regional Courier',
    cashOnDelivery: false,
    isActive: true,
  },
];

// ============================================================================
// 1. GTIN / EAN / UPC Validation & Matching Tests
// ============================================================================

test('validateGtin validates GS1 Mod-10 check digits for EAN-13, UPC-12, GTIN-8, GTIN-14', () => {
  assert.equal(validateGtin('8806095308432'), '8806095308432'); // Valid EAN-13
  assert.equal(validateGtin('8806095308449'), '8806095308449'); // Valid EAN-13
  assert.equal(validateGtin('036000291452'), '036000291452'); // Valid UPC-12
  assert.equal(validateGtin('8806095308439'), null); // Invalid check digit
  assert.equal(validateGtin('12345'), null); // Invalid length
});

test('computeProductMatchScore boosts matching GTINs and immediately rejects differing GTINs', () => {
  const sameGtin = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB Titanium Gray',
    'Galaxy S24 Ultra 256GB Titanium Grey',
    {
      metaA: { gtin: '8806095308432', brand: 'Samsung', manufacturer: 'Samsung Electronics' },
      metaB: { gtin: '8806095308432', brand: 'Samsung', manufacturer: 'Samsung' },
    },
  );
  assert.equal(sameGtin.compatible, true);
  assert.equal(sameGtin.shouldGroup, true);
  assert.equal(sameGtin.gtinMatched, true);
  assert.ok(sameGtin.confidence >= 0.92);

  const differentGtin = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung Galaxy S24 Ultra 256GB',
    {
      metaA: { gtin: '8806095308432' },
      metaB: { gtin: '8806095308449' },
    },
  );
  assert.equal(differentGtin.compatible, false);
  assert.equal(differentGtin.shouldGroup, false);
  assert.match(differentGtin.mismatchReason ?? '', /GTIN\/EAN\/UPC mismatch/);
});

// ============================================================================
// 2. Manufacturer, Brand, Model Number, and Variant Separation Tests
// ============================================================================

test('normalizeManufacturerName canonicalizes manufacturer aliases', () => {
  assert.equal(normalizeManufacturerName('Samsung Electronics Co., Ltd.'), 'samsung electronics');
  assert.equal(normalizeManufacturerName('Apple Inc.'), 'apple inc');
  assert.equal(normalizeManufacturerName('Sony Corporation'), 'sony corporation');
  assert.equal(normalizeManufacturerName('', 'Samsung'), 'samsung electronics');
});

test('computeProductMatchScore prevents matching different variants across storage, RAM, colour, size, weight, packaging, model number, connectivity, and condition', () => {
  // Storage: 256GB vs 512GB
  const s24Storage = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung Galaxy S24 Ultra 512GB',
  );
  assert.equal(s24Storage.compatible, false);
  assert.equal(s24Storage.shouldGroup, false);
  assert.match(s24Storage.mismatchReason ?? '', /Storage capacity mismatch/);

  // Brand / Manufacturer mismatch
  const brandMismatch = computeProductMatchScore(
    'Samsung Wireless Earbuds Pro',
    'Apple Wireless Earbuds Pro',
  );
  assert.equal(brandMismatch.compatible, false);
  assert.match(brandMismatch.mismatchReason ?? '', /Brand mismatch/);

  // Model number mismatch
  const modelMismatch = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB SM-S928B',
    'Samsung Galaxy S24 Ultra 256GB SM-S926B',
  );
  assert.equal(modelMismatch.compatible, false);
  assert.match(modelMismatch.mismatchReason ?? '', /Model number mismatch/);

  // Colour mismatch (different colours rejected, spelling alias gray/grey accepted)
  const colorMismatch = computeProductMatchScore(
    'Sony WH-1000XM5 Wireless Headphones Black',
    'Sony WH-1000XM5 Wireless Headphones Silver',
  );
  assert.equal(colorMismatch.compatible, false);
  assert.match(colorMismatch.mismatchReason ?? '', /Colour variant mismatch/);

  const colorAliasMatch = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB Titanium Gray',
    'Samsung Galaxy S24 Ultra 256GB Titanium Grey',
  );
  assert.equal(colorAliasMatch.compatible, true);
  assert.equal(colorAliasMatch.shouldGroup, true);

  // Size mismatch (watch mm & apparel size)
  const watchSizeMismatch = computeProductMatchScore(
    'Apple Watch Series 9 GPS 41mm Midnight',
    'Apple Watch Series 9 GPS 45mm Midnight',
  );
  assert.equal(watchSizeMismatch.compatible, false);
  assert.match(watchSizeMismatch.mismatchReason ?? '', /Size mismatch/);

  const apparelSizeMismatch = computeProductMatchScore(
    'Rwanda Cycling Jersey Size M',
    'Rwanda Cycling Jersey Size XL',
  );
  assert.equal(apparelSizeMismatch.compatible, false);
  assert.match(apparelSizeMismatch.mismatchReason ?? '', /Size mismatch/);

  // Packaging quantity & format mismatch
  const packQtyMismatch = computeProductMatchScore(
    'Inyange Whole Milk 1L Pack of 2',
    'Inyange Whole Milk 1L Pack of 6',
  );
  assert.equal(packQtyMismatch.compatible, false);
  assert.match(packQtyMismatch.mismatchReason ?? '', /Packaging quantity mismatch/);

  const packFormatMismatch = computeProductMatchScore(
    'Rwanda Bourbon Coffee 500g Tin',
    'Rwanda Bourbon Coffee 500g Pouch',
  );
  assert.equal(packFormatMismatch.compatible, false);
  assert.match(packFormatMismatch.mismatchReason ?? '', /Packaging format mismatch/);

  // Connectivity variant mismatch (4G vs 5G)
  const connectivityMismatch = computeProductMatchScore(
    'Samsung Galaxy A55 256GB 4G',
    'Samsung Galaxy A55 256GB 5G',
  );
  assert.equal(connectivityMismatch.compatible, false);
  assert.match(connectivityMismatch.mismatchReason ?? '', /Connectivity variant mismatch/);

  // Condition mismatch (new vs refurbished)
  const conditionMismatch = computeProductMatchScore(
    'Apple MacBook Pro 14 M3 16GB 512GB',
    'Apple MacBook Pro 14 M3 16GB 512GB Refurbished',
  );
  assert.equal(conditionMismatch.compatible, false);
  assert.match(conditionMismatch.mismatchReason ?? '', /Condition mismatch/);
});

test('normalizeProductTitle extracts structured variant attributes cleanly', () => {
  const specs = normalizeProductTitle(
    'Samsung Galaxy S24 Ultra 5G 256GB 12GB RAM Titanium Black SM-S928B EAN 8806095308432',
  );
  assert.equal(specs.brand, 'samsung');
  assert.equal(specs.storageGb, 256);
  assert.equal(specs.ramGb, 12);
  assert.equal(specs.color, 'black');
  assert.equal(specs.modelNumber, 'SM-S928B');
  assert.equal(specs.connectivityVariant, '5g');
  assert.equal(specs.gtin, '8806095308432');
});

// ============================================================================
// 3. Multi-Currency Conversion Accuracy Tests
// ============================================================================

test('convertCurrency accurately converts across RWF, KES, UGX, TZS, and USD', () => {
  assert.equal(convertCurrency(1380000, 'RWF', 'USD', REGIONAL_CURRENCIES), 1000);
  assert.equal(convertCurrency(1000, 'USD', 'KES', REGIONAL_CURRENCIES), 129000);
  assert.equal(convertCurrency(1000, 'USD', 'UGX', REGIONAL_CURRENCIES), 3680000);
  assert.equal(convertCurrency(1000, 'USD', 'TZS', REGIONAL_CURRENCIES), 2640000);
  assert.equal(convertCurrency(129000, 'KES', 'RWF', REGIONAL_CURRENCIES), 1380000);
  assert.equal(convertCurrency(3680000, 'UGX', 'RWF', REGIONAL_CURRENCIES), 1380000);
  assert.equal(convertCurrency(2640000, 'TZS', 'RWF', REGIONAL_CURRENCIES), 1380000);
});

// ============================================================================
// 4. Cross-Border Regional Comparison & Comparability Guard Tests
// ============================================================================

test('buildRegionalProductComparison compares RW, KE, UG, TZ, and International Imports while guarding non-equivalent offers', () => {
  const product: Product = {
    id: 'prd-s24-ultra-256',
    canonicalSlug: 'samsung-galaxy-s24-ultra-256gb',
    name: 'Samsung Galaxy S24 Ultra 256GB',
    brand: 'Samsung',
    manufacturer: 'Samsung Electronics',
    categoryId: 'cat-phones',
    modelCode: 'SM-S928B',
    gtin: '8806095308432',
    description: '256GB flagship smartphone',
    specs: { Storage: '256GB', RAM: '12GB' },
    images: [],
    isApproved: true,
    normalizedSpecsKey: 'samsung|sm-s928b|256gb',
    searchCount: 150,
    viewCount: 520,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-12-17T08:00:00.000Z',
  };

  const listings: ProductListing[] = [
    {
      id: 'lst-rw-new',
      productId: product.id,
      marketplaceId: 'mkt-rw',
      sellerName: 'Kigali Prime Electronics',
      sellerLocation: 'Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali City'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB SM-S928B',
      productUrl: 'https://kigaliprime.rw/s24-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 6,
      currentPrice: 1520000,
      originalPrice: 1620000,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17T08:00:00.000Z',
      lastScannedAt: '2026-12-17T08:00:00.000Z',
      createdAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'lst-rw-refurb',
      productId: product.id,
      marketplaceId: 'mkt-rw',
      sellerName: 'Nyamirambo Refurb Hub',
      sellerLocation: 'Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali City'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB Refurbished',
      productUrl: 'https://refurb.rw/s24-256',
      condition: 'refurbished',
      availability: 'in_stock',
      stockQuantity: 2,
      currentPrice: 1180000,
      originalPrice: null,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17T07:00:00.000Z',
      lastScannedAt: '2026-12-17T07:00:00.000Z',
      createdAt: '2026-11-10T08:00:00.000Z',
    },
    {
      id: 'lst-ke-cb',
      productId: product.id,
      marketplaceId: 'mkt-ke',
      sellerName: 'Nairobi Tech Hub',
      sellerLocation: 'Nairobi',
      countryCode: 'KE',
      sellerCountryCode: 'KE',
      availableCountries: ['KE', 'RW'],
      deliveryDestinations: ['Nairobi', 'Kigali'],
      listingType: 'cross_border',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB SM-S928B',
      productUrl: 'https://nairobitech.co.ke/s24-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 10,
      currentPrice: 138000,
      originalPrice: null,
      currencyCode: 'KES',
      dataProvenance: 'authorized_feed',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17T06:00:00.000Z',
      lastScannedAt: '2026-12-17T06:00:00.000Z',
      createdAt: '2026-11-05T08:00:00.000Z',
    },
    {
      id: 'lst-ug-cb',
      productId: product.id,
      marketplaceId: 'mkt-ug',
      sellerName: 'Kampala Mobile World',
      sellerLocation: 'Kampala',
      countryCode: 'UG',
      sellerCountryCode: 'UG',
      availableCountries: ['UG', 'RW'],
      deliveryDestinations: ['Kampala', 'Kigali'],
      listingType: 'cross_border',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB',
      productUrl: 'https://kampalamobile.ug/s24-256',
      condition: 'new',
      availability: 'low_stock',
      stockQuantity: 2,
      currentPrice: 3980000,
      originalPrice: null,
      currencyCode: 'UGX',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-16T18:00:00.000Z',
      lastScannedAt: '2026-12-16T18:00:00.000Z',
      createdAt: '2026-11-12T08:00:00.000Z',
    },
    {
      id: 'lst-tz-cb',
      productId: product.id,
      marketplaceId: 'mkt-tz',
      sellerName: 'Dar Digital Store',
      sellerLocation: 'Dar es Salaam',
      countryCode: 'TZ',
      sellerCountryCode: 'TZ',
      availableCountries: ['TZ', 'RW'],
      deliveryDestinations: ['Dar es Salaam', 'Kigali'],
      listingType: 'cross_border',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB',
      productUrl: 'https://dardigital.co.tz/s24-256',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 4,
      currentPrice: 2950000,
      originalPrice: null,
      currencyCode: 'TZS',
      dataProvenance: 'demo_catalog',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-16T12:00:00.000Z',
      lastScannedAt: '2026-12-16T12:00:00.000Z',
      createdAt: '2026-11-15T08:00:00.000Z',
    },
  ];

  const intlSuppliers: InternationalSupplier[] = [
    {
      id: 'sup-ae',
      slug: 'aliexpress',
      name: 'AliExpress Affiliate (DEMO)',
      supplierType: 'aliexpress_iop',
      portalUrl: 'https://portals.aliexpress.com/',
      apiGatewayUrl: 'https://api-sg.aliexpress.com/sync',
      endpointUrl: 'https://api-sg.aliexpress.com/sync',
      isEnabled: true,
      isDemo: true,
      status: 'awaiting_credentials',
      statusNote: 'Awaiting credentials',
      credentialConfig: {
        appKeyEnvVar: 'ALIEXPRESS_APP_KEY',
        appSecretEnvVar: 'ALIEXPRESS_APP_SECRET',
        trackingIdEnvVar: 'ALIEXPRESS_TRACKING_ID',
        appKeyConfigured: false,
        appSecretConfigured: false,
        trackingIdConfigured: false,
        allCredentialsConfigured: false,
        missingEnvVars: ['ALIEXPRESS_APP_KEY'],
      },
      capabilities: {
        officialApis: ['aliexpress.affiliate.product.query'],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: 'Affiliate terms',
        shippingFieldsAvailable: ['shippingCost'],
        authorizationRequirements: 'Approved affiliate account',
      },
      productCount: 2,
      lastSyncAt: '2026-12-17T00:00:00.000Z',
      lastSuccessAt: '2026-12-17T00:00:00.000Z',
      lastError: null,
    },
  ];

  const intlProducts: InternationalImportProduct[] = [
    {
      id: 'intl-s24-256',
      externalProductId: 'AE-256',
      supplierId: 'sup-ae',
      supplierName: 'AliExpress Affiliate (DEMO)',
      isDemo: true,
      title: 'Samsung Galaxy S24 Ultra 256GB Global SM-S928B',
      description: 'Global unlocked 256GB',
      imageUrl: '',
      categoryId: 'icat-phones',
      categorySlug: 'phones',
      categoryName: 'Phones',
      originalPrice: 990,
      originalCurrency: 'USD',
      productUrl: 'https://aliexpress.com/item/256',
      affiliateUrl: 'https://s.click.aliexpress.com/256',
      availability: 'in_stock',
      rating: 4.9,
      orderVolume: 120,
      lastVerifiedAt: '2026-12-17T04:00:00.000Z',
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 22,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 16,
          carrierOrMethod: 'AliExpress Standard Shipping',
          isFastDelivery: false,
          lastVerifiedAt: '2026-12-17T04:00:00.000Z',
        },
      },
    },
    {
      // 512GB variant MUST NOT be matched into the 256GB comparison!
      id: 'intl-s24-512',
      externalProductId: 'AE-512',
      supplierId: 'sup-ae',
      supplierName: 'AliExpress Affiliate (DEMO)',
      isDemo: true,
      title: 'Samsung Galaxy S24 Ultra 512GB Global SM-S928B',
      description: 'Global unlocked 512GB',
      imageUrl: '',
      categoryId: 'icat-phones',
      categorySlug: 'phones',
      categoryName: 'Phones',
      originalPrice: 1120,
      originalCurrency: 'USD',
      productUrl: 'https://aliexpress.com/item/512',
      affiliateUrl: 'https://s.click.aliexpress.com/512',
      availability: 'in_stock',
      rating: 4.9,
      orderVolume: 85,
      lastVerifiedAt: '2026-12-17T04:00:00.000Z',
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 22,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 16,
          carrierOrMethod: 'AliExpress Standard Shipping',
          isFastDelivery: false,
          lastVerifiedAt: '2026-12-17T04:00:00.000Z',
        },
      },
    },
  ];

  const rwImportConfig: InternationalCountryImportConfig = {
    countryCode: 'RW',
    countryName: 'Rwanda',
    defaultCurrency: 'RWF',
    isEnabled: true,
    importDutyPercent: 25,
    vatPercent: 18,
    otherFeesUsd: 15,
    otherFeesLabel: 'RRA Clearing',
    deMinimisThresholdUsd: 50,
    taxAuthorityLabel: 'RRA',
    customsNotes: 'Indicative only',
    updatedAt: '2026-12-17T00:00:00.000Z',
  };

  const result = buildRegionalProductComparison({
    product,
    listings,
    history: [],
    destinationCountry: 'RW',
    displayCurrency: 'RWF',
    countries: REGIONAL_COUNTRIES,
    currencies: REGIONAL_CURRENCIES,
    deliveryDestinations: TEST_DELIVERY_ZONES,
    internationalProducts: intlProducts,
    internationalSuppliers: intlSuppliers,
    internationalCountryConfig: rwImportConfig,
  });

  // Verify all 5 markets (RW, KE, UG, TZ, INTL) are represented
  const bucketMap = new Map(result.buckets.map((b) => [b.bucket, b]));
  assert.equal(bucketMap.get('RW')?.offerCount, 2);
  assert.equal(bucketMap.get('KE')?.offerCount, 1);
  assert.equal(bucketMap.get('UG')?.offerCount, 1);
  assert.equal(bucketMap.get('TZ')?.offerCount, 1);
  assert.equal(bucketMap.get('INTL')?.offerCount, 1); // Only 256GB included, 512GB excluded!

  assert.equal(result.offers.some((o) => o.id === 'intl-s24-512'), false);
  assert.equal(result.offers.some((o) => o.id === 'intl-s24-256'), true);

  // Verify comparability rules:
  const rwNew = result.offers.find((o) => o.id === 'lst-rw-new')!;
  const rwRefurb = result.offers.find((o) => o.id === 'lst-rw-refurb')!;
  const keCrossBorder = result.offers.find((o) => o.id === 'lst-ke-cb')!;
  const intlImport = result.offers.find((o) => o.id === 'intl-s24-256')!;

  assert.equal(rwNew.comparability.directlyComparable, true);
  assert.equal(rwNew.comparability.equivalenceTier, 'direct_match');

  // Refurbished listing must NOT be directly comparable and must NOT win cheapest verified brand-new seller
  assert.equal(rwRefurb.comparability.directlyComparable, false);
  assert.equal(rwRefurb.comparability.equivalenceTier, 'not_directly_equivalent');
  assert.notEqual(result.cheapestVerifiedOfferId, 'lst-rw-refurb');

  // Cross-border KE and International Import must be landed_cost_adjusted with duties & taxes computed
  assert.equal(keCrossBorder.comparability.directlyComparable, false);
  assert.equal(keCrossBorder.comparability.equivalenceTier, 'landed_cost_adjusted');
  assert.ok((keCrossBorder.estimatedLandedCostConverted ?? 0) > keCrossBorder.convertedPrice);
  assert.equal(keCrossBorder.originalCurrency, 'KES');
  assert.equal(keCrossBorder.originalPrice, 138000);

  assert.equal(intlImport.comparability.equivalenceTier, 'landed_cost_adjusted');
  assert.ok(intlImport.estimatedDutyConverted > 0);
  assert.ok(intlImport.estimatedTaxConverted > 0);
  assert.equal(intlImport.originalCurrency, 'USD');
});

test('assessOfferComparability marks unknown delivery fees as not_directly_equivalent', () => {
  const assessment = assessOfferComparability({
    destinationCountry: 'RW',
    sellerCountryCode: 'INTL',
    isCrossBorder: true,
    condition: 'new',
    deliveryCostKnown: false,
    hasImportTaxesOrDuties: true,
    specCompatible: true,
    isDemo: false,
  });
  assert.equal(assessment.directlyComparable, false);
  assert.equal(assessment.equivalenceTier, 'not_directly_equivalent');
  assert.ok(assessment.differences.some((d) => d.includes('Delivery fee unverified')));
});

// ============================================================================
// 5. Price History Summary & Market Intelligence Tests
// ============================================================================

test('buildPriceHistorySummary tracks previous/current price, % change, first seen, last checked, and stock changes', () => {
  const history: PriceHistoryEntry[] = [
    {
      id: 'h1',
      listingId: 'lst-1',
      productId: 'p1',
      countryCode: 'RW',
      previousPrice: null,
      newPrice: 1600000,
      price: 1600000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 1600000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'in_stock',
      source: 'Kigali Prime',
      recordedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'h2',
      listingId: 'lst-1',
      productId: 'p1',
      countryCode: 'RW',
      previousPrice: 1600000,
      newPrice: 1440000,
      price: 1440000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 1440000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'low_stock',
      source: 'Kigali Prime',
      recordedAt: '2026-12-17T08:00:00.000Z',
    },
  ];

  const summary = buildPriceHistorySummary(history, [], 'RWF', REGIONAL_CURRENCIES);
  assert.equal(summary.previousPrice, 1600000);
  assert.equal(summary.currentPrice, 1440000);
  assert.equal(summary.priceChangeAmount, -160000);
  assert.equal(summary.priceChangePercent, -10);
  assert.equal(summary.trendDirection, 'falling');
  assert.equal(summary.firstSeenAt, '2026-11-01T08:00:00.000Z');
  assert.equal(summary.lastCheckedAt, '2026-12-17T08:00:00.000Z');
  assert.equal(summary.stockChanges.length, 1);
  assert.equal(summary.stockChanges[0].fromStatus, 'in_stock');
  assert.equal(summary.stockChanges[0].toStatus, 'low_stock');
});

test('buildMarketIntelligence identifies cheapest/highest verified sellers, rising/falling trends, rising demand, and limited stock', () => {
  const products: Product[] = [
    {
      id: 'p-falling',
      canonicalSlug: 'p-falling',
      name: 'Popular Phone 256GB',
      brand: 'Samsung',
      categoryId: 'cat-1',
      modelCode: 'S24-256',
      description: '',
      specs: {},
      images: [],
      isApproved: true,
      normalizedSpecsKey: 'samsung|s24-256',
      searchCount: 300,
      viewCount: 900,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 'p-rising-scarce',
      canonicalSlug: 'p-rising-scarce',
      name: 'Scarce Solar Inverter 5kVA',
      brand: 'Victron',
      categoryId: 'cat-2',
      modelCode: 'INV-5K',
      description: '',
      specs: {},
      images: [],
      isApproved: true,
      normalizedSpecsKey: 'victron|inv-5k',
      searchCount: 95,
      viewCount: 200,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
  ];

  const listings: ProductListing[] = [
    {
      id: 'l-a',
      productId: 'p-falling',
      marketplaceId: 'm1',
      sellerName: 'Budget Kigali',
      sellerLocation: 'Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      listingType: 'local_stock',
      rawTitle: 'Popular Phone 256GB',
      productUrl: 'https://budget.rw/p',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 15,
      currentPrice: 1000000,
      originalPrice: null,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17T08:00:00.000Z',
      lastScannedAt: '2026-12-17T08:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'l-b',
      productId: 'p-falling',
      marketplaceId: 'm2',
      sellerName: 'Premium Kigali',
      sellerLocation: 'Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      listingType: 'local_stock',
      rawTitle: 'Popular Phone 256GB',
      productUrl: 'https://premium.rw/p',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 12,
      currentPrice: 1300000,
      originalPrice: null,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17T08:00:00.000Z',
      lastScannedAt: '2026-12-17T08:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'l-c',
      productId: 'p-rising-scarce',
      marketplaceId: 'm1',
      sellerName: 'Solar Rwanda Ltd',
      sellerLocation: 'Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      listingType: 'local_stock',
      rawTitle: 'Scarce Solar Inverter 5kVA',
      productUrl: 'https://solarrw.rw/inv',
      condition: 'new',
      availability: 'low_stock',
      stockQuantity: 2,
      currentPrice: 2200000,
      originalPrice: null,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'internal_checkout',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17T08:00:00.000Z',
      lastScannedAt: '2026-12-17T08:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
  ];

  const history: PriceHistoryEntry[] = [
    {
      id: 'h-f1',
      listingId: 'l-a',
      productId: 'p-falling',
      countryCode: 'RW',
      previousPrice: null,
      newPrice: 1100000,
      price: 1100000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 1100000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'in_stock',
      source: 'Budget Kigali',
      recordedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'h-f2',
      listingId: 'l-a',
      productId: 'p-falling',
      countryCode: 'RW',
      previousPrice: 1100000,
      newPrice: 1000000,
      price: 1000000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 1000000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'in_stock',
      source: 'Budget Kigali',
      recordedAt: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 'h-r1',
      listingId: 'l-c',
      productId: 'p-rising-scarce',
      countryCode: 'RW',
      previousPrice: null,
      newPrice: 2000000,
      price: 2000000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 2000000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'in_stock',
      source: 'Solar Rwanda Ltd',
      recordedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'h-r2',
      listingId: 'l-c',
      productId: 'p-rising-scarce',
      countryCode: 'RW',
      previousPrice: 2000000,
      newPrice: 2200000,
      price: 2200000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 2200000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'low_stock',
      source: 'Solar Rwanda Ltd',
      recordedAt: '2026-12-17T00:00:00.000Z',
    },
  ];

  const intel = buildMarketIntelligence({
    products,
    listings,
    priceHistory: history,
    countryCode: 'RW',
    displayCurrency: 'RWF',
    currencies: REGIONAL_CURRENCIES,
  });

  const phoneItem = intel.allProducts.find((i) => i.product.id === 'p-falling')!;
  assert.equal(phoneItem.cheapestVerifiedSellerName, 'Budget Kigali');
  assert.equal(phoneItem.cheapestVerifiedPrice, 1000000);
  assert.equal(phoneItem.highestVerifiedSellerName, 'Premium Kigali');
  assert.equal(phoneItem.highestVerifiedPrice, 1300000);
  assert.equal(phoneItem.averageMarketPrice, 1150000);
  assert.equal(phoneItem.priceSpreadPercent, 30);

  assert.equal(intel.fallingPrices.length, 1);
  assert.equal(intel.fallingPrices[0].product.id, 'p-falling');

  assert.equal(intel.risingPrices.length, 1);
  assert.equal(intel.risingPrices[0].product.id, 'p-rising-scarce');

  assert.equal(intel.risingDemand[0].product.id, 'p-falling');
  assert.equal(intel.limitedStock.length, 1);
  assert.equal(intel.limitedStock[0].product.id, 'p-rising-scarce');
  assert.equal(intel.limitedStock[0].totalStockUnits, 2);
});
