/** Response shapes of /api/store/* (the backend's storefront module). */
import type { ItemOffer } from '@/features/marketplace/lib/offers';
import type { PaymentOption, TelegramOrderPayment } from '@/shared/gebeya/lib/payment-summary';

export type Discount = { type: string; value: number; name: string };

export type CatalogItem = {
  id: string;
  name: string;
  /** Amharic name, null when not entered (useCatalog puts it in `name` in Amharic). */
  nameAm?: string | null;
  price: number;
  currency: string;
  discountedPrice: number | null;
  bestDiscount: Discount | null;
  /** May 404 for items without a photo; cards fall back to a placeholder. */
  image: string | null;
  merchant: { id: string; name: string };
  category: { id: string; name: string } | null;
  inStock: boolean;
  /** Options must be chosen on the item page before it can go in the cart. */
  hasOptions: boolean;
  createdAt: string;
};

export type Catalog = {
  items: CatalogItem[];
  categories: Array<{ id: string; name: string }>;
  /** Shops with something to sell here; `logo` is a photo URL, null without one. */
  merchants: Array<{ id: string; name: string; logo: string | null }>;
};

export type CatalogFilters = { search?: string; categoryId?: string; merchantId?: string };

export type OptionGroup = {
  id: string;
  name: string;
  values: Array<{ id: string; label: string; priceDelta: number }>;
};

export type ItemDetail = {
  id: string;
  name: string;
  description: string | null;
  /** Amharic text, null when not entered (useItem puts it in `name` / `description` in Amharic). */
  nameAm?: string | null;
  descriptionAm?: string | null;
  price: number;
  currency: string;
  images: Array<{ large: string; thumb: string }>;
  merchant: { id: string; name: string };
  category: { id: string; name: string } | null;
  bestDiscount: Discount | null;
  /** Discounts covering the item and the conditions to meet for them. */
  offers?: ItemOffer[];
  optionGroups: OptionGroup[];
  requiresMerchantConfirmation: boolean;
  /**
   * How "Buy now" can pay for it on the spot; empty when it can't (nothing
   * configured, or the shop can't receive payments). Missing from older backends.
   */
  paymentMethods?: PaymentOption[];
  /** Tracked items: units available per combination key (option value ids sorted, '|'-joined). */
  stock: { available: Record<string, number> } | null;
  inStock: boolean;
};

/** What is priced or ordered: one merchant's items. */
export type CartRequest = {
  items: Array<{
    itemId: string;
    quantity: number;
    optionSelections: Array<{ optionValueId: string }>;
  }>;
};

/** An order to place: the items, and an optional referral code and loyalty points. */
export type PlaceOrderRequest = CartRequest & {
  referralCode?: string;
  redeemPoints?: number;
  requestId?: string;
  /** "Buy now": paid right after it is placed (only for items the shop doesn't confirm first). */
  payNow?: boolean;
};

export type Quote = {
  merchant: { id: string; name: string };
  lines: Array<{
    itemId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    /** What makes up discountAmount, and who offers each. */
    discounts?: Array<{ ruleId: string; name: string; scope: 'BANK' | 'MERCHANT'; amount: number }>;
    lineTotal: number;
  }>;
  totalAmount: number;
  currency: string;
  requiresMerchantConfirmation: boolean;
};

export type OrderStatus =
  'PENDING_MERCHANT_CONFIRMATION' | 'ON_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export type OrderPayment = TelegramOrderPayment;

export type StoreOrder = {
  id: string;
  status: OrderStatus | string;
  paymentType: string;
  totalAmount: number;
  currency: string;
  cancelReason: string | null;
  cancelledBy: string | null;
  /** Paid when ordered ("Buy now"): its payment doesn't mean delivered; the shop marks that. */
  prepaid?: boolean;
  createdAt: string;
  updatedAt: string;
  merchant: {
    id: string;
    name: string;
    contactPersonName: string | null;
    contactPersonPhone: string | null;
  } | null;
  orderItems: Array<{
    id: string;
    quantity: number;
    unitPrice: number;
    /** After every discount, loyalty points included. */
    lineTotal: number;
    item: { id: string; name: string; nameAm?: string | null };
    variant: { name: string } | null;
    optionSelections: Array<{ optionValue: { label: string; group: { name: string } } }>;
    /** The line's merchant, bank and loyalty points discounts. */
    discounts?: Array<{ type: string; amount: number }>;
  }>;
  /** Loyalty points used on the order (null when none). */
  loyaltyPoints?: { points: number; amount: number } | null;
  /** Paid entirely with points: nothing to pay; the delivery is confirmed with a code. */
  pointsOnly?: boolean;
  payment: OrderPayment;
};

export type OtpSent = {
  phone: string;
  expiresInSeconds: number;
  resendInSeconds: number;
  /** Development SMS bypass only (backend ALLOW_SMS_BYPASS): the code, since no SMS went out. */
  devCode?: string;
};
