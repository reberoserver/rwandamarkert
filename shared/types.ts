export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'vendor'
  | 'customer'
  | 'market_researcher';

export type CountryCode = 'RW' | 'UG' | 'KE' | 'TZ' | 'BI' | 'CD';
export type CurrencyCode = 'RWF' | 'USD' | 'KES' | 'UGX' | 'TZS';

export type ProductCondition = 'new' | 'refurbished' | 'used';
export type AvailabilityStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'unavailable';
export type DataProvenance = 'verified_vendor' | 'authorized_feed' | 'demo_catalog';
export type PurchaseChannel = 'external_seller' | 'internal_checkout';

export type ConnectorAccessMode =
  | 'official_api'
  | 'authorized_feed'
  | 'authorized_public'
  | 'csv_import'
  | 'vendor_portal';

export type ConnectorHealthStatus = 'active' | 'paused' | 'unavailable' | 'error';

export interface CountryRegion {
  code: CountryCode;
  name: string;
  defaultCurrency: CurrencyCode;
  isEnabled: boolean;
  launchPhase: string;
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
  isActive: boolean;
  createdAt: string;
}

export interface Vendor {
  id: string;
  ownerUserId: string;
  businessName: string;
  registrationNumber: string;
  contactEmail: string;
  contactPhone: string;
  countryCode: CountryCode;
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
  marketplaceId: string;
  storeId?: string;
  externalListingId?: string;
  sellerName: string;
  sellerLocation: string;
  countryCode: CountryCode;
  rawTitle: string;
  productUrl: string;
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
  lastScannedAt: string;
  createdAt: string;
}

export interface PriceHistoryEntry {
  id: string;
  listingId: string;
  productId: string;
  price: number;
  currencyCode: CurrencyCode;
  normalizedRwf: number;
  recordedAt: string;
}

export interface ProductMatchRecord {
  id: string;
  canonicalProductId: string;
  listingId: string;
  candidateTitle: string;
  confidenceScore: number;
  matchMethod: 'gemini_ai' | 'deterministic_spec' | 'manual_admin';
  status: 'approved' | 'pending_review' | 'rejected';
  rationale: string;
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
  lastScanAt: string | null;
}

export interface ScanLogEntry {
  id: string;
  scanJobId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  createdAt: string;
}

export interface ScanJob {
  id: string;
  connectorId: string;
  connectorName: string;
  status: 'completed' | 'unavailable' | 'failed';
  productsDiscovered: number;
  productsUpdated: number;
  priceChangesDetected: number;
  unavailableMarked: number;
  startedAt: string;
  finishedAt: string;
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
  status: 'pending' | 'paid' | 'processing' | 'shipped' | 'delivered' | 'refunded';
  subtotalAmount: number;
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
}
