import type {
  DiscountTier,
  DiscountTierBasis,
} from '#modules/marketplace/domain/discount-rules.js';
import type { PaymentOption } from '#modules/telegram/domain/payment-summary.js';
import type { OtpChallenge } from '../domain/shopper-otp.js';

/** Pending one-time codes, one per phone number (expiring with the code). */
export interface ShopperOtpStore {
  find(phone: string): Promise<OtpChallenge | null>;
  save(phone: string, challenge: OtpChallenge): Promise<void>;
  delete(phone: string): Promise<void>;
  /** Counts one more code sent to the phone in the current hour; returns the count. */
  countSend(phone: string): Promise<number>;
  /** Counts one more guess at the challenge (atomic); returns the count. */
  countAttempt(phone: string, challengeId: string): Promise<number>;
}
export const SHOPPER_OTP_STORE = Symbol('ShopperOtpStore');

/** What the web shop sends to price or place: one merchant's items. */
export interface StorefrontCart {
  items: Array<{
    itemId: string;
    variantId?: string | null;
    quantity: number;
    optionSelections: Array<{ optionValueId: string }>;
  }>;
}

export interface CatalogFilters {
  search?: string;
  categoryId?: string;
  merchantId?: string;
}

export interface Discount {
  type: string;
  value: number;
  name: string;
}

/** A discount covering an item, with the conditions an order must meet for it. */
export interface DiscountOffer {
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
  /** Tiered discounts: what the ranges count, and the ranges with their values; null otherwise. */
  tierBasis: DiscountTierBasis | null;
  tiers: DiscountTier[] | null;
}

export interface StorefrontItemSummary {
  id: string;
  name: string;
  /** The Amharic name, shown instead in Amharic; null when the merchant entered none. */
  nameAm: string | null;
  price: number;
  currency: string;
  discountedPrice: number | null;
  bestDiscount: Discount | null;
  /** May 404 for items without a photo; the card falls back to a placeholder. */
  image: string | null;
  merchant: { id: string; name: string };
  category: { id: string; name: string } | null;
  /** False for a tracked item with nothing available. */
  inStock: boolean;
  /** The item has options to choose, so it is added to the cart from its page. */
  hasOptions: boolean;
  createdAt: string;
}

export interface StorefrontCatalogResult {
  items: StorefrontItemSummary[];
  categories: Array<{ id: string; name: string }>;
  /** Shops with something to sell here; `logo` is a photo URL, null without one. */
  merchants: Array<{ id: string; name: string; logo: string | null }>;
}

export interface StorefrontItemDetail {
  id: string;
  name: string;
  description: string | null;
  /** The Amharic name and description, shown instead in Amharic; null when not entered. */
  nameAm: string | null;
  descriptionAm: string | null;
  price: number;
  currency: string;
  images: Array<{ large: string; thumb: string }>;
  merchant: { id: string; name: string };
  category: { id: string; name: string } | null;
  bestDiscount: Discount | null;
  offers: DiscountOffer[];
  optionGroups: Array<{
    id: string;
    name: string;
    values: Array<{ id: string; label: string; priceDelta: number }>;
  }>;
  requiresMerchantConfirmation: boolean;
  /**
   * How "Buy now" can pay for it right away (NIB, YagoutPay); empty when it
   * can't: nothing configured, or the shop has no account to receive payments.
   */
  paymentMethods: PaymentOption[];
  /** Tracked items: units available per combination key (option value ids sorted, '|'-joined). */
  stock: { available: Record<string, number> } | null;
  inStock: boolean;
}

export interface StorefrontQuote {
  merchant: { id: string; name: string };
  lines: Array<{
    itemId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    /** What makes up discountAmount, and who offers each (type LOYALTY_POINTS: the customer's points). */
    discounts: Array<{
      ruleId: string;
      name: string;
      scope: 'BANK' | 'MERCHANT';
      type?: string;
      amount: number;
    }>;
    lineTotal: number;
  }>;
  /** After merchant and bank discounts. */
  totalBeforePoints?: number;
  /** What the loyalty points asked for take off (0 without). */
  pointsDiscount?: number;
  /** What is left to pay. */
  totalAmount: number;
  currency: string;
  requiresMerchantConfirmation: boolean;
  /** The signed-in customer's loyalty points for this cart (null when unknown). */
  points?: StorefrontQuotePoints | null;
}

export interface StorefrontQuotePoints {
  enabled: boolean;
  available: number;
  minPoints: number;
  maxPoints: number;
  maxDiscount: number;
  rate: { points: number; birr: number };
  rateText: string;
  applied: { points: number; discount: number } | null;
  error: string | null;
}

/** A referral code and loyalty points on an order (optional). */
export interface StorefrontCheckoutOptions {
  redeemPoints?: number | null;
  requestId?: string | null;
  referralCode?: string | null;
  /** "Buy now": the customer pays right after placing it (refused when the shop must confirm first). */
  payNow?: boolean | null;
}

export interface StorefrontOrderPayment {
  /** False when USSD push payments are not configured on the server. */
  enabled: boolean;
  /** False when the merchant has no NIB account on file to receive the payment. */
  merchantCanReceive: boolean;
  state: 'UNPAID' | 'AWAITING_PIN' | 'PROCESSING' | 'PAID';
  /** Whether the customer can send (or resend) a payment prompt now. */
  canPay: boolean;
  amount: number;
  /** Masked phone that receives the prompt. */
  phone: string;
  message: string | null;
  promptSentAt: string | null;
  cbsReference: string | null;
  paidAt: string | null;
  /** The page that takes the customer to YagoutPay, while they can still pay there. */
  checkoutUrl: string | null;
}

export interface StorefrontOrder {
  id: string;
  status: string;
  paymentType: string;
  totalAmount: number;
  currency: string;
  cancelReason: string | null;
  cancelledBy: string | null;
  /** Paid when ordered ("Buy now"): paid does not mean delivered; the shop marks it delivered. */
  prepaid: boolean;
  createdAt: Date;
  updatedAt: Date;
  merchant: {
    id: string;
    name: string;
    contactPersonName: string | null;
    contactPersonPhone: string | null;
  };
  orderItems: Array<{
    id: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    item: { id: string; name: string; nameAm: string | null };
    variant: { name: string } | null;
    optionSelections: Array<{ optionValue: { label: string; group: { name: string } } }>;
    discounts: Array<{ name: string; scope: string; type: string; value: number; amount: number }>;
  }>;
  /** Loyalty points used on the order (null when none). */
  loyaltyPoints: { points: number; amount: number } | null;
  /** Paid entirely with points: nothing to pay; the customer confirms the delivery with a code. */
  pointsOnly: boolean;
  payment: StorefrontOrderPayment;
}

export interface ClientDetails {
  ipAddress?: string;
  userAgent?: string;
}

/**
 * The web shop: the Telegram Mini App's catalogue and order rules (direct
 * orders, pay on delivery by NIB USSD push), for customers whose phone was
 * verified by a one-time code. Business failures are thrown as Gebeya errors
 * carrying the customer-facing message.
 */
export interface Storefront {
  catalog(filters: CatalogFilters): Promise<StorefrontCatalogResult>;
  /** Null when the item does not exist or is not sold in the web shop. */
  item(id: string): Promise<StorefrontItemDetail | null>;
  quote(cart: StorefrontCart): Promise<StorefrontQuote>;
  /** The signed-in customer's quote: their loyalty points, and the price with those asked for. */
  quoteForCustomer(
    phone: string,
    cart: StorefrontCart,
    redeemPoints?: number | null,
  ): Promise<StorefrontQuote>;
  listOrders(phone: string): Promise<StorefrontOrder[]>;
  placeOrder(
    phone: string,
    cart: StorefrontCart,
    options?: StorefrontCheckoutOptions,
  ): Promise<{ id: string; status: string; paymentType?: string; prepaid?: boolean }>;
  /** An order paid entirely with points: send its delivery code by SMS (devCode only when SMS is bypassed). */
  sendDeliveryCode(phone: string, orderId: string): Promise<{ devCode?: string }>;
  /** An order paid entirely with points: confirm the delivery with its code. */
  confirmDelivery(phone: string, orderId: string, code: string): Promise<StorefrontOrder | null>;
  order(phone: string, orderId: string): Promise<StorefrontOrder | null>;
  cancelOrder(phone: string, orderId: string, reason: string): Promise<void>;
  /** The order after asking the bank about unfinished prompts (in the background). */
  paymentStatus(phone: string, orderId: string): Promise<StorefrontOrder | null>;
  /**
   * Starts paying: `method` is "nib" (a USSD prompt to the customer's phone, the
   * default) or "yagout" (the order's payment.checkoutUrl takes them to YagoutPay).
   */
  pay(
    phone: string,
    orderId: string,
    client: ClientDetails,
    method?: string,
  ): Promise<StorefrontOrder | null>;
}
export const STOREFRONT = Symbol('Storefront');
