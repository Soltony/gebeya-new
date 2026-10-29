/* Moved from gebeya/src/app/api/reports/collections/route.ts; collections are summed per provider and day in the database. */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { Prisma } from '#generated/prisma/client.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  reportPage,
  reportPaging,
  reportPeriod,
  reportProvider,
  reportSort,
  reportTzOffset,
  skipOf,
  type Paging,
  type ReportPage,
  type ReportPeriod,
  type ReportSort,
} from './report-params.js';

export const COLLECTION_SORT_COLUMNS = [
  'date',
  'provider',
  'principal',
  'interest',
  'serviceFee',
  'penalty',
  'tax',
  'total',
] as const;
export type CollectionSortColumn = (typeof COLLECTION_SORT_COLUMNS)[number];
export const DEFAULT_COLLECTION_SORT: ReportSort<CollectionSortColumn> = {
  by: 'date',
  dir: 'desc',
};

/** Result columns the rows can be ordered by (never user text). */
const ORDER_COLUMNS: Record<CollectionSortColumn, string> = {
  date: '[day]',
  provider: '[provider]',
  principal: '[principal]',
  interest: '[interest]',
  serviceFee: '[serviceFee]',
  penalty: '[penalty]',
  tax: '[tax]',
  total: '[total]',
};

export interface CollectionReportFilter {
  /** null = every provider. */
  providerId: string | null;
  period: ReportPeriod;
  /** Minutes east of UTC: rows fall on the user's calendar days. */
  tzOffset: number;
}

export interface CollectionAmounts {
  principal: number;
  interest: number;
  serviceFee: number;
  penalty: number;
  tax: number;
  total: number;
}

export interface CollectionRow extends CollectionAmounts {
  providerId: string;
  provider: string;
  /** yyyy-MM-dd */
  date: string;
}

type AmountsRow = { [K in keyof CollectionAmounts]: number | null };

const SUMS = Prisma.sql`
  SUM(CASE WHEN [r].[category] = 'principal' THEN [r].[amount] ELSE 0 END) AS [principal],
  SUM(CASE WHEN [r].[category] = 'interest' THEN [r].[amount] ELSE 0 END) AS [interest],
  SUM(CASE WHEN [r].[category] = 'servicefee' THEN [r].[amount] ELSE 0 END) AS [serviceFee],
  SUM(CASE WHEN [r].[category] = 'penalty' THEN [r].[amount] ELSE 0 END) AS [penalty],
  SUM(CASE WHEN [r].[category] = 'tax' THEN [r].[amount] ELSE 0 END) AS [tax],
  SUM(CASE WHEN [r].[category] IN ('principal', 'interest', 'servicefee', 'penalty', 'tax')
    THEN [r].[amount] ELSE 0 END) AS [total]`;

const amounts = (row: AmountsRow | undefined): CollectionAmounts => ({
  principal: Number(row?.principal ?? 0),
  interest: Number(row?.interest ?? 0),
  serviceFee: Number(row?.serviceFee ?? 0),
  penalty: Number(row?.penalty ?? 0),
  tax: Number(row?.tax ?? 0),
  total: Number(row?.total ?? 0),
});

/** GET /api/reports/collections — collections by provider and day. */
export function reportCollectionsRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  /** Received (Debit) ledger entries of the period, each on the user's calendar day. */
  function received(filter: CollectionReportFilter): Prisma.Sql {
    const conditions = [Prisma.sql`[le].[type] = 'Debit'`, Prisma.sql`[la].[type] = 'Received'`];
    if (filter.period.gte) conditions.push(Prisma.sql`[je].[date] >= ${filter.period.gte}`);
    if (filter.period.lte) conditions.push(Prisma.sql`[je].[date] <= ${filter.period.lte}`);
    if (filter.providerId) conditions.push(Prisma.sql`[je].[providerId] = ${filter.providerId}`);
    // An integer of minutes (see reportTzOffset), so it is written into the statement.
    const offset = Prisma.raw(String(Math.trunc(filter.tzOffset)));
    return Prisma.sql`
      SELECT [je].[providerId] AS [providerId], [p].[name] AS [provider],
        CONVERT(char(10), CAST(DATEADD(minute, ${offset}, [je].[date]) AS date), 23) AS [day],
        LOWER([la].[category]) AS [category], [le].[amount] AS [amount]
      FROM [dbo].[LedgerEntry] [le]
      JOIN [dbo].[LedgerAccount] [la] ON [la].[id] = [le].[ledgerAccountId]
      JOIN [dbo].[JournalEntry] [je] ON [je].[id] = [le].[journalEntryId]
      JOIN [dbo].[LoanProvider] [p] ON [p].[id] = [je].[providerId]
      WHERE ${Prisma.join(conditions, ' AND ')}`;
  }

  async function query(
    filter: CollectionReportFilter,
    paging: Paging,
    sort: ReportSort<CollectionSortColumn> = DEFAULT_COLLECTION_SORT,
  ): Promise<ReportPage<CollectionRow> & { totals: CollectionAmounts }> {
    const order = [
      { column: ORDER_COLUMNS[sort.by], dir: sort.dir },
      { column: '[day]', dir: 'desc' },
      { column: '[provider]', dir: 'asc' },
      { column: '[providerId]', dir: 'asc' },
    ]
      // SQL Server refuses a column twice in ORDER BY.
      .filter((o, i, all) => all.findIndex((x) => x.column === o.column) === i)
      .map((o) => `${o.column} ${o.dir === 'asc' ? 'ASC' : 'DESC'}`)
      .join(', ');

    const [rows, summary] = await Promise.all([
      prisma.$queryRaw<Array<AmountsRow & { providerId: string; provider: string; day: string }>>(
        Prisma.sql`
          SELECT [r].[providerId], [r].[provider], [r].[day], ${SUMS}
          FROM (${received(filter)}) [r]
          GROUP BY [r].[providerId], [r].[provider], [r].[day]
          ORDER BY ${Prisma.raw(order)}
          OFFSET ${Prisma.raw(String(skipOf(paging)))} ROWS
          FETCH NEXT ${Prisma.raw(String(paging.pageSize))} ROWS ONLY`,
      ),
      prisma.$queryRaw<Array<AmountsRow & { groups: number | null }>>(Prisma.sql`
        SELECT COUNT(DISTINCT CONCAT([r].[providerId], '|', [r].[day])) AS [groups], ${SUMS}
        FROM (${received(filter)}) [r]`),
    ]);

    const data = rows.map((row) => ({
      providerId: row.providerId,
      provider: row.provider,
      date: String(row.day),
      ...amounts(row),
    }));
    return {
      ...reportPage(data, Number(summary[0]?.groups ?? 0), paging),
      totals: amounts(summary[0]),
    };
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['reports']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const paging = reportPaging(searchParams);
    const providerId = reportProvider(user, searchParams.get('providerId'));
    if (providerId === 'none') {
      return NextResponse.json({ ...reportPage([], 0, paging), totals: amounts(undefined) });
    }

    try {
      const page = await query(
        { providerId, period: reportPeriod(searchParams), tzOffset: reportTzOffset(searchParams) },
        paging,
        reportSort(searchParams, COLLECTION_SORT_COLUMNS, DEFAULT_COLLECTION_SORT),
      );
      return NextResponse.json(page);
    } catch (error) {
      console.error('Failed to fetch collections report:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, query };
}

export type ReportCollectionsRoute = ReturnType<typeof reportCollectionsRoute>;
