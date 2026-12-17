import type {
  AdminCountryScope,
  AuditLogEntry,
  BiSubscriptionStatus,
  BusinessIntelAccessStatus,
  BusinessIntelligencePlan,
  BusinessIntelligenceSubscription,
  BusinessReportKey,
  Category,
  ConnectorAccessMode,
  ConnectorAuthConfig,
  ConnectorComplianceAudit,
  ConnectorExtractionConfig,
  ConnectorHealthStatus,
  CountryCode,
  CountryRegion,
  CountryTaxImportConfig,
  CurrencyCode,
  CurrencyInfo,
  DeliveryDestination,
  FavoriteItem,
  FxProviderConfig,
  FxRateHistoryEntry,
  IntelligenceReportExport,
  ListingType,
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
  ProductVariantOption,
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
  VendorAnalyticsReport,
  VendorIntegration,
  VendorIntegrationPlatform,
  VendorVerificationDocument,
} from '../../shared/types.ts';

export interface MarketHubDatabase {
  adminCredentialHash: string | null;
  countries: CountryRegion[];
  currencies: CurrencyInfo[];
  deliveryDestinations: DeliveryDestination[];
  fxProviderConfig: FxProviderConfig;
  fxRateHistory: FxRateHistoryEntry[];
  adminCountryScopes: AdminCountryScope[];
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
  businessIntelligencePlans: BusinessIntelligencePlan[];
  businessIntelligenceSubscriptions: BusinessIntelligenceSubscription[];
  intelligenceReportExports: IntelligenceReportExport[];
  vendorIntegrations: VendorIntegration[];
  orders: OrderRecord[];
  auditLogs: AuditLogEntry[];
  settings: SystemSettings;
}

export interface ProductSearchQuery {
  q?: string;
  categorySlug?: string;
  brand?: string;
  country?: CountryCode | '';
  localOnly?: boolean;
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
  deliveryDestinations: DeliveryDestination[];
  fxProviderConfig: FxProviderConfig;
  categories: Category[];
  products: Product[];
  listings: ProductListing[];
  stores: Store[];
  vendors: Pick<
    Vendor,
    | 'id'
    | 'businessName'
    | 'city'
    | 'countryCode'
    | 'supportedCountries'
    | 'crossBorderEnabled'
    | 'verificationStatus'
    | 'internalCheckoutEnabled'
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
  deliveryDestinations: DeliveryDestination[];
  selectedCountry?: CountryRegion;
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
  deliveryDestinations: DeliveryDestination[];
  fxProviderConfig: FxProviderConfig;
  fxRateHistory: FxRateHistoryEntry[];
  subscriptionPlans: SubscriptionPlan[];
  businessIntelligencePlans: BusinessIntelligencePlan[];
  businessIntelligenceSubscriptions: BusinessIntelligenceSubscription[];
  intelligenceReportExports: IntelligenceReportExport[];
  settings: SystemSettings;
}

export interface CountryConfigPatch {
  name?: string;
  defaultCurrency?: CurrencyCode;
  supportedCurrencies?: CurrencyCode[];
  isEnabled?: boolean;
  launchPhase?: string;
  dialCode?: string;
  deliveryNotes?: string;
  taxConfig?: Partial<CountryTaxImportConfig>;
}

export interface MarketHubRepository {
  readonly mode: 'postgresql' | 'dev_preview';

  healthCheck(): Promise<{ ok: boolean; mode: 'postgresql' | 'dev_preview'; latencyMs?: number; error?: string }>;
  getBootstrapData(): Promise<BootstrapPayload>;
  searchProducts(query: ProductSearchQuery): Promise<ProductSearchResultItem[]>;
  getProductDetail(
    idOrSlug: string,
    currency: CurrencyCode,
    country?: CountryCode | '',
  ): Promise<ProductDetailResult | null>;
  getPriceHistory(productId?: string): Promise<PriceHistoryEntry[]>;
  getTrends(currency: CurrencyCode, country?: CountryCode | ''): Promise<TrendsResult>;
  getIntelligenceContextData(): Promise<{
    products: Product[];
    listings: ProductListing[];
    priceHistory: PriceHistoryEntry[];
    categories: Category[];
    countries: CountryRegion[];
    currencies: CurrencyInfo[];
    searches: SearchRecord[];
    vendors: Vendor[];
  }>;
  listBusinessIntelligencePlans(): Promise<BusinessIntelligencePlan[]>;
  getUserBusinessIntelAccess(userId: string, userRole: UserRole): Promise<BusinessIntelAccessStatus>;
  subscribeBusinessIntelligence(input: {
    userId: string;
    userEmail: string;
    planId: string;
    organizationName: string;
    billingCycle: 'monthly' | 'annual';
    paymentProvider: string;
    paymentReference?: string;
  }): Promise<BusinessIntelligenceSubscription>;
  adminListBusinessIntelligenceOverview(): Promise<{
    plans: BusinessIntelligencePlan[];
    subscriptions: BusinessIntelligenceSubscription[];
    exports: IntelligenceReportExport[];
  }>;
  adminUpdateBusinessIntelligenceSubscription(input: {
    userId: string;
    actorEmail: string;
    planId: string;
    status: BiSubscriptionStatus;
    organizationName?: string;
    billingCycle?: 'monthly' | 'annual';
    expiresAt?: string | null;
  }): Promise<BusinessIntelligenceSubscription>;
  recordIntelligenceReportExport(input: {
    userId: string | null;
    actorEmail: string;
    reportType: BusinessReportKey | 'all';
    countryCode: CountryCode | 'ALL';
    currencyCode: CurrencyCode;
    dateFrom: string | null;
    dateTo: string | null;
    rowCount: number;
  }): Promise<IntelligenceReportExport>;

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
  createAdminNotification(title: string, message: string): Promise<void>;
  createOrder(input: {
    customerUserId: string;
    items: { listingId: string; quantity: number }[];
    shippingAddress: string;
    paymentProvider: string;
    countryCode?: CountryCode;
  }): Promise<OrderRecord>;
  reportListing(listingId: string, actorEmail: string, reason: string): Promise<boolean>;

  // Vendor
  upsertVendorStore(input: {
    ownerUserId: string;
    ownerEmail: string;
    businessName: string;
    storeName: string;
    registrationNumber: string;
    taxId?: string;
    contactEmail?: string;
    contactPhone: string;
    city: string;
    businessAddress?: string;
    countryCode: CountryCode;
    defaultCurrency?: CurrencyCode;
    supportedCountries?: CountryCode[];
    crossBorderEnabled?: boolean;
    deliveryDestinations?: string[];
    productCategoryIds?: string[];
    logoUrl?: string;
    verificationDocuments?: VendorVerificationDocument[];
    description: string;
    websiteUrl: string;
  }): Promise<{ vendor: Vendor; store: Store }>;
  createVendorProduct(input: {
    ownerUserId: string;
    ownerEmail: string;
    name: string;
    brand: string;
    modelCode?: string;
    gtin?: string;
    color?: string;
    sizeLabel?: string;
    packaging?: string;
    categoryId: string;
    description: string;
    price: number;
    currencyCode: CurrencyCode;
    condition: ProductCondition;
    stockQuantity: number;
    productUrl: string;
    imageUrl?: string;
    variants?: ProductVariantOption[];
    listingType?: ListingType;
    availableCountries?: CountryCode[];
    deliveryDestinations?: string[];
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
    imageUrl?: string;
    variants?: ProductVariantOption[];
  }): Promise<ProductListing>;
  listVendorIntegrations(ownerUserId: string, isAdmin?: boolean): Promise<VendorIntegration[]>;
  upsertVendorIntegration(input: {
    id?: string;
    ownerUserId: string;
    ownerEmail: string;
    platform: VendorIntegrationPlatform;
    label: string;
    endpointUrl: string;
    authHeaderEnv?: string;
    syncFrequencyMinutes?: number;
    isEnabled?: boolean;
  }): Promise<VendorIntegration>;
  deleteVendorIntegration(integrationId: string, actorUserId: string, isAdmin: boolean): Promise<boolean>;
  recordVendorIntegrationSync(input: {
    integrationId: string;
    ownerUserId: string;
    ownerEmail: string;
    isAdmin?: boolean;
    items: {
      externalId: string;
      title: string;
      brand: string;
      categorySlug: string;
      description: string;
      price: number;
      currency: CurrencyCode;
      productUrl: string;
      imageUrl?: string;
      condition: ProductCondition;
      stockQuantity: number;
      variants?: ProductVariantOption[];
    }[];
    errorMessage?: string | null;
  }): Promise<{ integration: VendorIntegration; importedCount: number; duplicatesSkipped: number; errors: string[] }>;
  updateVendorSubscriptionPlan(ownerUserId: string, planId: string): Promise<Vendor>;
  getVendorAnalytics(ownerUserId: string): Promise<VendorAnalyticsReport | null>;
  recordListingClick(listingId: string): Promise<boolean>;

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
    autoRetry?: boolean;
    maxRetries?: number;
    retryBackoffSeconds?: number;
    isDemoSource?: boolean;
    authConfig?: ConnectorAuthConfig;
    extractionConfig?: ConnectorExtractionConfig;
    compliance?: ConnectorComplianceAudit;
  }): Promise<MarketplaceConnector>;
  updateConnector(
    connectorId: string,
    actorEmail: string,
    patch: Partial<{
      endpointUrl: string;
      isEnabled: boolean;
      status: ConnectorHealthStatus;
      statusNote: string;
      scanIntervalMinutes: number;
      maxProductsPerScan: number;
      maxRequestsPerMinute: number;
      autoRetry: boolean;
      maxRetries: number;
      retryBackoffSeconds: number;
      isDemoSource: boolean;
      authConfig: ConnectorAuthConfig;
      extractionConfig: ConnectorExtractionConfig;
      compliance: Partial<ConnectorComplianceAudit>;
      lastTestedAt: string | null;
      lastTestPassed: boolean;
      lastError: string | null;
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
      listingType?: ListingType;
      availableCountries?: CountryCode[];
      deliveryDestinations?: string[];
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
  getVendorById(vendorId: string): Promise<Vendor | null>;
  getListingById(listingId: string): Promise<ProductListing | null>;
  updateVendorStatus(
    vendorId: string,
    actorEmail: string,
    status: Vendor['verificationStatus'],
    internalCheckoutEnabled?: boolean,
    options?: {
      verificationNote?: string;
      storeApproved?: boolean;
      subscriptionPlanId?: string;
    },
  ): Promise<Vendor | null>;
  updateSubscriptionPlanConfig(
    planId: string,
    actorEmail: string,
    patch: Partial<{
      name: string;
      targetAudience: string;
      monthlyPriceRwf: number;
      maxListings: number;
      listingVisibility: SubscriptionPlan['listingVisibility'];
      csvBulkImport: boolean;
      feedIntegrationsEnabled: boolean;
      marketIntelAccess: boolean;
      maxVariantsPerProduct: number;
      trialDays: number;
      commissionRatePercent: number;
      isActive: boolean;
    }>,
  ): Promise<SubscriptionPlan | null>;
  updateUserAccount(
    userId: string,
    actorEmail: string,
    patch: { isActive?: boolean; role?: UserRole },
  ): Promise<PublicUser | null>;
  setUserCountryScopes(
    userId: string,
    actorEmail: string,
    scopes: Omit<AdminCountryScope, 'userId'>[],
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
  updateCountryConfig(
    actorEmail: string,
    countryCode: CountryCode,
    patch: CountryConfigPatch,
  ): Promise<CountryRegion>;
  upsertDeliveryDestination(
    actorEmail: string,
    input: Partial<DeliveryDestination> & {
      countryCode: CountryCode;
      cityOrZone: string;
    },
  ): Promise<DeliveryDestination>;
  deleteDeliveryDestination(actorEmail: string, destinationId: string): Promise<boolean>;
  getFxState(): Promise<{
    fxProviderConfig: FxProviderConfig;
    currencies: CurrencyInfo[];
    fxRateHistory: FxRateHistoryEntry[];
  }>;
  updateFxProviderConfig(
    actorEmail: string,
    patch: Partial<{
      providerName: string;
      endpointUrl: string;
      baseCurrency: CurrencyCode;
      refreshIntervalMinutes: number;
      authHeaderEnv: string;
      isEnabled: boolean;
    }>,
  ): Promise<FxProviderConfig>;
  applySyncedFxRates(
    actorEmail: string,
    input: {
      currencies?: CurrencyInfo[];
      historyEntries?: FxRateHistoryEntry[];
      status: FxProviderConfig['lastStatus'];
      error: string | null;
      syncedAt?: string | null;
    },
  ): Promise<{
    fxProviderConfig: FxProviderConfig;
    currencies: CurrencyInfo[];
    fxRateHistory: FxRateHistoryEntry[];
  }>;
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
