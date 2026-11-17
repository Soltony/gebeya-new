'use client';

import { useTranslations } from 'next-intl';
import { useAgingBorrowers } from '../../hooks/use-reports';
import { formatCount, sumOf } from '../../lib/format';
import {
  AGING_CLASSES,
  type BorrowerAgingRow,
  type ProviderSummary,
  type TableSort,
} from '../../types';
import { AgingBadge, BorrowerCell, Money } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import type { SummaryTabProps } from './fund-utilization-tab';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

const BORROWERS_ORDER: TableSort = { by: 'daysOverdue', dir: 'desc' };

interface ProviderAgingRow {
  providerId: string;
  name: string;
  aging: ProviderSummary['agingReport'];
}

/** An amount over how many loans it covers. */
function AmountOfLoans({ amount, loans, bold }: { amount: number; loans: number; bold?: boolean }) {
  return (
    <>
      <Money value={amount} bold={bold} />
      <div className="text-xs font-normal text-muted-foreground">
        {formatCount(loans)} {loans === 1 ? 'loan' : 'loans'}
      </div>
    </>
  );
}

function ProviderAging({
  providers,
  summaries,
  isLoading,
  isFetching,
  error,
  onRetry,
}: SummaryTabProps) {
  const t = useTranslations('reports.agingTab');
  const tf = useTranslations('reports.filters');
  const rows = providers.flatMap((p): ProviderAgingRow[] => {
    const summary = summaries.find((s) => s.providerId === p.id);
    return summary ? [{ providerId: p.id, name: p.name, aging: summary.agingReport }] : [];
  });
  const showTotals = rows.length > 1;
  const sum = (pick: (row: ProviderAgingRow) => number) => sumOf(rows, pick);

  const columns: ReportColumn<ProviderAgingRow>[] = [
    { id: 'provider', header: t('provider'), cell: (r) => r.name },
    ...AGING_CLASSES.map((c): ReportColumn<ProviderAgingRow> => ({
      id: c.key,
      header: (
        <span className="inline-flex flex-col items-end leading-tight">
          {tf(`aging.${c.key}`)}
          <span className="text-[11px] font-normal">{tf(`agingDays.${c.key}`)}</span>
        </span>
      ),
      align: 'right',
      cell: (r) => (
        <AmountOfLoans amount={r.aging.bucketAmounts[c.key]} loans={r.aging.buckets[c.key]} />
      ),
      footer: showTotals ? (
        <AmountOfLoans
          amount={sum((r) => r.aging.bucketAmounts[c.key])}
          loans={sum((r) => r.aging.buckets[c.key])}
        />
      ) : undefined,
    })),
    {
      id: 'total',
      header: t('totalOverdue'),
      align: 'right',
      cell: (r) => (
        <AmountOfLoans amount={r.aging.totalOverdueAmount} loans={r.aging.totalOverdue} bold />
      ),
      footer: showTotals ? (
        <AmountOfLoans
          amount={sum((r) => r.aging.totalOverdueAmount)}
          loans={sum((r) => r.aging.totalOverdue)}
          bold
        />
      ) : undefined,
    },
  ];

  return (
    <ReportTable
      caption={t('agingByProvider')}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.providerId}
      isLoading={isLoading}
      isFetching={isFetching}
      error={error}
      onRetry={onRetry}
      footerLabel={t('allProviders')}
      emptyMessage={t('noOverdueLoans')}
    />
  );
}

function BorrowerAging(props: ReportTabProps) {
  const t = useTranslations('reports.agingTab');
  const tf = useTranslations('reports.filters');
  const { filters } = props;
  // Aging is a snapshot as of today: the period does not apply.
  const result = useAgingBorrowers({
    providerId: filters.providerId,
    page: String(filters.page),
    pageSize: String(filters.pageSize),
    ...(filters.search && { search: filters.search }),
    ...(filters.sort && { sortBy: filters.sort.by, sortDir: filters.sort.dir }),
  });
  const rows = result.data?.data;
  const total = (pick: (row: BorrowerAgingRow) => number, bold?: boolean) => (
    <Money value={sumOf(rows ?? [], pick)} bold={bold} />
  );

  const columns: ReportColumn<BorrowerAgingRow>[] = [
    ...(filters.providerId === 'all'
      ? [
          {
            id: 'provider',
            header: t('provider'),
            sortKey: 'provider',
            cell: (r: BorrowerAgingRow) => r.provider,
          },
        ]
      : []),
    {
      id: 'borrower',
      header: t('borrower'),
      cell: (r) => (
        <BorrowerCell name={r.borrowerName} phone={r.borrowerPhone} account={r.borrowerAccount} />
      ),
    },
    {
      id: 'loans',
      header: t('loans'),
      align: 'right',
      cell: (r) => <span className="tabular-nums">{r.loanCount}</span>,
    },
    {
      id: 'daysOverdue',
      header: t('daysOverdue'),
      align: 'right',
      sortKey: 'daysOverdue',
      cell: (r) => <span className="tabular-nums">{r.daysOverdue}</span>,
    },
    {
      id: 'category',
      header: t('category'),
      cell: (r) => <AgingBadge classification={r.classification} />,
    },
    {
      id: 'principal',
      header: t('principalOutstanding'),
      align: 'right',
      sortKey: 'principalOutstanding',
      cell: (r) => <Money value={r.principalOutstanding} />,
      footer: total((r) => r.principalOutstanding),
    },
    {
      id: 'interest',
      header: t('interestOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.interestOutstanding} />,
      footer: total((r) => r.interestOutstanding),
    },
    {
      id: 'serviceFee',
      header: t('serviceFeeOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.serviceFeeOutstanding} />,
      footer: total((r) => r.serviceFeeOutstanding),
    },
    {
      id: 'penalty',
      header: t('penaltyOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.penaltyOutstanding} />,
      footer: total((r) => r.penaltyOutstanding),
    },
    {
      id: 'total',
      header: t('totalOutstanding'),
      align: 'right',
      sortKey: 'totalOutstanding',
      cell: (r) => <Money value={r.totalOutstanding} bold />,
      footer: total((r) => r.totalOutstanding, true),
    },
  ];

  return (
    <ReportTable
      caption={t('borrowerLevelAging')}
      columns={columns}
      rows={rows}
      rowKey={(r) => `${r.providerId}:${r.borrowerId}`}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      {...tabSort(props, BORROWERS_ORDER)}
      paging={tabPaging(result.data, props)}
      footerLabel={totalsLabel(result.data)}
      emptyMessage={t('noOverdueBorrowers')}
    />
  );
}

/**
 * Overdue loans as of today: per provider (amount and loans in each class, each
 * loan classed by its own days overdue), then per borrower (classed by their
 * oldest overdue loan).
 */
export function AgingTab({ summary, ...props }: ReportTabProps & { summary: SummaryTabProps }) {
  const t = useTranslations('reports.agingTab');
  const tf = useTranslations('reports.filters');
  return (
    <div className="space-y-6">
      <ProviderAging {...summary} />
      <section className="space-y-2">
        <h3 className="text-lg font-medium">{t('borrowerLevelAging2')}</h3>
        <BorrowerAging {...props} />
      </section>
    </div>
  );
}
