/**
 * What the referral program and Points & Rewards endpoints answer (backend
 * modules/referrals and modules/points). Dates arrive as ISO strings; money
 * as cents where the name says so.
 */

import type { CustomerTerms } from './lib/describe';

// ── Referral program ───────────────────────────────────────────────────────

export type AffiliateStatus = 'ACTIVE' | 'INACTIVE';
export type AffiliateSource = 'SELF' | 'ADMIN';
export type ReferralStatus = 'ATTRIBUTED' | 'EARNED' | 'NOT_ELIGIBLE' | 'CANCELLED';
export type CommissionStatus = 'PENDING' | 'AVAILABLE' | 'CANCELLED' | 'REVERSED';

export type RewardRule =
  { type: 'FIXED'; points: number } | { type: 'PER_AMOUNT'; pointsPer100Etb: number };

export interface ReferralRules {
  enabled: boolean;
  paymentTypes: { direct: boolean; bnpl: boolean };
  reward: RewardRule;
  minPointsPerOrder: number | null;
  maxPointsPerOrder: number | null;
  minEligibleAmount: number;
  holdDays: number;
  monthlyCapPoints: number | null;
  budgetPoints: number | null;
  maxReferredOrdersPerAffiliatePerDay: number | null;
  selfRegistration: { enabled: boolean; minRepaidLoans: number; blockIfOverdue: boolean };
}

export interface VersionSummary {
  version: number;
  createdById: string | null;
  approvedById: string | null;
  createdAt: string | null;
}

export interface RulesView {
  version: number;
  rules: ReferralRules;
  description: string[];
  approvedAt: string | null;
  pendingChange: boolean;
  history: VersionSummary[];
}

export interface Affiliate {
  id: string;
  customerId: string;
  code: string;
  name: string;
  source: AffiliateSource;
  status: AffiliateStatus;
  statusReason: string | null;
  createdById: string | null;
  statusChangedById: string | null;
  statusChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
  referredOrders?: number;
}

export interface Paged<T> {
  rows: T[];
  total: number;
}

export interface ReferralOverview {
  period: { from: string | null; to: string | null };
  affiliates: Record<AffiliateStatus | AffiliateSource, number>;
  referredOrders: Record<ReferralStatus, number>;
  points: {
    pendingPoints: number;
    availablePoints: number;
    takenBackPoints: number;
    eligibleCents: number;
    commissions: number;
  };
  top: Array<{
    affiliateId: string;
    code: string;
    name: string;
    status: AffiliateStatus;
    points: number;
    commissions: number;
  }>;
  program: {
    open: boolean;
    ruleVersion: number;
    description: string[];
    pendingChange: boolean;
    earnedThisMonth: number;
    earnedAllTime: number;
    monthlyCapPoints: number | null;
    budget: { points: number; used: number; left: number } | null;
    /** The rules in force (backends before 2026-11-18 send only `description`). */
    rules?: ReferralRules;
  };
  /**
   * Referred orders that qualify (delivered, money confirmed) but the earnings
   * run has not settled for `unprocessedAfterMinutes`: the job is not running
   * (or failing). Missing from backends before 2026-11-19; `job` from those
   * of that day too.
   */
  earnings?: {
    unprocessed: number;
    unprocessedAfterMinutes: number;
    more: boolean;
    job?: EarningsJob;
  };
}

/**
 * The earnings job on the server that answered: `ON` (every 5 minutes),
 * `OFF` (background jobs switched off there, JOBS_ENABLED=false), `FAILED`
 * (its last run failed) or `STUCK` (a run more than 15 minutes overdue).
 */
export type EarningsJobState = 'ON' | 'OFF' | 'FAILED' | 'STUCK';

export interface EarningsJob {
  state: EarningsJobState;
  everyMinutes: number;
  /** Its last run on that server; null: none since the server started. */
  lastRunAt: string | null;
  nextRunAt: string | null;
  /** FAILED: what went wrong. */
  error: string | null;
}

/**
 * What a referred order not settled yet waits for: delivery, its payment, its
 * loan's disbursement, or only the earnings run (it already qualifies).
 */
export type WaitingFor =
  'DELIVERY' | 'PAYMENT' | 'DISBURSEMENT' | 'DISBURSEMENT_FAILED' | 'EARNINGS_RUN';

/** What "Process now" (the earnings run) did. */
export interface EarningsRunResult {
  scanned: number;
  earned: number;
  notEligible: number;
  cancelled: number;
  released: number;
  commissionsCancelled: number;
  reversed: number;
  errors: number;
}

export interface ReferredOrder {
  referralId: string;
  orderId: string;
  placedAt: string;
  codeUsed: string;
  affiliate: { id: string; code: string; name: string };
  customerId: string;
  paymentType: string;
  ruleVersion: number;
  status: ReferralStatus;
  statusReason: string | null;
  order: { status: string; paymentType: string; totalCents: number } | null;
  commission: {
    points: number;
    reversedPoints: number;
    status: CommissionStatus;
    eligibleCents: number;
    holdUntil: string;
    availableAt: string | null;
    reason: string | null;
  } | null;
  /** Not settled yet (ATTRIBUTED): what it waits for. Missing from older backends. */
  waitingFor?: WaitingFor | null;
}

/** A page of referred orders, with whether the earnings job runs (newer backends). */
export interface ReferredOrdersPage {
  rows: ReferredOrder[];
  total: number;
  earningsJob?: EarningsJob;
}

// ── Points & Rewards ───────────────────────────────────────────────────────

export interface PointsSettings {
  ratePoints: number;
  rateBirrCents: number;
  redemptionEnabled: boolean;
  minRedemptionPoints: number;
  maxRedemptionPercent: number;
}

export interface PointsOverview {
  totals: {
    wallets: number;
    pendingPoints: number;
    availablePoints: number;
    reservedPoints: number;
    totalEarned: number;
    totalRedeemed: number;
    totalReversed: number;
    totalAdjusted: number;
  };
  liability: { availableCents: number; pendingCents: number; reservedCents: number };
  config: {
    version: number;
    settings: PointsSettings;
    description: string[];
    approvedAt: string | null;
    pendingChange: boolean;
  };
}

export interface ConfigVersion {
  version: number;
  config: PointsSettings;
  createdById: string | null;
  approvedById: string | null;
  createdAt: string | null;
}

export interface Wallet {
  id: string;
  customerId: string;
  pendingPoints: number;
  availablePoints: number;
  reservedPoints: number;
  totalEarned: number;
  totalRedeemed: number;
  totalReversed: number;
  totalAdjusted: number;
  createdAt: string;
  updatedAt: string;
}

export type EntryType =
  | 'EARN_PENDING'
  | 'EARN_RELEASE'
  | 'EARN_CANCEL'
  | 'REVERSAL'
  | 'RESERVE'
  | 'RESERVE_RELEASE'
  | 'REDEEM'
  | 'REDEEM_REFUND'
  | 'ADJUST';

export interface LedgerEntry {
  id: string;
  reference: string;
  walletId: string;
  customerId?: string;
  type: EntryType;
  points: number;
  pendingDelta: number;
  availableDelta: number;
  reservedDelta: number;
  pendingAfter: number;
  availableAfter: number;
  reservedAfter: number;
  sourceType: 'REFERRAL_COMMISSION' | 'ORDER' | 'ADJUSTMENT';
  sourceId: string;
  birrCents: number | null;
  note: string | null;
  createdById: string | null;
  approvedById: string | null;
  createdAt: string;
}

export interface ReconciliationReport {
  ranAt: string;
  ok: boolean;
  wallets: Array<{ customerId: string; fields: string[] }>;
  redemptions: Array<{
    orderId: string;
    status: string;
    orderStatus: string | null;
    redemptionCents: number;
    orderDiscountCents: number;
  }>;
  reserved: Array<{ customerId: string; walletReserved: number; openRedemptions: number }>;
}

// ── Customer (mini app) ────────────────────────────────────────────────────

export interface MyReferral {
  open: boolean;
  affiliate: { code: string; name: string; status: AffiliateStatus; source: string } | null;
  registration: { eligible: boolean; reasons: string[] } | null;
  howItWorks: string[];
  /** What howItWorks says, as values (backends before 2026-11-18 send only the lines). */
  terms?: CustomerTerms | null;
}

export type MyReferredOrderState =
  'WAITING' | 'PENDING' | 'AVAILABLE' | 'NOT_ELIGIBLE' | 'CANCELLED' | 'TAKEN_BACK';

export interface MyReferredOrder {
  reference: string;
  placedAt: string;
  state: MyReferredOrderState;
  points: number | null;
  availableOn: string | null;
  note: string;
}

export interface MyPoints {
  pendingPoints: number;
  availablePoints: number;
  reservedPoints: number;
  totalEarned: number;
  totalRedeemed: number;
  totalReversed: number;
  availableValueCents: number;
  pendingValueCents: number;
  rateText: string;
  redemptionEnabled: boolean;
  minRedemptionPoints: number;
  history: Paged<{
    reference: string;
    type: EntryType;
    points: number;
    sourceType: string;
    sourceId: string | null;
    birrCents: number | null;
    note: string | null;
    createdAt: string;
  }>;
}

/** The points block of POST /api/bnpl/quote (null without a session or when points can't be read). */
export interface QuotePoints {
  enabled: boolean;
  available: number;
  minPoints: number;
  maxPoints: number;
  maxDiscount: number;
  rate: { points: number; birr: number };
  rateText: string;
  applied: { points: number; discount: number } | null;
  error: string | null;
}
