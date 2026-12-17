import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
import {
  fetchAuthorizedMerchantFeed,
  normalizeMerchantIntegrationUrl,
  parseMerchantIntegrationPayload,
  resolveSafeUploadFile,
  saveValidatedVendorUpload,
} from './vendor-portal.ts';

function createTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmh-vendor-portal-'));
  const filePath = path.join(dir, 'db.json');
  const repo = new DevPreviewRepository(filePath);
  return {
    repo,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Minimal valid 1x1 PNG binary
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const VALID_PDF_BASE64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n').toString('base64');

test('East African merchant registration preserves existing accounts and enforces country currencies', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    // Existing seeded users and vendors are preserved
    const existingVendorUser = await repo.getUserByEmail('vendor@kigalitech.rw');
    assert.ok(existingVendorUser, 'Existing vendor account should be preserved');
    const existingCustomer = await repo.getUserByEmail('customer@markethub.rw');
    assert.ok(existingCustomer, 'Existing customer account should be preserved');

    const existingOverview = await repo.getAdminOverview();
    const existingVendor = existingOverview.vendors.find((v) => v.ownerUserId === existingVendorUser.id);
    assert.ok(existingVendor, 'Existing vendor profile should be preserved');
    assert.equal(existingVendor.verificationStatus, 'verified');

    // Register a Kenyan vendor with KES
    const kenyanUser = await repo.createUser({
      email: 'nairobi.merchant@example.co.ke',
      passwordHash: 'hashed-secret',
      fullName: 'Amina Ochieng',
      role: 'vendor',
      countryCode: 'KE',
    });

    const saved = await repo.upsertVendorStore({
      ownerUserId: kenyanUser.id,
      ownerEmail: kenyanUser.email,
      businessName: 'Savannah Tech Nairobi Ltd',
      storeName: 'Savannah Tech KE',
      registrationNumber: 'PVT-KE-2025-88412',
      taxId: 'A009182736K',
      contactEmail: 'ops@savannahtech.co.ke',
      contactPhone: '+254 712 345 678',
      city: 'Nairobi',
      businessAddress: 'Moi Avenue, Bazaar Plaza Floor 4',
      countryCode: 'KE',
      defaultCurrency: 'KES',
      productCategoryIds: ['cat-electronics', 'cat-smartphones'],
      description: 'Same-day Nairobi dispatch and EAC regional shipping.',
      logoUrl: '/api/uploads/logo_sample.png',
      verificationDocuments: [
        {
          id: 'doc-ke-1',
          documentType: 'business_registration',
          label: 'Kenya Certificate of Incorporation',
          fileName: 'coi_savannah.pdf',
          url: '/api/uploads/doc_sample.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 24500,
          uploadedAt: new Date().toISOString(),
        },
      ],
      websiteUrl: 'https://savannahtech.co.ke',
    });

    assert.equal(saved.vendor.countryCode, 'KE');
    assert.equal(saved.vendor.defaultCurrency, 'KES');
    assert.equal(saved.vendor.verificationStatus, 'pending');
    assert.equal(saved.vendor.businessAddress, 'Moi Avenue, Bazaar Plaza Floor 4');
    assert.equal(saved.vendor.verificationDocuments?.length, 1);
    assert.equal(saved.store.isApproved, false);

    // Reject an unsupported currency for Kenya (e.g. RWF)
    await assert.rejects(
      () =>
        repo.upsertVendorStore({
          ownerUserId: kenyanUser.id,
          ownerEmail: kenyanUser.email,
          businessName: 'Savannah Tech Nairobi Ltd',
          storeName: 'Savannah Tech KE',
          registrationNumber: 'PVT-KE-2025-88412',
          contactPhone: '+254 712 345 678',
          city: 'Nairobi',
          countryCode: 'KE',
          defaultCurrency: 'RWF',
          description: 'Invalid currency test',
          websiteUrl: 'https://savannahtech.co.ke',
        }),
      /Currency RWF is not enabled for Kenya/,
    );

    // Verify Uganda and DRC country currency defaults work
    const ugUser = await repo.createUser({
      email: 'kampala@example.ug',
      passwordHash: 'h',
      fullName: 'David Mukasa',
      role: 'vendor',
      countryCode: 'UG',
    });
    const ugSaved = await repo.upsertVendorStore({
      ownerUserId: ugUser.id,
      ownerEmail: ugUser.email,
      businessName: 'Kampala Solar Co',
      storeName: 'Kampala Solar',
      registrationNumber: 'UG-REG-442',
      contactPhone: '+256 772 100 200',
      city: 'Kampala',
      countryCode: 'UG',
      description: 'Solar energy hardware in Kampala.',
      websiteUrl: 'https://kampalasolar.ug',
    });
    assert.equal(ugSaved.vendor.defaultCurrency, 'UGX');

    const cdUser = await repo.createUser({
      email: 'goma@example.cd',
      passwordHash: 'h',
      fullName: 'Jean Kabila',
      role: 'vendor',
      countryCode: 'CD',
    });
    const cdSaved = await repo.upsertVendorStore({
      ownerUserId: cdUser.id,
      ownerEmail: cdUser.email,
      businessName: 'Kivu Supplies SARL',
      storeName: 'Kivu Supplies',
      registrationNumber: 'RCCM-CD-192',
      contactPhone: '+243 812 345 000',
      city: 'Goma',
      countryCode: 'CD',
      defaultCurrency: 'USD',
      description: 'Regional merchant in Goma.',
      websiteUrl: 'https://kivusupplies.cd',
    });
    assert.equal(cdSaved.vendor.countryCode, 'CD');
    assert.equal(cdSaved.vendor.defaultCurrency, 'USD');
  } finally {
    cleanup();
  }
});

test('Vendor verification lifecycle controls staging, live publication, rejection, and suspension', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const tzUser = await repo.createUser({
      email: 'dar.merchant@example.co.tz',
      passwordHash: 'h',
      fullName: 'Neema Juma',
      role: 'vendor',
      countryCode: 'TZ',
    });

    const { vendor } = await repo.upsertVendorStore({
      ownerUserId: tzUser.id,
      ownerEmail: tzUser.email,
      businessName: 'Dar Audio Traders',
      storeName: 'Dar Audio TZ',
      registrationNumber: 'BRELA-TZ-9910',
      contactPhone: '+255 713 222 333',
      city: 'Dar es Salaam',
      countryCode: 'TZ',
      defaultCurrency: 'TZS',
      description: 'Audio gear distributor in Tanzania.',
      websiteUrl: 'https://daraudio.co.tz',
    });

    // Pending vendor can stage a listing (isApproved: false)
    const created = await repo.createVendorProduct({
      ownerUserId: tzUser.id,
      ownerEmail: tzUser.email,
      name: 'Sony WH-1000XM5 Wireless Headphones',
      brand: 'Sony',
      categoryId: 'cat-electronics',
      price: 890000,
      currencyCode: 'TZS',
      condition: 'new',
      stockQuantity: 9,
      productUrl: 'https://daraudio.co.tz/sony-xm5',
      description: 'Original sealed box with warranty.',
      variants: [
        {
          id: 'v-blk',
          sku: 'XM5-BLK',
          label: 'Midnight Black',
          color: 'Black',
          price: 890000,
          stockQuantity: 5,
        },
        {
          id: 'v-slv',
          sku: 'XM5-SLV',
          label: 'Platinum Silver',
          color: 'Silver',
          price: 910000,
          stockQuantity: 4,
        },
      ],
    });
    assert.equal(created.listing.isApproved, false, 'Pending vendor listing must be staged');
    assert.equal(created.listing.variants?.length, 2);

    // Admin verifies vendor and approves store -> staged listings go live
    const verified = await repo.updateVendorStatus(vendor.id, 'admin@rwandamarkethub.rw', 'verified', true, {
      verificationNote: 'BRELA certificate verified.',
      storeApproved: true,
    });
    assert.equal(verified?.verificationStatus, 'verified');
    assert.equal(verified?.verificationNote, 'BRELA certificate verified.');

    const profileAfterVerify = await repo.getUserProfileData(tzUser.id);
    assert.equal(profileAfterVerify?.store?.isApproved, true);
    const liveListing = await repo.getListingById(created.listing.id);
    assert.equal(liveListing?.isApproved, true, 'Staged listing should become approved once vendor is verified');

    // Update price, inventory, and variants while verified
    const updated = await repo.updateVendorListing({
      listingId: created.listing.id,
      actorUserId: tzUser.id,
      isAdmin: false,
      currentPrice: 865000,
      stockQuantity: 3,
      variants: [
        {
          id: 'v-blk',
          sku: 'XM5-BLK',
          label: 'Midnight Black',
          color: 'Black',
          price: 865000,
          stockQuantity: 3,
        },
      ],
    });
    assert.equal(updated.currentPrice, 865000);
    assert.equal(updated.stockQuantity, 3);
    assert.equal(updated.variants?.length, 1);

    // Admin suspends vendor -> listings hidden and new product creation blocked
    await repo.updateVendorStatus(vendor.id, 'admin@rwandamarkethub.rw', 'suspended', false, {
      verificationNote: 'Pending compliance audit.',
      storeApproved: false,
    });

    const profileSuspended = await repo.getUserProfileData(tzUser.id);
    assert.equal(profileSuspended?.store?.isApproved, false);
    const suspendedListing = await repo.getListingById(created.listing.id);
    assert.equal(suspendedListing?.isApproved, false);

    await assert.rejects(
      () =>
        repo.createVendorProduct({
          ownerUserId: tzUser.id,
          ownerEmail: tzUser.email,
          name: 'Blocked Product',
          brand: 'Sony',
          categoryId: 'cat-electronics',
          price: 100000,
          currencyCode: 'TZS',
          condition: 'new',
          stockQuantity: 2,
          productUrl: 'https://daraudio.co.tz/blocked',
          description: 'Should be blocked while suspended.',
        }),
      /suspended/i,
    );

    // Admin rejects vendor -> also blocks publishing updates
    await repo.updateVendorStatus(vendor.id, 'admin@rwandamarkethub.rw', 'rejected', false, {
      verificationNote: 'Document mismatch.',
    });
    await assert.rejects(
      () =>
        repo.updateVendorListing({
          listingId: created.listing.id,
          actorUserId: tzUser.id,
          isAdmin: false,
          currentPrice: 850000,
        }),
      /rejected/i,
    );
  } finally {
    cleanup();
  }
});

test('Subscription plans enforce configurable product limits and listing visibility', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const overview = await repo.getAdminOverview();
    const tiers = overview.subscriptionPlans.map((p) => p.tier);
    assert.ok(tiers.includes('free_trial'));
    assert.ok(tiers.includes('basic'));
    assert.ok(tiers.includes('professional'));
    assert.ok(tiers.includes('enterprise'));

    // Admin lowers Free Trial maxListings to 2 and sets visibility to priority
    const updatedTrial = await repo.updateSubscriptionPlanConfig('plan-free-trial', 'admin@rwandamarkethub.rw', {
      maxListings: 2,
      listingVisibility: 'priority',
    });
    assert.equal(updatedTrial?.maxListings, 2);
    assert.equal(updatedTrial?.listingVisibility, 'priority');

    const vendorUser = await repo.createUser({
      email: 'trial.seller@example.rw',
      passwordHash: 'h',
      fullName: 'Claude Habimana',
      role: 'vendor',
      countryCode: 'RW',
    });
    const { vendor } = await repo.upsertVendorStore({
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      businessName: 'Trial Shop RW',
      storeName: 'Trial Shop',
      registrationNumber: 'RDB-9991',
      contactPhone: '+250 788 111 222',
      city: 'Kigali',
      countryCode: 'RW',
      description: 'Testing subscription limits.',
      websiteUrl: 'https://trialshop.rw',
    });
    await repo.updateVendorStatus(vendor.id, 'admin@rwandamarkethub.rw', 'verified', true, {
      storeApproved: true,
    });

    // Assign Free Trial (maxListings = 2)
    await repo.updateVendorSubscriptionPlan(vendorUser.id, 'plan-free-trial');

    await repo.createVendorProduct({
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      name: 'Item One 64GB',
      brand: 'BrandA',
      categoryId: 'cat-electronics',
      price: 50000,
      currencyCode: 'RWF',
      condition: 'new',
      stockQuantity: 10,
      productUrl: 'https://trialshop.rw/item-1',
      description: 'First trial item.',
    });
    await repo.createVendorProduct({
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      name: 'Item Two 128GB',
      brand: 'BrandA',
      categoryId: 'cat-electronics',
      price: 75000,
      currencyCode: 'RWF',
      condition: 'new',
      stockQuantity: 10,
      productUrl: 'https://trialshop.rw/item-2',
      description: 'Second trial item.',
    });

    // Third product exceeds Free Trial cap of 2
    await assert.rejects(
      () =>
        repo.createVendorProduct({
          ownerUserId: vendorUser.id,
          ownerEmail: vendorUser.email,
          name: 'Item Three 256GB',
          brand: 'BrandA',
          categoryId: 'cat-electronics',
          price: 90000,
          currencyCode: 'RWF',
          condition: 'new',
          stockQuantity: 10,
          productUrl: 'https://trialshop.rw/item-3',
          description: 'Third trial item exceeds cap.',
        }),
      /PLAN_LIMIT/,
    );

    // Upgrading to Professional allows creating the third product
    const upgradedVendor = await repo.updateVendorSubscriptionPlan(vendorUser.id, 'plan-professional');
    assert.equal(upgradedVendor.subscriptionPlanId, 'plan-professional');

    const third = await repo.createVendorProduct({
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      name: 'Item Three 256GB',
      brand: 'BrandA',
      categoryId: 'cat-electronics',
      price: 90000,
      currencyCode: 'RWF',
      condition: 'new',
      stockQuantity: 10,
      productUrl: 'https://trialshop.rw/item-3',
      description: 'Now permitted on Professional plan.',
    });
    assert.ok(third.listing.id);
  } finally {
    cleanup();
  }
});

test('WooCommerce, Shopify, and Authorised JSON feeds parse cleanly and block SSRF URLs', async () => {
  // URL normalization
  assert.equal(
    normalizeMerchantIntegrationUrl('shopify', 'https://kigaligear.myshopify.com/'),
    'https://kigaligear.myshopify.com/products.json',
  );
  assert.equal(
    normalizeMerchantIntegrationUrl('woocommerce', 'https://shop.nairobi.co.ke'),
    'https://shop.nairobi.co.ke/wp-json/wc/store/v1/products',
  );

  // SSRF protection rejects localhost and private IPs
  await assert.rejects(
    () =>
      fetchAuthorizedMerchantFeed(
        {
          platform: 'authorized_json_feed',
          endpointUrl: 'http://127.0.0.1:8080/internal-feed.json',
        },
        'RWF',
        'RW',
      ),
    /Blocked unsafe feed URL/,
  );

  // Shopify payload parsing
  const shopifyItems = parseMerchantIntegrationPayload(
    'shopify',
    JSON.stringify({
      products: [
        {
          id: 1001,
          title: 'Samsung Galaxy S24 Ultra 256GB Titanium Black',
          vendor: 'Samsung',
          handle: 'samsung-s24-ultra-256gb',
          variants: [{ price: '1580000', available: true }],
        },
      ],
    }),
    'https://kigaligear.myshopify.com/products.json',
    'RWF',
    'RW',
  );
  assert.equal(shopifyItems.length, 1);
  assert.equal(shopifyItems[0].price, 1580000);

  // WooCommerce Store API payload parsing (minor units = 2)
  const wooItems = parseMerchantIntegrationPayload(
    'woocommerce',
    JSON.stringify([
      {
        id: 2002,
        name: 'MacBook Pro 14 M3 512GB',
        permalink: 'https://shop.nairobi.co.ke/product/macbook-pro-14-m3',
        is_in_stock: true,
        prices: {
          price: '24500000',
          currency_code: 'KES',
          currency_minor_unit: 2,
        },
      },
    ]),
    'https://shop.nairobi.co.ke/wp-json/wc/store/v1/products',
    'KES',
    'KE',
  );
  assert.equal(wooItems.length, 1);
  assert.equal(wooItems[0].price, 245000);
  assert.equal(wooItems[0].currency, 'KES');

  // Authorised JSON feed parsing + repository sync deduplication
  const { repo, cleanup } = createTempRepo();
  try {
    const vendorUser = await repo.getUserByEmail('vendor@kigalitech.rw');
    assert.ok(vendorUser);
    const integration = await repo.upsertVendorIntegration({
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      platform: 'authorized_json_feed',
      label: 'Kigali Tech Authorised JSON',
      endpointUrl: 'https://kigalitech.rw/feeds/products.json',
      syncFrequencyMinutes: 120,
      isEnabled: true,
    });
    assert.equal(integration.platform, 'authorized_json_feed');

    const jsonItems = parseMerchantIntegrationPayload(
      'authorized_json_feed',
      JSON.stringify({
        items: [
          {
            title: 'Anker 737 Power Bank 24000mAh',
            brand: 'Anker',
            price: 185000,
            currency: 'RWF',
            url: 'https://kigalitech.rw/anker-737',
            stockQuantity: 12,
          },
        ],
      }),
      'https://kigalitech.rw/feeds/products.json',
      'RWF',
      'RW',
    );

    const firstSync = await repo.recordVendorIntegrationSync({
      integrationId: integration.id,
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      items: jsonItems,
    });
    assert.equal(firstSync.importedCount, 1);
    assert.equal(firstSync.duplicatesSkipped, 0);

    // Re-syncing the same product skips duplicate cleanly
    const secondSync = await repo.recordVendorIntegrationSync({
      integrationId: integration.id,
      ownerUserId: vendorUser.id,
      ownerEmail: vendorUser.email,
      items: jsonItems,
    });
    assert.equal(secondSync.importedCount, 0);
    assert.equal(secondSync.duplicatesSkipped, 1);
  } finally {
    cleanup();
  }
});

test('Vendor upload validator enforces magic bytes, size caps, private doc flag, and path confinement', () => {
  const createdFiles: string[] = [];
  try {
    // Valid PNG logo
    const logo = saveValidatedVendorUpload({
      purpose: 'logo',
      fileName: 'store-logo.png',
      mimeType: 'image/png',
      dataBase64: VALID_PNG_BASE64,
    });
    assert.equal(logo.mimeType, 'image/png');
    assert.ok(logo.storedFileName.startsWith('logo_'));
    const resolvedLogo = resolveSafeUploadFile(logo.storedFileName);
    assert.ok(resolvedLogo);
    assert.equal(resolvedLogo.isDocument, false);
    createdFiles.push(resolvedLogo.filePath);

    // Valid PDF verification document -> marked isDocument: true
    const pdfDoc = saveValidatedVendorUpload({
      purpose: 'document',
      fileName: 'rdb_certificate.pdf',
      mimeType: 'application/pdf',
      dataBase64: VALID_PDF_BASE64,
    });
    assert.equal(pdfDoc.mimeType, 'application/pdf');
    assert.ok(pdfDoc.storedFileName.startsWith('doc_'));
    const resolvedDoc = resolveSafeUploadFile(pdfDoc.storedFileName);
    assert.ok(resolvedDoc);
    assert.equal(resolvedDoc.isDocument, true);
    createdFiles.push(resolvedDoc.filePath);

    // Valid PNG uploaded as verification document -> STILL marked isDocument: true (private!)
    const imgDoc = saveValidatedVendorUpload({
      purpose: 'document',
      fileName: 'tax_cert_scan.png',
      mimeType: 'image/png',
      dataBase64: VALID_PNG_BASE64,
    });
    const resolvedImgDoc = resolveSafeUploadFile(imgDoc.storedFileName);
    assert.ok(resolvedImgDoc);
    assert.equal(resolvedImgDoc.isDocument, true);
    createdFiles.push(resolvedImgDoc.filePath);

    // Reject SVG / HTML XSS disguised as image
    assert.throws(
      () =>
        saveValidatedVendorUpload({
          purpose: 'logo',
          fileName: 'evil.svg',
          mimeType: 'image/svg+xml',
          dataBase64: Buffer.from('<svg onload="alert(1)"></svg>').toString('base64'),
        }),
      /SVG\/HTML\/scripts are blocked/i,
    );

    // Reject spoofed MIME header (declares image/png but payload is HTML)
    assert.throws(
      () =>
        saveValidatedVendorUpload({
          purpose: 'product',
          fileName: 'fake.png',
          mimeType: 'image/png',
          dataBase64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64'),
        }),
      /do not match an allowed/i,
    );

    // Reject >2 MB file
    const oversized = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(2 * 1024 * 1024 + 32, 0),
    ]);
    assert.throws(
      () =>
        saveValidatedVendorUpload({
          purpose: 'product',
          fileName: 'huge.png',
          mimeType: 'image/png',
          dataBase64: oversized.toString('base64'),
        }),
      /2 MB maximum size limit/i,
    );

    // Reject path traversal
    assert.equal(resolveSafeUploadFile('../package.json'), null);
    assert.equal(resolveSafeUploadFile('../../etc/passwd'), null);
    assert.equal(resolveSafeUploadFile('logo_123.html'), null);
  } finally {
    for (const filePath of createdFiles) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
  }
});

test('Vendor analytics computes views, search appearances, clicks, price comparison rank, and inventory status', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const vendorUser = await repo.getUserByEmail('vendor@kigalitech.rw');
    assert.ok(vendorUser);

    const profile = await repo.getUserProfileData(vendorUser.id);
    assert.ok(profile?.vendor && profile.store);

    const overview = await repo.getAdminOverview();
    const vendorListings = overview.listings.filter(
      (l) => l.storeId === profile.store?.id || l.sellerId === profile.vendor?.id,
    );
    assert.ok(vendorListings.length > 0);
    const targetListing = vendorListings[0];

    // Trigger real search appearance, product view, and customer clicks
    await repo.searchProducts({ q: 'Samsung', currency: 'RWF' });
    await repo.getProductDetail(targetListing.productId, 'RWF');
    await repo.recordListingClick(targetListing.id);
    await repo.recordListingClick(targetListing.id);

    // Set listing low stock to verify inventory alerts
    await repo.updateVendorListing({
      listingId: targetListing.id,
      actorUserId: vendorUser.id,
      isAdmin: false,
      stockQuantity: 2,
    });

    const analytics = await repo.getVendorAnalytics(vendorUser.id);
    assert.ok(analytics, 'Analytics report should be returned');
    assert.ok(analytics.totals.productViews >= 1, 'Should record product views');
    assert.ok(analytics.totals.searchAppearances >= 1, 'Should record search appearances');
    assert.ok(analytics.totals.customerClicks >= 2, 'Should record customer clicks');
    assert.ok(analytics.inventoryStatus.lowStock >= 1, 'Should detect low-stock listings');
    assert.ok(analytics.popularProducts.length > 0, 'Should compute popular products');

    const trackedRow = analytics.popularProducts.find((p) => p.listingId === targetListing.id);
    assert.ok(trackedRow);
    assert.ok(trackedRow.customerClicks >= 2);
    assert.ok(
      trackedRow.priceRank !== null &&
        trackedRow.priceRank >= 1 &&
        trackedRow.priceRank <= trackedRow.totalCompetingOffers,
    );
    assert.ok(analytics.inventoryAlerts.some((a) => a.listingId === targetListing.id));
  } finally {
    cleanup();
  }
});
