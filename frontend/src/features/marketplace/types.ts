/** One row of stock: an item's attribute combination at a location (GET /api/inventory). */
export interface StockLevel {
  id: string;
  itemId: string;
  itemName: string;
  merchantId: string;
  merchantName: string;
  trackInventory: boolean;
  lowStockThreshold: number | null;
  locationId: string;
  locationName: string;
  locationStatus: string;
  /** The option value ids sorted and joined with '|'; '' for an item without attributes. */
  combinationKey: string;
  optionValueIds: string[];
  /** "Size: 36, Color: Red"; empty for an item without attributes. */
  label: string;
  /** The same, one entry per attribute in attribute order. */
  parts: Array<{ name: string; value: string }>;
  /** The combination no longer exists: an attribute value was removed or one was added. */
  outdated: boolean;
  quantityOnHand: number;
  /** Held for open orders. */
  reservedQuantity: number;
  available: number;
  /** At or below the item's low-stock alert. */
  low: boolean;
  updatedAt: string;
}

export type StockMovementType = 'ADJUST' | 'RESERVE' | 'RELEASE' | 'COMMIT' | 'REMOVE';

/** One change to stock (GET /api/inventory/movements). */
export interface StockMovement {
  id: string;
  itemId: string;
  itemName: string;
  merchantName: string;
  locationId: string;
  locationName: string;
  combinationKey: string;
  combinationLabel: string;
  type: StockMovementType;
  onHandChange: number;
  reservedChange: number;
  onHandAfter: number;
  reservedAfter: number;
  reason: string | null;
  orderId: string | null;
  actorName: string | null;
  createdAt: string;
}

/** An item's attribute as the stock grid needs it: saved values only. */
export interface StockAttribute {
  id: string;
  name: string;
  values: Array<{ id: string; label: string }>;
}

export interface StockLocationOption {
  id: string;
  name: string;
  status: string;
  merchantId: string | null;
}

/** POST /api/inventory: a stock count for one item. */
export interface StockCountRequest {
  itemId: string;
  reason: string;
  counts: Array<{ locationId: string; optionValueIds: string[]; quantityOnHand: number }>;
  remove: string[];
  lowStockThreshold?: number | null;
}

export interface StockFilters {
  itemId?: string;
  merchantId?: string;
  locationId?: string;
  lowOnly?: boolean;
}

/** Who owns, and funds, a discount. */
export type DiscountScope = 'BANK' | 'MERCHANT';

/** PERCENTAGE: % off each item. FIXED: an amount off each unit. FIXED_ORDER: an amount off the order. */
export type DiscountType = 'PERCENTAGE' | 'FIXED' | 'FIXED_ORDER';

/** What a tiered discount's ranges count: units of the qualifying items, or what they cost. */
export type DiscountTierBasis = 'QUANTITY' | 'AMOUNT';

/** One range of a tiered discount, both ends included (to null: no upper limit, last only). */
export interface DiscountTier {
  from: number;
  to: number | null;
  value: number;
}

/** Where a discount stands today; only ACTIVE ones are applied. */
export type DiscountState = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'INACTIVE';

/** One discount (GET /api/merchants/discount-rules). */
export interface DiscountRule {
  id: string;
  scope: DiscountScope;
  name: string;
  /** A DiscountType, or BUY_X_GET_Y on rules of the original application (never applied). */
  type: string;
  value: number;
  /** The owning merchant; null for the bank. */
  merchantId: string | null;
  /** Bank discounts: the merchants reached; null for every merchant. */
  merchantIds: string[] | null;
  /** Qualifying items: those listed or in a listed category; both null for every product. */
  categoryIds: string[] | null;
  itemIds: string[] | null;
  /** Units of qualifying items an order needs (1: no condition). */
  minQuantity: number;
  /** What the qualifying items must cost together, at regular prices. */
  minAmount: number | null;
  /** PERCENTAGE and FIXED: the most taken off one order. */
  maxDiscountAmount: number | null;
  /** Bank discounts: also applies on top of a merchant discount. */
  stackable: boolean;
  /**
   * Tiered discounts: what the ranges count and the ranges, each with its own
   * value (value and the minimum are the first tier's); null for one value.
   */
  tierBasis?: DiscountTierBasis | null;
  tiers?: DiscountTier[] | null;
  /** yyyy-MM-dd, inclusive; null for no limit. */
  startDate: string | null;
  endDate: string | null;
  /** ACTIVE or INACTIVE (paused). */
  status: string;
  merchant: { id: string; name: string } | null;
  state: DiscountState;
  /** False for Buy X get Y rules of the original application, which are never applied. */
  supported: boolean;
  /** Orders (not cancelled) it was applied to, and what it took off them. */
  usage: { orders: number; amount: number };
  /** A change waiting for approval: UPDATE or DELETE. */
  pendingChange: string | null;
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DiscountOptions {
  merchants: Array<{ id: string; name: string; status: string; manageable: boolean }>;
  categories: Array<{ id: string; name: string }>;
  items: Array<{ id: string; name: string; merchantId: string; categoryId: string; price: number }>;
}

export interface DiscountsData {
  rules: DiscountRule[];
  /** Discounted orders (not cancelled) and what discounts took off them; merchant users: theirs. */
  usage: { orders: number; amount: number };
  options: DiscountOptions;
  access: {
    /** Set for merchant users: their merchant. */
    merchantId: string | null;
    canCreateBank: boolean;
    canCreateMerchant: boolean;
  };
}

/** POST / PUT /api/merchants/discount-rules (PUT: id, and the owner never changes). */
export interface DiscountRequest {
  id?: string;
  /** Staff choose the owner: the bank, or a merchant (merchantId). */
  scope?: DiscountScope;
  merchantId?: string | null;
  name: string;
  type: DiscountType;
  value: number;
  merchantIds: string[] | null;
  categoryIds: string[] | null;
  itemIds: string[] | null;
  minQuantity: number;
  minAmount: number | null;
  maxDiscountAmount: number | null;
  stackable: boolean;
  /** Tiered discounts; both null for one value. */
  tierBasis: DiscountTierBasis | null;
  tiers: DiscountTier[] | null;
  startDate: string | null;
  endDate: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

/** A discount change of the signed-in user, pending or rejected (GET /api/merchants/pending-changes). */
export interface DiscountChange {
  id: string;
  entityType: string;
  entityId: string | null;
  changeType: 'CREATE' | 'UPDATE' | 'DELETE';
  payload: string;
  status: 'PENDING' | 'REJECTED';
  rejectionReason: string | null;
  createdAt: string;
}
