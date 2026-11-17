'use client';

import { useTranslations } from 'next-intl';
import { useCollectionsReport } from '../../hooks/use-reports';
import { reportQuery } from '../../lib/report-filters';
import type { CollectionAmounts, CollectionRow, TableSort } from '../../types';
import { Money } from '../report-cells';
import { ReportTable, type ReportColumn } from '../report-table';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

const COLLECTIONS_ORDER: TableSort = { by: 'date', dir: 'desc' };

const AMOUNTS: Array<{ key: keyof CollectionAmounts }> = [
  { key: 'principal' },
  { key: 'interest' },
  { key: 'serviceFee' },
  { key: 'penalty' },
  { key: 'tax' },
  { key: 'total' },
];

/** Collections per provider and day; the totals row covers every day, not just this page. */
export function CollectionsTab(props: ReportTabProps) {
  const t = useTranslations('reports.collectionsTab');
  // Collections are summed per day: the search box does not apply.
  const result = useCollectionsReport(reportQuery({ ...props.filters, search: '' }));
  const totals = result.data?.totals;

  const columns: ReportColumn<CollectionRow>[] = [
    { id: 'provider', header: t('provider'), sortKey: 'provider', cell: (r) => r.provider },
    {
      id: 'date',
      header: t('date'),
      sortKey: 'date',
      cell: (r) => r.date,
      className: 'whitespace-nowrap',
    },
    ...AMOUNTS.map(({ key }): ReportColumn<CollectionRow> => ({
      id: key,
      header: t(`amount.${key}`),
      align: 'right',
      sortKey: key,
      cell: (r) => <Money value={r[key]} bold={key === 'total'} />,
      footer: totals ? <Money value={totals[key]} bold={key === 'total'} /> : undefined,
    })),
  ];

  return (
    <ReportTable
      caption={t('collections')}
      columns={columns}
      rows={result.data?.data}
      rowKey={(r) => `${r.providerId}:${r.date}`}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      {...tabSort(props, COLLECTIONS_ORDER)}
      paging={tabPaging(result.data, props)}
      footerLabel={t('total')}
      emptyMessage={t('noCollectionsInThis')}
    />
  );
}
