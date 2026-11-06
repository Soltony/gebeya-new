import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';
import type { Balances, EntryType, GuardViolation, SourceType } from '../domain/ledger.js';
import type { PointsConfig } from '../domain/points-config.js';
import type { ExchangeRate } from '../domain/rate.js';
import type { RedemptionPaymentType } from '../domain/redemption.js';

export interface WalletRecord extends Balances {
  id: string;
  customerId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TransactionRecord {
  id: string;
  reference: string;
  idempotencyKey: string;
  walletId: string;
  type: EntryType;
  points: number;
  pendingDelta: number;
  availableDelta: number;
  reservedDelta: number;
  pendingAfter: number;
  availableAfter: number;
  reservedAfter: number;
  sourceType: SourceType;
  sourceId: string;
  ratePoints: number | null;
  rateBirrCents: number | null;
  /** The Birr value of redemption rows, in cents. */
  birrCents: number | null;
  status: string;
  note: string | null;
  createdById: string | null;
  approvedById: string | null;
  createdAt: Date;
}

/** One ledger entry to post. */
export interface PostEntry {
  customerId: string;
  type: EntryType;
  /** Positive; for ADJUST the sign says add (+) or remove (−). */
  points: number;
  /** One per business event: posting the same key twice posts once. */
  idempotencyKey: string;
  sourceType: SourceType;
  sourceId: string;
  rate?: ExchangeRate | null;
  birrCents?: number | null;
  note?: string | null;
  createdById?: string | null;
  approvedById?: string | null;
}

export interface PostResult {
  transaction: TransactionRecord;
  wallet: WalletRecord;
  /** The key was posted before: nothing changed, the first row is returned. */
  duplicate: boolean;
}

export class WalletNotFoundError extends Error {
  constructor(readonly customerId: string) {
    super('This customer has no points wallet yet.');
  }
}

/** Points can't be used on this order; `message` is shown to the customer as it is. */
export class RedemptionRefusedError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
    this.name = 'RedemptionRefusedError';
  }
}

/** A change would break a wallet guard (not enough points); nothing was written. */
export class InsufficientPointsError extends Error {
  constructor(
    readonly violation: GuardViolation,
    readonly balances: Balances,
  ) {
    super(violation);
  }
}

export interface ConfigVersionRecord {
  version: number;
  config: PointsConfig;
  createdById: string | null;
  approvedById: string | null;
  createdAt: Date | null;
}

export type RedemptionStatus = 'RESERVED' | 'REDEEMED' | 'RELEASED' | 'REFUNDED';

export interface RedemptionRecord {
  id: string;
  orderId: string;
  walletId: string;
  customerId: string;
  requestId: string;
  points: number;
  discountCents: number;
  ratePoints: number;
  rateBirrCents: number;
  configVersion: number;
  /** How the order is paid: POINTS when the points pay all of it. */
  paymentType: RedemptionPaymentType;
  status: RedemptionStatus;
  refundedPoints: number;
  closedAt: Date | null;
  createdAt: Date;
}

export interface NewRedemption {
  orderId: string;
  walletId: string;
  customerId: string;
  requestId: string;
  points: number;
  discountCents: number;
  rate: ExchangeRate;
  configVersion: number;
  /** How the order is paid: POINTS when the points pay all of it. */
  paymentType: RedemptionPaymentType;
}

/** A redemption whose order has moved on, for the sweep. */
export interface OpenRedemption extends RedemptionRecord {
  /** The order's status; null when the order is gone. */
  orderStatus: string | null;
}

export interface WalletListFilter {
  search?: string;
  page: number;
  pageSize: number;
}

export interface TransactionListFilter {
  customerId?: string;
  type?: EntryType;
  /** Matches the reference, the source id or the note. */
  search?: string;
  page: number;
  pageSize: number;
}

export interface LedgerTotals {
  wallets: number;
  pendingPoints: number;
  availablePoints: number;
  reservedPoints: number;
  totalEarned: number;
  totalRedeemed: number;
  totalReversed: number;
  totalAdjusted: number;
}

export interface WalletMismatch {
  customerId: string;
  fields: Array<keyof Balances>;
  wallet: Balances;
  ledger: Balances;
}

/**
 * A redemption that disagrees with its order: its discount differs from the
 * order's LOYALTY_POINTS rows, or its points were given back (RELEASED) while
 * the order is delivered, so the bank owes the merchant for points it did not get.
 */
export interface RedemptionMismatch {
  orderId: string;
  status: RedemptionStatus;
  /** The order's status; null when the order is gone. */
  orderStatus: string | null;
  redemptionCents: number;
  /** The LOYALTY_POINTS discounts on the order's lines. */
  orderDiscountCents: number;
}

export interface ReservedMismatch {
  customerId: string;
  walletReserved: number;
  openRedemptions: number;
}

export interface PointsStore {
  latestConfig(): Promise<ConfigVersionRecord | null>;
  listConfigVersions(): Promise<ConfigVersionRecord[]>;
  publishConfig(input: {
    config: PointsConfig;
    createdById: string;
    approvedById: string;
    changeRequestId: string | null;
  }): Promise<ConfigVersionRecord>;

  findWallet(customerId: string, db?: TransactionHandle): Promise<WalletRecord | null>;
  /** Creates the wallet when there is none. Call outside any transaction. */
  ensureWallet(customerId: string): Promise<WalletRecord>;
  /**
   * Posts one entry atomically: locks the wallet, returns the first row when
   * the key was posted before, checks the guards (InsufficientPointsError),
   * updates the balances and inserts the row. In `db` when given (the
   * caller's transaction), otherwise in the ambient or its own transaction.
   */
  post(entry: PostEntry, db?: TransactionHandle): Promise<PostResult>;
  listWallets(filter: WalletListFilter): Promise<{ rows: WalletRecord[]; total: number }>;
  listTransactions(
    filter: TransactionListFilter,
  ): Promise<{ rows: TransactionRecord[]; total: number }>;
  totals(): Promise<LedgerTotals>;

  createRedemption(input: NewRedemption, db?: TransactionHandle): Promise<RedemptionRecord>;
  findRedemptionByOrder(orderId: string, db?: TransactionHandle): Promise<RedemptionRecord | null>;
  findRedemptionByRequest(
    requestId: string,
    db?: TransactionHandle,
  ): Promise<RedemptionRecord | null>;
  /**
   * Moves a redemption from one of `from` to `to`; false when it was not in
   * `from` (someone else moved it). `whenRefunded` also requires the refunded
   * points to be unchanged, so two partial refunds can't both apply.
   */
  transitionRedemption(
    orderId: string,
    from: readonly RedemptionStatus[],
    to: RedemptionStatus,
    data?: { refundedPoints?: number; closedAt?: Date | null; whenRefunded?: number },
  ): Promise<boolean>;
  /** RESERVED redemptions whose order is delivered or cancelled, and REDEEMED ones whose order is cancelled. */
  redemptionsToSettle(limit: number): Promise<OpenRedemption[]>;

  walletMismatches(): Promise<WalletMismatch[]>;
  redemptionMismatches(): Promise<RedemptionMismatch[]>;
  reservedMismatches(): Promise<ReservedMismatch[]>;
}
export const POINTS_STORE = Symbol('PointsStore');

/** Runs work in one database transaction (joining an outer one), retrying a deadlock victim. */
export interface TransactionRunner {
  run<T>(work: () => Promise<T>): Promise<T>;
}
export const TRANSACTION_RUNNER = Symbol('PointsTransactionRunner');

/**
 * What other modules use of the wallet (referrals credit earnings; checkout
 * reserves and redeems). Implemented by PointsLedgerService.
 */
export interface PointsLedger {
  ensureWallet(customerId: string): Promise<void>;
  /** Posts in the ambient transaction when there is one. */
  post(entry: PostEntry): Promise<PostResult>;
}
export const POINTS_LEDGER = Symbol('PointsLedger');
