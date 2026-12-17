export type StorefrontLanguage = 'en' | 'fr' | 'rw';

export interface StorefrontCopy {
  // Header & Navigation
  deliverTo: string;
  allAfrica: string;
  searchPlaceholder: string;
  searchDepartmentAll: string;
  allDepartments: string;
  helloSignIn: string;
  helloPrefix: string;
  accountAndLists: string;
  ordersAndSaved: string;
  ordersWord: string;
  savedWord: string;
  cart: string;
  compare: string;
  todaysDeals: string;
  electronics: string;
  phonesAndComputers: string;
  fashion: string;
  homeAndKitchen: string;
  healthAndBeauty: string;
  automotive: string;
  toolsAndEquipment: string;
  internationalImports: string;
  comparePrices: string;
  marketIntelligence: string;
  sellOnMarketHub: string;
  shopIndexedDepartments: string;
  browseFullCatalog: string;
  retailAisles: string;
  eastAfricanDelivery: string;
  destinationAndPortals: string;
  vendorPortal: string;
  closeMenu: string;
  shopByDepartment: string;
  allProducts: string;
  programsAndIntel: string;
  portalsAndAccount: string;

  // Homepage Sections & Merchandising
  hero1Eyebrow: string;
  hero1Title: string;
  hero1Subtitle: string;
  hero1Cta: string;
  hero2Eyebrow: string;
  hero2Title: string;
  hero2Subtitle: string;
  hero2Cta: string;
  hero3Eyebrow: string;
  hero3Title: string;
  hero3Subtitle: string;
  hero3Cta: string;
  compareRegionalPrices: string;
  quadPhonesTitle: string;
  quadPhonesSub: string;
  quadPhonesCta: string;
  quadEnergyTitle: string;
  quadEnergySub: string;
  quadEnergyCta: string;
  quadDealsTitle: string;
  quadDealsSub: string;
  quadDealsCta: string;
  quadImportsTitle: string;
  quadImportsSub: string;
  quadImportsCta: string;
  todaysDealsSubtitle: string;
  seeAllDeals: string;
  popularInPrefix: string;
  popularSubtitle: string;
  viewFullCatalog: string;
  compareSellersTitle: string;
  compareSellersSubtitle: string;
  openSideBySide: string;
  intlImportsSubtitle: string;
  exploreIntlImports: string;
  trendingEATitle: string;
  trendingEASubtitle: string;
  openIntelDashboard: string;
  recommendedTitle: string;
  recommendedSubtitle: string;
  recommendedSignedInEmpty: string;
  recommendedGuestEmpty: string;
  signInForPicks: string;
  newArrivalsTitle: string;
  browseNewest: string;
  popularBrandsTitle: string;
  popularBrandsSubtitle: string;
  verifiedStoresTitle: string;
  verifiedStoresSubtitle: string;
  viewRegistry: string;
  shopStoreListings: string;
  storeDetails: string;

  // Product Cards & Source Types
  localSeller: string;
  regionalSeller: string;
  externalMarketplace: string;
  internationalImport: string;
  sponsoredListing: string;
  inStock: string;
  lowStock: string;
  outOfStock: string;
  checkAvailability: string;
  sellerLabel: string;
  sellerPriceLabel: string;
  offersLabel: string;
  avgLabel: string;
  verifiedFreeShipping: string;
  compareOffersBtn: string;
  viewProductBtn: string;
  deliversToPrefix: string;

  // Search & Filters
  filtersBtn: string;
  resultsLabel: string;
  resultsFor: string;
  sortByLabel: string;
  sortPopular: string;
  sortLowestPrice: string;
  sortHighestPrice: string;
  sortNewest: string;
  activeFiltersLabel: string;
  clearAllFilters: string;
  departmentHeading: string;
  countryDeliveryHeading: string;
  destinationCountryLabel: string;
  localSellersOnlyLabel: string;
  deliveryZoneLabel: string;
  anyDeliveryZone: string;
  dealsShippingHeading: string;
  brandHeading: string;
  allBrands: string;
  sellerHeading: string;
  allSellers: string;
  conditionAvailHeading: string;
  anyCondition: string;
  allStockStatuses: string;
  reviewsHeading: string;
  reviewsHonestyNote: string;
  noResultsTitle: string;
  noResultsSubtitle: string;
  previousPage: string;
  nextPage: string;

  // Product Details
  backToResults: string;
  aboutThisItem: string;
  technicalSpecs: string;
  lowestOffer: string;
  marketAverage: string;
  priceSpread: string;
  verifiedOffersLabel: string;
  noSyntheticReviews: string;
  addToCartBtn: string;
  visitSellerSiteBtn: string;
  localPurchaseBadge: string;
  externalPurchaseBadge: string;
  saveProductBtn: string;
  savedToFavoritesBtn: string;
  addToCompareBtn: string;
  inCompareShortlistBtn: string;
  priceDropAlertLabel: string;
  alertBtn: string;
  otherSellersTitle: string;

  // Footer
  backToTop: string;
  footerShopTitle: string;
  footerRegionalTitle: string;
  footerSellTitle: string;
  footerSettingsTitle: string;
  footerDisclaimer: string;
}

const COPY: Record<StorefrontLanguage, StorefrontCopy> = {
  en: {
    deliverTo: 'Deliver to',
    allAfrica: 'All Africa',
    searchPlaceholder: 'Search smartphones, laptops, solar inverters, Rwandan coffee...',
    searchDepartmentAll: 'All',
    allDepartments: 'All Departments',
    helloSignIn: 'Hello, sign in',
    helloPrefix: 'Hello,',
    accountAndLists: 'Account & Workspace',
    ordersAndSaved: 'Orders & Saved',
    ordersWord: 'orders',
    savedWord: 'saved',
    cart: 'Cart',
    compare: 'Compare',
    todaysDeals: "Today's Deals",
    electronics: 'Electronics',
    phonesAndComputers: 'Phones & Computers',
    fashion: 'Fashion',
    homeAndKitchen: 'Home & Kitchen',
    healthAndBeauty: 'Health & Beauty',
    automotive: 'Automotive',
    toolsAndEquipment: 'Tools & Equipment',
    internationalImports: 'International Imports',
    comparePrices: 'Compare Prices',
    marketIntelligence: 'Market Intelligence',
    sellOnMarketHub: 'Sell on MarketHub',
    shopIndexedDepartments: 'Shop Indexed Departments',
    browseFullCatalog: 'Browse Full Catalog',
    retailAisles: 'Retail Aisles & Categories',
    eastAfricanDelivery: 'East African Delivery & Comparison',
    destinationAndPortals: 'Destination & Portals',
    vendorPortal: 'Vendor Portal',
    closeMenu: 'Close Menu',
    shopByDepartment: 'Shop by Department',
    allProducts: 'All Products',
    programsAndIntel: 'Programs & Intelligence',
    portalsAndAccount: 'Portals & Account',

    hero1Eyebrow: 'Retail Marketplace',
    hero1Title: 'Compare Verified Local & Regional Prices in One Search',
    hero1Subtitle: 'Explore smartphones, laptops, solar backup hardware, and Rwandan origin goods priced transparently',
    hero1Cta: 'Shop All Deals',
    hero2Eyebrow: 'Smartphones, Laptops & Audio',
    hero2Title: 'Side-by-Side Offers From Verified East African Merchants',
    hero2Subtitle: 'Check real-time seller stock, original seller currencies, and estimated cross-border delivery fees before you buy.',
    hero2Cta: 'Browse Electronics',
    hero3Eyebrow: 'Solar, Home & International Imports',
    hero3Title: 'Cross-Border Imports With Transparent Duty & VAT Estimates',
    hero3Subtitle: 'Compare local Rwanda & East African stock directly against approved global suppliers with customs breakdowns.',
    hero3Cta: 'Explore Imports',
    compareRegionalPrices: 'Compare Regional Prices',
    quadPhonesTitle: 'Phones & Computing',
    quadPhonesSub: 'Smartphones, laptops & accessories',
    quadPhonesCta: 'Shop all electronics',
    quadEnergyTitle: 'Energy, Home & Rwanda Origin',
    quadEnergySub: 'Verified local & regional suppliers',
    quadEnergyCta: 'Explore local & import items',
    quadDealsTitle: "Today's Price Drops",
    quadDealsSub: 'Verified original vs. current price savings',
    quadDealsCta: 'See all deals',
    quadImportsTitle: 'International Imports',
    quadImportsSub: 'Duty, VAT & shipping estimated for',
    quadImportsCta: 'Open Imports Hub',
    todaysDealsSubtitle: 'Verified listings with documented price reductions',
    seeAllDeals: 'See all deals',
    popularInPrefix: 'Popular in',
    popularSubtitle: 'Ranked from genuine platform search & seller offer records',
    viewFullCatalog: 'View full catalog',
    compareSellersTitle: 'Compare Prices Across Sellers',
    compareSellersSubtitle: 'Same canonical SKU across local and cross-border merchants',
    openSideBySide: 'Open side-by-side comparison',
    intlImportsSubtitle: 'Approved global suppliers with estimated duty & VAT landed costs',
    exploreIntlImports: 'Explore International Imports',
    trendingEATitle: 'Trending in East Africa',
    trendingEASubtitle: 'Cross-border demand across RW, KE, UG, TZ, BI & CD',
    openIntelDashboard: 'Open Market Intelligence Dashboard',
    recommendedTitle: 'Recommended for You',
    recommendedSubtitle: 'Based on your saved items & recently viewed products',
    recommendedSignedInEmpty: 'View or save products as you shop to build personalized recommendations in your account.',
    recommendedGuestEmpty: 'Sign in or browse products to unlock personalized recommendations based on genuine viewing and saved activity.',
    signInForPicks: 'Sign in for personalized picks',
    newArrivalsTitle: 'New Arrivals',
    browseNewest: 'Browse newest indexed listings',
    popularBrandsTitle: 'Popular Brands',
    popularBrandsSubtitle: 'Select a brand to filter verified offers',
    verifiedStoresTitle: 'Verified Vendor Stores',
    verifiedStoresSubtitle: 'Trusted local & regional sellers',
    viewRegistry: 'View Store & Source Registry',
    shopStoreListings: 'Shop store listings',
    storeDetails: 'Store details',

    localSeller: 'Local Seller',
    regionalSeller: 'Regional Seller',
    externalMarketplace: 'External Marketplace',
    internationalImport: 'International Import',
    sponsoredListing: 'Sponsored',
    inStock: 'In stock',
    lowStock: 'Low stock',
    outOfStock: 'Out of stock',
    checkAvailability: 'Check availability',
    sellerLabel: 'Seller',
    sellerPriceLabel: 'Seller price',
    offersLabel: 'offers',
    avgLabel: 'Avg',
    verifiedFreeShipping: 'Verified Free Shipping',
    compareOffersBtn: 'Compare Offers',
    viewProductBtn: 'View Product',
    deliversToPrefix: 'Delivers to',

    filtersBtn: 'Filters',
    resultsLabel: 'results',
    resultsFor: 'for',
    sortByLabel: 'Sort by:',
    sortPopular: 'Most Popular',
    sortLowestPrice: 'Price: Low to High',
    sortHighestPrice: 'Price: High to Low',
    sortNewest: 'Newest Arrivals',
    activeFiltersLabel: 'Active filters:',
    clearAllFilters: 'Clear All Filters',
    departmentHeading: 'Department',
    countryDeliveryHeading: 'Country & Delivery',
    destinationCountryLabel: 'Destination Country',
    localSellersOnlyLabel: 'Local sellers only',
    deliveryZoneLabel: 'Delivery Zone / City',
    anyDeliveryZone: 'Any Delivery Zone',
    dealsShippingHeading: 'Deals & Shipping',
    brandHeading: 'Brand',
    allBrands: 'All Brands',
    sellerHeading: 'Seller',
    allSellers: 'All Verified & Indexed Sellers',
    conditionAvailHeading: 'Condition & Availability',
    anyCondition: 'Any Condition',
    allStockStatuses: 'All Stock Statuses',
    reviewsHeading: 'Customer Reviews',
    reviewsHonestyNote: 'Ratings are shown strictly when genuine review data is recorded.',
    noResultsTitle: 'No matching products found',
    noResultsSubtitle: 'Rwanda MarketHub strictly indexes real merchant and authorized feed records—no placeholder items are invented for empty categories.',
    previousPage: 'Previous',
    nextPage: 'Next',

    backToResults: 'Back to results',
    aboutThisItem: 'About this item',
    technicalSpecs: 'Technical Specifications',
    lowestOffer: 'Lowest Offer',
    marketAverage: 'Market Average',
    priceSpread: 'Price Spread',
    verifiedOffersLabel: 'Verified Source Offers',
    noSyntheticReviews: 'No synthetic customer reviews displayed',
    addToCartBtn: 'Add to Cart',
    visitSellerSiteBtn: 'Visit Seller Site',
    localPurchaseBadge: 'Local Platform Checkout',
    externalPurchaseBadge: 'External Partner Purchase',
    saveProductBtn: 'Save Product',
    savedToFavoritesBtn: 'Saved to Favorites',
    addToCompareBtn: 'Add to Compare',
    inCompareShortlistBtn: 'In Compare Shortlist',
    priceDropAlertLabel: 'Price Drop Alert',
    alertBtn: 'Alert',
    otherSellersTitle: 'Other Sellers Offering This Product',

    backToTop: 'Back to top',
    footerShopTitle: 'Shop Rwanda MarketHub',
    footerRegionalTitle: 'Regional & Cross-Border',
    footerSellTitle: 'Sell & Partner',
    footerSettingsTitle: 'Active Market Settings',
    footerDisclaimer: 'Prices, discounts, stock availability, and ratings are calculated strictly from genuine indexed merchant and supplier records.',
  },
  fr: {
    deliverTo: 'Livrer à',
    allAfrica: 'Toute l’Afrique',
    searchPlaceholder: 'Rechercher téléphones, ordinateurs, onduleurs solaires, café rwandais...',
    searchDepartmentAll: 'Tous',
    allDepartments: 'Tous les rayons',
    helloSignIn: 'Bonjour, identifier',
    helloPrefix: 'Bonjour,',
    accountAndLists: 'Compte et espace',
    ordersAndSaved: 'Commandes & Favoris',
    ordersWord: 'commandes',
    savedWord: 'enregistrés',
    cart: 'Panier',
    compare: 'Comparer',
    todaysDeals: 'Offres du jour',
    electronics: 'Électronique',
    phonesAndComputers: 'Téléphones & PC',
    fashion: 'Mode',
    homeAndKitchen: 'Maison & Cuisine',
    healthAndBeauty: 'Santé & Beauté',
    automotive: 'Automobile',
    toolsAndEquipment: 'Outils & Équipement',
    internationalImports: 'Importations Int.',
    comparePrices: 'Comparer les prix',
    marketIntelligence: 'Veille Marché',
    sellOnMarketHub: 'Vendre sur MarketHub',
    shopIndexedDepartments: 'Rayons indexés',
    browseFullCatalog: 'Parcourir tout le catalogue',
    retailAisles: 'Rayons & Catégories',
    eastAfricanDelivery: 'Livraison & Comparaison EAC',
    destinationAndPortals: 'Destination & Portails',
    vendorPortal: 'Portail Vendeur',
    closeMenu: 'Fermer le menu',
    shopByDepartment: 'Parcourir par rayon',
    allProducts: 'Tous les produits',
    programsAndIntel: 'Programmes & Veille',
    portalsAndAccount: 'Portails & Compte',

    hero1Eyebrow: 'Place de marché régionale',
    hero1Title: 'Comparez les prix locaux et régionaux vérifiés en une recherche',
    hero1Subtitle: 'Découvrez téléphones, ordinateurs portables, matériel solaire et produits rwandais affichés en toute transparence',
    hero1Cta: 'Voir toutes les offres',
    hero2Eyebrow: 'Smartphones, PC & Audio',
    hero2Title: 'Offres côte à côte de marchands est-africains vérifiés',
    hero2Subtitle: 'Vérifiez le stock réel, les devises d’origine et les frais de livraison transfrontaliers avant d’acheter.',
    hero2Cta: 'Explorer l’électronique',
    hero3Eyebrow: 'Solaire, Maison & Importations',
    hero3Title: 'Importations internationales avec estimation claire des droits & TVA',
    hero3Subtitle: 'Comparez les stocks locaux du Rwanda et d’Afrique de l’Est face aux fournisseurs internationaux agréés.',
    hero3Cta: 'Explorer les importations',
    compareRegionalPrices: 'Comparer les prix régionaux',
    quadPhonesTitle: 'Téléphones & Informatique',
    quadPhonesSub: 'Smartphones, PC et accessoires',
    quadPhonesCta: 'Voir toute l’électronique',
    quadEnergyTitle: 'Énergie, Maison & Origine Rwanda',
    quadEnergySub: 'Fournisseurs locaux et régionaux vérifiés',
    quadEnergyCta: 'Explorer les articles locaux et importés',
    quadDealsTitle: 'Baisses de prix du jour',
    quadDealsSub: 'Économies vérifiées entre prix initial et actuel',
    quadDealsCta: 'Voir toutes les offres',
    quadImportsTitle: 'Importations Internationales',
    quadImportsSub: 'Droits, TVA et livraison estimés pour',
    quadImportsCta: 'Ouvrir les importations',
    todaysDealsSubtitle: 'Annonces vérifiées avec baisse de prix documentée',
    seeAllDeals: 'Voir les offres',
    popularInPrefix: 'Populaire à / au',
    popularSubtitle: 'Classé selon les recherches réelles et les offres marchands',
    viewFullCatalog: 'Voir tout le catalogue',
    compareSellersTitle: 'Comparer les prix entre vendeurs',
    compareSellersSubtitle: 'Même référence produit chez des marchands locaux et transfrontaliers',
    openSideBySide: 'Comparaison côte à côte',
    intlImportsSubtitle: 'Fournisseurs mondiaux agréés avec estimation des frais de douane',
    exploreIntlImports: 'Explorer les importations',
    trendingEATitle: 'Tendances en Afrique de l’Est',
    trendingEASubtitle: 'Demande transfrontalière RW, KE, UG, TZ, BI & CD',
    openIntelDashboard: 'Tableau de veille marché',
    recommendedTitle: 'Recommandé pour vous',
    recommendedSubtitle: 'Selon vos favoris et produits consultés récemment',
    recommendedSignedInEmpty: 'Consultez ou enregistrez des produits pour obtenir des recommandations personnalisées.',
    recommendedGuestEmpty: 'Connectez-vous ou parcourez le catalogue pour débloquer des recommandations basées sur votre activité.',
    signInForPicks: 'Se connecter pour voir vos choix',
    newArrivalsTitle: 'Nouveautés',
    browseNewest: 'Voir les nouveautés indexées',
    popularBrandsTitle: 'Marques populaires',
    popularBrandsSubtitle: 'Sélectionnez une marque pour filtrer les offres vérifiées',
    verifiedStoresTitle: 'Boutiques vendeurs vérifiées',
    verifiedStoresSubtitle: 'Marchands locaux et régionaux de confiance',
    viewRegistry: 'Registre des boutiques & sources',
    shopStoreListings: 'Voir les offres de la boutique',
    storeDetails: 'Détails boutique',

    localSeller: 'Vendeur local',
    regionalSeller: 'Vendeur régional',
    externalMarketplace: 'Place de marché externe',
    internationalImport: 'Import international',
    sponsoredListing: 'Sponsorisé',
    inStock: 'En stock',
    lowStock: 'Stock faible',
    outOfStock: 'Rupture de stock',
    checkAvailability: 'Vérifier disponibilité',
    sellerLabel: 'Vendeur',
    sellerPriceLabel: 'Prix vendeur',
    offersLabel: 'offres',
    avgLabel: 'Moy.',
    verifiedFreeShipping: 'Livraison gratuite vérifiée',
    compareOffersBtn: 'Comparer les offres',
    viewProductBtn: 'Voir le produit',
    deliversToPrefix: 'Livré à',

    filtersBtn: 'Filtres',
    resultsLabel: 'résultats',
    resultsFor: 'pour',
    sortByLabel: 'Trier par :',
    sortPopular: 'Les plus populaires',
    sortLowestPrice: 'Prix : croissant',
    sortHighestPrice: 'Prix : décroissant',
    sortNewest: 'Nouveautés',
    activeFiltersLabel: 'Filtres actifs :',
    clearAllFilters: 'Effacer tous les filtres',
    departmentHeading: 'Rayon',
    countryDeliveryHeading: 'Pays & Livraison',
    destinationCountryLabel: 'Pays de destination',
    localSellersOnlyLabel: 'Vendeurs locaux uniquement',
    deliveryZoneLabel: 'Zone / Ville de livraison',
    anyDeliveryZone: 'Toute zone de livraison',
    dealsShippingHeading: 'Offres & Livraison',
    brandHeading: 'Marque',
    allBrands: 'Toutes les marques',
    sellerHeading: 'Vendeur',
    allSellers: 'Tous les vendeurs vérifiés',
    conditionAvailHeading: 'État & Disponibilité',
    anyCondition: 'Tout état',
    allStockStatuses: 'Tous les stocks',
    reviewsHeading: 'Avis clients',
    reviewsHonestyNote: 'Les notes ne s’affichent que lorsque de véritables avis sont enregistrés.',
    noResultsTitle: 'Aucun produit correspondant',
    noResultsSubtitle: 'Rwanda MarketHub n’indexe que des offres réelles de marchands et flux autorisés.',
    previousPage: 'Précédent',
    nextPage: 'Suivant',

    backToResults: 'Retour aux résultats',
    aboutThisItem: 'À propos de cet article',
    technicalSpecs: 'Spécifications techniques',
    lowestOffer: 'Meilleure offre',
    marketAverage: 'Prix moyen',
    priceSpread: 'Écart de prix',
    verifiedOffersLabel: 'Offres sources vérifiées',
    noSyntheticReviews: 'Aucun avis client fictif affiché',
    addToCartBtn: 'Ajouter au panier',
    visitSellerSiteBtn: 'Visiter le site vendeur',
    localPurchaseBadge: 'Achat local sur la plateforme',
    externalPurchaseBadge: 'Achat partenaire externe',
    saveProductBtn: 'Enregistrer',
    savedToFavoritesBtn: 'Dans vos favoris',
    addToCompareBtn: 'Ajouter au comparateur',
    inCompareShortlistBtn: 'Dans le comparateur',
    priceDropAlertLabel: 'Alerte baisse de prix',
    alertBtn: 'Alerte',
    otherSellersTitle: 'Autres vendeurs proposant cet article',

    backToTop: 'Haut de page',
    footerShopTitle: 'Acheter sur MarketHub',
    footerRegionalTitle: 'Régional & Transfrontalier',
    footerSellTitle: 'Vendre & Partenaires',
    footerSettingsTitle: 'Paramètres du marché',
    footerDisclaimer: 'Les prix, remises, stocks et notes sont calculés uniquement à partir d’enregistrements réels vérifiés.',
  },
  rw: {
    deliverTo: 'Kugeza i',
    allAfrica: 'Afurika Yose',
    searchPlaceholder: 'Shakisha telefone, mudasobwa, ingufu z’izuba, ikawa y’u Rwanda...',
    searchDepartmentAll: 'Byose',
    allDepartments: 'Ibyiciro Byose',
    helloSignIn: 'Muraho, injira',
    helloPrefix: 'Muraho,',
    accountAndLists: 'Konti n’Umurimo',
    ordersAndSaved: 'Ibyatumijwe',
    ordersWord: 'ibyo watumije',
    savedWord: 'ibyabitswe',
    cart: 'Agasanduku',
    compare: 'Gereranya',
    todaysDeals: 'Ibiciro by’umunsi',
    electronics: 'Ikoranabuhanga',
    phonesAndComputers: 'Telefone & PC',
    fashion: 'Imyambaro',
    homeAndKitchen: 'Ibyo mu rugo',
    healthAndBeauty: 'Ubuzima n’Ubwiza',
    automotive: 'Ibinyabiziga',
    toolsAndEquipment: 'Ibikoresho',
    internationalImports: 'Ibiva hanze',
    comparePrices: 'Gereranya Ibiciro',
    marketIntelligence: 'Isoko n’Amakuru',
    sellOnMarketHub: 'Curuza kuri MarketHub',
    shopIndexedDepartments: 'Ibyiciro by’Ibicuruzwa',
    browseFullCatalog: 'Reba ibicuruzwa byose',
    retailAisles: 'Ibyiciro by’Ubucuruzi',
    eastAfricanDelivery: 'Kugeza ibicuruzwa & Kugereranya',
    destinationAndPortals: 'Icyerekezo & Imiryango',
    vendorPortal: 'Urubuga rw’Abacuruzi',
    closeMenu: 'Funga urutonde',
    shopByDepartment: 'Haha ukurikije ibyiciro',
    allProducts: 'Ibicuruzwa byose',
    programsAndIntel: 'Gahunda & Amakuru y’Isoko',
    portalsAndAccount: 'Konti & Imiryango',

    hero1Eyebrow: 'Isoko ry’Ubucuruzi',
    hero1Title: 'Gereranya Ibiciro by’Abacuruzi Bizewe mu Ishakisha Rimwe',
    hero1Subtitle: 'Reba telefone, mudasobwa, ibikoresho by’izuba n’ibikomoka mu Rwanda mu gaciro kabonerwa',
    hero1Cta: 'Reba Ibiciro Byagabanutse',
    hero2Eyebrow: 'Telefone, Mudasobwa & Amajwi',
    hero2Title: 'Ibiciro bitandukanye by’abacuruzi bo muri Afurika y’Iburasirazuba',
    hero2Subtitle: 'Genza neza ububiko buriho, ifaranga ry’umucuruzi n’ikiguzi cyo kugeza ibicuruzwa mbere yo kugura.',
    hero2Cta: 'Reba Ikoranabuhanga',
    hero3Eyebrow: 'Ingufu z’Izuba, Inzu & Ibiva Hanze',
    hero3Title: 'Ibiva mu mahanga bifite imibare isobanutse y’imisoro na TVA',
    hero3Subtitle: 'Gereranya ibiri mu Rwanda no mu karere n’ibicuruzwa byo ku rwego mpuzamahanga byemewe.',
    hero3Cta: 'Reba Ibiva Hanze',
    compareRegionalPrices: 'Gereranya Ibiciro mu Karere',
    quadPhonesTitle: 'Telefone & Mudasobwa',
    quadPhonesSub: 'Telefone, mudasobwa n’ibijyana na byo',
    quadPhonesCta: 'Reba ikoranabuhanga ryose',
    quadEnergyTitle: 'Ingufu, Inzu & Ibikomoka mu Rwanda',
    quadEnergySub: 'Abacuruzi bo mu gihugu no mu karere bizewe',
    quadEnergyCta: 'Reba ibyo mu gihugu n’ibiva hanze',
    quadDealsTitle: 'Ibiciro Byagabanutse Uyu Munsi',
    quadDealsSub: 'Ikinyuranyo kigenzuwe hagati y’igiciro cya mbere n’icy’ubu',
    quadDealsCta: 'Reba ibyagabanutse byose',
    quadImportsTitle: 'Ibiva mu Mahanga',
    quadImportsSub: 'Imisoro, TVA n’ubwikorezi bibarirwa',
    quadImportsCta: 'Fungura Ibiva Hanze',
    todaysDealsSubtitle: 'Ibicuruzwa bifite igabanuka ry’igiciro ryemejwe',
    seeAllDeals: 'Reba byose',
    popularInPrefix: 'Ibikunzwe muri',
    popularSubtitle: 'Bishyizwe ku murongo hashingiwe ku byashakishijwe n’ibicuruzwa biri ku isoko',
    viewFullCatalog: 'Reba urutonde rwose',
    compareSellersTitle: 'Gereranya Ibiciro ku Bacuruzi',
    compareSellersSubtitle: 'Igicuruzwa kimwe ku bacuruzi bo mu gihugu no hanze yacyo',
    openSideBySide: 'Gereranya mu buryo burambuye',
    intlImportsSubtitle: 'Abagemura mpuzamahanga bemewe n’ikiguzi cyose kigeza mu gihugu',
    exploreIntlImports: 'Reba Ibiva Hanze',
    trendingEATitle: 'Ibigezweho muri Afurika y’Iburasirazuba',
    trendingEASubtitle: 'Ibicuruzwa bishakishwa cyane muri RW, KE, UG, TZ, BI & CD',
    openIntelDashboard: 'Fungura Amakuru y’Isoko',
    recommendedTitle: 'Ibigenewe Wowe',
    recommendedSubtitle: 'Bishingiye ku byo warebye n’ibyo wabikijwe',
    recommendedSignedInEmpty: 'Reba cyangwa ubike ibicuruzwa kugira ngo ubone ibyifuzo bihuye n’ibyo ukunda.',
    recommendedGuestEmpty: 'Injira muri konti cyangwa urebe ibicuruzwa kugira ngo uhabwe ibyifuzo byihariye.',
    signInForPicks: 'Injira ubone ibikugenewe',
    newArrivalsTitle: 'Ibishya ku Isoko',
    browseNewest: 'Reba ibicuruzwa bishya',
    popularBrandsTitle: 'Inganda Zikunzwe',
    popularBrandsSubtitle: 'Hitamo uruganda kugira ngo urebe ibicuruzwa byarwo',
    verifiedStoresTitle: 'Amaduka Yemewe',
    verifiedStoresSubtitle: 'Abacuruzi bo mu gihugu no mu karere bizewe',
    viewRegistry: 'Reba Urutonde rw’Amaduka',
    shopStoreListings: 'Reba ibicuruzwa by’iduka',
    storeDetails: 'Amakuru y’iduka',

    localSeller: 'Umucuruzi w’Imbere',
    regionalSeller: 'Umucuruzi wo mu Karere',
    externalMarketplace: 'Isoko ryo Hanze',
    internationalImport: 'Igicuruzwa cyo Hanze',
    sponsoredListing: 'Byamamazwa',
    inStock: 'Biri mu bubiko',
    lowStock: 'Bisigaye bike',
    outOfStock: 'Byashize mu bubiko',
    checkAvailability: 'Reba ko biboneka',
    sellerLabel: 'Umucuruzi',
    sellerPriceLabel: 'Igiciro cy’umucuruzi',
    offersLabel: 'amahitamo',
    avgLabel: 'Impuzandengo',
    verifiedFreeShipping: 'Kugeza ku buntu byemejwe',
    compareOffersBtn: 'Gereranya Ibiciro',
    viewProductBtn: 'Reba Igicuruzwa',
    deliversToPrefix: 'Kigezwa i',

    filtersBtn: 'Muyunguruzi',
    resultsLabel: 'byabonetse',
    resultsFor: 'kuri',
    sortByLabel: 'Tondeka ukurikije:',
    sortPopular: 'Ibikunzwe Cyane',
    sortLowestPrice: 'Igiciro: Gito kujya hejuru',
    sortHighestPrice: 'Igiciro: Kinini kujya hasi',
    sortNewest: 'Ibishya Byinjiye',
    activeFiltersLabel: 'Ibyatoranyijwe:',
    clearAllFilters: 'Kuraho Byose',
    departmentHeading: 'Icyiciro',
    countryDeliveryHeading: 'Igihugu & Kugeza',
    destinationCountryLabel: 'Igihugu byoherezwamo',
    localSellersOnlyLabel: 'Abacuruzi b’imbere gusa',
    deliveryZoneLabel: 'Agace / Umujyi wo kugezamo',
    anyDeliveryZone: 'Agace ako ari ko kose',
    dealsShippingHeading: 'Ibiciro & Ubwikorezi',
    brandHeading: 'Uruganda',
    allBrands: 'Inganda Zose',
    sellerHeading: 'Umucuruzi',
    allSellers: 'Abacuruzi Bose Bemewe',
    conditionAvailHeading: 'Imiterere & Ububiko',
    anyCondition: 'Imiterere yose',
    allStockStatuses: 'Ububiko bwose',
    reviewsHeading: 'Ibitekerezo by’Abaguzi',
    reviewsHonestyNote: 'Amanota agaragara gusa iyo habonetse ibitekerezo nyabyo by’abaguzi.',
    noResultsTitle: 'Nta bicuruzwa bihuye n’ibyo wasabye',
    noResultsSubtitle: 'Rwanda MarketHub yerekana ibicuruzwa nyabyo gusa by’abacuruzi bemewe.',
    previousPage: 'Ibibanziriza',
    nextPage: 'Ibikurikira',

    backToResults: 'Subira ku byabonetse',
    aboutThisItem: 'Ibijyanye n’iki gicuruzwa',
    technicalSpecs: 'Imiterere ya Tekiniki',
    lowestOffer: 'Igiciro Gito Cyane',
    marketAverage: 'Impuzandengo y’Isoko',
    priceSpread: 'Ikinyuranyo cy’Ibiciro',
    verifiedOffersLabel: 'Amahitamo Yemewe',
    noSyntheticReviews: 'Nta bitekerezo byahimbwe byerekanwa',
    addToCartBtn: 'Shyira mu Gasanduku',
    visitSellerSiteBtn: 'Sura Urubuga rw’Umucuruzi',
    localPurchaseBadge: 'Kugura Imbere kuri Platform',
    externalPurchaseBadge: 'Kugura ku Mucuruzi wo Hanze',
    saveProductBtn: 'Bika Igicuruzwa',
    savedToFavoritesBtn: 'Cyabitswe mu Byo Ukunda',
    addToCompareBtn: 'Ongeraho Kugereranya',
    inCompareShortlistBtn: 'Kirimo Kugereranywa',
    priceDropAlertLabel: 'Menyeshwa Igiciro Kigabanutse',
    alertBtn: 'Menyesha',
    otherSellersTitle: 'Abandi Bacuruzi Bagurisha Iki Gicuruzwa',

    backToTop: 'Subira hejuru',
    footerShopTitle: 'Haha kuri Rwanda MarketHub',
    footerRegionalTitle: 'Akarere & Ibiva Hanze',
    footerSellTitle: 'Curuza & Ubufatanye',
    footerSettingsTitle: 'Igenamiterere ry’Isoko',
    footerDisclaimer: 'Ibiciro, igabanuka, ububiko n’amanota bibarwa gusa hashingiwe ku makuru nyayo yemewe y’abacuruzi.',
  },
};

export function getStorefrontCopy(lang: StorefrontLanguage): StorefrontCopy {
  return COPY[lang] ?? COPY.en;
}
