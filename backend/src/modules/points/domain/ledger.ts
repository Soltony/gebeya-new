/**
 * The points ledger: what each kind of entry does to a wallet's balances, the
 * guards a change must pass, and the reconciliation of a wallet against its
 * entries. Pure.
 *
 *   type             pending  available  reserved  total
 *   EARN_PENDING        +                           earned +
 *   EARN_RELEASE        −         +
 *   EARN_CANCEL         −                           earned −
 *   REVERSAL                      −                 reversed +
 *   RESERVE                       −          +
 *   RESERVE_RELEASE               +          −
 *   REDEEM                                   −      redeemed +
 *   REDEEM_REFUND                 +                 redeemed −
 *   ADJUST                        ±                 adjusted ±
 */

export const ENTRY_TYPES = [
  'EARN_PENDING',
  'EARN_RELEASE',
  'EARN_CANCEL',
  'REVERSAL',
  'RESERVE',
  'RESERVE_RELEASE',
  'REDEEM',
  'REDEEM_REFUND',
  'ADJUST',
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const SOURCE_TYPES = ['REFERRAL_COMMISSION', 'ORDER', 'ADJUSTMENT'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export interface Balances {
  pendingPoints: number;
  availablePoints: number;
  reservedPoints: number;
  totalEarned: number;
  totalRedeemed: number;
  totalReversed: number;
  totalAdjusted: number;
}

export interface EntryEffect {
  /** The signed amount shown to people: + adds to what they can use, − takes away. */
  points: number;
  pendingDelta: number;
  availableDelta: number;
  reservedDelta: number;
  earnedDelta: number;
  redeemedDelta: number;
  reversedDelta: number;
  adjustedDelta: number;
}

const ZERO: EntryEffect = {
  points: 0,
  pendingDelta: 0,
  availableDelta: 0,
  reservedDelta: 0,
  earnedDelta: 0,
  redeemedDelta: 0,
  reversedDelta: 0,
  adjustedDelta: 0,
};

export class InvalidEntryError extends Error {}

/**
 * What an entry of `amount` points does. `amount` is positive for every type
 * except ADJUST, where its sign says whether points are added or removed.
 */
export function entryEffect(type: EntryType, amount: number): EntryEffect {
  if (!Number.isInteger(amount) || amount === 0 || (type !== 'ADJUST' && amount < 0))
    throw new InvalidEntryError(`A ${type} entry needs a positive whole number of points`);
  const n = amount;
  switch (type) {
    case 'EARN_PENDING':
      return { ...ZERO, points: n, pendingDelta: n, earnedDelta: n };
    case 'EARN_RELEASE':
      return { ...ZERO, points: n, pendingDelta: -n, availableDelta: n };
    case 'EARN_CANCEL':
      return { ...ZERO, points: -n, pendingDelta: -n, earnedDelta: -n };
    case 'REVERSAL':
      return { ...ZERO, points: -n, availableDelta: -n, reversedDelta: n };
    case 'RESERVE':
      return { ...ZERO, points: -n, availableDelta: -n, reservedDelta: n };
    case 'RESERVE_RELEASE':
      return { ...ZERO, points: n, availableDelta: n, reservedDelta: -n };
    case 'REDEEM':
      return { ...ZERO, points: -n, reservedDelta: -n, redeemedDelta: n };
    case 'REDEEM_REFUND':
      return { ...ZERO, points: n, availableDelta: n, redeemedDelta: -n };
    case 'ADJUST':
      return { ...ZERO, points: n, availableDelta: n, adjustedDelta: n };
  }
}

export type GuardViolation =
  'INSUFFICIENT_AVAILABLE' | 'INSUFFICIENT_PENDING' | 'INSUFFICIENT_RESERVED';

export class GuardViolationError extends Error {
  constructor(
    readonly violation: GuardViolation,
    readonly balances: Balances,
  ) {
    super(violation);
  }
}

/**
 * The balances after an entry, or the guard it breaks:
 *   • pending and reserved never go below zero;
 *   • spending (RESERVE) and removing points (negative ADJUST) need enough
 *     available points;
 *   • only a REVERSAL may take available below zero (the points were already
 *     spent; the next earnings fill the gap).
 */
export function applyEntry(balances: Balances, type: EntryType, effect: EntryEffect): Balances {
  const next: Balances = {
    pendingPoints: balances.pendingPoints + effect.pendingDelta,
    availablePoints: balances.availablePoints + effect.availableDelta,
    reservedPoints: balances.reservedPoints + effect.reservedDelta,
    totalEarned: balances.totalEarned + effect.earnedDelta,
    totalRedeemed: balances.totalRedeemed + effect.redeemedDelta,
    totalReversed: balances.totalReversed + effect.reversedDelta,
    totalAdjusted: balances.totalAdjusted + effect.adjustedDelta,
  };
  if (next.pendingPoints < 0) throw new GuardViolationError('INSUFFICIENT_PENDING', balances);
  if (next.reservedPoints < 0) throw new GuardViolationError('INSUFFICIENT_RESERVED', balances);
  if (effect.availableDelta < 0 && type !== 'REVERSAL' && next.availablePoints < 0)
    throw new GuardViolationError('INSUFFICIENT_AVAILABLE', balances);
  return next;
}

export const EMPTY_BALANCES: Balances = {
  pendingPoints: 0,
  availablePoints: 0,
  reservedPoints: 0,
  totalEarned: 0,
  totalRedeemed: 0,
  totalReversed: 0,
  totalAdjusted: 0,
};

/** A ledger row as reconciliation reads it. */
export interface LedgerRow {
  type: EntryType;
  points: number;
  pendingDelta: number;
  availableDelta: number;
  reservedDelta: number;
}

/**
 * What a wallet's balances should be, from its entries alone. Linear in the
 * rows, so it accepts single rows or per-type sums (SQL GROUP BY) alike.
 */
export function balancesFromLedger(rows: readonly LedgerRow[]): Balances {
  const totals = { ...EMPTY_BALANCES };
  for (const row of rows) {
    totals.pendingPoints += row.pendingDelta;
    totals.availablePoints += row.availableDelta;
    totals.reservedPoints += row.reservedDelta;
    // `points` carries the sign people see (see entryEffect).
    switch (row.type) {
      case 'EARN_PENDING':
      case 'EARN_CANCEL':
        totals.totalEarned += row.points;
        break;
      case 'REDEEM':
      case 'REDEEM_REFUND':
        totals.totalRedeemed -= row.points;
        break;
      case 'REVERSAL':
        totals.totalReversed -= row.points;
        break;
      case 'ADJUST':
        totals.totalAdjusted += row.points;
        break;
      default:
        break;
    }
  }
  return totals;
}

/** The fields where a wallet differs from its ledger; empty when it reconciles. */
export function reconcile(wallet: Balances, ledger: Balances): Array<keyof Balances> {
  return (Object.keys(EMPTY_BALANCES) as Array<keyof Balances>).filter(
    (key) => wallet[key] !== ledger[key],
  );
}

const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** "PTS-261105-7F3K9QAB": the Addis Ababa day and 8 random characters. */
export function ledgerReference(now: Date, randomIndex: (n: number) => number): string {
  const addis = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const day = `${String(addis.getUTCFullYear()).slice(2)}${String(addis.getUTCMonth() + 1).padStart(2, '0')}${String(addis.getUTCDate()).padStart(2, '0')}`;
  let suffix = '';
  for (let i = 0; i < 8; i++) suffix += REFERENCE_ALPHABET[randomIndex(REFERENCE_ALPHABET.length)];
  return `PTS-${day}-${suffix}`;
}
