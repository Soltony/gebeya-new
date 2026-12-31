import { Inject, Injectable } from '@nestjs/common';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  WORKBOOK_WRITER,
  type SheetSpec,
  type WorkbookFile,
  type WorkbookWriter,
} from '#modules/discount-settlements/application/settlement.ports.js';
import {
  addisDateTime,
  addisDay,
  sumAmounts,
} from '#modules/discount-settlements/domain/settlement.js';
import { orderChannelLabel, orderStatusCopy } from '#modules/marketplace/domain/order-status.js';
import { paidWithLabel } from '#modules/yagout-checkout/domain/checkout.js';
import {
  PAYMENT_STATE_LABELS,
  PAYOUT_STATUS_LABELS,
  notOwedMessage,
  type NotOwedReason,
} from '../domain/payout.js';
import { PAYOUT_STORE, type PayoutStore } from './payout.ports.js';
import {
  PayoutService,
  type PaymentsQuery,
  type PayoutListQuery,
  type PayoutView,
  type PeriodQuery,
  type YagoutPaymentView,
} from './payout.service.js';

/** The most rows one export carries (the screen pages through more). */
const MAX_ROWS = 100_000;
const PAGE = 2_000;

const NOT_OWED_LABELS: Record<NotOwedReason, string> = {
  NOT_DELIVERED: 'Order not delivered',
  ORDER_CANCELLED: 'Order cancelled',
  PAID_TWICE: 'Order paid twice',
};

const day = (at: Date | null) => (at ? addisDay(at) : '');
const dateTime = (at: Date | null) => (at ? addisDateTime(at) : '');
const periodLabel = (query: PeriodQuery) =>
  query.from || query.to
    ? `${query.from ?? 'the start'} to ${query.to ?? 'today'}`
    : 'All payments';

/**
 * Excel workbooks of the reports, the payouts and one payout's statement. Those
 * of test payments say so in their name and first line: they leave the screen
 * and its warning behind.
 */
@Injectable()
export class PayoutExports {
  constructor(
    private readonly payouts: PayoutService,
    @Inject(PAYOUT_STORE) private readonly store: PayoutStore,
    @Inject(WORKBOOK_WRITER) private readonly writer: WorkbookWriter,
  ) {}

  /** Totals, and what each merchant is owed. */
  async overview(actor: GebeyaActor, query: PeriodQuery): Promise<WorkbookFile> {
    const data = await this.payouts.overview(actor, query);
    const t = data.totals;
    type MerchantRow = (typeof data.merchants)[number];
    const summary: SheetSpec<[label: string, count: number | string, amount: number]> = {
      name: 'Summary',
      heading: this.heading('Merchant payouts', '', ['Payments made', periodLabel(query)]),
      columns: [
        { header: 'YagoutPay payments', value: (r) => r[0], width: 42 },
        { header: 'Payments', value: (r) => r[1] },
        { header: 'Amount (ETB)', value: (r) => r[2], money: true, width: 18 },
      ],
      rows: [
        ['Paid by customers', t.collected.count, t.collected.amount],
        ['Not delivered yet', t.PENDING_DELIVERY.count, t.PENDING_DELIVERY.amount],
        ['Due, not in a payout', t.DUE.count, t.DUE.amount],
        ['In payouts awaiting approval', t.PENDING_APPROVAL.count, t.PENDING_APPROVAL.amount],
        ['Approved, to pay', t.APPROVED.count, t.APPROVED.amount],
        ['Outstanding (owed to merchants, not paid)', t.outstanding.count, t.outstanding.amount],
        ['Paid to merchants', t.PAID.count, t.PAID.amount],
        ['Paid to merchants but not owed (to recover)', '', t.toRecover],
        ['Back to customers (cancelled or paid twice)', t.REFUND.count, t.REFUND.amount],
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
        { header: 'Back to customers', value: (r) => r.totals.REFUND.amount, money: true },
        { header: 'Oldest due payment', value: (r) => day(r.oldestDueAt) },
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
        'Back to customers': t.REFUND.amount,
      },
    };
    return this.write('Merchant_payouts_summary', [summary, merchants]);
  }

  /** Every YagoutPay payment the filters cover. */
  async payments(
    actor: GebeyaActor,
    query: Omit<PaymentsQuery, 'page' | 'pageSize'>,
  ): Promise<WorkbookFile> {
    const rows: YagoutPaymentView[] = [];
    for (let page = 1; rows.length < MAX_ROWS; page += 1) {
      const result = await this.payouts.payments(actor, { ...query, page, pageSize: PAGE });
      rows.push(...result.items);
      if (result.items.length < PAGE || rows.length >= result.total) break;
    }
    if (!rows.length) throw refused('No payments match these filters.');
    const sheet: SheetSpec<YagoutPaymentView> = {
      name: 'YagoutPay payments',
      heading: this.heading('Payments customers made on YagoutPay', periodLabel(query)),
      columns: [
        { header: 'Paid at', value: (p) => dateTime(p.paidAt), width: 17 },
        { header: 'Order', value: (p) => p.orderRef },
        { header: 'Order ID', value: (p) => p.orderId, width: 28 },
        { header: 'Order status', value: (p) => orderStatusCopy(p.orderStatus).label, width: 20 },
        { header: 'Merchant', value: (p) => p.merchantName, width: 26 },
        { header: 'Customer phone', value: (p) => p.customer, width: 16 },
        { header: 'Channel', value: (p) => orderChannelLabel(p.channel) },
        { header: 'Paid with', value: (p) => paidWithLabel(p.walletType) ?? '', width: 20 },
        { header: 'Our reference', value: (p) => p.transactionRef, width: 16 },
        { header: 'YagoutPay reference', value: (p) => p.yagoutReference ?? '', width: 38 },
        { header: 'Amount (ETB)', value: (p) => p.amount, money: true, width: 16 },
        { header: 'Status', value: (p) => PAYMENT_STATE_LABELS[p.state], width: 20 },
        {
          header: 'Not owed because',
          value: (p) => (p.notOwed ? NOT_OWED_LABELS[p.notOwed] : ''),
          width: 20,
        },
        { header: 'Payout', value: (p) => p.payout?.reference ?? '', width: 20 },
        { header: 'Paid on', value: (p) => p.payout?.paidOn ?? '' },
        {
          header: 'Transfer reference',
          value: (p) => p.payout?.transferReference ?? '',
          width: 20,
        },
        {
          header: 'Attention',
          value: (p) =>
            !p.attention
              ? ''
              : p.state === 'PAID'
                ? 'Paid but not owed: recover'
                : 'Not owed: void the payout',
          width: 28,
        },
      ],
      rows,
      footer: { 'Paid at': 'Total', 'Amount (ETB)': sumAmounts(rows.map((p) => p.amount)) },
    };
    return this.write('YagoutPay_payments', [sheet]);
  }

  /** The payouts the filters cover; the approved ones are the business team's list to pay. */
  async payoutList(
    actor: GebeyaActor,
    query: Omit<PayoutListQuery, 'page' | 'pageSize'>,
  ): Promise<WorkbookFile> {
    const filter = this.payouts.payoutFilter(actor, query);
    const items: PayoutView[] = [];
    for (let skip = 0; skip < MAX_ROWS; skip += PAGE) {
      const page = await this.store.list(filter, { skip, take: PAGE });
      items.push(...(await this.payouts.views(page.items)));
      if (page.items.length < PAGE) break;
    }
    if (!items.length) throw refused('No payouts match these filters.');
    const toPay = query.status === 'APPROVED';
    // As on the screen: a void payout pays nothing, so only a list of void ones adds them up.
    const summed = query.status ? items : items.filter((p) => p.status !== 'VOID');
    const sheet: SheetSpec<PayoutView> = {
      name: toPay ? 'To pay' : 'Payouts',
      heading: this.heading(toPay ? 'Merchant payouts approved for transfer' : 'Merchant payouts'),
      columns: [
        { header: 'Payout', value: (p) => p.reference, width: 20 },
        { header: 'Merchant', value: (p) => p.merchantName, width: 28 },
        { header: 'Account number', value: (p) => p.accountNumber ?? '', width: 18 },
        { header: 'Amount (ETB)', value: (p) => p.amount, money: true, width: 16 },
        { header: 'Status', value: (p) => PAYOUT_STATUS_LABELS[p.status] },
        { header: 'Payments up to', value: (p) => p.cutoffDate },
        { header: 'First payment', value: (p) => day(p.firstPaidAt) },
        { header: 'Last payment', value: (p) => day(p.lastPaidAt) },
        { header: 'Payments', value: (p) => p.paymentCount },
        { header: 'Prepared by', value: (p) => p.preparedByName ?? '', width: 22 },
        { header: 'Prepared at', value: (p) => dateTime(p.createdAt), width: 17 },
        { header: 'Approved by', value: (p) => p.approvedByName ?? '', width: 22 },
        { header: 'Approved at', value: (p) => dateTime(p.approvedAt), width: 17 },
        { header: 'Paid on', value: (p) => p.paidOn ?? '' },
        { header: 'Transfer reference', value: (p) => p.transferReference ?? '', width: 20 },
        { header: 'Paid into account', value: (p) => p.paidToAccount ?? '', width: 18 },
        {
          header: 'Transfer recorded by',
          value: (p) => p.transferRecordedByName ?? '',
          width: 22,
        },
        { header: 'Transfer note', value: (p) => p.transferNote ?? '', width: 30 },
        { header: 'Voided by', value: (p) => p.voidedByName ?? '', width: 22 },
        { header: 'Void reason', value: (p) => p.voidReason ?? '', width: 30 },
        { header: 'Note', value: (p) => p.note ?? '', width: 30 },
      ],
      rows: items,
      footer: {
        Payout: summed.length < items.length ? 'Total, void ones not counted' : 'Total',
        'Amount (ETB)': sumAmounts(summed.map((p) => p.amount)),
      },
    };
    return this.write(toPay ? 'Merchant_payouts_to_pay' : 'Merchant_payouts', [sheet]);
  }

  /** One payout: what it pays, to whom, and every payment in it. */
  async statement(actor: GebeyaActor, id: string): Promise<WorkbookFile> {
    const { payout: p, lines, problems } = await this.payouts.detail(actor, id);
    const by = (at: Date | null, name: string | null) =>
      at ? `${dateTime(at)} by ${name ?? '—'}` : '';
    const sheet: SheetSpec<(typeof lines)[number]> = {
      name: 'Statement',
      heading: this.heading(
        'Merchant payout',
        p.reference,
        ['Merchant', p.merchantName],
        ['Account number', p.accountNumber ?? ''],
        ['Payments made', `${day(p.firstPaidAt)} to ${day(p.lastPaidAt)} (up to ${p.cutoffDate})`],
        ['Number of payments', String(p.paymentCount)],
        ['Amount (ETB)', p.amount],
        ['Status', PAYOUT_STATUS_LABELS[p.status]],
        ['Prepared', by(p.createdAt, p.preparedByName)],
        ['Approved', by(p.approvedAt, p.approvedByName)],
        [
          'Paid',
          p.paidOn
            ? `${p.paidOn}, transfer ${p.transferReference ?? ''} into ${p.paidToAccount ?? ''}`
            : '',
        ],
        ...(p.voidedAt
          ? [['Voided', `${by(p.voidedAt, p.voidedByName)}: ${p.voidReason ?? ''}`] as const]
          : []),
        ...(problems.length ? [['Attention', notOwedMessage(problems, p.status)] as const] : []),
      ),
      columns: [
        { header: 'Paid at', value: (l) => dateTime(l.paidAt), width: 20 },
        { header: 'Order', value: (l) => l.orderRef },
        { header: 'Order ID', value: (l) => l.orderId, width: 28 },
        { header: 'Customer phone', value: (l) => l.customer, width: 16 },
        { header: 'Channel', value: (l) => orderChannelLabel(l.channel) },
        { header: 'Paid with', value: (l) => paidWithLabel(l.walletType) ?? '', width: 20 },
        { header: 'Our reference', value: (l) => l.transactionRef, width: 16 },
        { header: 'YagoutPay reference', value: (l) => l.yagoutReference ?? '', width: 38 },
        { header: 'Amount (ETB)', value: (l) => l.amount, money: true, width: 16 },
      ],
      rows: lines,
      footer: { 'Paid at': 'Total', 'Amount (ETB)': p.amount },
    };
    return this.write(`Payout_${p.reference}`, [sheet], '');
  }

  /** The lines above a table: what it is, when it was made and, for tests, that it is one. */
  private heading(
    title: string,
    value: string = '',
    ...rest: ReadonlyArray<readonly [string, unknown]>
  ): Array<[string, unknown]> {
    const test: Array<[string, unknown]> = this.payouts.isSandbox()
      ? [['TEST', "Payments on YagoutPay's sandbox. No money moved: nothing to transfer."]]
      : [];
    return [
      ...test,
      [title, value],
      ...rest.map(([label, content]): [string, unknown] => [label, content]),
      ['Generated', addisDateTime(new Date())],
    ];
  }

  private write(
    name: string,
    sheets: SheetSpec<unknown>[],
    suffix = `_${addisDay(new Date())}`,
  ): Promise<WorkbookFile> {
    const test = this.payouts.isSandbox() ? 'TEST_' : '';
    return this.writer.write(`${test}${name}${suffix}.xlsx`, sheets);
  }
}
