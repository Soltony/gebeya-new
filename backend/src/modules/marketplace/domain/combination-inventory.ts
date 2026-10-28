/**
 * Stock per attribute combination and location (CombinationInventoryLevel):
 * which combinations an item has, the checks a stock count must pass, and how
 * an order line's quantity is taken from the locations that hold it.
 *
 * A combination is one value of every attribute that has values, identified by
 * the value ids sorted and joined with '|'. An item without attributes has one
 * combination, the empty key. Keys are always derived from ids here, never
 * taken from a caller, so one combination cannot be stored under two keys.
 */

export interface StockGroup {
  id: string;
  name: string;
  /** The attribute's active values, in display order. */
  values: ReadonlyArray<{ id: string; label: string }>;
}

export interface StockItem {
  merchantId: string;
  /** The item's active attributes, in display order. */
  groups: ReadonlyArray<StockGroup>;
}

export interface StockLocationRef {
  id: string;
  name: string;
  /** Null for a location set up by the bank rather than by a merchant. */
  merchantId: string | null;
}

export interface Combination {
  key: string;
  /** Sorted, as stored. */
  optionValueIds: string[];
  /** "Size: 36, Color: Red", in attribute order; empty without attributes. */
  label: string;
}

/** The quantity columns are 32-bit Int. */
const MAX_STOCK_QUANTITY = 2_147_483_647;

/** Past this many combinations an item's stock is not offered as a grid. */
export const MAX_COMBINATIONS = 500;

export function combinationKeyOf(optionValueIds: readonly string[]): string {
  return [...new Set(optionValueIds)].sort().join('|');
}

/** Identifies one stored row of an item's stock: a combination at a location. */
export function stockSlotOf(locationId: string, combinationKey: string): string {
  return `${locationId}#${combinationKey}`;
}

/** A whole quantity of 0 or more, or null. Blank counts as 0. */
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

export function availableOf(level: { quantityOnHand: number; reservedQuantity: number }) {
  return Math.max(0, level.quantityOnHand - level.reservedQuantity);
}

/** True when available stock has just fallen to the threshold or below. */
export function crossedLowStock(
  threshold: number | null | undefined,
  before: number,
  after: number,
) {
  return threshold !== null && threshold !== undefined && after <= threshold && before > threshold;
}

/** Attributes without values cannot be chosen, so they take no part in combinations. */
function choosable(groups: ReadonlyArray<StockGroup>) {
  return groups.filter((g) => g.values.length > 0);
}

function toCombination(picks: Array<{ group: StockGroup; value: { id: string; label: string } }>) {
  const ids = picks.map((p) => p.value.id);
  return {
    key: combinationKeyOf(ids),
    optionValueIds: [...ids].sort(),
    label: picks.map((p) => `${p.group.name}: ${p.value.label}`).join(', '),
  };
}

/** Every combination of the attributes, in display order; null past MAX_COMBINATIONS. */
export function listCombinations(groups: ReadonlyArray<StockGroup>): Combination[] | null {
  const used = choosable(groups);
  if (used.reduce((n, g) => n * g.values.length, 1) > MAX_COMBINATIONS) return null;
  let picks: Array<Array<{ group: StockGroup; value: { id: string; label: string } }>> = [[]];
  for (const group of used) {
    picks = picks.flatMap((p) => group.values.map((value) => [...p, { group, value }]));
  }
  return picks.map(toCombination);
}

export type CombinationResult = ({ ok: true } & Combination) | { ok: false; error: string };

/** The combination a selection names: exactly one value of every attribute that has values. */
export function resolveCombination(
  groups: ReadonlyArray<StockGroup>,
  optionValueIds: readonly string[],
): CombinationResult {
  const used = choosable(groups);
  const picked = new Map<string, { group: StockGroup; value: { id: string; label: string } }>();
  for (const id of new Set(optionValueIds)) {
    const group = used.find((g) => g.values.some((v) => v.id === id));
    if (!group) return { ok: false, error: 'An attribute value is no longer available.' };
    if (picked.has(group.id)) return { ok: false, error: `Choose only one ${group.name}.` };
    picked.set(group.id, { group, value: group.values.find((v) => v.id === id)! });
  }
  const missing = used.find((g) => !picked.has(g.id));
  if (missing) return { ok: false, error: `Choose a ${missing.name}.` };
  return { ok: true, ...toCombination(used.map((g) => picked.get(g.id)!)) };
}

/**
 * A label for stored ids, from every value the item has had (archived ones
 * included). A value that no longer exists reads "removed value".
 */
export function describeCombination(
  values: ReadonlyMap<string, { groupName: string; label: string }>,
  optionValueIds: readonly string[],
): string {
  return optionValueIds
    .map((id) => {
      const v = values.get(id);
      return v ? `${v.groupName}: ${v.label}` : 'removed value';
    })
    .join(', ');
}

export interface StockCount {
  locationId: string;
  locationName: string;
  combinationKey: string;
  optionValueIds: string[];
  label: string;
  quantityOnHand: number;
}

export type StockCountPlan = { ok: true; counts: StockCount[] } | { ok: false; error: string };

/**
 * Checks the cells of a stock count (a combination at a location and the
 * quantity on hand there) and normalises them. Messages name the combination
 * and location, as the stock grid shows them.
 */
export function planStockCounts(
  item: StockItem,
  locations: ReadonlyArray<StockLocationRef>,
  inputs: ReadonlyArray<unknown>,
): StockCountPlan {
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const counts: StockCount[] = [];
  const fail = (error: string): StockCountPlan => ({ ok: false, error });

  for (const raw of inputs) {
    const input = (raw ?? {}) as {
      locationId?: unknown;
      optionValueIds?: unknown;
      quantityOnHand?: unknown;
    };

    const locationId = typeof input.locationId === 'string' ? input.locationId : '';
    const location = locationById.get(locationId);
    if (!location) return fail('A stock location no longer exists. Reload the page.');
    if (!canHoldStockFor(item, location)) {
      return fail(`${location.name} belongs to another merchant.`);
    }

    const ids = Array.isArray(input.optionValueIds) ? input.optionValueIds : [];
    if (ids.some((id) => typeof id !== 'string')) {
      return fail(`${location.name}: the attribute values are not valid.`);
    }
    const combination = resolveCombination(item.groups, ids as string[]);
    if (!combination.ok) return fail(`${location.name}: ${combination.error}`);
    const where = combination.label ? `${combination.label} at ${location.name}` : location.name;

    const quantityOnHand = parseStockQuantity(input.quantityOnHand);
    if (quantityOnHand === null) {
      return fail(`${where}: quantity must be a whole number of 0 or more.`);
    }

    const slot = stockSlotOf(locationId, combination.key);
    if (seen.has(slot)) return fail(`${where} is listed twice.`);
    seen.add(slot);

    counts.push({
      locationId,
      locationName: location.name,
      combinationKey: combination.key,
      optionValueIds: combination.optionValueIds,
      label: combination.label,
      quantityOnHand,
    });
  }

  return { ok: true, counts };
}

/**
 * Where an order line's units come from. One location if any can supply the
 * whole line (the one with most available); otherwise the line is split,
 * largest first. Null when all of them together cannot supply it.
 */
export function allocateStock(
  levels: ReadonlyArray<{ id: string; available: number }>,
  quantity: number,
): Array<{ id: string; quantity: number }> | null {
  if (quantity <= 0) return [];
  const usable = levels.filter((l) => l.available > 0).sort((a, b) => b.available - a.available);
  if (usable[0] && usable[0].available >= quantity) return [{ id: usable[0].id, quantity }];

  const parts: Array<{ id: string; quantity: number }> = [];
  let left = quantity;
  for (const level of usable) {
    const take = Math.min(level.available, left);
    parts.push({ id: level.id, quantity: take });
    left -= take;
    if (left === 0) return parts;
  }
  return null;
}
