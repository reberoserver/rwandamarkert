import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type {
  BusinessReportKey,
  Category,
  CountryRegion,
  CurrencyInfo,
  InternationalCountryImportConfig,
  InternationalImportProduct,
  InternationalSupplier,
  PriceHistoryEntry,
  Product,
  ProductListing,
  SearchRecord,
  Vendor,
} from '../shared/types.ts';
import {
  buildBusinessReports,
  buildIntelligenceDashboard,
  classifyDataQuality,
  exportBusinessReportCsv,
  sanitizeCsvCell,
  type IntelligenceSourceData,
} from './intelligence-engine.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';

const NOW_ISO = '2026-10-15T12:00:00.000Z';

function buildFixtureSourceData(): IntelligenceSourceData {
  const currencies: CurrencyInfo[] = [
    { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'test', updatedAt: NOW_ISO },
    { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 0.094, source: 'test', updatedAt: NOW_ISO },
    { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 0.000725, source: 'test', updatedAt: NOW_ISO },
  ];

  const countries: CountryRegion[] = [
    {
      code: 'RW',
      name: 'Rwanda',
      defaultCurrency: 'RWF',
      supportedCurrencies: ['RWF', 'USD'],
      dialCode: '+250',
      isEnabled: true,
      launchPhase: 'live',
      sortOrder: 1,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 10,
        taxLabel: 'RRA VAT & Duty',
      },
      deliveryNotes: 'Kigali express',
    },
    {
      code: 'KE',
      name: 'Kenya',
      defaultCurrency: 'KES',
      supportedCurrencies: ['KES', 'USD'],
      dialCode: '+254',
      isEnabled: true,
      launchPhase: 'live',
      sortOrder: 2,
      taxConfig: {
        vatRatePercent: 16,
        importDutyPercent: 25,
        clearingFeeUsd: 12,
        taxLabel: 'KRA VAT & Duty',
      },
      deliveryNotes: 'Nairobi corridor',
    },
  ];

  const categories: Category[] = [
    { id: 'cat-phones', name: 'Smartphones', slug: 'smartphones', sortOrder: 1 },
    { id: 'cat-power', name: 'Solar & Power', slug: 'solar-power', sortOrder: 2 },
  ];

  const vendors: Vendor[] = [
    {
      id: 'vnd-1',
      ownerUserId: 'usr-v1',
      businessName: 'Kigali Tech Direct',
      registrationNumber: 'RW-REG-1001',
      contactEmail: 'sales@kigalitech.rw',
      contactPhone: '+250788000001',
      countryCode: 'RW',
      defaultCurrency: 'RWF',
      supportedCountries: ['RW'],
      crossBorderEnabled: false,
      city: 'Kigali',
      verificationStatus: 'verified',
      subscriptionPlanId: 'plan-pro',
      internalCheckoutEnabled: true,
      createdAt: '2026-09-01T00:00:00.000Z',
    },
    {
      id: 'vnd-2',
      ownerUserId: 'usr-v2',
      businessName: 'Nairobi Hub Store',
      registrationNumber: 'KE-REG-2002',
      contactEmail: 'sales@nairobihub.ke',
      contactPhone: '+254700000002',
      countryCode: 'KE',
      defaultCurrency: 'KES',
      supportedCountries: ['KE'],
      crossBorderEnabled: false,
      city: 'Nairobi',
      verificationStatus: 'verified',
      subscriptionPlanId: 'plan-pro',
      internalCheckoutEnabled: true,
      createdAt: '2026-09-01T00:00:00.000Z',
    },
  ];

  const products: Product[] = [
    {
      id: 'prod-phone',
      canonicalSlug: 'samsung-galaxy-s24-ultra-256gb',
      name: 'Galaxy S24 Ultra 256GB',
      brand: 'Samsung',
      modelCode: 'S928B-256',
      normalizedSpecsKey: 'samsung|s928b|256gb',
      categoryId: 'cat-phones',
      description: 'Flagship smartphone',
      images: ['/phone.jpg'],
      specs: { storage: '256GB' },
      searchCount: 180,
      viewCount: 410,
      isApproved: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: NOW_ISO,
    },
    {
      id: 'prod-solar',
      canonicalSlug: 'ecopower-solar-inverter-3kva',
      name: '=SUM(1+1) Solar Inverter 3kVA',
      brand: 'EcoPower',
      modelCode: 'INV-3KVA',
      normalizedSpecsKey: 'ecopower|3kva',
      categoryId: 'cat-power',
      description: 'Hybrid solar inverter',
      images: ['/solar.jpg'],
      specs: { capacity: '3kVA' },
      searchCount: 95,
      viewCount: 205,
      isApproved: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: NOW_ISO,
    },
    {
      id: 'prod-stale',
      canonicalSlug: 'netold-legacy-router-x1',
      name: 'Legacy Router X1',
      brand: 'NetOld',
      modelCode: 'RX1',
      normalizedSpecsKey: 'netold|rx1',
      categoryId: 'cat-phones',
      description: 'Old router SKU with single stale snapshot',
      images: ['/router.jpg'],
      specs: { speed: '300Mbps' },
      searchCount: 12,
      viewCount: 22,
      isApproved: true,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-09-25T10:00:00.000Z',
    },
  ];

  const listings: ProductListing[] = [
    {
      id: 'lst-rw-1',
      productId: 'prod-phone',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor',
      storeId: 'str-1',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      sellerName: 'Kigali Tech Direct',
      sellerLocation: 'Kigali, RW',
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB',
      condition: 'new',
      currentPrice: 1200000,
      originalPrice: 1350000,
      currencyCode: 'RWF',
      availability: 'in_stock',
      stockQuantity: 15,
      productUrl: 'https://kigalitech.rw/s24',
      purchaseChannel: 'internal_checkout',
      dataProvenance: 'verified_vendor',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: '2026-10-15T10:00:00.000Z',
      lastVerifiedAt: '2026-10-15T10:00:00.000Z',
      createdAt: '2026-09-10T00:00:00.000Z',
      clickCount: 44,
      searchAppearances: 220,
    },
    {
      id: 'lst-rw-2',
      productId: 'prod-phone',
      marketplaceId: 'mkt-demo-rw',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      sellerName: 'Rwanda Gadgets Hub',
      sellerLocation: 'Kigali, RW',
      listingType: 'local_stock',
      rawTitle: 'Galaxy S24 Ultra 256GB Black',
      condition: 'new',
      currentPrice: 1320000,
      originalPrice: null,
      currencyCode: 'RWF',
      availability: 'in_stock',
      stockQuantity: 4,
      productUrl: 'https://example.rw/s24',
      purchaseChannel: 'external_seller',
      dataProvenance: 'demo_catalog',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: '2026-10-14T10:00:00.000Z',
      lastVerifiedAt: '2026-10-14T10:00:00.000Z',
      createdAt: '2026-09-12T00:00:00.000Z',
      clickCount: 18,
      searchAppearances: 140,
    },
    {
      id: 'lst-ke-1',
      productId: 'prod-phone',
      sellerId: 'vnd-2',
      marketplaceId: 'mkt-vendor',
      storeId: 'str-2',
      countryCode: 'KE',
      sellerCountryCode: 'KE',
      availableCountries: ['KE'],
      deliveryDestinations: ['Nairobi'],
      sellerName: 'Nairobi Hub Store',
      sellerLocation: 'Nairobi, KE',
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB',
      condition: 'new',
      currentPrice: 141000, // 141,000 KES / 0.094 = 1,500,000 RWF
      originalPrice: null,
      currencyCode: 'KES',
      availability: 'in_stock',
      stockQuantity: 9,
      productUrl: 'https://nairobihub.ke/s24',
      purchaseChannel: 'internal_checkout',
      dataProvenance: 'verified_vendor',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: '2026-10-15T09:00:00.000Z',
      lastVerifiedAt: '2026-10-15T09:00:00.000Z',
      createdAt: '2026-09-15T00:00:00.000Z',
      clickCount: 29,
      searchAppearances: 180,
    },
    {
      id: 'lst-solar-rw',
      productId: 'prod-solar',
      sellerId: 'vnd-1',
      marketplaceId: 'mkt-vendor',
      storeId: 'str-1',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      sellerName: 'Kigali Tech Direct',
      sellerLocation: 'Kigali, RW',
      listingType: 'local_stock',
      rawTitle: 'EcoPower Solar Inverter 3kVA',
      condition: 'new',
      currentPrice: 680000,
      originalPrice: null,
      currencyCode: 'RWF',
      availability: 'low_stock',
      stockQuantity: 2,
      productUrl: 'https://kigalitech.rw/inverter',
      purchaseChannel: 'internal_checkout',
      dataProvenance: 'verified_vendor',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: '2026-10-15T08:00:00.000Z',
      lastVerifiedAt: '2026-10-15T08:00:00.000Z',
      createdAt: '2026-09-20T00:00:00.000Z',
      clickCount: 25,
      searchAppearances: 95,
    },
    {
      id: 'lst-stale-rw',
      productId: 'prod-stale',
      marketplaceId: 'mkt-feed-rw',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali'],
      sellerName: 'Old Stock Merchant',
      sellerLocation: 'Kigali, RW',
      listingType: 'authorized_feed',
      rawTitle: 'Legacy Router X1',
      condition: 'new',
      currentPrice: 95000,
      originalPrice: null,
      currencyCode: 'RWF',
      availability: 'out_of_stock',
      stockQuantity: 0,
      productUrl: 'https://example.rw/router',
      purchaseChannel: 'external_seller',
      dataProvenance: 'verified_vendor',
      isSponsored: false,
      isApproved: true,
      lastScannedAt: '2026-09-25T10:00:00.000Z',
      lastVerifiedAt: '2026-09-25T10:00:00.000Z',
      createdAt: '2026-08-15T00:00:00.000Z',
      clickCount: 3,
      searchAppearances: 20,
    },
  ];

  const priceHistory: PriceHistoryEntry[] = [
    // Falling price on Galaxy S24 Ultra RW verified listing (1,350,000 -> 1,200,000)
    {
      id: 'ph-1',
      listingId: 'lst-rw-1',
      productId: 'prod-phone',
      countryCode: 'RW',
      previousPrice: null,
      newPrice: 1350000,
      price: 1350000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 1350000,
      availabilityBefore: null,
      availabilityAfter: 'in_stock',
      source: 'vendor_portal',
      recordedAt: '2026-10-08T10:00:00.000Z',
    },
    {
      id: 'ph-2',
      listingId: 'lst-rw-1',
      productId: 'prod-phone',
      countryCode: 'RW',
      previousPrice: 1350000,
      newPrice: 1200000,
      price: 1200000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 1200000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'in_stock',
      source: 'vendor_portal',
      recordedAt: '2026-10-15T10:00:00.000Z',
    },
    // Rising price on Solar Inverter RW (580,000 -> 680,000) + stock transition to low_stock
    {
      id: 'ph-3',
      listingId: 'lst-solar-rw',
      productId: 'prod-solar',
      countryCode: 'RW',
      previousPrice: null,
      newPrice: 580000,
      price: 580000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 580000,
      availabilityBefore: null,
      availabilityAfter: 'in_stock',
      source: 'vendor_portal',
      recordedAt: '2026-10-09T08:00:00.000Z',
    },
    {
      id: 'ph-4',
      listingId: 'lst-solar-rw',
      productId: 'prod-solar',
      countryCode: 'RW',
      previousPrice: 580000,
      newPrice: 680000,
      price: 680000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 680000,
      availabilityBefore: 'in_stock',
      availabilityAfter: 'low_stock',
      source: 'vendor_portal',
      recordedAt: '2026-10-15T08:00:00.000Z',
    },
    // Single snapshot on Legacy Router X1 (insufficient for trend calculation)
    {
      id: 'ph-5',
      listingId: 'lst-stale-rw',
      productId: 'prod-stale',
      countryCode: 'RW',
      previousPrice: null,
      newPrice: 95000,
      price: 95000,
      originalCurrency: 'RWF',
      currencyCode: 'RWF',
      normalizedCurrency: 'RWF',
      normalizedRwf: 95000,
      availabilityBefore: null,
      availabilityAfter: 'out_of_stock',
      source: 'scanner',
      recordedAt: '2026-09-25T10:00:00.000Z',
    },
  ];

  const searches: SearchRecord[] = [
    { id: 'sr-1', queryText: 'Samsung Galaxy S24', countryCode: 'RW', resultsCount: 2, searchedAt: '2026-10-14T12:00:00.000Z' },
    { id: 'sr-2', queryText: 'Solar Inverter', countryCode: 'RW', resultsCount: 1, searchedAt: '2026-10-15T09:00:00.000Z' },
    { id: 'sr-3', queryText: 'Samsung Galaxy', countryCode: 'KE', resultsCount: 1, searchedAt: '2026-10-15T10:30:00.000Z' },
    { id: 'sr-4', queryText: 'Starlink Mini Kit', countryCode: 'RW', resultsCount: 0, searchedAt: '2026-10-15T11:00:00.000Z' },
  ];

  const internationalSuppliers: InternationalSupplier[] = [
    {
      id: 'sup-ae-1',
      slug: 'aliexpress-demo',
      name: 'AliExpress Global Affiliate (Demo)',
      supplierType: 'demo_reference',
      portalUrl: 'https://portals.aliexpress.com',
      apiGatewayUrl: 'https://api-sg.aliexpress.com/sync',
      endpointUrl: 'https://api-sg.aliexpress.com/sync',
      isEnabled: true,
      isDemo: true,
      status: 'active',
      statusNote: 'Demo supplier',
      credentialConfig: {
        appKeyEnvVar: 'ALIEXPRESS_APP_KEY',
        appSecretEnvVar: 'ALIEXPRESS_APP_SECRET',
        trackingIdEnvVar: 'ALIEXPRESS_TRACKING_ID',
        appKeyConfigured: false,
        appSecretConfigured: false,
        trackingIdConfigured: false,
        allCredentialsConfigured: false,
        missingEnvVars: [],
      },
      capabilities: {
        officialApis: ['aliexpress.affiliate.product.query'],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: 'Official API URLs only',
        shippingFieldsAvailable: ['freight'],
        authorizationRequirements: 'Open platform key',
      },
      productCount: 1,
      lastSyncAt: NOW_ISO,
      lastSuccessAt: NOW_ISO,
      lastError: null,
    },
  ];

  const internationalCountryConfigs: InternationalCountryImportConfig[] = [
    {
      countryCode: 'RW',
      countryName: 'Rwanda',
      defaultCurrency: 'RWF',
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 10,
      otherFeesLabel: 'RRA Clearing & Inspection',
      deMinimisThresholdUsd: 100,
      taxAuthorityLabel: 'Rwanda Revenue Authority (RRA)',
      customsNotes: 'Indicative duty/VAT',
      updatedAt: NOW_ISO,
    },
  ];

  const internationalProducts: InternationalImportProduct[] = [
    {
      id: 'intl-1',
      externalProductId: '10050099',
      supplierId: 'sup-ae-1',
      supplierName: 'AliExpress Global Affiliate (Demo)',
      isDemo: true,
      title: 'Solar Inverter 3kVA Pure Sine',
      description: 'Imported hybrid inverter',
      imageUrl: '/intl-solar.jpg',
      categoryId: 'cat-power',
      categorySlug: 'solar-power',
      categoryName: 'Solar & Power',
      originalPrice: 240,
      originalCurrency: 'USD',
      productUrl: 'https://www.aliexpress.com/item/10050099.html',
      affiliateUrl: 'https://s.click.aliexpress.com/e/_demo99',
      availability: 'in_stock',
      rating: 4.8,
      orderVolume: 640,
      lastVerifiedAt: NOW_ISO,
      shippingOptions: {
        RW: {
          destinationCountry: 'RW',
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 25,
          shippingCurrency: 'USD',
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: 'AliExpress Air Cargo',
          isFastDelivery: false,
          lastVerifiedAt: NOW_ISO,
        },
      },
    },
  ];

  return {
    products,
    listings,
    priceHistory,
    categories,
    countries,
    currencies,
    searches,
    vendors,
    internationalProducts,
    internationalSuppliers,
    internationalCountryConfigs,
  };
}

test('classifyDataQuality accurately distinguishes verified, estimated, stale, and insufficient_data', () => {
  const nowMs = Date.parse(NOW_ISO);

  const verified = classifyDataQuality({
    verifiedCount: 2,
    estimatedCount: 0,
    totalObservations: 2,
    lastObservedAt: '2026-10-15T10:00:00.000Z',
    nowMs,
  });
  assert.equal(verified.status, 'verified');

  const estimated = classifyDataQuality({
    verifiedCount: 1,
    estimatedCount: 1,
    totalObservations: 2,
    lastObservedAt: '2026-10-15T10:00:00.000Z',
    nowMs,
  });
  assert.equal(estimated.status, 'estimated');

  const stale = classifyDataQuality({
    verifiedCount: 2,
    estimatedCount: 0,
    totalObservations: 2,
    lastObservedAt: '2026-09-25T10:00:00.000Z',
    staleAfterDays: 7,
    nowMs,
  });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.isStale, true);

  const insufficient = classifyDataQuality({
    verifiedCount: 0,
    estimatedCount: 0,
    totalObservations: 1,
    minRequiredObservations: 2,
    lastObservedAt: '2026-10-15T10:00:00.000Z',
    nowMs,
  });
  assert.equal(insufficient.status, 'insufficient_data');
});

test('buildIntelligenceDashboard generates all 10 pillars honestly without inventing missing trends', () => {
  const data = buildFixtureSourceData();
  const dashboard = buildIntelligenceDashboard(data, {
    countryCode: 'ALL',
    displayCurrency: 'RWF',
    nowIso: NOW_ISO,
    staleAfterDays: 7,
  });

  // Summary counts & stale detection
  assert.equal(dashboard.summary.trackedProducts, 3);
  assert.equal(dashboard.summary.activeListings, 5);
  assert.equal(dashboard.summary.staleListings, 1);

  // 1. Popular products by country
  assert.ok(dashboard.popularByCountry.some((p) => p.countryCode === 'RW' && p.productId === 'prod-phone'));
  assert.ok(dashboard.popularByCountry.some((p) => p.countryCode === 'KE' && p.productId === 'prod-phone'));

  // 2. Most searched categories
  assert.ok(dashboard.mostSearchedCategories.length >= 2);
  assert.equal(dashboard.mostSearchedCategories[0].categoryId, 'cat-phones');

  // 3 & 4. Fast-rising vs falling prices (requires >= 2 timestamped price snapshots; single-snapshot router omitted)
  assert.equal(dashboard.fastRisingPrices.length, 1);
  assert.equal(dashboard.fastRisingPrices[0].productId, 'prod-solar');
  assert.ok(dashboard.fastRisingPrices[0].changePercent > 15);

  assert.equal(dashboard.fallingPrices.length, 1);
  assert.equal(dashboard.fallingPrices[0].productId, 'prod-phone');
  assert.ok(dashboard.fallingPrices[0].changePercent < -10);

  // 5. Product availability & stock transitions
  assert.equal(dashboard.productAvailability.totalTrackedListings, 5);
  assert.equal(dashboard.productAvailability.inStockCount, 3);
  assert.equal(dashboard.productAvailability.lowStockCount, 1);
  assert.equal(dashboard.productAvailability.outOfStockCount, 1);
  assert.ok(
    dashboard.productAvailability.recentStockTransitions.some(
      (t) => t.listingId === 'lst-solar-rw' && t.fromStatus === 'in_stock' && t.toStatus === 'low_stock',
    ),
  );

  // 6. Seller competition
  const phoneComp = dashboard.sellerCompetition.find((c) => c.productId === 'prod-phone');
  assert.ok(phoneComp);
  assert.equal(phoneComp.distinctSellerCount, 3);
  assert.equal(phoneComp.countryCount, 2);

  // 7. Cross-country price differences: phone compares RW (1.2M) vs KE (1.5M), solar has only RW -> insufficient_data
  const phoneCross = dashboard.crossCountryPriceDifferences.find((c) => c.productId === 'prod-phone');
  assert.ok(phoneCross);
  assert.equal(phoneCross.cheapestCountryCode, 'RW');
  assert.equal(phoneCross.priciestCountryCode, 'KE');
  assert.equal(phoneCross.crossBorderGapPercent, 25);

  const solarCross = dashboard.crossCountryPriceDifferences.find((c) => c.productId === 'prod-solar');
  assert.ok(solarCross);
  assert.equal(solarCross.dataQuality.status, 'insufficient_data');
  assert.equal(solarCross.crossBorderGapPercent, null);

  // 8. Imported product trends (marked estimated due to indicative customs/FX)
  assert.equal(dashboard.importedProductTrends.length, 1);
  assert.equal(dashboard.importedProductTrends[0].dataQuality.status, 'estimated');

  // 9. Brand popularity
  assert.equal(dashboard.brandPopularity[0].brand, 'Samsung');

  // 10. Demand trends
  assert.equal(dashboard.demandTrends.totalSearchLogsInWindow, 4);
  assert.equal(dashboard.demandTrends.zeroResultSearchesInWindow, 1);
  assert.ok(dashboard.demandTrends.timeSeries.length >= 2);
});

test('buildIntelligenceDashboard applies country, date window, and verifiedOnly filters accurately', () => {
  const data = buildFixtureSourceData();

  const verifiedKe = buildIntelligenceDashboard(data, {
    countryCode: 'KE',
    displayCurrency: 'RWF',
    verifiedOnly: true,
    dateFrom: '2026-10-14',
    dateTo: '2026-10-15',
    nowIso: NOW_ISO,
  });

  assert.equal(verifiedKe.summary.activeListings, 1);
  assert.equal(verifiedKe.summary.estimatedOrDemoListings, 0);
  assert.equal(verifiedKe.demandTrends.totalSearchLogsInWindow, 1);
  assert.equal(verifiedKe.popularByCountry.every((p) => p.countryCode === 'KE'), true);
});

test('buildBusinessReports computes all 8 reports and exportBusinessReportCsv sanitizes formula injection', () => {
  const data = buildFixtureSourceData();
  const reports = buildBusinessReports(data, {
    countryCode: 'ALL',
    displayCurrency: 'RWF',
    nowIso: NOW_ISO,
  });

  // 1. Price distribution quartiles for prod-phone (1.2M, 1.32M, 1.5M)
  const phoneDist = reports.priceDistribution.find((r) => r.productId === 'prod-phone');
  assert.ok(phoneDist);
  assert.equal(phoneDist.minPrice, 1200000);
  assert.equal(phoneDist.medianPrice, 1320000);
  assert.equal(phoneDist.maxPrice, 1500000);
  assert.ok(phoneDist.stdDev !== null && phoneDist.stdDev > 0);

  // 2. Average selling prices
  assert.ok(reports.averageSellingPrices.some((r) => r.productId === 'prod-phone' && r.verifiedAvgPrice === 1350000));

  // 3. Country comparisons
  assert.equal(reports.countryComparisons.length, 2);
  const rwCountry = reports.countryComparisons.find((c) => c.countryCode === 'RW');
  assert.ok(rwCountry && rwCountry.activeListings === 4);

  // 4. Seller rankings
  assert.ok(reports.sellerRankings.length >= 2);
  assert.equal(reports.sellerRankings[0].sellerName, 'Kigali Tech Direct');

  // 5. Category performance
  assert.equal(reports.categoryPerformance.length, 2);

  // 6. Import price opportunities
  assert.equal(reports.importPriceOpportunities.length, 1);
  assert.equal(reports.importPriceOpportunities[0].dataQuality.status, 'estimated');

  // 7. Product shortages (low_stock solar + out_of_stock router)
  assert.ok(reports.productShortages.some((s) => s.productId === 'prod-solar'));
  assert.ok(reports.productShortages.some((s) => s.productId === 'prod-stale'));

  // 8. Price movement over time
  assert.ok(reports.priceMovementOverTime.series.length >= 2);
  assert.ok(reports.priceMovementOverTime.events.length === 5);

  // CSV spreadsheet formula-injection protection
  assert.equal(sanitizeCsvCell('=SUM(1+1)'), "'=SUM(1+1)");
  assert.equal(sanitizeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeCsvCell('-1+1'), "'-1+1");
  assert.equal(sanitizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(sanitizeCsvCell('=SUM(1,2)'), `"'=SUM(1,2)"`);

  const allReportKeys: BusinessReportKey[] = [
    'price_distribution',
    'average_selling_prices',
    'country_comparisons',
    'seller_rankings',
    'category_performance',
    'import_price_opportunities',
    'product_shortages',
    'price_movement_over_time',
  ];

  for (const key of allReportKeys) {
    const exported = exportBusinessReportCsv(reports, key);
    assert.ok(exported.filename.endsWith('.csv'));
    assert.ok(exported.csv.includes('\n') || exported.rowCount >= 0);
  }

  const distCsv = exportBusinessReportCsv(reports, 'price_distribution');
  assert.ok(distCsv.csv.includes("'=SUM(1+1) Solar Inverter 3kVA"));
  assert.equal(distCsv.csv.includes(',=SUM('), false);
});

test('DevPreviewRepository enforces BI subscription gating, checkout activation, admin revocation, and export audit', async () => {
  const prevDemoEnv = process.env.ALLOW_DEMO_ACCOUNTS;
  process.env.ALLOW_DEMO_ACCOUNTS = 'true';
  const tempDbPath = path.join(os.tmpdir(), `rmh-intel-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);

  try {
    const repo = new DevPreviewRepository(tempDbPath);

    const plans = await repo.listBusinessIntelligencePlans();
    assert.ok(plans.some((p) => p.id === 'bi-free-preview' && !p.reportsEnabled));
    assert.ok(plans.some((p) => p.id === 'bi-analyst-pro' && p.reportsEnabled && p.csvExportEnabled));

    // Customer without subscription -> denied
    const customerBefore = await repo.getUserBusinessIntelAccess('usr-customer-1', 'customer');
    assert.equal(customerBefore.hasAccess, false);
    assert.equal(customerBefore.upgradeRequired, true);
    assert.equal(customerBefore.canExportCsv, false);

    // Demo researcher (usr-researcher-1) -> seeded active BI Analyst Pro
    const researcherAccess = await repo.getUserBusinessIntelAccess('usr-researcher-1', 'market_researcher');
    assert.equal(researcherAccess.hasAccess, true);
    assert.equal(researcherAccess.canExportCsv, true);
    assert.equal(researcherAccess.accessReason, 'bi_subscription');

    // Admin always authorized without separate BI checkout
    const adminAccess = await repo.getUserBusinessIntelAccess('usr-admin-any', 'super_admin');
    assert.equal(adminAccess.hasAccess, true);
    assert.equal(adminAccess.canExportCsv, true);
    assert.equal(adminAccess.accessReason, 'admin');

    // Customer subscribes to Free Preview -> still cannot access paid reports
    await repo.subscribeBusinessIntelligence({
      userId: 'usr-customer-1',
      userEmail: 'customer@markethub.rw',
      planId: 'bi-free-preview',
      organizationName: 'Solo Shopper',
      billingCycle: 'monthly',
      paymentProvider: 'None',
    });
    const freeAccess = await repo.getUserBusinessIntelAccess('usr-customer-1', 'customer');
    assert.equal(freeAccess.hasAccess, false);

    // Customer upgrades to Analyst Pro -> unlocked with CSV export
    await repo.subscribeBusinessIntelligence({
      userId: 'usr-customer-1',
      userEmail: 'customer@markethub.rw',
      planId: 'bi-analyst-pro',
      organizationName: 'Kigali Advisory Ltd',
      billingCycle: 'monthly',
      paymentProvider: 'MTN MoMo Rwanda',
    });
    const proAccess = await repo.getUserBusinessIntelAccess('usr-customer-1', 'customer');
    assert.equal(proAccess.hasAccess, true);
    assert.equal(proAccess.canExportCsv, true);
    assert.equal(proAccess.planId, 'bi-analyst-pro');

    // Export audit logging
    const loggedExport = await repo.recordIntelligenceReportExport({
      userId: 'usr-customer-1',
      actorEmail: 'customer@markethub.rw',
      reportType: 'country_comparisons',
      countryCode: 'RW',
      currencyCode: 'RWF',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-15',
      rowCount: 4,
    });
    assert.equal(loggedExport.reportType, 'country_comparisons');

    // Admin revokes subscription -> immediate loss of access
    await repo.adminUpdateBusinessIntelligenceSubscription({
      userId: 'usr-customer-1',
      actorEmail: 'super@markethub.rw',
      planId: 'bi-analyst-pro',
      status: 'canceled',
    });
    const afterRevoke = await repo.getUserBusinessIntelAccess('usr-customer-1', 'customer');
    assert.equal(afterRevoke.hasAccess, false);
    assert.equal(afterRevoke.upgradeRequired, true);

    const overview = await repo.adminListBusinessIntelligenceOverview();
    assert.ok(overview.exports.some((e) => e.id === loggedExport.id));
    assert.ok(overview.subscriptions.some((s) => s.userId === 'usr-customer-1' && s.status === 'canceled'));
  } finally {
    if (prevDemoEnv === undefined) delete process.env.ALLOW_DEMO_ACCOUNTS;
    else process.env.ALLOW_DEMO_ACCOUNTS = prevDemoEnv;
    try {
      if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    } catch {
      // ignore temp cleanup failure
    }
  }
});
