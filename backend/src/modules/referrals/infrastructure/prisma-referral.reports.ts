import { Injectable } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type {
  ReferralFigures,
  ReferralReports,
  ReferredOrderFilter,
  ReferredOrderRow,
  ReportPeriod,
} from '../application/referral-reports.ports.js';
import type {
  AffiliateStatus,
  CommissionStatus,
  OrderReferralStatus,
} from '../application/referral.ports.js';
import { qualification } from '../domain/earning.js';
import { disbursementsOf, ORDER_FACTS_SELECT, orderFacts } from './order-facts.js';

const toCents = (value: Prisma.Decimal | number | null | undefined) =>
  Math.round(Number(value ?? 0) * 100);

const createdIn = (period: ReportPeriod) =>
  period.from || period.to
    ? {
        createdAt: {
          ...(period.from ? { gte: period.from } : {}),
          ...(period.to ? { lt: period.to } : {}),
        },
      }
    : {};

/** Commissions that still give points (pending, available, or partly taken back). */
const GIVING: CommissionStatus[] = ['PENDING', 'AVAILABLE', 'REVERSED'];

@Injectable()
export class PrismaReferralReports implements ReferralReports {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async figures(period: ReportPeriod): Promise<ReferralFigures> {
    const [byStatus, bySource, referred, commissions, top] = await Promise.all([
      this.db.referralAffiliate.groupBy({ by: ['status'], _count: { _all: true } }),
      this.db.referralAffiliate.groupBy({ by: ['source'], _count: { _all: true } }),
      this.db.orderReferral.groupBy({
        by: ['status'],
        where: createdIn(period),
        _count: { _all: true },
      }),
      this.db.referralCommission.groupBy({
        by: ['status'],
        where: createdIn(period),
        _count: { _all: true },
        _sum: { points: true, reversedPoints: true, eligibleAmount: true },
      }),
      this.db.referralCommission.groupBy({
        by: ['affiliateId'],
        where: { ...createdIn(period), status: { in: GIVING } },
        _count: { _all: true },
        _sum: { points: true, reversedPoints: true },
        orderBy: { _sum: { points: 'desc' } },
        take: 5,
      }),
    ]);

    const count = <K extends string>(
      rows: Array<Record<string, unknown>>,
      key: string,
      keys: K[],
    ) =>
      Object.fromEntries(
        keys.map((k) => [
          k,
          Number(
            (rows.find((r) => r[key] === k)?._count as { _all: number } | undefined)?._all ?? 0,
          ),
        ]),
      ) as Record<K, number>;

    const points = {
      pendingPoints: 0,
      availablePoints: 0,
      takenBackPoints: 0,
      eligibleCents: 0,
      commissions: 0,
    };
    for (const row of commissions) {
      const given = row._sum.points ?? 0;
      const reversed = row._sum.reversedPoints ?? 0;
      points.commissions += row._count._all;
      if (row.status === 'PENDING') points.pendingPoints += given;
      else if (row.status === 'AVAILABLE') points.availablePoints += given - reversed;
      if (row.status === 'CANCELLED') points.takenBackPoints += given;
      else points.takenBackPoints += reversed;
      if (row.status !== 'CANCELLED') points.eligibleCents += toCents(row._sum.eligibleAmount);
    }

    const names = await this.db.referralAffiliate.findMany({
      where: { id: { in: top.map((t) => t.affiliateId) } },
      select: { id: true, code: true, name: true, status: true },
    });
    const byId = new Map(names.map((n) => [n.id, n]));

    return {
      affiliates: {
        ...count(byStatus, 'status', ['ACTIVE', 'INACTIVE']),
        ...count(bySource, 'source', ['SELF', 'ADMIN']),
      },
      referredOrders: count(referred, 'status', [
        'ATTRIBUTED',
        'EARNED',
        'NOT_ELIGIBLE',
        'CANCELLED',
      ]),
      points,
      top: top.flatMap((t) => {
        const a = byId.get(t.affiliateId);
        return a
          ? [
              {
                affiliateId: a.id,
                code: a.code,
                name: a.name,
                status: a.status as AffiliateStatus,
                points: (t._sum.points ?? 0) - (t._sum.reversedPoints ?? 0),
                commissions: t._count._all,
              },
            ]
          : [];
      }),
    };
  }

  async unprocessedQualified(before: Date, limit: number): Promise<number> {
    // Delivered or cancelled before `before`, and still not settled by the earnings run.
    const rows = await this.db.orderReferral.findMany({
      where: {
        status: 'ATTRIBUTED',
        order: { status: { in: ['DELIVERED', 'CANCELLED'] }, updatedAt: { lt: before } },
      },
      select: { order: { select: ORDER_FACTS_SELECT } },
      take: limit,
    });
    const disbursements = await disbursementsOf(
      this.db,
      rows.flatMap((r) => (r.order?.loanId ? [r.order.loanId] : [])),
    );
    return rows.filter(
      (r) => r.order && qualification(orderFacts(r.order, disbursements)) !== 'WAITING',
    ).length;
  }

  async referredOrders(
    filter: ReferredOrderFilter,
  ): Promise<{ rows: ReferredOrderRow[]; total: number }> {
    const search = filter.search?.trim();
    const where: Prisma.OrderReferralWhereInput = {
      ...createdIn(filter),
      ...(filter.affiliateId ? { affiliateId: filter.affiliateId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(search
        ? {
            OR: [
              { orderId: { contains: search } },
              { codeUsed: { contains: search.toUpperCase() } },
              { customerId: { contains: search.replace(/\D/g, '') || search } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.orderReferral.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        include: {
          affiliate: { select: { id: true, code: true, name: true } },
          order: { select: ORDER_FACTS_SELECT },
          commission: {
            select: {
              points: true,
              reversedPoints: true,
              status: true,
              eligibleAmount: true,
              holdUntil: true,
              availableAt: true,
              reason: true,
            },
          },
        },
      }),
      this.db.orderReferral.count({ where }),
    ]);
    const disbursements = await disbursementsOf(
      this.db,
      rows.flatMap((r) => (r.order?.loanId ? [r.order.loanId] : [])),
    );
    return {
      total,
      rows: rows.map((r) => ({
        referralId: r.id,
        orderId: r.orderId,
        placedAt: r.createdAt,
        codeUsed: r.codeUsed,
        affiliate: r.affiliate,
        customerId: r.customerId,
        paymentType: r.paymentType,
        ruleVersion: r.ruleVersion,
        status: r.status as OrderReferralStatus,
        statusReason: r.statusReason,
        order: r.order ? orderFacts(r.order, disbursements) : null,
        commission: r.commission
          ? {
              points: r.commission.points,
              reversedPoints: r.commission.reversedPoints,
              status: r.commission.status as CommissionStatus,
              eligibleCents: toCents(r.commission.eligibleAmount),
              holdUntil: r.commission.holdUntil,
              availableAt: r.commission.availableAt,
              reason: r.commission.reason,
            }
          : null,
      })),
    };
  }
}
