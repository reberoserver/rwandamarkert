import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLandedCostEstimate,
  computePriceAnalytics,
  isListingAvailableInCountry,
  parseCsvListings,
} from './domain.ts';
import {
  fetchExchangeRatesFromProvider,
  isFxStale,
  parseFxProviderPayload,
  triangulateCurrenciesFromFx,
} from './services/fx.ts';
import { hasCountryPermission, type SessionPayload } from './auth.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
import type {
  CountryRegion,
  CurrencyInfo,
  DeliveryDestination,
  FxProviderConfig,
  ProductListing,
} from '../shared/types.ts';

const TEST_CURRENCIES: CurrencyInfo[] = [
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'Test', updatedAt: '2026-12-17' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 1 / 1380, source: 'Test', updatedAt: '2026-12-17' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 129 / 1380, source: 'Test', updatedAt: '2026-12-17' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', decimalPlaces: 0, rateFromRwf: 3680 / 1380, source: 'Test', updatedAt: '2026-12-17' },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TZS', decimalPlaces: 0, rateFromRwf: 2640 / 1380, source: 'Test', updatedAt: '2026-12-17' },
  { code: 'BIF', name: 'Burundian Franc', symbol: 'BIF', decimalPlaces: 0, rateFromRwf: 2920 / 1380, source: 'Test', updatedAt: '2026-12-17' },
  { code: 'CDF', name: 'Congolese Franc', symbol: 'CDF', decimalPlaces: 0, rateFromRwf: 2850 / 1380, source: 'Test', updatedAt: '2026-12-17' },
];

const TEST_COUNTRIES: CountryRegion[] = [
  {
    code: 'RW',
    name: 'Rwanda',
    defaultCurrency: 'RWF',
    supportedCurrencies: ['RWF', 'USD'],
    isEnabled: true,
    launchPhase: 'Phase 1',
    dialCode: '+250',
    sortOrder: 1,
    taxConfig: { vatRatePercent: 18, importDutyPercent: 25, clearingFeeUsd: 15, taxLabel: 'RRA VAT' },
    deliveryNotes: 'Same-day Kigali delivery',
  },
  {
    code: 'CD',
    name: 'Democratic Republic of Congo',
    defaultCurrency: 'CDF',
    supportedCurrencies: ['CDF', 'USD'],
    isEnabled: true,
    launchPhase: 'Phase 2',
    dialCode: '+243',
    sortOrder: 6,
    taxConfig: { vatRatePercent: 16, importDutyPercent: 20, clearingFeeUsd: 22, taxLabel: 'DGI TVA' },
    deliveryNotes: 'Goma and Kinshasa corridors',
  },
];

const TEST_ZONES: DeliveryDestination[] = [
  {
    id: 'z-rw-dom',
    countryCode: 'RW',
    cityOrZone: 'Kigali City',
    regionType: 'domestic',
    baseShippingFee: 2500,
    currencyCode: 'RWF',
    estimatedDaysMin: 0,
    estimatedDaysMax: 1,
    carrierName: 'Kigali Express',
    cashOnDelivery: true,
    isActive: true,
  },
  {
    id: 'z-rw-cb',
    countryCode: 'RW',
    cityOrZone: 'Kigali Customs Clearance',
    regionType: 'cross_border',
    baseShippingFee: 18,
    currencyCode: 'USD',
    estimatedDaysMin: 2,
    estimatedDaysMax: 4,
    carrierName: 'EAC Freight',
    cashOnDelivery: false,
    isActive: true,
  },
];

test('FX service parses provider payloads, checks staleness, and triangulates RWF base rates', () => {
  assert.equal(isFxStale(null, 360), true);
  assert.equal(isFxStale(new Date(Date.now() - 60_000).toISOString(), 360), false);
  assert.equal(isFxStale(new Date(Date.now() - 400 * 60_000).toISOString(), 360), true);

  const parsed = parseFxProviderPayload(
    {
      result: 'success',
      base_code: 'USD',
      conversion_rates: {
        USD: 1,
        RWF: 1400,
        KES: 130,
        UGX: 3700,
        TZS: 2650,
        BIF: 2940,
        CDF: 2860,
      },
    },
    'USD',
    'Open ER Test',
  );

  assert.equal(parsed.baseCurrency, 'USD');
  assert.equal(parsed.ratesByCode.RWF, 1400);

  const { updatedCurrencies, historyEntries } = triangulateCurrenciesFromFx(
    parsed,
    TEST_CURRENCIES,
    '2026-12-17T10:00:00.000Z',
  );
  const kes = updatedCurrencies.find((c) => c.code === 'KES');
  const cdf = updatedCurrencies.find((c) => c.code === 'CDF');
  assert.ok(kes && Math.abs(kes.rateFromRwf - 130 / 1400) < 1e-9);
  assert.ok(cdf && Math.abs(cdf.rateFromRwf - 2860 / 1400) < 1e-9);
  assert.equal(historyEntries.length, 7);

  assert.throws(
    () => parseFxProviderPayload({ result: 'error', 'error-type': 'invalid-key' }, 'USD', 'BadFX'),
    /FX provider error: invalid-key/,
  );
});

test('fetchExchangeRatesFromProvider blocks unsafe URLs and syncs via mocked fetch', async () => {
  const blockedConfig: FxProviderConfig = {
    id: 'primary-fx',
    providerName: 'Blocked Local',
    endpointUrl: 'http://127.0.0.1:8080/fx',
    baseCurrency: 'USD',
    refreshIntervalMinutes: 360,
    isEnabled: true,
    lastSyncAt: null,
    lastStatus: 'configured',
    lastError: null,
  };

  await assert.rejects(
    () => fetchExchangeRatesFromProvider(blockedConfig, TEST_CURRENCIES),
    /Blocked FX provider URL/,
  );

  const liveConfig: FxProviderConfig = {
    id: 'primary-fx',
    providerName: 'Mocked Live ER',
    endpointUrl: 'https://open.er-api.com/v6/latest/USD',
    baseCurrency: 'USD',
    refreshIntervalMinutes: 360,
    isEnabled: true,
    lastSyncAt: null,
    lastStatus: 'configured',
    lastError: null,
  };

  const result = await fetchExchangeRatesFromProvider(liveConfig, TEST_CURRENCIES, async () =>
    new Response(
      JSON.stringify({
        base_code: 'USD',
        rates: { USD: 1, RWF: 1420, KES: 129, UGX: 3720, TZS: 2660, BIF: 2950, CDF: 2880 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );

  assert.equal(result.providerStatus, 'healthy');
  const usd = result.updatedCurrencies.find((c) => c.code === 'USD');
  assert.ok(usd && Math.abs(usd.rateFromRwf - 1 / 1420) < 1e-9);
});

test('Multi-country availability, landed cost calculation, analytics counts, and CSV parsing', () => {
  const domesticListing: ProductListing = {
    id: 'l-rw-local',
    productId: 'p1',
    marketplaceId: 'm1',
    sellerName: 'Kigali Store',
    sellerLocation: 'Kigali',
    countryCode: 'RW',
    sellerCountryCode: 'RW',
    availableCountries: ['RW', 'BI'],
    listingType: 'local_stock',
    deliveryDestinations: ['Kigali City'],
    rawTitle: 'Router',
    productUrl: 'https://kigalistore.rw/router',
    condition: 'new',
    availability: 'in_stock',
    stockQuantity: 10,
    currentPrice: 100000,
    originalPrice: null,
    currencyCode: 'RWF',
    dataProvenance: 'verified_vendor',
    purchaseChannel: 'internal_checkout',
    isSponsored: false,
    isApproved: true,
    lastVerifiedAt: '2026-12-17',
    lastScannedAt: '2026-12-17',
    createdAt: '2026-12-17',
  };

  const crossBorderListing: ProductListing = {
    ...domesticListing,
    id: 'l-ke-cb',
    sellerName: 'Nairobi Hub',
    sellerLocation: 'Nairobi',
    countryCode: 'KE',
    sellerCountryCode: 'KE',
    availableCountries: ['KE', 'RW', 'UG'],
    listingType: 'cross_border',
    deliveryDestinations: ['Kigali City', 'Nairobi'],
    currentPrice: 100,
    currencyCode: 'USD',
  };

  assert.equal(isListingAvailableInCountry(domesticListing, 'RW'), true);
  assert.equal(isListingAvailableInCountry(domesticListing, 'BI'), true);
  assert.equal(isListingAvailableInCountry(domesticListing, 'KE'), false);
  assert.equal(isListingAvailableInCountry(crossBorderListing, 'RW'), true);

  const rwTarget = TEST_COUNTRIES.find((c) => c.code === 'RW');
  const domesticLanded = computeLandedCostEstimate(domesticListing, rwTarget, 'RWF', TEST_CURRENCIES, TEST_ZONES);
  assert.equal(domesticLanded.isCrossBorder, false);
  assert.equal(domesticLanded.shippingFeeDisplay, 2500);
  assert.equal(domesticLanded.importDutyDisplay, 0);
  assert.equal(domesticLanded.totalLandedDisplay, 102500);

  const crossBorderLanded = computeLandedCostEstimate(crossBorderListing, rwTarget, 'RWF', TEST_CURRENCIES, TEST_ZONES);
  assert.equal(crossBorderLanded.isCrossBorder, true);
  assert.ok(crossBorderLanded.importDutyDisplay > 0);
  assert.ok(crossBorderLanded.vatDisplay > 0);
  assert.ok(crossBorderLanded.totalLandedDisplay > crossBorderLanded.itemPriceDisplay);

  const analytics = computePriceAnalytics([domesticListing, crossBorderListing], 'RWF', TEST_CURRENCIES, 'RW');
  assert.equal(analytics.localOfferCount, 1);
  assert.equal(analytics.deliverableOfferCount, 2);

  const csv = [
    'title,brand,category,price,currency,condition,stock,url,description,listing_type,available_countries,delivery_destinations',
    '"Goma Solar Inverter 2kVA",EcoFlow,energy,680000,CDF,new,5,https://congohub.cd/inverter,"Backup inverter",cross_border,"CD|RW|BI","Goma|Bukavu|Rubavu"',
    '"Bujumbura Arabica 1kg",Kivu,groceries,45000,BIF,new,12,https://bujumart.bi/coffee,"Burundi coffee",local_stock,"BI|RW","Bujumbura"',
  ].join('\n');
  const parsed = parseCsvListings(csv);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].currencyCode, 'CDF');
  assert.equal(parsed.rows[0].listingType, 'cross_border');
  assert.deepEqual(parsed.rows[0].availableCountries, ['CD', 'RW', 'BI']);
  assert.equal(parsed.rows[1].currencyCode, 'BIF');
});

test('hasCountryPermission enforces super_admin global access and country-scoped admin RBAC', () => {
  const superAdmin: SessionPayload = {
    userId: 'u-sa',
    email: 'super@rw.com',
    role: 'super_admin',
    exp: Date.now() + 60_000,
  };
  assert.equal(hasCountryPermission(superAdmin, 'CD', 'canManageSettings'), true);
  assert.equal(hasCountryPermission(superAdmin, '*', 'canManageConnectors'), true);

  const kenyaAdmin: SessionPayload = {
    userId: 'u-ke',
    email: 'ke.admin@rw.com',
    role: 'admin',
    countryScopes: [
      {
        userId: 'u-ke',
        countryCode: 'KE',
        canManageSettings: true,
        canModerateListings: true,
        canVerifyVendors: true,
        canManageConnectors: false,
      },
    ],
    exp: Date.now() + 60_000,
  };
  assert.equal(hasCountryPermission(kenyaAdmin, 'KE', 'canManageSettings'), true);
  assert.equal(hasCountryPermission(kenyaAdmin, 'KE', 'canManageConnectors'), false);
  assert.equal(hasCountryPermission(kenyaAdmin, 'RW', 'canManageSettings'), false);
});

test('DevPreviewRepository multi-country search, admin country creation, delivery zones, and FX persistence', async () => {
  const dbPath = path.resolve(process.cwd(), 'data', 'markethub-db.json');
  const existed = fs.existsSync(dbPath);
  const backup = existed ? fs.readFileSync(dbPath, 'utf8') : null;

  try {
    const repo = new DevPreviewRepository();
    const bootstrap = await repo.getBootstrapData();
    const codes = bootstrap.countries.map((c) => c.code);
    assert.deepEqual(codes.slice(0, 6), ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD']);
    assert.equal(bootstrap.countries.find((c) => c.code === 'RW')?.isEnabled, true);

    // Search Kenya localOnly vs deliverable
    const keAll = await repo.searchProducts({ country: 'KE', currency: 'KES', localOnly: false });
    const keLocal = await repo.searchProducts({ country: 'KE', currency: 'KES', localOnly: true });
    assert.ok(keAll.length >= keLocal.length);
    for (const item of keLocal) {
      assert.ok(
        item.listings.every((l) => (l.sellerCountryCode || l.countryCode) === 'KE'),
        'Expected localOnly=true to filter strictly to Kenyan sellers',
      );
    }

    // Add a new African country dynamically without schema migration
    const createdCountry = await repo.updateCountryConfig('super@rw.com', 'SS', {
      name: 'South Sudan',
      defaultCurrency: 'USD',
      supportedCurrencies: ['USD', 'KES'],
      isEnabled: true,
      launchPhase: 'Phase 3 Expansion',
      dialCode: '+211',
      taxConfig: { vatRatePercent: 18, importDutyPercent: 20, clearingFeeUsd: 25, taxLabel: 'South Sudan VAT' },
      deliveryNotes: 'Juba air & road corridor',
    });
    assert.equal(createdCountry.code, 'SS');

    const zone = await repo.upsertDeliveryDestination('super@rw.com', {
      countryCode: 'SS',
      cityOrZone: 'Juba Central',
      regionType: 'cross_border',
      baseShippingFee: 28,
      currencyCode: 'USD',
      estimatedDaysMin: 3,
      estimatedDaysMax: 6,
      carrierName: 'EAC Air Freight',
      cashOnDelivery: false,
      isActive: true,
    });
    assert.equal(zone.countryCode, 'SS');

    // Sync FX rates using mocked provider fetch and persist outcome
    const fxState = await repo.getFxState();
    const syncOutcome = await fetchExchangeRatesFromProvider(fxState.fxProviderConfig, fxState.currencies, async () =>
      new Response(
        JSON.stringify({
          base_code: 'USD',
          rates: { USD: 1, RWF: 1410, KES: 129.5, UGX: 3690, TZS: 2655, BIF: 2930, CDF: 2875 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    assert.equal(syncOutcome.providerStatus, 'healthy');

    await repo.applySyncedFxRates('super@rw.com', {
      currencies: syncOutcome.updatedCurrencies,
      historyEntries: syncOutcome.historyEntries,
      status: syncOutcome.providerStatus,
      error: null,
      syncedAt: syncOutcome.syncedAt,
    });

    const afterBootstrap = await repo.getBootstrapData();
    assert.equal(afterBootstrap.fxProviderConfig.lastStatus, 'healthy');
    assert.ok(afterBootstrap.fxProviderConfig.lastSyncAt);

    // Assign scoped country admin permissions
    const scopedUser = await repo.setUserCountryScopes('usr-researcher-1', 'super@rw.com', [
      {
        countryCode: 'CD',
        canManageSettings: true,
        canModerateListings: true,
        canVerifyVendors: false,
        canManageConnectors: true,
      },
    ]);
    assert.equal(scopedUser?.countryScopes?.[0]?.countryCode, 'CD');
  } finally {
    if (backup !== null) {
      fs.writeFileSync(dbPath, backup, 'utf8');
    } else if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
  }
});
