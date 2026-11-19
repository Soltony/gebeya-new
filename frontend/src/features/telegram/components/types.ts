/* Moved from gebeya/src/components/telegram/types.ts; imports adapted to AppCore. */
/** Response shapes of /api/tg/*. */
import type { ItemOffer } from '@/features/marketplace/lib/offers';
import type { TelegramOrderPayment } from '@/shared/gebeya/lib/payment-summary';

export type { TelegramOrderPayment };

export type CatalogItem = {
  id: string;
  name: string;
  /** Amharic name, null when not entered (shown instead of `name` in Amharic). */
  nameAm?: string | null;
  price: number;
  currency: string;
  discountedPrice: number | null;
  bestDiscount: { type: string; value: number; name: string } | null;
  image: string | null;
  merchant: { id: string; name: string };
  category: { id: string; name: string } | null;
  /** False for a tracked item with nothing available. */
  inStock: boolean;
};

/** The Telegram catalog only lists items that can be paid for directly (DIRECT_ONLY, BOTH). */
export type CatalogResponse = {
  items: CatalogItem[];
  categories: Array<{ id: string; name: string }>;
  merchants: Array<{ id: string; name: string }>;
};

export type ItemDetail = {
  id: string;
  name: string;
  description: string | null;
  /** Amharic text, null when not entered (shown instead of the English in Amharic). */
  nameAm?: string | null;
  descriptionAm?: string | null;
  price: number;
  currency: string;
  images: Array<{ large: string; thumb: string }>;
  merchant: { id: string; name: string };
  category: { id: string; name: string } | null;
  bestDiscount: { type: string; value: number; name: string } | null;
  /** Discounts covering the item and the conditions to meet for them. */
  offers?: ItemOffer[];
  optionGroups: Array<{
    id: string;
    name: string;
    values: Array<{ id: string; label: string; priceDelta: number }>;
  }>;
  requiresMerchantConfirmation: boolean;
  /** Tracked items: units available per combination key (option value ids sorted, '|'-joined). */
  stock: { available: Record<string, number> } | null;
  inStock: boolean;
  shareLink: string | null;
};

export type OrderQuote = {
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

export type CustomerOrder = {
  id: string;
  status: string;
  paymentType: string;
  totalAmount: number;
  currency: string;
  cancelReason: string | null;
  cancelledBy: string | null;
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
  payment: TelegramOrderPayment;
};
