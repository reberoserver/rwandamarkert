export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'vendor'
  | 'customer'
  | 'market_researcher';

// Launch countries plus extensible string country codes so new African markets require zero schema refactoring
export type LaunchCountryCode = 'RW' | 'KE' | 'UG' | 'TZ' | 'BI' | 'CD';
export type CountryCode = LaunchCountryCode | (string & {});

export type CurrencyCode = 'RWF' | 'USD' | 'KES' | 'UGX' | 'TZS' | 'BIF' | 'CDF' | (string & {});

export type ProductCondition = 'new' | 'refurbished' | 'used';
export type AvailabilityStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'unavailable';
export type DataProvenance = 'verified_vendor' | 'authorized_feed' | 'demo_catalog';
export type PurchaseChannel = 'external_seller' | 'internal_checkout';
export type ListingType = 'local_stock' | 'cross_border' | 'international_import' | 'authorized_feed';

export type ConnectorAccessMode =
  | 'official_api'
  | 'authorized_feed'
  | 'xml_feed'
  | 'authorized_public'
  | 'csv_import'
  | 'shopify_integration'
  | 'woocommerce_integration'
  | 'merchant_feed'
  | 'vendor_portal';

export type ConnectorHealthStatus = 'active' | 'paused' | 'unavailable' | 'error';

export type ConnectorAuthorizationStatus =
  | 'authorized'
  | 'awaiting_authorization'
  | 'restricted'
  | 'demo_only';

export type ConnectorExtractionFormat =
  | 'official_api_json'
  | 'json_feed'
  | 'xml_feed'
  | 'json_ld'
  | 'shopify_json'
  | 'woocommerce_store'
  | 'csv_url'
  | 'merchant_feed'
  | 'vendor_portal';

export interface ConnectorAuthConfig {
  type: 'none' | 'bearer_env' | 'header_env' | 'query_env' | 'basic_env';
  headerName?: string;
  queryParamName?: string;
  envVarName?: string;
  configured?: boolean;
}

export interface ConnectorExtractionConfig {
  format: ConnectorExtractionFormat;
  itemsPath?: string;
  titleField?: string;
  priceField?: string;
  currencyField?: string;
  urlField?: string;
  idField?: string;
  imageField?: string;
  availabilityField?: string;
  descriptionField?: string;
  brandField?: string;
  categoryField?: string;
  conditionField?: string;
  sellerField?: string;
}

export interface ConnectorComplianceAudit {
  operationalStatus: 'operational' | 'limited' | 'unreachable' | 'unknown';
  operationalNote: string;
  hasOfficialApi: boolean;
  officialApiNote: string;
  hasAffiliateProgram: boolean;
  affiliateProgramNote: string;
  hasMerchantFeeds: boolean;
  merchantFeedsNote: string;
  writtenPermissionRequired: boolean;
  automatedCollectionPermitted: boolean;
  imagesAndDescriptionsPolicy: 'permitted' | 'with_permission' | 'restricted';
  referralUrlsPolicy: 'permitted' | 'affiliate_only' | 'with_permission' | 'restricted';
  authorizationStatus: ConnectorAuthorizationStatus;
  recommendedIntegrationPath: string;
  lastReviewedAt: string;
}

export interface CountryTaxImportConfig {
  vatRatePercent: number;
  importDutyPercent: number;
  clearingFeeUsd: number;
  taxLabel: string;
}

export interface CountryRegion {
  code: CountryCode;
  name: string;
  defaultCurrency: CurrencyCode;
  supportedCurrencies: CurrencyCode[];
  isEnabled: boolean;
  launchPhase: string;
  dialCode: string;
  sortOrder: number;
  taxConfig: CountryTaxImportConfig;
  deliveryNotes: string;
}

export interface DeliveryDestination {
  id: string;
  countryCode: CountryCode;
  cityOrZone: string;
  regionType: 'domestic' | 'cross_border' | 'international_hub';
  baseShippingFee: number;
  currencyCode: CurrencyCode;
  estimatedDaysMin: number;
  estimatedDaysMax: number;
  carrierName: string;
  cashOnDelivery: boolean;
  isActive: boolean;
}

export interface CurrencyInfo {
  code: CurrencyCode;
  name: string;
  symbol: string;
  decimalPlaces: number;
  rateFromRwf: number; // 1 RWF = rateFromRwf * currency
  source: string;
  updatedAt: string;
}

export interface FxProviderConfig {
  id: string;
  providerName: string;
  endpointUrl: string;
  baseCurrency: CurrencyCode;
  refreshIntervalMinutes: number;
  authHeaderEnv?: string;
  isEnabled: boolean;
  lastSyncAt: string | null;
  lastStatus: 'healthy' | 'stale' | 'error' | 'configured';
  lastError: string | null;
}

export interface FxRateHistoryEntry {
  id: string;
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  rate: number;
  providerName: string;
  fetchedAt: string;
}

export interface AdminCountryScope {
  userId: string;
  countryCode: CountryCode | '*';
  canManageSettings: boolean;
  canModerateListings: boolean;
  canVerifyVendors: boolean;
  canManageConnectors: boolean;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  sortOrder: number;
}

export interface UserAccount {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: UserRole;
  countryCode: CountryCode;
  preferredCurrency: CurrencyCode;
  countryScopes?: AdminCountryScope[];
  isActive: boolean;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  countryCode: CountryCode;
  preferredCurrency: CurrencyCode;
  countryScopes?: AdminCountryScope[];
  isActive: boolean;
  createdAt: string;
}

export type VendorVerificationStatus = 'pending' | 'verified' | 'rejected' | 'suspended' | 'approved';

export type ListingVisibilityTier = 'standard' | 'priority' | 'featured' | 'enterprise_spotlight';

export interface VendorVerificationDocument {
  id: string;
  label?: string;
  documentType: 'business_registration' | 'tax_certificate' | 'owner_id' | 'national_id' | 'trade_license' | 'other';
  fileName: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface Vendor {
  id: string;
  ownerUserId: string;
  businessName: string;
  registrationNumber: string;
  taxId?: string;
  contactEmail: string;
  contactPhone: string;
  countryCode: CountryCode;
  defaultCurrency?: CurrencyCode;
  supportedCountries: CountryCode[];
  crossBorderEnabled: boolean;
  city: string;
  businessAddress?: string;
  productCategoryIds?: string[];
  logoUrl?: string;
  verificationDocuments?: VendorVerificationDocument[];
  verificationStatus: VendorVerificationStatus;
  verificationNote?: string | null;
  verifiedAt?: string | null;
  verifiedByEmail?: string | null;
  internalCheckoutEnabled: boolean;
  subscriptionPlanId: string;
  subscriptionStatus?: 'trial' | 'trialing' | 'active' | 'past_due' | 'canceled';
  trialEndsAt?: string | null;
  createdAt: string;
}

export interface Store {
  id: string;
  vendorId: string;
  name: string;
  slug: string;
  description: string;
  websiteUrl: string;
  logoUrl?: string;
  businessAddress?: string;
  contactEmail?: string;
  contactPhone?: string;
  productCategoryIds?: string[];
  locationLabel: string;
  countryCode: CountryCode;
  defaultCurrency?: CurrencyCode;
  deliveryDestinations: string[];
  isActive: boolean;
  isApproved?: boolean;
  approvedAt?: string | null;
  createdAt: string;
}

export interface ProductVariantOption {
  id: string;
  sku: string;
  label: string;
  color?: string;
  storage?: string;
  ram?: string;
  size?: string;
  weight?: string;
  packaging?: string;
  price: number;
  stockQuantity: number;
  imageUrl?: string;
}

export type VendorIntegrationPlatform = 'woocommerce' | 'shopify' | 'authorized_json_feed' | 'json_feed';

export interface VendorIntegration {
  id: string;
  vendorId: string;
  storeId: string;
  platform: VendorIntegrationPlatform;
  label: string;
  endpointUrl: string;
  authHeaderEnv?: string;
  syncFrequencyMinutes: number;
  isEnabled: boolean;
  lastSyncAt: string | null;
  lastStatus: 'never_synced' | 'ok' | 'error' | 'configured' | 'synced';
  lastError: string | null;
  importedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  canonicalSlug: string;
  name: string;
  brand: string;
  manufacturer?: string;
  modelCode: string;
  gtin?: string;
  color?: string;
  sizeLabel?: string;
  packaging?: string;
  normalizedSpecsKey: string;
  categoryId: string;
  description: string;
  images: string[];
  specs: Record<string, string>;
  searchCount: number;
  viewCount: number;
  isApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductListing {
  id: string;
  productId: string;
  sellerId?: string;
  marketplaceId: string;
  storeId?: string;
  externalListingId?: string;
  sellerName: string;
  sellerLocation: string;
  countryCode: CountryCode;
  sellerCountryCode: CountryCode;
  availableCountries: CountryCode[];
  deliveryDestinations: string[];
  listingType: ListingType;
  rawTitle: string;
  manufacturer?: string;
  gtin?: string;
  modelNumber?: string;
  color?: string;
  sizeLabel?: string;
  packaging?: string;
  productUrl: string;
  imageUrl?: string;
  condition: ProductCondition;
  availability: AvailabilityStatus;
  stockQuantity: number | null;
  currentPrice: number;
  originalPrice: number | null;
  currencyCode: CurrencyCode;
  dataProvenance: DataProvenance;
  purchaseChannel: PurchaseChannel;
  isSponsored: boolean;
  isApproved: boolean;
  isReported?: boolean;
  reportReason?: string;
  clickCount?: number;
  searchAppearances?: number;
  variants?: ProductVariantOption[];
  freeShippingEligible?: boolean;
  rwandaShippingStatus?: RwandaShippingStatus;
  shippingCost?: number | null;
  shippingCurrency?: CurrencyCode;
  shippingVerifiedAt?: string;
  affiliateUrl?: string;
  supplierPrice?: number;
  supplierCurrency?: CurrencyCode;
  markupPercent?: number;
  affiliateCommissionRate?: number | null;
  fxRateUsed?: number | null;
  fxConvertedAt?: string | null;
  estimatedDeliveryMinDays?: number | null;
  estimatedDeliveryMaxDays?: number | null;
  sellerRating?: number | null;
  reviewCount?: number | null;
  lastVerifiedAt: string;
  lastScannedAt: string;
  createdAt: string;
}

export interface PriceHistoryEntry {
  id: string;
  listingId: string;
  productId: string;
  countryCode: CountryCode;
  previousPrice: number | null;
  newPrice: number;
  price: number;
  originalCurrency: CurrencyCode;
  currencyCode: CurrencyCode;
  normalizedCurrency: CurrencyCode;
  normalizedRwf: number;
  normalizedUsd?: number;
  fxRateSnapshot?: number;
  source: string;
  availabilityBefore?: AvailabilityStatus | null;
  availabilityAfter?: AvailabilityStatus | null;
  recordedAt: string;
}

export interface ProductMatchRecord {
  id: string;
  canonicalProductId: string;
  listingId: string;
  candidateTitle: string;
  confidenceScore: number;
  imageSimilarity?: number | null;
  matchMethod: 'gemini_ai' | 'deterministic_spec' | 'manual_admin';
  status: 'approved' | 'pending_review' | 'rejected';
  rationale: string;
  reviewedByEmail?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface MarketplaceConnector {
  id: string;
  slug: string;
  name: string;
  baseUrl: string;
  endpointUrl: string;
  countryCode: CountryCode;
  accessMode: ConnectorAccessMode;
  status: ConnectorHealthStatus;
  statusNote: string;
  robotsTxtRespected: boolean;
  scanIntervalMinutes: number;
  maxProductsPerScan: number;
  maxRequestsPerMinute: number;
  autoRetry: boolean;
  maxRetries?: number;
  retryBackoffSeconds?: number;
  isEnabled: boolean;
  isDemoSource?: boolean;
  importedProductCount?: number;
  authConfig: ConnectorAuthConfig;
  extractionConfig: ConnectorExtractionConfig;
  compliance?: ConnectorComplianceAudit;
  lastScanAt: string | null;
  lastSuccessAt: string | null;
  lastTestedAt?: string | null;
  lastTestPassed?: boolean;
  lastError: string | null;
  consecutiveFailures: number;
}

export interface ScanLogEntry {
  id: string;
  scanJobId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  createdAt: string;
}

export type ScanJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'unavailable'
  | 'failed'
  | 'cancelled';

export interface ScanJob {
  id: string;
  connectorId: string;
  connectorName: string;
  status: ScanJobStatus;
  triggerSource: 'manual' | 'scheduler' | 'cli';
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  timeoutMs: number;
  cancelRequested: boolean;
  productsDiscovered: number;
  productsUpdated: number;
  priceChangesDetected: number;
  stockChangesDetected: number;
  duplicatesSkipped: number;
  unavailableMarked: number;
  startedAt: string;
  finishedAt: string | null;
  logs: ScanLogEntry[];
}

export interface FavoriteItem {
  id: string;
  userId: string;
  productId: string;
  createdAt: string;
}

export interface PriceAlertItem {
  id: string;
  userId: string;
  productId: string;
  targetPrice: number;
  currencyCode: CurrencyCode;
  isActive: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface SearchRecord {
  id: string;
  queryText: string;
  countryCode: CountryCode;
  resultsCount: number;
  searchedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  notificationType: 'price_drop' | 'scan_alert' | 'vendor_status' | 'order_update';
  isRead: boolean;
  createdAt: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  targetAudience: string;
  monthlyPriceRwf: number;
  maxListings: number;
  csvBulkImport: boolean;
  marketIntelAccess: boolean;
  commissionRatePercent: number;
  tier?: 'free_trial' | 'basic' | 'professional' | 'enterprise';
  listingVisibility?: ListingVisibilityTier;
  trialDays?: number;
  feedIntegrationsEnabled?: boolean;
  maxVariantsPerProduct?: number;
  isActive?: boolean;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerUserId: string;
  vendorId: string;
  countryCode?: CountryCode;
  status: 'pending' | 'paid' | 'processing' | 'shipped' | 'delivered' | 'refunded';
  subtotalAmount: number;
  shippingFeeAmount?: number;
  taxAndDutyAmount?: number;
  commissionAmount: number;
  totalAmount: number;
  currencyCode: CurrencyCode;
  shippingAddress: string;
  paymentProvider: string;
  items: {
    listingId: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface SystemSettings {
  platformName: string;
  tagline: string;
  defaultCommissionPercent: number;
  sponsoredPlacementEnabled: boolean;
  internalCheckoutEnabled: boolean;
  schedulerEnabled: boolean;
  activeAdBannerText: string;
}

export interface PriceAnalyticsSummary {
  cheapestListingId: string | null;
  cheapestPrice: number | null;
  averagePrice: number | null;
  highestPrice: number | null;
  priceSpreadPercent: number;
  outlierListingIds: string[];
  targetCurrency: CurrencyCode;
  localOfferCount?: number;
  deliverableOfferCount?: number;
}

export interface LandedCostEstimate {
  itemPriceDisplay: number;
  shippingFeeDisplay: number;
  importDutyDisplay: number;
  vatDisplay: number;
  clearingFeeDisplay: number;
  totalLandedDisplay: number;
  currencyCode: CurrencyCode;
  isCrossBorder: boolean;
  taxLabel: string;
}

export interface ConnectorTestResult {
  connectorId: string;
  connectorName: string;
  testMode?: 'live_dry_run' | 'authorized_sample_payload';
  adapterUsed?: string;
  reachable: boolean;
  healthStatus: ConnectorHealthStatus;
  robotsAllowed: boolean;
  robotsReason: string;
  httpStatus: number | null;
  contentType: string | null;
  extractedCount: number;
  sampleItems: {
    externalId: string;
    title: string;
    price: number;
    currency: CurrencyCode;
    availability: AvailabilityStatus;
    productUrl: string;
  }[];
  message: string;
  testedAt: string;
}

// ============================================================================
// INTERNATIONAL IMPORTS MODULE (Affiliate Discovery & Cross-Border Estimator)
// ============================================================================

export type EastAfricaImportCountry = 'RW' | 'KE' | 'UG' | 'TZ' | 'BI' | 'CD';

export type InternationalSupplierType =
  | 'aliexpress_iop'
  | 'authorized_affiliate_feed'
  | 'demo_reference';

export type InternationalSupplierStatus =
  | 'active'
  | 'awaiting_credentials'
  | 'paused'
  | 'error';

export interface InternationalSupplierCapabilities {
  officialApis: string[];
  productFeedsAvailable: boolean;
  affiliateLinksSupported: boolean;
  productSearchSupported: boolean;
  imageUsagePolicy: string;
  shippingFieldsAvailable: string[];
  authorizationRequirements: string;
}

export interface InternationalSupplierCredentialStatus {
  appKeyEnvVar: string;
  appSecretEnvVar: string;
  trackingIdEnvVar: string;
  appKeyConfigured: boolean;
  appSecretConfigured: boolean;
  trackingIdConfigured: boolean;
  allCredentialsConfigured: boolean;
  missingEnvVars: string[];
}

export interface InternationalSupplier {
  id: string;
  slug: string;
  name: string;
  supplierType: InternationalSupplierType;
  portalUrl: string;
  apiGatewayUrl: string;
  endpointUrl: string;
  isEnabled: boolean;
  isDemo: boolean;
  status: InternationalSupplierStatus;
  statusNote: string;
  credentialConfig: InternationalSupplierCredentialStatus;
  capabilities: InternationalSupplierCapabilities;
  productCount: number;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface InternationalCategory {
  id: string;
  slug: string;
  name: string;
  aliexpressCategoryId?: string | null;
  isActive: boolean;
  displayOrder: number;
}

export type RwandaShippingStatus =
  | 'FREE_TO_RWANDA'
  | 'PAID_SHIPPING'
  | 'SHIPPING_UNAVAILABLE'
  | 'SHIPPING_UNVERIFIED';

export interface InternationalShippingOption {
  destinationCountry: EastAfricaImportCountry;
  shipsToDestination: boolean;
  shippingVerified: boolean;
  shippingCost: number | null;
  shippingCurrency: CurrencyCode;
  freeShippingEligible: boolean;
  freeShippingCondition: string | null;
  freeShippingMinOrderUsd: number | null;
  freeShippingMinQuantity?: number | null;
  deliveryRestrictions?: string | null;
  rwandaShippingStatus?: RwandaShippingStatus;
  estimatedDeliveryMinDays: number | null;
  estimatedDeliveryMaxDays: number | null;
  carrierOrMethod: string;
  isFastDelivery: boolean;
  lastVerifiedAt: string;
}

export interface SweepVariantOption {
  sku?: string;
  color?: string;
  size?: string;
  supplierPrice?: number;
  stockQuantity?: number;
  imageUrl?: string;
  available?: boolean;
}

export interface InternationalImportProduct {
  id: string;
  externalProductId: string;
  supplierId: string;
  supplierName: string;
  isDemo: boolean;
  title: string;
  description: string;
  imageUrl: string;
  images?: string[];
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  originalPrice: number;
  originalCurrency: CurrencyCode;
  supplierPrice?: number;
  supplierCurrency?: CurrencyCode;
  markupPercent?: number;
  markupAmount?: number;
  displayedPrice?: number;
  rwandaShippingStatus?: RwandaShippingStatus;
  affiliateCommissionRate?: number | null;
  affiliateCommissionAmount?: number | null;
  fxRateUsed?: number | null;
  fxConvertedAt?: string | null;
  qualityScore?: number | null;
  estimatedLandedCostUsd?: number | null;
  sellerName?: string | null;
  sellerRating?: number | null;
  sku?: string | null;
  gtin?: string | null;
  variants?: SweepVariantOption[];
  availableSizes?: string[];
  availableColors?: string[];
  stockQuantity?: number | null;
  isSweepImported?: boolean;
  isPublished?: boolean;
  markethubProductId?: string | null;
  markethubListingId?: string | null;
  sweepItemId?: string | null;
  brand?: string;
  productUrl: string;
  affiliateUrl: string;
  availability: AvailabilityStatus;
  rating: number | null;
  orderVolume: number | null;
  lastVerifiedAt: string;
  shippingOptions: Partial<Record<EastAfricaImportCountry, InternationalShippingOption>>;
}

export interface InternationalCountryImportConfig {
  countryCode: EastAfricaImportCountry;
  countryName: string;
  defaultCurrency: CurrencyCode;
  isEnabled: boolean;
  importDutyPercent: number;
  vatPercent: number;
  otherFeesUsd: number;
  otherFeesLabel: string;
  deMinimisThresholdUsd: number;
  taxAuthorityLabel: string;
  customsNotes: string;
  updatedAt: string;
}

export interface InternationalLandedCostBreakdown {
  productPriceConverted: number;
  shippingCostConverted: number;
  shippingCostKnown: boolean;
  estimatedDutyConverted: number;
  estimatedTaxConverted: number;
  otherFeesConverted: number;
  totalIndicativeCostConverted: number;
  currencyCode: CurrencyCode;
  dutyRatePercent: number;
  taxRatePercent: number;
  otherFeesLabel: string;
  disclaimer: string;
}

export interface InternationalCatalogItem {
  product: InternationalImportProduct;
  supplier: {
    id: string;
    name: string;
    slug: string;
    isDemo: boolean;
    portalUrl: string;
  };
  shipping: InternationalShippingOption;
  convertedPrice: number;
  displayCurrency: CurrencyCode;
  landedCost: InternationalLandedCostBreakdown;
  valueScore: number;
}

export interface InternationalSyncLog {
  id: string;
  supplierId: string;
  supplierName: string;
  destinationCountry: EastAfricaImportCountry | 'ALL';
  status: 'completed' | 'missing_credentials' | 'failed' | 'dry_run';
  productsSynced: number;
  message: string;
  actorEmail: string;
  createdAt: string;
}

// ============================================================================
// Regional Price Comparison, Price History & Market Intelligence Types
// ============================================================================

export type RegionalComparisonMarketKey = 'RW' | 'KE' | 'UG' | 'TZ' | 'INTL' | 'OTHER';

export interface OfferComparabilityAssessment {
  directlyComparable: boolean;
  equivalenceTier: 'direct_match' | 'landed_cost_adjusted' | 'not_directly_equivalent';
  differences: string[];
  note: string;
}

export interface RegionalComparisonOffer {
  id: string;
  sourceKind: 'regional_listing' | 'international_import';
  marketBucket: RegionalComparisonMarketKey;
  sellerName: string;
  sellerLocation: string;
  sellerCountryCode: CountryCode;
  sellerCountryName: string;
  listingType: ListingType;
  condition: ProductCondition;
  availability: AvailabilityStatus;
  stockQuantity: number | null;
  originalPrice: number;
  originalCurrency: CurrencyCode;
  convertedPrice: number;
  displayCurrency: CurrencyCode;
  deliveryCostConverted: number | null;
  deliveryCostKnown: boolean;
  deliveryEtaLabel: string;
  estimatedLandedCostConverted: number | null;
  estimatedDutyConverted: number;
  estimatedTaxConverted: number;
  estimatedClearingConverted: number;
  landedCostDisclaimer: string | null;
  lastVerifiedAt: string;
  firstSeenAt: string;
  dataProvenance: DataProvenance;
  isVerifiedSeller: boolean;
  isDemo: boolean;
  purchaseChannel: PurchaseChannel;
  productUrl: string;
  affiliateUrl?: string;
  matchConfidence: number;
  comparability: OfferComparabilityAssessment;
}

export interface RegionalComparisonBucketSummary {
  bucket: RegionalComparisonMarketKey;
  label: string;
  offerCount: number;
  verifiedOfferCount: number;
  cheapestItemPriceConverted: number | null;
  cheapestLandedPriceConverted: number | null;
  averageItemPriceConverted: number | null;
}

export interface StockChangeEvent {
  id: string;
  listingId: string;
  source: string;
  countryCode: CountryCode;
  fromStatus: AvailabilityStatus;
  toStatus: AvailabilityStatus;
  recordedAt: string;
}

export interface PriceHistorySummary {
  currencyCode: CurrencyCode;
  currentPrice: number | null;
  previousPrice: number | null;
  priceChangeAmount: number | null;
  priceChangePercent: number | null;
  lowestRecordedPrice: number | null;
  highestRecordedPrice: number | null;
  trendDirection: 'falling' | 'rising' | 'stable' | 'insufficient_data';
  firstSeenAt: string | null;
  lastCheckedAt: string | null;
  snapshotCount: number;
  stockChanges: StockChangeEvent[];
}

export interface RegionalProductComparison {
  product: Product;
  destinationCountry: CountryCode;
  destinationCountryName: string;
  displayCurrency: CurrencyCode;
  buckets: RegionalComparisonBucketSummary[];
  offers: RegionalComparisonOffer[];
  cheapestVerifiedOfferId: string | null;
  cheapestVerifiedPrice: number | null;
  highestVerifiedOfferId: string | null;
  highestVerifiedPrice: number | null;
  averageMarketPrice: number | null;
  directEquivalentCount: number;
  nonEquivalentCount: number;
  equivalencePolicyNote: string;
  historySummary: PriceHistorySummary;
}

export interface MarketIntelligenceProductItem {
  product: Product;
  sellerCount: number;
  verifiedSellerCount: number;
  cheapestVerifiedSellerName: string | null;
  cheapestVerifiedSellerCountry: CountryCode | null;
  cheapestVerifiedPrice: number | null;
  highestVerifiedSellerName: string | null;
  highestVerifiedPrice: number | null;
  averageMarketPrice: number | null;
  priceSpreadPercent: number;
  priceChangePercent: number | null;
  trendDirection: 'falling' | 'rising' | 'stable' | 'insufficient_data';
  firstSeenAt: string | null;
  lastCheckedAt: string | null;
  demandScore: number;
  lowStockOfferCount: number;
  totalStockUnits: number | null;
  limitedStockReason: string | null;
}

export interface MarketIntelligenceOverview {
  countryCode: CountryCode | 'ALL';
  displayCurrency: CurrencyCode;
  cheapestVerifiedHighlights: MarketIntelligenceProductItem[];
  fallingPrices: MarketIntelligenceProductItem[];
  risingPrices: MarketIntelligenceProductItem[];
  risingDemand: MarketIntelligenceProductItem[];
  limitedStock: MarketIntelligenceProductItem[];
  allProducts: MarketIntelligenceProductItem[];
  summary: {
    trackedProducts: number;
    verifiedSellerOffers: number;
    fallingCount: number;
    risingCount: number;
    limitedStockCount: number;
  };
}

// ============================================================================
// Vendor Portal Analytics Types
// ============================================================================

export interface VendorProductPerformanceItem {
  listingId: string;
  productId: string;
  title: string;
  productName: string;
  currencyCode: CurrencyCode;
  currentPrice: number;
  stockQuantity: number | null;
  availability: AvailabilityStatus;
  variantCount: number;
  views: number;
  searchAppearances: number;
  customerClicks: number;
  competingOfferCount: number;
  totalCompetingOffers: number;
  priceRank: number | null;
  pricePositionLabel: 'cheapest' | 'competitive' | 'above_average' | 'sole_seller';
  marketCheapestPrice: number | null;
  marketAveragePrice: number | null;
  priceDeltaVsCheapestPercent: number | null;
  deltaVsCheapestPercent: number | null;
}

export interface VendorAnalyticsReport {
  vendorId: string;
  storeId: string | null;
  countryCode: CountryCode;
  currencyCode: CurrencyCode;
  totals: {
    productViews: number;
    searchAppearances: number;
    customerClicks: number;
    activeListings: number;
    maxListings: number;
    listingUtilizationPercent: number;
    cheapestPositions: number;
    inStockCount: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  pricePositionSummary: {
    cheapestCount: number;
    comparedProductsCount: number;
  };
  inventoryStatus: {
    inStock: number;
    lowStock: number;
    outOfStock: number;
    totalUnits: number;
  };
  planUsage: {
    planId: string;
    planName: string;
    listingVisibility: ListingVisibilityTier;
    activeListings: number;
    maxListings: number;
  };
  popularProducts: VendorProductPerformanceItem[];
  pricePositions: VendorProductPerformanceItem[];
  inventoryAlerts: VendorProductPerformanceItem[];
}

// ============================================================================
// East African Retail Market-Intelligence Platform Types
// ============================================================================

export type DataQualityStatus = 'verified' | 'estimated' | 'insufficient_data' | 'stale';

export interface DataQualityMeta {
  status: DataQualityStatus;
  label: string;
  reason: string;
  verifiedCount: number;
  estimatedCount: number;
  totalObservations: number;
  lastObservedAt: string | null;
  isStale: boolean;
}

export type BusinessReportKey =
  | 'price_distribution'
  | 'average_selling_prices'
  | 'country_comparisons'
  | 'seller_rankings'
  | 'category_performance'
  | 'import_price_opportunities'
  | 'product_shortages'
  | 'price_movement_over_time';

export type BiSubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'pending_payment';

export interface BusinessIntelligencePlan {
  id: string;
  slug: string;
  name: string;
  targetAudience: string;
  monthlyPriceRwf: number;
  monthlyPriceUsd: number;
  reportsEnabled: boolean;
  csvExportEnabled: boolean;
  apiExportEnabled: boolean;
  maxCountries: number;
  historyWindowDays: number;
  features: string[];
  isActive: boolean;
}

export interface BusinessIntelligenceSubscription {
  id: string;
  userId: string;
  userEmail?: string;
  userFullName?: string;
  planId: string;
  planName?: string;
  organizationName: string;
  status: BiSubscriptionStatus;
  billingCycle: 'monthly' | 'annual';
  paymentProvider: string;
  paymentReference: string | null;
  startedAt: string;
  expiresAt: string | null;
  grantedByAdminEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessIntelAccessStatus {
  hasAccess: boolean;
  accessReason: 'admin' | 'bi_subscription' | 'vendor_paid_plan' | 'none';
  canExportCsv: boolean;
  planId: string | null;
  planName: string | null;
  expiresAt: string | null;
  subscription: BusinessIntelligenceSubscription | null;
  upgradeRequired: boolean;
}

export interface IntelligenceReportExport {
  id: string;
  userId: string | null;
  actorEmail: string;
  reportType: BusinessReportKey | 'all';
  countryCode: CountryCode | 'ALL';
  currencyCode: CurrencyCode;
  dateFrom: string | null;
  dateTo: string | null;
  rowCount: number;
  exportedAt: string;
}

export interface IntelligenceFilterParams {
  countryCode: CountryCode | 'ALL';
  displayCurrency: CurrencyCode;
  dateFrom: string | null;
  dateTo: string | null;
  verifiedOnly: boolean;
  staleAfterDays?: number;
}

// 10 Dashboard Pillars

export interface PopularProductByCountryItem {
  countryCode: CountryCode;
  countryName: string;
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  offerCount: number;
  verifiedOfferCount: number;
  totalClicks: number;
  totalSearchAppearances: number;
  searchInterest: number;
  lowestPrice: number | null;
  averagePrice: number | null;
  lastObservedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface SearchedCategoryInsight {
  categoryId: string;
  categoryName: string;
  matchedSearchEvents: number;
  cumulativeProductSearches: number;
  trackedProducts: number;
  activeListings: number;
  verifiedListings: number;
  shareOfSearchesPercent: number;
  lastSearchedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface PriceChangeInsightItem {
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  countryCode: CountryCode;
  listingId: string;
  sellerName: string;
  previousPriceDisplay: number;
  currentPriceDisplay: number;
  changeAmountDisplay: number;
  changePercent: number;
  snapshotCount: number;
  previousRecordedAt: string;
  latestRecordedAt: string;
  dataProvenance: DataProvenance;
  dataQuality: DataQualityMeta;
}

export interface ProductAvailabilityOverview {
  totalTrackedListings: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  unavailableCount: number;
  inStockRatePercent: number;
  verifiedCoveragePercent: number;
  recentStockTransitions: Array<{
    id: string;
    productId: string;
    productName: string;
    listingId: string;
    sellerName: string;
    countryCode: CountryCode;
    fromStatus: AvailabilityStatus;
    toStatus: AvailabilityStatus;
    recordedAt: string;
  }>;
  atRiskProducts: Array<{
    productId: string;
    productName: string;
    brand: string;
    countryCode: CountryCode;
    inStockOffers: number;
    lowStockOffers: number;
    outOfStockOffers: number;
    totalUnitsKnown: number | null;
    lastVerifiedAt: string | null;
    dataQuality: DataQualityMeta;
  }>;
  dataQuality: DataQualityMeta;
}

export interface SellerCompetitionItem {
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  activeListingCount: number;
  distinctSellerCount: number;
  verifiedSellerCount: number;
  countryCount: number;
  lowestPrice: number | null;
  highestPrice: number | null;
  averagePrice: number | null;
  priceSpreadPercent: number;
  competitionIntensity: 'high' | 'moderate' | 'low' | 'monopoly' | 'insufficient_data';
  lastVerifiedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface CrossCountryPriceCell {
  countryCode: CountryCode;
  countryName: string;
  offerCount: number;
  verifiedOfferCount: number;
  cheapestPrice: number | null;
  averagePrice: number | null;
  lastVerifiedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface CrossCountryPriceDifferenceItem {
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  cheapestCountryCode: CountryCode | null;
  cheapestPrice: number | null;
  priciestCountryCode: CountryCode | null;
  priciestPrice: number | null;
  crossBorderGapPercent: number | null;
  byCountry: CrossCountryPriceCell[];
  dataQuality: DataQualityMeta;
}

export interface ImportedProductTrendItem {
  id: string;
  sourceKind: 'international_catalog' | 'regional_import_listing';
  title: string;
  supplierOrSeller: string;
  categoryName: string;
  destinationCountry: CountryCode;
  originPriceConverted: number;
  shippingKnown: boolean;
  landedCostConverted: number | null;
  localVerifiedAvgPrice: number | null;
  priceAdvantagePercent: number | null;
  deliveryDaysLabel: string;
  orderVolume: number | null;
  rating: number | null;
  lastVerifiedAt: string;
  dataQuality: DataQualityMeta;
}

export interface BrandPopularityItem {
  brand: string;
  productCount: number;
  listingCount: number;
  verifiedListingCount: number;
  countryCount: number;
  searchInterest: number;
  totalClicks: number;
  averagePrice: number | null;
  lastObservedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface DemandTrendPoint {
  bucketDate: string;
  searchCount: number;
  priceSnapshotsCount: number;
}

export interface DemandTrendsSummary {
  totalSearchLogsInWindow: number;
  zeroResultSearchesInWindow: number;
  trackedProductSearchesTotal: number;
  topSearchQueries: Array<{
    queryText: string;
    countryCode: CountryCode | 'ALL';
    searchCount: number;
    avgResultsCount: number;
    lastSearchedAt: string;
  }>;
  timeSeries: DemandTrendPoint[];
  topDemandProducts: Array<{
    productId: string;
    productName: string;
    brand: string;
    categoryName: string;
    searchCount: number;
    viewCount: number;
    listingClicks: number;
    searchAppearances: number;
    lastUpdatedAt: string;
    dataQuality: DataQualityMeta;
  }>;
  dataQuality: DataQualityMeta;
}

export interface MarketIntelligenceDashboardPayload {
  generatedAt: string;
  filters: IntelligenceFilterParams;
  summary: {
    trackedProducts: number;
    activeListings: number;
    verifiedListings: number;
    estimatedOrDemoListings: number;
    staleListings: number;
    searchEventsInWindow: number;
    priceObservationsInWindow: number;
    activeCountriesCount: number;
  };
  dataQualityBreakdown: {
    verifiedCount: number;
    estimatedCount: number;
    insufficientDataCount: number;
    staleCount: number;
  };
  popularByCountry: PopularProductByCountryItem[];
  mostSearchedCategories: SearchedCategoryInsight[];
  fastRisingPrices: PriceChangeInsightItem[];
  fallingPrices: PriceChangeInsightItem[];
  productAvailability: ProductAvailabilityOverview;
  sellerCompetition: SellerCompetitionItem[];
  crossCountryPriceDifferences: CrossCountryPriceDifferenceItem[];
  importedProductTrends: ImportedProductTrendItem[];
  brandPopularity: BrandPopularityItem[];
  demandTrends: DemandTrendsSummary;
}

// 8 Paid Business Reports

export interface PriceDistributionReportRow {
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  sampleCount: number;
  verifiedSampleCount: number;
  minPrice: number | null;
  p25Price: number | null;
  medianPrice: number | null;
  averagePrice: number | null;
  p75Price: number | null;
  maxPrice: number | null;
  stdDev: number | null;
  lastObservedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface AverageSellingPriceReportRow {
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  countryScope: CountryCode | 'ALL';
  verifiedAvgPrice: number | null;
  allOffersAvgPrice: number | null;
  crossBorderAvgPrice: number | null;
  spreadPercent: number | null;
  offerCount: number;
  verifiedOfferCount: number;
  lastObservedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface CountryComparisonReportRow {
  countryCode: CountryCode;
  countryName: string;
  defaultCurrency: CurrencyCode;
  trackedProducts: number;
  activeListings: number;
  verifiedListings: number;
  verifiedSharePercent: number;
  averageItemPrice: number | null;
  medianItemPrice: number | null;
  inStockRatePercent: number;
  searchesInWindow: number;
  lastVerifiedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface SellerRankingReportRow {
  rank: number;
  sellerName: string;
  sellerCountryCode: CountryCode;
  dataProvenance: DataProvenance;
  activeListings: number;
  verifiedListings: number;
  productsCovered: number;
  cheapestPriceWins: number;
  avgPriceDeltaVsMarketPercent: number | null;
  inStockRatePercent: number;
  totalClicks: number;
  searchAppearances: number;
  lastVerifiedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface CategoryPerformanceReportRow {
  categoryId: string;
  categoryName: string;
  productCount: number;
  activeListings: number;
  verifiedListings: number;
  verifiedSharePercent: number;
  searchEventsInWindow: number;
  cumulativeSearches: number;
  averagePrice: number | null;
  lowOrOutStockCount: number;
  lastObservedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface ImportOpportunityReportRow {
  id: string;
  title: string;
  matchedProductId: string | null;
  supplierName: string;
  destinationCountry: CountryCode;
  productPriceConverted: number;
  shippingCostConverted: number | null;
  estimatedDutyAndTaxConverted: number | null;
  totalLandedCostConverted: number | null;
  localVerifiedAvgPrice: number | null;
  estimatedSavingsConverted: number | null;
  estimatedSavingsPercent: number | null;
  deliveryEtaDays: string;
  lastVerifiedAt: string;
  dataQuality: DataQualityMeta;
}

export interface ProductShortageReportRow {
  productId: string;
  productName: string;
  brand: string;
  categoryName: string;
  countryScope: CountryCode | 'ALL';
  totalOffers: number;
  inStockOffers: number;
  lowStockOffers: number;
  outOfStockOffers: number;
  totalKnownUnits: number | null;
  shortageReason: string;
  lastStockTransitionAt: string | null;
  lastVerifiedAt: string | null;
  dataQuality: DataQualityMeta;
}

export interface PriceMovementPoint {
  date: string;
  averageNormalizedPrice: number;
  minNormalizedPrice: number;
  maxNormalizedPrice: number;
  verifiedSnapshotCount: number;
  totalSnapshotCount: number;
}

export interface PriceMovementEventRow {
  id: string;
  productId: string;
  productName: string;
  countryCode: CountryCode;
  sellerName: string;
  previousPriceDisplay: number | null;
  newPriceDisplay: number;
  changePercent: number | null;
  source: string;
  recordedAt: string;
  dataQuality: DataQualityMeta;
}

export interface BusinessReportsPayload {
  generatedAt: string;
  filters: IntelligenceFilterParams;
  priceDistribution: PriceDistributionReportRow[];
  averageSellingPrices: AverageSellingPriceReportRow[];
  countryComparisons: CountryComparisonReportRow[];
  sellerRankings: SellerRankingReportRow[];
  categoryPerformance: CategoryPerformanceReportRow[];
  importPriceOpportunities: ImportOpportunityReportRow[];
  productShortages: ProductShortageReportRow[];
  priceMovementOverTime: {
    series: PriceMovementPoint[];
    events: PriceMovementEventRow[];
    dataQuality: DataQualityMeta;
  };
}

// ============================================================================
// Product Sweep & Auto-Publishing Types
// ============================================================================

export type SweepPublishMode = 'MANUAL_APPROVAL' | 'AUTO_PUBLISH';

export type SweepRoundingMode =
  | 'none'
  | 'nearest_whole'
  | 'nearest_10'
  | 'nearest_100'
  | 'psychological_99';

export type SweepSourcePlatform = 'aliexpress' | 'authorized_feed' | 'unsupported';

export type SweepSourceType = 'product' | 'store' | 'category' | 'collection' | 'feed' | 'monitor';

export type DiscoveryEngineStatus = 'RUNNING' | 'PAUSED' | 'NEEDS_CONFIGURATION';
export type SweepEngineStatus = DiscoveryEngineStatus;

export type DiscoveryRunTrigger = 'scheduler' | 'worker' | 'admin_manual' | 'api_retry';

export type DiscoveryRunStatus =
  | 'running'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'awaiting_credentials'
  | 'rate_limited'
  | 'paused';

export type DiscoveryWorkflowStage =
  | 'DISCOVERED'
  | 'VALIDATING'
  | 'VALIDATED'
  | 'PUBLISHED'
  | 'REVIEW_REQUIRED'
  | 'REJECTED';

export type SweepImportStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'rejected_shipping'
  | 'exception_review'
  | 'published'
  | 'unavailable';

export type SweepJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'awaiting_credentials'
  | 'blocked';

export interface RwandaShippingEvidence {
  destinationCountry: EastAfricaImportCountry;
  shipsToRwanda: boolean;
  shippingVerified: boolean;
  freeShippingEligible: boolean;
  shippingCost: number | null;
  shippingCurrency: CurrencyCode;
  shippingMethod: string;
  minOrderAmountUsd: number | null;
  minQuantity: number | null;
  variantEligible: boolean;
  estimatedDeliveryMinDays: number | null;
  estimatedDeliveryMaxDays: number | null;
  restrictions: string | null;
  verificationSource:
    | 'aliexpress_shipping_api'
    | 'aliexpress_product_api'
    | 'authorized_feed'
    | 'manual_url_check';
  checkedAt: string;
  reason: string;
}

export interface DiscoveryCategoryConfig {
  id: string;
  slug: string;
  name: string;
  aliexpressCategoryId: string;
  markethubCategorySlug: string;
  keywords: string;
  isEnabled: boolean;
  sortOrder: number;
  lastDiscoveredAt: string | null;
  lastItemCount: number;
  lastFreeRwandaCount: number;
}

export interface DiscoveryRunRecord {
  id: string;
  workerId: string;
  triggerSource: DiscoveryRunTrigger;
  idempotencyKey: string;
  status: DiscoveryRunStatus;
  lockExpiresAt: string;
  categoriesTotal: number;
  categoriesCompleted: number;
  discoveredCount: number;
  freeRwandaCount: number;
  rejectedShippingCount: number;
  importedCount: number;
  publishedCount: number;
  updatedCount: number;
  unavailableCount: number;
  exceptionCount: number;
  duplicateCount: number;
  failedCount: number;
  errorMessage: string | null;
  logs: SweepJobLogEntry[];
  startedAt: string;
  finishedAt: string | null;
}

export interface ClassificationResult {
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  confidence: number;
  method: 'supplier_mapping' | 'exact_taxonomy' | 'deterministic_rules' | 'gemini_ai' | 'uncertain';
  reason: string;
  uncertain: boolean;
}

export interface SweepConfig {
  defaultMarkupPercent: number;
  roundingMode: SweepRoundingMode;
  categoryMarkupOverrides: Record<string, number>;
  publishingMode: SweepPublishMode;
  autoPublishRequireFreeRwanda: boolean;
  monitorIntervalMinutes: number;
  maxRequestsPerMinute: number;
  engineStatus: DiscoveryEngineStatus;
  discoveryIntervalMinutes: number;
  productsPerCategory?: number;
  productsPerRun: number;
  dailyApiRequestLimit?: number;
  dailyApiRequestsUsed?: number;
  dailyQuotaResetAt?: string | null;
  destinationCountry: EastAfricaImportCountry;
  minSupplierPriceUsd: number | null;
  maxSupplierPriceUsd: number | null;
  minSellerRating: number | null;
  minReviewCount: number | null;
  minQualityScore?: number | null;
  maxImportedProducts?: number | null;
  enableDuplicateDetection?: boolean;
  maxRetryAttempts?: number;
  retryBackoffMinutes?: number;
  maxDeliveryDays: number | null;
  lastDiscoveryAt: string | null;
  nextDiscoveryAt: string | null;
  lastDiscoveryError: string | null;
  apiQuotaRemaining: number | null;
  apiQuotaResetAt: string | null;
  schedulerHeartbeatAt: string | null;
  updatedBy: string;
  updatedAt: string;
}

export interface SweepJobLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface SweepJob {
  id: string;
  sourceUrl: string;
  sourcePlatform: SweepSourcePlatform;
  sourceType: SweepSourceType;
  status: SweepJobStatus;
  connectorKey: string;
  publishMode: SweepPublishMode;
  targetCountry: EastAfricaImportCountry;
  markupPercent: number;
  itemsFound: number;
  itemsImported: number;
  duplicatesDetected: number;
  freeRwandaCount: number;
  paidShippingCount: number;
  failedCount: number;
  errorMessage: string | null;
  logs: SweepJobLogEntry[];
  actorEmail: string;
  createdAt: string;
  finishedAt: string | null;
}

export interface SweepImportedProduct {
  id: string;
  sweepJobId: string;
  discoveryRunId?: string | null;
  discoveryCategorySlug?: string | null;
  supplierId: string;
  supplierPlatform: SweepSourcePlatform;
  supplierProductId: string;
  sku: string | null;
  gtin: string | null;
  canonicalUrl: string;
  title: string;
  description: string;
  imageUrl: string;
  images: string[];
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  variants: SweepVariantOption[];
  availableSizes: string[];
  availableColors: string[];
  supplierPrice: number;
  supplierCurrency: CurrencyCode;
  markupPercent: number;
  markupAmount: number;
  displayedPrice: number;
  displayedCurrency: CurrencyCode;
  roundingRule: SweepRoundingMode;
  sellerName: string | null;
  sellerRating: number | null;
  reviewCount?: number | null;
  sourceUrl: string;
  affiliateUrl: string;
  availability: AvailabilityStatus;
  stockQuantity: number | null;
  rwandaShippingStatus: RwandaShippingStatus;
  shippingCost: number | null;
  shippingCurrency: CurrencyCode;
  shippingDestination: EastAfricaImportCountry;
  freeShippingEligible: boolean;
  freeShippingCondition: string | null;
  freeShippingMinOrderUsd: number | null;
  freeShippingMinQuantity: number | null;
  shippingMethod: string;
  deliveryRestrictions: string | null;
  estimatedDeliveryMinDays: number | null;
  estimatedDeliveryMaxDays: number | null;
  shippingEvidence?: RwandaShippingEvidence | null;
  importStatus: SweepImportStatus;
  workflowStage?: DiscoveryWorkflowStage;
  qualityScore?: number | null;
  affiliateCommissionRate?: number | null;
  affiliateCommissionAmount?: number | null;
  fxRateUsed?: number | null;
  fxConvertedAt?: string | null;
  estimatedLandedCostUsd?: number | null;
  retryCount?: number;
  isPublished: boolean;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  validationErrors: string[];
  failureReason: string | null;
  rejectionReason?: string | null;
  exceptionReason?: string | null;
  candidateMatchProductId?: string | null;
  matchConfidence?: number | null;
  classificationConfidence?: number | null;
  markethubProductId?: string | null;
  markethubListingId?: string | null;
  lastCheckedAt: string;
  publishedProductId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SweepPriceHistoryEntry {
  id: string;
  importedProductId: string;
  supplierPrice: number;
  displayedPrice: number;
  currencyCode: CurrencyCode;
  rwandaShippingStatus: RwandaShippingStatus;
  shippingCost: number | null;
  availability: AvailabilityStatus;
  note: string;
  recordedAt: string;
}

export interface SweepMonitorAlert {
  id: string;
  importedProductId: string;
  productTitle: string;
  alertType: 'free_shipping_withdrawn' | 'price_changed' | 'became_unavailable' | 'fetch_failed';
  previousValue: string;
  nextValue: string;
  message: string;
  resolved: boolean;
  createdAt: string;
}

export interface SweepAnalyticsSummary {
  totalSwept: number;
  discoveredTotal: number;
  successfullyImported: number;
  awaitingApproval: number;
  exceptionReviewCount: number;
  rejectedShippingCount: number;
  published: number;
  visibleInPublicCatalogCount?: number;
  missingFromPublicCatalogCount?: number;
  updatedCount: number;
  unavailableCount: number;
  duplicatesDetected: number;
  freeToRwandaCount: number;
  paidShippingCount: number;
  shippingUnavailableCount: number;
  shippingUnverifiedCount: number;
  failedImportsCount: number;
  averageSupplierPriceUsd: number;
  averageDisplayedPriceUsd: number;
  totalTheoreticalMarkupUsd: number;
  theoreticalMarkupDisclaimer: string;
}

export interface ImportVisibilityDiagnosticItem {
  sweepItemId: string;
  title: string;
  supplierId: string;
  supplierProductId: string;
  importStatus: SweepImportStatus;
  isPublished: boolean;
  rwandaShippingStatus: RwandaShippingStatus;
  availability: AvailabilityStatus;
  markethubProductId: string | null;
  markethubListingId: string | null;
  publishedProductId: string | null;
  hasCanonicalProduct: boolean;
  canonicalProductApproved: boolean;
  hasInternationalListing: boolean;
  listingApproved: boolean;
  visibleInImportsApi: boolean;
  visibleInMarketplaceApi: boolean;
  reasons: string[];
  repairable: boolean;
}

export interface ImportVisibilityPipelineCounts {
  // Exact 14 production pipeline visibility counts
  discovered: number;
  extracted: number;
  savedToPostgres: number;
  awaitingValidation: number;
  rejected: number;
  verifiedFreeRwanda: number;
  paidShipping: number;
  unverifiedShipping: number;
  approvedForPublication: number;
  published: number;
  linkedToCanonicalProducts: number;
  approvedListings: number;
  returnedByPublicApi: number;
  visibleToStorefront: number;
  // Backwards-compatible summary aliases
  awaitingApproval: number;
  visibleInPublicCatalog: number;
  missingFromPublicCatalog: number;
  rejectedNotFreeShipping: number;
  unavailable: number;
  duplicate: number;
  failedImports: number;
}

export interface ImportVisibilityDiagnosticReport {
  checkedAt: string;
  storageMode: 'postgres' | 'dev_preview';
  healthy: boolean;
  publishedCount: number;
  visibleInPublicCatalogCount: number;
  missingFromPublicCatalogCount: number;
  aliExpressConfigured: boolean;
  demoEnabled: boolean;
  demoCount: number;
  genuineCount: number;
  lastDiscoveryAttemptAt: string | null;
  lastDiscoveryError: string | null;
  lastSuccessfulDiscoveryRun: {
    id: string;
    startedAt: string;
    finishedAt: string | null;
    discoveredCount: number;
    publishedCount: number;
    status: string;
  } | null;
  lastSuccessfulPublication: {
    sweepItemId: string;
    title: string;
    publishedAt: string;
    markethubProductId: string | null;
    markethubListingId: string | null;
  } | null;
  actionableErrors: string[];
  counts: ImportVisibilityPipelineCounts;
  countSources: Record<keyof ImportVisibilityPipelineCounts, string>;
  issues: ImportVisibilityDiagnosticItem[];
  items: ImportVisibilityDiagnosticItem[];
}

export interface InternationalCatalogEmptyDiagnostics {
  aliExpressConfigured: boolean;
  missingCredentials: string[];
  engineStatus: DiscoveryEngineStatus;
  lastDiscoveryAttemptAt: string | null;
  lastDiscoveryError: string | null;
  awaitingVerificationCount: number;
  demoEnabled: boolean;
  demoCount: number;
  genuineCount: number;
}

export interface ImportVisibilityRepairResult {
  repairedAt: string;
  checkedCount: number;
  repairedCount: number;
  alreadyHealthyCount: number;
  skippedCount: number;
  repairedItemIds: string[];
  errors: Array<{ sweepItemId: string; error: string }>;
  report: ImportVisibilityDiagnosticReport;
}

export interface WorkerLockRecord {
  lockName: string;
  workerId: string;
  acquiredAt: string;
  expiresAt: string;
  runId?: string | null;
}

export interface PublicationHistoryEntry {
  id: string;
  sweepItemId: string;
  markethubProductId: string | null;
  markethubListingId: string | null;
  action: string;
  reason: string | null;
  actor: string;
  createdAt: string;
}

export interface SupplierStatusHistoryEntry {
  id: string;
  supplierId: string;
  sweepItemId: string;
  previousStatus: string | null;
  nextStatus: string;
  previousShippingStatus: string | null;
  nextShippingStatus: string | null;
  note: string | null;
  recordedAt: string;
}

export interface AutonomousDiscoveryOverview {
  config: SweepConfig;
  analytics: SweepAnalyticsSummary;
  diagnostics?: ImportVisibilityDiagnosticReport;
  discoveryCategories: DiscoveryCategoryConfig[];
  discoveryRuns: DiscoveryRunRecord[];
  jobs: SweepJob[];
  items: SweepImportedProduct[];
  alerts: SweepMonitorAlert[];
  history: SweepPriceHistoryEntry[];
  publicationHistory?: PublicationHistoryEntry[];
  supplierStatusHistory?: SupplierStatusHistoryEntry[];
  workerLockStatus?: WorkerLockRecord | null;
  credentialStatus: InternationalSupplierCredentialStatus;
  categories: Category[];
  marketplaceProducts: Array<{ id: string; name: string; brand: string; categoryId: string }>;
}

export interface AliExpressMethodProbe {
  method: string;
  required: boolean;
  supported: boolean;
  status:
    | 'supported'
    | 'unavailable'
    | 'permission_denied'
    | 'auth_failed'
    | 'rate_limited'
    | 'not_probed'
    | 'error';
  httpStatus: number | null;
  apiCode: string | null;
  message: string;
}

export interface AliExpressConnectionDiagnostic {
  passed: boolean;
  authorized: boolean;
  credentialsConfigured: boolean;
  isLiveVerification?: boolean;
  diagnosticState?:
    | 'missing_credentials'
    | 'auth_failed'
    | 'rate_limited'
    | 'permission_denied'
    | 'method_unavailable'
    | 'verified'
    | 'partial'
    | 'error';
  productQueryVerified?: boolean;
  affiliateLinkVerified?: boolean;
  rwandaShippingVerified?: boolean;
  rateLimited?: boolean;
  sampleProductId?: string | null;
  sampleShippingStatus?: RwandaShippingStatus | null;
  productsPublishedDuringTest?: number;
  missingEnvVars: string[];
  responseStatus: number | null;
  supportedMethods: string[];
  unavailableMethods: Array<{
    method: string;
    code: string | null;
    httpStatus: number | null;
    message: string;
  }>;
  missingPermissions: string[];
  methodChecks: AliExpressMethodProbe[];
  message: string;
}





