import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';
import type { OrderPaymentType } from '../domain/attribution.js';
import type { ReferralRules } from '../domain/referral-rules.js';
import type { CustomerFacts } from '../domain/registration.js';

export type AffiliateSource = 'SELF' | 'ADMIN';
export type AffiliateStatus = 'ACTIVE' | 'INACTIVE';
export type OrderReferralStatus = 'ATTRIBUTED' | 'EARNED' | 'NOT_ELIGIBLE' | 'CANCELLED';

export interface AffiliateRecord {
  id: string;
  customerId: string;
  code: string;
  name: string;
  source: AffiliateSource;
  status: AffiliateStatus;
  statusReason: string | null;
  createdById: string | null;
  statusChangedById: string | null;
  statusChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AffiliateListRow extends AffiliateRecord {
  /** Orders that carry the code (any status). */
  referredOrders: number;
}

export interface AffiliateListFilter {
  status?: AffiliateStatus;
  source?: AffiliateSource;
  /** Matches the code, the name or the phone number. */
  search?: string;
  page: number;
  pageSize: number;
}

export interface NewAffiliate {
  customerId: string;
  code: string;
  name: string;
  source: AffiliateSource;
  createdById: string | null;
}

export interface RuleSetRecord {
  version: number;
  rules: ReferralRules;
  createdById: string | null;
  approvedById: string | null;
  createdAt: Date | null;
}

export interface RuleSetSummary {
  version: number;
  createdById: string;
  approvedById: string;
  createdAt: Date;
}

export interface OrderReferralRecord {
  id: string;
  orderId: string;
  affiliateId: string;
  customerId: string;
  codeUsed: string;
  ruleVersion: number;
  paymentType: OrderPaymentType;
  status: OrderReferralStatus;
  statusReason: string | null;
  createdAt: Date;
}

export interface NewOrderReferral {
  orderId: string;
  affiliateId: string;
  customerId: string;
  codeUsed: string;
  ruleVersion: number;
  paymentType: OrderPaymentType;
}

/** The affiliate already has this code, or the customer is already an affiliate. */
export class CodeTakenError extends Error {
  constructor() {
    super('That code is taken. Please try another one.');
  }
}
export class AlreadyAffiliateError extends Error {
  constructor() {
    super('This customer is already an affiliate.');
  }
}

export interface ReferralStore {
  /** The highest approved rule set version, or null before the first approval. */
  latestRules(): Promise<RuleSetRecord | null>;
  rulesVersion(version: number): Promise<RuleSetRecord | null>;
  listRuleVersions(): Promise<RuleSetSummary[]>;
  /** Stores the next version (current + 1). */
  publishRules(input: {
    rules: ReferralRules;
    createdById: string;
    approvedById: string;
    changeRequestId: string | null;
  }): Promise<RuleSetRecord>;

  findAffiliate(id: string): Promise<AffiliateRecord | null>;
  findAffiliateByCode(code: string): Promise<AffiliateRecord | null>;
  /** The affiliate whose customer account is one of these phone numbers. */
  findAffiliateByCustomer(phones: readonly string[]): Promise<AffiliateRecord | null>;
  /** Throws CodeTakenError or AlreadyAffiliateError on a unique-key clash. */
  createAffiliate(input: NewAffiliate): Promise<AffiliateRecord>;
  setAffiliateStatus(
    id: string,
    input: { status: AffiliateStatus; reason: string | null; actorId: string; at: Date },
  ): Promise<AffiliateRecord>;
  listAffiliates(filter: AffiliateListFilter): Promise<{ rows: AffiliateListRow[]; total: number }>;

  /** Orders that carry the affiliate's code, placed since `since`. */
  countReferredOrdersSince(
    affiliateId: string,
    since: Date,
    db?: TransactionHandle,
  ): Promise<number>;
  /** Inserts the referral in `db` (the order's transaction). */
  createOrderReferral(input: NewOrderReferral, db: TransactionHandle): Promise<OrderReferralRecord>;

  // ── Earning (the sweep job) ──────────────────────────────────────────────
  /** ATTRIBUTED referrals with their order and affiliate, in id order after `afterId`. */
  openReferrals(limit: number, afterId?: string): Promise<OpenReferral[]>;
  /** Moves an ATTRIBUTED referral on; false when it had already moved. */
  closeReferral(
    id: string,
    status: Exclude<OrderReferralStatus, 'ATTRIBUTED'>,
    reason: string | null,
  ): Promise<boolean>;
  /** Points given and not taken back (Σ points − reversed), for one affiliate and/or since a date. */
  earnedPoints(filter: { affiliateId?: string; since?: Date }): Promise<number>;
  createCommission(input: NewCommission): Promise<CommissionRecord>;
  findCommissionByOrder(orderId: string): Promise<CommissionRecord | null>;
  /** PENDING ones due for release or whose order was cancelled, and AVAILABLE ones whose order was cancelled. */
  commissionsToSettle(now: Date, limit: number): Promise<CommissionToSettle[]>;
  /** Conditional move; `whenReversed` also requires reversedPoints unchanged. False when it had moved. */
  transitionCommission(
    id: string,
    from: readonly CommissionStatus[],
    to: CommissionStatus,
    data: {
      availableAt?: Date;
      closedAt?: Date;
      reason?: string | null;
      reversedPoints?: number;
      whenReversed?: number;
    },
  ): Promise<boolean>;
}

/** What earning needs to know about a referred order. */
export interface ReferredOrderFacts {
  status: string;
  paymentType: string;
  totalCents: number;
  directPaid: boolean;
  bnplDisbursed: boolean;
}

export interface OpenReferral extends OrderReferralRecord {
  /** Null when the order no longer exists. */
  order: ReferredOrderFacts | null;
  affiliate: { id: string; customerId: string; status: AffiliateStatus };
}

export type CommissionStatus = 'PENDING' | 'AVAILABLE' | 'CANCELLED' | 'REVERSED';

export interface CommissionRecord {
  id: string;
  orderId: string;
  orderReferralId: string;
  affiliateId: string;
  walletCustomerId: string;
  ruleVersion: number;
  ruleSnapshot: string;
  eligibleCents: number;
  points: number;
  reversedPoints: number;
  status: CommissionStatus;
  holdUntil: Date;
  availableAt: Date | null;
  closedAt: Date | null;
  reason: string | null;
  createdAt: Date;
}

export interface CommissionToSettle extends CommissionRecord {
  orderStatus: string | null;
}

export interface NewCommission {
  orderId: string;
  orderReferralId: string;
  affiliateId: string;
  walletCustomerId: string;
  ruleVersion: number;
  ruleSnapshot: string;
  eligibleCents: number;
  points: number;
  holdUntil: Date;
}
export const REFERRAL_STORE = Symbol('ReferralStore');

/** What referrals need to know about customers (loans, NPL flags, linked accounts). */
export interface CustomerDirectory {
  /** Every phone number linked to the customer's account(s), the customer's own first. */
  phonesOf(customerId: string): Promise<string[]>;
  /** Overdue is judged at the business as-of date (simulated date when set). */
  facts(phones: readonly string[]): Promise<CustomerFacts>;
  /** The name on the customer's bank account, title-cased, when one is known. */
  accountName(phones: readonly string[], customerId: string): Promise<string | null>;
}
export const CUSTOMER_DIRECTORY = Symbol('CustomerDirectory');
