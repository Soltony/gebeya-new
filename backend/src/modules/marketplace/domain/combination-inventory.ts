/**
 * Stock per attribute combination and location (CombinationInventoryLevel):
 * the checks a save has to pass before anything is written.
 *
 * A combination is identified by its option value ids, sorted and joined with
 * '|'. The key is always derived from the ids here, never taken from the
 * caller, so one combination cannot end up stored under two keys.
 */

export interface StockItem {
  merchantId: string;
  /** The item's active option values and the group each belongs to. */
  optionValues: ReadonlyArray<{ id: string; groupId: string }>;
}

export interface StockLocationRef {
  id: string;
  name: string;
  /** Null for a location set up by the bank rather than by a merchant. */
  merchantId: string | null;
}

export interface CombinationStockInput {
  locationId?: unknown;
  optionValueIds?: unknown;
  quantityAvailable?: unknown;
}

export interface CombinationStock {
  locationId: string;
  combinationKey: string;
  optionValueIds: string[];
  quantityAvailable: number;
}

export type CombinationStockPlan =
  | { ok: true; rows: CombinationStock[] }
  | { ok: false; error: string };

/** The quantity columns are 32-bit Int. */
const MAX_STOCK_QUANTITY = 2_147_483_647;

/** Identifies one stored row of an item's stock: a combination at a location. */
export function stockSlotOf(locationId: string, combinationKey: string): string {
  return `${locationId}#${combinationKey}`;
}

/** A whole quantity of 0 or more, or null. Blank counts as 0, the form's default. */
export function parseStockQuantity(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return 0;
  let n = NaN;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string') n = Number(value.trim());
  return Number.isInteger(n) && n >= 0 && n <= MAX_STOCK_QUANTITY ? n : null;
}

/** An item's stock can sit at its own merchant's locations or at a shared one. */
export function canHoldStockFor(item: Pick<StockItem, 'merchantId'>, location: StockLocationRef) {
  return location.merchantId === null || location.merchantId === item.merchantId;
}

/**
 * Checks the rows of a stock save and normalises them. Rows are numbered from
 * 1 in the messages, in the order sent, which is the order the form shows.
 */
export function planCombinationStock(
  item: StockItem,
  locations: ReadonlyArray<StockLocationRef>,
  inputs: ReadonlyArray<unknown>,
): CombinationStockPlan {
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const groupOfValue = new Map(item.optionValues.map((v) => [v.id, v.groupId]));
  const rowBySlot = new Map<string, number>();
  const rows: CombinationStock[] = [];
  const fail = (error: string): CombinationStockPlan => ({ ok: false, error });

  for (const [i, raw] of inputs.entries()) {
    const n = i + 1;
    const input = (raw ?? {}) as CombinationStockInput;

    const locationId = typeof input.locationId === 'string' ? input.locationId : '';
    if (!locationId) return fail(`Row ${n}: choose a stock location.`);
    const location = locationById.get(locationId);
    if (!location) return fail(`Row ${n}: the stock location no longer exists.`);
    if (!canHoldStockFor(item, location)) {
      return fail(`Row ${n}: ${location.name} belongs to another merchant.`);
    }

    const ids = Array.isArray(input.optionValueIds) ? input.optionValueIds : [];
    if (!ids.length || ids.some((id) => typeof id !== 'string')) {
      return fail(`Row ${n}: choose the attribute values this stock is for.`);
    }
    const optionValueIds = [...new Set(ids as string[])].sort();
    const groups = new Set<string>();
    for (const id of optionValueIds) {
      const groupId = groupOfValue.get(id);
      if (!groupId) return fail(`Row ${n}: an attribute value is not one of this item's values.`);
      if (groups.has(groupId)) return fail(`Row ${n}: pick only one value per attribute.`);
      groups.add(groupId);
    }

    const quantityAvailable = parseStockQuantity(input.quantityAvailable);
    if (quantityAvailable === null) {
      return fail(`Row ${n}: quantity must be a whole number of 0 or more.`);
    }

    const combinationKey = optionValueIds.join('|');
    const slot = stockSlotOf(locationId, combinationKey);
    const earlier = rowBySlot.get(slot);
    if (earlier !== undefined) {
      return fail(`Row ${n} has the same attribute values and location as row ${earlier}.`);
    }
    rowBySlot.set(slot, n);

    rows.push({ locationId, combinationKey, optionValueIds, quantityAvailable });
  }

  return { ok: true, rows };
}
