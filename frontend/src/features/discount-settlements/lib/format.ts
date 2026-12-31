import type { Translate } from '@/shared/i18n/translate';
import { intlLocale } from '@/shared/lib/format';
import type { LineState, SettlementStatus } from '../types';

export { formatEtb } from '@/features/marketplace/lib/discounts';
export { orderChannelLabel } from '@/shared/gebeya/lib/order-status';

/** Settlement days are Addis Ababa days (the backend's cut-offs and value dates). */
const TIME_ZONE = 'Africa/Addis_Ababa';

/** "Due", "Paid"… (`lineState.<STATE>` in the caller's discountSettlements namespace). */
export const lineStateLabel = (state: LineState, t: Translate) => t(`lineState.${state}`);

export const LINE_STATE_STYLES: Record<LineState, string> = {
  PENDING_DELIVERY: 'border-stone-300 bg-stone-50 text-stone-700',
  DUE: 'border-amber-300 bg-amber-50 text-amber-900',
  PENDING_APPROVAL: 'border-violet-300 bg-violet-50 text-violet-800',
  APPROVED: 'border-sky-300 bg-sky-50 text-sky-800',
  PAID: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  CANCELLED: 'border-stone-300 bg-white text-stone-500',
};

/** "Awaiting approval", "Void"… (`settlementStatus.<STATUS>`). */
export const settlementStatusLabel = (status: SettlementStatus, t: Translate) =>
  t(`settlementStatus.${status}`);

export const SETTLEMENT_STATUS_STYLES: Record<SettlementStatus, string> = {
  PENDING_APPROVAL: LINE_STATE_STYLES.PENDING_APPROVAL,
  APPROVED: LINE_STATE_STYLES.APPROVED,
  PAID: LINE_STATE_STYLES.PAID,
  VOID: 'border-stone-300 bg-white text-stone-500 line-through',
};

export const paymentTypeLabel = (paymentType: string, t: Translate): string =>
  ['BNPL', 'DIRECT', 'POINTS'].includes(paymentType)
    ? t(`paymentType.${paymentType}`)
    : paymentType;

/** yyyy-mm-dd of an instant in Addis Ababa. */
export function addisDay(at: Date | string = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(at));
}

/** "3 Nov 2026" from an instant or a yyyy-mm-dd day, in `locale`. */
export function formatDay(value: string | null | undefined, locale = 'en'): string {
  if (!value) return '—';
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00+03:00`)
    : new Date(value);
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : intlLocale(locale), {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(at);
}

/** "3 Nov 2026, 14:05" (Addis Ababa), in `locale`. */
export function formatDateTime(value: string | null | undefined, locale = 'en'): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : intlLocale(locale), {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

/** "1 discount", "3 discounts". */

/** "1 Nov 2026 – 2 Nov 2026", or one day when both fall on it. */
export function formatRange(from: string, to: string, locale = 'en'): string {
  const [a, b] = [formatDay(from, locale), formatDay(to, locale)];
  return a === b ? a : `${a} – ${b}`;
}

/** Whole days from an instant to today (Addis Ababa days). */
export function daysSince(value: string, today = addisDay()): number {
  const from = Date.parse(`${addisDay(value)}T00:00:00Z`);
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - from) / 86_400_000));
}

/** The message of a failed call, for a toast; `fallback` when it has none. */
export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;
