import { borrowerForward, staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for the affiliate program — re-exported by the thin files under app/api. */

/** /api/affiliates */
export const affiliates = staffForward('/affiliates');

/** /api/affiliates/status */
export const affiliateStatus = staffForward('/affiliates/status');

/** /api/affiliates/options */
export const affiliateOptions = staffForward('/affiliates/options');

/** /api/affiliates/programs */
export const programs = staffForward('/affiliates/programs');

/** /api/affiliates/programs/status */
export const programStatus = staffForward('/affiliates/programs/status');

/** /api/affiliates/referrals */
export const referrals = staffForward('/affiliates/referrals');

/** /api/affiliates/commissions */
export const commissions = staffForward('/affiliates/commissions');

/** /api/affiliates/payouts (sending a payout waits for the bank) */
export const payouts = staffForward('/affiliates/payouts', { timeoutMs: 180_000 });

/** /api/affiliates/points */
export const points = staffForward('/affiliates/points');

/** /api/affiliates/account (retrying a transfer waits for the bank) */
export const account = staffForward('/affiliates/account', { timeoutMs: 180_000 });

/** /api/affiliates/reports */
export const reports = staffForward('/affiliates/reports');

/** /api/earn — the mini app's Earn page (a points repayment waits for the bank) */
export const earn = borrowerForward('/earn', { timeoutMs: 180_000 });

/** /api/referral-code — the mini app's referral code box */
export const referralCode = borrowerForward('/referral-code');
