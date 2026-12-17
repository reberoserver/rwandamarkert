import type { StorefrontLanguage } from './i18n.ts';

export interface ViewsCopy {
  // App Shell & Workspace Bar
  multiCurrencyCatalog: string;
  addedToCartPrefix: string;
  addedToCartSuffix: string;
  listingReportSubmitted: string;
  customerDashboardTab: string;
  vendorDashboardTab: string;
  superAdminTab: string;
  signedInAsPrefix: string;
  signOutBtn: string;
  signInSwitchAccountBtn: string;

  // AuthModal
  authModalTitle: string;
  closeSignInDialog: string;
  authTabSignIn: string;
  authTabRegister: string;
  authTabAdmin: string;
  authEmailPasswordRequired: string;
  authSignInFailed: string;
  authRegistrationValidation: string;
  authRegistrationFailed: string;
  authAdminClaimValidation: string;
  authAdminPasscodeRequired: string;
  authAdminFailed: string;
  authDemoSessionFailed: string;
  emailAddressLabel: string;
  passwordLabel: string;
  passwordMinPlaceholder: string;
  signingInBtn: string;
  fullNameLabel: string;
  accountRoleLabel: string;
  roleCustomerOpt: string;
  roleVendorOpt: string;
  roleResearcherOpt: string;
  primaryCountryMarketLabel: string;
  passwordMinEightLabel: string;
  creatingAccountBtn: string;
  createAccountBtn: string;
  adminFirstRunSetup: string;
  adminEnvPasscodeActive: string;
  adminClaimedPrompt: string;
  adminEmailLabel: string;
  chooseAdminPasswordLabel: string;
  adminPasswordPasscodeLabel: string;
  verifyingBtn: string;
  claimSuperAdminBtn: string;
  signInSuperAdminBtn: string;
  exploreDemoAccountsLabel: string;
  demoCustomerBtn: string;
  demoVendorBtn: string;
  demoResearcherBtn: string;

  // CustomerDashboard
  customerPortalTitle: string;
  customerPortalGateDesc: string;
  customerPortalGateCta: string;
  tabOverview: string;
  tabFavorites: string;
  tabAlerts: string;
  tabComparisons: string;
  tabRecent: string;
  tabCartOrders: string;
  tabSettings: string;
  savedProductsMetric: string;
  activePriceAlertsMetric: string;
  compareQueueMetric: string;
  platformOrdersMetric: string;
  notificationsTitle: string;
  markAllReadBtn: string;
  noNotificationsYet: string;
  mySavedProductsTitle: string;
  savedProductsEmpty: string;
  lowestAvailableLabel: string;
  removeBtn: string;
  targetPriceAlertsTitle: string;
  priceAlertsEmpty: string;
  targetLabel: string;
  triggeredLabel: string;
  monitoringActiveListings: string;
  deleteAlertAriaPrefix: string;
  sideBySideComparisonTitle: string;
  comparisonsEmpty: string;
  productCol: string;
  brandCol: string;
  sellersCol: string;
  lowestCol: string;
  actionCol: string;
  recentlyViewedTitle: string;
  recentlyViewedEmpty: string;
  platformCartTitle: string;
  platformCartEmpty: string;
  eachLabel: string;
  quantityForAriaPrefix: string;
  deliveryAddressLabel: string;
  activeZonesLabel: string;
  paymentMethodFoundationLabel: string;
  subtotalLabel: string;
  recordingOrderBtn: string;
  placePlatformOrderBtn: string;
  orderRecordedPrefix: string;
  orderHistoryTitle: string;
  noOrdersPlacedYet: string;
  customerAccountSettingsTitle: string;
  accountNameLabel: string;
  roleLabel: string;
  defaultCountryLabel: string;
  preferredDisplayCurrencyLabel: string;

  // MarketplaceView
  verifiedStoresConnectorsTitle: string;
  verifiedStoresConnectorsDesc: string;
  registeredStoresHeading: string;
  servingPrefix: string;
  acrossEastCentralAfrica: string;
  crossBorderDeliveryTag: string;
  localFulfillmentTag: string;
  deliversToLabel: string;
  originLabel: string;
  visitStorefrontLink: string;
  regionalSourceRegistryTitle: string;
  marketplaceSourceCol: string;
  countryCol: string;
  integrationModeCol: string;
  operationalStatusCol: string;
  detailsCol: string;
  statusActive: string;
  statusUnavailable: string;
  regionalPriceIntelligenceTag: string;
  eastCentralAfricaIntelTag: string;
  everyMarketplaceOneSearch: string;
  marketplaceExploreSubtitlePrefix: string;
  marketplaceExploreSubtitleSuffix: string;
  searchProductsAcrossAria: string;
  searchPlaceholderShort: string;
  hideFiltersBtn: string;
  filterCatalogBtn: string;
  productsInPrefix: string;
  availableSellerOffersLabel: string;
  activeSourcesLabel: string;
  displayCurrencyLabel: string;
  compareSellersHeading: string;
  compareSellersPageDesc: string;
  filterCatalogAria: string;
  searchShortPlaceholder: string;
  defaultLabel: string;
  vatLabel: string;
  dutyLabel: string;
  activeMarketsLabel: string;
  deliveryZonesLabel: string;
  indicativeDbRates: string;
  syncedLabel: string;
  allShippingToPrefix: string;
  localSellersOnlyBtn: string;
  allCategoriesOpt: string;
  sortShortLabel: string;
  mostSearchedOpt: string;
  lowestPriceOpt: string;
  highestPriceOpt: string;
  newestListingsOpt: string;
  brandLabel: string;
  allBrandsOpt: string;
  conditionLabel: string;
  anyConditionOpt: string;
  newOpt: string;
  refurbishedOpt: string;
  usedOpt: string;
  availabilityLabel: string;
  allAvailabilityOpt: string;
  inStockOpt: string;
  lowStockOpt: string;
  resetFiltersBtn: string;
  noMatchingProductsFound: string;
  inCountryPrefix: string;
  clearFiltersPrompt: string;
  clearAllFiltersBtn: string;
  offerSingular: string;
  offerPlural: string;
  localShortTag: string;
  fromLabel: string;
  indicativeLabel: string;
  origShortLabel: string;
  marketAvgLabel: string;
  compareSellersBtn: string;
  saveToFavoritesAriaPrefix: string;
  addToComparisonAriaPrefix: string;
  demoTooltipAll: string;
  demoTooltipPartial: string;
  includesDemoBadge: string;

  // RegionalComparisonView
  regionalCompHeader: string;
  regionalCompDesc: string;
  trackedProductLabel: string;
  deliveryDestLabel: string;
  shortlistLabel: string;
  removeFromShortlistBtn: string;
  openFullProductPageBtn: string;
  cheapestVerifiedSellerLabel: string;
  highestVerifiedSellerLabel: string;
  noActiveOffersLabel: string;
  averageMarketPriceLabel: string;
  acrossNewInStockOffers: string;
  comparabilitySplitLabel: string;
  directWord: string;
  adjustedWord: string;
  strictGuardNote: string;
  crossBorderSnapshotPrefix: string;
  clickMarketCardHint: string;
  noListingLabel: string;
  estLandedPrefix: string;
  awaitingVerifiedSupply: string;
  priceEquivalencePolicyLabel: string;
  allMarketsTab: string;
  comparabilityLabel: string;
  allOffersOpt: string;
  directLocalMatchesOpt: string;
  crossBorderLandedOpt: string;
  noOffersMatchFilters: string;
  sellerCountryCol: string;
  originalPriceCol: string;
  convertedCol: string;
  deliveryEstLandedCol: string;
  stockVerifiedCol: string;
  comparabilityCol: string;
  linkCol: string;
  cheapestVerifiedTag: string;
  highestVerifiedTag: string;
  deliveryColon: string;
  confirmAtCheckout: string;
  landedColon: string;
  indicativeUnavailable: string;
  dutyWord: string;
  taxWord: string;
  leftShort: string;
  verifiedShort: string;
  supplierShort: string;
  visitShort: string;
  directLocalMatchBadge: string;
  compareViaLandedBadge: string;
  notDirectlyEquivalentBadge: string;
  matcherTitle: string;
  matcherSubtitle: string;
  hideInspectorBtn: string;
  testMatchingBtn: string;
  presetsLabel: string;
  listingATitleLabel: string;
  listingBTitleLabel: string;
  optionalGtinPlaceholderA: string;
  optionalGtinPlaceholderB: string;
  evaluatingBtn: string;
  evaluateCompatBtn: string;
  compatibleGroupMsg: string;
  rejectedSeparateMsg: string;
  confidenceLabel: string;
  gtinVerifiedTag: string;
  reasonLabel: string;
  extractedALabel: string;
  extractedBLabel: string;
  presetS24Storage: string;
  presetIdenticalGtin: string;
  presetColorMismatch: string;
  presetPackagingMismatch: string;
  presetConditionMismatch: string;

  // InternationalImportsView & InternationalProductDetail
  intlEyebrow: string;
  intlHeroTitlePrefix: string;
  intlHeroDesc: string;
  deliveryDestCountryLabel: string;
  showingFreeShippingBtn: string;
  browseFreeShippingBtn: string;
  deliverableItemsForPrefix: string;
  forCountryConnector: string;
  verifiedFreeShippingCountLabel: string;
  fastDeliveryCountLabel: string;
  intlHeroImgAlt: string;
  aliReadyTitle: string;
  aliReadyDescBefore: string;
  aliReadyDescAfter: string;
  aliExpressPortalsLink: string;
  searchImportsPlaceholderPrefix: string;
  filterByCategoryAria: string;
  filterBySupplierAria: string;
  allSuppliersOpt: string;
  demoSampleSupplierLabel: string;
  sortProductsAria: string;
  bestValueOpt: string;
  lowestTotalPriceOpt: string;
  fastestDeliveryOpt: string;
  lowestItemPriceOpt: string;
  shippingFiltersGroupAria: string;
  allShippingTab: string;
  freeShippingTab: string;
  paidShippingTab: string;
  fastDeliveryTab: string;
  unverifiedShippingTab: string;
  hideComparisonBtn: string;
  sideBySideIntlTitle: string;
  clearAllBtn: string;
  closeComparisonAria: string;
  itemPriceCol: string;
  shippingToPrefix: string;
  estDeliveryCol: string;
  estDutyTaxCol: string;
  indicativeTotalCol: string;
  unverifiedLabel: string;
  freeShippingLabel: string;
  checkoutBtn: string;
  noIntlProductsTitlePrefix: string;
  noIntlProductsDesc: string;
  demoReferenceLabel: string;
  unverifiedDeliveryForPrefix: string;
  freeShippingToPrefix: string;
  fastDeliveryTag: string;
  shippingWord: string;
  transitTimeUnverified: string;
  estLandedTotalLabel: string;
  costBreakdownBtn: string;
  removeFromComparisonAriaPrefix: string;
  compareItemAriaPrefix: string;
  openSupplierCheckoutAriaPrefix: string;
  buyBtn: string;
  landedCostAssumptionsPrefix: string;
  landedCostAssumptionsBody1: string;
  landedCostAssumptionsBody2: string;
  landedCostAssumptionsBody3: string;
  landedCostAssumptionsBody4: string;
  landedCostAssumptionsDisclaimer: string;
  backToIntlImportsBtn: string;
  unavailableForPrefix: string;
  unavailableProductFallback: string;
  deliveringToLabel: string;
  lastVerifiedLabel: string;
  demoSampleBadge: string;
  productOverviewHeading: string;
  categoryPrefix: string;
  availabilityPrefix: string;
  supplierRatingPrefix: string;
  ordersRecordedSuffix: string;
  officialIntlSupplierLabel: string;
  supplierPortalLink: string;
  affiliateDisclosureText: string;
  sourceUrlLabel: string;
  indicativeItemPriceLabel: string;
  originalSupplierPricePrefix: string;
  indicativeTotalToPrefix: string;
  excludesUnverifiedShipping: string;
  verifiedShippingOptionLabel: string;
  unverifiedDeliveryInfoLabel: string;
  shippingCostLabel: string;
  freeZeroLabel: string;
  unverifiedConfirmCheckout: string;
  unverifiedTransitWindow: string;
  carrierMethodLabel: string;
  freeShippingConditionLabel: string;
  indicativeEstimatorPrefix: string;
  productPriceConvertedLabel: string;
  intlShippingLabel: string;
  freeWord: string;
  estImportDutyLabel: string;
  estVatImportTaxLabel: string;
  indicativeTotalLandedCostLabel: string;
  importantNoticeLabel: string;
  visitSupplierPortalDemoBtn: string;
  buyOfficialCheckoutBtn: string;
  supplierCheckoutUnavailableBtn: string;
  inComparisonBtn: string;
  compareBtn: string;
  comparableImportsHeadingPrefix: string;
  paidShippingLabel: string;
  unverifiedShippingLabel: string;
  verifiedImportBadge: string;
  supplierBaseLabel: string;
  marketHubMarkupLabel: string;
  skuLabel: string;
  sizesLabel: string;
  colorsLabel: string;
  sellerLabel: string;

  // Charts, TrendsView & BusinessReportsPanel
  dqVerified: string;
  dqEstimated: string;
  dqStale: string;
  dqInsufficient: string;
  noPriceSnapshotsYet: string;
  snapshotSingular: string;
  snapshotPlural: string;
  interactivePriceHistoryTitle: string;
  vsPreviousLabel: string;
  filterPriceHistoryCountryAria: string;
  allCountriesOpt: string;
  onlySuffix: string;
  allTimeShort: string;
  previousPriceLabel: string;
  windowTrendLabel: string;
  lowHighLabel: string;
  firstSeenLabel: string;
  lastCheckedLabel: string;
  priceHistoryChartAria: string;
  sourcePrefix: string;
  prevShort: string;
  stockPrefix: string;
  clickPointToPin: string;
  observedStockChangesLabel: string;
  categoryDistributionTitle: string;
  productWordSingular: string;
  productWordPlural: string;
  listingWordSingular: string;
  listingWordPlural: string;
  inStockLabel: string;
  lowStockLabel: string;
  outOfStockLabel: string;
  unavailableShortLabel: string;
  noVerifiedObservationsWindow: string;
  insufficientDemandEvents: string;
  demandTimelineTitle: string;
  searchesWord: string;
  priceSnapshotsWord: string;
  demandChartAria: string;
  insufficientTimeSeriesPrefix: string;
  insufficientTimeSeriesSuffix: string;
  observedMarketPriceBand: string;
  rangePrefix: string;
  priceBandChartAria: string;
  trendsPageTitlePrefix: string;
  trendsPageDescPrefix: string;
  tab10Pillar: string;
  tabBusinessReports: string;
  tabBiSubscriptions: string;
  analyzingBtn: string;
  aiMarketBriefBtn: string;
  countryLabel: string;
  allMarketsEacDrc: string;
  allTimePreset: string;
  dateFromAria: string;
  dateToAria: string;
  toConnector: string;
  verifiedSellersFeedsOnly: string;
  dataQualityStandardsLabel: string;
  estimatedFxImportLabel: string;
  insufficientDataLabel: string;
  staleOver7dLabel: string;
  executiveMarketBriefTitle: string;
  engineLabel: string;
  geminiAiEngine: string;
  deterministicEngine: string;
  kpiTrackedProducts: string;
  kpiActiveCountriesSuffix: string;
  kpiVerifiedListings: string;
  kpiOfApprovedPrefix: string;
  kpiOfApprovedSuffix: string;
  kpiEstimatedDemo: string;
  kpiStale7dSuffix: string;
  kpiSearchesWindow: string;
  kpiTimestampedQueries: string;
  kpiPriceSnapshots: string;
  kpiRisingWord: string;
  kpiFallingWord: string;
  kpiQualityAudit: string;
  pillar1Title: string;
  pillar1Desc: string;
  observationsSuffix: string;
  offersVerifiedCol: string;
  searchInterestCol: string;
  lowestPrefixCol: string;
  avgPrefixCol: string;
  dataQualityCol: string;
  insufficientCountryObs: string;
  pillar2Title: string;
  pillar2Desc: string;
  windowSearchesSuffix: string;
  insufWindowLogs: string;
  pillar9Title: string;
  pillar9Desc: string;
  noBrandObservations: string;
  countryWord: string;
  interestWord: string;
  pillar3Title: string;
  pillar3Desc: string;
  pillar3Empty: string;
  snapshotsWord: string;
  pillar4Title: string;
  pillar4Desc: string;
  pillar4Empty: string;
  pillar5Title: string;
  pillar5DescPrefix: string;
  inStockRateSuffix: string;
  verifiedCoverageSuffix: string;
  stockTransitionsTitle: string;
  pillar6Title: string;
  pillar6Desc: string;
  sellersVerifiedCol: string;
  countriesCol: string;
  lowHighColPrefix: string;
  spreadCol: string;
  competitionCol: string;
  pillar7TitlePrefix: string;
  pillar7Desc: string;
  crossBorderGapCol: string;
  qualityCol: string;
  oneMarketOnly: string;
  pillar8Title: string;
  pillar8Desc: string;
  pillar8Empty: string;
  importItemCol: string;
  destinationCol: string;
  originColPrefix: string;
  estLandedCol: string;
  localVerifiedAvgCol: string;
  estGapCol: string;
  shippingUnverified: string;
  vsLocalSuffix: string;
  pillar10Title: string;
  pillar10DescPart1: string;
  pillar10DescPart2: string;
  pillar10DescPart3: string;
  recordedSearchQueriesTitle: string;
  noSearchLogsInFilter: string;
  searchesResultsSuffix: string;
  highestDemandProductsTitle: string;
  searchesLabel: string;
  clicksLabel: string;

  // BusinessReportsPanel
  biSubscriptionsBadge: string;
  biGateHeadline: string;
  biGateDesc: string;
  openBusinessReportsBtn: string;
  biSignInGateDesc: string;
  signInToContinueBtn: string;
  orgTeamNameLabel: string;
  orgPlaceholder: string;
  billingCycleLabel: string;
  monthlyBillingOpt: string;
  annualBillingOpt: string;
  settlementChannelLabel: string;
  mostPopularTag: string;
  freeLabel: string;
  perMonthUsdPrefix: string;
  marketWordSingular: string;
  marketWordPlural: string;
  dayArchiveSuffix: string;
  csvExportsIncluded: string;
  overviewOnlyLabel: string;
  includedPublicExplorerBtn: string;
  activeSubscriptionBtn: string;
  activatingBtn: string;
  activatePrefixBtn: string;
  signInToSubscribeBtn: string;
  unableLoadExecReports: string;
  authorizedBiAccessPrefix: string;
  validUntilPrefix: string;
  subscriptionPlansBtn: string;
  preparingCsvBtn: string;
  downloadCsvReportBtn: string;
  reportPriceDistLabel: string;
  reportPriceDistDesc: string;
  reportAvgSellingLabel: string;
  reportAvgSellingDesc: string;
  reportCountryCompLabel: string;
  reportCountryCompDesc: string;
  reportSellerRankLabel: string;
  reportSellerRankDesc: string;
  reportCategoryPerfLabel: string;
  reportCategoryPerfDesc: string;
  reportImportOppLabel: string;
  reportImportOppDesc: string;
  reportShortagesLabel: string;
  reportShortagesDesc: string;
  reportPriceMoveLabel: string;
  reportPriceMoveDesc: string;
  insufficientPriceDist: string;
  samplesCol: string;
  minColPrefix: string;
  averageCol: string;
  stdDevCol: string;
  verifiedMeanColPrefix: string;
  allOffersMeanCol: string;
  crossBorderMeanCol: string;
  spreadPctCol: string;
  offersCol: string;
  noVerifiedOffer: string;
  scopePrefix: string;
  activeListingsChartPrefix: string;
  listingsWord: string;
  noOffersShort: string;
  localCurrencyPrefix: string;
  productsCol: string;
  verifiedTotalCol: string;
  avgPriceColPrefix: string;
  medianPriceCol: string;
  inStockPctCol: string;
  searchesCol: string;
  rankCol: string;
  sellerCol: string;
  verifiedActiveCol: string;
  cheapestWinsCol: string;
  avgVsMarketCol: string;
  clicksCol: string;
  categoryCol: string;
  activeListingsCol: string;
  verifiedShareCol: string;
  windowSearchesCol: string;
  shortageOffersCol: string;
  importAssumptionsBanner: string;
  importProductCol: string;
  shippingCol: string;
  estDutyVatCol: string;
  totalLandedCol: string;
  noImportOppFilter: string;
  noLocalMatch: string;
  saveWord: string;
  inLowOutCol: string;
  knownUnitsCol: string;
  shortageDriverCol: string;
  lastStockEventCol: string;
  noShortagesDetected: string;
  unknownWord: string;
  noChangeEvent: string;
  chronologicalPriceBandPrefix: string;
  recordedAtCol: string;
  sellerCountrySubCol: string;
  previousColPrefix: string;
  observedColPrefix: string;
  deltaCol: string;
  baselineWord: string;
}

const VIEWS_COPY: Record<StorefrontLanguage, ViewsCopy> = {
  en: {
    multiCurrencyCatalog: 'Multi-currency live catalog',
    addedToCartPrefix: 'Added "',
    addedToCartSuffix: '" to your internal platform checkout cart.',
    listingReportSubmitted: 'Listing report submitted for administrator review.',
    customerDashboardTab: 'Customer Dashboard',
    vendorDashboardTab: 'Vendor Dashboard',
    superAdminTab: 'Super Admin',
    signedInAsPrefix: 'Signed in as',
    signOutBtn: 'Sign Out',
    signInSwitchAccountBtn: 'Sign In / Switch Account',

    authModalTitle: 'Account & Role Access',
    closeSignInDialog: 'Close sign in dialog',
    authTabSignIn: 'Sign In',
    authTabRegister: 'Register',
    authTabAdmin: 'Super Admin',
    authEmailPasswordRequired: 'Email and password are required.',
    authSignInFailed: 'Sign in failed.',
    authRegistrationValidation: 'Enter your full name, a valid email, and a password of at least 8 characters.',
    authRegistrationFailed: 'Registration failed.',
    authAdminClaimValidation: 'Provide a valid admin email and choose a password of at least 8 characters.',
    authAdminPasscodeRequired: 'Enter the administrator passcode or password.',
    authAdminFailed: 'Administrator authentication failed.',
    authDemoSessionFailed: 'Unable to start demo session.',
    emailAddressLabel: 'Email Address',
    passwordLabel: 'Password',
    passwordMinPlaceholder: 'Minimum 8 characters',
    signingInBtn: 'Signing in...',
    fullNameLabel: 'Full Name',
    accountRoleLabel: 'Account Role',
    roleCustomerOpt: 'Customer (Watchlist & Price Alerts)',
    roleVendorOpt: 'Vendor (Storefront & CSV Uploads)',
    roleResearcherOpt: 'Market Researcher (Analytics & AI Matching)',
    primaryCountryMarketLabel: 'Primary Country Market',
    passwordMinEightLabel: 'Password (min. 8 characters)',
    creatingAccountBtn: 'Creating account...',
    createAccountBtn: 'Create Account',
    adminFirstRunSetup: 'First-run setup: No server passcode is set yet. Claim Super Admin access by creating the initial administrator password.',
    adminEnvPasscodeActive: 'Server ADMIN_PASSCODE is active. Enter the configured administrator passcode.',
    adminClaimedPrompt: 'Enter your claimed Super Admin email and password.',
    adminEmailLabel: 'Administrator Email',
    chooseAdminPasswordLabel: 'Choose Admin Password (min. 8 chars)',
    adminPasswordPasscodeLabel: 'Admin Password / Passcode',
    verifyingBtn: 'Verifying...',
    claimSuperAdminBtn: 'Claim Super Admin Access',
    signInSuperAdminBtn: 'Sign In as Super Admin',
    exploreDemoAccountsLabel: 'Explore Instantly with a Standard Evaluation Account',
    demoCustomerBtn: 'Demo Customer',
    demoVendorBtn: 'Demo Vendor',
    demoResearcherBtn: 'Researcher',

    customerPortalTitle: 'Customer Watchlist & Account Portal',
    customerPortalGateDesc: 'Sign in or start a Demo Customer session to manage saved products, price drop alerts, side-by-side comparisons, and platform orders.',
    customerPortalGateCta: 'Sign In or Try Demo Customer',
    tabOverview: 'Overview',
    tabFavorites: 'Favorites',
    tabAlerts: 'Price Alerts',
    tabComparisons: 'Comparisons',
    tabRecent: 'Recently Viewed',
    tabCartOrders: 'Cart & Orders',
    tabSettings: 'Settings',
    savedProductsMetric: 'Saved Products',
    activePriceAlertsMetric: 'Active Price Alerts',
    compareQueueMetric: 'Compare Queue',
    platformOrdersMetric: 'Platform Orders',
    notificationsTitle: 'Notifications & Price Drops',
    markAllReadBtn: 'Mark all read',
    noNotificationsYet: 'No notifications yet.',
    mySavedProductsTitle: 'My Saved Products',
    savedProductsEmpty: 'Save products from the marketplace to monitor price shifts here.',
    lowestAvailableLabel: 'Lowest available:',
    removeBtn: 'Remove',
    targetPriceAlertsTitle: 'Target Price Alerts',
    priceAlertsEmpty: 'Open any product comparison page to create a price drop alert.',
    targetLabel: 'Target:',
    triggeredLabel: 'Triggered',
    monitoringActiveListings: 'Monitoring active listings',
    deleteAlertAriaPrefix: 'Delete alert for',
    sideBySideComparisonTitle: 'Side-by-Side Product Comparison',
    comparisonsEmpty: 'Click the scale icon on any marketplace cards to compare them side by side.',
    productCol: 'Product',
    brandCol: 'Brand',
    sellersCol: 'Sellers',
    lowestCol: 'Lowest',
    actionCol: 'Action',
    recentlyViewedTitle: 'Recently Viewed Products',
    recentlyViewedEmpty: 'Products you inspect in the marketplace will appear here.',
    platformCartTitle: 'Platform Checkout Cart (Internal Verified Vendors Only)',
    platformCartEmpty: 'Your internal checkout cart is empty. External store listings open directly on the merchant website.',
    eachLabel: 'each',
    quantityForAriaPrefix: 'Quantity for',
    deliveryAddressLabel: 'Delivery Address',
    activeZonesLabel: 'Active zones:',
    paymentMethodFoundationLabel: 'Payment Method Foundation',
    subtotalLabel: 'Subtotal:',
    recordingOrderBtn: 'Recording Order...',
    placePlatformOrderBtn: 'Place Platform Order',
    orderRecordedPrefix: 'Order',
    orderHistoryTitle: 'Order History',
    noOrdersPlacedYet: 'No orders placed yet.',
    customerAccountSettingsTitle: 'Customer Account Settings',
    accountNameLabel: 'Account Name',
    roleLabel: 'Role',
    defaultCountryLabel: 'Default Country',
    preferredDisplayCurrencyLabel: 'Preferred Display Currency',

    verifiedStoresConnectorsTitle: 'Verified Stores & Marketplace Connectors',
    verifiedStoresConnectorsDesc: 'Every source on Rwanda MarketHub states its country origin, supported shipping destinations, and connector health transparently. Unavailable external marketplaces are never simulated with fabricated products.',
    registeredStoresHeading: 'Registered Stores',
    servingPrefix: 'Serving',
    acrossEastCentralAfrica: 'Across East & Central Africa',
    crossBorderDeliveryTag: 'Cross-Border Delivery',
    localFulfillmentTag: 'Local Fulfillment',
    deliversToLabel: 'Delivers to:',
    originLabel: 'Origin:',
    visitStorefrontLink: 'Visit Storefront',
    regionalSourceRegistryTitle: 'Regional Marketplace Source Registry',
    marketplaceSourceCol: 'Marketplace Source',
    countryCol: 'Country',
    integrationModeCol: 'Integration Mode',
    operationalStatusCol: 'Operational Status',
    detailsCol: 'Details',
    statusActive: 'Active',
    statusUnavailable: 'Unavailable',
    regionalPriceIntelligenceTag: 'Regional Price Intelligence',
    eastCentralAfricaIntelTag: 'East & Central Africa Market Intelligence',
    everyMarketplaceOneSearch: 'Every Marketplace. One Search.',
    marketplaceExploreSubtitlePrefix: 'Compare local and cross-border seller prices for',
    marketplaceExploreSubtitleSuffix: 'across Rwanda, Kenya, Uganda, Tanzania, Burundi, and DRC with transparent FX conversion and landed cost estimates.',
    searchProductsAcrossAria: 'Search products across marketplaces',
    searchPlaceholderShort: 'Search Samsung S24, MacBook M3, Starlink, Coffee...',
    hideFiltersBtn: 'Hide Filters',
    filterCatalogBtn: 'Filter Catalog',
    productsInPrefix: 'Products in',
    availableSellerOffersLabel: 'Available Seller Offers',
    activeSourcesLabel: 'Active Sources',
    displayCurrencyLabel: 'Display Currency',
    compareSellersHeading: 'Compare Prices Across Sellers',
    compareSellersPageDesc: 'Click any product to inspect local vs cross-border quotes, original currencies, and delivery estimates for',
    filterCatalogAria: 'Filter comparison catalog',
    searchShortPlaceholder: 'Search products...',
    defaultLabel: 'Default',
    vatLabel: 'VAT',
    dutyLabel: 'Duty',
    activeMarketsLabel: 'Active Markets',
    deliveryZonesLabel: 'Delivery Zones',
    indicativeDbRates: 'Indicative DB rates',
    syncedLabel: 'Synced',
    allShippingToPrefix: 'All Shipping to',
    localSellersOnlyBtn: 'Local Sellers Only',
    allCategoriesOpt: 'All Categories',
    sortShortLabel: 'Sort',
    mostSearchedOpt: 'Most Searched',
    lowestPriceOpt: 'Lowest Price',
    highestPriceOpt: 'Highest Price',
    newestListingsOpt: 'Newest Listings',
    brandLabel: 'Brand',
    allBrandsOpt: 'All Brands',
    conditionLabel: 'Condition',
    anyConditionOpt: 'Any Condition',
    newOpt: 'New',
    refurbishedOpt: 'Refurbished',
    usedOpt: 'Used',
    availabilityLabel: 'Availability',
    allAvailabilityOpt: 'All Availability',
    inStockOpt: 'In Stock',
    lowStockOpt: 'Low Stock',
    resetFiltersBtn: 'Reset Filters',
    noMatchingProductsFound: 'No matching products found',
    inCountryPrefix: 'in',
    clearFiltersPrompt: 'Try clearing active price, condition, or category filters to inspect the full indexed catalog.',
    clearAllFiltersBtn: 'Clear All Filters',
    offerSingular: 'Offer',
    offerPlural: 'Offers',
    localShortTag: 'Local',
    fromLabel: 'From',
    indicativeLabel: 'indicative',
    origShortLabel: 'Orig:',
    marketAvgLabel: 'Market Avg',
    compareSellersBtn: 'Compare Sellers',
    saveToFavoritesAriaPrefix: 'Save to favorites:',
    addToComparisonAriaPrefix: 'Add to comparison list:',
    demoTooltipAll: 'Demonstration catalog listing — not scraped from live third-party marketplaces.',
    demoTooltipPartial: 'Includes demonstration catalog offers alongside verified listings.',
    includesDemoBadge: 'Includes DEMO',

    regionalCompHeader: 'Regional Price Comparison & Variant Matching',
    regionalCompDesc: 'Compare verified offers across Rwanda, Kenya, Uganda, Tanzania, and International Imports with strict variant separation, original seller currencies, delivery fees, and indicative landed cost.',
    trackedProductLabel: 'Tracked Product',
    deliveryDestLabel: 'Delivery Destination',
    shortlistLabel: 'Shortlist',
    removeFromShortlistBtn: 'Remove from shortlist',
    openFullProductPageBtn: 'Open Full Product Page',
    cheapestVerifiedSellerLabel: 'Cheapest Verified Seller',
    highestVerifiedSellerLabel: 'Highest Verified Seller',
    noActiveOffersLabel: 'No active offers',
    averageMarketPriceLabel: 'Average Market Price',
    acrossNewInStockOffers: 'Across brand-new in-stock offers',
    comparabilitySplitLabel: 'Comparability Split',
    directWord: 'Direct',
    adjustedWord: 'Adjusted',
    strictGuardNote: 'Strict delivery, tax & condition guard',
    crossBorderSnapshotPrefix: 'Cross-Border Regional Snapshot (Delivered to',
    clickMarketCardHint: 'Click any market card to filter offers below',
    noListingLabel: 'No listing',
    estLandedPrefix: 'Est. landed:',
    awaitingVerifiedSupply: 'Awaiting verified supply',
    priceEquivalencePolicyLabel: 'Price Equivalence Policy:',
    allMarketsTab: 'All Markets',
    comparabilityLabel: 'Comparability:',
    allOffersOpt: 'All Offers',
    directLocalMatchesOpt: 'Direct Local Matches',
    crossBorderLandedOpt: 'Cross-Border / Landed Cost',
    noOffersMatchFilters: 'No offers match the selected market and comparability filters for this product.',
    sellerCountryCol: 'Seller & Country',
    originalPriceCol: 'Original Price',
    convertedCol: 'Converted',
    deliveryEstLandedCol: 'Delivery & Est. Landed',
    stockVerifiedCol: 'Stock & Verified',
    comparabilityCol: 'Comparability',
    linkCol: 'Link',
    cheapestVerifiedTag: 'Cheapest Verified',
    highestVerifiedTag: 'Highest Verified',
    deliveryColon: 'Delivery:',
    confirmAtCheckout: 'Confirm at checkout',
    landedColon: 'Landed:',
    indicativeUnavailable: 'Indicative unavailable',
    dutyWord: 'Duty',
    taxWord: 'Tax',
    leftShort: 'left',
    verifiedShort: 'Verified',
    supplierShort: 'Supplier',
    visitShort: 'Visit',
    directLocalMatchBadge: 'Direct Local Match',
    compareViaLandedBadge: 'Compare via Landed Cost',
    notDirectlyEquivalentBadge: 'Not Directly Equivalent',
    matcherTitle: 'Product Matching & Variant Compatibility Guard',
    matcherSubtitle: 'Inspect how manufacturer, brand, model number, GTIN/EAN/UPC, storage, RAM, colour, size, weight, packaging, and condition prevent false matches.',
    hideInspectorBtn: 'Hide Inspector',
    testMatchingBtn: 'Test Product Matching',
    presetsLabel: 'Presets:',
    listingATitleLabel: 'Listing A Title',
    listingBTitleLabel: 'Listing B Title',
    optionalGtinPlaceholderA: 'Optional GTIN / EAN / UPC (e.g. 8806095308432)',
    optionalGtinPlaceholderB: 'Optional GTIN / EAN / UPC (e.g. 8806095308449)',
    evaluatingBtn: 'Evaluating...',
    evaluateCompatBtn: 'Evaluate Compatibility',
    compatibleGroupMsg: 'Compatible — Safe to Group as Identical Product',
    rejectedSeparateMsg: 'Rejected — Kept Separate to Prevent Variant Confusion',
    confidenceLabel: 'Confidence',
    gtinVerifiedTag: 'GTIN Verified',
    reasonLabel: 'Reason:',
    extractedALabel: 'Extracted A:',
    extractedBLabel: 'Extracted B:',
    presetS24Storage: 'S24 Ultra 256GB vs 512GB',
    presetIdenticalGtin: 'Identical GTIN & Specs',
    presetColorMismatch: 'Colour Mismatch',
    presetPackagingMismatch: 'Packaging & Weight Mismatch',
    presetConditionMismatch: 'New vs Refurbished',

    intlEyebrow: 'Cross-Border Affiliate Discovery · East Africa',
    intlHeroTitlePrefix: 'International Imports with Verified Shipping to',
    intlHeroDesc: 'Discover products from authorised global suppliers with destination-checked shipping, free-shipping eligibility, and indicative landed-cost breakdowns. Purchases complete directly on the official supplier’s checkout.',
    deliveryDestCountryLabel: 'Delivery Destination Country',
    showingFreeShippingBtn: 'Showing Free Shipping',
    browseFreeShippingBtn: 'Browse Verified Free Shipping',
    deliverableItemsForPrefix: 'deliverable items for',
    forCountryConnector: 'for',
    verifiedFreeShippingCountLabel: 'verified free shipping',
    fastDeliveryCountLabel: 'fast delivery (≤12 days)',
    intlHeroImgAlt: 'International air-freight parcels and electronics prepared for East Africa delivery',
    aliReadyTitle: 'AliExpress Affiliate API Integration Ready — Awaiting Approved Credentials',
    aliReadyDescBefore: 'Live AliExpress product and shipping sync activates once approved App Key, App Secret, and Tracking ID are configured in server environment variables. Listings marked',
    aliReadyDescAfter: 'below are reference sample items illustrating country-verified shipping and landed-cost calculations.',
    aliExpressPortalsLink: 'AliExpress Portals',
    searchImportsPlaceholderPrefix: 'Search imports shipping to',
    filterByCategoryAria: 'Filter by category',
    filterBySupplierAria: 'Filter by supplier',
    allSuppliersOpt: 'All Suppliers',
    demoSampleSupplierLabel: 'DEMO Sample Supplier',
    sortProductsAria: 'Sort products',
    bestValueOpt: 'Best Value',
    lowestTotalPriceOpt: 'Lowest Total Price',
    fastestDeliveryOpt: 'Fastest Delivery',
    lowestItemPriceOpt: 'Lowest Item Price',
    shippingFiltersGroupAria: 'Shipping filters',
    allShippingTab: 'All Shipping',
    freeShippingTab: 'Free Shipping',
    paidShippingTab: 'Paid Shipping',
    fastDeliveryTab: 'Fast Delivery',
    unverifiedShippingTab: 'Unverified Shipping',
    hideComparisonBtn: 'Hide Comparison',
    sideBySideIntlTitle: 'Side-by-Side International Comparison',
    clearAllBtn: 'Clear All',
    closeComparisonAria: 'Close comparison panel',
    itemPriceCol: 'Item Price',
    shippingToPrefix: 'Shipping to',
    estDeliveryCol: 'Est. Delivery',
    estDutyTaxCol: 'Est. Duty & Tax',
    indicativeTotalCol: 'Indicative Total',
    unverifiedLabel: 'Unverified',
    freeShippingLabel: 'Free Shipping',
    checkoutBtn: 'Checkout',
    noIntlProductsTitlePrefix: 'No matching international products with verified shipping to',
    noIntlProductsDesc: 'Rwanda MarketHub only displays products that have an explicit shipping option for your selected country. Try clearing your filters or selecting another destination country.',
    demoReferenceLabel: 'DEMO Reference',
    unverifiedDeliveryForPrefix: 'Unverified delivery info for',
    freeShippingToPrefix: 'Free shipping to',
    fastDeliveryTag: 'Fast delivery',
    shippingWord: 'Shipping',
    transitTimeUnverified: 'Transit time unverified',
    estLandedTotalLabel: 'Est. Landed Total',
    costBreakdownBtn: 'Cost Breakdown',
    removeFromComparisonAriaPrefix: 'Remove from comparison:',
    compareItemAriaPrefix: 'Compare:',
    openSupplierCheckoutAriaPrefix: 'Open supplier checkout for',
    buyBtn: 'Buy',
    landedCostAssumptionsPrefix: 'Landed Cost Assumptions for',
    landedCostAssumptionsBody1: 'Estimated',
    landedCostAssumptionsBody2: 'import duty,',
    landedCostAssumptionsBody3: 'VAT/tax, and',
    landedCostAssumptionsBody4: 'based on',
    landedCostAssumptionsDisclaimer: 'All totals are indicative estimates only — not official customs assessments or guaranteed supplier checkout prices.',
    backToIntlImportsBtn: 'Back to International Imports',
    unavailableForPrefix: 'Unavailable for',
    unavailableProductFallback: 'This international product is not currently available for your selected country.',
    deliveringToLabel: 'Delivering to',
    lastVerifiedLabel: 'Last verified',
    demoSampleBadge: 'DEMO SAMPLE',
    productOverviewHeading: 'Product Overview',
    categoryPrefix: 'Category:',
    availabilityPrefix: 'Availability:',
    supplierRatingPrefix: 'Supplier rating:',
    ordersRecordedSuffix: 'orders recorded',
    officialIntlSupplierLabel: 'Official International Supplier',
    supplierPortalLink: 'Supplier Portal',
    affiliateDisclosureText: 'Affiliate discovery listing: clicking purchase redirects you to the supplier’s official checkout. Rwanda MarketHub does not hold inventory, process international supplier payments, or act as customs broker in this phase.',
    sourceUrlLabel: 'Source URL:',
    indicativeItemPriceLabel: 'Indicative Item Price',
    originalSupplierPricePrefix: 'Original supplier price:',
    indicativeTotalToPrefix: 'Indicative Total to',
    excludesUnverifiedShipping: 'Excludes unverified shipping charge',
    verifiedShippingOptionLabel: 'Verified Shipping Option',
    unverifiedDeliveryInfoLabel: 'Unverified Delivery Info',
    shippingCostLabel: 'Shipping Cost',
    freeZeroLabel: 'Free (0.00)',
    unverifiedConfirmCheckout: 'Unverified — confirm at checkout',
    unverifiedTransitWindow: 'Unverified transit window',
    carrierMethodLabel: 'Carrier / Method',
    freeShippingConditionLabel: 'Free-Shipping Condition',
    indicativeEstimatorPrefix: 'Indicative Landed Cost Estimator',
    productPriceConvertedLabel: 'Product price (indicative conversion)',
    intlShippingLabel: 'International shipping',
    freeWord: 'Free',
    estImportDutyLabel: 'Estimated import duty',
    estVatImportTaxLabel: 'Estimated VAT / import tax',
    indicativeTotalLandedCostLabel: 'Indicative Total Landed Cost',
    importantNoticeLabel: 'Important notice:',
    visitSupplierPortalDemoBtn: 'Visit Official Supplier Portal (DEMO)',
    buyOfficialCheckoutBtn: 'Buy on Official Supplier Checkout',
    supplierCheckoutUnavailableBtn: 'Supplier Checkout Link Unavailable',
    inComparisonBtn: 'In Comparison',
    compareBtn: 'Compare',
    comparableImportsHeadingPrefix: 'Comparable Imports Shipping to',
    paidShippingLabel: 'Paid Shipping',
    unverifiedShippingLabel: 'Unverified Shipping',
    verifiedImportBadge: 'IMPORTED',
    supplierBaseLabel: 'Supplier Base',
    marketHubMarkupLabel: 'MarketHub Markup',
    skuLabel: 'SKU',
    sizesLabel: 'Sizes',
    colorsLabel: 'Colors',
    sellerLabel: 'Seller',

    dqVerified: 'Verified',
    dqEstimated: 'Estimated',
    dqStale: 'Stale',
    dqInsufficient: 'Insufficient data',
    noPriceSnapshotsYet: 'No historical price snapshots recorded for this product yet.',
    snapshotSingular: 'snapshot',
    snapshotPlural: 'snapshots',
    interactivePriceHistoryTitle: 'Interactive Price & Stock History',
    vsPreviousLabel: 'vs previous',
    filterPriceHistoryCountryAria: 'Filter price history by seller country',
    allCountriesOpt: 'All Countries',
    onlySuffix: 'Only',
    allTimeShort: 'All',
    previousPriceLabel: 'Previous Price',
    windowTrendLabel: 'Window Trend',
    lowHighLabel: 'Low / High',
    firstSeenLabel: 'First Seen',
    lastCheckedLabel: 'Last Checked',
    priceHistoryChartAria: 'Interactive historical price movement and stock change line chart',
    sourcePrefix: 'Source:',
    prevShort: 'prev',
    stockPrefix: 'Stock:',
    clickPointToPin: 'Click any point to pin snapshot',
    observedStockChangesLabel: 'Observed Stock Changes',
    categoryDistributionTitle: 'Category Distribution (Observed Listings)',
    productWordSingular: 'product',
    productWordPlural: 'products',
    listingWordSingular: 'listing',
    listingWordPlural: 'listings',
    inStockLabel: 'In Stock',
    lowStockLabel: 'Low Stock',
    outOfStockLabel: 'Out of Stock',
    unavailableShortLabel: 'Unavailable',
    noVerifiedObservationsWindow: 'No verified observations in selected filter window.',
    insufficientDemandEvents: 'Insufficient timestamped demand events in selected date window.',
    demandTimelineTitle: 'Timestamped Search Events & Price Snapshots by Day',
    searchesWord: 'Searches',
    priceSnapshotsWord: 'Price Snapshots',
    demandChartAria: 'Daily demand and price snapshot timeline chart',
    insufficientTimeSeriesPrefix: 'Insufficient time-series points (',
    insufficientTimeSeriesSuffix: 'day observed; need 2+ days to plot price movement).',
    observedMarketPriceBand: 'Observed Market Price Band',
    rangePrefix: 'Range:',
    priceBandChartAria: 'Average price movement and min-max band over time',

    trendsPageTitlePrefix: 'East African Retail Market Intelligence',
    trendsPageDescPrefix: 'Timestamped price dispersion, supply shortages, cross-border gaps, search demand, and downloadable executive reports in',
    tab10Pillar: '10-Pillar Dashboard',
    tabBusinessReports: 'Business Reports & CSV',
    tabBiSubscriptions: 'BI Subscriptions',
    analyzingBtn: 'Analyzing...',
    aiMarketBriefBtn: 'AI Market Brief',
    countryLabel: 'Country',
    allMarketsEacDrc: 'All Markets (EAC + DRC)',
    allTimePreset: 'All Time',
    dateFromAria: 'Date from',
    dateToAria: 'Date to',
    toConnector: 'to',
    verifiedSellersFeedsOnly: 'Verified sellers & feeds only',
    dataQualityStandardsLabel: 'Data Quality Standards:',
    estimatedFxImportLabel: 'Estimated (FX / Import)',
    insufficientDataLabel: 'Insufficient Data',
    staleOver7dLabel: 'Stale (>7d)',
    executiveMarketBriefTitle: 'Executive Market Brief',
    engineLabel: 'Engine:',
    geminiAiEngine: 'Gemini AI',
    deterministicEngine: 'Deterministic Analytics',
    kpiTrackedProducts: 'Tracked Products',
    kpiActiveCountriesSuffix: 'active countries',
    kpiVerifiedListings: 'Verified Listings',
    kpiOfApprovedPrefix: 'of',
    kpiOfApprovedSuffix: 'approved',
    kpiEstimatedDemo: 'Estimated / Demo',
    kpiStale7dSuffix: 'stale (>7d)',
    kpiSearchesWindow: 'Searches in Window',
    kpiTimestampedQueries: 'timestamped queries',
    kpiPriceSnapshots: 'Price Snapshots',
    kpiRisingWord: 'rising',
    kpiFallingWord: 'falling',
    kpiQualityAudit: 'Quality Audit',
    pillar1Title: '1. Popular Products by Country',
    pillar1Desc: 'Ranked per country from buyer search counts, listing clicks, and verified offer depth.',
    observationsSuffix: 'country-product observations',
    offersVerifiedCol: 'Offers (Verified)',
    searchInterestCol: 'Search Interest',
    lowestPrefixCol: 'Lowest',
    avgPrefixCol: 'Avg',
    dataQualityCol: 'Data Quality',
    insufficientCountryObs: 'Insufficient country-level observations for current filter settings.',
    pillar2Title: '2. Most Searched Categories',
    pillar2Desc: 'Timestamped search log matches in selected window alongside cumulative catalog interest.',
    windowSearchesSuffix: 'window searches',
    insufWindowLogs: 'Insuf. window logs',
    pillar9Title: '9. Brand Popularity',
    pillar9Desc: 'Buyer search demand, multi-country availability, and average observed price by brand.',
    noBrandObservations: 'No brand observations under active filters.',
    countryWord: 'country',
    interestWord: 'interest',
    pillar3Title: '3. Fast-Rising Product Prices',
    pillar3Desc: 'Computed strictly from offers with 2+ timestamped price snapshots in window.',
    pillar3Empty: 'No offers recorded a verified price increase across 2+ timestamps in this date range.',
    snapshotsWord: 'snapshots',
    pillar4Title: '4. Falling Product Prices',
    pillar4Desc: 'Verified price drops derived from timestamped snapshots within the selected window.',
    pillar4Empty: 'Fewer than 2 snapshots with a price reduction in this date range. Try expanding to 30D or All Time.',
    pillar5Title: '5. Product Availability & Supply Health',
    pillar5DescPrefix: 'Real-time stock posture (',
    inStockRateSuffix: '% in-stock rate,',
    verifiedCoverageSuffix: '% verified coverage) and observed stock transitions.',
    stockTransitionsTitle: 'Timestamped Stock Transitions in Window',
    pillar6Title: '6. Seller Competition Matrix',
    pillar6Desc: 'Distinct sellers competing per canonical SKU, verified seller share, price spread, and market concentration.',
    sellersVerifiedCol: 'Sellers (Verified)',
    countriesCol: 'Countries',
    lowHighColPrefix: 'Low – High',
    spreadCol: 'Spread',
    competitionCol: 'Competition',
    pillar7TitlePrefix: '7. Cross-Country Price Differences',
    pillar7Desc: 'Lowest observed in-stock price across East & Central African markets, normalized via active FX rates (marked Estimated for FX translation).',
    crossBorderGapCol: 'Cross-Border Gap',
    qualityCol: 'Quality',
    oneMarketOnly: '1 market only',
    pillar8Title: '8. Imported Product Trends & Landed-Cost Signals',
    pillar8Desc: 'Cross-border and international supply items compared against destination local verified prices (Estimated — includes duty/VAT assumptions).',
    pillar8Empty: 'No import catalog trends under active filter settings (disable “Verified sellers & feeds only” to include international freight estimates).',
    importItemCol: 'Import Item',
    destinationCol: 'Destination',
    originColPrefix: 'Origin',
    estLandedCol: 'Est. Landed',
    localVerifiedAvgCol: 'Local Verified Avg',
    estGapCol: 'Est. Gap',
    shippingUnverified: 'Shipping unverified',
    vsLocalSuffix: 'vs local',
    pillar10Title: '10. Demand Trends & Buyer Search Velocity',
    pillar10DescPart1: 'recorded search events (',
    pillar10DescPart2: 'zero-result queries) in selected window.',
    pillar10DescPart3: '',
    recordedSearchQueriesTitle: 'Recorded Search Queries in Window',
    noSearchLogsInFilter: 'Insufficient Data: No search logs recorded inside this date/country filter.',
    searchesResultsSuffix: 'search(es) · avg',
    highestDemandProductsTitle: 'Highest-Demand Tracked Products',
    searchesLabel: 'searches',
    clicksLabel: 'clicks',

    biSubscriptionsBadge: 'Business Intelligence Subscriptions',
    biGateHeadline: 'Executive East African Retail Reports & CSV Data Exports',
    biGateDesc: 'Access all 8 timestamped intelligence reports — price distributions, verified vs. catalog selling prices, cross-country benchmarks, seller rankings, category health, import arbitrage, product shortages, and chronological price movement — with downloadable CSV datasets.',
    openBusinessReportsBtn: 'Open Business Reports',
    biSignInGateDesc: 'Sign in with an administrator, researcher, or business account to activate a Business Intelligence subscription or access executive reports.',
    signInToContinueBtn: 'Sign In to Continue',
    orgTeamNameLabel: 'Organization / Team Name',
    orgPlaceholder: 'e.g. Kigali Retail Insights Ltd',
    billingCycleLabel: 'Billing Cycle',
    monthlyBillingOpt: 'Monthly Billing',
    annualBillingOpt: 'Annual Subscription (365 days)',
    settlementChannelLabel: 'Settlement Channel',
    mostPopularTag: 'Most Popular',
    freeLabel: 'Free',
    perMonthUsdPrefix: '/ month',
    marketWordSingular: 'market',
    marketWordPlural: 'markets',
    dayArchiveSuffix: '-day archive',
    csvExportsIncluded: 'CSV exports included',
    overviewOnlyLabel: 'Overview only',
    includedPublicExplorerBtn: 'Included Public Explorer',
    activeSubscriptionBtn: 'Active Subscription',
    activatingBtn: 'Activating...',
    activatePrefixBtn: 'Activate',
    signInToSubscribeBtn: 'Sign In to Subscribe',
    unableLoadExecReports: 'Unable to load executive reports. Verify your subscription permissions and retry.',
    authorizedBiAccessPrefix: 'Authorized BI Access:',
    validUntilPrefix: 'Valid until',
    subscriptionPlansBtn: 'Subscription Plans',
    preparingCsvBtn: 'Preparing CSV...',
    downloadCsvReportBtn: 'Download CSV Report',
    reportPriceDistLabel: 'Price Distribution',
    reportPriceDistDesc: 'Minimum, quartiles (P25/Median/P75), average, maximum, and standard deviation per SKU.',
    reportAvgSellingLabel: 'Average Selling Prices',
    reportAvgSellingDesc: 'Verified seller mean vs. all-offer mean, cross-border pricing, and spread percentage.',
    reportCountryCompLabel: 'Country Comparisons',
    reportCountryCompDesc: 'East & Central African market depth, verified share, median price, and search demand.',
    reportSellerRankLabel: 'Seller Rankings',
    reportSellerRankDesc: 'Ranked merchant competitiveness, cheapest-offer wins, stock health, and buyer clicks.',
    reportCategoryPerfLabel: 'Category Performance',
    reportCategoryPerfDesc: 'Listing density, verified offer ratio, search events, average price, and shortage alerts.',
    reportImportOppLabel: 'Import Opportunities',
    reportImportOppDesc: 'Indicative landed import cost vs. local verified average price and estimated savings.',
    reportShortagesLabel: 'Product Shortages',
    reportShortagesDesc: 'Zero-stock, low-inventory, single-seller bottlenecks, and stock status transitions.',
    reportPriceMoveLabel: 'Price Movement',
    reportPriceMoveDesc: 'Chronological price range band and timestamped offer changes in the selected period.',
    insufficientPriceDist: 'Insufficient active observations to compute price distribution in current filters.',
    samplesCol: 'Samples',
    minColPrefix: 'Min',
    averageCol: 'Average',
    stdDevCol: 'Std Dev',
    verifiedMeanColPrefix: 'Verified Mean',
    allOffersMeanCol: 'All-Offers Mean',
    crossBorderMeanCol: 'Cross-Border Mean',
    spreadPctCol: 'Spread %',
    offersCol: 'Offers',
    noVerifiedOffer: 'No verified offer',
    scopePrefix: 'Scope',
    activeListingsChartPrefix: 'Active Listings & Market Depth by Country',
    listingsWord: 'listings',
    noOffersShort: 'No offers',
    localCurrencyPrefix: 'Local currency:',
    productsCol: 'Products',
    verifiedTotalCol: 'Verified / Total',
    avgPriceColPrefix: 'Avg Price',
    medianPriceCol: 'Median Price',
    inStockPctCol: 'In-Stock %',
    searchesCol: 'Searches',
    rankCol: 'Rank',
    sellerCol: 'Seller',
    verifiedActiveCol: 'Verified / Active',
    cheapestWinsCol: 'Cheapest Wins',
    avgVsMarketCol: 'Avg vs Market',
    clicksCol: 'Clicks',
    categoryCol: 'Category',
    activeListingsCol: 'Active Listings',
    verifiedShareCol: 'Verified Share',
    windowSearchesCol: 'Window Searches',
    shortageOffersCol: 'Shortage Offers',
    importAssumptionsBanner: 'All import landed-cost figures are indicative estimates incorporating origin price, freight, and estimated destination customs duty/VAT. Verified-only filter excludes catalog import opportunities.',
    importProductCol: 'Import Product',
    shippingCol: 'Shipping',
    estDutyVatCol: 'Est. Duty & VAT',
    totalLandedCol: 'Total Landed',
    noImportOppFilter: 'No import price opportunities under active filter settings.',
    noLocalMatch: 'No local match',
    saveWord: 'Save',
    inLowOutCol: 'In / Low / Out',
    knownUnitsCol: 'Known Units',
    shortageDriverCol: 'Shortage Driver',
    lastStockEventCol: 'Last Stock Event',
    noShortagesDetected: 'No product shortages or single-seller supply risks detected under current filters.',
    unknownWord: 'Unknown',
    noChangeEvent: 'No change event',
    chronologicalPriceBandPrefix: 'Chronological Price Band',
    recordedAtCol: 'Recorded At',
    sellerCountrySubCol: 'Seller / Country',
    previousColPrefix: 'Previous',
    observedColPrefix: 'Observed',
    deltaCol: 'Delta',
    baselineWord: 'Baseline',
  },
  fr: {
    multiCurrencyCatalog: 'Catalogue multi-devises en direct',
    addedToCartPrefix: '« ',
    addedToCartSuffix: ' » ajouté à votre panier de paiement interne.',
    listingReportSubmitted: 'Signalement soumis pour examen par un administrateur.',
    customerDashboardTab: 'Espace Client',
    vendorDashboardTab: 'Espace Vendeur',
    superAdminTab: 'Super Admin',
    signedInAsPrefix: 'Connecté en tant que',
    signOutBtn: 'Déconnexion',
    signInSwitchAccountBtn: 'Connexion / Changer de compte',

    authModalTitle: 'Accès Compte & Rôles',
    closeSignInDialog: 'Fermer la fenêtre de connexion',
    authTabSignIn: 'Connexion',
    authTabRegister: 'Inscription',
    authTabAdmin: 'Super Admin',
    authEmailPasswordRequired: 'L’adresse e-mail et le mot de passe sont requis.',
    authSignInFailed: 'Échec de la connexion.',
    authRegistrationValidation: 'Saisissez votre nom complet, un e-mail valide et un mot de passe d’au moins 8 caractères.',
    authRegistrationFailed: 'Échec de l’inscription.',
    authAdminClaimValidation: 'Fournissez un e-mail administrateur valide et un mot de passe d’au moins 8 caractères.',
    authAdminPasscodeRequired: 'Saisissez le code ou mot de passe administrateur.',
    authAdminFailed: 'Échec de l’authentification administrateur.',
    authDemoSessionFailed: 'Impossible de démarrer la session de démonstration.',
    emailAddressLabel: 'Adresse e-mail',
    passwordLabel: 'Mot de passe',
    passwordMinPlaceholder: 'Minimum 8 caractères',
    signingInBtn: 'Connexion en cours...',
    fullNameLabel: 'Nom complet',
    accountRoleLabel: 'Rôle du compte',
    roleCustomerOpt: 'Client (Favoris & Alertes de prix)',
    roleVendorOpt: 'Vendeur (Boutique & Imports CSV)',
    roleResearcherOpt: 'Analyste Marché (Veille & Rapprochement)',
    primaryCountryMarketLabel: 'Marché principal',
    passwordMinEightLabel: 'Mot de passe (min. 8 caractères)',
    creatingAccountBtn: 'Création du compte...',
    createAccountBtn: 'Créer un compte',
    adminFirstRunSetup: 'Configuration initiale : aucun code serveur n’est défini. Réclamez l’accès Super Admin en créant le premier mot de passe.',
    adminEnvPasscodeActive: 'Le code serveur ADMIN_PASSCODE est actif. Saisissez le code configuré.',
    adminClaimedPrompt: 'Saisissez votre e-mail et mot de passe Super Admin.',
    adminEmailLabel: 'E-mail administrateur',
    chooseAdminPasswordLabel: 'Choisir un mot de passe admin (min. 8 car.)',
    adminPasswordPasscodeLabel: 'Mot de passe / Code Admin',
    verifyingBtn: 'Vérification...',
    claimSuperAdminBtn: 'Activer l’accès Super Admin',
    signInSuperAdminBtn: 'Connexion Super Admin',
    exploreDemoAccountsLabel: 'Explorer immédiatement avec un compte d’évaluation standard',
    demoCustomerBtn: 'Client Démo',
    demoVendorBtn: 'Vendeur Démo',
    demoResearcherBtn: 'Analyste',

    customerPortalTitle: 'Portail Client & Liste de Suivi',
    customerPortalGateDesc: 'Connectez-vous ou lancez une session Client Démo pour gérer vos favoris, alertes de baisse de prix, comparatifs et commandes.',
    customerPortalGateCta: 'Se connecter ou Essayer Client Démo',
    tabOverview: 'Aperçu',
    tabFavorites: 'Favoris',
    tabAlerts: 'Alertes prix',
    tabComparisons: 'Comparatifs',
    tabRecent: 'Vus récemment',
    tabCartOrders: 'Panier & Commandes',
    tabSettings: 'Paramètres',
    savedProductsMetric: 'Produits enregistrés',
    activePriceAlertsMetric: 'Alertes actives',
    compareQueueMetric: 'File de comparaison',
    platformOrdersMetric: 'Commandes plateforme',
    notificationsTitle: 'Notifications & Baisses de prix',
    markAllReadBtn: 'Tout marquer lu',
    noNotificationsYet: 'Aucune notification pour le moment.',
    mySavedProductsTitle: 'Mes produits enregistrés',
    savedProductsEmpty: 'Enregistrez des produits depuis le catalogue pour suivre leurs variations ici.',
    lowestAvailableLabel: 'Meilleur prix disponible :',
    removeBtn: 'Retirer',
    targetPriceAlertsTitle: 'Alertes de prix cible',
    priceAlertsEmpty: 'Ouvrez la fiche d’un produit pour créer une alerte de baisse de prix.',
    targetLabel: 'Cible :',
    triggeredLabel: 'Déclenchée le',
    monitoringActiveListings: 'Surveillance des offres actives',
    deleteAlertAriaPrefix: 'Supprimer l’alerte pour',
    sideBySideComparisonTitle: 'Comparaison côte à côte',
    comparisonsEmpty: 'Cliquez sur l’icône balance d’un produit pour l’ajouter au comparatif.',
    productCol: 'Produit',
    brandCol: 'Marque',
    sellersCol: 'Vendeurs',
    lowestCol: 'Min.',
    actionCol: 'Action',
    recentlyViewedTitle: 'Produits consultés récemment',
    recentlyViewedEmpty: 'Les produits que vous consultez apparaîtront ici.',
    platformCartTitle: 'Panier plateforme (Vendeurs locaux vérifiés uniquement)',
    platformCartEmpty: 'Votre panier interne est vide. Les offres de partenaires externes s’ouvrent directement sur leur site.',
    eachLabel: 'l’unité',
    quantityForAriaPrefix: 'Quantité pour',
    deliveryAddressLabel: 'Adresse de livraison',
    activeZonesLabel: 'Zones actives :',
    paymentMethodFoundationLabel: 'Moyen de paiement',
    subtotalLabel: 'Sous-total :',
    recordingOrderBtn: 'Enregistrement...',
    placePlatformOrderBtn: 'Valider la commande',
    orderRecordedPrefix: 'Commande',
    orderHistoryTitle: 'Historique des commandes',
    noOrdersPlacedYet: 'Aucune commande passée pour le moment.',
    customerAccountSettingsTitle: 'Paramètres du compte client',
    accountNameLabel: 'Nom du compte',
    roleLabel: 'Rôle',
    defaultCountryLabel: 'Pays par défaut',
    preferredDisplayCurrencyLabel: 'Devise d’affichage préférée',

    verifiedStoresConnectorsTitle: 'Boutiques vérifiées & Connecteurs',
    verifiedStoresConnectorsDesc: 'Chaque source sur Rwanda MarketHub indique son pays d’origine, ses zones de livraison et l’état de son connecteur en toute transparence. Aucune place de marché indisponible n’est simulée.',
    registeredStoresHeading: 'Boutiques enregistrées',
    servingPrefix: 'Desservant',
    acrossEastCentralAfrica: 'en Afrique de l’Est et Centrale',
    crossBorderDeliveryTag: 'Livraison transfrontalière',
    localFulfillmentTag: 'Expédition locale',
    deliversToLabel: 'Livraison vers :',
    originLabel: 'Origine :',
    visitStorefrontLink: 'Visiter la boutique',
    regionalSourceRegistryTitle: 'Registre des sources régionales',
    marketplaceSourceCol: 'Source marchande',
    countryCol: 'Pays',
    integrationModeCol: 'Mode d’intégration',
    operationalStatusCol: 'Statut opérationnel',
    detailsCol: 'Détails',
    statusActive: 'Actif',
    statusUnavailable: 'Indisponible',
    regionalPriceIntelligenceTag: 'Veille tarifaire régionale',
    eastCentralAfricaIntelTag: 'Veille Afrique de l’Est & Centrale',
    everyMarketplaceOneSearch: 'Toutes les boutiques. Une recherche.',
    marketplaceExploreSubtitlePrefix: 'Comparez les prix locaux et transfrontaliers pour',
    marketplaceExploreSubtitleSuffix: 'au Rwanda, Kenya, Ouganda, Tanzanie, Burundi et RDC avec conversion FX transparente.',
    searchProductsAcrossAria: 'Rechercher des produits sur les places de marché',
    searchPlaceholderShort: 'Rechercher Samsung S24, MacBook M3, Starlink, Café...',
    hideFiltersBtn: 'Masquer les filtres',
    filterCatalogBtn: 'Filtrer le catalogue',
    productsInPrefix: 'Produits à / au',
    availableSellerOffersLabel: 'Offres vendeurs actives',
    activeSourcesLabel: 'Sources actives',
    displayCurrencyLabel: 'Devise d’affichage',
    compareSellersHeading: 'Comparer les prix entre vendeurs',
    compareSellersPageDesc: 'Sélectionnez un produit pour examiner les offres locales vs transfrontalières et les délais estimés pour',
    filterCatalogAria: 'Filtrer le catalogue comparatif',
    searchShortPlaceholder: 'Rechercher des produits...',
    defaultLabel: 'Défaut',
    vatLabel: 'TVA',
    dutyLabel: 'Droits',
    activeMarketsLabel: 'Marchés actifs',
    deliveryZonesLabel: 'Zones de livraison',
    indicativeDbRates: 'Taux indicatifs BDD',
    syncedLabel: 'Synchro',
    allShippingToPrefix: 'Toute livraison vers',
    localSellersOnlyBtn: 'Vendeurs locaux uniquement',
    allCategoriesOpt: 'Toutes catégories',
    sortShortLabel: 'Trier',
    mostSearchedOpt: 'Les plus recherchés',
    lowestPriceOpt: 'Prix croissant',
    highestPriceOpt: 'Prix décroissant',
    newestListingsOpt: 'Nouveautés',
    brandLabel: 'Marque',
    allBrandsOpt: 'Toutes les marques',
    conditionLabel: 'État',
    anyConditionOpt: 'Tout état',
    newOpt: 'Neuf',
    refurbishedOpt: 'Reconditionné',
    usedOpt: 'Occasion',
    availabilityLabel: 'Disponibilité',
    allAvailabilityOpt: 'Toute disponibilité',
    inStockOpt: 'En stock',
    lowStockOpt: 'Stock faible',
    resetFiltersBtn: 'Réinitialiser',
    noMatchingProductsFound: 'Aucun produit correspondant',
    inCountryPrefix: 'en / au',
    clearFiltersPrompt: 'Effacez les filtres de prix, d’état ou de rayon pour afficher tout le catalogue indexé.',
    clearAllFiltersBtn: 'Effacer tous les filtres',
    offerSingular: 'offre',
    offerPlural: 'offres',
    localShortTag: 'Local',
    fromLabel: 'À partir de',
    indicativeLabel: 'indicatif',
    origShortLabel: 'Orig. :',
    marketAvgLabel: 'Moy. marché',
    compareSellersBtn: 'Comparer les vendeurs',
    saveToFavoritesAriaPrefix: 'Enregistrer dans les favoris :',
    addToComparisonAriaPrefix: 'Ajouter au comparateur :',
    demoTooltipAll: 'Offre de démonstration — non extraite d’un site tiers en direct.',
    demoTooltipPartial: 'Inclut des offres de démonstration aux côtés d’annonces vérifiées.',
    includesDemoBadge: 'Inclut DÉMO',

    regionalCompHeader: 'Comparaison régionale & Contrôle des variantes',
    regionalCompDesc: 'Comparez les offres vérifiées au Rwanda, Kenya, Ouganda, Tanzanie et les importations internationales avec séparation stricte des variantes, devises d’origine, livraison et coût livré estimé.',
    trackedProductLabel: 'Produit suivi',
    deliveryDestLabel: 'Destination de livraison',
    shortlistLabel: 'Sélection',
    removeFromShortlistBtn: 'Retirer de la sélection',
    openFullProductPageBtn: 'Ouvrir la fiche complète',
    cheapestVerifiedSellerLabel: 'Vendeur vérifié le moins cher',
    highestVerifiedSellerLabel: 'Vendeur vérifié le plus cher',
    noActiveOffersLabel: 'Aucune offre active',
    averageMarketPriceLabel: 'Prix moyen du marché',
    acrossNewInStockOffers: 'Parmi les offres neuves en stock',
    comparabilitySplitLabel: 'Répartition d’équivalence',
    directWord: 'Directs',
    adjustedWord: 'Ajustés',
    strictGuardNote: 'Contrôle strict livraison, taxes & état',
    crossBorderSnapshotPrefix: 'Aperçu régional transfrontalier (Livré à / au',
    clickMarketCardHint: 'Cliquez sur un marché pour filtrer les offres ci-dessous',
    noListingLabel: 'Aucune offre',
    estLandedPrefix: 'Livré est. :',
    awaitingVerifiedSupply: 'En attente d’offre vérifiée',
    priceEquivalencePolicyLabel: 'Politique d’équivalence tarifaire :',
    allMarketsTab: 'Tous les marchés',
    comparabilityLabel: 'Équivalence :',
    allOffersOpt: 'Toutes les offres',
    directLocalMatchesOpt: 'Correspondances locales directes',
    crossBorderLandedOpt: 'Transfrontalier / Coût livré',
    noOffersMatchFilters: 'Aucune offre ne correspond aux filtres sélectionnés pour ce produit.',
    sellerCountryCol: 'Vendeur & Pays',
    originalPriceCol: 'Prix d’origine',
    convertedCol: 'Converti',
    deliveryEstLandedCol: 'Livraison & Coût livré est.',
    stockVerifiedCol: 'Stock & Vérification',
    comparabilityCol: 'Équivalence',
    linkCol: 'Lien',
    cheapestVerifiedTag: 'Moins cher vérifié',
    highestVerifiedTag: 'Plus cher vérifié',
    deliveryColon: 'Livraison :',
    confirmAtCheckout: 'À confirmer au paiement',
    landedColon: 'Livré :',
    indicativeUnavailable: 'Estimation indisponible',
    dutyWord: 'Droits',
    taxWord: 'Taxes',
    leftShort: 'restants',
    verifiedShort: 'Vérifié le',
    supplierShort: 'Fournisseur',
    visitShort: 'Visiter',
    directLocalMatchBadge: 'Correspondance locale directe',
    compareViaLandedBadge: 'Comparer via coût livré',
    notDirectlyEquivalentBadge: 'Non directement équivalent',
    matcherTitle: 'Contrôleur d’appariement & compatibilité des variantes',
    matcherSubtitle: 'Vérifiez comment la marque, le modèle, GTIN/EAN/UPC, le stockage, la RAM, la couleur, le poids, le conditionnement et l’état évitent les faux rapprochements.',
    hideInspectorBtn: 'Masquer l’inspecteur',
    testMatchingBtn: 'Tester l’appariement',
    presetsLabel: 'Exemples :',
    listingATitleLabel: 'Titre Annonce A',
    listingBTitleLabel: 'Titre Annonce B',
    optionalGtinPlaceholderA: 'GTIN / EAN / UPC optionnel (ex. 8806095308432)',
    optionalGtinPlaceholderB: 'GTIN / EAN / UPC optionnel (ex. 8806095308449)',
    evaluatingBtn: 'Analyse...',
    evaluateCompatBtn: 'Évaluer la compatibilité',
    compatibleGroupMsg: 'Compatible — Regroupement sûr comme produit identique',
    rejectedSeparateMsg: 'Rejeté — Maintenu séparé pour éviter toute confusion de variante',
    confidenceLabel: 'Confiance',
    gtinVerifiedTag: 'GTIN vérifié',
    reasonLabel: 'Motif :',
    extractedALabel: 'Extrait A :',
    extractedBLabel: 'Extrait B :',
    presetS24Storage: 'S24 Ultra 256 Go vs 512 Go',
    presetIdenticalGtin: 'GTIN & Caractéristiques identiques',
    presetColorMismatch: 'Écart de couleur',
    presetPackagingMismatch: 'Écart de format & poids',
    presetConditionMismatch: 'Neuf vs Reconditionné',

    intlEyebrow: 'Découverte affiliée transfrontalière · Afrique de l’Est',
    intlHeroTitlePrefix: 'Importations internationales avec livraison vérifiée vers',
    intlHeroDesc: 'Découvrez des produits de fournisseurs mondiaux agréés avec expédition vérifiée par pays, éligibilité à la livraison gratuite et estimation des frais douaniers. Le paiement s’effectue sur le site officiel du fournisseur.',
    deliveryDestCountryLabel: 'Pays de destination',
    showingFreeShippingBtn: 'Livraison gratuite affichée',
    browseFreeShippingBtn: 'Voir la livraison gratuite vérifiée',
    deliverableItemsForPrefix: 'articles livrables',
    forCountryConnector: 'pour',
    verifiedFreeShippingCountLabel: 'livraison gratuite vérifiée',
    fastDeliveryCountLabel: 'livraison rapide (≤12 j)',
    intlHeroImgAlt: 'Colis aériens internationaux et électronique préparés pour l’Afrique de l’Est',
    aliReadyTitle: 'Intégration API AliExpress prête — En attente d’identifiants approuvés',
    aliReadyDescBefore: 'La synchronisation en direct s’active dès que les clés App Key, App Secret et Tracking ID sont configurées sur le serveur. Les annonces marquées',
    aliReadyDescAfter: 'ci-dessous sont des exemples illustrant la livraison vérifiée et le calcul des droits et TVA.',
    aliExpressPortalsLink: 'Portail AliExpress',
    searchImportsPlaceholderPrefix: 'Rechercher des importations vers',
    filterByCategoryAria: 'Filtrer par catégorie',
    filterBySupplierAria: 'Filtrer par fournisseur',
    allSuppliersOpt: 'Tous les fournisseurs',
    demoSampleSupplierLabel: 'Fournisseur exemple DÉMO',
    sortProductsAria: 'Trier les produits',
    bestValueOpt: 'Meilleur rapport',
    lowestTotalPriceOpt: 'Total estimé croissant',
    fastestDeliveryOpt: 'Livraison la plus rapide',
    lowestItemPriceOpt: 'Prix article croissant',
    shippingFiltersGroupAria: 'Filtres d’expédition',
    allShippingTab: 'Toutes expéditions',
    freeShippingTab: 'Livraison gratuite',
    paidShippingTab: 'Livraison payante',
    fastDeliveryTab: 'Livraison rapide',
    unverifiedShippingTab: 'Expédition non vérifiée',
    hideComparisonBtn: 'Masquer le comparatif',
    sideBySideIntlTitle: 'Comparaison internationale côte à côte',
    clearAllBtn: 'Tout effacer',
    closeComparisonAria: 'Fermer le panneau de comparaison',
    itemPriceCol: 'Prix article',
    shippingToPrefix: 'Expédition vers',
    estDeliveryCol: 'Délai est.',
    estDutyTaxCol: 'Droits & TVA est.',
    indicativeTotalCol: 'Total indicatif',
    unverifiedLabel: 'Non vérifié',
    freeShippingLabel: 'Livraison gratuite',
    checkoutBtn: 'Commander',
    noIntlProductsTitlePrefix: 'Aucun produit international avec expédition vérifiée vers',
    noIntlProductsDesc: 'Rwanda MarketHub n’affiche que les articles disposant d’une option d’expédition explicite pour le pays choisi.',
    demoReferenceLabel: 'Référence DÉMO',
    unverifiedDeliveryForPrefix: 'Livraison non vérifiée pour',
    freeShippingToPrefix: 'Livraison gratuite vers',
    fastDeliveryTag: 'Livraison rapide',
    shippingWord: 'Expédition',
    transitTimeUnverified: 'Délai de transit non vérifié',
    estLandedTotalLabel: 'Total livré est.',
    costBreakdownBtn: 'Détail des coûts',
    removeFromComparisonAriaPrefix: 'Retirer de la comparaison :',
    compareItemAriaPrefix: 'Comparer :',
    openSupplierCheckoutAriaPrefix: 'Ouvrir le paiement fournisseur pour',
    buyBtn: 'Acheter',
    landedCostAssumptionsPrefix: 'Hypothèses douanières pour',
    landedCostAssumptionsBody1: 'Estimation de',
    landedCostAssumptionsBody2: 'de droits d’importation,',
    landedCostAssumptionsBody3: 'de TVA/taxes et',
    landedCostAssumptionsBody4: 'selon',
    landedCostAssumptionsDisclaimer: 'Tous les totaux sont indicatifs uniquement — ils ne constituent pas une taxation douanière officielle.',
    backToIntlImportsBtn: 'Retour aux importations internationales',
    unavailableForPrefix: 'Indisponible pour',
    unavailableProductFallback: 'Ce produit international n’est pas disponible pour le pays sélectionné.',
    deliveringToLabel: 'Livraison vers',
    lastVerifiedLabel: 'Vérifié le',
    demoSampleBadge: 'EXEMPLE DÉMO',
    productOverviewHeading: 'Présentation du produit',
    categoryPrefix: 'Catégorie :',
    availabilityPrefix: 'Disponibilité :',
    supplierRatingPrefix: 'Note fournisseur :',
    ordersRecordedSuffix: 'commandes enregistrées',
    officialIntlSupplierLabel: 'Fournisseur international officiel',
    supplierPortalLink: 'Portail fournisseur',
    affiliateDisclosureText: 'Annonce de découverte affiliée : l’achat redirige vers le paiement officiel du fournisseur. Rwanda MarketHub ne stocke ni ne dédouane ces articles.',
    sourceUrlLabel: 'URL source :',
    indicativeItemPriceLabel: 'Prix indicatif de l’article',
    originalSupplierPricePrefix: 'Prix fournisseur d’origine :',
    indicativeTotalToPrefix: 'Total indicatif vers',
    excludesUnverifiedShipping: 'Hors frais de port non vérifiés',
    verifiedShippingOptionLabel: 'Option d’expédition vérifiée',
    unverifiedDeliveryInfoLabel: 'Livraison non vérifiée',
    shippingCostLabel: 'Frais de livraison',
    freeZeroLabel: 'Gratuit (0,00)',
    unverifiedConfirmCheckout: 'Non vérifié — confirmer au paiement',
    unverifiedTransitWindow: 'Délai non vérifié',
    carrierMethodLabel: 'Transporteur / Mode',
    freeShippingConditionLabel: 'Condition de gratuité',
    indicativeEstimatorPrefix: 'Estimateur de coût livré',
    productPriceConvertedLabel: 'Prix produit (conversion indicative)',
    intlShippingLabel: 'Expédition internationale',
    freeWord: 'Gratuit',
    estImportDutyLabel: 'Droits d’importation estimés',
    estVatImportTaxLabel: 'TVA / taxe d’importation estimée',
    indicativeTotalLandedCostLabel: 'Coût total livré indicatif',
    importantNoticeLabel: 'Note importante :',
    visitSupplierPortalDemoBtn: 'Visiter le portail fournisseur (DÉMO)',
    buyOfficialCheckoutBtn: 'Acheter sur le site officiel',
    supplierCheckoutUnavailableBtn: 'Lien fournisseur indisponible',
    inComparisonBtn: 'Dans le comparatif',
    compareBtn: 'Comparer',
    comparableImportsHeadingPrefix: 'Importations comparables vers',
    paidShippingLabel: 'Expédition payante',
    unverifiedShippingLabel: 'Expédition non vérifiée',
    verifiedImportBadge: 'IMPORTÉ',
    supplierBaseLabel: 'Prix fournisseur',
    marketHubMarkupLabel: 'Marge MarketHub',
    skuLabel: 'Réf. SKU',
    sizesLabel: 'Tailles',
    colorsLabel: 'Couleurs',
    sellerLabel: 'Vendeur',

    dqVerified: 'Vérifié',
    dqEstimated: 'Estimé',
    dqStale: 'Obsolète',
    dqInsufficient: 'Données insuff.',
    noPriceSnapshotsYet: 'Aucun historique de prix enregistré pour ce produit.',
    snapshotSingular: 'relevé',
    snapshotPlural: 'relevés',
    interactivePriceHistoryTitle: 'Historique interactif des prix et stocks',
    vsPreviousLabel: 'vs précédent',
    filterPriceHistoryCountryAria: 'Filtrer l’historique des prix par pays',
    allCountriesOpt: 'Tous les pays',
    onlySuffix: 'uniquement',
    allTimeShort: 'Tout',
    previousPriceLabel: 'Prix précédent',
    windowTrendLabel: 'Tendance période',
    lowHighLabel: 'Min / Max',
    firstSeenLabel: 'Première vue',
    lastCheckedLabel: 'Dernière vérif.',
    priceHistoryChartAria: 'Graphique interactif d’évolution des prix et des stocks',
    sourcePrefix: 'Source :',
    prevShort: 'préc.',
    stockPrefix: 'Stock :',
    clickPointToPin: 'Cliquez sur un point pour l’épingler',
    observedStockChangesLabel: 'Changements de stock observés',
    categoryDistributionTitle: 'Répartition par catégorie (offres observées)',
    productWordSingular: 'produit',
    productWordPlural: 'produits',
    listingWordSingular: 'offre',
    listingWordPlural: 'offres',
    inStockLabel: 'En stock',
    lowStockLabel: 'Stock faible',
    outOfStockLabel: 'Rupture',
    unavailableShortLabel: 'Indisponible',
    noVerifiedObservationsWindow: 'Aucune observation vérifiée sur cette période.',
    insufficientDemandEvents: 'Événements de demande horodatés insuffisants sur cette période.',
    demandTimelineTitle: 'Recherches horodatées et relevés de prix par jour',
    searchesWord: 'Recherches',
    priceSnapshotsWord: 'Relevés de prix',
    demandChartAria: 'Graphique chronologique de la demande et des relevés de prix',
    insufficientTimeSeriesPrefix: 'Points temporels insuffisants (',
    insufficientTimeSeriesSuffix: 'jour observé ; 2+ jours requis pour tracer la courbe).',
    observedMarketPriceBand: 'Fourchette de prix observée',
    rangePrefix: 'Plage :',
    priceBandChartAria: 'Prix moyen et fourchette min-max dans le temps',

    trendsPageTitlePrefix: 'Veille Retail Afrique de l’Est',
    trendsPageDescPrefix: 'Dispersion des prix horodatée, ruptures de stock, écarts transfrontaliers, demande et rapports téléchargeables en',
    tab10Pillar: 'Tableau 10 Piliers',
    tabBusinessReports: 'Rapports & CSV',
    tabBiSubscriptions: 'Abonnements BI',
    analyzingBtn: 'Analyse...',
    aiMarketBriefBtn: 'Synthèse IA Marché',
    countryLabel: 'Pays',
    allMarketsEacDrc: 'Tous marchés (EAC + RDC)',
    allTimePreset: 'Tout',
    dateFromAria: 'Date de début',
    dateToAria: 'Date de fin',
    toConnector: 'à',
    verifiedSellersFeedsOnly: 'Vendeurs et flux vérifiés uniquement',
    dataQualityStandardsLabel: 'Qualité des données :',
    estimatedFxImportLabel: 'Estimé (FX / Import)',
    insufficientDataLabel: 'Données insuffisantes',
    staleOver7dLabel: 'Obsolète (>7j)',
    executiveMarketBriefTitle: 'Note exécutive de marché',
    engineLabel: 'Moteur :',
    geminiAiEngine: 'Gemini IA',
    deterministicEngine: 'Analytique déterministe',
    kpiTrackedProducts: 'Produits suivis',
    kpiActiveCountriesSuffix: 'pays actifs',
    kpiVerifiedListings: 'Offres vérifiées',
    kpiOfApprovedPrefix: 'sur',
    kpiOfApprovedSuffix: 'approuvées',
    kpiEstimatedDemo: 'Estimé / Démo',
    kpiStale7dSuffix: 'obsolètes (>7j)',
    kpiSearchesWindow: 'Recherches période',
    kpiTimestampedQueries: 'requêtes horodatées',
    kpiPriceSnapshots: 'Relevés de prix',
    kpiRisingWord: 'en hausse',
    kpiFallingWord: 'en baisse',
    kpiQualityAudit: 'Audit qualité',
    pillar1Title: '1. Produits populaires par pays',
    pillar1Desc: 'Classés par pays selon les recherches, clics et profondeur d’offres vérifiées.',
    observationsSuffix: 'observations pays-produit',
    offersVerifiedCol: 'Offres (Vérif.)',
    searchInterestCol: 'Intérêt recherche',
    lowestPrefixCol: 'Min.',
    avgPrefixCol: 'Moy.',
    dataQualityCol: 'Qualité',
    insufficientCountryObs: 'Observations insuffisantes pour les filtres actuels.',
    pillar2Title: '2. Catégories les plus recherchées',
    pillar2Desc: 'Correspondances horodatées sur la période et intérêt catalogue cumulé.',
    windowSearchesSuffix: 'recherches période',
    insufWindowLogs: 'Journaux insuff.',
    pillar9Title: '9. Popularité des marques',
    pillar9Desc: 'Demande acheteurs, présence multi-pays et prix moyen observé par marque.',
    noBrandObservations: 'Aucune observation de marque avec ces filtres.',
    countryWord: 'pays',
    interestWord: 'intérêt',
    pillar3Title: '3. Prix en forte hausse',
    pillar3Desc: 'Calculé uniquement sur les offres ayant au moins 2 relevés horodatés.',
    pillar3Empty: 'Aucune offre n’a enregistré de hausse vérifiée sur 2+ relevés dans cette période.',
    snapshotsWord: 'relevés',
    pillar4Title: '4. Prix en baisse',
    pillar4Desc: 'Baisses vérifiées issues de relevés horodatés sur la période.',
    pillar4Empty: 'Moins de 2 relevés avec baisse de prix sur cette période. Élargissez à 30J ou Tout.',
    pillar5Title: '5. Disponibilité & Santé des stocks',
    pillar5DescPrefix: 'Situation en temps réel (',
    inStockRateSuffix: '% en stock,',
    verifiedCoverageSuffix: '% vérifiés) et transitions observées.',
    stockTransitionsTitle: 'Transitions de stock horodatées',
    pillar6Title: '6. Matrice de concurrence vendeurs',
    pillar6Desc: 'Vendeurs distincts par référence SKU, part vérifiée, écart de prix et concentration.',
    sellersVerifiedCol: 'Vendeurs (Vérif.)',
    countriesCol: 'Pays',
    lowHighColPrefix: 'Min – Max',
    spreadCol: 'Écart',
    competitionCol: 'Concurrence',
    pillar7TitlePrefix: '7. Écarts de prix entre pays',
    pillar7Desc: 'Meilleur prix en stock par pays normalisé via les taux de change actifs (marqué Estimé).',
    crossBorderGapCol: 'Écart transfrontalier',
    qualityCol: 'Qualité',
    oneMarketOnly: '1 seul marché',
    pillar8Title: '8. Tendances d’importation & Coûts livrés',
    pillar8Desc: 'Offres internationales comparées aux moyennes locales vérifiées (Estimé — inclut droits/TVA).',
    pillar8Empty: 'Aucune tendance d’importation avec les filtres actifs (désactivez « Vendeurs vérifiés uniquement »).',
    importItemCol: 'Article importé',
    destinationCol: 'Destination',
    originColPrefix: 'Origine',
    estLandedCol: 'Livré est.',
    localVerifiedAvgCol: 'Moy. locale vérif.',
    estGapCol: 'Écart est.',
    shippingUnverified: 'Port non vérifié',
    vsLocalSuffix: 'vs local',
    pillar10Title: '10. Tendances de la demande & Vélocité',
    pillar10DescPart1: 'recherches enregistrées (',
    pillar10DescPart2: 'sans résultat) sur la période.',
    pillar10DescPart3: '',
    recordedSearchQueriesTitle: 'Requêtes enregistrées sur la période',
    noSearchLogsInFilter: 'Données insuffisantes : aucun journal de recherche sur cette sélection.',
    searchesResultsSuffix: 'recherche(s) · moy.',
    highestDemandProductsTitle: 'Produits les plus demandés',
    searchesLabel: 'recherches',
    clicksLabel: 'clics',

    biSubscriptionsBadge: 'Abonnements Veille Commerciale (BI)',
    biGateHeadline: 'Rapports exécutifs Afrique de l’Est & Exports CSV',
    biGateDesc: 'Accédez aux 8 rapports horodatés — distribution des prix, moyennes vérifiées, comparatifs pays, classements vendeurs, santé par catégorie, arbitrage import, pénuries et évolution des prix — avec export CSV.',
    openBusinessReportsBtn: 'Ouvrir les rapports',
    biSignInGateDesc: 'Connectez-vous avec un compte administrateur, analyste ou entreprise pour activer un abonnement BI.',
    signInToContinueBtn: 'Se connecter pour continuer',
    orgTeamNameLabel: 'Organisation / Équipe',
    orgPlaceholder: 'ex. Kigali Retail Insights Ltd',
    billingCycleLabel: 'Cycle de facturation',
    monthlyBillingOpt: 'Facturation mensuelle',
    annualBillingOpt: 'Abonnement annuel (365 jours)',
    settlementChannelLabel: 'Canal de règlement',
    mostPopularTag: 'Plus populaire',
    freeLabel: 'Gratuit',
    perMonthUsdPrefix: '/ mois',
    marketWordSingular: 'marché',
    marketWordPlural: 'marchés',
    dayArchiveSuffix: 'j d’archive',
    csvExportsIncluded: 'Exports CSV inclus',
    overviewOnlyLabel: 'Aperçu uniquement',
    includedPublicExplorerBtn: 'Explorateur public inclus',
    activeSubscriptionBtn: 'Abonnement actif',
    activatingBtn: 'Activation...',
    activatePrefixBtn: 'Activer',
    signInToSubscribeBtn: 'Se connecter pour s’abonner',
    unableLoadExecReports: 'Impossible de charger les rapports exécutifs. Vérifiez vos autorisations.',
    authorizedBiAccessPrefix: 'Accès BI autorisé :',
    validUntilPrefix: 'Valide jusqu’au',
    subscriptionPlansBtn: 'Formules d’abonnement',
    preparingCsvBtn: 'Préparation CSV...',
    downloadCsvReportBtn: 'Télécharger le CSV',
    reportPriceDistLabel: 'Distribution des prix',
    reportPriceDistDesc: 'Minimum, quartiles (P25/Médiane/P75), moyenne, maximum et écart-type par SKU.',
    reportAvgSellingLabel: 'Prix moyens de vente',
    reportAvgSellingDesc: 'Moyenne vendeurs vérifiés vs toutes offres, transfrontalier et écart.',
    reportCountryCompLabel: 'Comparaisons pays',
    reportCountryCompDesc: 'Profondeur par marché, part vérifiée, prix médian et demande.',
    reportSellerRankLabel: 'Classement vendeurs',
    reportSellerRankDesc: 'Compétitivité marchande, meilleurs prix remportés, stocks et clics.',
    reportCategoryPerfLabel: 'Performance catégories',
    reportCategoryPerfDesc: 'Densité des offres, ratio vérifié, recherches, prix moyen et alertes rupture.',
    reportImportOppLabel: 'Opportunités d’import',
    reportImportOppDesc: 'Coût livré estimé vs prix moyen local vérifié et économie potentielle.',
    reportShortagesLabel: 'Pénuries produits',
    reportShortagesDesc: 'Ruptures, stocks faibles, goulots mono-vendeur et transitions.',
    reportPriceMoveLabel: 'Mouvements de prix',
    reportPriceMoveDesc: 'Bande chronologique des prix et variations horodatées sur la période.',
    insufficientPriceDist: 'Observations actives insuffisantes pour calculer la distribution.',
    samplesCol: 'Échant.',
    minColPrefix: 'Min',
    averageCol: 'Moyenne',
    stdDevCol: 'Écart-type',
    verifiedMeanColPrefix: 'Moy. vérifiée',
    allOffersMeanCol: 'Moy. globale',
    crossBorderMeanCol: 'Moy. transfront.',
    spreadPctCol: 'Écart %',
    offersCol: 'Offres',
    noVerifiedOffer: 'Aucune offre vérifiée',
    scopePrefix: 'Portée',
    activeListingsChartPrefix: 'Offres actives & profondeur par pays',
    listingsWord: 'offres',
    noOffersShort: 'Aucune offre',
    localCurrencyPrefix: 'Devise locale :',
    productsCol: 'Produits',
    verifiedTotalCol: 'Vérifiés / Total',
    avgPriceColPrefix: 'Prix moy.',
    medianPriceCol: 'Prix médian',
    inStockPctCol: '% En stock',
    searchesCol: 'Recherches',
    rankCol: 'Rang',
    sellerCol: 'Vendeur',
    verifiedActiveCol: 'Vérif. / Actives',
    cheapestWinsCol: 'Meilleurs prix',
    avgVsMarketCol: 'Écart vs marché',
    clicksCol: 'Clics',
    categoryCol: 'Catégorie',
    activeListingsCol: 'Offres actives',
    verifiedShareCol: 'Part vérifiée',
    windowSearchesCol: 'Recherches',
    shortageOffersCol: 'Alertes stock',
    importAssumptionsBanner: 'Les coûts livrés sont des estimations intégrant prix d’origine, fret et droits/TVA estimés. Le filtre vérifié exclut les opportunités d’import catalogue.',
    importProductCol: 'Produit importé',
    shippingCol: 'Expédition',
    estDutyVatCol: 'Droits & TVA est.',
    totalLandedCol: 'Total livré',
    noImportOppFilter: 'Aucune opportunité d’import avec les filtres actuels.',
    noLocalMatch: 'Aucun équivalent local',
    saveWord: 'Éco.',
    inLowOutCol: 'Dispo / Faible / Rupt.',
    knownUnitsCol: 'Unités connues',
    shortageDriverCol: 'Cause rupture',
    lastStockEventCol: 'Dernier événement',
    noShortagesDetected: 'Aucune pénurie ni risque mono-vendeur détecté avec les filtres actuels.',
    unknownWord: 'Inconnu',
    noChangeEvent: 'Aucun changement',
    chronologicalPriceBandPrefix: 'Bande chronologique des prix',
    recordedAtCol: 'Enregistré le',
    sellerCountrySubCol: 'Vendeur / Pays',
    previousColPrefix: 'Précédent',
    observedColPrefix: 'Observé',
    deltaCol: 'Variation',
    baselineWord: 'Référence',
  },
  rw: {
    multiCurrencyCatalog: 'Urutonde rw’ibicuruzwa mu mafaranga menshi',
    addedToCartPrefix: '"',
    addedToCartSuffix: '" yashyizwe mu gasanduku ko kwishyura imbere kuri platform.',
    listingReportSubmitted: 'Raporo y’igicuruzwa yoherejwe kugira ngo igenzurwe n’ubuyobozi.',
    customerDashboardTab: 'Ibiro by’Umuguzi',
    vendorDashboardTab: 'Ibiro by’Umucuruzi',
    superAdminTab: 'Ubuyobozi Bukuru',
    signedInAsPrefix: 'Winjiye nka',
    signOutBtn: 'Sohoka',
    signInSwitchAccountBtn: 'Injira / Hindura Konti',

    authModalTitle: 'Kwinjira muri Konti & Inshingano',
    closeSignInDialog: 'Funga idirishya ryo kwinjira',
    authTabSignIn: 'Injira',
    authTabRegister: 'Iyandikishe',
    authTabAdmin: 'Ubuyobozi',
    authEmailPasswordRequired: 'Imeyili n’ijambo ry’ibanga birakenewe.',
    authSignInFailed: 'Kwinjira ntibyakunze.',
    authRegistrationValidation: 'Shyiramo amazina yawe yose, imeyili nyayo, n’ijambo ry’ibanga rifite byibuze inyuguti 8.',
    authRegistrationFailed: 'Kwiyandikisha ntibyakunze.',
    authAdminClaimValidation: 'Shyiramo imeyili y’umuyobozi n’ijambo ry’ibanga rifite byibuze inyuguti 8.',
    authAdminPasscodeRequired: 'Shyiramo kode cyangwa ijambo ry’ibanga ry’umuyobozi.',
    authAdminFailed: 'Kwinjira nk’umuyobozi ntibyakunze.',
    authDemoSessionFailed: 'Ntibishoboye gutangiza konti y’igerageza.',
    emailAddressLabel: 'Imeyili',
    passwordLabel: 'Ijambo ry’ibanga',
    passwordMinPlaceholder: 'Byibuze inyuguti 8',
    signingInBtn: 'Kwinjira...',
    fullNameLabel: 'Amazina Yose',
    accountRoleLabel: 'Uruhare rwa Konti',
    roleCustomerOpt: 'Umuguzi (Ibyabitswe & Amakuru y’Igiciro)',
    roleVendorOpt: 'Umucuruzi (Iduka & Kohereza CSV)',
    roleResearcherOpt: 'Umushakashatsi w’Isoko (Amakuru & Kugereranya)',
    primaryCountryMarketLabel: 'Isoko ry’Igihugu cya Mbere',
    passwordMinEightLabel: 'Ijambo ry’ibanga (byibuze inyuguti 8)',
    creatingAccountBtn: 'Gukora konti...',
    createAccountBtn: 'Fungura Konti',
    adminFirstRunSetup: 'Igenamiterere rya mbere: Nta kode ya seriveri irashyirwaho. Emeza ubuyobozi bukuru ushyiraho ijambo ry’ibanga rya mbere.',
    adminEnvPasscodeActive: 'Kode ya seriveri ADMIN_PASSCODE irakora. Shyiramo kode yashyizweho.',
    adminClaimedPrompt: 'Shyiramo imeyili n’ijambo ry’ibanga ry’umuyobozi mukuru.',
    adminEmailLabel: 'Imeyili y’Umuyobozi',
    chooseAdminPasswordLabel: 'Hitamo ijambo ry’ibanga (byibuze inyuguti 8)',
    adminPasswordPasscodeLabel: 'Ijambo ry’ibanga / Kode y’Umuyobozi',
    verifyingBtn: 'Kugenzura...',
    claimSuperAdminBtn: 'Emeza Ubuyobozi Bukuru',
    signInSuperAdminBtn: 'Injira nk’Umuyobozi Mukuru',
    exploreDemoAccountsLabel: 'Gerageza ako kanya ukoresheje konti y’isuzuma',
    demoCustomerBtn: 'Umuguzi (Demo)',
    demoVendorBtn: 'Umucuruzi (Demo)',
    demoResearcherBtn: 'Umushakashatsi',

    customerPortalTitle: 'Ibiro by’Umuguzi & Ibyo Akurikirana',
    customerPortalGateDesc: 'Injira cyangwa utangize konti y’umuguzi ya Demo kugira ngo ucunge ibicuruzwa wabikijwe, amamenyesha y’ibiciro, ikigereranyo n’ibyo watumije.',
    customerPortalGateCta: 'Injira cyangwa Gerageza Demo y’Umuguzi',
    tabOverview: 'Incamake',
    tabFavorites: 'Ibyo Ukunda',
    tabAlerts: 'Amamenyesha y’Igiciro',
    tabComparisons: 'Ibigereranywa',
    tabRecent: 'Ibyarebwe Vuba',
    tabCartOrders: 'Agasanduku & Ibyatumijwe',
    tabSettings: 'Igenamiterere',
    savedProductsMetric: 'Ibicuruzwa Byabitswe',
    activePriceAlertsMetric: 'Amamenyesha Akora',
    compareQueueMetric: 'Ibigereranywa',
    platformOrdersMetric: 'Ibyatumijwe kuri Platform',
    notificationsTitle: 'Amamenyesha & Igabanuka ry’Ibiciro',
    markAllReadBtn: 'Garagaza ko byose byasomwe',
    noNotificationsYet: 'Nta mamenyesha arahari.',
    mySavedProductsTitle: 'Ibicuruzwa Nabikije',
    savedProductsEmpty: 'Bika ibicuruzwa bivuye ku isoko kugira ngo ukurikire ibiciro byabyo hano.',
    lowestAvailableLabel: 'Igiciro gito kiboneka:',
    removeBtn: 'Kuraho',
    targetPriceAlertsTitle: 'Amamenyesha y’Igiciro Wifuza',
    priceAlertsEmpty: 'Fungura urupapuro rw’igicuruzwa kugira ngo ushyireho imenyesha ry’igabanuka.',
    targetLabel: 'Intego:',
    triggeredLabel: 'Ryakozwe ku wa',
    monitoringActiveListings: 'Gukurikirana ibicuruzwa biriho',
    deleteAlertAriaPrefix: 'Siba imenyesha rya',
    sideBySideComparisonTitle: 'Kugereranya Ibicuruzwa Begeranye',
    comparisonsEmpty: 'Kanda ku kimenyetso cy’umunzani ku gicuruzwa kugira ngo ugereranye.',
    productCol: 'Igicuruzwa',
    brandCol: 'Uruganda',
    sellersCol: 'Abacuruzi',
    lowestCol: 'Gito',
    actionCol: 'Igikorwa',
    recentlyViewedTitle: 'Ibicuruzwa Warebye Vuba',
    recentlyViewedEmpty: 'Ibicuruzwa ureba ku isoko bizagaragara hano.',
    platformCartTitle: 'Agasanduku ko Kwishyura (Abacuruzi B’imbere Bemewe Gusa)',
    platformCartEmpty: 'Agasanduku kawe karimo ubusa. Ibicuruzwa byo ku mbuga zo hanze bifungukira ku rubuga rw’umucuruzi.',
    eachLabel: 'kimwe',
    quantityForAriaPrefix: 'Umubare wa',
    deliveryAddressLabel: 'Aderesi yo Kugezwaho',
    activeZonesLabel: 'Uturere dukorerwamo:',
    paymentMethodFoundationLabel: 'Uburyo bwo Kwishyura',
    subtotalLabel: 'Igiteranyo gito:',
    recordingOrderBtn: 'Kubika itumiza...',
    placePlatformOrderBtn: 'Emeza Itumiza',
    orderRecordedPrefix: 'Itumiza',
    orderHistoryTitle: 'Amateka y’Ibyatumijwe',
    noOrdersPlacedYet: 'Nta bicuruzwa biratumizwa.',
    customerAccountSettingsTitle: 'Igenamiterere rya Konti y’Umuguzi',
    accountNameLabel: 'Izina rya Konti',
    roleLabel: 'Inshingano',
    defaultCountryLabel: 'Igihugu Cyibanze',
    preferredDisplayCurrencyLabel: 'Ifaranga Ryatoranyijwe',

    verifiedStoresConnectorsTitle: 'Amaduka Yemewe & Imiyoboro y’Isoko',
    verifiedStoresConnectorsDesc: 'Buri soko riri kuri Rwanda MarketHub rigaragaza igihugu rikomokamo, aho rigeza ibicuruzwa n’imikorere yaryo mu mucyo. Nta masoko adahari ahimbwa.',
    registeredStoresHeading: 'Amaduka Yanditswe',
    servingPrefix: 'Akorera muri',
    acrossEastCentralAfrica: 'Muri Afurika y’Iburasirazuba n’Iyo Hagati',
    crossBorderDeliveryTag: 'Ubwikorezi bwambukiranya imipaka',
    localFulfillmentTag: 'Gutanga mu gihugu',
    deliversToLabel: 'Kigezwa i:',
    originLabel: 'Inkomoko:',
    visitStorefrontLink: 'Sura Iduka',
    regionalSourceRegistryTitle: 'Urutonde rw’Amasoko yo mu Karere',
    marketplaceSourceCol: 'Isoko',
    countryCol: 'Igihugu',
    integrationModeCol: 'Uburyo bw’Ihuza',
    operationalStatusCol: 'Imiterere',
    detailsCol: 'Ibisobanuro',
    statusActive: 'Rirakora',
    statusUnavailable: 'Ntiriboneka',
    regionalPriceIntelligenceTag: 'Amakuru y’Ibiciro mu Karere',
    eastCentralAfricaIntelTag: 'Amakuru y’Isoko muri Afurika y’Iburasirazuba n’Iyo Hagati',
    everyMarketplaceOneSearch: 'Buri Soko. Ishakisha Rimwe.',
    marketplaceExploreSubtitlePrefix: 'Gereranya ibiciro by’abacuruzi bo mu gihugu no mu karere kuri',
    marketplaceExploreSubtitleSuffix: 'muri RW, KE, UG, TZ, BI na RDC hamwe n’ivunjisha n’ikiguzi cyo kugeza ibicuruzwa.',
    searchProductsAcrossAria: 'Shakisha ibicuruzwa ku masoko yose',
    searchPlaceholderShort: 'Shakisha Samsung S24, MacBook M3, Starlink, Ikawa...',
    hideFiltersBtn: 'Hisha Muyunguruzi',
    filterCatalogBtn: 'Yungurura Urutonde',
    productsInPrefix: 'Ibicuruzwa muri',
    availableSellerOffersLabel: 'Amahitamo y’Abacuruzi',
    activeSourcesLabel: 'Amasoko Akora',
    displayCurrencyLabel: 'Ifaranga Ryerekana',
    compareSellersHeading: 'Gereranya Ibiciro ku Bacuruzi',
    compareSellersPageDesc: 'Kanda ku gicuruzwa kugira ngo urebe ibiciro by’imbere n’ibyambukiranya imipaka, amafaranga n’igihe bigerera muri',
    filterCatalogAria: 'Yungurura urutonde rw’ikigereranyo',
    searchShortPlaceholder: 'Shakisha ibicuruzwa...',
    defaultLabel: 'Ibanze',
    vatLabel: 'TVA',
    dutyLabel: 'Imisoro',
    activeMarketsLabel: 'Amasoko Akora',
    deliveryZonesLabel: 'Uturere two Kugezamo',
    indicativeDbRates: 'Ibipimo by’ivunjisha by’ibanze',
    syncedLabel: 'Byahujwe',
    allShippingToPrefix: 'Byose byoherezwa i',
    localSellersOnlyBtn: 'Abacuruzi b’imbere gusa',
    allCategoriesOpt: 'Ibyiciro Byose',
    sortShortLabel: 'Tondeka',
    mostSearchedOpt: 'Ibishakishwa Cyane',
    lowestPriceOpt: 'Igiciro Gito',
    highestPriceOpt: 'Igiciro Kinini',
    newestListingsOpt: 'Ibishya Byinjiye',
    brandLabel: 'Uruganda',
    allBrandsOpt: 'Inganda Zose',
    conditionLabel: 'Imiterere',
    anyConditionOpt: 'Imiterere yose',
    newOpt: 'Gishya',
    refurbishedOpt: 'Cyavuguruwe',
    usedOpt: 'Cyakoreshejwe',
    availabilityLabel: 'Ububiko',
    allAvailabilityOpt: 'Ububiko Bwose',
    inStockOpt: 'Biri mu bubiko',
    lowStockOpt: 'Bisigaye bike',
    resetFiltersBtn: 'Subiza uko byari',
    noMatchingProductsFound: 'Nta bicuruzwa bihuye byabonetse',
    inCountryPrefix: 'muri',
    clearFiltersPrompt: 'Kuraho muyunguruzi z’igiciro, imiterere cyangwa icyiciro kugira ngo urebe urutonde rwose.',
    clearAllFiltersBtn: 'Kuraho Muyunguruzi Zose',
    offerSingular: 'Ihitamo',
    offerPlural: 'Amahitamo',
    localShortTag: 'Imbere',
    fromLabel: 'Kuva kuri',
    indicativeLabel: 'ikigereranyo',
    origShortLabel: 'Umwim.:',
    marketAvgLabel: 'Impuzandengo',
    compareSellersBtn: 'Gereranya Abacuruzi',
    saveToFavoritesAriaPrefix: 'Bika mu byo ukunda:',
    addToComparisonAriaPrefix: 'Ongeraho kugereranya:',
    demoTooltipAll: 'Igicuruzwa cy’igerageza (Demo) — ntikikuwe ku masoko yo hanze ako kanya.',
    demoTooltipPartial: 'Harimo ibicuruzwa by’igerageza hamwe n’ibyemewe.',
    includesDemoBadge: 'Harimo DEMO',

    regionalCompHeader: 'Ikigereranyo cy’Ibiciro mu Karere & Kumenya Ubwoko',
    regionalCompDesc: 'Gereranya ibiciro byemewe mu Rwanda, Kenya, Uganda, Tanzaniya n’ibiva mu mahanga, utandukanya neza ubwoko bw’igicuruzwa, ifaranga ry’umwimerere, ubwikorezi n’ikiguzi cyose.',
    trackedProductLabel: 'Igicuruzwa Gikurikiranwa',
    deliveryDestLabel: 'Igihugu Byoherezwamo',
    shortlistLabel: 'Urutonde rwawe',
    removeFromShortlistBtn: 'Kuraho mu rutonde',
    openFullProductPageBtn: 'Fungura Urupapuro Rwuzuye',
    cheapestVerifiedSellerLabel: 'Umucuruzi Wemewe Udahenze',
    highestVerifiedSellerLabel: 'Umucuruzi Wemewe Uhenze',
    noActiveOffersLabel: 'Nta mahitamo ariho',
    averageMarketPriceLabel: 'Impuzandengo y’Isoko',
    acrossNewInStockOffers: 'Ku bicuruzwa bishya biri mu bubiko',
    comparabilitySplitLabel: 'Ijanisha ry’Ikigereranyo',
    directWord: 'Bihuye neza',
    adjustedWord: 'Byahujwe n’ubwikorezi',
    strictGuardNote: 'Igenzura rikomeye ry’ubwikorezi, imisoro & imiterere',
    crossBorderSnapshotPrefix: 'Ishusho y’Isoko mu Karere (Bigezwa muri',
    clickMarketCardHint: 'Kanda ku gihugu uyungurure amahitamo hasi',
    noListingLabel: 'Nta gicuruzwa',
    estLandedPrefix: 'Ikiguzi cyose:',
    awaitingVerifiedSupply: 'Hategerejwe ibicuruzwa byemewe',
    priceEquivalencePolicyLabel: 'Amategeko yo Kugereranya Ibiciro:',
    allMarketsTab: 'Amasoko Yose',
    comparabilityLabel: 'Ikigereranyo:',
    allOffersOpt: 'Amahitamo Yose',
    directLocalMatchesOpt: 'Bihuye Neza Imbere',
    crossBorderLandedOpt: 'Bwambukiranya Imipaka / Ikiguzi Cyose',
    noOffersMatchFilters: 'Nta mahitamo ahuye na muyunguruzi wahisemo kuri iki gicuruzwa.',
    sellerCountryCol: 'Umucuruzi & Igihugu',
    originalPriceCol: 'Igiciro cy’Umwimerere',
    convertedCol: 'Byahinduwe muri',
    deliveryEstLandedCol: 'Ubwikorezi & Ikiguzi Cyose',
    stockVerifiedCol: 'Ububiko & Igenzura',
    comparabilityCol: 'Guhura',
    linkCol: 'Umurongo',
    cheapestVerifiedTag: 'Gihendutse Cyemewe',
    highestVerifiedTag: 'Gihenze Cyemewe',
    deliveryColon: 'Kugeza:',
    confirmAtCheckout: 'Byemezwa wishyura',
    landedColon: 'Cyose:',
    indicativeUnavailable: 'Ikiguzi ntiboneka',
    dutyWord: 'Imisoro',
    taxWord: 'TVA',
    leftShort: 'bisigaye',
    verifiedShort: 'Cyagenzuwe',
    supplierShort: 'Ugemura',
    visitShort: 'Sura',
    directLocalMatchBadge: 'Bihuye Neza Imbere',
    compareViaLandedBadge: 'Gereranya ku Kiguzi Cyose',
    notDirectlyEquivalentBadge: 'Ntibihuye Neza',
    matcherTitle: 'Igenzura ryo Guhuza Ibicuruzwa n’Ubwoko',
    matcherSubtitle: 'Reba uko uruganda, nomero y’ubwoko, GTIN/EAN/UPC, ububiko, RAM, ibara, ubunini, ibiro n’imiterere birinda guhuza ibicuruzwa bitari bimwe.',
    hideInspectorBtn: 'Hisha Igenzura',
    testMatchingBtn: 'Gerageza Guhuza Ibicuruzwa',
    presetsLabel: 'Ingero:',
    listingATitleLabel: 'Izina ry’Igicuruzwa A',
    listingBTitleLabel: 'Izina ry’Igicuruzwa B',
    optionalGtinPlaceholderA: 'GTIN / EAN / UPC (urugero: 8806095308432)',
    optionalGtinPlaceholderB: 'GTIN / EAN / UPC (urugero: 8806095308449)',
    evaluatingBtn: 'Gusuzuma...',
    evaluateCompatBtn: 'Suzuma niba Bihura',
    compatibleGroupMsg: 'Birahura — Bishobora gushyirwa hamwe nk’igicuruzwa kimwe',
    rejectedSeparateMsg: 'Byanzwe — Bitandukanyijwe kugira ngo bitayobya abaguzi',
    confidenceLabel: 'Ikizere',
    gtinVerifiedTag: 'GTIN Yemejwe',
    reasonLabel: 'Impamvu:',
    extractedALabel: 'Ibikubiye muri A:',
    extractedBLabel: 'Ibikubiye muri B:',
    presetS24Storage: 'S24 Ultra 256GB vs 512GB',
    presetIdenticalGtin: 'GTIN & Imiterere Bimwe',
    presetColorMismatch: 'Ibara Ritandukanye',
    presetPackagingMismatch: 'Ipaki & Ibiro Bitandukanye',
    presetConditionMismatch: 'Gishya vs Cyavuguruwe',

    intlEyebrow: 'Ibicuruzwa byo Hanze · Afurika y’Iburasirazuba',
    intlHeroTitlePrefix: 'Ibiva mu Mahanga Bifite Ubwikorezi Bwemejwe Kugeza muri',
    intlHeroDesc: 'Shakisha ibicuruzwa by’abagemura mpuzamahanga bemewe bifite ubwikorezi bugenzurwa ku gihugu, amahirwe yo kugezwa ku buntu n’imibare y’imisoro. Kwishyura bikorerwa ku rubuga rw’umugemura.',
    deliveryDestCountryLabel: 'Igihugu Byoherezwamo',
    showingFreeShippingBtn: 'Kugeza ku Buntu Byerekanywe',
    browseFreeShippingBtn: 'Reba Ibyo Kugeza ku Buntu Byemewe',
    deliverableItemsForPrefix: 'ibicuruzwa byoherezwa',
    forCountryConnector: 'muri',
    verifiedFreeShippingCountLabel: 'byoherezwa ku buntu',
    fastDeliveryCountLabel: 'bigera vuba (≤ iminsi 12)',
    intlHeroImgAlt: 'Amapaki y’indege mpuzamahanga n’ibikoresho by’ikoranabuhanga bitegurirwa Afurika y’Iburasirazuba',
    aliReadyTitle: 'Ihuza rya API ya AliExpress Rirateguye — Hategerejwe Imfunguzo Zemewe',
    aliReadyDescBefore: 'Guhuza ibicuruzwa n’ubwikorezi bya AliExpress bizatangira igihe App Key, App Secret na Tracking ID bizashyirwa kuri seriveri. Ibyanditseho',
    aliReadyDescAfter: 'hasi ni ingero zerekana uburyo bwo kubara ubwikorezi, imisoro na TVA.',
    aliExpressPortalsLink: 'Imiryango ya AliExpress',
    searchImportsPlaceholderPrefix: 'Shakisha ibiva hanze byoherezwa muri',
    filterByCategoryAria: 'Yungurura ukurikije icyiciro',
    filterBySupplierAria: 'Yungurura ukurikije ugemura',
    allSuppliersOpt: 'Abagemura Bose',
    demoSampleSupplierLabel: 'Ugemura w’Igerageza DEMO',
    sortProductsAria: 'Tondeka ibicuruzwa',
    bestValueOpt: 'Byiza Kurusha Ibindi',
    lowestTotalPriceOpt: 'Igiciro Cyose Gito',
    fastestDeliveryOpt: 'Ibigera Vuba Cyane',
    lowestItemPriceOpt: 'Igiciro cy’Igicuruzwa Gito',
    shippingFiltersGroupAria: 'Muyunguruzi z’ubwikorezi',
    allShippingTab: 'Ubwikorezi Bwose',
    freeShippingTab: 'Ku Buntu',
    paidShippingTab: 'Byishyurirwa',
    fastDeliveryTab: 'Bigera Vuba',
    unverifiedShippingTab: 'Ubwikorezi Butagenzuwe',
    hideComparisonBtn: 'Hisha Ikigereranyo',
    sideBySideIntlTitle: 'Kugereranya Ibiva Hanze Begeranye',
    clearAllBtn: 'Siba Byose',
    closeComparisonAria: 'Funga ikigereranyo',
    itemPriceCol: 'Igiciro cy’Igicuruzwa',
    shippingToPrefix: 'Kugeza muri',
    estDeliveryCol: 'Igihe kigera',
    estDutyTaxCol: 'Imisoro & TVA',
    indicativeTotalCol: 'Igiteranyo Cyose',
    unverifiedLabel: 'Ntibigenzuwe',
    freeShippingLabel: 'Kugeza ku Buntu',
    checkoutBtn: 'Ishyura',
    noIntlProductsTitlePrefix: 'Nta bicuruzwa byo hanze bifite ubwikorezi bwemejwe muri',
    noIntlProductsDesc: 'Rwanda MarketHub yerekana gusa ibicuruzwa bifite uburyo bwemewe bwo kugeza mu gihugu wahisemo.',
    demoReferenceLabel: 'Icyitegererezo DEMO',
    unverifiedDeliveryForPrefix: 'Amakuru yo kugeza ntagenzuwe kuri',
    freeShippingToPrefix: 'Kugeza ku buntu muri',
    fastDeliveryTag: 'Bigera vuba',
    shippingWord: 'Ubwikorezi',
    transitTimeUnverified: 'Igihe cy’urugendo ntikigenzuwe',
    estLandedTotalLabel: 'Igiteranyo Kigejejwe',
    costBreakdownBtn: 'Ibisobanuro by’Ikiguzi',
    removeFromComparisonAriaPrefix: 'Kura mu kigereranyo:',
    compareItemAriaPrefix: 'Gereranya:',
    openSupplierCheckoutAriaPrefix: 'Fungura kwishyura ku ugemura kuri',
    buyBtn: 'Gura',
    landedCostAssumptionsPrefix: 'Imibare y’Imisoro muri',
    landedCostAssumptionsBody1: 'Bibarirwa',
    landedCostAssumptionsBody2: 'y’imisoro yo kwinjiza,',
    landedCostAssumptionsBody3: 'ya TVA na',
    landedCostAssumptionsBody4: 'hashingiwe kuri',
    landedCostAssumptionsDisclaimer: 'Imibare yose ni ikigereranyo gusa — si imisoro ntakuka ya gasutamo cyangwa igiciro cya nyuma.',
    backToIntlImportsBtn: 'Subira ku Biva mu Mahanga',
    unavailableForPrefix: 'Ntibiboneka muri',
    unavailableProductFallback: 'Iki gicuruzwa cyo hanze ntikiboneka mu gihugu wahisemo ubu.',
    deliveringToLabel: 'Byoherezwa muri',
    lastVerifiedLabel: 'Byagenzuwe ku wa',
    demoSampleBadge: 'URUGERO RWA DEMO',
    productOverviewHeading: 'Incamake y’Igicuruzwa',
    categoryPrefix: 'Icyiciro:',
    availabilityPrefix: 'Ububiko:',
    supplierRatingPrefix: 'Amanota y’ugemura:',
    ordersRecordedSuffix: 'ibyatumijwe',
    officialIntlSupplierLabel: 'Ugemura Mpuzamahanga Wemewe',
    supplierPortalLink: 'Urubuga rw’Ugemura',
    affiliateDisclosureText: 'Iyi nyandiko irakuranga ku ugemura: nugira ngo ugure uhita woherezwa ku rubuga rwe rwo kwishyura. Rwanda MarketHub ntibika ibicuruzwa byo hanze cyangwa ngo ikoreshe imisoro mu izina ryawe.',
    sourceUrlLabel: 'Umurongo w’inkomoko:',
    indicativeItemPriceLabel: 'Ikigereranyo cy’Igiciro',
    originalSupplierPricePrefix: 'Igiciro cy’ugemura:',
    indicativeTotalToPrefix: 'Igiteranyo kugeza muri',
    excludesUnverifiedShipping: 'Ntibirimo ubwikorezi butagenzuwe',
    verifiedShippingOptionLabel: 'Ubwikorezi Bwemejwe',
    unverifiedDeliveryInfoLabel: 'Amakuru y’ubwikorezi ntagenzuwe',
    shippingCostLabel: 'Ikiguzi cy’Ubwikorezi',
    freeZeroLabel: 'Ubuntu (0.00)',
    unverifiedConfirmCheckout: 'Ntibigenzuwe — emereza wishyura',
    unverifiedTransitWindow: 'Igihe ntikigenzuwe',
    carrierMethodLabel: 'Uwikorezi / Uburyo',
    freeShippingConditionLabel: 'Ibisabwa ngo bigezwe ku buntu',
    indicativeEstimatorPrefix: 'Kubara Ikiguzi Cyose Kigejejwe',
    productPriceConvertedLabel: 'Igiciro cy’igicuruzwa (mu ivunjisha)',
    intlShippingLabel: 'Ubwikorezi mpuzamahanga',
    freeWord: 'Ubuntu',
    estImportDutyLabel: 'Imisoro yo kwinjiza igereranyijwe',
    estVatImportTaxLabel: 'TVA / umusoro ugereranyijwe',
    indicativeTotalLandedCostLabel: 'Igiteranyo Cyose Kigereranyijwe',
    importantNoticeLabel: 'Icyitonderwa:',
    visitSupplierPortalDemoBtn: 'Sura Urubuga rw’Ugemura (DEMO)',
    buyOfficialCheckoutBtn: 'Gurira ku Rubuga Rwemewe',
    supplierCheckoutUnavailableBtn: 'Umurongo wo Kwishyura Ntuboneka',
    inComparisonBtn: 'Kiragereranywa',
    compareBtn: 'Gereranya',
    comparableImportsHeadingPrefix: 'Ibindi Biva Hanze Bijya muri',
    paidShippingLabel: 'Ubwikorezi Bwishyurirwa',
    unverifiedShippingLabel: 'Ubwikorezi Butagenzuwe',
    verifiedImportBadge: 'IBYATUMIJWE',
    supplierBaseLabel: 'Igiciro cy’Ugemura',
    marketHubMarkupLabel: 'Inyongera ya MarketHub',
    skuLabel: 'Nomero ya SKU',
    sizesLabel: 'Ingano',
    colorsLabel: 'Amabara',
    sellerLabel: 'Ugurisha',

    dqVerified: 'Cyemejwe',
    dqEstimated: 'Ikigereranyo',
    dqStale: 'Gishaje',
    dqInsufficient: 'Amakuru make',
    noPriceSnapshotsYet: 'Nta mateka y’igiciro arabikwa kuri iki gicuruzwa.',
    snapshotSingular: 'ipimo',
    snapshotPlural: 'ibipimo',
    interactivePriceHistoryTitle: 'Amateka y’Igiciro n’Ububiko',
    vsPreviousLabel: 'ugereranyije n’ibanziriza',
    filterPriceHistoryCountryAria: 'Yungurura amateka y’ibiciro ukurikije igihugu',
    allCountriesOpt: 'Ibihugu Byose',
    onlySuffix: 'Gusa',
    allTimeShort: 'Byose',
    previousPriceLabel: 'Igiciro Cyabanje',
    windowTrendLabel: 'Imigendekere',
    lowHighLabel: 'Gito / Kinini',
    firstSeenLabel: 'Ubwa mbere',
    lastCheckedLabel: 'Igenzura rya nyuma',
    priceHistoryChartAria: 'Igishushanyo cy’imihindukire y’igiciro n’ububiko',
    sourcePrefix: 'Isoko:',
    prevShort: 'cyabanje',
    stockPrefix: 'Ububiko:',
    clickPointToPin: 'Kanda ku kadomo wibike ibipimo',
    observedStockChangesLabel: 'Imihindukire y’Ububiko Yagaragaye',
    categoryDistributionTitle: 'Ikwirakwira mu Byiciro (Ibiri ku isoko)',
    productWordSingular: 'igicuruzwa',
    productWordPlural: 'ibicuruzwa',
    listingWordSingular: 'ihitamo',
    listingWordPlural: 'amahitamo',
    inStockLabel: 'Biri mu bubiko',
    lowStockLabel: 'Bisigaye bike',
    outOfStockLabel: 'Byashize',
    unavailableShortLabel: 'Ntibiboneka',
    noVerifiedObservationsWindow: 'Nta makuru yemejwe muri iki gihe wahisemo.',
    insufficientDemandEvents: 'Nta bikorwa byo gushakisha bihagije muri iki gihe.',
    demandTimelineTitle: 'Ibyashakishijwe n’Ibipimo by’Ibiciro ku Munsi',
    searchesWord: 'Ibyashakishijwe',
    priceSnapshotsWord: 'Ibipimo by’Ibiciro',
    demandChartAria: 'Igishushanyo cy’ibyashakishijwe n’ibiciro ku munsi',
    insufficientTimeSeriesPrefix: 'Imibare ntihagije (umunsi ',
    insufficientTimeSeriesSuffix: ' gusa; hakenewe iminsi 2+ ngo bigaragare).',
    observedMarketPriceBand: 'Urwego rw’Ibiciro ku Isoko',
    rangePrefix: 'Hagaragara:',
    priceBandChartAria: 'Impuzandengo n’ikigero cy’ibiciro mu bihe bitandukanye',

    trendsPageTitlePrefix: 'Amakuru y’Isoko muri Afurika y’Iburasirazuba',
    trendsPageDescPrefix: 'Ikinyuranyo cy’ibiciro, ibura ry’ibicuruzwa, imipaka, ibishakishwa na raporo zikurwa mu bubiko muri',
    tab10Pillar: 'Inkingi 10 z’Isoko',
    tabBusinessReports: 'Raporo & CSV',
    tabBiSubscriptions: 'Ifatabuguzi rya BI',
    analyzingBtn: 'Gusesengura...',
    aiMarketBriefBtn: 'Incamake ya IA y’Isoko',
    countryLabel: 'Igihugu',
    allMarketsEacDrc: 'Amasoko Yose (EAC + RDC)',
    allTimePreset: 'Igihe Cyose',
    dateFromAria: 'Kuva ku itariki',
    dateToAria: 'Kugeza ku itariki',
    toConnector: 'kugeza',
    verifiedSellersFeedsOnly: 'Abacuruzi n’amasoko yemewe gusa',
    dataQualityStandardsLabel: 'Ubwiza bw’Amakuru:',
    estimatedFxImportLabel: 'Ikigereranyo (FX / Import)',
    insufficientDataLabel: 'Amakuru Adahagije',
    staleOver7dLabel: 'Bishaje (> iminsi 7)',
    executiveMarketBriefTitle: 'Incamake y’Amakuru y’Isoko',
    engineLabel: 'Ikoranabuhanga:',
    geminiAiEngine: 'Gemini IA',
    deterministicEngine: 'Isesengura ry’Imibare',
    kpiTrackedProducts: 'Ibicuruzwa Bikurikiranwa',
    kpiActiveCountriesSuffix: 'ibihugu bikora',
    kpiVerifiedListings: 'Amahitamo Yemewe',
    kpiOfApprovedPrefix: 'muri',
    kpiOfApprovedSuffix: 'byemejwe',
    kpiEstimatedDemo: 'Ikigereranyo / Demo',
    kpiStale7dSuffix: 'bishaje (>7j)',
    kpiSearchesWindow: 'Ibyashakishijwe',
    kpiTimestampedQueries: 'ibishakishwa byanditswe',
    kpiPriceSnapshots: 'Ibipimo by’Igiciro',
    kpiRisingWord: 'bizamuka',
    kpiFallingWord: 'bimanuka',
    kpiQualityAudit: 'Igenzura ry’Ubwiza',
    pillar1Title: '1. Ibicuruzwa Bikunzwe kuri Buri Gihugu',
    pillar1Desc: 'Bishyizwe ku murongo ukurikije ibishakishwa, gukandwaho n’amahitamo yemewe.',
    observationsSuffix: 'amakuru ku gihugu',
    offersVerifiedCol: 'Amahitamo (Yemewe)',
    searchInterestCol: 'Igishakishwa',
    lowestPrefixCol: 'Gito',
    avgPrefixCol: 'Impuzandengo',
    dataQualityCol: 'Ubwiza',
    insufficientCountryObs: 'Nta makuru ahagije y’igihugu kuri iyi muyunguruzi.',
    pillar2Title: '2. Ibyiciro Bishakishwa Cyane',
    pillar2Desc: 'Ibyashakishijwe muri iki gihe hamwe n’inyota y’abaguzi yose hamwe.',
    windowSearchesSuffix: 'ibyashakishijwe',
    insufWindowLogs: 'Amakuru make',
    pillar9Title: '9. Izina ry’Inganda Zikunzwe',
    pillar9Desc: 'Ibishakishwa n’abaguzi, kuboneka mu bihugu byinshi n’impuzandengo y’igiciro.',
    noBrandObservations: 'Nta makuru y’inganda kuri iyi muyunguruzi.',
    countryWord: 'igihugu',
    interestWord: 'inyota',
    pillar3Title: '3. Ibiciro Bizamuka Vuba',
    pillar3Desc: 'Bibarwa gusa ku mahitamo afite ibipimo 2+ byanditswe mu bihe bitandukanye.',
    pillar3Empty: 'Nta mahitamo yagaragaje izamuka ryemejwe mu bipimo 2+ muri iki gihe.',
    snapshotsWord: 'ibipimo',
    pillar4Title: '4. Ibiciro Bimanuka',
    pillar4Desc: 'Igabanuka ryemejwe rivuye ku bipimo byafashwe mu gihe cyatoranyijwe.',
    pillar4Empty: 'Munsi y’ibipimo 2 bigaragaza igabanuka muri iki gihe. Gerageza iminsi 30 cyangwa Byose.',
    pillar5Title: '5. Ububiko & Ubuzima bw’Ibicuruzwa',
    pillar5DescPrefix: 'Imiterere y’ububiko (',
    inStockRateSuffix: '% biri mu bubiko,',
    verifiedCoverageSuffix: '% byemejwe) n’imihindukire.',
    stockTransitionsTitle: 'Imihindukire y’Ububiko Yanditswe',
    pillar6Title: '6. Ihiganwa ry’Abacuruzi',
    pillar6Desc: 'Abacuruzi batandukanye ku gicuruzwa kimwe, ijanisha ryemewe n’ikinyuranyo.',
    sellersVerifiedCol: 'Abacuruzi (Bemewe)',
    countriesCol: 'Ibihugu',
    lowHighColPrefix: 'Gito – Kinini',
    spreadCol: 'Ikinyuranyo',
    competitionCol: 'Ihiganwa',
    pillar7TitlePrefix: '7. Ikinyuranyo cy’Ibiciro Hagati y’Ibihugu',
    pillar7Desc: 'Igiciro gito mu bubiko muri Afurika y’Iburasirazuba n’Iyo Hagati mu ivunjisha.',
    crossBorderGapCol: 'Ikinyuranyo',
    qualityCol: 'Ubwiza',
    oneMarketOnly: 'Isoko 1 gusa',
    pillar8Title: '8. Ibiva Hanze & Ikiguzi cyo Kugeza',
    pillar8Desc: 'Ibicuruzwa byo hanze bigereranywa n’impuzandengo y’ibiciro by’imbere byemewe.',
    pillar8Empty: 'Nta makuru y’ibiva hanze kuri iyi muyunguruzi (kuraho “Abacuruzi bemewe gusa”).',
    importItemCol: 'Igicuruzwa cyo Hanze',
    destinationCol: 'Icyerekezo',
    originColPrefix: 'Inkomoko',
    estLandedCol: 'Ikiguzi Cyose',
    localVerifiedAvgCol: 'Impuzandengo y’Imbere',
    estGapCol: 'Ikinyuranyo',
    shippingUnverified: 'Ubwikorezi butagenzuwe',
    vsLocalSuffix: 'kurusha imbere',
    pillar10Title: '10. Umuvuduko w’Ibishakishwa ku Isoko',
    pillar10DescPart1: 'ibishakishwa byanditswe (',
    pillar10DescPart2: 'bitabonye ibisubizo) muri iki gihe.',
    pillar10DescPart3: '',
    recordedSearchQueriesTitle: 'Amagambo Yashakishijwe',
    noSearchLogsInFilter: 'Amakuru make: nta byashakishijwe muri iyi tariki cyangwa igihugu.',
    searchesResultsSuffix: 'ubushakashatsi · impuzandengo',
    highestDemandProductsTitle: 'Ibicuruzwa Bishakishwa Cyane',
    searchesLabel: 'byashakishijwe',
    clicksLabel: 'byakanzweho',

    biSubscriptionsBadge: 'Ifatabuguzi rya Raporo z’Ubucuruzi (BI)',
    biGateHeadline: 'Raporo z’Isoko rya Afurika y’Iburasirazuba & CSV',
    biGateDesc: 'Fungura raporo 8 zuzuye — ikwirakwira ry’ibiciro, impuzandengo zemewe, ibihugu, abacuruzi, ibyiciro, ibiva hanze, ibura ry’ibicuruzwa n’amateka — harimo no gukuramo dosiye za CSV.',
    openBusinessReportsBtn: 'Fungura Raporo',
    biSignInGateDesc: 'Injira ukoresheje konti y’umuyobozi, umushakashatsi cyangwa ikigo kugira ngo ufungure raporo z’ubucuruzi.',
    signInToContinueBtn: 'Injira kugira ngo ukomeze',
    orgTeamNameLabel: 'Izina ry’Ikigo / Itsinda',
    orgPlaceholder: 'urugero: Kigali Retail Insights Ltd',
    billingCycleLabel: 'Igihe cyo Kwishyura',
    monthlyBillingOpt: 'Buri Kwezi',
    annualBillingOpt: 'Umwaka Wose (iminsi 365)',
    settlementChannelLabel: 'Uburyo bwo Kwishyura',
    mostPopularTag: 'Ikunzwe Cyane',
    freeLabel: 'Ubuntu',
    perMonthUsdPrefix: '/ ukwezi',
    marketWordSingular: 'isoko',
    marketWordPlural: 'amasoko',
    dayArchiveSuffix: '-iminsi ibitse',
    csvExportsIncluded: 'Dosiye za CSV zirimo',
    overviewOnlyLabel: 'Incamake gusa',
    includedPublicExplorerBtn: 'Byifashishwa ku Buntu',
    activeSubscriptionBtn: 'Ifatabuguzi Rirakora',
    activatingBtn: 'Gufungura...',
    activatePrefixBtn: 'Fungura',
    signInToSubscribeBtn: 'Injira Wiyandikishe',
    unableLoadExecReports: 'Ntibishoboye gufungura raporo. Genzura uburenganzira bwawe.',
    authorizedBiAccessPrefix: 'Uburenganzira bwa BI:',
    validUntilPrefix: 'Bizarangira ku wa',
    subscriptionPlansBtn: 'Gahunda z’Ifatabuguzi',
    preparingCsvBtn: 'Gutegura CSV...',
    downloadCsvReportBtn: 'Kuramo Raporo ya CSV',
    reportPriceDistLabel: 'Ikwirakwira ry’Ibiciro',
    reportPriceDistDesc: 'Gito, ibice (P25/Hagati/P75), impuzandengo, kinini n’ikinyuranyo kuri buri SKU.',
    reportAvgSellingLabel: 'Impuzandengo y’Igiciro',
    reportAvgSellingDesc: 'Impuzandengo y’abacuruzi bemewe n’iy’abose, imipaka n’ikinyuranyo.',
    reportCountryCompLabel: 'Ikigereranyo cy’Ibihugu',
    reportCountryCompDesc: 'Uburebure bw’isoko, ijanisha ryemewe, igiciro cyo hagati n’ibishakishwa.',
    reportSellerRankLabel: 'Urutonde rw’Abacuruzi',
    reportSellerRankDesc: 'Ihiganwa ry’abacuruzi, ibiciro bito byatsinze, ububiko n’ibyo abaguzi bakanzeho.',
    reportCategoryPerfLabel: 'Imikorere y’Ibyiciro',
    reportCategoryPerfDesc: 'Umubare w’amahitamo, ijanisha ryemewe, ibishakishwa n’ibura ry’ububiko.',
    reportImportOppLabel: 'Amahirwe yo Gutumiza Hanze',
    reportImportOppDesc: 'Ikiguzi cyo kugeza ibicuruzwa kigereranywa n’igiciro cy’imbere cyemewe.',
    reportShortagesLabel: 'Ibura ry’Ibicuruzwa',
    reportShortagesDesc: 'Ibishize mu bubiko, ibisigaye bike n’abacuruzi bake cyane.',
    reportPriceMoveLabel: 'Imihindukire y’Ibiciro',
    reportPriceMoveDesc: 'Urwego rw’ibiciro mu bihe bitandukanye n’igihe ibiciro byahindukiye.',
    insufficientPriceDist: 'Amakuru adahagije yo kubara ikwirakwira ry’ibiciro muri iyi muyunguruzi.',
    samplesCol: 'Ingero',
    minColPrefix: 'Gito',
    averageCol: 'Impuzandengo',
    stdDevCol: 'Ikinyuranyo',
    verifiedMeanColPrefix: 'Impuz. Yemewe',
    allOffersMeanCol: 'Impuz. Yose',
    crossBorderMeanCol: 'Impuz. Imipaka',
    spreadPctCol: 'Ikinyuranyo %',
    offersCol: 'Amahitamo',
    noVerifiedOffer: 'Nta hitamo ryemewe',
    scopePrefix: 'Urwego',
    activeListingsChartPrefix: 'Amahitamo Akora kuri Buri Gihugu',
    listingsWord: 'amahitamo',
    noOffersShort: 'Nta mahitamo',
    localCurrencyPrefix: 'Ifaranga ry’igihugu:',
    productsCol: 'Ibicuruzwa',
    verifiedTotalCol: 'Byemewe / Byose',
    avgPriceColPrefix: 'Igiciro Impuz.',
    medianPriceCol: 'Hagati',
    inStockPctCol: '% Ububiko',
    searchesCol: 'Ibishakishwa',
    rankCol: 'Umwanya',
    sellerCol: 'Umucuruzi',
    verifiedActiveCol: 'Byemewe / Bikora',
    cheapestWinsCol: 'Ibiciro Bito',
    avgVsMarketCol: 'Ugereranyije n’Isoko',
    clicksCol: 'Ibikanzweho',
    categoryCol: 'Icyiciro',
    activeListingsCol: 'Amahitamo Akora',
    verifiedShareCol: 'Ijanisha Ryemewe',
    windowSearchesCol: 'Ibishakishwa',
    shortageOffersCol: 'Ibibura',
    importAssumptionsBanner: 'Imibare y’ikiguzi cy’ibiva hanze ni ikigereranyo kirimo igiciro cy’inkomoko, ubwikorezi n’imisoro. Muyunguruzi y’abemewe gusa ikuramo ibiva hanze.',
    importProductCol: 'Igicuruzwa cyo Hanze',
    shippingCol: 'Ubwikorezi',
    estDutyVatCol: 'Imisoro & TVA',
    totalLandedCol: 'Igiteranyo Cyose',
    noImportOppFilter: 'Nta mahirwe y’ibiva hanze kuri iyi muyunguruzi.',
    noLocalMatch: 'Nta bihuye imbere',
    saveWord: 'Uzungutse',
    inLowOutCol: 'Birimo / Bike / Byashize',
    knownUnitsCol: 'Umubare Uzwi',
    shortageDriverCol: 'Impamvu y’Ibura',
    lastStockEventCol: 'Iheruka',
    noShortagesDetected: 'Nta bura ry’ibicuruzwa ryagaragaye kuri iyi muyunguruzi.',
    unknownWord: 'Ntibizwi',
    noChangeEvent: 'Nta mpinduka',
    chronologicalPriceBandPrefix: 'Urwego rw’Ibiciro mu Gihe',
    recordedAtCol: 'Byanditswe ku wa',
    sellerCountrySubCol: 'Umucuruzi / Igihugu',
    previousColPrefix: 'Cyabanje',
    observedColPrefix: 'Cyagaragaye',
    deltaCol: 'Ikinyuranyo',
    baselineWord: 'Ibanze',
  },
};

export function getViewsCopy(lang: StorefrontLanguage): ViewsCopy {
  return VIEWS_COPY[lang] ?? VIEWS_COPY.en;
}
