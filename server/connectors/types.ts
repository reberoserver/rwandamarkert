import type {
  ConnectorExtractionFormat,
  CountryCode,
  CurrencyCode,
  MarketplaceConnector,
  ProductCondition,
} from '../../shared/types.ts';

export interface NormalizedConnectorItem {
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
}

export interface ConnectorAdapter {
  readonly id: string;
  readonly label: string;
  readonly supportedFormats: readonly ConnectorExtractionFormat[];
  supports(format: ConnectorExtractionFormat, contentType: string): boolean;
  parse(connector: MarketplaceConnector, bodyText: string, contentType: string): NormalizedConnectorItem[];
}
