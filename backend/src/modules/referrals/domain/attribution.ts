import { shortPersonName } from './codes.js';
import type { ReferralRules } from './referral-rules.js';

/**
 * Whether a code can be attached to an order. Pure: the caller gathers the
 * facts (the affiliate behind the code, the rules in force, both people's
 * linked phone numbers, today's count) and this decides, with the message the
 * buyer sees.
 */

export const ORDER_PAYMENT_TYPES = ['DIRECT', 'BNPL'] as const;
export type OrderPaymentType = (typeof ORDER_PAYMENT_TYPES)[number];

export interface AffiliateFacts {
  id: string;
  customerId: string;
  code: string;
  name: string;
  source: string;
  status: string;
}

export interface AttributionFacts {
  rules: ReferralRules;
  /** The rule set version in force; 0 means no rules were ever approved. */
  ruleVersion: number;
  /** The affiliate whose code was typed, or null when no affiliate has it. */
  affiliate: AffiliateFacts | null;
  paymentType: OrderPaymentType;
  /** Every phone number linked to the buyer's account(s). */
  buyerPhones: readonly string[];
  /** Every phone number linked to the affiliate's customer account(s). */
  affiliatePhones: readonly string[];
  /** Orders that already carry this affiliate's code today. */
  referredToday: number;
}

export type AttributionRefusal =
  'INVALID_CODE' | 'NOT_ACCEPTING' | 'PAYMENT_TYPE' | 'SELF_REFERRAL' | 'DAILY_LIMIT';

export type AttributionDecision =
  | { ok: true; affiliate: AffiliateFacts; affiliateName: string }
  | { ok: false; reason: AttributionRefusal; message: string };

export const ATTRIBUTION_MESSAGES: Record<AttributionRefusal, string> = {
  INVALID_CODE: 'This code is not valid. Please check it and try again.',
  NOT_ACCEPTING: 'Referral codes are not accepted right now.',
  PAYMENT_TYPE: 'This code can’t be used with this payment method.',
  SELF_REFERRAL: 'You can’t use your own referral code.',
  DAILY_LIMIT: 'This code has reached its limit for today. Please try again tomorrow.',
};

const refuse = (reason: AttributionRefusal): AttributionDecision => ({
  ok: false,
  reason,
  message: ATTRIBUTION_MESSAGES[reason],
});

/** How the affiliate is named to the buyer: customers by first name and initial, agents in full. */
export function affiliateDisplayName(affiliate: Pick<AffiliateFacts, 'name' | 'source'>): string {
  return affiliate.source === 'SELF' ? shortPersonName(affiliate.name) : affiliate.name;
}

export function checkAttribution(facts: AttributionFacts): AttributionDecision {
  // An unknown and an inactive code read the same, so codes can't be probed.
  if (!facts.affiliate || facts.affiliate.status !== 'ACTIVE') return refuse('INVALID_CODE');
  if (facts.ruleVersion < 1 || !facts.rules.enabled) return refuse('NOT_ACCEPTING');
  const allowed =
    facts.paymentType === 'DIRECT'
      ? facts.rules.paymentTypes.direct
      : facts.rules.paymentTypes.bnpl;
  if (!allowed) return refuse('PAYMENT_TYPE');
  // The same person behind both accounts: a shared phone number, or the
  // affiliate's own customer id among the buyer's numbers.
  const buyer = new Set(facts.buyerPhones);
  if (
    buyer.has(facts.affiliate.customerId) ||
    facts.affiliatePhones.some((phone) => buyer.has(phone))
  ) {
    return refuse('SELF_REFERRAL');
  }
  const limit = facts.rules.maxReferredOrdersPerAffiliatePerDay;
  if (limit != null && facts.referredToday >= limit) return refuse('DAILY_LIMIT');
  return {
    ok: true,
    affiliate: facts.affiliate,
    affiliateName: affiliateDisplayName(facts.affiliate),
  };
}
