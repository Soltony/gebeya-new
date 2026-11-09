import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService, type DbClient } from '#core/infrastructure/prisma/prisma.service.js';
import { parseRules } from '../application/referral-rules.schema.js';
import type { OrderPaymentType } from '../domain/attribution.js';
import {
  AlreadyAffiliateError,
  CodeTakenError,
  type AffiliateListFilter,
  type AffiliateListRow,
  type AffiliateRecord,
  type AffiliateSource,
  type AffiliateStatus,
  type CommissionRecord,
  type CommissionStatus,
  type CommissionToSettle,
  type NewAffiliate,
  type NewCommission,
  type NewOrderReferral,
  type OpenReferral,
  type OrderReferralRecord,
  type OrderReferralStatus,
  type ReferralStore,
  type RuleSetRecord,
  type RuleSetSummary,
} from '../application/referral.ports.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

type AffiliateRow = Prisma.ReferralAffiliateGetPayload<object>;
type ReferralRow = Prisma.OrderReferralGetPayload<object>;

const toAffiliate = (row: AffiliateRow): AffiliateRecord => ({
  ...row,
  source: row.source as AffiliateSource,
  status: row.status as AffiliateStatus,
});

const toReferral = (row: ReferralRow): OrderReferralRecord => ({
  id: row.id,
  orderId: row.orderId,
  affiliateId: row.affiliateId,
  customerId: row.customerId,
  codeUsed: row.codeUsed,
  ruleVersion: row.ruleVersion,
  paymentType: row.paymentType as OrderPaymentType,
  status: row.status as OrderReferralStatus,
  statusReason: row.statusReason,
  createdAt: row.createdAt,
});

@Injectable()
export class PrismaReferralStore implements ReferralStore {
  private readonly logger = new Logger('ReferralStore');

  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  private toRuleSet(row: {
    version: number;
    config: string;
    createdById: string;
    approvedById: string;
    createdAt: Date;
  }): RuleSetRecord {
    const parsed = parseRules(JSON.parse(row.config));
    if (!parsed.ok) {
      // Stored rules were validated on approval; a row that no longer parses
      // must stop the program rather than pay on rules nobody approved.
      this.logger.error(
        `Referral rules version ${row.version} are invalid: ${parsed.problems.join('; ')}`,
      );
      throw new Error(`Referral rules version ${row.version} are invalid`);
    }
    return {
      version: row.version,
      rules: parsed.rules,
      createdById: row.createdById,
      approvedById: row.approvedById,
      createdAt: row.createdAt,
    };
  }

  async latestRules(): Promise<RuleSetRecord | null> {
    const row = await this.db.referralRuleSetVersion.findFirst({ orderBy: { version: 'desc' } });
    return row ? this.toRuleSet(row) : null;
  }

  async rulesVersion(version: number): Promise<RuleSetRecord | null> {
    const row = await this.db.referralRuleSetVersion.findUnique({ where: { version } });
    return row ? this.toRuleSet(row) : null;
  }

  async listRuleVersions(): Promise<RuleSetSummary[]> {
    return this.db.referralRuleSetVersion.findMany({
      orderBy: { version: 'desc' },
      select: { version: true, createdById: true, approvedById: true, createdAt: true },
    });
  }

  async publishRules(input: {
    rules: RuleSetRecord['rules'];
    createdById: string;
    approvedById: string;
    changeRequestId: string | null;
  }): Promise<RuleSetRecord> {
    const latest = await this.db.referralRuleSetVersion.findFirst({
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    // The unique version refuses a second publish of the same number.
    const row = await this.db.referralRuleSetVersion.create({
      data: {
        version: (latest?.version ?? 0) + 1,
        config: JSON.stringify(input.rules),
        createdById: input.createdById,
        approvedById: input.approvedById,
        changeRequestId: input.changeRequestId,
      },
    });
    return this.toRuleSet(row);
  }

  async findAffiliate(id: string): Promise<AffiliateRecord | null> {
    const row = await this.db.referralAffiliate.findUnique({ where: { id } });
    return row ? toAffiliate(row) : null;
  }

  async findAffiliateByCode(code: string): Promise<AffiliateRecord | null> {
    const row = await this.db.referralAffiliate.findUnique({ where: { code } });
    return row ? toAffiliate(row) : null;
  }

  async findAffiliateByCustomer(phones: readonly string[]): Promise<AffiliateRecord | null> {
    if (!phones.length) return null;
    const row = await this.db.referralAffiliate.findFirst({
      where: { customerId: { in: [...phones] } },
      orderBy: { createdAt: 'asc' },
    });
    return row ? toAffiliate(row) : null;
  }

  async createAffiliate(input: NewAffiliate): Promise<AffiliateRecord> {
    try {
      return toAffiliate(await this.db.referralAffiliate.create({ data: input }));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Which key clashed: the code, or the customer (already an affiliate).
      const byCode = await this.db.referralAffiliate.findUnique({
        where: { code: input.code },
        select: { id: true },
      });
      throw byCode ? new CodeTakenError() : new AlreadyAffiliateError();
    }
  }

  async setAffiliateStatus(
    id: string,
    input: { status: AffiliateStatus; reason: string | null; actorId: string; at: Date },
  ): Promise<AffiliateRecord> {
    const row = await this.db.referralAffiliate.update({
      where: { id },
      data: {
        status: input.status,
        statusReason: input.reason,
        statusChangedById: input.actorId,
        statusChangedAt: input.at,
      },
    });
    return toAffiliate(row);
  }

  async listAffiliates(
    filter: AffiliateListFilter,
  ): Promise<{ rows: AffiliateListRow[]; total: number }> {
    const search = filter.search?.trim();
    const where: Prisma.ReferralAffiliateWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.source ? { source: filter.source } : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search.toUpperCase() } },
              { name: { contains: search } },
              { customerId: { contains: search.replace(/\D/g, '') || search } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.referralAffiliate.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        include: { _count: { select: { referrals: true } } },
      }),
      this.db.referralAffiliate.count({ where }),
    ]);
    return {
      rows: rows.map(({ _count, ...row }) => ({
        ...toAffiliate(row),
        referredOrders: _count.referrals,
      })),
      total,
    };
  }

  countReferredOrdersSince(affiliateId: string, since: Date, db?: DbClient): Promise<number> {
    return (db ?? this.db).orderReferral.count({
      where: { affiliateId, createdAt: { gte: since } },
    });
  }

  async createOrderReferral(input: NewOrderReferral, db: DbClient): Promise<OrderReferralRecord> {
    return toReferral(await db.orderReferral.create({ data: input }));
  }

  // ── Earning ────────────────────────────────────────────────────────────────

  async openReferrals(limit: number, afterId?: string): Promise<OpenReferral[]> {
    const rows = await this.db.orderReferral.findMany({
      where: { status: 'ATTRIBUTED', ...(afterId ? { id: { gt: afterId } } : {}) },
      orderBy: { id: 'asc' },
      take: limit,
      include: {
        affiliate: { select: { id: true, customerId: true, status: true } },
        order: {
          select: {
            status: true,
            paymentType: true,
            totalAmount: true,
            loanId: true,
            directPendingPayments: {
              where: { status: 'COMPLETED' },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    });
    const loanIds = rows.flatMap((r) => (r.order?.loanId ? [r.order.loanId] : []));
    const disbursed = new Set(
      loanIds.length
        ? (
            await this.db.disbursementTransaction.findMany({
              where: { loanId: { in: loanIds }, disbursementStatus: 'SUCCESS' },
              select: { loanId: true },
            })
          ).map((d) => d.loanId)
        : [],
    );
    return rows.map(({ affiliate, order, ...row }) => ({
      ...toReferral(row),
      affiliate: { ...affiliate, status: affiliate.status as AffiliateStatus },
      order: order
        ? {
            status: order.status,
            paymentType: order.paymentType,
            totalCents: toCents(order.totalAmount),
            directPaid: order.directPendingPayments.length > 0,
            bnplDisbursed: !!order.loanId && disbursed.has(order.loanId),
          }
        : null,
    }));
  }

  async closeReferral(
    id: string,
    status: Exclude<OrderReferralStatus, 'ATTRIBUTED'>,
    reason: string | null,
  ): Promise<boolean> {
    const { count } = await this.db.orderReferral.updateMany({
      where: { id, status: 'ATTRIBUTED' },
      data: { status, statusReason: reason },
    });
    return count === 1;
  }

  async earnedPoints(filter: { affiliateId?: string; since?: Date }): Promise<number> {
    const agg = await this.db.referralCommission.aggregate({
      where: {
        ...(filter.affiliateId ? { affiliateId: filter.affiliateId } : {}),
        ...(filter.since ? { createdAt: { gte: filter.since } } : {}),
      },
      _sum: { points: true, reversedPoints: true },
    });
    return (agg._sum.points ?? 0) - (agg._sum.reversedPoints ?? 0);
  }

  async createCommission(input: NewCommission): Promise<CommissionRecord> {
    const { eligibleCents, ...data } = input;
    const row = await this.db.referralCommission.create({
      data: { ...data, eligibleAmount: new Prisma.Decimal(centsToDecimalString(eligibleCents)) },
    });
    return toCommission(row);
  }

  async findCommissionByOrder(orderId: string): Promise<CommissionRecord | null> {
    const row = await this.db.referralCommission.findUnique({ where: { orderId } });
    return row ? toCommission(row) : null;
  }

  async commissionsToSettle(now: Date, limit: number): Promise<CommissionToSettle[]> {
    const due = await this.db.$queryRaw<
      Array<{ id: string; orderStatus: string | null }>
    >(Prisma.sql`
      SELECT TOP (${limit}) [c].[id], [o].[status] AS [orderStatus]
      FROM [dbo].[ReferralCommission] AS [c]
      LEFT JOIN [dbo].[Order] AS [o] ON [o].[id] = [c].[orderId]
      WHERE ([c].[status] = 'PENDING' AND ([c].[holdUntil] <= ${now} OR [o].[id] IS NULL OR [o].[status] <> 'DELIVERED'))
         OR ([c].[status] = 'AVAILABLE' AND ([o].[id] IS NULL OR [o].[status] <> 'DELIVERED'))
      ORDER BY [c].[holdUntil]`);
    if (!due.length) return [];
    const status = new Map(due.map((d) => [d.id, d.orderStatus]));
    const rows = await this.db.referralCommission.findMany({
      where: { id: { in: [...status.keys()] } },
    });
    return rows.map((row) => ({ ...toCommission(row), orderStatus: status.get(row.id) ?? null }));
  }

  async transitionCommission(
    id: string,
    from: readonly CommissionStatus[],
    to: CommissionStatus,
    data: {
      availableAt?: Date;
      closedAt?: Date;
      reason?: string | null;
      reversedPoints?: number;
      whenReversed?: number;
    },
  ): Promise<boolean> {
    const { whenReversed, ...changes } = data;
    const { count } = await this.db.referralCommission.updateMany({
      where: {
        id,
        status: { in: [...from] },
        ...(whenReversed != null ? { reversedPoints: whenReversed } : {}),
      },
      data: { status: to, ...changes },
    });
    return count === 1;
  }
}

type CommissionRow = Prisma.ReferralCommissionGetPayload<object>;

const toCents = (amount: number) => Math.round(Number(amount) * 100 + (amount >= 0 ? 1e-9 : -1e-9));

function centsToDecimalString(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const toCommission = ({ eligibleAmount, ...row }: CommissionRow): CommissionRecord => ({
  ...row,
  eligibleCents: toCents(Number(eligibleAmount.toString())),
  status: row.status as CommissionStatus,
});
