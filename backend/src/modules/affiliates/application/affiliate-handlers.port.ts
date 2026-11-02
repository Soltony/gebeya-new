import type { RouteMethods } from '#modules/gebeya-core/application/handler-response.js';

/**
 * The affiliate program API of the original application, moved unchanged
 * (infrastructure/scripts): for staff the programs, affiliates, referrals,
 * commissions, payouts, points, the Affiliate Program account and reports;
 * for borrowers the Earn page and the referral code box.
 */
export interface AffiliateHandlers {
  affiliates: RouteMethods;
  affiliateStatus: RouteMethods;
  options: RouteMethods;
  programs: RouteMethods;
  programStatus: RouteMethods;
  referrals: RouteMethods;
  commissions: RouteMethods;
  payouts: RouteMethods;
  points: RouteMethods;
  account: RouteMethods;
  reports: RouteMethods;
  earn: RouteMethods;
  referralCode: RouteMethods;
}
export const AFFILIATE_HANDLERS = Symbol('AffiliateHandlers');

/** The original worker's affiliate tasks (gebeya/src/worker.ts affiliate-commissions / affiliate-payouts). */
export interface AffiliateJobs {
  /** Records new commissions, takes back reversed / NPL ones, releases held ones, prepares scheduled payout drafts. */
  runCommissions(): Promise<Record<string, number>>;
  /** Sends approved payouts and points transfers left waiting; returns the points of cancelled points orders. */
  runPayouts(): Promise<Record<string, Record<string, number>>>;
}
export const AFFILIATE_JOBS = Symbol('AffiliateJobs');
