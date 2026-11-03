import type { LineState, SettlementStatus } from '../types';

export { formatEtb } from '@/features/marketplace/lib/discounts';
export { orderChannelLabel } from '@/shared/gebeya/lib/order-status';

/** Settlement days are Addis Ababa days (the backend's cut-offs and value dates). */
const TIME_ZONE = 'Africa/Addis_Ababa';

export const LINE_STATE_LABELS: Record<LineState, string> = {
  PENDING_DELIVERY: 'Not delivered yet',
  DUE: 'Due',
  PENDING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
  CANCELLED: 'Order cancelled',
};

export const LINE_STATE_STYLES: Record<LineState, string> = {
  PENDING_DELIVERY: 'border-stone-300 bg-stone-50 text-stone-700',
  DUE: 'border-amber-300 bg-amber-50 text-amber-900',
  PENDING_APPROVAL: 'border-violet-300 bg-violet-50 text-violet-800',
  APPROVED: 'border-sky-300 bg-sky-50 text-sky-800',
  PAID: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  CANCELLED: 'border-stone-300 bg-white text-stone-500',
};

export const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  PENDING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
  VOID: 'Void',
};

export const SETTLEMENT_STATUS_STYLES: Record<SettlementStatus, string> = {
  PENDING_APPROVAL: LINE_STATE_STYLES.PENDING_APPROVAL,
  APPROVED: LINE_STATE_STYLES.APPROVED,
  PAID: LINE_STATE_STYLES.PAID,
  VOID: 'border-stone-300 bg-white text-stone-500 line-through',
};

export const paymentTypeLabel = (paymentType: string): string =>
  ({ BNPL: 'Pay later', DIRECT: 'Paid directly', POINTS: 'Points' })[paymentType] ?? paymentType;

/** yyyy-mm-dd of an instant in Addis Ababa. */
export function addisDay(at: Date | string = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(at));
}

/** "3 Nov 2026" from an instant or a yyyy-mm-dd day. */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00+03:00`)
    : new Date(value);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(at);
}

/** "3 Nov 2026, 14:05" (Addis Ababa). */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

/** "1 discount", "3 discounts". */
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "1 Nov 2026 – 2 Nov 2026", or one day when both fall on it. */
export function formatRange(from: string, to: string): string {
  const [a, b] = [formatDay(from), formatDay(to)];
  return a === b ? a : `${a} – ${b}`;
}

/** Whole days from an instant to today (Addis Ababa days). */
export function daysSince(value: string, today = addisDay()): number {
  const from = Date.parse(`${addisDay(value)}T00:00:00Z`);
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - from) / 86_400_000));
}

/** The message of a failed call, for a toast. */
export const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'Please try again.';
