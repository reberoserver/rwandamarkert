import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertCurrency,
  computeProductMatchScore,
  computePriceAnalytics,
  parseCsvListings,
  validateSafeExternalUrl,
} from './domain';
import type { CurrencyInfo, ProductListing } from '../shared/types';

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

test('computeProductMatchScore groups equivalent Samsung S24 Ultra 256GB listings', () => {
  const match = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung S24 Ultra 256 GB Smartphone',
  );
  assert.equal(match.compatible, true);
  assert.equal(match.shouldGroup, true);
  assert.ok(match.confidence >= 0.68);
});

test('computeProductMatchScore rejects materially different specs (256GB vs 512GB and S24 vs S24 Ultra)', () => {
  const storageMismatch = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung Galaxy S24 Ultra 512GB',
  );
  assert.equal(storageMismatch.compatible, false);
  assert.equal(storageMismatch.shouldGroup, false);
  assert.match(storageMismatch.mismatchReason ?? '', /Storage capacity mismatch/);

  const tierMismatch = computeProductMatchScore(
    'Samsung Galaxy S24 Ultra 256GB',
    'Samsung Galaxy S24 256GB',
  );
  assert.equal(tierMismatch.compatible, false);
  assert.equal(tierMismatch.shouldGroup, false);
  assert.match(tierMismatch.mismatchReason ?? '', /Model tier mismatch/);
});

test('computePriceAnalytics identifies cheapest, average, spread, and overpriced outlier', () => {
  const listings: ProductListing[] = [
    {
      id: 'l1', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store A', sellerLocation: 'Kigali',
      countryCode: 'RW', rawTitle: 'Phone', productUrl: 'https://a.rw', condition: 'new',
      availability: 'in_stock', stockQuantity: 5, currentPrice: 1000000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'verified_vendor', purchaseChannel: 'internal_checkout',
      isSponsored: false, isApproved: true, lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
    },
    {
      id: 'l2', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store B', sellerLocation: 'Kigali',
      countryCode: 'RW', rawTitle: 'Phone', productUrl: 'https://b.rw', condition: 'new',
      availability: 'in_stock', stockQuantity: 3, currentPrice: 1100000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'verified_vendor', purchaseChannel: 'external_seller',
      isSponsored: false, isApproved: true, lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
    },
    {
      id: 'l3', productId: 'p1', marketplaceId: 'm1', sellerName: 'Store C', sellerLocation: 'Kigali',
      countryCode: 'RW', rawTitle: 'Phone', productUrl: 'https://c.rw', condition: 'new',
      availability: 'in_stock', stockQuantity: 2, currentPrice: 2400000, originalPrice: null,
      currencyCode: 'RWF', dataProvenance: 'demo_catalog', purchaseChannel: 'external_seller',
      isSponsored: false, isApproved: true, lastScannedAt: '2026-12-17', createdAt: '2026-12-17',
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
