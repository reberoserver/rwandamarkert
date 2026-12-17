export type StorefrontLanguage = 'en' | 'fr' | 'rw';

export interface StorefrontCopy {
  deliverTo: string;
  allAfrica: string;
  searchPlaceholder: string;
  allDepartments: string;
  helloSignIn: string;
  accountAndLists: string;
  ordersAndSaved: string;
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
  shopNow: string;
  seeAllDeals: string;
  resultsFor: string;
}

const COPY: Record<StorefrontLanguage, StorefrontCopy> = {
  en: {
    deliverTo: 'Deliver to',
    allAfrica: 'All Africa',
    searchPlaceholder: 'Search smartphones, laptops, solar inverters, Rwandan coffee...',
    allDepartments: 'All Departments',
    helloSignIn: 'Hello, sign in',
    accountAndLists: 'Account & Workspace',
    ordersAndSaved: 'Orders & Saved',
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
    shopNow: 'Shop now',
    seeAllDeals: 'See all offers',
    resultsFor: 'results',
  },
  fr: {
    deliverTo: 'Livrer à',
    allAfrica: 'Toute l’Afrique',
    searchPlaceholder: 'Rechercher téléphones, ordinateurs, onduleurs solaires, café...',
    allDepartments: 'Tous les rayons',
    helloSignIn: 'Bonjour, identifier',
    accountAndLists: 'Compte et espace',
    ordersAndSaved: 'Commandes & Favoris',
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
    shopNow: 'Découvrir',
    seeAllDeals: 'Voir les offres',
    resultsFor: 'résultats',
  },
  rw: {
    deliverTo: 'Kugeza i',
    allAfrica: 'Afurika Yose',
    searchPlaceholder: 'Shakisha telefone, mudasobwa, ingufu z’izuba, ikawa...',
    allDepartments: 'Ibyiciro Byose',
    helloSignIn: 'Muraho, injira',
    accountAndLists: 'Konti n’Umurimo',
    ordersAndSaved: 'Ibyatumijwe',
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
    shopNow: 'Reba ubu',
    seeAllDeals: 'Reba ibicuruzwa',
    resultsFor: 'byabonetse',
  },
};

export function getStorefrontCopy(lang: StorefrontLanguage): StorefrontCopy {
  return COPY[lang] ?? COPY.en;
}
