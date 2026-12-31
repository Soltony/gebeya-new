import type { AmountCount, SettlementStatus } from '@/features/discount-settlements/types';

/** Merchant payouts, as the backend's merchant-payouts module answers them. */

/** Where one YagoutPay payment stands (backend domain/payout.ts). */
export type PaymentState =
  'PENDING_DELIVERY' | 'DUE' | 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'REFUND';

/** A payout goes through the steps of a discount settlement. */
export type PayoutStatus = SettlementStatus;

/** Why the merchant is not owed a payment. */
export type NotOwedReason = 'NOT_DELIVERED' | 'ORDER_CANCELLED' | 'PAID_TWICE';

/** What the payments list shows: one state or a group. */
export type PaymentView = PaymentState | 'OUTSTANDING' | 'ATTENTION' | 'ALL';

export type StateTotals = Record<PaymentState, AmountCount>;

/** What the signed-in person may do. */
export interface PayoutAccess {
  merchantUser: boolean;
  prepare: boolean;
  approve: boolean;
  recordTransfer: boolean;
  void: boolean;
}

export interface MerchantTotals {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  totals: StateTotals;
  outstanding: AmountCount;
  /** Paid to the merchant although it was not owed. */
  toRecover: number;
  /** Payments in an unpaid payout that the merchant is not owed. */
  blocked: number;
  oldestDueAt: string | null;
  lastPaidOn: string | null;
}

export interface Overview {
  /** The server uses YagoutPay's sandbox: these are test payments. */
  sandbox: boolean;
  period: { from: string | null; to: string | null };
  today: string;
  totals: StateTotals & {
    /** Everything customers paid on YagoutPay. */
    collected: AmountCount;
    outstanding: AmountCount;
    toRecover: number;
    blocked: number;
  };
  merchants: MerchantTotals[];
  /** Every payout, whatever its period. */
  payouts: Partial<Record<PayoutStatus, AmountCount>>;
  access: PayoutAccess;
}

/** What the lists tell of a payment, on its own or in a payout. */
export interface PaymentFacts {
  paymentId: string;
  orderId: string;
  orderRef: string;
  orderStatus: string;
  paidAt: string;
  /** The customer's phone. */
  customer: string;
  channel: string;
  /** Our reference for the payment, and YagoutPay's. */
  transactionRef: string;
  yagoutReference: string | null;
  /** What the customer paid with, by YagoutPay's code. */
  walletType: string | null;
  amount: number;
  /** Null when the merchant is owed it. */
  notOwed: NotOwedReason | null;
}

export interface YagoutPayment extends PaymentFacts {
  merchantId: string;
  merchantName: string;
  state: PaymentState;
  /** The live payout it is in. */
  payout: {
    id: string;
    reference: string;
    status: PayoutStatus;
    paidOn: string | null;
    transferReference: string | null;
  } | null;
  /** In a payout although the merchant is not owed it. */
  attention: boolean;
}

export interface PaymentsPage {
  items: YagoutPayment[];
  total: number;
  amount: number;
  page: number;
  pageSize: number;
}

export interface DueMerchant {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  merchantStatus: string;
  paymentCount: number;
  amount: number;
  firstPaidAt: string;
  lastPaidAt: string;
  warnings: Array<'NO_ACCOUNT_NUMBER' | 'MERCHANT_NOT_ACTIVE'>;
}

export interface DueList {
  cutoffDate: string;
  today: string;
  merchants: DueMerchant[];
  total: { amount: number; paymentCount: number; merchants: number };
}

export interface Payout {
  id: string;
  reference: string;
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  cutoffDate: string;
  firstPaidAt: string;
  lastPaidAt: string;
  paymentCount: number;
  amount: number;
  currency: string;
  /** Made of test payments: nothing to transfer. */
  sandbox: boolean;
  status: PayoutStatus;
  note: string | null;
  preparedById: string;
  preparedByName: string | null;
  approvedById: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  transferReference: string | null;
  paidOn: string | null;
  paidToAccount: string | null;
  transferNote: string | null;
  transferRecordedByName: string | null;
  transferRecordedAt: string | null;
  voidedByName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
}

export interface PayoutList {
  items: Payout[];
  total: number;
  amount: number;
  counts: Partial<Record<PayoutStatus, AmountCount>>;
  page: number;
  pageSize: number;
  access: PayoutAccess;
}

export interface PayoutDetail {
  payout: Payout;
  lines: Array<PaymentFacts & { id: string }>;
  /** Payments the merchant is not owed, by reason, with their orders. */
  problems: Array<{ reason: NotOwedReason; orders: string[] }>;
  actions: { approve: boolean; recordTransfer: boolean; void: boolean };
  /** The signed-in person may approve payouts, but prepared this one. */
  needsAnotherApprover: boolean;
}

export interface PrepareResult {
  created: Payout[];
  skipped: Array<{ merchantId: string; merchantName: string | null; reason: string }>;
}

export interface ApproveResult {
  approved: Array<{ id: string; reference: string }>;
  refused: Array<{ id: string; reference: string | null; reason: string }>;
}

export interface TransferRequest {
  reference: string;
  paidOn: string;
  paidToAccount: string;
  note?: string;
}
