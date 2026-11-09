/**
 * The earning rules of the referral program: one rule set, versioned and
 * changed through maker–checker (ReferralRuleSetVersion). Version 0 is the
 * built-in default (application/referral-rules.schema.ts), switched off.
 *
 * Rules produce points directly. They never read the points exchange rate
 * (modules/points), so changing the rate never changes what an order earns.
 */

export const REWARD_TYPES = ['FIXED', 'PER_AMOUNT'] as const;
export type RewardType = (typeof REWARD_TYPES)[number];

export type RewardRule =
  /** The same points for every qualifying order. */
  | { type: 'FIXED'; points: number }
  /** Points for every 100 ETB of eligible amount (up to 2 decimals), rounded down to whole points. */
  | { type: 'PER_AMOUNT'; pointsPer100Etb: number };

export interface ReferralRules {
  /** Codes are accepted at checkout. Orders placed while on keep their rules if it is turned off. */
  enabled: boolean;
  /** Which purchases can carry a code and earn. */
  paymentTypes: { direct: boolean; bnpl: boolean };
  reward: RewardRule;
  minPointsPerOrder: number | null;
  maxPointsPerOrder: number | null;
  /** Orders whose amount paid or financed in money is below this (ETB) earn nothing. */
  minEligibleAmount: number;
  /** Return window: earned points stay pending this many days after the order qualifies. */
  holdDays: number;
  /** Most points one affiliate can earn in a calendar month (Addis Ababa). */
  monthlyCapPoints: number | null;
  /** Most points the whole program can give (cancelled and reversed points don't count). */
  budgetPoints: number | null;
  /** Most orders one affiliate's code can be used on per day. */
  maxReferredOrdersPerAffiliatePerDay: number | null;
  /** Customers get their own code on the Earn page, without an approval each. */
  selfRegistration: { enabled: boolean; minRepaidLoans: number; blockIfOverdue: boolean };
}

const points = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'point' : 'points'}`;
const etb = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ETB`;

function describeReward(rules: ReferralRules): string {
  const base =
    rules.reward.type === 'FIXED'
      ? `${points(rules.reward.points)} per order`
      : `${rules.reward.pointsPer100Etb.toLocaleString('en-US', { maximumFractionDigits: 2 })} points for every 100 ETB paid`;
  const bounds: string[] = [];
  if (rules.minPointsPerOrder != null) bounds.push(`at least ${points(rules.minPointsPerOrder)}`);
  if (rules.maxPointsPerOrder != null) bounds.push(`at most ${points(rules.maxPointsPerOrder)}`);
  return bounds.length ? `${base} (${bounds.join(', ')} per order)` : base;
}

function describePaymentTypes(rules: ReferralRules): string {
  const { direct, bnpl } = rules.paymentTypes;
  if (direct && bnpl) return 'direct payment and Buy Now Pay Later orders';
  return direct ? 'direct payment orders' : 'Buy Now Pay Later orders';
}

/** The rules in plain words, one line per setting: shown to approvers and in the admin screens. */
export function describeRules(rules: ReferralRules): string[] {
  const lines: string[] = [];
  lines.push(
    rules.enabled ? 'Referral codes: accepted at checkout.' : 'Referral codes: not accepted.',
  );
  lines.push(`Earns on: ${describePaymentTypes(rules)}.`);
  lines.push(`Reward: ${describeReward(rules)}, to the affiliate only.`);
  lines.push(`Minimum eligible amount: ${etb(rules.minEligibleAmount)} paid or financed.`);
  lines.push(`Return window: ${rules.holdDays} day(s) before the points can be used.`);
  const limits: string[] = [];
  if (rules.monthlyCapPoints != null)
    limits.push(`${points(rules.monthlyCapPoints)} per affiliate per month`);
  if (rules.budgetPoints != null) limits.push(`${points(rules.budgetPoints)} for the program`);
  if (rules.maxReferredOrdersPerAffiliatePerDay != null)
    limits.push(`${rules.maxReferredOrdersPerAffiliatePerDay} orders per code per day`);
  lines.push(`Limits: ${limits.length ? limits.join(', ') : 'none'}.`);
  const sign = rules.selfRegistration;
  if (!sign.enabled) {
    lines.push('Customer sign-up: off (staff add affiliates).');
  } else {
    const needs: string[] = [];
    if (sign.minRepaidLoans > 0)
      needs.push(`${sign.minRepaidLoans} fully repaid loan${sign.minRepaidLoans === 1 ? '' : 's'}`);
    if (sign.blockIfOverdue) needs.push('nothing overdue');
    lines.push(
      `Customer sign-up: on the Earn page, no approval each${needs.length ? ` (needs ${needs.join(' and ')})` : ''}.`,
    );
  }
  return lines;
}

/** Only the lines that differ between two rule sets, as "before → after". */
export function describeChanges(before: ReferralRules, after: ReferralRules): string[] {
  const a = describeRules(before);
  const b = describeRules(after);
  const changes: string[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) changes.push(`${a[i] ?? '—'} → ${b[i] ?? '—'}`);
  }
  return changes;
}

/** "How it works" on the Earn page, in customer words. */
export function describeForCustomer(rules: ReferralRules): string[] {
  const lines = [
    'Share your code with friends. They enter it at checkout when they buy in the shop.',
    `You earn ${describeReward(rules)} on ${describePaymentTypes(rules)} paid with your code.`,
    'Only you earn points. Your friend pays the normal price and gets no points for using your code.',
    rules.holdDays > 0
      ? `Your points can be used ${rules.holdDays} day${rules.holdDays === 1 ? '' : 's'} after the order is delivered. A cancelled order earns nothing.`
      : 'Your points can be used as soon as the order is delivered. A cancelled order earns nothing.',
    'Use your points as a discount on your own shop orders.',
    'A friend can use a different code on another order. Every order with your code earns, even from the same friend.',
  ];
  if (rules.monthlyCapPoints != null)
    lines.push(`You can earn up to ${points(rules.monthlyCapPoints)} a month.`);
  return lines;
}
