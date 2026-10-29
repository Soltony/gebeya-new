import type { StockAttribute, StockMovementType } from '../types';

/**
 * Stock helpers shared by the stock screens and the shops. The combination
 * rules match the backend's (marketplace/domain/combination-inventory.ts): a
 * combination is one value of every attribute that has values, keyed by the
 * value ids sorted and joined with '|' ('' for an item without attributes).
 */

/** Past this many combinations an item's stock is not shown as a grid. */
export const MAX_COMBINATIONS = 500;

export function combinationKeyOf(optionValueIds: readonly string[]): string {
  return [...new Set(optionValueIds)].sort().join('|');
}

export interface Combination {
  key: string;
  optionValueIds: string[];
  label: string;
  /** The value labels, one per attribute that has values, in attribute order. */
  values: string[];
}

/** Every combination of the attributes, in display order; null past MAX_COMBINATIONS. */
export function listCombinations(attributes: readonly StockAttribute[]): Combination[] | null {
  const used = attributes.filter((a) => a.values.length > 0);
  if (used.reduce((n, a) => n * a.values.length, 1) > MAX_COMBINATIONS) return null;
  let picks: Array<Array<{ attribute: StockAttribute; value: { id: string; label: string } }>> = [
    [],
  ];
  for (const attribute of used) {
    picks = picks.flatMap((p) => attribute.values.map((value) => [...p, { attribute, value }]));
  }
  return picks.map((p) => ({
    key: combinationKeyOf(p.map((x) => x.value.id)),
    optionValueIds: p.map((x) => x.value.id).sort(),
    label: p.map((x) => `${x.attribute.name}: ${x.value.label}`).join(', '),
    values: p.map((x) => x.value.label),
  }));
}

/** Units of the selected combination a shop can sell; null when the item does not track stock. */
export function availableForSelection(
  stock: { available: Record<string, number> } | null | undefined,
  selectedValueIds: readonly string[],
): number | null {
  if (!stock) return null;
  return stock.available[combinationKeyOf(selectedValueIds)] ?? 0;
}

/** What a shop says about the selected combination, or null when there is nothing to say. */
export function stockNotice(available: number | null): string | null {
  if (available === null) return null;
  if (available <= 0) return 'Out of stock';
  if (available <= 5) return `Only ${available} left`;
  return null;
}

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  ADJUST: 'Stock count',
  RESERVE: 'Reserved for order',
  RELEASE: 'Order cancelled',
  COMMIT: 'Order delivered',
  REMOVE: 'Removed',
};

/** Why a count changed; the first is the default. */
export const STOCK_REASONS = [
  'Stock count',
  'Goods received',
  'Damaged or lost',
  'Returned by customer',
  'Correction',
];

/** "+3", "-2", or "" for no change. */
export function signed(n: number): string {
  if (n === 0) return '';
  return n > 0 ? `+${n}` : String(n);
}
