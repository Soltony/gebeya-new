import type { ReferralRules } from './referral-rules.js';

/**
 * Whether a customer can register as an affiliate on the Earn page, with the
 * reasons in customer words when not. Pure.
 */

export interface CustomerFacts {
  /** Fully repaid loans across every phone number linked to the customer. */
  repaidLoans: number;
  /** An unpaid loan, or one of its open installments, is past its due date. */
  hasOverdue: boolean;
  /** The customer (any linked phone number) is flagged NPL. */
  isNpl: boolean;
  /** The customer has an active bank account linked to the phone number. */
  hasLinkedAccount: boolean;
}

export interface RegistrationCheck {
  eligible: boolean;
  reasons: string[];
}

export const REGISTRATION_MESSAGES = {
  closed: 'Invites are not open right now. Please check again later.',
  noAccount: 'We couldn’t find a bank account linked to your phone. Please contact the bank.',
  npl: 'One of your loans is long overdue. Repay it to get your code.',
  overdue: 'You have an overdue payment. Pay it to get your code.',
} as const;

export function checkSelfRegistration(
  rules: ReferralRules,
  ruleVersion: number,
  facts: CustomerFacts,
): RegistrationCheck {
  if (ruleVersion < 1 || !rules.enabled || !rules.selfRegistration.enabled) {
    return { eligible: false, reasons: [REGISTRATION_MESSAGES.closed] };
  }
  const reasons: string[] = [];
  if (!facts.hasLinkedAccount) reasons.push(REGISTRATION_MESSAGES.noAccount);
  // NPL always blocks; an ordinary overdue payment only when the rules say so.
  if (facts.isNpl) reasons.push(REGISTRATION_MESSAGES.npl);
  else if (rules.selfRegistration.blockIfOverdue && facts.hasOverdue)
    reasons.push(REGISTRATION_MESSAGES.overdue);
  const needed = rules.selfRegistration.minRepaidLoans;
  if (facts.repaidLoans < needed) {
    reasons.push(
      needed === 1
        ? 'Fully repay your first loan to get your code.'
        : `Fully repay ${needed} loans to get your code (you have repaid ${facts.repaidLoans}).`,
    );
  }
  return { eligible: reasons.length === 0, reasons };
}
