import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { prismaCode, withDeadlockRetry } from '#core/infrastructure/prisma/deadlock-retry.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { Visibility } from '#modules/discount-settlements/application/settlement.ports.js';
import {
  settlementReference,
  sumAmounts,
} from '#modules/discount-settlements/domain/settlement.js';
import { conflict } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  PaymentsTakenError,
  TransferReferenceTakenError,
  type DueMerchant,
  type MerchantTotals,
  type PaymentFilter,
  type PayoutChanges,
  type PayoutFilter,
  type PayoutLineRecord,
  type PayoutRecord,
  type PayoutStore,
  type PreparePayoutInput,
  type StateTotals,
  type YagoutPayment,
} from '../application/payout.ports.js';
import { PAYMENT_STATES, type PaymentState, type PayoutStatus } from '../domain/payout.js';

const isUniqueViolation = (error: unknown) => prismaCode(error) === 'P2002';

/** SQL Server takes at most 2,100 parameters per statement: lines go in this many at a time. */
const LINE_BATCH = 100;

/** Search text matched literally (LIKE wildcards bracketed). */
const likePattern = (text: string) => `%${text.replace(/[[%_]/g, (c) => `[${c}]`)}%`;

const round2 = (value: number | null | undefined) => Math.round(Number(value ?? 0) * 100) / 100;

/**
 * Every payment customers made on YagoutPay, whether the merchant is owed it, and
 * the live payout it is in. The one place that decides both: the reports, what is
 * due, what goes into a payout and the checks before paying it all read it.
 *
 * Only payments with a completion time count: YagoutPay's own answer (or two
 * operators, from its portal) sets it. One nobody recorded as real is a test.
 */
const YAGOUT_PAYMENTS = Prisma.sql`(
  SELECT [p].[id] AS [paymentId], [p].[orderId], [p].[merchantId], [p].[borrowerId] AS [customer],
         [p].[transactionId] AS [transactionRef], [f].[cbsReference] AS [yagoutReference],
         [p].[walletType], [p].[completedAt] AS [paidAt], [p].[amount],
         COALESCE([p].[sandbox], 1) AS [sandbox],
         [o].[status] AS [orderStatus], [o].[channel], [n].[notOwed],
         [s].[id] AS [payoutId], [s].[reference] AS [payoutReference],
         [s].[paidOn], [s].[transferReference],
         CASE WHEN [s].[id] IS NOT NULL THEN [s].[status]
              WHEN [n].[notOwed] IS NULL THEN 'DUE'
              WHEN [n].[notOwed] = 'NOT_DELIVERED' THEN 'PENDING_DELIVERY'
              ELSE 'REFUND' END AS [state]
  FROM [dbo].[DirectPendingPayment] AS [p]
  JOIN [dbo].[Order] AS [o] ON [o].[id] = [p].[orderId]
  CROSS APPLY (
    SELECT CASE
      -- The merchant gets one payment per order: the one that reached its own
      -- account, else the first on YagoutPay.
      WHEN EXISTS (
        SELECT 1 FROM [dbo].[DirectPendingPayment] AS [q]
        WHERE [q].[orderId] = [p].[orderId] AND [q].[id] <> [p].[id]
          AND [q].[status] = 'COMPLETED'
          AND ([q].[method] <> 'YAGOUT_CHECKOUT'
               OR (COALESCE([q].[sandbox], 1) = COALESCE([p].[sandbox], 1)
                   AND ([q].[completedAt] < [p].[completedAt]
                        OR ([q].[completedAt] = [p].[completedAt] AND [q].[id] < [p].[id]))))
      ) THEN 'PAID_TWICE'
      WHEN [o].[status] = 'CANCELLED' THEN 'ORDER_CANCELLED'
      WHEN [o].[status] <> 'DELIVERED' THEN 'NOT_DELIVERED'
    END AS [notOwed]
  ) AS [n]
  LEFT JOIN [dbo].[DirectPaymentFt] AS [f] ON [f].[directPendingPaymentId] = [p].[id]
  LEFT JOIN [dbo].[MerchantPayoutLine] AS [l] ON [l].[paymentId] = [p].[id] AND [l].[live] = 1
  LEFT JOIN [dbo].[MerchantPayout] AS [s] ON [s].[id] = [l].[payoutId]
  WHERE [p].[method] = 'YAGOUT_CHECKOUT' AND [p].[status] = 'COMPLETED'
    AND [p].[completedAt] IS NOT NULL
) AS [b]`;

const FROM_PAYMENTS = Prisma.sql`FROM ${YAGOUT_PAYMENTS}
  JOIN [dbo].[Merchant] AS [m] ON [m].[id] = [b].[merchantId]`;

/** In a payout although the merchant is not owed it. */
const ATTENTION = Prisma.sql`([b].[payoutId] IS NOT NULL AND [b].[notOwed] IS NOT NULL)`;

function paymentWhere(filter: PaymentFilter): Prisma.Sql {
  const { visibility } = filter;
  const parts = [Prisma.sql`[b].[sandbox] = ${filter.sandbox}`];
  if (visibility.merchantId) parts.push(Prisma.sql`[b].[merchantId] = ${visibility.merchantId}`);
  if (visibility.branchId) parts.push(Prisma.sql`[m].[branchId] = ${visibility.branchId}`);
  if (filter.merchantId) parts.push(Prisma.sql`[b].[merchantId] = ${filter.merchantId}`);
  if (filter.states?.length) parts.push(Prisma.sql`[b].[state] IN (${Prisma.join(filter.states)})`);
  if (filter.from) parts.push(Prisma.sql`[b].[paidAt] >= ${filter.from}`);
  if (filter.to) parts.push(Prisma.sql`[b].[paidAt] < ${filter.to}`);
  if (filter.attentionOnly) parts.push(ATTENTION);
  if (filter.search) {
    const like = likePattern(filter.search);
    parts.push(Prisma.sql`([b].[orderId] LIKE ${like} OR [b].[customer] LIKE ${like}
      OR [b].[transactionRef] LIKE ${like} OR [b].[yagoutReference] LIKE ${like}
      OR [b].[payoutReference] LIKE ${like} OR [b].[transferReference] LIKE ${like}
      OR [m].[name] LIKE ${like})`);
  }
  return Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}`;
}

const dueWhere = (visibility: Visibility, sandbox: boolean, cutoffEnd: Date) =>
  paymentWhere({ visibility, sandbox, states: ['DUE'], to: cutoffEnd });

/** Amount and count columns per state, e.g. [DUE_amount], [DUE_count]. */
const STATE_COLUMNS = Prisma.join(
  PAYMENT_STATES.map(
    (state) => Prisma.sql`
      SUM(CASE WHEN [b].[state] = ${state} THEN [b].[amount] ELSE 0 END) AS ${Prisma.raw(`[${state}_amount]`)},
      SUM(CASE WHEN [b].[state] = ${state} THEN 1 ELSE 0 END) AS ${Prisma.raw(`[${state}_count]`)}`,
  ),
  ',',
);

type StateRow = Record<`${PaymentState}_amount` | `${PaymentState}_count`, number | null>;

const stateTotals = (row: StateRow): StateTotals =>
  Object.fromEntries(
    PAYMENT_STATES.map((state) => [
      state,
      { amount: round2(row[`${state}_amount`]), count: Number(row[`${state}_count`] ?? 0) },
    ]),
  ) as StateTotals;

type PaymentRow = Omit<YagoutPayment, 'payout'> & {
  payoutId: string | null;
  payoutReference: string | null;
  paidOn: string | null;
  transferReference: string | null;
};

const toPayment = (row: PaymentRow): YagoutPayment => ({
  paymentId: row.paymentId,
  orderId: row.orderId,
  orderStatus: row.orderStatus,
  paidAt: row.paidAt,
  merchantId: row.merchantId,
  merchantName: row.merchantName,
  customer: row.customer,
  channel: row.channel,
  transactionRef: row.transactionRef,
  yagoutReference: row.yagoutReference,
  walletType: row.walletType,
  amount: round2(row.amount),
  state: row.state,
  notOwed: row.notOwed,
  payout:
    row.payoutId && row.payoutReference
      ? {
          id: row.payoutId,
          reference: row.payoutReference,
          status: row.state as PayoutStatus,
          paidOn: row.paidOn,
          transferReference: row.transferReference,
        }
      : null,
});

const PAYOUT_SELECT = {
  id: true,
  reference: true,
  merchantId: true,
  merchantName: true,
  accountNumber: true,
  cutoffDate: true,
  firstPaidAt: true,
  lastPaidAt: true,
  paymentCount: true,
  amount: true,
  currency: true,
  sandbox: true,
  status: true,
  note: true,
  preparedById: true,
  approvedById: true,
  approvedAt: true,
  transferReference: true,
  paidOn: true,
  paidToAccount: true,
  transferNote: true,
  transferRecordedById: true,
  transferRecordedAt: true,
  voidedById: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  updatedAt: true,
  merchant: { select: { branchId: true } },
} as const;

type PayoutRow = Prisma.MerchantPayoutGetPayload<{ select: typeof PAYOUT_SELECT }>;

const toRecord = ({ merchant, ...row }: PayoutRow): PayoutRecord => ({
  ...row,
  amount: round2(row.amount),
  status: row.status as PayoutStatus,
  merchantBranchId: merchant.branchId,
});

@Injectable()
export class PrismaPayoutStore implements PayoutStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  async merchantTotals(filter: PaymentFilter): Promise<MerchantTotals[]> {
    const rows = await this.db.$queryRaw<
      Array<
        StateRow & {
          merchantId: string;
          merchantName: string;
          accountNumber: string | null;
          toRecover: number | null;
          blocked: number | null;
          oldestDueAt: Date | null;
        }
      >
    >(Prisma.sql`
      SELECT [b].[merchantId], MAX([m].[name]) AS [merchantName],
             MAX([m].[accountNumber]) AS [accountNumber], ${STATE_COLUMNS},
             SUM(CASE WHEN [b].[state] = 'PAID' AND ${ATTENTION} THEN [b].[amount] ELSE 0 END) AS [toRecover],
             SUM(CASE WHEN [b].[state] <> 'PAID' AND ${ATTENTION} THEN 1 ELSE 0 END) AS [blocked],
             MIN(CASE WHEN [b].[state] = 'DUE' THEN [b].[paidAt] END) AS [oldestDueAt]
      ${FROM_PAYMENTS}
      ${paymentWhere(filter)}
      GROUP BY [b].[merchantId]`);
    if (!rows.length) return [];

    // One row per merchant ever paid: small, and no list of ids to pass.
    const paid = await this.db.merchantPayout.groupBy({
      by: ['merchantId'],
      where: { status: 'PAID', sandbox: filter.sandbox },
      _max: { paidOn: true },
    });
    const lastPaid = new Map(paid.map((p) => [p.merchantId, p._max.paidOn]));
    return rows.map((row) => ({
      merchantId: row.merchantId,
      merchantName: row.merchantName,
      accountNumber: row.accountNumber,
      totals: stateTotals(row),
      toRecover: round2(row.toRecover),
      blocked: Number(row.blocked ?? 0),
      oldestDueAt: row.oldestDueAt,
      lastPaidOn: lastPaid.get(row.merchantId) ?? null,
    }));
  }

  async payments(filter: PaymentFilter, paging: { skip: number; take: number }) {
    const where = paymentWhere(filter);
    const [[summary], rows] = await Promise.all([
      this.db.$queryRaw<Array<{ total: number; amount: number | null }>>(Prisma.sql`
        SELECT COUNT(*) AS [total], SUM([b].[amount]) AS [amount]
        ${FROM_PAYMENTS}
        ${where}`),
      this.db.$queryRaw<PaymentRow[]>(Prisma.sql`
        SELECT [b].*, [m].[name] AS [merchantName]
        ${FROM_PAYMENTS}
        ${where}
        ORDER BY [b].[paidAt] DESC, [b].[paymentId]
        OFFSET ${paging.skip} ROWS FETCH NEXT ${paging.take} ROWS ONLY`),
    ]);
    return {
      items: rows.map(toPayment),
      total: Number(summary?.total ?? 0),
      amount: round2(summary?.amount),
    };
  }

  // ── Preparing ─────────────────────────────────────────────────────────────

  async due({
    visibility,
    sandbox,
    cutoffEnd,
  }: {
    visibility: Visibility;
    sandbox: boolean;
    cutoffEnd: Date;
  }): Promise<DueMerchant[]> {
    const rows = await this.db.$queryRaw<DueMerchant[]>(Prisma.sql`
      SELECT [b].[merchantId], MAX([m].[name]) AS [merchantName],
             MAX([m].[accountNumber]) AS [accountNumber], MAX([m].[status]) AS [merchantStatus],
             COUNT(*) AS [paymentCount], SUM([b].[amount]) AS [amount],
             MIN([b].[paidAt]) AS [firstPaidAt], MAX([b].[paidAt]) AS [lastPaidAt]
      ${FROM_PAYMENTS}
      ${dueWhere(visibility, sandbox, cutoffEnd)}
      GROUP BY [b].[merchantId]`);
    return rows.map((row) => ({
      ...row,
      paymentCount: Number(row.paymentCount),
      amount: round2(row.amount),
    }));
  }

  async prepare(input: PreparePayoutInput): Promise<PayoutRecord | null> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reference = settlementReference(new Date(), randomBytes(6), 'MP');
      try {
        // A deadlock victim runs again: it then finds what the other one took.
        return await withDeadlockRetry(
          () =>
            this.prisma.transaction(() => this.prepareOnce(input, reference), {
              timeoutMs: 120_000,
            }),
          this.prisma.inTransaction,
        );
      } catch (error) {
        // A taken reference gets another (the lines are guarded inside).
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw conflict('Could not prepare the payout now. Try again.');
  }

  private async prepareOnce(
    { merchantId, sandbox, ...input }: PreparePayoutInput,
    reference: string,
  ): Promise<PayoutRecord | null> {
    const merchant = await this.db.merchant.findUnique({
      where: { id: merchantId },
      select: { name: true, accountNumber: true },
    });
    if (!merchant) return null;
    const due = await this.db.$queryRaw<
      Array<Omit<PayoutLineRecord, 'id' | 'orderStatus' | 'notOwed'>>
    >(Prisma.sql`
      SELECT [b].[paymentId], [b].[orderId], [b].[transactionRef], [b].[yagoutReference],
             [b].[walletType], [b].[paidAt], [b].[customer], [b].[channel], [b].[amount]
      ${FROM_PAYMENTS}
      ${dueWhere({ merchantId, branchId: null }, sandbox, input.cutoffEnd)}
      ORDER BY [b].[paidAt], [b].[paymentId]`);
    if (!due.length) return null;

    const lines = due.map((line) => ({ ...line, amount: round2(line.amount) }));
    const payout = await this.db.merchantPayout.create({
      data: {
        reference,
        merchantId,
        merchantName: merchant.name.slice(0, 200),
        accountNumber: merchant.accountNumber?.slice(0, 100) ?? null,
        cutoffDate: input.cutoffDate,
        firstPaidAt: lines[0]!.paidAt,
        lastPaidAt: lines[lines.length - 1]!.paidAt,
        paymentCount: lines.length,
        amount: sumAmounts(lines.map((l) => l.amount)),
        sandbox,
        status: 'PENDING_APPROVAL',
        note: input.note,
        preparedById: input.preparedById,
      },
      select: PAYOUT_SELECT,
    });
    try {
      for (let i = 0; i < lines.length; i += LINE_BATCH) {
        await this.db.merchantPayoutLine.createMany({
          data: lines.slice(i, i + LINE_BATCH).map((line) => ({ payoutId: payout.id, ...line })),
        });
      }
    } catch (error) {
      // A payment is in one live payout at most: another took some first.
      if (isUniqueViolation(error)) throw new PaymentsTakenError('Payments taken meanwhile');
      throw error;
    }
    return toRecord(payout);
  }

  // ── Payouts ───────────────────────────────────────────────────────────────

  async find(id: string): Promise<PayoutRecord | null> {
    const row = await this.db.merchantPayout.findUnique({ where: { id }, select: PAYOUT_SELECT });
    return row ? toRecord(row) : null;
  }

  async findByTransferReference(reference: string, sandbox: boolean): Promise<PayoutRecord | null> {
    const row = await this.db.merchantPayout.findFirst({
      where: { transferReference: reference, sandbox },
      select: PAYOUT_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  private payoutWhere(filter: PayoutFilter): Prisma.MerchantPayoutWhereInput {
    const { visibility, search } = filter;
    return {
      sandbox: filter.sandbox,
      AND: [
        visibility.merchantId ? { merchantId: visibility.merchantId } : {},
        visibility.branchId ? { merchant: { branchId: visibility.branchId } } : {},
        filter.merchantId ? { merchantId: filter.merchantId } : {},
        { createdAt: { gte: filter.from, lt: filter.to } },
        search
          ? {
              OR: [
                { reference: { contains: search } },
                { merchantName: { contains: search } },
                { transferReference: { contains: search } },
                { accountNumber: { contains: search } },
                { paidToAccount: { contains: search } },
              ],
            }
          : {},
      ],
    };
  }

  async list(filter: PayoutFilter, paging: { skip: number; take: number }) {
    const { statuses } = filter;
    const all = this.payoutWhere(filter);
    const where = statuses?.length ? { ...all, status: { in: [...statuses] } } : all;
    const summed = statuses?.length ? where : { ...all, status: { not: 'VOID' } };
    const [rows, total, sum] = await Promise.all([
      this.db.merchantPayout.findMany({
        where,
        select: PAYOUT_SELECT,
        orderBy: [{ createdAt: 'desc' }, { reference: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
      this.db.merchantPayout.count({ where }),
      this.db.merchantPayout.aggregate({ where: summed, _sum: { amount: true } }),
    ]);
    return { items: rows.map(toRecord), total, amount: round2(sum._sum.amount) };
  }

  async countByStatus(filter: PayoutFilter) {
    const groups = await this.db.merchantPayout.groupBy({
      by: ['status'],
      where: this.payoutWhere(filter),
      _count: { _all: true },
      _sum: { amount: true },
    });
    return Object.fromEntries(
      groups.map((g) => [g.status, { count: g._count._all, amount: round2(g._sum.amount) }]),
    ) as Partial<Record<PayoutStatus, { count: number; amount: number }>>;
  }

  async lines(payoutId: string): Promise<PayoutLineRecord[]> {
    const rows = await this.db.$queryRaw<PayoutLineRecord[]>(Prisma.sql`
      SELECT [r].[id], [r].[paymentId], [r].[orderId], [b].[orderStatus], [r].[paidAt],
             [r].[customer], [r].[channel], [r].[transactionRef], [r].[yagoutReference],
             [r].[walletType], [r].[amount], [b].[notOwed]
      FROM [dbo].[MerchantPayoutLine] AS [r]
      JOIN ${YAGOUT_PAYMENTS} ON [b].[paymentId] = [r].[paymentId]
      WHERE [r].[payoutId] = ${payoutId}
      ORDER BY [r].[paidAt], [r].[paymentId]`);
    return rows.map((row) => ({ ...row, amount: round2(row.amount) }));
  }

  async move(
    id: string,
    from: PayoutStatus,
    to: PayoutStatus,
    changes: PayoutChanges,
  ): Promise<PayoutRecord | null> {
    try {
      // The move only happens from `from`, so running it again is safe.
      const moved = await withDeadlockRetry(
        () =>
          this.prisma.transaction(async () => {
            const { count } = await this.db.merchantPayout.updateMany({
              where: { id, status: from },
              data: { ...changes, status: to },
            });
            if (count !== 1) return false;
            // Its payments are due again: the next payout takes them.
            if (to === 'VOID')
              await this.db.merchantPayoutLine.updateMany({
                where: { payoutId: id },
                data: { live: false },
              });
            return true;
          }),
        this.prisma.inTransaction,
      );
      return moved ? await this.find(id) : null;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new TransferReferenceTakenError('This transfer reference is already recorded.');
      throw error;
    }
  }

  async merchant(id: string) {
    return this.db.merchant.findUnique({
      where: { id },
      select: { id: true, name: true, branchId: true },
    });
  }

  async userNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const users = await this.db.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, fullName: true, phoneNumber: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName?.trim() || u.phoneNumber]));
  }
}
