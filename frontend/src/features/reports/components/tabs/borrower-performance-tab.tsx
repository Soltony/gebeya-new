'use client';

import { useTranslations } from 'next-intl';
import { useLoansReport } from '../../hooks/use-reports';
import { formatDay, sumOf } from '../../lib/format';
import { reportQuery } from '../../lib/report-filters';
import type { LoanReportRow } from '../../types';
import { BorrowerCell, IdCell, LoanStatusBadge, Money } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import { LoanStatusFilter } from './loan-status-filter';
import { LOANS_ORDER } from './provider-loans-tab';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

/** Each loan by borrower: what is outstanding and how far in arrears (server-paged). */
export function BorrowerPerformanceTab(props: ReportTabProps) {
  const t = useTranslations('reports.borrowerPerformanceTab');
  const { filters, update } = props;
  const result = useLoansReport(reportQuery(filters, { status: filters.status }));
  const rows = result.data?.data;
  const total = (pick: (row: LoanReportRow) => number) => <Money value={sumOf(rows ?? [], pick)} />;

  const columns: ReportColumn<LoanReportRow>[] = [
    {
      id: 'borrower',
      header: t('borrower'),
      cell: (r) => (
        <BorrowerCell name={r.borrowerName} phone={r.borrowerPhone} account={r.borrowerAccount} />
      ),
    },
    { id: 'loanId', header: t('loanId'), cell: (r) => <IdCell id={r.loanId} /> },
    {
      id: 'disbursed',
      header: t('disbursed'),
      sortKey: 'disbursedDate',
      cell: (r) => formatDay(r.disbursedDate),
      className: 'whitespace-nowrap',
    },
    {
      id: 'principalDisbursed',
      header: t('principalDisbursed'),
      align: 'right',
      sortKey: 'principalDisbursed',
      cell: (r) => <Money value={r.principalDisbursed} />,
      footer: total((r) => r.principalDisbursed),
    },
    {
      id: 'principalOutstanding',
      header: t('principalOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.principalOutstanding} />,
      footer: total((r) => r.principalOutstanding),
    },
    {
      id: 'interestOutstanding',
      header: t('interestOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.interestOutstanding} />,
      footer: total((r) => r.interestOutstanding),
    },
    {
      id: 'serviceFeeOutstanding',
      header: t('serviceFeeOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.serviceFeeOutstanding} />,
      footer: total((r) => r.serviceFeeOutstanding),
    },
    {
      id: 'penaltyOutstanding',
      header: t('penaltyOutstanding'),
      align: 'right',
      cell: (r) => <Money value={r.penaltyOutstanding} />,
      footer: total((r) => r.penaltyOutstanding),
    },
    {
      id: 'daysInArrears',
      header: t('daysInArrears'),
      align: 'right',
      cell: (r) => <span className="tabular-nums">{r.daysInArrears}</span>,
    },
    {
      id: 'due',
      header: t('dueDate'),
      sortKey: 'dueDate',
      cell: (r) => formatDay(r.dueDate),
      className: 'whitespace-nowrap',
    },
    { id: 'status', header: t('status'), cell: (r) => <LoanStatusBadge status={r.status} /> },
  ];

  return (
    <ReportTable
      caption={t('borrowerPerformance')}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.loanId}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      {...tabSort(props, LOANS_ORDER)}
      paging={tabPaging(result.data, props)}
      footerLabel={totalsLabel(result.data)}
      toolbar={
        <LoanStatusFilter value={filters.status} onChange={(status) => update({ status })} />
      }
    />
  );
}
