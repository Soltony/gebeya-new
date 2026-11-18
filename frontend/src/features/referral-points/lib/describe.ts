/**
 * The referral rules and the points settings in plain words, in the reader's
 * language. Mirrors backend referrals/domain/referral-rules.ts and
 * points/domain/points-config.ts, which send the same lines in English
 * (`description`, `howItWorks`); screens use these when the response carries
 * the values, and the server's lines otherwise.
 *
 * `t` is bound to referralPoints.describe.
 */
import type { Translate } from '@/shared/i18n/translate';
import type { PointsSettings, ReferralRules } from '../types';

/** What the Earn page needs (the backend sends only these to customers). */
export type CustomerTerms = Pick<
  ReferralRules,
  | 'reward'
  | 'minPointsPerOrder'
  | 'maxPointsPerOrder'
  | 'paymentTypes'
  | 'holdDays'
  | 'monthlyCapPoints'
>;

const count = (n: number) => n.toLocaleString('en-US');
const amount = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const points = (n: number, t: Translate) => t('points', { count: n, n: count(n) });

const list = (items: string[], t: Translate) => items.join(`${t('comma')} `);

function reward(rules: CustomerTerms, t: Translate): string {
  const base =
    rules.reward.type === 'FIXED'
      ? t('rewardFixed', { points: points(rules.reward.points, t) })
      : t('rewardPer100', { points: amount(rules.reward.pointsPer100Etb) });
  const bounds: string[] = [];
  if (rules.minPointsPerOrder != null)
    bounds.push(t('atLeast', { points: points(rules.minPointsPerOrder, t) }));
  if (rules.maxPointsPerOrder != null)
    bounds.push(t('atMost', { points: points(rules.maxPointsPerOrder, t) }));
  return bounds.length ? t('rewardBounded', { reward: base, bounds: list(bounds, t) }) : base;
}

function paymentTypes(rules: CustomerTerms, t: Translate): string {
  const { direct, bnpl } = rules.paymentTypes;
  if (direct && bnpl) return t('types.both');
  return direct ? t('types.direct') : t('types.bnpl');
}

/** One line per setting, for staff (overview and rules tabs). */
export function describeRules(rules: ReferralRules, t: Translate): string[] {
  const lines = [
    t(rules.enabled ? 'codesAccepted' : 'codesNotAccepted'),
    t('earnsOn', { types: paymentTypes(rules, t) }),
    t('reward', { reward: reward(rules, t) }),
    t('minEligible', { amount: amount(rules.minEligibleAmount) }),
    t('returnWindow', { count: rules.holdDays }),
  ];
  const limits: string[] = [];
  if (rules.monthlyCapPoints != null)
    limits.push(t('limitMonthly', { points: points(rules.monthlyCapPoints, t) }));
  if (rules.budgetPoints != null)
    limits.push(t('limitBudget', { points: points(rules.budgetPoints, t) }));
  if (rules.maxReferredOrdersPerAffiliatePerDay != null)
    limits.push(t('limitOrders', { count: rules.maxReferredOrdersPerAffiliatePerDay }));
  lines.push(t('limits', { limits: limits.length ? list(limits, t) : t('none') }));
  const sign = rules.selfRegistration;
  if (!sign.enabled) lines.push(t('signUpOff'));
  else {
    const needs: string[] = [];
    if (sign.minRepaidLoans > 0) needs.push(t('needsRepaid', { count: sign.minRepaidLoans }));
    if (sign.blockIfOverdue) needs.push(t('needsNothingOverdue'));
    lines.push(
      needs.length ? t('signUpOnNeeds', { needs: needs.join(` ${t('and')} `) }) : t('signUpOn'),
    );
  }
  return lines;
}

/** "How it works" on the Earn page, in customer words. */
export function describeForCustomer(terms: CustomerTerms, t: Translate): string[] {
  const lines = [
    t('customer.share'),
    t('customer.earn', { reward: reward(terms, t), types: paymentTypes(terms, t) }),
    t('customer.onlyYou'),
    terms.holdDays > 0
      ? t('customer.usableAfter', { count: terms.holdDays })
      : t('customer.usableNow'),
    t('customer.discount'),
    t('customer.anyOrder'),
  ];
  if (terms.monthlyCapPoints != null)
    lines.push(t('customer.monthlyCap', { points: points(terms.monthlyCapPoints, t) }));
  return lines;
}

/** The points settings, one line each (points tab). `rate` is already worded. */
export function describePointsConfig(
  settings: PointsSettings,
  rate: string,
  t: Translate,
): string[] {
  return [
    t('config.rate', { rate }),
    t(settings.redemptionEnabled ? 'config.redemptionOn' : 'config.redemptionOff'),
    t('config.minPerOrder', { points: points(settings.minRedemptionPoints, t) }),
    settings.maxRedemptionPercent >= 100
      ? t('config.maxWhole')
      : t('config.maxPercent', { percent: settings.maxRedemptionPercent }),
  ];
}

/**
 * The server's "10 points = 1 ETB" as numbers (it words rates one fixed way),
 * or null for anything else.
 */
export function parseRateText(text: string): { points: number; cents: number } | null {
  const match = /^([\d,]+) points? = ([\d.]+) ETB$/.exec(text.trim());
  if (!match) return null;
  return {
    points: Number(match[1]!.replace(/,/g, '')),
    cents: Math.round(Number(match[2]) * 100),
  };
}
