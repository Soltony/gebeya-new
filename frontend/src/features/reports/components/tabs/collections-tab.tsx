'use client';

import { useCollectionsReport } from '../../hooks/use-reports';
import { reportQuery } from '../../lib/report-filters';
import type { CollectionAmounts, CollectionRow, TableSort } from '../../types';
import { Money } from '../report-cells';
import { ReportTable, type ReportColumn } from '../report-table';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

const COLLECTIONS_ORDER: TableSort = { by: 'date', dir: 'desc' };

const AMOUNTS: Array<{ key: keyof CollectionAmounts; header: string }> = [
  { key: 'principal', header: 'Principal Received' },
  { key: 'interest', header: 'Interest Received' },
  { key: 'serviceFee', header: 'Service Fee Received' },
  { key: 'penalty', header: 'Penalty Received' },
  { key: 'tax', header: 'Tax Received' },
  { key: 'total', header: 'Total Collected' },
];

/** Collections per provider and day; the totals row covers every day, not just this page. */
export function CollectionsTab(props: ReportTabProps) {
  // Collections are summed per day: the search box does not apply.
  const result = useCollectionsReport(reportQuery({ ...props.filters, search: '' }));
  const totals = result.data?.totals;

  const columns: ReportColumn<CollectionRow>[] = [
    { id: 'provider', header: 'Provider', sortKey: 'provider', cell: (r) => r.provider },
    {
      id: 'date',
      header: 'Date',
      sortKey: 'date',
      cell: (r) => r.date,
      className: 'whitespace-nowrap',
    },
    ...AMOUNTS.map(({ key, header }): ReportColumn<CollectionRow> => ({
      id: key,
      header,
      align: 'right',
      sortKey: key,
      cell: (r) => <Money value={r[key]} bold={key === 'total'} />,
      footer: totals ? <Money value={totals[key]} bold={key === 'total'} /> : undefined,
    })),
  ];

  return (
    <ReportTable
      caption="Collections"
      columns={columns}
      rows={result.data?.data}
      rowKey={(r) => `${r.providerId}:${r.date}`}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      {...tabSort(props, COLLECTIONS_ORDER)}
      paging={tabPaging(result.data, props)}
      footerLabel="Total"
      emptyMessage="No collections in this period."
    />
  );
}
