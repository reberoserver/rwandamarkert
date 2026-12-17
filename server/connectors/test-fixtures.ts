import type { ConnectorExtractionFormat, CountryCode, CurrencyCode } from '../../shared/types.ts';
import { defaultCurrencyForCountry } from './parsers.ts';

export interface AuthorizedTestFixture {
  format: ConnectorExtractionFormat;
  contentType: string;
  label: string;
  payload: string;
}

/**
 * Generates an explicitly marked DEMO / Authorized Test Fixture payload matching a connector's
 * configured extraction format and country currency. Used strictly for dry-run parser validation
 * before activating an authorized source — never inserted as real marketplace listings.
 */
export function buildAuthorizedTestFixture(
  format: ConnectorExtractionFormat,
  countryCode: CountryCode,
  marketplaceName: string,
  itemsPath?: string,
): AuthorizedTestFixture {
  const currency: CurrencyCode = defaultCurrencyForCountry(countryCode);
  const priceBase =
    currency === 'KES'
      ? 148500
      : currency === 'UGX'
        ? 4150000
        : currency === 'TZS'
          ? 2950000
          : currency === 'BIF'
            ? 3250000
            : currency === 'CDF'
              ? 3100000
              : 1550000;

  const secondaryPrice = Math.round(priceBase * 0.28);
  const slug = marketplaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'partner';

  if (format === 'xml_feed') {
    return {
      format,
      contentType: 'application/xml',
      label: 'DEMO Authorized XML Shopping Feed Fixture',
      payload: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>DEMO Authorized Test Feed - ${marketplaceName}</title>
    <item>
      <g:id>demo-xml-${countryCode.toLowerCase()}-001</g:id>
      <g:title>DEMO Samsung Galaxy S24 Ultra 256GB (${countryCode} Test Fixture)</g:title>
      <g:brand>Samsung</g:brand>
      <g:product_type>smartphones</g:product_type>
      <g:description>Authorized XML test payload verifying Google Shopping feed parsing.</g:description>
      <g:price>${priceBase} ${currency}</g:price>
      <g:availability>in_stock</g:availability>
      <g:condition>new</g:condition>
      <g:link>https://feeds.rwandamarkethub.rw/demo/${slug}/s24-ultra-256</g:link>
      <g:image_link>https://feeds.rwandamarkethub.rw/demo/assets/s24.jpg</g:image_link>
    </item>
    <item>
      <g:id>demo-xml-${countryCode.toLowerCase()}-002</g:id>
      <g:title>DEMO Sony WH-1000XM5 Wireless Headphones (${countryCode} Test Fixture)</g:title>
      <g:brand>Sony</g:brand>
      <g:product_type>audio</g:product_type>
      <g:description>Authorized XML test payload for regional electronics validation.</g:description>
      <g:price>${secondaryPrice} ${currency}</g:price>
      <g:availability>in_stock</g:availability>
      <g:condition>new</g:condition>
      <g:link>https://feeds.rwandamarkethub.rw/demo/${slug}/sony-xm5</g:link>
    </item>
  </channel>
</rss>`,
    };
  }

  if (format === 'csv_url') {
    return {
      format,
      contentType: 'text/csv',
      label: 'DEMO Authorized CSV Feed Fixture',
      payload: [
        'title,brand,category,price,currency,condition,stock,url,description',
        `DEMO Samsung Galaxy S24 Ultra 256GB (${countryCode}),Samsung,smartphones,${priceBase},${currency},new,8,https://feeds.rwandamarkethub.rw/demo/${slug}/s24,Authorized CSV dry-run fixture`,
        `DEMO Sony WH-1000XM5 Headphones (${countryCode}),Sony,audio,${secondaryPrice},${currency},new,5,https://feeds.rwandamarkethub.rw/demo/${slug}/xm5,Authorized CSV dry-run fixture`,
      ].join('\n'),
    };
  }

  if (format === 'shopify_json') {
    return {
      format,
      contentType: 'application/json',
      label: 'DEMO Authorized Shopify /products.json Fixture',
      payload: JSON.stringify(
        {
          products: [
            {
              id: 90001,
              title: `DEMO Samsung Galaxy S24 Ultra 256GB (${countryCode})`,
              vendor: `${marketplaceName} (DEMO)`,
              product_type: 'smartphones',
              handle: `demo-${slug}-s24-ultra`,
              body_html: '<p>Authorized Shopify dry-run test payload.</p>',
              variants: [{ price: String(priceBase), price_currency: currency, available: true }],
              images: [{ src: 'https://feeds.rwandamarkethub.rw/demo/assets/s24.jpg' }],
            },
          ],
        },
        null,
        2,
      ),
    };
  }

  if (format === 'woocommerce_store') {
    return {
      format,
      contentType: 'application/json',
      label: 'DEMO Authorized WooCommerce Store API Fixture',
      payload: JSON.stringify(
        [
          {
            id: 70001,
            name: `DEMO Samsung Galaxy S24 Ultra 256GB (${countryCode})`,
            permalink: `https://feeds.rwandamarkethub.rw/demo/${slug}/s24-ultra`,
            short_description: 'Authorized WooCommerce Store API test fixture.',
            is_in_stock: true,
            categories: [{ slug: 'smartphones' }],
            prices: {
              price: String(priceBase * 100),
              currency_minor_unit: 2,
              currency_code: currency,
            },
            images: [{ src: 'https://feeds.rwandamarkethub.rw/demo/assets/s24.jpg' }],
          },
        ],
        null,
        2,
      ),
    };
  }

  if (format === 'json_ld') {
    return {
      format,
      contentType: 'text/html',
      label: 'DEMO Authorized Schema.org JSON-LD Fixture',
      payload: `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Product',
        sku: `DEMO-LD-${countryCode}-01`,
        name: `DEMO Samsung Galaxy S24 Ultra 256GB (${countryCode})`,
        brand: { '@type': 'Brand', name: 'Samsung' },
        description: 'Authorized JSON-LD dry-run test payload.',
        offers: {
          '@type': 'Offer',
          price: priceBase,
          priceCurrency: currency,
          availability: 'https://schema.org/InStock',
          url: `https://feeds.rwandamarkethub.rw/demo/${slug}/s24-ultra`,
        },
      })}</script></head><body></body></html>`,
    };
  }

  // Default: official_api_json, json_feed, merchant_feed, vendor_portal
  const fixtureItems = [
    {
      externalId: `demo-json-${countryCode.toLowerCase()}-001`,
      title: `DEMO Samsung Galaxy S24 Ultra 256GB (${countryCode} Test Fixture)`,
      brand: 'Samsung',
      categorySlug: 'smartphones',
      description: 'Authorized JSON/API dry-run test payload.',
      price: priceBase,
      currency,
      sellerName: `${marketplaceName} (DEMO)`,
      sellerLocation: `${countryCode} Test Hub`,
      productUrl: `https://feeds.rwandamarkethub.rw/demo/${slug}/s24-ultra`,
      condition: 'new',
      availability: 'in_stock',
    },
    {
      externalId: `demo-json-${countryCode.toLowerCase()}-002`,
      title: `DEMO Sony WH-1000XM5 Headphones (${countryCode} Test Fixture)`,
      brand: 'Sony',
      categorySlug: 'audio',
      description: 'Authorized JSON/API dry-run test payload.',
      price: secondaryPrice,
      currency,
      sellerName: `${marketplaceName} (DEMO)`,
      sellerLocation: `${countryCode} Test Hub`,
      productUrl: `https://feeds.rwandamarkethub.rw/demo/${slug}/sony-xm5`,
      condition: 'new',
      availability: 'in_stock',
    },
  ];

  const payloadObj: Record<string, unknown> = {
    source: `DEMO Test Payload - ${marketplaceName}`,
  };
  const pathParts = (itemsPath || 'items')
    .split('.')
    .map((p) => p.trim())
    .filter((p) => p && p !== '__proto__' && p !== 'constructor' && p !== 'prototype');

  let cursor = payloadObj;
  for (let i = 0; i < pathParts.length - 1; i += 1) {
    const part = pathParts[i];
    const next: Record<string, unknown> = {};
    cursor[part] = next;
    cursor = next;
  }
  cursor[pathParts[pathParts.length - 1] || 'items'] = fixtureItems;

  return {
    format,
    contentType: 'application/json',
    label: 'DEMO Authorized JSON / Official API Fixture',
    payload: JSON.stringify(payloadObj, null, 2),
  };
}
