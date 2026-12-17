import test from 'node:test';
import assert from 'node:assert/strict';
import { getStorefrontCopy, getViewsCopy, type StorefrontLanguage } from '../src/utils/i18n.ts';
import {
  formatDataFreshness,
  formatDateShort,
  formatListingTypeLabel,
  formatProvenance,
  getCountryName,
} from '../src/utils/format.ts';
import type { CountryRegion } from '../shared/types.ts';

const LANGUAGES: StorefrontLanguage[] = ['en', 'fr', 'rw'];

test('StorefrontCopy provides identical keys and non-empty strings for en, fr, and rw', () => {
  const enKeys = Object.keys(getStorefrontCopy('en')).sort();
  assert.ok(enKeys.length > 100);

  for (const lang of LANGUAGES) {
    const copy = getStorefrontCopy(lang);
    const keys = Object.keys(copy).sort();
    assert.deepEqual(keys, enKeys, `StorefrontCopy keys mismatch for language: ${lang}`);
    for (const key of keys) {
      const value = (copy as unknown as Record<string, unknown>)[key];
      assert.equal(typeof value, 'string', `StorefrontCopy.${key} (${lang}) must be a string`);
      assert.ok(
        (value as string).trim().length > 0,
        `StorefrontCopy.${key} (${lang}) must be non-empty`,
      );
    }
  }
});

test('ViewsCopy provides identical keys and non-empty strings for en, fr, and rw', () => {
  const enKeys = Object.keys(getViewsCopy('en')).sort();
  assert.ok(enKeys.length > 200);

  for (const lang of LANGUAGES) {
    const copy = getViewsCopy(lang);
    const keys = Object.keys(copy).sort();
    assert.deepEqual(keys, enKeys, `ViewsCopy keys mismatch for language: ${lang}`);
    for (const key of keys) {
      const value = (copy as unknown as Record<string, unknown>)[key];
      assert.equal(typeof value, 'string', `ViewsCopy.${key} (${lang}) must be a string`);
      if (key !== 'pillar10DescPart3') {
        assert.ok(
          (value as string).trim().length > 0,
          `ViewsCopy.${key} (${lang}) must be non-empty`,
        );
      }
    }
  }
});

test('formatProvenance, formatListingTypeLabel, and formatDataFreshness localize across en, fr, and rw', () => {
  assert.equal(formatProvenance('verified_vendor', 'en'), 'Verified Vendor');
  assert.equal(formatProvenance('verified_vendor', 'fr'), 'Vendeur vérifié');
  assert.equal(formatProvenance('verified_vendor', 'rw'), 'Umucuruzi wemejwe');

  assert.equal(formatListingTypeLabel('cross_border', 'en'), 'Cross-Border');
  assert.equal(formatListingTypeLabel('cross_border', 'fr'), 'Transfrontalier');
  assert.equal(formatListingTypeLabel('cross_border', 'rw'), 'Kwambuka imipaka');

  assert.equal(formatDataFreshness(null, 360, 'en').label, 'Never Synced');
  assert.equal(formatDataFreshness(null, 360, 'fr').label, 'Jamais synchronisé');
  assert.equal(formatDataFreshness(null, 360, 'rw').label, 'Nta guhuzwa kurakorwa');

  const recentIso = new Date(Date.now() - 10 * 60_000).toISOString();
  assert.equal(formatDataFreshness(recentIso, 360, 'en').label, 'Fresh');
  assert.equal(formatDataFreshness(recentIso, 360, 'fr').label, 'Récent');
  assert.equal(formatDataFreshness(recentIso, 360, 'rw').label, 'Bishya');
});

test('getCountryName and formatDateShort localize fallback and empty values for en, fr, and rw', () => {
  const countries: CountryRegion[] = [
    {
      code: 'RW',
      name: 'Rwanda',
      defaultCurrency: 'RWF',
      supportedCurrencies: ['RWF', 'USD'],
      isEnabled: true,
      launchPhase: 'phase_1',
      dialCode: '+250',
      sortOrder: 1,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 10,
        taxLabel: 'VAT (18%)',
      },
      deliveryNotes: 'Standard Kigali delivery',
    },
  ];

  assert.equal(getCountryName('', countries, 'en'), 'All Africa');
  assert.equal(getCountryName('', countries, 'fr'), 'Toute l’Afrique');
  assert.equal(getCountryName('', countries, 'rw'), 'Afurika Yose');
  assert.equal(getCountryName('RW', countries, 'fr'), 'Rwanda');

  assert.equal(formatDateShort(null, 'en'), 'Never');
  assert.equal(formatDateShort(null, 'fr'), 'Jamais');
  assert.equal(formatDateShort(null, 'rw'), 'Nta na rimwe');
  assert.ok(formatDateShort('2026-12-17T00:00:00.000Z', 'fr').length > 4);
});
