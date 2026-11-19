import { borrowerForward, staffForward } from '@/features/gebeya-core/api/forward';

/**
 * Route handlers for the referral program and Points & Rewards — re-exported
 * by the thin files under app/api/referrals, app/api/points and app/api/earn.
 * Staff screens use the signed-in staff session (the backend checks the
 * `affiliates` and `points` permission flags); the mini app's Earn page and
 * checkout use the borrower session.
 */

type IdParams = { id: string };
const affiliateById = (suffix = '') =>
  staffForward<IdParams>(
    ({ params }) => `/referrals/affiliates/${encodeURIComponent(params.id)}${suffix}`,
  );

// ── Staff: referral program ────────────────────────────────────────────────

/** GET /api/referrals/overview */
export const referralOverview = staffForward('/referrals/overview');

/** GET (in force) and PUT (submit for approval) /api/referrals/rules */
export const referralRules = staffForward('/referrals/rules');

/** GET (list) and POST (add an agent) /api/referrals/affiliates */
export const referralAffiliates = staffForward('/referrals/affiliates');

/** GET /api/referrals/affiliates/[id] */
export const referralAffiliate = affiliateById();

/** POST /api/referrals/affiliates/[id]/status */
export const referralAffiliateStatus = affiliateById('/status');

/** GET /api/referrals/orders (the referred orders report) */
export const referredOrders = staffForward('/referrals/orders');

/** POST /api/referrals/earnings/run ("Process now": the earnings run, audited) */
export const runReferralEarnings = staffForward('/referrals/earnings/run');

// ── Staff: Points & Rewards ────────────────────────────────────────────────

/** GET /api/points/overview */
export const pointsOverview = staffForward('/points/overview');

/** PUT /api/points/config (submit for approval) */
export const pointsConfig = staffForward('/points/config');

/** GET /api/points/config/history */
export const pointsConfigHistory = staffForward('/points/config/history');

/** GET /api/points/wallets */
export const pointsWallets = staffForward('/points/wallets');

/** GET /api/points/transactions */
export const pointsTransactions = staffForward('/points/transactions');

/** POST /api/points/adjustments (submit for approval) */
export const pointsAdjustments = staffForward('/points/adjustments');

/** POST /api/points/reconciliation */
export const pointsReconciliation = staffForward('/points/reconciliation');

// ── Customer (mini app) ────────────────────────────────────────────────────

/** GET /api/earn/referral — my code, or whether I can get one */
export const myReferral = borrowerForward('/referrals/me');

/** POST /api/earn/referral/register — get my code */
export const registerReferral = borrowerForward('/referrals/me/register');

/** GET /api/earn/referral/orders — orders placed with my code */
export const myReferredOrders = borrowerForward('/referrals/me/orders');

/** GET /api/earn/points — my points and their history */
export const myPoints = borrowerForward('/points/me');

/** POST /api/earn/validate-code — check a referral code at checkout */
export const validateReferralCode = borrowerForward('/referrals/validate-code');
