import type {
  AffiliateSource,
  AffiliateStatus,
  CommissionStatus,
  EntryType,
  MyReferredOrderState,
  ReferralStatus,
} from '../types';
import type { Translate } from '@/shared/i18n/translate';
import { parseRateText } from './describe';

/** A translator bound to referralPoints.labels (useTranslations gives one). */
export type LabelTranslator = Translate & { has: (key: string) => boolean };

/** A code's name under referralPoints.labels.<list>, or the code itself when it has none. */
export function codeLabel(t: LabelTranslator, list: string, code: string): string {
  return t.has(`${list}.${code}`) ? t(`${list}.${code}`) : code;
}

export { addisDay, formatDay, formatDateTime } from '@/features/discount-settlements/lib/format';
export { formatEtb } from '@/features/marketplace/lib/discounts';

/** "1,234 points", in the reader's language when `t` (bound to referralPoints.labels) is given. */
export function formatPoints(points: number, t?: Translate): string {
  const n = points.toLocaleString('en-US');
  if (t) return t('pointsCount', { count: points, n });
  return `${n} ${Math.abs(points) === 1 ? 'point' : 'points'}`;
}

/** The server's rate text ("10 points = 1 ETB") in the reader's language; other text as it is. */
export function localRateText(text: string, t: LabelTranslator): string {
  const rate = parseRateText(text);
  return rate ? rateText(rate.points, rate.cents, t) : text;
}

/** "1,234". */
export const formatCount = (n: number) => n.toLocaleString('en-US');

/** Cents as "1,500.00 ETB". */
export function formatCents(cents: number): string {
  return `${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)} ETB`;
}

/** "10 points = 1 ETB" from a rate in points and cents. */
export function rateText(ratePoints: number, rateBirrCents: number, t: LabelTranslator): string {
  const birr =
    rateBirrCents % 100 === 0 ? String(rateBirrCents / 100) : (rateBirrCents / 100).toFixed(2);
  return t('rate', { count: ratePoints, points: ratePoints.toLocaleString('en-US'), birr });
}

/** The server's message for a failed call (already in plain words), or `fallback`. */
export function errorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The problems the server listed for a form (refused with { problems: [...] }), if any. */
export function errorProblems(error: unknown): string[] {
  const details = (error as { details?: unknown } | null)?.details;
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const problems =
      (details as { problems?: unknown; reasons?: unknown }).problems ??
      (details as { reasons?: unknown }).reasons;
    if (Array.isArray(problems)) return problems.map((p) => String(p));
  }
  if (Array.isArray(details)) {
    return details.map((d) => {
      const issue = d as { path?: string; message?: string };
      return issue.path ? `${issue.path}: ${issue.message ?? ''}` : String(issue.message ?? '');
    });
  }
  return [];
}

export const AFFILIATE_STATUS_LABELS: Record<AffiliateStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
};

export const AFFILIATE_SOURCE_LABELS: Record<AffiliateSource, string> = {
  SELF: 'Customer',
  ADMIN: 'Agent (added by staff)',
};

export const REFERRAL_STATUS_LABELS: Record<ReferralStatus, string> = {
  ATTRIBUTED: 'Waiting for the order',
  EARNED: 'Earned points',
  NOT_ELIGIBLE: 'Not eligible',
  CANCELLED: 'Order cancelled',
};

export const REFERRAL_STATUS_STYLES: Record<ReferralStatus, string> = {
  ATTRIBUTED: 'border-stone-300 bg-stone-50 text-stone-700',
  EARNED: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  NOT_ELIGIBLE: 'border-amber-300 bg-amber-50 text-amber-900',
  CANCELLED: 'border-stone-300 bg-white text-stone-500',
};

export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  PENDING: 'Pending (return window)',
  AVAILABLE: 'Available',
  CANCELLED: 'Cancelled',
  REVERSED: 'Taken back',
};

export const COMMISSION_STATUS_STYLES: Record<CommissionStatus, string> = {
  PENDING: 'border-sky-300 bg-sky-50 text-sky-800',
  AVAILABLE: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  CANCELLED: 'border-stone-300 bg-white text-stone-500',
  REVERSED: 'border-red-300 bg-red-50 text-red-800',
};

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  EARN_PENDING: 'Earned (pending)',
  EARN_RELEASE: 'Became available',
  EARN_CANCEL: 'Earning cancelled',
  REVERSAL: 'Taken back',
  RESERVE: 'Reserved for an order',
  RESERVE_RELEASE: 'Returned (order cancelled)',
  REDEEM: 'Spent on an order',
  REDEEM_REFUND: 'Refunded',
  ADJUST: 'Manual adjustment',
};

/** What a ledger entry means to the customer reading their history. */
export const CUSTOMER_ENTRY_LABELS: Record<EntryType, string> = {
  EARN_PENDING: 'Referral reward (pending)',
  EARN_RELEASE: 'Referral reward available',
  EARN_CANCEL: 'Referral reward cancelled',
  REVERSAL: 'Taken back after a refund',
  RESERVE: 'Used on an order',
  RESERVE_RELEASE: 'Returned: order cancelled',
  REDEEM: 'Spent on an order',
  REDEEM_REFUND: 'Returned: order refunded',
  ADJUST: 'Adjustment by the bank',
};

export const MY_ORDER_STATE_LABELS: Record<MyReferredOrderState, string> = {
  WAITING: 'Waiting',
  PENDING: 'Pending',
  AVAILABLE: 'Earned',
  NOT_ELIGIBLE: 'No points',
  CANCELLED: 'Cancelled',
  TAKEN_BACK: 'Taken back',
};

export const paymentTypeLabel = (paymentType: string, t: LabelTranslator): string =>
  codeLabel(t, 'paymentType', paymentType);

/** "#A1B2C3": the end of an order id, as the other screens show it. */
export const orderRef = (orderId: string) => `#${orderId.slice(-6).toUpperCase()}`;

/** Days [from, to] as the query of a period filter. */
export function periodQuery(period: { from?: string; to?: string }) {
  return { from: period.from || undefined, to: period.to || undefined };
}
