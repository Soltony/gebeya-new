/* Moved from gebeya/src/app/api/reports/direct-payments/route.ts; the period is shared with the other reports (report-params.ts). */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import { directPaymentRowsScript } from '#modules/repayments/infrastructure/scripts/direct-payment-rows.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  periodFilter,
  reportPage,
  reportPaging,
  reportPeriod,
  skipOf,
  type Paging,
  type ReportPeriod,
} from './report-params.js';

export interface DirectPaymentsFilter {
  /** Payment creation date. */
  period: ReportPeriod;
  /** Transaction id, order, borrower phone, merchant or bank reference. */
  search?: string;
}

/** GET /api/reports/direct-payments — direct order payments. */
export function reportDirectPaymentsRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;
  const { telegramNamesByBorrower } = directPaymentRowsScript(deps);
  async function query(filter: DirectPaymentsFilter, paging: Paging) {
    const where: any = {};
    const createdAt = periodFilter(filter.period);
    if (createdAt) where.createdAt = createdAt;

    const search = filter.search;
    if (search) {
      where.OR = [
        { transactionId: { contains: search } },
        { orderId: { contains: search.replace(/^#/, '').toLowerCase() } },
        { borrowerId: { contains: search } },
        { merchant: { name: { contains: search } } },
        { ft: { cbsReference: { contains: search } } },
      ];
    }

    const [total, records] = await Promise.all([
      prisma.directPendingPayment.count({ where }),
      prisma.directPendingPayment.findMany({
        where,
        // An explicit select so the attempt's keys are never loaded.
        select: {
          id: true,
          transactionId: true,
          orderId: true,
          borrowerId: true,
          merchantId: true,
          customerPhone: true,
          amount: true,
          status: true,
          method: true,
          walletType: true,
          statusDesc: true,
          createdAt: true,
          updatedAt: true,
          completedAt: true,
          order: {
            select: {
              id: true,
              totalAmount: true,
              status: true,
              paymentType: true,
              channel: true,
              createdAt: true,
            },
          },
          borrower: {
            select: {
              id: true,
              provisionedData: {
                select: { data: true },
                take: 1,
                orderBy: { createdAt: 'desc' as const },
              },
            },
          },
          merchant: {
            select: {
              id: true,
              name: true,
              accountNumber: true,
            },
          },
          ft: { select: { cbsReference: true } },
        },
        orderBy: { createdAt: 'desc' as const },
        skip: skipOf(paging),
        take: paging.pageSize,
      }),
    ]);

    const ids = records.map((r) => r.id);
    const [telegramNames, approvals] = await Promise.all([
      telegramNamesByBorrower(records.map((r) => r.borrowerId)),
      ids.length
        ? prisma.pendingChange.findMany({
            where: {
              status: 'PENDING',
              entityType: 'DirectPaymentResolve',
              entityId: { in: ids },
            },
            select: { entityId: true },
          })
        : [],
    ]);
    const awaitingApproval = new Set(approvals.map((a) => a.entityId));

    const data = records.map((r: any) => {
      // Telegram customers have no provisioned data: their name comes from
      // Telegram, and the borrower id is the phone number either way.
      let borrowerName = telegramNames.get(r.borrowerId) ?? 'N/A';
      let borrowerPhone = r.customerPhone || r.borrowerId;
      if (r.borrower?.provisionedData?.[0]?.data) {
        try {
          const parsed = JSON.parse(r.borrower.provisionedData[0].data);
          const nameKey = Object.keys(parsed).find(
            (k) =>
              k.toLowerCase() === 'fullname' ||
              k.toLowerCase() === 'full name' ||
              k.toLowerCase() === 'customername',
          );
          const phoneKey = Object.keys(parsed).find(
            (k) =>
              k.toLowerCase() === 'phonenumber' ||
              k.toLowerCase() === 'phone number' ||
              k.toLowerCase() === 'mobilenumber',
          );
          if (nameKey && parsed[nameKey]) borrowerName = parsed[nameKey];
          if (phoneKey && parsed[phoneKey]) borrowerPhone = parsed[phoneKey];
        } catch {}
      }

      return {
        id: r.id,
        transactionId: r.transactionId,
        orderId: r.orderId,
        orderRef: orderRef(r.orderId),
        channel: r.order?.channel || 'SUPER_APP',
        borrowerId: r.borrowerId,
        borrowerPhone,
        borrowerName,
        merchantId: r.merchantId,
        merchantName: r.merchant?.name || '',
        merchantAccount: r.merchant?.accountNumber || '',
        amount: r.amount,
        status: r.status,
        method: r.method,
        walletType: r.walletType || '',
        cbsReference: r.ft?.cbsReference || '',
        statusDesc: r.statusDesc || '',
        orderStatus: r.order?.status || '',
        awaitingApproval: awaitingApproval.has(r.id),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        completedAt: r.completedAt,
      };
    });

    return reportPage(data, total, paging);
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['reports']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    try {
      const page = await query(
        {
          period: reportPeriod(searchParams),
          search: searchParams.get('search')?.trim() || undefined,
        },
        reportPaging(searchParams),
      );
      return NextResponse.json(page);
    } catch (error) {
      console.error('Error fetching direct payments report:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, query };
}

export type ReportDirectPaymentsRoute = ReturnType<typeof reportDirectPaymentsRoute>;
export type DirectPaymentRow = Awaited<
  ReturnType<ReportDirectPaymentsRoute['query']>
>['data'][number];
