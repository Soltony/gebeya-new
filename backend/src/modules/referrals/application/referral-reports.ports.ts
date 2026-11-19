import type {
  AffiliateSource,
  AffiliateStatus,
  CommissionStatus,
  OrderReferralStatus,
} from './referral.ports.js';

/** Orders placed (referrals) or commissions earned in [from, to). Open ends when omitted. */
export interface ReportPeriod {
  from?: Date;
  to?: Date;
}

export interface CommissionPointTotals {
  /** In the return window. */
  pendingPoints: number;
  /** Released to the wallets, net of points taken back by partial refunds. */
  availablePoints: number;
  /** Cancelled before release, or taken back after it. */
  takenBackPoints: number;
  /** What earning orders paid or financed in money (the amount points were worked out on). */
  eligibleCents: number;
  commissions: number;
}

export interface TopAffiliate {
  affiliateId: string;
  code: string;
  name: string;
  status: AffiliateStatus;
  /** Pending + available points earned in the period. */
  points: number;
  commissions: number;
}

export interface ReferralFigures {
  /** As they stand now (not limited to the period). */
  affiliates: Record<AffiliateStatus, number> & Record<AffiliateSource, number>;
  /** Orders that carried a code, placed in the period, by where their referral stands. */
  referredOrders: Record<OrderReferralStatus, number>;
  /** Commissions created in the period. */
  points: CommissionPointTotals;
  top: TopAffiliate[];
}

export interface ReferredOrderFilter extends ReportPeriod {
  affiliateId?: string;
  status?: OrderReferralStatus;
  /** Matches the order id, the code used or the buyer's phone number. */
  search?: string;
  page: number;
  pageSize: number;
}

export interface ReferredOrderRow {
  referralId: string;
  orderId: string;
  placedAt: Date;
  codeUsed: string;
  affiliate: { id: string; code: string; name: string };
  /** The buyer (Order.borrowerId). */
  customerId: string;
  paymentType: string;
  ruleVersion: number;
  status: OrderReferralStatus;
  statusReason: string | null;
  /** The order as it stands now, with what the earnings decide on; null when it no longer exists. */
  order: {
    status: string;
    paymentType: string;
    totalCents: number;
    /** A completed direct payment exists. */
    directPaid: boolean;
    /** Its loan was disbursed to the merchant. */
    bnplDisbursed: boolean;
    /** Its loan's latest disbursement failed (none succeeded). */
    disbursementFailed: boolean;
  } | null;
  commission: {
    points: number;
    reversedPoints: number;
    status: CommissionStatus;
    eligibleCents: number;
    holdUntil: Date;
    availableAt: Date | null;
    reason: string | null;
  } | null;
}

/** Read-only reporting over referrals and their commissions (the dashboard, the Earn page). */
export interface ReferralReports {
  figures(period: ReportPeriod): Promise<ReferralFigures>;
  referredOrders(filter: ReferredOrderFilter): Promise<{ rows: ReferredOrderRow[]; total: number }>;
  /**
   * Referred orders that qualify (delivered, their money confirmed) but have
   * not been processed, whose order last changed before `before`: the
   * earnings run (every 5 minutes) should have settled them. Counts up to `limit`.
   */
  unprocessedQualified(before: Date, limit: number): Promise<number>;
}

export const REFERRAL_REPORTS = Symbol('ReferralReports');
