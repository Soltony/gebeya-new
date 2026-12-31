import type { Visibility } from '#modules/discount-settlements/application/settlement.ports.js';
import type { NotOwedReason, PaymentState, PayoutStatus } from '../domain/payout.js';

/** Which YagoutPay payments a report covers. */
export interface PaymentFilter {
  visibility: Visibility;
  /** Payments made on YagoutPay's sandbox, or real ones: never both. */
  sandbox: boolean;
  merchantId?: string;
  states?: readonly PaymentState[];
  /** Paid from (inclusive) … to (exclusive). */
  from?: Date;
  to?: Date;
  /** Order, customer phone, merchant, or a reference of the payment or its payout. */
  search?: string;
  /** Only payments in a payout although the merchant is not owed them. */
  attentionOnly?: boolean;
}

/** One payment customers made on YagoutPay, and where its money stands now. */
export interface YagoutPayment {
  paymentId: string;
  orderId: string;
  orderStatus: string;
  paidAt: Date;
  merchantId: string;
  merchantName: string;
  /** The customer's phone. */
  customer: string;
  channel: string;
  /** Our reference for the payment, and YagoutPay's. */
  transactionRef: string;
  yagoutReference: string | null;
  /** What the customer paid with, by YagoutPay's code. */
  walletType: string | null;
  amount: number;
  state: PaymentState;
  /** Null when the merchant is owed it. */
  notOwed: NotOwedReason | null;
  /** The live payout it is in. */
  payout: {
    id: string;
    reference: string;
    status: PayoutStatus;
    paidOn: string | null;
    transferReference: string | null;
  } | null;
}

/** Amount and number of payments in each state. */
export type StateTotals = Record<PaymentState, { amount: number; count: number }>;

export interface MerchantTotals {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  totals: StateTotals;
  /** Paid to the merchant although it was not owed: money to recover. */
  toRecover: number;
  /** Payments in an unpaid payout that the merchant is not owed. */
  blocked: number;
  /** When the oldest due payment was made. */
  oldestDueAt: Date | null;
  /** Value date of the latest transfer recorded for the merchant (any period). */
  lastPaidOn: string | null;
}

/** What is due to one merchant for payments made up to a cut-off. */
export interface DueMerchant {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  merchantStatus: string;
  paymentCount: number;
  amount: number;
  firstPaidAt: Date;
  lastPaidAt: Date;
}

export interface PayoutRecord {
  id: string;
  reference: string;
  merchantId: string;
  merchantName: string;
  /** The merchant's branch now (branch staff see their branch's). */
  merchantBranchId: string | null;
  accountNumber: string | null;
  cutoffDate: string;
  firstPaidAt: Date;
  lastPaidAt: Date;
  paymentCount: number;
  amount: number;
  currency: string;
  /** Made of test payments: nothing to transfer. */
  sandbox: boolean;
  status: PayoutStatus;
  note: string | null;
  preparedById: string;
  approvedById: string | null;
  approvedAt: Date | null;
  transferReference: string | null;
  paidOn: string | null;
  paidToAccount: string | null;
  transferNote: string | null;
  transferRecordedById: string | null;
  transferRecordedAt: Date | null;
  voidedById: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A payment as a payout recorded it, and whether the merchant is still owed it. */
export interface PayoutLineRecord {
  id: string;
  paymentId: string;
  orderId: string;
  orderStatus: string;
  paidAt: Date;
  customer: string;
  channel: string;
  transactionRef: string;
  yagoutReference: string | null;
  walletType: string | null;
  amount: number;
  notOwed: NotOwedReason | null;
}

export interface PayoutFilter {
  visibility: Visibility;
  sandbox: boolean;
  statuses?: readonly PayoutStatus[];
  merchantId?: string;
  /** Reference, merchant, transfer reference or account number. */
  search?: string;
  /** Prepared from (inclusive) … to (exclusive). */
  from?: Date;
  to?: Date;
}

/** Changes a status move writes with it. */
export type PayoutChanges = Partial<
  Pick<
    PayoutRecord,
    | 'approvedById'
    | 'approvedAt'
    | 'transferReference'
    | 'paidOn'
    | 'paidToAccount'
    | 'transferNote'
    | 'transferRecordedById'
    | 'transferRecordedAt'
    | 'voidedById'
    | 'voidedAt'
    | 'voidReason'
  >
>;

export interface PreparePayoutInput {
  merchantId: string;
  sandbox: boolean;
  cutoffDate: string;
  /** Payments made before this instant (the end of the cut-off day). */
  cutoffEnd: Date;
  note: string | null;
  preparedById: string;
}

/** Thrown by prepare when another payout took some of the payments at the same moment. */
export class PaymentsTakenError extends Error {}

/** Thrown when recording a transfer reference another payout already has. */
export class TransferReferenceTakenError extends Error {}

export interface PayoutStore {
  /** Per merchant: the payments in each state, what to recover, the oldest due. */
  merchantTotals(filter: PaymentFilter): Promise<MerchantTotals[]>;
  /** The payments themselves, newest first, with their count and sum. */
  payments(
    filter: PaymentFilter,
    paging: { skip: number; take: number },
  ): Promise<{ items: YagoutPayment[]; total: number; amount: number }>;

  /** What is due to each merchant for payments made before `cutoffEnd` (merchants with something due). */
  due(filter: {
    visibility: Visibility;
    sandbox: boolean;
    cutoffEnd: Date;
  }): Promise<DueMerchant[]>;
  /**
   * One payout with every payment due to the merchant that was made before
   * `cutoffEnd`, in one transaction; null when nothing is due. Throws
   * PaymentsTakenError when another payout took some of them meanwhile.
   */
  prepare(input: PreparePayoutInput): Promise<PayoutRecord | null>;

  find(id: string): Promise<PayoutRecord | null>;
  /**
   * The payouts, newest first, with their count and sum. A void payout pays
   * nothing, so only a list of void ones adds them up.
   */
  list(
    filter: PayoutFilter,
    paging: { skip: number; take: number },
  ): Promise<{ items: PayoutRecord[]; total: number; amount: number }>;
  /** Payouts per status (the filter's statuses ignored). */
  countByStatus(
    filter: PayoutFilter,
  ): Promise<Partial<Record<PayoutStatus, { count: number; amount: number }>>>;
  /** What the payout covers, oldest payment first. */
  lines(payoutId: string): Promise<PayoutLineRecord[]>;

  /**
   * Moves the payout from `from` to `to` with the changes; null when it was no
   * longer in `from` (someone else moved it first). Voiding turns its lines off
   * in the same transaction. Throws TransferReferenceTakenError when the
   * transfer reference is recorded on another payout.
   */
  move(
    id: string,
    from: PayoutStatus,
    to: PayoutStatus,
    changes: PayoutChanges,
  ): Promise<PayoutRecord | null>;
  /** The payout a transfer reference is recorded on, if any (test payouts apart). */
  findByTransferReference(reference: string, sandbox: boolean): Promise<PayoutRecord | null>;

  merchant(id: string): Promise<{ id: string; name: string; branchId: string | null } | null>;
  /** Display names of staff accounts (full name, else phone number). */
  userNames(ids: readonly string[]): Promise<Map<string, string>>;
}
export const PAYOUT_STORE = Symbol('MerchantPayoutStore');
