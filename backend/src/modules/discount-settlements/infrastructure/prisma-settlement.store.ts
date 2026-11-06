import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { conflict } from '#modules/gebeya-core/application/gebeya-error.js';
import { LOYALTY_POINTS_DISCOUNT } from '#modules/marketplace/domain/points-discount.js';
import {
  DiscountsTakenError,
  PaymentReferenceTakenError,
  type BankDiscountLine,
  type DiscountTotals,
  type DueMerchant,
  type LineFilter,
  type MerchantTotals,
  type PrepareInput,
  type SettlementChanges,
  type SettlementFilter,
  type SettlementLineRecord,
  type SettlementRecord,
  type SettlementStore,
  type StateTotals,
  type Visibility,
} from '../application/settlement.ports.js';
import {
  LINE_STATES,
  settlementReference,
  sumAmounts,
  type LineState,
  type SettlementStatus,
} from '../domain/settlement.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** SQL Server chose this transaction as a deadlock victim (another one went ahead): run it again. */
const isDeadlock = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';

/** SQL Server takes at most 2,100 parameters per statement: lines go in this many at a time. */
const LINE_BATCH = 100;

/** Search text matched literally (LIKE wildcards bracketed). */
const likePattern = (text: string) => `%${text.replace(/[[%_]/g, (c) => `[${c}]`)}%`;

const round2 = (value: number | null | undefined) => Math.round(Number(value ?? 0) * 100) / 100;

/**
 * Every bank discount and where it stands: a discount in a live settlement is
 * read from its line there (copied when it was prepared); any other from its
 * order. The filtered unique index keeps one live line per discount, so no
 * discount is counted twice.
 */
const BANK_LINES = Prisma.sql`(
  SELECT [l].[orderItemDiscountId], [s].[merchantId], [l].[orderId], [l].[orderDate],
         [o].[status] AS [orderStatus], [l].[customer], [l].[channel], [l].[paymentType],
         [l].[itemName], [l].[quantity], [l].[discountRuleId], [l].[discountName], [l].[amount],
         [s].[status] AS [state], [s].[id] AS [settlementId], [s].[reference] AS [settlementReference],
         [s].[paidOn], [s].[paymentReference]
  FROM [dbo].[DiscountSettlementLine] AS [l]
  JOIN [dbo].[DiscountSettlement] AS [s] ON [s].[id] = [l].[settlementId]
  LEFT JOIN [dbo].[Order] AS [o] ON [o].[id] = [l].[orderId]
  WHERE [l].[live] = 1
  UNION ALL
  SELECT [d].[id], [o].[merchantId], [o].[id], [o].[createdAt],
         [o].[status], [o].[borrowerId], [o].[channel], [o].[paymentType],
         [i].[name], [oi].[quantity], [d].[discountRuleId], [d].[name], [d].[amount],
         CASE [o].[status] WHEN 'DELIVERED' THEN 'DUE' WHEN 'CANCELLED' THEN 'CANCELLED'
              ELSE 'PENDING_DELIVERY' END,
         NULL, NULL, NULL, NULL
  FROM [dbo].[OrderItemDiscount] AS [d]
  JOIN [dbo].[OrderItem] AS [oi] ON [oi].[id] = [d].[orderItemId]
  JOIN [dbo].[Order] AS [o] ON [o].[id] = [oi].[orderId]
  JOIN [dbo].[Item] AS [i] ON [i].[id] = [oi].[itemId]
  WHERE [d].[scope] = 'BANK'
    AND NOT EXISTS (SELECT 1 FROM [dbo].[DiscountSettlementLine] AS [x]
                    WHERE [x].[orderItemDiscountId] = [d].[id] AND [x].[live] = 1)
) AS [b]
JOIN [dbo].[Merchant] AS [m] ON [m].[id] = [b].[merchantId]`;

/** In a settlement while the order is no longer delivered. */
const ATTENTION = Prisma.sql`([b].[settlementId] IS NOT NULL AND ([b].[orderStatus] IS NULL OR [b].[orderStatus] <> 'DELIVERED'))`;

function visibilitySql(visibility: Visibility, merchant: Prisma.Sql, branch: Prisma.Sql) {
  const parts: Prisma.Sql[] = [];
  if (visibility.merchantId) parts.push(Prisma.sql`${merchant} = ${visibility.merchantId}`);
  if (visibility.branchId) parts.push(Prisma.sql`${branch} = ${visibility.branchId}`);
  return parts;
}

function lineWhere(filter: LineFilter): Prisma.Sql {
  const parts = visibilitySql(
    filter.visibility,
    Prisma.sql`[b].[merchantId]`,
    Prisma.sql`[m].[branchId]`,
  );
  if (filter.merchantId) parts.push(Prisma.sql`[b].[merchantId] = ${filter.merchantId}`);
  if (filter.discountRuleId)
    parts.push(Prisma.sql`[b].[discountRuleId] = ${filter.discountRuleId}`);
  if (filter.states?.length) parts.push(Prisma.sql`[b].[state] IN (${Prisma.join(filter.states)})`);
  if (filter.from) parts.push(Prisma.sql`[b].[orderDate] >= ${filter.from}`);
  if (filter.to) parts.push(Prisma.sql`[b].[orderDate] < ${filter.to}`);
  if (filter.attentionOnly) parts.push(ATTENTION);
  if (filter.search) {
    const like = likePattern(filter.search);
    parts.push(Prisma.sql`([b].[orderId] LIKE ${like} OR [b].[customer] LIKE ${like}
      OR [b].[itemName] LIKE ${like} OR [b].[discountName] LIKE ${like}
      OR [b].[settlementReference] LIKE ${like} OR [b].[paymentReference] LIKE ${like}
      OR [m].[name] LIKE ${like})`);
  }
  return parts.length ? Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
}

/** Amount and count columns per state, e.g. [DUE_amount], [DUE_count]. */
const STATE_COLUMNS = Prisma.join(
  LINE_STATES.map(
    (state) => Prisma.sql`
      SUM(CASE WHEN [b].[state] = ${state} THEN [b].[amount] ELSE 0 END) AS ${Prisma.raw(`[${state}_amount]`)},
      SUM(CASE WHEN [b].[state] = ${state} THEN 1 ELSE 0 END) AS ${Prisma.raw(`[${state}_count]`)}`,
  ),
  ',',
);

type StateRow = Record<`${LineState}_amount` | `${LineState}_count`, number | null>;

function stateTotals(row: StateRow): StateTotals {
  return Object.fromEntries(
    LINE_STATES.map((state) => [
      state,
      { amount: round2(row[`${state}_amount`]), count: Number(row[`${state}_count`] ?? 0) },
    ]),
  ) as StateTotals;
}

type BankLineRow = {
  orderItemDiscountId: string;
  merchantId: string;
  merchantName: string;
  orderId: string;
  orderDate: Date;
  orderStatus: string | null;
  customer: string;
  channel: string;
  paymentType: string;
  itemName: string;
  quantity: number;
  discountRuleId: string;
  discountName: string;
  amount: number;
  state: LineState;
  settlementId: string | null;
  settlementReference: string | null;
  paidOn: string | null;
  paymentReference: string | null;
};

const toLine = (row: BankLineRow): BankDiscountLine => ({
  orderItemDiscountId: row.orderItemDiscountId,
  orderId: row.orderId,
  orderDate: row.orderDate,
  orderStatus: row.orderStatus,
  merchantId: row.merchantId,
  merchantName: row.merchantName,
  customer: row.customer,
  channel: row.channel,
  paymentType: row.paymentType,
  itemName: row.itemName,
  quantity: Number(row.quantity),
  discountRuleId: row.discountRuleId,
  discountName: row.discountName,
  amount: round2(row.amount),
  state: row.state,
  settlement:
    row.settlementId && row.settlementReference
      ? {
          id: row.settlementId,
          reference: row.settlementReference,
          status: row.state as SettlementStatus,
          paidOn: row.paidOn,
          paymentReference: row.paymentReference,
        }
      : null,
  attention: !!row.settlementId && row.orderStatus !== 'DELIVERED',
});

const SETTLEMENT_SELECT = {
  id: true,
  reference: true,
  merchantId: true,
  merchantName: true,
  accountNumber: true,
  cutoffDate: true,
  firstOrderAt: true,
  lastOrderAt: true,
  lineCount: true,
  orderCount: true,
  amount: true,
  currency: true,
  status: true,
  note: true,
  preparedById: true,
  approvedById: true,
  approvedAt: true,
  paymentReference: true,
  paidOn: true,
  paidToAccount: true,
  paymentNote: true,
  paymentRecordedById: true,
  paymentRecordedAt: true,
  voidedById: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  updatedAt: true,
  merchant: { select: { branchId: true } },
} as const;

type SettlementRow = Prisma.DiscountSettlementGetPayload<{ select: typeof SETTLEMENT_SELECT }>;

const toRecord = ({ merchant, ...row }: SettlementRow): SettlementRecord => ({
  ...row,
  amount: round2(row.amount),
  status: row.status as SettlementStatus,
  merchantBranchId: merchant.branchId,
});

/** Discounts due to merchants: delivered orders, in no live settlement. */
const dueWhere = (cutoffEnd: Date) => Prisma.sql`
  [d].[scope] = 'BANK' AND [d].[amount] > 0
  AND [o].[status] = 'DELIVERED' AND [o].[createdAt] < ${cutoffEnd}
  AND NOT EXISTS (SELECT 1 FROM [dbo].[DiscountSettlementLine] AS [x]
                  WHERE [x].[orderItemDiscountId] = [d].[id] AND [x].[live] = 1)`;

@Injectable()
export class PrismaSettlementStore implements SettlementStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  async merchantTotals(filter: LineFilter): Promise<MerchantTotals[]> {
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
             MIN(CASE WHEN [b].[state] = 'DUE' THEN [b].[orderDate] END) AS [oldestDueAt]
      FROM ${BANK_LINES}
      ${lineWhere(filter)}
      GROUP BY [b].[merchantId]`);
    if (!rows.length) return [];

    // One row per merchant ever paid: small, and no list of ids to pass.
    const paid = await this.db.discountSettlement.groupBy({
      by: ['merchantId'],
      where: { status: 'PAID' },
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

  async discountTotals(filter: LineFilter): Promise<DiscountTotals[]> {
    const rows = await this.db.$queryRaw<
      Array<StateRow & { discountRuleId: string; name: string; orders: number }>
    >(Prisma.sql`
      SELECT [b].[discountRuleId], MAX([b].[discountName]) AS [name],
             COUNT(DISTINCT CASE WHEN [b].[state] <> 'CANCELLED' THEN [b].[orderId] END) AS [orders],
             ${STATE_COLUMNS}
      FROM ${BANK_LINES}
      ${lineWhere(filter)}
      GROUP BY [b].[discountRuleId]`);
    if (!rows.length) return [];
    const ruleOf = new Map<string, { name: string; status: string }>();
    const ids = rows.map((r) => r.discountRuleId);
    for (let i = 0; i < ids.length; i += 1000) {
      const rules = await this.db.discountRule.findMany({
        where: { id: { in: ids.slice(i, i + 1000) } },
        select: { id: true, name: true, status: true },
      });
      for (const rule of rules) ruleOf.set(rule.id, rule);
    }
    return rows.map((row) => {
      const rule = ruleOf.get(row.discountRuleId);
      // Loyalty points are not a discount rule: the customer's points, always in use.
      const loyalty = row.discountRuleId === LOYALTY_POINTS_DISCOUNT.ruleId;
      return {
        discountRuleId: row.discountRuleId,
        // The name as it reads now; a removed rule keeps the name its orders recorded.
        name: loyalty ? LOYALTY_POINTS_DISCOUNT.name : (rule?.name ?? row.name),
        ruleStatus: loyalty ? 'ACTIVE' : (rule?.status ?? null),
        orders: Number(row.orders ?? 0),
        totals: stateTotals(row),
      };
    });
  }

  async lines(filter: LineFilter, paging: { skip: number; take: number }) {
    const where = lineWhere(filter);
    const [[summary], rows] = await Promise.all([
      this.db.$queryRaw<Array<{ total: number; amount: number | null }>>(Prisma.sql`
        SELECT COUNT(*) AS [total], SUM([b].[amount]) AS [amount]
        FROM ${BANK_LINES}
        ${where}`),
      this.db.$queryRaw<BankLineRow[]>(Prisma.sql`
        SELECT [b].*, [m].[name] AS [merchantName]
        FROM ${BANK_LINES}
        ${where}
        ORDER BY [b].[orderDate] DESC, [b].[orderItemDiscountId]
        OFFSET ${paging.skip} ROWS FETCH NEXT ${paging.take} ROWS ONLY`),
    ]);
    return {
      items: rows.map(toLine),
      total: Number(summary?.total ?? 0),
      amount: round2(summary?.amount),
    };
  }

  // ── Preparing ─────────────────────────────────────────────────────────────

  async due(
    visibility: Visibility,
    cutoffEnd: Date,
    merchantIds?: readonly string[],
  ): Promise<DueMerchant[]> {
    const parts = visibilitySql(
      visibility,
      Prisma.sql`[o].[merchantId]`,
      Prisma.sql`[m].[branchId]`,
    );
    if (merchantIds?.length)
      parts.push(Prisma.sql`[o].[merchantId] IN (${Prisma.join(merchantIds)})`);
    const rows = await this.db.$queryRaw<
      Array<{
        merchantId: string;
        merchantName: string;
        accountNumber: string | null;
        merchantStatus: string;
        lineCount: number;
        orderCount: number;
        amount: number;
        firstOrderAt: Date;
        lastOrderAt: Date;
      }>
    >(Prisma.sql`
      SELECT [o].[merchantId], MAX([m].[name]) AS [merchantName],
             MAX([m].[accountNumber]) AS [accountNumber], MAX([m].[status]) AS [merchantStatus],
             COUNT(*) AS [lineCount], COUNT(DISTINCT [o].[id]) AS [orderCount],
             SUM([d].[amount]) AS [amount],
             MIN([o].[createdAt]) AS [firstOrderAt], MAX([o].[createdAt]) AS [lastOrderAt]
      FROM [dbo].[OrderItemDiscount] AS [d]
      JOIN [dbo].[OrderItem] AS [oi] ON [oi].[id] = [d].[orderItemId]
      JOIN [dbo].[Order] AS [o] ON [o].[id] = [oi].[orderId]
      JOIN [dbo].[Merchant] AS [m] ON [m].[id] = [o].[merchantId]
      WHERE ${dueWhere(cutoffEnd)}
      ${parts.length ? Prisma.sql`AND ${Prisma.join(parts, ' AND ')}` : Prisma.empty}
      GROUP BY [o].[merchantId]`);
    return rows.map((row) => ({
      ...row,
      lineCount: Number(row.lineCount),
      orderCount: Number(row.orderCount),
      amount: round2(row.amount),
    }));
  }

  async prepare(input: PrepareInput): Promise<SettlementRecord | null> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reference = settlementReference(new Date(), randomBytes(6));
      try {
        return await this.prisma.transaction(() => this.prepareOnce(input, reference), {
          timeoutMs: 120_000,
        });
      } catch (error) {
        if (error instanceof DiscountsTakenError) throw error;
        // A deadlock victim runs again (it then finds what the other one took);
        // a taken reference gets another (the lines are guarded inside).
        if (!isDeadlock(error) && !isUniqueViolation(error)) throw error;
      }
    }
    throw conflict('Could not prepare the settlement now. Try again.');
  }

  private async prepareOnce(input: PrepareInput, reference: string) {
    const merchant = await this.db.merchant.findUnique({
      where: { id: input.merchantId },
      select: { name: true, accountNumber: true },
    });
    if (!merchant) return null;
    const due = await this.db.$queryRaw<
      Array<{
        orderItemDiscountId: string;
        orderItemId: string;
        orderId: string;
        discountRuleId: string;
        discountName: string;
        itemName: string;
        quantity: number;
        orderDate: Date;
        customer: string;
        paymentType: string;
        channel: string;
        amount: number;
      }>
    >(Prisma.sql`
      SELECT [d].[id] AS [orderItemDiscountId], [oi].[id] AS [orderItemId], [o].[id] AS [orderId],
             [d].[discountRuleId], [d].[name] AS [discountName], [i].[name] AS [itemName],
             [oi].[quantity], [o].[createdAt] AS [orderDate], [o].[borrowerId] AS [customer],
             [o].[paymentType], [o].[channel], [d].[amount]
      FROM [dbo].[OrderItemDiscount] AS [d]
      JOIN [dbo].[OrderItem] AS [oi] ON [oi].[id] = [d].[orderItemId]
      JOIN [dbo].[Order] AS [o] ON [o].[id] = [oi].[orderId]
      JOIN [dbo].[Item] AS [i] ON [i].[id] = [oi].[itemId]
      WHERE ${dueWhere(input.cutoffEnd)} AND [o].[merchantId] = ${input.merchantId}
      ORDER BY [o].[createdAt], [d].[id]`);
    if (!due.length) return null;

    const lines = due.map((line) => ({ ...line, amount: round2(line.amount) }));
    const settlement = await this.db.discountSettlement.create({
      data: {
        reference,
        merchantId: input.merchantId,
        merchantName: merchant.name.slice(0, 200),
        accountNumber: merchant.accountNumber?.slice(0, 100) ?? null,
        cutoffDate: input.cutoffDate,
        firstOrderAt: lines[0]!.orderDate,
        lastOrderAt: lines[lines.length - 1]!.orderDate,
        lineCount: lines.length,
        orderCount: new Set(lines.map((l) => l.orderId)).size,
        amount: sumAmounts(lines.map((l) => l.amount)),
        status: 'PENDING_APPROVAL',
        note: input.note,
        preparedById: input.preparedById,
      },
      select: { id: true },
    });
    try {
      for (let i = 0; i < lines.length; i += LINE_BATCH) {
        await this.db.discountSettlementLine.createMany({
          data: lines.slice(i, i + LINE_BATCH).map((line) => ({
            settlementId: settlement.id,
            ...line,
            quantity: Number(line.quantity),
          })),
        });
      }
    } catch (error) {
      // A discount is in one live settlement at most: another took some first.
      if (isUniqueViolation(error)) throw new DiscountsTakenError('Discounts taken meanwhile');
      throw error;
    }
    return this.find(settlement.id);
  }

  // ── Settlements ───────────────────────────────────────────────────────────

  async find(id: string): Promise<SettlementRecord | null> {
    const row = await this.db.discountSettlement.findUnique({
      where: { id },
      select: SETTLEMENT_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  async findMany(ids: readonly string[]): Promise<SettlementRecord[]> {
    if (!ids.length) return [];
    const rows = await this.db.discountSettlement.findMany({
      where: { id: { in: [...ids] } },
      select: SETTLEMENT_SELECT,
    });
    return rows.map(toRecord);
  }

  async findByPaymentReference(reference: string): Promise<SettlementRecord | null> {
    const row = await this.db.discountSettlement.findFirst({
      where: { paymentReference: reference },
      select: SETTLEMENT_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  private settlementWhere(
    filter: SettlementFilter,
    withStatuses = true,
  ): Prisma.DiscountSettlementWhereInput {
    const { visibility, search } = filter;
    return {
      ...(visibility.merchantId && { merchantId: visibility.merchantId }),
      ...(visibility.branchId && { merchant: { branchId: visibility.branchId } }),
      ...(filter.merchantId && !visibility.merchantId && { merchantId: filter.merchantId }),
      ...(withStatuses && filter.statuses?.length && { status: { in: [...filter.statuses] } }),
      ...((filter.from || filter.to) && {
        createdAt: {
          ...(filter.from && { gte: filter.from }),
          ...(filter.to && { lt: filter.to }),
        },
      }),
      ...(search && {
        OR: [
          { reference: { contains: search } },
          { merchantName: { contains: search } },
          { paymentReference: { contains: search } },
          { accountNumber: { contains: search } },
          { paidToAccount: { contains: search } },
        ],
      }),
    };
  }

  async list(filter: SettlementFilter, paging: { skip: number; take: number }) {
    const where = this.settlementWhere(filter);
    const [rows, total, sum] = await Promise.all([
      this.db.discountSettlement.findMany({
        where,
        select: SETTLEMENT_SELECT,
        orderBy: [{ createdAt: 'desc' }, { reference: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
      this.db.discountSettlement.count({ where }),
      this.db.discountSettlement.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { items: rows.map(toRecord), total, amount: round2(sum._sum.amount) };
  }

  async countByStatus(filter: SettlementFilter) {
    const groups = await this.db.discountSettlement.groupBy({
      by: ['status'],
      where: this.settlementWhere(filter, false),
      _count: { _all: true },
      _sum: { amount: true },
    });
    return Object.fromEntries(
      groups.map((g) => [g.status, { count: g._count._all, amount: round2(g._sum.amount) }]),
    ) as Partial<Record<SettlementStatus, { count: number; amount: number }>>;
  }

  async settlementLines(id: string): Promise<SettlementLineRecord[]> {
    const lines = await this.db.discountSettlementLine.findMany({
      where: { settlementId: id },
      orderBy: [{ orderDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        orderItemDiscountId: true,
        orderId: true,
        discountRuleId: true,
        discountName: true,
        itemName: true,
        quantity: true,
        orderDate: true,
        customer: true,
        paymentType: true,
        channel: true,
        amount: true,
      },
    });
    const statuses = await this.orderStatuses(lines.map((l) => l.orderId));
    return lines.map((line) => ({
      ...line,
      amount: round2(line.amount),
      orderStatus: statuses.get(line.orderId) ?? null,
    }));
  }

  async undeliveredOrders(id: string) {
    const lines = await this.db.discountSettlementLine.findMany({
      where: { settlementId: id },
      select: { orderId: true },
      distinct: ['orderId'],
    });
    const statuses = await this.orderStatuses(lines.map((l) => l.orderId));
    return lines
      .map((l) => ({ orderId: l.orderId, status: statuses.get(l.orderId) ?? null }))
      .filter((l) => l.status !== 'DELIVERED');
  }

  private async orderStatuses(orderIds: readonly string[]) {
    const ids = [...new Set(orderIds)];
    const statuses = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 1000) {
      const orders = await this.db.order.findMany({
        where: { id: { in: ids.slice(i, i + 1000) } },
        select: { id: true, status: true },
      });
      for (const order of orders) statuses.set(order.id, order.status);
    }
    return statuses;
  }

  async move(
    id: string,
    from: SettlementStatus,
    to: SettlementStatus,
    changes: SettlementChanges,
  ): Promise<SettlementRecord | null> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const moved = await this.prisma.transaction(async () => {
          const result = await this.db.discountSettlement.updateMany({
            where: { id, status: from },
            data: { ...changes, status: to },
          });
          if (result.count !== 1) return false;
          // Its discounts are due again: the next settlement takes them.
          if (to === 'VOID')
            await this.db.discountSettlementLine.updateMany({
              where: { settlementId: id },
              data: { live: false },
            });
          return true;
        });
        return moved ? this.find(id) : null;
      } catch (error) {
        if (isUniqueViolation(error))
          throw new PaymentReferenceTakenError('This transfer reference is already recorded.');
        // The move only happens from `from`, so running it again is safe.
        if (!isDeadlock(error) || attempt >= 2) throw error;
      }
    }
  }

  async merchant(id: string) {
    return this.db.merchant.findUnique({
      where: { id },
      select: { id: true, name: true, branchId: true, accountNumber: true },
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
