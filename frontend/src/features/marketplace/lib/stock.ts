import type { Translate } from '@/shared/i18n/translate';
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
export function stockNotice(available: number | null, t: Translate): string | null {
  if (available === null) return null;
  if (available <= 0) return t('outOfStock');
  if (available <= 5) return t('onlyLeft', { available });
  return null;
}

const MOVEMENT_TYPES: readonly StockMovementType[] = [
  'ADJUST',
  'RESERVE',
  'RELEASE',
  'COMMIT',
  'REMOVE',
];

/** "Stock count", "Reserved for order"…; an unknown type as it is. */
export function movementLabel(type: StockMovementType, t: Translate): string {
  return MOVEMENT_TYPES.includes(type) ? t(`movement.${type}`) : type;
}

/**
 * Why a count changed; the first is the default. Reasons are saved in English
 * (the history shows them to everyone), and shown with stockReasonLabel.
 */
export const STOCK_REASONS = [
  'Stock count',
  'Goods received',
  'Damaged or lost',
  'Returned by customer',
  'Correction',
];

const REASON_KEYS: Record<string, string> = {
  'Stock count': 'count',
  'Goods received': 'received',
  'Damaged or lost': 'damaged',
  'Returned by customer': 'returned',
  Correction: 'correction',
};

/** A saved reason in the viewer's language; one typed by hand stays as written. */
export function stockReasonLabel(reason: string, t: Translate): string {
  const key = REASON_KEYS[reason];
  return key ? t(`reason.${key}`) : reason;
}

/** "+3", "-2", or "" for no change. */
export function signed(n: number): string {
  if (n === 0) return '';
  return n > 0 ? `+${n}` : String(n);
}
