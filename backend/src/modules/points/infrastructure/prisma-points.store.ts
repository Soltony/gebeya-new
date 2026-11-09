import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService, type DbClient } from '#core/infrastructure/prisma/prisma.service.js';
import { prismaCode, withDeadlockRetry } from './deadlock-retry.js';
import {
  GuardViolationError,
  applyEntry,
  balancesFromLedger,
  entryEffect,
  ledgerReference,
  reconcile,
  type Balances,
  type EntryType,
  type SourceType,
} from '../domain/ledger.js';
import { parsePointsConfig } from '../application/points-config.schema.js';
import { centsToDecimalString, toCents } from '../domain/rate.js';
import type { RedemptionPaymentType } from '../domain/redemption.js';
import {
  InsufficientPointsError,
  WalletNotFoundError,
  type ConfigVersionRecord,
  type LedgerTotals,
  type NewRedemption,
  type OpenRedemption,
  type PointsStore,
  type PostEntry,
  type PostResult,
  type RedemptionMismatch,
  type RedemptionRecord,
  type RedemptionStatus,
  type ReservedMismatch,
  type TransactionListFilter,
  type TransactionRecord,
  type WalletListFilter,
  type WalletMismatch,
  type WalletRecord,
} from '../application/points.ports.js';

const decimalCents = (value: Prisma.Decimal | null): number | null =>
  value == null ? null : toCents(Number(value.toString()));

const decimal = (cents: number) => new Prisma.Decimal(centsToDecimalString(cents));

type WalletRow = Prisma.PointsWalletGetPayload<object>;
type TransactionRow = Prisma.PointsTransactionGetPayload<object>;
type RedemptionRow = Prisma.PointsRedemptionGetPayload<object>;
type ConfigRow = Prisma.PointsConfigurationVersionGetPayload<object>;

const toWallet = (row: WalletRow): WalletRecord => ({ ...row });

const balancesOf = (row: WalletRow): Balances => ({
  pendingPoints: row.pendingPoints,
  availablePoints: row.availablePoints,
  reservedPoints: row.reservedPoints,
  totalEarned: row.totalEarned,
  totalRedeemed: row.totalRedeemed,
  totalReversed: row.totalReversed,
  totalAdjusted: row.totalAdjusted,
});

const toTransaction = ({ birrAmount, ...row }: TransactionRow): TransactionRecord => ({
  ...row,
  type: row.type as EntryType,
  sourceType: row.sourceType as SourceType,
  birrCents: decimalCents(birrAmount),
});

const toRedemption = ({ discountAmount, ...row }: RedemptionRow): RedemptionRecord => ({
  ...row,
  discountCents: decimalCents(discountAmount) ?? 0,
  paymentType: row.paymentType as RedemptionPaymentType,
  status: row.status as RedemptionStatus,
});

function toConfig(row: ConfigRow): ConfigVersionRecord {
  const parsed = parsePointsConfig({
    ratePoints: row.ratePoints,
    rateBirrCents: row.rateBirrCents,
    redemptionEnabled: row.redemptionEnabled,
    minRedemptionPoints: row.minRedemptionPoints,
    maxRedemptionPercent: Number(row.maxRedemptionPercent.toString()),
  });
  if (!parsed.ok) throw new Error(`Points settings version ${row.version} are invalid`);
  return {
    version: row.version,
    config: parsed.config,
    createdById: row.createdById,
    approvedById: row.approvedById,
    createdAt: row.createdAt,
  };
}

@Injectable()
export class PrismaPointsStore implements PointsStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  async latestConfig(): Promise<ConfigVersionRecord | null> {
    const row = await this.db.pointsConfigurationVersion.findFirst({
      orderBy: { version: 'desc' },
    });
    return row ? toConfig(row) : null;
  }

  async listConfigVersions(): Promise<ConfigVersionRecord[]> {
    const rows = await this.db.pointsConfigurationVersion.findMany({
      orderBy: { version: 'desc' },
    });
    return rows.map(toConfig);
  }

  async publishConfig(input: Parameters<PointsStore['publishConfig']>[0]) {
    const latest = await this.db.pointsConfigurationVersion.findFirst({
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const row = await this.db.pointsConfigurationVersion.create({
      data: {
        version: (latest?.version ?? 0) + 1,
        ratePoints: input.config.ratePoints,
        rateBirrCents: input.config.rateBirrCents,
        redemptionEnabled: input.config.redemptionEnabled,
        minRedemptionPoints: input.config.minRedemptionPoints,
        maxRedemptionPercent: new Prisma.Decimal(input.config.maxRedemptionPercent.toFixed(2)),
        createdById: input.createdById,
        approvedById: input.approvedById,
        changeRequestId: input.changeRequestId,
      },
    });
    return toConfig(row);
  }

  // ── Wallets and the ledger ────────────────────────────────────────────────

  async findWallet(customerId: string, db?: DbClient): Promise<WalletRecord | null> {
    const row = await (db ?? this.db).pointsWallet.findUnique({ where: { customerId } });
    return row ? toWallet(row) : null;
  }

  async ensureWallet(customerId: string): Promise<WalletRecord> {
    const existing = await this.findWallet(customerId);
    if (existing) return existing;
    try {
      return toWallet(await this.prisma.client.pointsWallet.create({ data: { customerId } }));
    } catch (error) {
      // Created by a concurrent request a moment ago.
      if (prismaCode(error) === 'P2002') return (await this.findWallet(customerId))!;
      throw error;
    }
  }

  async post(entry: PostEntry, db?: DbClient): Promise<PostResult> {
    if (db) return this.postIn(db, entry);
    return withDeadlockRetry(
      () => this.prisma.transaction(() => this.postIn(this.prisma.db, entry)),
      this.prisma.inTransaction,
    );
  }

  private async postIn(db: DbClient, entry: PostEntry): Promise<PostResult> {
    const effect = entryEffect(entry.type, entry.points);
    // The update locks the wallet row until the transaction ends: changes to
    // one wallet run one after the other, so the checks below are race-free.
    let locked: WalletRow;
    try {
      locked = await db.pointsWallet.update({
        where: { customerId: entry.customerId },
        data: { version: { increment: 1 } },
      });
    } catch (error) {
      if (prismaCode(error) === 'P2025') throw new WalletNotFoundError(entry.customerId);
      throw error;
    }
    const existing = await db.pointsTransaction.findUnique({
      where: { idempotencyKey: entry.idempotencyKey },
    });
    if (existing)
      return { transaction: toTransaction(existing), wallet: toWallet(locked), duplicate: true };

    let next: Balances;
    try {
      next = applyEntry(balancesOf(locked), entry.type, effect);
    } catch (error) {
      if (error instanceof GuardViolationError)
        throw new InsufficientPointsError(error.violation, error.balances);
      throw error;
    }
    const wallet = await db.pointsWallet.update({ where: { id: locked.id }, data: next });
    const transaction = await db.pointsTransaction.create({
      data: {
        reference: ledgerReference(new Date(), randomInt),
        idempotencyKey: entry.idempotencyKey,
        walletId: locked.id,
        type: entry.type,
        points: effect.points,
        pendingDelta: effect.pendingDelta,
        availableDelta: effect.availableDelta,
        reservedDelta: effect.reservedDelta,
        pendingAfter: next.pendingPoints,
        availableAfter: next.availablePoints,
        reservedAfter: next.reservedPoints,
        sourceType: entry.sourceType,
        sourceId: entry.sourceId,
        ratePoints: entry.rate?.ratePoints ?? null,
        rateBirrCents: entry.rate?.rateBirrCents ?? null,
        birrAmount: entry.birrCents != null ? decimal(entry.birrCents) : null,
        note: entry.note?.slice(0, 500) ?? null,
        createdById: entry.createdById ?? null,
        approvedById: entry.approvedById ?? null,
      },
    });
    return { transaction: toTransaction(transaction), wallet: toWallet(wallet), duplicate: false };
  }

  async listWallets(filter: WalletListFilter) {
    const digits = filter.search?.replace(/\D/g, '');
    const where: Prisma.PointsWalletWhereInput = digits ? { customerId: { contains: digits } } : {};
    const [rows, total] = await Promise.all([
      this.db.pointsWallet.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.db.pointsWallet.count({ where }),
    ]);
    return { rows: rows.map(toWallet), total };
  }

  async listTransactions(filter: TransactionListFilter) {
    const search = filter.search?.trim();
    const where: Prisma.PointsTransactionWhereInput = {
      ...(filter.customerId ? { wallet: { customerId: filter.customerId } } : {}),
      ...(filter.type ? { type: filter.type } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search.toUpperCase() } },
              { sourceId: { contains: search } },
              { note: { contains: search } },
              { wallet: { customerId: { contains: search.replace(/\D/g, '') || search } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.pointsTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.db.pointsTransaction.count({ where }),
    ]);
    return { rows: rows.map(toTransaction), total };
  }

  async totals(): Promise<LedgerTotals> {
    const agg = await this.db.pointsWallet.aggregate({
      _count: { _all: true },
      _sum: {
        pendingPoints: true,
        availablePoints: true,
        reservedPoints: true,
        totalEarned: true,
        totalRedeemed: true,
        totalReversed: true,
        totalAdjusted: true,
      },
    });
    const s = agg._sum;
    return {
      wallets: agg._count._all,
      pendingPoints: s.pendingPoints ?? 0,
      availablePoints: s.availablePoints ?? 0,
      reservedPoints: s.reservedPoints ?? 0,
      totalEarned: s.totalEarned ?? 0,
      totalRedeemed: s.totalRedeemed ?? 0,
      totalReversed: s.totalReversed ?? 0,
      totalAdjusted: s.totalAdjusted ?? 0,
    };
  }

  // ── Redemptions ───────────────────────────────────────────────────────────

  async createRedemption(input: NewRedemption, db?: DbClient): Promise<RedemptionRecord> {
    const row = await (db ?? this.db).pointsRedemption.create({
      data: {
        orderId: input.orderId,
        walletId: input.walletId,
        customerId: input.customerId,
        requestId: input.requestId,
        points: input.points,
        discountAmount: decimal(input.discountCents),
        ratePoints: input.rate.ratePoints,
        rateBirrCents: input.rate.rateBirrCents,
        configVersion: input.configVersion,
        paymentType: input.paymentType,
      },
    });
    return toRedemption(row);
  }

  async findRedemptionByOrder(orderId: string, db?: DbClient) {
    const row = await (db ?? this.db).pointsRedemption.findUnique({ where: { orderId } });
    return row ? toRedemption(row) : null;
  }

  async findRedemptionByRequest(requestId: string, db?: DbClient) {
    const row = await (db ?? this.db).pointsRedemption.findUnique({ where: { requestId } });
    return row ? toRedemption(row) : null;
  }

  async transitionRedemption(
    orderId: string,
    from: readonly RedemptionStatus[],
    to: RedemptionStatus,
    data: { refundedPoints?: number; closedAt?: Date | null; whenRefunded?: number } = {},
  ): Promise<boolean> {
    const { count } = await this.db.pointsRedemption.updateMany({
      where: {
        orderId,
        status: { in: [...from] },
        ...(data.whenRefunded != null ? { refundedPoints: data.whenRefunded } : {}),
      },
      data: {
        status: to,
        ...(data.refundedPoints != null ? { refundedPoints: data.refundedPoints } : {}),
        ...(data.closedAt !== undefined ? { closedAt: data.closedAt } : {}),
      },
    });
    return count === 1;
  }

  async redemptionsToSettle(limit: number): Promise<OpenRedemption[]> {
    const due = await this.db.$queryRaw<
      Array<{ id: string; orderStatus: string | null }>
    >(Prisma.sql`
      SELECT TOP (${limit}) [r].[id], [o].[status] AS [orderStatus]
      FROM [dbo].[PointsRedemption] AS [r]
      LEFT JOIN [dbo].[Order] AS [o] ON [o].[id] = [r].[orderId]
      WHERE ([r].[status] = 'RESERVED' AND ([o].[id] IS NULL OR [o].[status] IN ('DELIVERED', 'CANCELLED')))
         OR ([r].[status] = 'REDEEMED' AND [o].[status] = 'CANCELLED')
      ORDER BY [r].[createdAt]`);
    if (!due.length) return [];
    const status = new Map(due.map((d) => [d.id, d.orderStatus]));
    const rows = await this.db.pointsRedemption.findMany({
      where: { id: { in: [...status.keys()] } },
    });
    return rows.map((row) => ({ ...toRedemption(row), orderStatus: status.get(row.id) ?? null }));
  }

  // ── Reconciliation ────────────────────────────────────────────────────────

  async walletMismatches(): Promise<WalletMismatch[]> {
    const [sums, wallets] = await Promise.all([
      this.db.pointsTransaction.groupBy({
        by: ['walletId', 'type'],
        _sum: { points: true, pendingDelta: true, availableDelta: true, reservedDelta: true },
      }),
      this.db.pointsWallet.findMany(),
    ]);
    const byWallet = new Map<string, Parameters<typeof balancesFromLedger>[0][number][]>();
    for (const s of sums) {
      const list = byWallet.get(s.walletId) ?? [];
      list.push({
        type: s.type as EntryType,
        points: s._sum.points ?? 0,
        pendingDelta: s._sum.pendingDelta ?? 0,
        availableDelta: s._sum.availableDelta ?? 0,
        reservedDelta: s._sum.reservedDelta ?? 0,
      });
      byWallet.set(s.walletId, list);
    }
    const mismatches: WalletMismatch[] = [];
    for (const row of wallets) {
      const wallet = balancesOf(row);
      const ledger = balancesFromLedger(byWallet.get(row.id) ?? []);
      const fields = reconcile(wallet, ledger);
      if (fields.length) mismatches.push({ customerId: row.customerId, fields, wallet, ledger });
    }
    return mismatches;
  }

  async redemptionMismatches(): Promise<RedemptionMismatch[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        orderId: string;
        status: string;
        orderStatus: string | null;
        redemptionCents: number;
        orderDiscountCents: number;
      }>
    >(Prisma.sql`
      SELECT [r].[orderId], [r].[status], MAX([o].[status]) AS [orderStatus],
             CAST(ROUND([r].[discountAmount] * 100, 0) AS INT) AS [redemptionCents],
             CAST(ROUND(COALESCE(SUM([d].[amount]), 0) * 100, 0) AS INT) AS [orderDiscountCents]
      FROM [dbo].[PointsRedemption] AS [r]
      LEFT JOIN [dbo].[Order] AS [o] ON [o].[id] = [r].[orderId]
      LEFT JOIN [dbo].[OrderItem] AS [oi] ON [oi].[orderId] = [r].[orderId]
      LEFT JOIN [dbo].[OrderItemDiscount] AS [d]
        ON [d].[orderItemId] = [oi].[id] AND [d].[type] = 'LOYALTY_POINTS'
      GROUP BY [r].[orderId], [r].[status], [r].[discountAmount]
      HAVING ([r].[status] IN ('RESERVED', 'REDEEMED', 'REFUNDED')
              AND CAST(ROUND([r].[discountAmount] * 100, 0) AS INT)
                  <> CAST(ROUND(COALESCE(SUM([d].[amount]), 0) * 100, 0) AS INT))
          OR ([r].[status] = 'RELEASED' AND MAX([o].[status]) = 'DELIVERED')`);
    return rows.map((r) => ({
      orderId: r.orderId,
      status: r.status as RedemptionStatus,
      orderStatus: r.orderStatus,
      redemptionCents: Number(r.redemptionCents),
      orderDiscountCents: Number(r.orderDiscountCents),
    }));
  }

  async reservedMismatches(): Promise<ReservedMismatch[]> {
    const rows = await this.db.$queryRaw<
      Array<{ customerId: string; walletReserved: number; openRedemptions: number }>
    >(Prisma.sql`
      SELECT [w].[customerId], [w].[reservedPoints] AS [walletReserved],
             COALESCE(SUM([r].[points]), 0) AS [openRedemptions]
      FROM [dbo].[PointsWallet] AS [w]
      LEFT JOIN [dbo].[PointsRedemption] AS [r] ON [r].[walletId] = [w].[id] AND [r].[status] = 'RESERVED'
      GROUP BY [w].[customerId], [w].[reservedPoints]
      HAVING [w].[reservedPoints] <> COALESCE(SUM([r].[points]), 0)`);
    return rows.map((r) => ({
      customerId: r.customerId,
      walletReserved: Number(r.walletReserved),
      openRedemptions: Number(r.openRedemptions),
    }));
  }
}

/** PrismaService transactions with deadlock retries, for the points services. */
@Injectable()
export class PrismaTransactionRunner {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    return withDeadlockRetry(() => this.prisma.transaction(work), this.prisma.inTransaction);
  }
}
