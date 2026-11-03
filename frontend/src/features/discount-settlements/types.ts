/** Bank discount settlements, as the backend's discount-settlements module answers them. */

/** Where one bank discount stands (backend domain/settlement.ts). */
export type LineState =
  'PENDING_DELIVERY' | 'DUE' | 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'CANCELLED';

export type SettlementStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'VOID';

/** What the discounts list shows: one state or a group. */
export type LineView = LineState | 'FUNDED' | 'OUTSTANDING' | 'ATTENTION' | 'ALL';

export interface AmountCount {
  amount: number;
  count: number;
}

export type StateTotals = Record<LineState, AmountCount>;

/** What the signed-in person may do. */
export interface SettlementAccess {
  merchantUser: boolean;
  prepare: boolean;
  approve: boolean;
  recordPayment: boolean;
  void: boolean;
}

export interface MerchantTotals {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  totals: StateTotals;
  outstanding: AmountCount;
  /** Paid discounts whose order is no longer delivered. */
  toRecover: number;
  /** Discounts in an unpaid settlement whose order is no longer delivered. */
  blocked: number;
  oldestDueAt: string | null;
  lastPaidOn: string | null;
}

export interface DiscountTotals {
  discountRuleId: string;
  name: string;
  ruleStatus: string | null;
  orders: number;
  totals: StateTotals;
  funded: AmountCount;
  outstanding: AmountCount;
}

export interface Overview {
  period: { from: string | null; to: string | null };
  today: string;
  totals: StateTotals & {
    outstanding: AmountCount;
    funded: AmountCount;
    toRecover: number;
    blocked: number;
  };
  merchants: MerchantTotals[];
  discounts: DiscountTotals[];
  settlements: Partial<Record<SettlementStatus, AmountCount>>;
  access: SettlementAccess;
}

export interface BankDiscountLine {
  orderItemDiscountId: string;
  orderId: string;
  orderRef: string;
  orderDate: string;
  orderStatus: string | null;
  merchantId: string;
  merchantName: string;
  customer: string;
  channel: string;
  paymentType: string;
  itemName: string;
  quantity: number;
  discountRuleId: string;
  discountName: string;
  amount: number;
  state: LineState;
  settlement: {
    id: string;
    reference: string;
    status: SettlementStatus;
    paidOn: string | null;
    paymentReference: string | null;
  } | null;
  attention: boolean;
}

export interface LinesPage {
  items: BankDiscountLine[];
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
  lineCount: number;
  orderCount: number;
  amount: number;
  firstOrderAt: string;
  lastOrderAt: string;
  warnings: string[];
}

export interface DueList {
  cutoffDate: string;
  today: string;
  merchants: DueMerchant[];
  total: { amount: number; lineCount: number; merchants: number };
}

export interface Settlement {
  id: string;
  reference: string;
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  cutoffDate: string;
  firstOrderAt: string;
  lastOrderAt: string;
  lineCount: number;
  orderCount: number;
  amount: number;
  currency: string;
  status: SettlementStatus;
  note: string | null;
  preparedById: string;
  preparedByName: string | null;
  approvedById: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  paymentReference: string | null;
  paidOn: string | null;
  paidToAccount: string | null;
  paymentNote: string | null;
  paymentRecordedByName: string | null;
  paymentRecordedAt: string | null;
  voidedByName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
}

export interface SettlementList {
  items: Settlement[];
  total: number;
  amount: number;
  counts: Partial<Record<SettlementStatus, AmountCount>>;
  page: number;
  pageSize: number;
  access: SettlementAccess;
}

export interface SettlementLine {
  id: string;
  orderId: string;
  orderRef: string;
  orderStatus: string | null;
  discountName: string;
  itemName: string;
  quantity: number;
  orderDate: string;
  customer: string;
  paymentType: string;
  channel: string;
  amount: number;
  /** The order is no longer delivered. */
  attention: boolean;
}

export interface SettlementDetail {
  settlement: Settlement;
  lines: SettlementLine[];
  problems: string[];
  actions: { approve: boolean; recordPayment: boolean; void: boolean };
  approveNote: string | null;
}

export interface PrepareResult {
  created: Settlement[];
  skipped: Array<{ merchantId: string; merchantName: string | null; reason: string }>;
}

export interface ApproveResult {
  approved: Array<{ id: string; reference: string }>;
  refused: Array<{ id: string; reference: string | null; reason: string }>;
}

export interface PaymentRequest {
  reference: string;
  paidOn: string;
  paidToAccount: string;
  note?: string;
}
