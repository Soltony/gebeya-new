import type { LineState, SettlementStatus } from '../domain/settlement.js';

/** Whose figures a caller sees: a merchant user its merchant's, branch staff their branch's merchants'. */
export interface Visibility {
  merchantId: string | null;
  branchId: string | null;
}

/** Which bank discounts a report covers. */
export interface LineFilter {
  visibility: Visibility;
  merchantId?: string;
  discountRuleId?: string;
  states?: readonly LineState[];
  /** Orders placed from (inclusive) … to (exclusive). */
  from?: Date;
  to?: Date;
  /** Order reference, customer phone, item, discount name or settlement reference. */
  search?: string;
  /** Only discounts in a settlement whose order is no longer delivered. */
  attentionOnly?: boolean;
}

/** One bank discount on one order line, where it stands now. */
export interface BankDiscountLine {
  orderItemDiscountId: string;
  orderId: string;
  orderDate: Date;
  /** The order's status now; null when the order no longer exists. */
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
  /** In a settlement while its order is no longer delivered. */
  attention: boolean;
}

/** Amount and number of discounts in each state. */
export type StateTotals = Record<LineState, { amount: number; count: number }>;

export interface MerchantTotals {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  totals: StateTotals;
  /** Paid discounts whose order is no longer delivered: money to recover. */
  toRecover: number;
  /** Discounts in an unpaid settlement whose order is no longer delivered. */
  blocked: number;
  /** The oldest order with a due discount. */
  oldestDueAt: Date | null;
  /** Value date of the latest payment recorded for the merchant (any period). */
  lastPaidOn: string | null;
}

export interface DiscountTotals {
  discountRuleId: string;
  name: string;
  /** The discount as it is now (ACTIVE, INACTIVE); null once it was removed. */
  ruleStatus: string | null;
  /** Orders that got it (cancelled ones left out). */
  orders: number;
  totals: StateTotals;
}

/** What is due to one merchant for orders placed up to a cut-off. */
export interface DueMerchant {
  merchantId: string;
  merchantName: string;
  accountNumber: string | null;
  merchantStatus: string;
  lineCount: number;
  orderCount: number;
  amount: number;
  firstOrderAt: Date;
  lastOrderAt: Date;
}

export interface SettlementRecord {
  id: string;
  reference: string;
  merchantId: string;
  merchantName: string;
  /** The merchant's branch now (branch staff see their branch's). */
  merchantBranchId: string | null;
  accountNumber: string | null;
  cutoffDate: string;
  firstOrderAt: Date;
  lastOrderAt: Date;
  lineCount: number;
  orderCount: number;
  amount: number;
  currency: string;
  status: SettlementStatus;
  note: string | null;
  preparedById: string;
  approvedById: string | null;
  approvedAt: Date | null;
  paymentReference: string | null;
  paidOn: string | null;
  paidToAccount: string | null;
  paymentNote: string | null;
  paymentRecordedById: string | null;
  paymentRecordedAt: Date | null;
  voidedById: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SettlementLineRecord {
  id: string;
  orderItemDiscountId: string;
  orderId: string;
  /** The order's status now; null when the order no longer exists. */
  orderStatus: string | null;
  discountRuleId: string;
  discountName: string;
  itemName: string;
  quantity: number;
  orderDate: Date;
  customer: string;
  paymentType: string;
  channel: string;
  amount: number;
}

export interface SettlementFilter {
  visibility: Visibility;
  statuses?: readonly SettlementStatus[];
  merchantId?: string;
  /** Reference, merchant, transfer reference or account number. */
  search?: string;
  /** Prepared from (inclusive) … to (exclusive). */
  from?: Date;
  to?: Date;
}

/** Changes a status move writes with it. */
export type SettlementChanges = Partial<
  Pick<
    SettlementRecord,
    | 'approvedById'
    | 'approvedAt'
    | 'paymentReference'
    | 'paidOn'
    | 'paidToAccount'
    | 'paymentNote'
    | 'paymentRecordedById'
    | 'paymentRecordedAt'
    | 'voidedById'
    | 'voidedAt'
    | 'voidReason'
  >
>;

export interface PrepareInput {
  merchantId: string;
  cutoffDate: string;
  /** Orders placed before this instant (the end of the cut-off day). */
  cutoffEnd: Date;
  note: string | null;
  preparedById: string;
}

/** Thrown by prepare when another settlement took some of the discounts at the same moment. */
export class DiscountsTakenError extends Error {}

/** Thrown when recording a transfer reference another settlement already has. */
export class PaymentReferenceTakenError extends Error {}

export interface SettlementStore {
  /** Per merchant: the bank discounts in each state, what to recover, the oldest due. */
  merchantTotals(filter: LineFilter): Promise<MerchantTotals[]>;
  /** Per discount: the bank discounts in each state and the orders that got them. */
  discountTotals(filter: LineFilter): Promise<DiscountTotals[]>;
  /** The discounts themselves, newest order first, with their count and sum. */
  lines(
    filter: LineFilter,
    paging: { skip: number; take: number },
  ): Promise<{ items: BankDiscountLine[]; total: number; amount: number }>;

  /** What is due to each merchant for orders placed before `cutoffEnd` (merchants with something due). */
  due(
    visibility: Visibility,
    cutoffEnd: Date,
    merchantIds?: readonly string[],
  ): Promise<DueMerchant[]>;
  /**
   * One settlement with every discount due to the merchant for orders placed
   * before `cutoffEnd`, in one transaction; null when nothing is due. Throws
   * DiscountsTakenError when another settlement took some of them meanwhile.
   */
  prepare(input: PrepareInput): Promise<SettlementRecord | null>;

  find(id: string): Promise<SettlementRecord | null>;
  findMany(ids: readonly string[]): Promise<SettlementRecord[]>;
  list(
    filter: SettlementFilter,
    paging: { skip: number; take: number },
  ): Promise<{ items: SettlementRecord[]; total: number; amount: number }>;
  /** Settlements per status (the filter's statuses ignored). */
  countByStatus(
    filter: SettlementFilter,
  ): Promise<Partial<Record<SettlementStatus, { count: number; amount: number }>>>;
  settlementLines(id: string): Promise<SettlementLineRecord[]>;
  /** Orders of the settlement that are no longer delivered. */
  undeliveredOrders(id: string): Promise<Array<{ orderId: string; status: string | null }>>;

  /**
   * Moves the settlement from `from` to `to` with the changes; null when it was
   * no longer in `from` (someone else moved it first). Voiding turns its lines
   * off in the same transaction. Throws PaymentReferenceTakenError when the
   * transfer reference is recorded on another settlement.
   */
  move(
    id: string,
    from: SettlementStatus,
    to: SettlementStatus,
    changes: SettlementChanges,
  ): Promise<SettlementRecord | null>;
  /** The settlement a transfer reference is recorded on, if any. */
  findByPaymentReference(reference: string): Promise<SettlementRecord | null>;

  merchant(id: string): Promise<{
    id: string;
    name: string;
    branchId: string | null;
    accountNumber: string | null;
  } | null>;
  /** Display names of staff accounts (full name, else phone number). */
  userNames(ids: readonly string[]): Promise<Map<string, string>>;
}
export const SETTLEMENT_STORE = Symbol('DiscountSettlementStore');

/** A workbook the screens download, as the BFF streams it. */
export interface WorkbookFile {
  filename: string;
  contentType: string;
  /** base64 */
  content: string;
  size: number;
}

export interface SheetColumn<T> {
  header: string;
  // A method, so a sheet of any row type is a SheetSpec<unknown>.
  value(row: T): unknown;
  money?: boolean;
  width?: number;
}

/** One worksheet: a few lines of heading (label, value) above a table. */
export interface SheetSpec<T> {
  name: string;
  heading?: Array<[string, unknown]>;
  columns: SheetColumn<T>[];
  rows: T[];
  /** A last row under the table, e.g. the total. */
  footer?: Record<string, unknown>;
}

/** Writes simple Excel workbooks (exceljs in infrastructure). */
export interface WorkbookWriter {
  write(filename: string, sheets: SheetSpec<unknown>[]): Promise<WorkbookFile>;
}
export const WORKBOOK_WRITER = Symbol('DiscountSettlementWorkbookWriter');
