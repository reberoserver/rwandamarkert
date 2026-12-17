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
  | 'authorized_public'
  | 'csv_import'
  | 'vendor_portal';

export type ConnectorHealthStatus = 'active' | 'paused' | 'unavailable' | 'error';

export type ConnectorExtractionFormat =
  | 'json_feed'
  | 'json_ld'
  | 'shopify_json'
  | 'woocommerce_store'
  | 'csv_url'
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

export interface Vendor {
  id: string;
  ownerUserId: string;
  businessName: string;
  registrationNumber: string;
  taxId?: string;
  contactEmail: string;
  contactPhone: string;
  countryCode: CountryCode;
  supportedCountries: CountryCode[];
  crossBorderEnabled: boolean;
  city: string;
  verificationStatus: 'pending' | 'approved' | 'rejected' | 'suspended';
  internalCheckoutEnabled: boolean;
  subscriptionPlanId: string;
  createdAt: string;
}

export interface Store {
  id: string;
  vendorId: string;
  name: string;
  slug: string;
  description: string;
  websiteUrl: string;
  locationLabel: string;
  countryCode: CountryCode;
  defaultCurrency?: CurrencyCode;
  deliveryDestinations: string[];
  isActive: boolean;
  createdAt: string;
}

export interface Product {
  id: string;
  canonicalSlug: string;
  name: string;
  brand: string;
  modelCode: string;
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
  isEnabled: boolean;
  authConfig: ConnectorAuthConfig;
  extractionConfig: ConnectorExtractionConfig;
  lastScanAt: string | null;
  lastSuccessAt: string | null;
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
