/* Moved from gebeya/src/app/api/reports/loans/route.ts; filtering, sorting and paging run in the database, borrower names are read in batches. */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { Prisma } from '#generated/prisma/client.js';
import { calculateTotalRepayable } from '#modules/loans/domain/loan-calculator.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  borrowerIdentities,
  loanReportStatus,
  loanSearchWhere,
  loanStatusFilter,
  loanStatusWhere,
  type LoanStatusFilter,
} from './report-borrowers.js';
import {
  periodFilter,
  reportPage,
  reportPaging,
  reportPeriod,
  reportProvider,
  reportSort,
  skipOf,
  type Paging,
  type ReportPage,
  type ReportPeriod,
  type ReportSort,
} from './report-params.js';

export const LOAN_SORT_COLUMNS = [
  'provider',
  'disbursedDate',
  'dueDate',
  'principalDisbursed',
] as const;
export type LoanSortColumn = (typeof LOAN_SORT_COLUMNS)[number];
export const DEFAULT_LOAN_SORT: ReportSort<LoanSortColumn> = { by: 'disbursedDate', dir: 'desc' };

function loanOrder(sort: ReportSort<LoanSortColumn>): Prisma.LoanOrderByWithRelationInput {
  switch (sort.by) {
    case 'provider':
      return { product: { provider: { name: sort.dir } } };
    case 'dueDate':
      return { dueDate: sort.dir };
    case 'principalDisbursed':
      return { loanAmount: sort.dir };
    default:
      return { disbursedDate: sort.dir };
  }
}

export interface LoanReportFilter {
  /** null = every provider. */
  providerId: string | null;
  /** Disbursement date. */
  period: ReportPeriod;
  /** Borrower phone, bank account or loan id. */
  search?: string;
  status?: LoanStatusFilter | null;
}

export interface LoanReportRow {
  provider: string;
  loanId: string;
  borrowerId: string;
  borrowerName: string;
  borrowerPhone: string;
  borrowerAccount: string;
  disbursedDate: Date;
  dueDate: Date;
  principalDisbursed: number;
  principalOutstanding: number;
  interestOutstanding: number;
  serviceFeeOutstanding: number;
  penaltyOutstanding: number;
  totalOutstanding: number;
  status: string;
  daysInArrears: number;
}

/** GET /api/reports/loans — the loan book. */
export function reportLoansRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  async function query(
    filter: LoanReportFilter,
    paging: Paging,
    sort: ReportSort<LoanSortColumn> = DEFAULT_LOAN_SORT,
  ): Promise<ReportPage<LoanReportRow>> {
    const now = new Date();
    // Failed external disbursements can be reversed internally; those loans are
    // marked REVERSED and are not reported.
    const conditions: Prisma.LoanWhereInput[] = [{ repaymentStatus: { not: 'REVERSED' } }];
    const disbursed = periodFilter(filter.period);
    if (disbursed) conditions.push({ disbursedDate: disbursed });
    if (filter.providerId) conditions.push({ product: { providerId: filter.providerId } });
    if (filter.status) conditions.push(loanStatusWhere(filter.status, now));
    if (filter.search) conditions.push(await loanSearchWhere(prisma, filter.search));
    const where: Prisma.LoanWhereInput = { AND: conditions };

    const [total, loans, taxConfigs] = await Promise.all([
      prisma.loan.count({ where }),
      prisma.loan.findMany({
        where,
        include: {
          product: { include: { provider: { select: { name: true } } } },
          payments: { select: { amount: true, date: true } },
        },
        orderBy: [loanOrder(sort), { id: 'desc' }],
        skip: skipOf(paging),
        take: paging.pageSize,
      }),
      prisma.tax.findMany(),
    ]);
    const identities = await borrowerIdentities(
      prisma,
      loans.map((loan) => loan.borrowerId),
    );

    const rows = loans.map((loan): LoanReportRow => {
      const { total, principal, interest, penalty, serviceFee } = calculateTotalRepayable(
        loan as any,
        loan.product as any,
        taxConfigs as any,
        now,
      );

      // Repayments settle penalty, then service fee, then interest, then principal.
      const totalRepaid = loan.repaidAmount || 0;
      const penaltyPaid = Math.min(totalRepaid, penalty);
      const serviceFeePaid = Math.min(Math.max(0, totalRepaid - penalty), serviceFee);
      const interestPaid = Math.min(Math.max(0, totalRepaid - penalty - serviceFee), interest);
      // Capped like the other components: anything repaid beyond the total
      // (refundable overpayment, legacy cent rounding) is not negative principal.
      const principalPaid = Math.min(
        Math.max(0, totalRepaid - penalty - serviceFee - interest),
        principal,
      );

      const identity = identities.get(loan.borrowerId);
      const { status, daysInArrears } = loanReportStatus(loan, now);
      return {
        provider: loan.product.provider.name,
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        borrowerName: identity?.name ?? '',
        borrowerPhone: identity?.phone ?? loan.borrowerId,
        borrowerAccount: identity?.account ?? '',
        disbursedDate: loan.disbursedDate,
        dueDate: loan.dueDate,
        principalDisbursed: loan.loanAmount,
        principalOutstanding: principal - principalPaid,
        interestOutstanding: interest - interestPaid,
        serviceFeeOutstanding: serviceFee - serviceFeePaid,
        penaltyOutstanding: penalty - penaltyPaid,
        totalOutstanding: Math.max(0, total - totalRepaid),
        status,
        daysInArrears,
      };
    });

    return reportPage(rows, total, paging);
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['reports']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const paging = reportPaging(searchParams);
    const providerId = reportProvider(user, searchParams.get('providerId'));
    if (providerId === 'none') return NextResponse.json(reportPage([], 0, paging));

    try {
      const page = await query(
        {
          providerId,
          period: reportPeriod(searchParams),
          search: searchParams.get('search')?.trim() || undefined,
          status: loanStatusFilter(searchParams.get('status')),
        },
        paging,
        reportSort(searchParams, LOAN_SORT_COLUMNS, DEFAULT_LOAN_SORT),
      );
      return NextResponse.json(page);
    } catch (error) {
      console.error('Failed to fetch loans report:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, query };
}

export type ReportLoansRoute = ReturnType<typeof reportLoansRoute>;
