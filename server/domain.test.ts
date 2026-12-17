import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeProductUrl,
  computeImageSimilarity,
  computePriceAnalytics,
  computeProductMatchScore,
  convertCurrency,
  detectDuplicateListing,
  normalizeBrandName,
  parseCsvListings,
  validateSafeExternalUrl,
} from './domain.ts';
import type { CurrencyInfo, ProductListing } from '../shared/types.ts';

const TEST_CURRENCIES: CurrencyInfo[] = [
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RWF', decimalPlaces: 0, rateFromRwf: 1, source: 'BNR Reference', updatedAt: '2026-12-17' },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimalPlaces: 2, rateFromRwf: 1 / 1380, source: 'BNR Reference', updatedAt: '2026-12-17' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', decimalPlaces: 2, rateFromRwf: 129 / 1380, source: 'EAC Reference', updatedAt: '2026-12-17' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', decimalPlaces: 0, rateFromRwf: 3680 / 1380, source: 'EAC Reference', updatedAt: '2026-12-17' },
];

test('convertCurrency converts RWF <-> USD <-> KES accurately', () => {
  const usd = convertCurrency(1380000, 'RWF', 'USD', TEST_CURRENCIES);
  assert.equal(usd, 1000);

  const rwfBack = convertCurrency(1000, 'USD', 'RWF', TEST_CURRENCIES);
  assert.equal(rwfBack, 1380000);

  const kes = convertCurrency(138000, 'RWF', 'KES', TEST_CURRENCIES);
  assert.equal(kes, 12900);
});

test('normalizeBrandName resolves aliases cleanly', () => {
  assert.equal(normalizeBrandName('Hewlett-Packard'), 'hp');
  assert.equal(normalizeBrandName('', 'MacBook Pro 14 M3 16GB 512GB'), 'apple');
  assert.equal(normalizeBrandName('', 'ThinkPad X1 Carbon Gen 11'), 'lenovo');
});

test('computeProductMatchScore groups equivalent Samsung S24 Ultra 256GB listings', () => {
  const match = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung S24 Ultra 256 GB Smartphone',
  );
  assert.equal(match.compatible, true);
  assert.equal(match.shouldGroup, true);
  assert.ok(match.confidence >= 0.68);
});

test('computeProductMatchScore rejects storage, RAM, weight, volume, screen, and tier mismatches', () => {
  const storageMismatch = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung Galaxy S24 Ultra 512GB',
  );
  assert.equal(storageMismatch.compatible, false);
  assert.match(storageMismatch.mismatchReason ?? '', /Storage capacity mismatch/);

  const ramMismatch = computeProductMatchScore(
    'HP EliteBook 840 16GB RAM 512GB',
    'HP EliteBook 840 32GB RAM 512GB',
  );
  assert.equal(ramMismatch.compatible, false);
  assert.match(ramMismatch.mismatchReason ?? '', /Memory mismatch/);

  const weightMismatch = computeProductMatchScore(
    'Kivu Bourbon Whole Bean Coffee 500g',
    'Kivu Bourbon Whole Bean Coffee 1kg',
  );
  assert.equal(weightMismatch.compatible, false);
  assert.match(weightMismatch.mismatchReason ?? '', /Weight\/pack size mismatch/);

  const screenMismatch = computeProductMatchScore(
    'Samsung QLED Smart TV 55 inch',
    'Samsung QLED Smart TV 65 inch',
  );
  assert.equal(screenMismatch.compatible, false);
  assert.match(screenMismatch.mismatchReason ?? '', /Screen size mismatch/);

  const volumeMismatch = computeProductMatchScore(
    'Inyange Cooking Oil 1L',
    'Inyange Cooking Oil 500ml',
  );
  assert.equal(volumeMismatch.compatible, false);
  assert.match(volumeMismatch.mismatchReason ?? '', /Volume size mismatch/);

  const tierMismatch = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung Galaxy S24 256GB',
  );
  assert.equal(tierMismatch.compatible, false);
  assert.match(tierMismatch.mismatchReason ?? '', /Model tier mismatch/);
});

test('computeImageSimilarity scores matching and distinct filenames sensibly', () => {
  const high = computeImageSimilarity(
    'https://cdn.store.rw/images/samsung-s24-ultra-black-800x800.jpg',
    'https://shop.kigali.rw/media/samsung-s24-ultra.png',
  );
  assert.ok(high !== null && high >= 0.7);

  const low = computeImageSimilarity(
    'https://cdn.store.rw/images/coffee-bag.jpg',
    'https://cdn.store.rw/images/laptop-dell.jpg',
  );
  assert.equal(low, 0);
});

test('canonicalizeProductUrl and detectDuplicateListing catch tracking-param duplicates', () => {
  assert.equal(
    canonicalizeProductUrl('https://kigalitech.rw/items/s24-ultra/?utm_source=ig&fbclid=123#top'),
    'https://kigalitech.rw/items/s24-ultra',
  );

  const existing: ProductListing[] = [
    {
      id: 'l-existing',
      productId: 'p1',
      marketplaceId: 'con-1',
      externalListingId: 'sku-99',
      sellerName: 'Kigali Tech',
      sellerLocation: 'Kigali',
      countryCode: 'RW',
      sellerCountryCode: 'RW',
      availableCountries: ['RW'],
      deliveryDestinations: ['Kigali City'],
      listingType: 'local_stock',
      rawTitle: 'Samsung Galaxy S24 Ultra 256GB',
      productUrl: 'https://kigalitech.rw/items/s24-ultra',
      condition: 'new',
      availability: 'in_stock',
      stockQuantity: 4,
      currentPrice: 1550000,
      originalPrice: null,
      currencyCode: 'RWF',
      dataProvenance: 'verified_vendor',
      purchaseChannel: 'external_seller',
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: '2026-12-17',
      lastScannedAt: '2026-12-17',
      createdAt: '2026-12-17',
    },
  ];

  const dupByUrl = detectDuplicateListing(
    {
      marketplaceId: 'mkt-vendor-portal',
      productUrl: 'https://kigalitech.rw/items/s24-ultra?utm_campaign=promo',
      sellerName: 'Other Name',
      rawTitle: 'Different Title',
    },
    existing,
  );
  assert.equal(dupByUrl?.id, 'l-existing');
});

test('computePriceAnalytics identifies cheapest, average, spread, outlier, and ignores unavailable', () => {
  const listings: ProductListing[] = [
    {
      id: 'l1', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store A', sellerLocation: 'Kigali',
      countryCode: 'RW', sellerCountryCode: 'RW', availableCountries: ['RW'], deliveryDestinations: ['Kigali City'], listingType: 'local_stock',
      rawTitle: 'Phone', productUrl: 'https://a.rw', condition: 'new',
      availability: 'in_stock', stockQuantity: 5, currentPrice: 1000000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'verified_vendor', purchaseChannel: 'internal_checkout',
      isSponsored: false, isApproved: true, lastVerifiedAt: '2026-12-17', lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
    },
    {
      id: 'l2', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store B', sellerLocation: 'Kigali',
      countryCode: 'RW', sellerCountryCode: 'RW', availableCountries: ['RW'], deliveryDestinations: ['Kigali City'], listingType: 'local_stock',
      rawTitle: 'Phone', productUrl: 'https://b.rw', condition: 'new',
      availability: 'in_stock', stockQuantity: 3, currentPrice: 1100000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'verified_vendor', purchaseChannel: 'external_seller',
      isSponsored: false, isApproved: true, lastVerifiedAt: '2026-12-17', lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
    },
    {
      id: 'l3', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store C', sellerLocation: 'Kigali',
      countryCode: 'RW', sellerCountryCode: 'RW', availableCountries: ['RW'], deliveryDestinations: ['Kigali City'], listingType: 'local_stock',
      rawTitle: 'Phone', productUrl: 'https://c.rw', condition: 'new',
      availability: 'in_stock', stockQuantity: 2, currentPrice: 2400000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'demo_catalog', purchaseChannel: 'external_seller',
      isSponsored: false, isApproved: true, lastVerifiedAt: '2026-12-17', lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
    },
    {
      id: 'l4', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store D', sellerLocation: 'Kigali',
      countryCode: 'RW', sellerCountryCode: 'RW', availableCountries: ['RW'], deliveryDestinations: ['Kigali City'], listingType: 'local_stock',
      rawTitle: 'Phone', productUrl: 'https://d.rw', condition: 'new',
      availability: 'out_of_stock', stockQuantity: 0, currentPrice: 500000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'verified_vendor', purchaseChannel: 'external_seller',
      isSponsored: false, isApproved: true, lastVerifiedAt: '2026-12-17', lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
    },
  ];

  const stats = computePriceAnalytics(listings, 'RWF', TEST_CURRENCIES);
  assert.equal(stats.cheapestListingId, 'l1');
  assert.equal(stats.cheapestPrice, 1000000);
  assert.equal(stats.averagePrice, 1500000);
  assert.equal(stats.highestPrice, 2400000);
  assert.equal(stats.priceSpreadPercent, 140);
  assert.deepEqual(stats.outlierListingIds, ['l3']);
});

test('parseCsvListings parses valid CSV rows and flags invalid rows', () => {
  const csv = [
    'title,brand,category,price,currency,condition,stock,url,description',
    '"Kivu Bourbon Coffee 500g",Kivu Roasters,groceries,18500,RWF,new,25,https://kivuroasters.rw/p1,"Single origin washed coffee"',
    'Bad,,electronics,-50,RWF,new,1,https://example.com,Invalid price',
  ].join('\n');

  const parsed = parseCsvListings(csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].title, 'Kivu Bourbon Coffee 500g');
  assert.equal(parsed.rows[0].price, 18500);
  assert.equal(parsed.errors.length, 1);
});

test('validateSafeExternalUrl blocks SSRF and XSS vectors', () => {
  assert.equal(validateSafeExternalUrl('http://127.0.0.1:3000/secret').valid, false);
  assert.equal(validateSafeExternalUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateSafeExternalUrl('http://192.168.1.10/admin').valid, false);
  assert.equal(validateSafeExternalUrl('javascript:alert(1)').valid, false);
  assert.equal(validateSafeExternalUrl('https://kigali-electronics.rw/products/s24').valid, true);
});
