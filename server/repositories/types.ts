import type {
  AuditLogEntry,
  Category,
  ConnectorAccessMode,
  ConnectorAuthConfig,
  ConnectorExtractionConfig,
  ConnectorHealthStatus,
  CountryCode,
  CountryRegion,
  CurrencyCode,
  CurrencyInfo,
  FavoriteItem,
  MarketplaceConnector,
  NotificationItem,
  OrderRecord,
  PriceAlertItem,
  PriceAnalyticsSummary,
  PriceHistoryEntry,
  Product,
  ProductCondition,
  ProductListing,
  ProductMatchRecord,
  PublicUser,
  ScanJob,
  ScanLogEntry,
  SearchRecord,
  Store,
  SubscriptionPlan,
  SystemSettings,
  UserAccount,
  UserRole,
  Vendor,
} from '../../shared/types.ts';

export interface MarketHubDatabase {
  adminCredentialHash: string | null;
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  categories: Category[];
  users: UserAccount[];
  vendors: Vendor[];
  stores: Store[];
  products: Product[];
  listings: ProductListing[];
  priceHistory: PriceHistoryEntry[];
  productMatches: ProductMatchRecord[];
  connectors: MarketplaceConnector[];
  scanJobs: ScanJob[];
  favorites: FavoriteItem[];
  priceAlerts: PriceAlertItem[];
  searches: SearchRecord[];
  notifications: NotificationItem[];
  subscriptionPlans: SubscriptionPlan[];
  orders: OrderRecord[];
  auditLogs: AuditLogEntry[];
  settings: SystemSettings;
}

export interface ProductSearchQuery {
  q?: string;
  categorySlug?: string;
  brand?: string;
  country?: CountryCode | '';
  condition?: ProductCondition | '';
  availability?: string;
  seller?: string;
  currency: CurrencyCode;
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: string;
}

export interface ProductSearchResultItem {
  product: Product;
  listings: ProductListing[];
  analytics: PriceAnalyticsSummary;
}

export interface BootstrapPayload {
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  categories: Category[];
  products: Product[];
  listings: ProductListing[];
  stores: Store[];
  vendors: Pick<
    Vendor,
    'id' | 'businessName' | 'city' | 'countryCode' | 'verificationStatus' | 'internalCheckoutEnabled'
  >[];
  connectors: MarketplaceConnector[];
  subscriptionPlans: SubscriptionPlan[];
  settings: SystemSettings;
}

export interface ProductDetailResult {
  product: Product;
  category?: Category;
  listings: ProductListing[];
  analytics: PriceAnalyticsSummary;
  history: PriceHistoryEntry[];
}

export interface TrendsResult {
  mostSearched: {
    product: Product;
    sellerCount: number;
    analytics: PriceAnalyticsSummary;
    priceChangePercent: number;
  }[];
  decreasingPrices: {
    product: Product;
    sellerCount: number;
    analytics: PriceAnalyticsSummary;
    priceChangePercent: number;
  }[];
  increasingPrices: {
    product: Product;
    sellerCount: number;
    analytics: PriceAnalyticsSummary;
    priceChangePercent: number;
  }[];
  highCompetition: {
    product: Product;
    sellerCount: number;
    analytics: PriceAnalyticsSummary;
    priceChangePercent: number;
  }[];
  limitedAvailability: {
    product: Product;
    sellerCount: number;
    analytics: PriceAnalyticsSummary;
    priceChangePercent: number;
  }[];
  newlyDiscovered: {
    product: Product;
    sellerCount: number;
    analytics: PriceAnalyticsSummary;
    priceChangePercent: number;
  }[];
  categoryDistribution: { category: string; slug: string; products: number; listings: number }[];
  recentSearches: SearchRecord[];
  totals: {
    products: number;
    listings: number;
    activeConnectors: number;
    totalSearches: number;
  };
}

export interface AdminOverviewData {
  users: PublicUser[];
  vendors: Vendor[];
  stores: Store[];
  products: Product[];
  listings: ProductListing[];
  connectors: MarketplaceConnector[];
  scanJobs: ScanJob[];
  productMatches: ProductMatchRecord[];
  orders: OrderRecord[];
  auditLogs: AuditLogEntry[];
  categories: Category[];
  currencies: CurrencyInfo[];
  countries: CountryRegion[];
  subscriptionPlans: SubscriptionPlan[];
  settings: SystemSettings;
}

export interface MarketHubRepository {
  readonly mode: 'postgresql' | 'dev_preview';

  healthCheck(): Promise<{ ok: boolean; mode: 'postgresql' | 'dev_preview'; latencyMs?: number; error?: string }>;
  getBootstrapData(): Promise<BootstrapPayload>;
  searchProducts(query: ProductSearchQuery): Promise<ProductSearchResultItem[]>;
  getProductDetail(idOrSlug: string, currency: CurrencyCode): Promise<ProductDetailResult | null>;
  getTrends(currency: CurrencyCode, country?: CountryCode | ''): Promise<TrendsResult>;

  // Auth & Users
  getAdminCredentialHash(): Promise<string | null>;
  claimSuperAdmin(input: { email: string; passwordHash: string; fullName: string }): Promise<UserAccount>;
  ensureEnvAdminUser(email: string, passwordHash: string): Promise<UserAccount>;
  getUserByEmail(email: string): Promise<UserAccount | null>;
  getUserById(userId: string): Promise<UserAccount | null>;
  createUser(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    role: UserRole;
    countryCode: CountryCode;
  }): Promise<UserAccount>;
  getUserProfileData(userId: string): Promise<{
    user: UserAccount;
    favorites: FavoriteItem[];
    priceAlerts: PriceAlertItem[];
    notifications: NotificationItem[];
    orders: OrderRecord[];
    vendor: Vendor | null;
    store: Store | null;
    vendorOrders: OrderRecord[];
  } | null>;

  // Customer
  toggleFavorite(userId: string, productId: string): Promise<{ saved: boolean; favorites: FavoriteItem[] }>;
  createPriceAlert(
    userId: string,
    productId: string,
    targetPrice: number,
    currencyCode: CurrencyCode,
  ): Promise<{ alert: PriceAlertItem; priceAlerts: PriceAlertItem[] }>;
  deletePriceAlert(userId: string, alertId: string): Promise<boolean>;
  markNotificationsRead(userId: string): Promise<void>;
  createOrder(input: {
    customerUserId: string;
    items: { listingId: string; quantity: number }[];
    shippingAddress: string;
    paymentProvider: string;
  }): Promise<OrderRecord>;
  reportListing(listingId: string, actorEmail: string, reason: string): Promise<boolean>;

  // Vendor
  upsertVendorStore(input: {
    ownerUserId: string;
    ownerEmail: string;
    businessName: string;
    storeName: string;
    registrationNumber: string;
    contactPhone: string;
    city: string;
    countryCode: CountryCode;
    description: string;
    websiteUrl: string;
  }): Promise<{ vendor: Vendor; store: Store }>;
  createVendorProduct(input: {
    ownerUserId: string;
    ownerEmail: string;
    name: string;
    brand: string;
    modelCode?: string;
    categoryId: string;
    description: string;
    price: number;
    currencyCode: CurrencyCode;
    condition: ProductCondition;
    stockQuantity: number;
    productUrl: string;
  }): Promise<{ product: Product; listing: ProductListing; matchQueued?: boolean }>;
  importVendorCsv(input: {
    ownerUserId: string;
    ownerEmail: string;
    csvText: string;
  }): Promise<{ importedCount: number; duplicatesSkipped: number; errors: string[] }>;
  updateVendorListing(input: {
    listingId: string;
    actorUserId: string;
    isAdmin: boolean;
    currentPrice?: number;
    stockQuantity?: number;
  }): Promise<ProductListing>;

  // Connectors & Scanner Queue
  listConnectors(): Promise<MarketplaceConnector[]>;
  getConnector(connectorId: string): Promise<MarketplaceConnector | null>;
  createConnector(input: {
    actorEmail: string;
    name: string;
    baseUrl: string;
    endpointUrl: string;
    countryCode: CountryCode;
    accessMode: ConnectorAccessMode;
    scanIntervalMinutes?: number;
    maxProductsPerScan?: number;
    maxRequestsPerMinute?: number;
    authConfig?: ConnectorAuthConfig;
    extractionConfig?: ConnectorExtractionConfig;
  }): Promise<MarketplaceConnector>;
  updateConnector(
    connectorId: string,
    actorEmail: string,
    patch: Partial<{
      endpointUrl: string;
      isEnabled: boolean;
      scanIntervalMinutes: number;
      maxProductsPerScan: number;
      maxRequestsPerMinute: number;
      authConfig: ConnectorAuthConfig;
      extractionConfig: ConnectorExtractionConfig;
    }>,
  ): Promise<MarketplaceConnector | null>;
  createScanJob(input: {
    connectorId: string;
    connectorName: string;
    triggerSource: 'manual' | 'scheduler' | 'cli';
    maxAttempts: number;
    timeoutMs: number;
  }): Promise<ScanJob>;
  getScanJob(jobId: string): Promise<ScanJob | null>;
  listDueScanJobs(): Promise<ScanJob[]>;
  claimQueuedScanJob(jobId: string): Promise<ScanJob | null>;
  requestCancelScanJob(jobId: string, actorEmail: string): Promise<ScanJob | null>;
  saveScanJobOutcome(input: {
    job: ScanJob;
    connectorStatus: ConnectorHealthStatus;
    connectorStatusNote: string;
    lastError: string | null;
    lastSuccessAt: string | null;
    consecutiveFailures: number;
  }): Promise<ScanJob>;
  applyScannedListingsBatch(input: {
    connector: MarketplaceConnector;
    job: ScanJob;
    items: {
      externalId: string;
      title: string;
      brand: string;
      categorySlug: string;
      description: string;
      price: number;
      currency: CurrencyCode;
      sellerName: string;
      sellerLocation: string;
      countryCode: CountryCode;
      productUrl: string;
      imageUrl?: string;
      condition: ProductCondition;
      availability: 'in_stock' | 'low_stock' | 'out_of_stock';
    }[];
  }): Promise<{
    productsDiscovered: number;
    productsUpdated: number;
    priceChangesDetected: number;
    stockChangesDetected: number;
    duplicatesSkipped: number;
    unavailableMarked: number;
    logs: ScanLogEntry[];
  }>;

  // AI & Admin
  getMarketBriefStats(country: string): Promise<{
    country: string;
    totalProducts: number;
    totalListings: number;
    topSearched: { name: string; searches: number }[];
    priceDrops: { name: string; dropPercent: number }[];
  }>;
  getAdminOverview(): Promise<AdminOverviewData>;
  updateVendorStatus(
    vendorId: string,
    actorEmail: string,
    status: Vendor['verificationStatus'],
    internalCheckoutEnabled?: boolean,
  ): Promise<Vendor | null>;
  updateUserAccount(
    userId: string,
    actorEmail: string,
    patch: { isActive?: boolean; role?: UserRole },
  ): Promise<PublicUser | null>;
  moderateListing(
    listingId: string,
    actorEmail: string,
    patch: { isApproved?: boolean; isSponsored?: boolean; isReported?: boolean },
  ): Promise<ProductListing | null>;
  decideProductMatch(
    matchId: string,
    actorEmail: string,
    status: 'approved' | 'rejected',
  ): Promise<ProductMatchRecord | null>;
  createCategory(actorEmail: string, name: string): Promise<Category>;
  updateSystemSettings(
    actorEmail: string,
    patch: {
      defaultCommissionPercent?: number;
      internalCheckoutEnabled?: boolean;
      sponsoredPlacementEnabled?: boolean;
      schedulerEnabled?: boolean;
      activeAdBannerText?: string;
      toggleCountryCode?: CountryCode;
      currencyRateUpdate?: { code: CurrencyCode; rateFromRwf: number };
    },
  ): Promise<{
    settings: SystemSettings;
    countries: CountryRegion[];
    currencies: CurrencyInfo[];
  }>;
  appendAuditLog(
    actorEmail: string,
    action: string,
    targetType: string,
    targetId: string,
    details: string,
  ): Promise<void>;
}
