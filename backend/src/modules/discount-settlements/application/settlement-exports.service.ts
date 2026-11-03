import { Inject, Injectable } from '@nestjs/common';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { refused } from '#modules/gebeya-core/application/gebeya-error.js';
import { orderChannelLabel } from '#modules/marketplace/domain/order-status.js';
import {
  LINE_STATE_LABELS,
  SETTLEMENT_STATUS_LABELS,
  addisDateTime,
  addisDay,
  paymentTypeLabel,
  sumAmounts,
} from '../domain/settlement.js';
import {
  SETTLEMENT_STORE,
  WORKBOOK_WRITER,
  type BankDiscountLine,
  type SheetSpec,
  type SettlementStore,
  type WorkbookFile,
  type WorkbookWriter,
} from './settlement.ports.js';
import {
  SettlementService,
  type LinesQuery,
  type PeriodQuery,
  type SettlementListQuery,
  type SettlementView,
} from './settlement.service.js';

/** The most rows one export carries (the screen pages through more). */
const MAX_ROWS = 100_000;
const PAGE = 2_000;

const day = (at: Date | null | undefined) => (at ? addisDay(at) : '');
const dateTime = (at: Date | null | undefined) => (at ? addisDateTime(at) : '');
const periodLabel = (query: PeriodQuery) =>
  query.from || query.to ? `${query.from ?? 'the start'} to ${query.to ?? 'today'}` : 'All orders';

/** Excel workbooks of the reports, the settlements and one settlement's statement. */
@Injectable()
export class SettlementExports {
  constructor(
    private readonly settlements: SettlementService,
    @Inject(SETTLEMENT_STORE) private readonly store: SettlementStore,
    @Inject(WORKBOOK_WRITER) private readonly writer: WorkbookWriter,
  ) {}

  /** Totals per merchant and per discount. */
  async overview(actor: GebeyaActor, query: PeriodQuery): Promise<WorkbookFile> {
    const data = await this.settlements.overview(actor, query);
    const t = data.totals;
    type MerchantRow = (typeof data.merchants)[number];
    type DiscountRow = (typeof data.discounts)[number];
    const summary: SheetSpec<[string, number, number]> = {
      name: 'Summary',
      heading: [
        ['Bank discount settlements', ''],
        ['Orders placed', periodLabel(query)],
        ['Generated', addisDateTime(new Date())],
      ],
      columns: [
        { header: 'Bank discounts', value: (r) => r[0], width: 34 },
        { header: 'Discounts', value: (r) => r[1] },
        { header: 'Amount (ETB)', value: (r) => r[2], money: true, width: 18 },
      ],
      rows: [
        ['Funded by the bank', t.funded.count, t.funded.amount],
        ['Not delivered yet', t.PENDING_DELIVERY.count, t.PENDING_DELIVERY.amount],
        ['Due, not in a settlement', t.DUE.count, t.DUE.amount],
        ['In settlements awaiting approval', t.PENDING_APPROVAL.count, t.PENDING_APPROVAL.amount],
        ['Approved, to pay', t.APPROVED.count, t.APPROVED.amount],
        ['Outstanding (owed, not paid)', t.outstanding.count, t.outstanding.amount],
        ['Paid', t.PAID.count, t.PAID.amount],
        ['Paid, order no longer delivered (to recover)', 0, t.toRecover],
        ['Cancelled orders (nothing owed)', t.CANCELLED.count, t.CANCELLED.amount],
      ],
    };
    const merchants: SheetSpec<MerchantRow> = {
      name: 'By merchant',
      columns: [
        { header: 'Merchant', value: (r) => r.merchantName, width: 30 },
        { header: 'Account number', value: (r) => r.accountNumber ?? '', width: 18 },
        {
          header: 'Not delivered yet',
          value: (r) => r.totals.PENDING_DELIVERY.amount,
          money: true,
        },
        { header: 'Due', value: (r) => r.totals.DUE.amount, money: true },
        {
          header: 'Awaiting approval',
          value: (r) => r.totals.PENDING_APPROVAL.amount,
          money: true,
        },
        { header: 'Approved, to pay', value: (r) => r.totals.APPROVED.amount, money: true },
        { header: 'Outstanding', value: (r) => r.outstanding.amount, money: true },
        { header: 'Paid', value: (r) => r.totals.PAID.amount, money: true },
        { header: 'To recover', value: (r) => r.toRecover, money: true },
        { header: 'Oldest due order', value: (r) => day(r.oldestDueAt) },
        { header: 'Last paid on', value: (r) => r.lastPaidOn ?? '' },
      ],
      rows: data.merchants,
      footer: {
        Merchant: 'Total',
        'Not delivered yet': t.PENDING_DELIVERY.amount,
        Due: t.DUE.amount,
        'Awaiting approval': t.PENDING_APPROVAL.amount,
        'Approved, to pay': t.APPROVED.amount,
        Outstanding: t.outstanding.amount,
        Paid: t.PAID.amount,
        'To recover': t.toRecover,
      },
    };
    const discounts: SheetSpec<DiscountRow> = {
      name: 'By discount',
      columns: [
        { header: 'Discount', value: (r) => r.name, width: 30 },
        {
          header: 'Discount now',
          value: (r) => (r.ruleStatus ? r.ruleStatus.toLowerCase() : 'removed'),
        },
        { header: 'Orders', value: (r) => r.orders },
        { header: 'Funded by the bank', value: (r) => r.funded.amount, money: true },
        {
          header: 'Not delivered yet',
          value: (r) => r.totals.PENDING_DELIVERY.amount,
          money: true,
        },
        { header: 'Due', value: (r) => r.totals.DUE.amount, money: true },
        {
          header: 'In settlements',
          value: (r) => sumAmounts([r.totals.PENDING_APPROVAL.amount, r.totals.APPROVED.amount]),
          money: true,
        },
        { header: 'Paid', value: (r) => r.totals.PAID.amount, money: true },
        { header: 'Outstanding', value: (r) => r.outstanding.amount, money: true },
      ],
      rows: data.discounts,
    };
    return this.writer.write(`Bank_discounts_summary_${addisDay(new Date())}.xlsx`, [
      summary,
      merchants,
      discounts,
    ]);
  }

  /** Every bank discount the filters cover, one row per order line. */
  async lines(
    actor: GebeyaActor,
    query: Omit<LinesQuery, 'page' | 'pageSize'>,
  ): Promise<WorkbookFile> {
    const rows: Array<BankDiscountLine & { orderRef: string }> = [];
    for (let page = 1; rows.length < MAX_ROWS; page += 1) {
      const result = await this.settlements.lines(actor, { ...query, page, pageSize: PAGE });
      rows.push(...result.items);
      if (result.items.length < PAGE || rows.length >= result.total) break;
    }
    if (!rows.length) throw refused('No bank discounts match these filters.');
    const sheet: SheetSpec<(typeof rows)[number]> = {
      name: 'Bank discounts',
      heading: [
        ['Bank discounts on orders', periodLabel(query)],
        ['Generated', addisDateTime(new Date())],
      ],
      columns: [
        { header: 'Order date', value: (r) => dateTime(r.orderDate), width: 17 },
        { header: 'Order', value: (r) => r.orderRef },
        { header: 'Order ID', value: (r) => r.orderId, width: 28 },
        { header: 'Merchant', value: (r) => r.merchantName, width: 26 },
        { header: 'Customer phone', value: (r) => r.customer, width: 16 },
        { header: 'Channel', value: (r) => orderChannelLabel(r.channel) },
        { header: 'Payment', value: (r) => paymentTypeLabel(r.paymentType) },
        { header: 'Item', value: (r) => r.itemName, width: 28 },
        { header: 'Qty', value: (r) => r.quantity, width: 6 },
        { header: 'Discount', value: (r) => r.discountName, width: 24 },
        { header: 'Bank discount (ETB)', value: (r) => r.amount, money: true, width: 18 },
        { header: 'Status', value: (r) => LINE_STATE_LABELS[r.state] },
        { header: 'Settlement', value: (r) => r.settlement?.reference ?? '', width: 20 },
        { header: 'Paid on', value: (r) => r.settlement?.paidOn ?? '' },
        {
          header: 'Transfer reference',
          value: (r) => r.settlement?.paymentReference ?? '',
          width: 20,
        },
        {
          header: 'Attention',
          value: (r) =>
            r.attention
              ? r.state === 'PAID'
                ? 'Paid, order no longer delivered: recover'
                : 'Order no longer delivered: void the settlement'
              : '',
          width: 30,
        },
      ],
      rows,
      footer: {
        'Order date': 'Total',
        'Bank discount (ETB)': sumAmounts(rows.map((r) => r.amount)),
      },
    };
    return this.writer.write(`Bank_discounts_${addisDay(new Date())}.xlsx`, [sheet]);
  }

  /** The settlements the filters cover; the approved ones are the business team's list to pay. */
  async settlementList(
    actor: GebeyaActor,
    query: Omit<SettlementListQuery, 'page' | 'pageSize'>,
  ): Promise<WorkbookFile> {
    const filter = this.settlements.settlementFilter(actor, query);
    const items: SettlementView[] = [];
    for (let skip = 0; skip < MAX_ROWS; skip += PAGE) {
      const page = await this.store.list(filter, { skip, take: PAGE });
      items.push(...(await this.settlements.views(page.items)));
      if (page.items.length < PAGE) break;
    }
    if (!items.length) throw refused('No settlements match these filters.');
    const toPay = query.status === 'APPROVED';
    const sheet: SheetSpec<SettlementView> = {
      name: toPay ? 'To pay' : 'Settlements',
      heading: [
        [
          toPay ? 'Bank discount settlements approved for payment' : 'Bank discount settlements',
          '',
        ],
        ['Generated', addisDateTime(new Date())],
      ],
      columns: [
        { header: 'Settlement', value: (s) => s.reference, width: 20 },
        { header: 'Merchant', value: (s) => s.merchantName, width: 28 },
        { header: 'Account number', value: (s) => s.accountNumber ?? '', width: 18 },
        { header: 'Amount (ETB)', value: (s) => s.amount, money: true, width: 16 },
        { header: 'Status', value: (s) => SETTLEMENT_STATUS_LABELS[s.status] },
        { header: 'Orders up to', value: (s) => s.cutoffDate },
        { header: 'First order', value: (s) => day(s.firstOrderAt) },
        { header: 'Last order', value: (s) => day(s.lastOrderAt) },
        { header: 'Orders', value: (s) => s.orderCount },
        { header: 'Discounts', value: (s) => s.lineCount },
        { header: 'Prepared by', value: (s) => s.preparedByName ?? '', width: 22 },
        { header: 'Prepared at', value: (s) => dateTime(s.createdAt), width: 17 },
        { header: 'Approved by', value: (s) => s.approvedByName ?? '', width: 22 },
        { header: 'Approved at', value: (s) => dateTime(s.approvedAt), width: 17 },
        { header: 'Paid on', value: (s) => s.paidOn ?? '' },
        { header: 'Transfer reference', value: (s) => s.paymentReference ?? '', width: 20 },
        { header: 'Paid into account', value: (s) => s.paidToAccount ?? '', width: 18 },
        { header: 'Payment recorded by', value: (s) => s.paymentRecordedByName ?? '', width: 22 },
        { header: 'Voided by', value: (s) => s.voidedByName ?? '', width: 22 },
        { header: 'Void reason', value: (s) => s.voidReason ?? '', width: 30 },
        { header: 'Note', value: (s) => s.note ?? '', width: 30 },
      ],
      rows: items,
      footer: { Settlement: 'Total', 'Amount (ETB)': sumAmounts(items.map((s) => s.amount)) },
    };
    return this.writer.write(
      `${toPay ? 'Discount_settlements_to_pay' : 'Discount_settlements'}_${addisDay(new Date())}.xlsx`,
      [sheet],
    );
  }

  /** One settlement: what it pays, to whom, and every discount in it. */
  async statement(actor: GebeyaActor, id: string): Promise<WorkbookFile> {
    const detail = await this.settlements.detail(actor, id);
    const s = detail.settlement;
    type Line = (typeof detail.lines)[number];
    const sheet: SheetSpec<Line> = {
      name: 'Statement',
      heading: [
        ['Bank discount settlement', s.reference],
        ['Merchant', s.merchantName],
        ['Account number', s.accountNumber ?? ''],
        [
          'Orders placed',
          `${day(s.firstOrderAt)} to ${day(s.lastOrderAt)} (up to ${s.cutoffDate})`,
        ],
        ['Orders / discounts', `${s.orderCount} / ${s.lineCount}`],
        ['Amount (ETB)', s.amount],
        ['Status', SETTLEMENT_STATUS_LABELS[s.status]],
        ['Prepared', `${dateTime(s.createdAt)} by ${s.preparedByName ?? '—'}`],
        ['Approved', s.approvedAt ? `${dateTime(s.approvedAt)} by ${s.approvedByName ?? '—'}` : ''],
        [
          'Paid',
          s.paidOn
            ? `${s.paidOn}, transfer ${s.paymentReference ?? ''} into ${s.paidToAccount ?? ''}`
            : '',
        ],
        ...(s.status === 'VOID'
          ? ([
              [
                'Voided',
                `${dateTime(s.voidedAt)} by ${s.voidedByName ?? '—'}: ${s.voidReason ?? ''}`,
              ],
            ] as Array<[string, unknown]>)
          : []),
        ...detail.problems.map((problem): [string, unknown] => ['Attention', problem]),
      ],
      columns: [
        { header: 'Order date', value: (l) => dateTime(l.orderDate), width: 17 },
        { header: 'Order', value: (l) => l.orderRef },
        { header: 'Order ID', value: (l) => l.orderId, width: 28 },
        { header: 'Customer phone', value: (l) => l.customer, width: 16 },
        { header: 'Channel', value: (l) => orderChannelLabel(l.channel) },
        { header: 'Payment', value: (l) => paymentTypeLabel(l.paymentType) },
        { header: 'Item', value: (l) => l.itemName, width: 28 },
        { header: 'Qty', value: (l) => l.quantity, width: 6 },
        { header: 'Discount', value: (l) => l.discountName, width: 24 },
        { header: 'Bank discount (ETB)', value: (l) => l.amount, money: true, width: 18 },
      ],
      rows: detail.lines,
      footer: { 'Order date': 'Total', 'Bank discount (ETB)': s.amount },
    };
    return this.writer.write(`Settlement_${s.reference}.xlsx`, [sheet]);
  }
}
