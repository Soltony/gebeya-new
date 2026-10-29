/* Borrower-level aging of the reports screen (it came with the provider summary before). */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { borrowerAging, overdueLoans, type BorrowerAging } from './report-aging.js';
import { borrowerIdentities, phonesMatching } from './report-borrowers.js';
import {
  reportPage,
  reportPaging,
  reportProvider,
  reportSort,
  skipOf,
  type Paging,
  type ReportPage,
  type ReportSort,
} from './report-params.js';

export const AGING_SORT_COLUMNS = [
  'daysOverdue',
  'totalOutstanding',
  'principalOutstanding',
  'provider',
] as const;
export type AgingSortColumn = (typeof AGING_SORT_COLUMNS)[number];
export const DEFAULT_AGING_SORT: ReportSort<AgingSortColumn> = { by: 'daysOverdue', dir: 'desc' };

export interface BorrowerAgingRow extends BorrowerAging {
  borrowerName: string;
  borrowerPhone: string;
  borrowerAccount: string;
  /** What the report shows as the borrower's total outstanding. */
  totalOutstanding: number;
}

export interface AgingBorrowersFilter {
  /** null = every provider. */
  providerId: string | null;
  /** Borrower phone or bank account. */
  search?: string;
}

const totalOutstanding = (row: BorrowerAging) => row.classificationAmount || row.totalOverdue;

function compare(sort: ReportSort<AgingSortColumn>) {
  const value = (row: BorrowerAging): number | string => {
    switch (sort.by) {
      case 'totalOutstanding':
        return totalOutstanding(row);
      case 'principalOutstanding':
        return row.principalOutstanding;
      case 'provider':
        return row.provider;
      default:
        return row.daysOverdue;
    }
  };
  const sign = sort.dir === 'asc' ? 1 : -1;
  return (a: BorrowerAging, b: BorrowerAging) => {
    const x = value(a);
    const y = value(b);
    const order =
      typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return order * sign || a.borrowerId.localeCompare(b.borrowerId);
  };
}

/** GET /api/reports/aging-borrowers — overdue borrowers, classed by their oldest overdue loan. */
export function reportAgingBorrowersRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  async function query(
    filter: AgingBorrowersFilter,
    paging: Paging,
    sort: ReportSort<AgingSortColumn> = DEFAULT_AGING_SORT,
  ): Promise<ReportPage<BorrowerAgingRow>> {
    let rows = borrowerAging(await overdueLoans(prisma, filter.providerId));
    if (filter.search) {
      const search = filter.search;
      const phones = new Set(await phonesMatching(prisma, search));
      rows = rows.filter((row) => row.borrowerId.includes(search) || phones.has(row.borrowerId));
    }
    rows.sort(compare(sort));

    const pageRows = rows.slice(skipOf(paging), skipOf(paging) + paging.pageSize);
    const identities = await borrowerIdentities(
      prisma,
      pageRows.map((row) => row.borrowerId),
    );
    const data = pageRows.map((row) => {
      const identity = identities.get(row.borrowerId);
      return {
        ...row,
        borrowerName: identity?.name ?? '',
        borrowerPhone: identity?.phone ?? row.borrowerId,
        borrowerAccount: identity?.account ?? '',
        totalOutstanding: totalOutstanding(row),
      };
    });
    return reportPage(data, rows.length, paging);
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
        { providerId, search: searchParams.get('search')?.trim() || undefined },
        paging,
        reportSort(searchParams, AGING_SORT_COLUMNS, DEFAULT_AGING_SORT),
      );
      return NextResponse.json(page);
    } catch (error) {
      console.error('Failed to fetch borrower aging:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, query };
}

export type ReportAgingBorrowersRoute = ReturnType<typeof reportAgingBorrowersRoute>;
