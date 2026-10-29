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
