/* Moved from gebeya/src/app/api/reports/provider-summary/route.ts; the figures are read in parallel and the aging in three set-based queries. */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { agingSummary, overdueLoans, type AgingSummary } from './report-aging.js';
import { periodFilter, reportPeriod, type ReportPeriod } from './report-params.js';

export interface ProviderSummary {
  providerId: string;
  portfolioSummary: {
    /** Principal disbursed in the period, and how many loans. */
    disbursed: number;
    disbursedCount: number;
    /** Principal of the loans still unpaid (now), and how many. */
    outstanding: number;
    openCount: number;
  };
  /** Receivable ledger balances (now), as the dashboard shows them. */
  receivables: {
    principal: number;
    interest: number;
    serviceFee: number;
    penalty: number;
    tax: number;
    total: number;
  };
  /** Received in the period, per component. */
  collectionsReport: {
    principal: number;
    interest: number;
    servicefee: number;
    penalty: number;
    total: number;
  };
  /** Principal ever disbursed, as a percentage of the starting capital. */
  fundUtilization: number;
  /** Overdue loans as of today. */
  agingReport: AgingSummary;
}

/** GET /api/reports/provider-summary — per-provider summary. */
export function reportProviderSummaryRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  /** Ledger entries of the provider in the period, summed per account category. */
  async function ledgerTotals(
    providerId: string,
    period: ReportPeriod,
    entryType: 'Debit' | 'Credit',
    accountTypes: string[],
    categories: string[],
  ): Promise<Record<string, number>> {
    const date = periodFilter(period);
    const result = await prisma.ledgerEntry.groupBy({
      by: ['ledgerAccountId'],
      where: {
        journalEntry: { providerId, ...(date && { date }) },
        type: entryType,
        ledgerAccount: { type: { in: accountTypes }, category: { in: categories } },
      },
      _sum: { amount: true },
    });

    const accounts = await prisma.ledgerAccount.findMany({
      where: { id: { in: result.map((r) => r.ledgerAccountId) } },
      select: { id: true, category: true },
    });
    const categoryOf = new Map(accounts.map((acc) => [acc.id, acc.category.toLowerCase()]));

    const totals: Record<string, number> = Object.fromEntries(
      categories.map((category) => [category.toLowerCase(), 0]),
    );
    for (const item of result) {
      const key = categoryOf.get(item.ledgerAccountId);
      if (key && key in totals) totals[key]! += item._sum.amount || 0;
    }
    return totals;
  }

  async function summary(providerId: string, period: ReportPeriod): Promise<ProviderSummary> {
    const disbursedDate = periodFilter(period);
    // Failed external disbursements can be reversed internally; those loans are
    // marked REVERSED and do not count as disbursed.
    const notReversed = { product: { providerId }, repaymentStatus: { not: 'REVERSED' } };

    const [provider, disbursed, everDisbursed, open, receivableAccounts, collections, overdue] =
      await Promise.all([
        prisma.loanProvider.findUnique({
          where: { id: providerId },
          select: { startingCapital: true },
        }),
        prisma.loan.aggregate({
          _sum: { loanAmount: true },
          _count: { _all: true },
          where: { ...notReversed, ...(disbursedDate && { disbursedDate }) },
        }),
        prisma.loan.aggregate({ _sum: { loanAmount: true }, where: notReversed }),
        prisma.loan.aggregate({
          _sum: { loanAmount: true },
          _count: { _all: true },
          where: { product: { providerId }, repaymentStatus: 'Unpaid' },
        }),
        prisma.ledgerAccount.findMany({
          where: { providerId, type: 'Receivable' },
          select: { category: true, balance: true },
        }),
        ledgerTotals(
          providerId,
          period,
          'Debit',
          ['Received'],
          ['Principal', 'Interest', 'ServiceFee', 'Penalty'],
        ),
        overdueLoans(prisma, providerId),
      ]);

    const receivable = (category: string) =>
      receivableAccounts
        .filter((account) => account.category === category)
        .reduce((sum, account) => sum + account.balance, 0);
    const receivables = {
      principal: receivable('Principal'),
      interest: receivable('Interest'),
      serviceFee: receivable('ServiceFee'),
      penalty: receivable('Penalty'),
      tax: receivable('Tax'),
    };

    const totalDisbursedEver = everDisbursed._sum.loanAmount || 0;
    return {
      providerId,
      portfolioSummary: {
        disbursed: disbursed._sum.loanAmount || 0,
        disbursedCount: disbursed._count._all,
        outstanding: open._sum.loanAmount || 0,
        openCount: open._count._all,
      },
      receivables: {
        ...receivables,
        total: Object.values(receivables).reduce((sum, value) => sum + value, 0),
      },
      collectionsReport: {
        principal: collections.principal || 0,
        interest: collections.interest || 0,
        servicefee: collections.servicefee || 0,
        penalty: collections.penalty || 0,
        total: Object.values(collections).reduce((sum, value) => sum + value, 0),
      },
      fundUtilization:
        provider && provider.startingCapital > 0
          ? (totalDisbursedEver / provider.startingCapital) * 100
          : 0,
      agingReport: agingSummary(overdue),
    };
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['reports']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const providerId = searchParams.get('providerId');
    if (!providerId) {
      return NextResponse.json({ error: 'Provider ID is required' }, { status: 400 });
    }

    // Users with loanProviderId are restricted to their own provider; users
    // without one (and with reports permission) can access any provider.
    if (user.loanProviderId && user.loanProviderId !== providerId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only access reports for your own provider.' },
        { status: 403 },
      );
    }

    try {
      return NextResponse.json(await summary(providerId, reportPeriod(searchParams)));
    } catch (error) {
      console.error('Failed to fetch provider report data:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, summary };
}

export type ReportProviderSummaryRoute = ReturnType<typeof reportProviderSummaryRoute>;
