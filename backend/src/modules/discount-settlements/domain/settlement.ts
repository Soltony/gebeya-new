/**
 * Bank discount settlements: what the bank pays merchants for the discounts it
 * funds (OrderItemDiscount rows with scope BANK). Pure rules, no I/O.
 *
 * A bank discount on an order line is, in turn:
 *
 *   PENDING_DELIVERY ──order delivered──► DUE ──prepared──► PENDING_APPROVAL
 *         │                                ▲                   │ approved
 *         └──order cancelled──► CANCELLED  │ voided            ▼
 *                                          └─────────────── APPROVED ──payment recorded──► PAID
 *
 * A settlement is one payment to one merchant: every due discount of that
 * merchant's orders placed up to a cut-off day. A second person approves it,
 * the business team pays it outside this application and records the bank's
 * reference. Voiding one before it is paid makes its discounts due again, so
 * the next settlement takes them. A discount is in one live settlement at most
 * (a unique index), so it can never be paid twice.
 */

export const SETTLEMENT_STATUSES = ['PENDING_APPROVAL', 'APPROVED', 'PAID', 'VOID'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

/** Statuses whose lines are live: their discounts are taken. */
export const LIVE_STATUSES: readonly SettlementStatus[] = ['PENDING_APPROVAL', 'APPROVED', 'PAID'];

export const LINE_STATES = [
  'PENDING_DELIVERY',
  'DUE',
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
  'CANCELLED',
] as const;
export type LineState = (typeof LINE_STATES)[number];

/** Owed to the merchant and not paid yet. */
export const OUTSTANDING_STATES: readonly LineState[] = ['DUE', 'PENDING_APPROVAL', 'APPROVED'];

/** Every discount the bank funds (cancelled orders cost nothing). */
export const FUNDED_STATES: readonly LineState[] = [
  'PENDING_DELIVERY',
  'DUE',
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
];

/** The order status that makes a bank discount due. */
export const DELIVERED = 'DELIVERED';

/** How reports and statements name the states. */
export const LINE_STATE_LABELS: Record<LineState, string> = {
  PENDING_DELIVERY: 'Not delivered yet',
  DUE: 'Due',
  PENDING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
  CANCELLED: 'Order cancelled',
};

export const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  PENDING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
  VOID: 'Void',
};

/** Order.paymentType as staff reports name it. */
export const paymentTypeLabel = (paymentType: string): string =>
  ({ BNPL: 'Pay later', DIRECT: 'Paid directly', POINTS: 'Points' })[paymentType] ?? paymentType;

/**
 * Where a bank discount stands: from the live settlement it is in, if any,
 * else from its order. Mirrors the CASE of the store's queries.
 */
export function lineState(
  settlementStatus: SettlementStatus | null,
  orderStatus: string | null,
): LineState {
  if (settlementStatus === 'PAID') return 'PAID';
  if (settlementStatus === 'PENDING_APPROVAL' || settlementStatus === 'APPROVED')
    return settlementStatus;
  if (orderStatus === 'CANCELLED' || orderStatus === null) return 'CANCELLED';
  if (orderStatus === DELIVERED) return 'DUE';
  return 'PENDING_DELIVERY';
}

/**
 * A discount in a live settlement whose order is no longer delivered: it must
 * not be approved or paid (void and prepare again), and once paid it is money
 * to recover from the merchant.
 */
export const needsAttention = (
  settlementStatus: SettlementStatus | null,
  orderStatus: string | null,
): boolean => settlementStatus !== null && settlementStatus !== 'VOID' && orderStatus !== DELIVERED;

// ── Money ───────────────────────────────────────────────────────────────────

export const toCents = (amount: number): number => Math.round(amount * 100);
export const fromCents = (cents: number): number => cents / 100;

/** Sum of amounts, worked out in cents so it matches the lines exactly. */
export const sumAmounts = (amounts: readonly number[]): number =>
  fromCents(amounts.reduce((sum, amount) => sum + toCents(amount), 0));

// ── Days (Addis Ababa: UTC+3 all year, no daylight saving) ─────────────────

const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written yyyy-mm-dd. */
export function isDay(value: string): boolean {
  const match = DAY.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** The day (yyyy-mm-dd) an instant falls on in Addis Ababa. */
export const addisDay = (at: Date): string =>
  new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** yyyy-mm-dd hh:mm in Addis Ababa. */
export const addisDateTime = (at: Date): string => {
  const local = new Date(at.getTime() + OFFSET_MS).toISOString();
  return `${local.slice(0, 10)} ${local.slice(11, 16)}`;
};

/** The instant a day starts in Addis Ababa. */
export const dayStart = (day: string): Date => new Date(Date.parse(`${day}T00:00:00Z`) - OFFSET_MS);

/** The instant the next day starts: the exclusive end of `day`. */
export const dayEnd = (day: string): Date => new Date(dayStart(day).getTime() + DAY_MS);

/** Whole days from `from` to `to` (Addis Ababa days), never negative. */
export const daysBetween = (from: Date, to: Date): number =>
  Math.max(
    0,
    Math.round((dayStart(addisDay(to)).getTime() - dayStart(addisDay(from)).getTime()) / DAY_MS),
  );

// ── References ──────────────────────────────────────────────────────────────

/** Characters of settlement references: no 0/O or 1/I to misread. */
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * DS-YYMMDD-XXXXXX: the Addis Ababa day it was prepared and six random
 * characters. Merchant payouts are numbered the same way, with their own prefix.
 */
export function settlementReference(at: Date, bytes: Uint8Array, prefix = 'DS'): string {
  let code = '';
  for (const byte of bytes.slice(0, 6))
    code += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
  return `${prefix}-${addisDay(at).slice(2).replaceAll('-', '')}-${code}`;
}

/** Transfer references as banks print them: letters, digits and - / . (e.g. FT24310ABC12). */
const PAYMENT_REFERENCE = /^[A-Z0-9][A-Z0-9\-/.]{2,49}$/;

/** The bank's transfer reference in one spelling (trimmed, upper case), or null if it is not one. */
export function normalizePaymentReference(value: string): string | null {
  const reference = value.trim().replace(/\s+/g, '').toUpperCase();
  return PAYMENT_REFERENCE.test(reference) ? reference : null;
}
