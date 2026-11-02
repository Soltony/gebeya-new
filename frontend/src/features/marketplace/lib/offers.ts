/**
 * Discounts an item page lists (the catalogue item's `offers`): every discount
 * covering the item, with the conditions an order must meet for it. The price
 * shown already includes those one unit qualifies for; quotes give the exact
 * price of a basket.
 */
export interface ItemOffer {
  id: string;
  name: string;
  /** Who offers it: the bank or the merchant. */
  scope: 'BANK' | 'MERCHANT';
  /** PERCENTAGE, FIXED (off each unit) or FIXED_ORDER (off the qualifying items together). */
  type: string;
  value: number;
  /** Units of qualifying items the order needs (1: none). */
  minQuantity: number;
  /** What the qualifying items must cost together, at regular prices. */
  minAmount: number | null;
  maxDiscountAmount: number | null;
}

/** Offers with a condition to meet; the others are already in the item's price. */
export function conditionalOffers(offers: readonly ItemOffer[] | null | undefined): ItemOffer[] {
  return (offers ?? []).filter((offer) => offer.minQuantity > 1 || offer.minAmount !== null);
}

/** "Buy 3 or more: 10% off", "Spend 5,000.00 ETB or more: 500.00 ETB off the order". */
export function offerText(offer: ItemOffer, money: (amount: number) => string): string {
  const cap = offer.maxDiscountAmount ? ` (up to ${money(offer.maxDiscountAmount)})` : '';
  const what =
    offer.type === 'PERCENTAGE'
      ? `${offer.value}% off${cap}`
      : offer.type === 'FIXED'
        ? `${money(offer.value)} off each${cap}`
        : `${money(offer.value)} off the order`;
  const when = [
    offer.minQuantity > 1 ? `Buy ${offer.minQuantity} or more` : null,
    offer.minAmount !== null ? `Spend ${money(offer.minAmount)} or more` : null,
  ]
    .filter(Boolean)
    .join(' and ');
  return when ? `${when}: ${what}` : what;
}
