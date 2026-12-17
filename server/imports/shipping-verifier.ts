import type {
  CurrencyCode,
  EastAfricaImportCountry,
  InternationalShippingOption,
  RwandaShippingStatus,
} from '../../shared/types.ts';

export interface RwandaShippingEvaluationInput {
  destinationCountry?: EastAfricaImportCountry;
  shipsToDestination: boolean | null;
  shippingVerified: boolean;
  shippingCost: number | null;
  shippingCurrency?: CurrencyCode;
  freeShippingEligible?: boolean;
  freeShippingCondition?: string | null;
  freeShippingMinOrderUsd?: number | null;
  freeShippingMinQuantity?: number | null;
  quantity?: number;
  supplierPriceUsd?: number;
  carrierOrMethod?: string | null;
  deliveryRestrictions?: string | null;
  estimatedDeliveryMinDays?: number | null;
  estimatedDeliveryMaxDays?: number | null;
  variantAvailable?: boolean;
  lastVerifiedAt?: string;
}

export interface RwandaShippingEvaluationResult {
  status: RwandaShippingStatus;
  freeShippingEligible: boolean;
  shippingOption: InternationalShippingOption;
  reason: string;
}

/**
 * Strictly classifies shipping eligibility for Rwanda (and EA corridors).
 * Rules:
 * - Only returns FREE_TO_RWANDA when destination === 'RW', shipsToDestination === true,
 *   shippingVerified === true, shippingCost === 0, freeShippingEligible === true,
 *   and minimum quantity / order conditions are satisfied for the selected variant & quantity.
 * - SHIPPING_UNVERIFIED is NEVER treated or labeled as free shipping.
 */
export function evaluateRwandaShipping(input: RwandaShippingEvaluationInput): RwandaShippingEvaluationResult {
  const destinationCountry = input.destinationCountry ?? 'RW';
  const now = input.lastVerifiedAt ?? new Date().toISOString();
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1));
  const minQty = input.freeShippingMinQuantity ?? 1;
  const minOrderUsd = input.freeShippingMinOrderUsd ?? null;
  const supplierOrderUsd = Math.max(0, input.supplierPriceUsd ?? 0) * quantity;
  const shippingCurrency: CurrencyCode = input.shippingCurrency ?? 'USD';
  const carrierOrMethod = (input.carrierOrMethod ?? '').trim() || 'Supplier Standard Shipping';

  if (input.variantAvailable === false || input.shipsToDestination === false) {
    return {
      status: 'SHIPPING_UNAVAILABLE',
      freeShippingEligible: false,
      reason:
        input.deliveryRestrictions?.trim() ||
        `Supplier does not ship this product or selected variant to ${destinationCountry}.`,
      shippingOption: {
        destinationCountry,
        shipsToDestination: false,
        shippingVerified: input.shippingVerified,
        shippingCost: null,
        shippingCurrency,
        freeShippingEligible: false,
        freeShippingCondition: null,
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: 'SHIPPING_UNAVAILABLE',
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: 'Unavailable for destination',
        isFastDelivery: false,
        lastVerifiedAt: now,
      },
    };
  }

  if (!input.shippingVerified || input.shippingCost === null || !Number.isFinite(input.shippingCost) || input.shippingCost < 0) {
    return {
      status: 'SHIPPING_UNVERIFIED',
      freeShippingEligible: false,
      reason:
        'Shipping cost or destination eligibility for Rwanda has not been verified by the supplier. Never advertise as free shipping.',
      shippingOption: {
        destinationCountry,
        shipsToDestination: input.shipsToDestination ?? true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency,
        freeShippingEligible: false,
        freeShippingCondition: input.freeShippingCondition ?? null,
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
        estimatedDeliveryMinDays: input.estimatedDeliveryMinDays ?? null,
        estimatedDeliveryMaxDays: input.estimatedDeliveryMaxDays ?? null,
        carrierOrMethod: carrierOrMethod || 'Unverified shipping method',
        isFastDelivery: false,
        lastVerifiedAt: now,
      },
    };
  }

  const meetsMinQty = quantity >= minQty;
  const meetsMinOrder = minOrderUsd === null || minOrderUsd <= 0 || supplierOrderUsd >= minOrderUsd;
  const zeroFreight = Number(input.shippingCost) === 0;
  const freeDeclared = Boolean(input.freeShippingEligible);

  const deliveryMin = input.estimatedDeliveryMinDays ?? null;
  const deliveryMax = input.estimatedDeliveryMaxDays ?? null;
  const isFast = deliveryMax !== null && deliveryMax <= 12;

  if (destinationCountry === 'RW' && input.shipsToDestination === true && zeroFreight && freeDeclared && meetsMinQty && meetsMinOrder) {
    return {
      status: 'FREE_TO_RWANDA',
      freeShippingEligible: true,
      reason:
        input.freeShippingCondition?.trim() ||
        'Verified $0.00 shipping to Rwanda for selected variant and quantity.',
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: 0,
        shippingCurrency,
        freeShippingEligible: true,
        freeShippingCondition:
          input.freeShippingCondition?.trim() ||
          'Verified free shipping to Rwanda',
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: 'FREE_TO_RWANDA',
        estimatedDeliveryMinDays: deliveryMin,
        estimatedDeliveryMaxDays: deliveryMax,
        carrierOrMethod,
        isFastDelivery: isFast,
        lastVerifiedAt: now,
      },
    };
  }

  if (Number(input.shippingCost) > 0) {
    const thresholdNote =
      freeDeclared && (!meetsMinQty || !meetsMinOrder)
        ? `Free shipping requires${!meetsMinQty ? ` min qty ${minQty}` : ''}${!meetsMinOrder ? ` min order $${minOrderUsd}` : ''}; paid rate applies.`
        : 'Verified paid shipping to Rwanda.';

    return {
      status: 'PAID_SHIPPING',
      freeShippingEligible: false,
      reason: thresholdNote,
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: Number(input.shippingCost.toFixed(2)),
        shippingCurrency,
        freeShippingEligible: false,
        freeShippingCondition: input.freeShippingCondition ?? thresholdNote,
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: 'PAID_SHIPPING',
        estimatedDeliveryMinDays: deliveryMin,
        estimatedDeliveryMaxDays: deliveryMax,
        carrierOrMethod,
        isFastDelivery: isFast,
        lastVerifiedAt: now,
      },
    };
  }

  // Edge case: shippingCost === 0, but freeDeclared === false or condition unmet without known paid fallback rate
  return {
    status: 'SHIPPING_UNVERIFIED',
    freeShippingEligible: false,
    reason: !meetsMinQty
      ? `Free shipping requires minimum quantity ${minQty}; fallback freight cost unverified.`
      : !meetsMinOrder
        ? `Free shipping requires minimum order $${minOrderUsd} USD; fallback freight cost unverified.`
        : 'Zero-cost shipping is missing explicit supplier free-shipping verification for Rwanda.',
    shippingOption: {
      destinationCountry,
      shipsToDestination: true,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency,
      freeShippingEligible: false,
      freeShippingCondition: input.freeShippingCondition ?? null,
      freeShippingMinOrderUsd: minOrderUsd,
      freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
      deliveryRestrictions: input.deliveryRestrictions ?? null,
      rwandaShippingStatus: 'SHIPPING_UNVERIFIED',
      estimatedDeliveryMinDays: deliveryMin,
      estimatedDeliveryMaxDays: deliveryMax,
      carrierOrMethod,
      isFastDelivery: false,
      lastVerifiedAt: now,
    },
  };
}
