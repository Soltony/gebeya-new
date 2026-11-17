'use client';

import { useTranslations } from 'next-intl';
import { useTransactionsReport } from '../../hooks/use-reports';
import { formatDay, sumOf } from '../../lib/format';
import { reportQuery } from '../../lib/report-filters';
import type { TransactionReportRow } from '../../types';
import { BorrowerCell, IdCell, LoanStatusBadge, Money, TxnStatusBadge } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import { TRANSACTIONS_ORDER } from './disbursements-tab';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

export function RepaymentsTab(props: ReportTabProps) {
  const t = useTranslations('reports.repaymentsTab');
  const result = useTransactionsReport(reportQuery(props.filters, { type: 'repayment' }));
  const rows = result.data?.data;
  const total = (pick: (row: TransactionReportRow) => number, bold?: boolean) => (
    <Money value={sumOf(rows ?? [], pick)} bold={bold} />
  );

  const columns: ReportColumn<TransactionReportRow>[] = [
    { id: 'provider', header: t('provider'), cell: (r) => r.provider },
    { id: 'loanId', header: t('loanId'), sortKey: 'loanId', cell: (r) => <IdCell id={r.loanId} /> },
    {
      id: 'customer',
      header: t('customer'),
      cell: (r) => (
        <BorrowerCell name={r.customerName} phone={r.borrowerId} account={r.borrowerAccount} />
      ),
    },
    {
      id: 'date',
      header: t('transactionDate'),
      sortKey: 'transactionDate',
      cell: (r) => formatDay(r.transactionDate),
      className: 'whitespace-nowrap',
    },
    {
      id: 'due',
      header: t('dueDate'),
      cell: (r) => formatDay(r.dueDate),
      className: 'whitespace-nowrap',
    },
    {
      id: 'debitAccount',
      header: t('debitAccount'),
      cell: (r) => r.debitAccount,
      className: 'font-mono text-xs',
    },
    {
      id: 'creditAccount',
      header: t('creditAccount'),
      cell: (r) => r.borrowerAccount || r.creditAccount,
      className: 'font-mono text-xs',
    },
    {
      id: 'txnStatus',
      header: t('txnStatus'),
      cell: (r) => <TxnStatusBadge status={r.transactionStatus} />,
    },
    {
      id: 'reference',
      header: t('reference'),
      cell: (r) => r.reference,
      className: 'font-mono text-xs',
    },
    { id: 'product', header: t('productType'), cell: (r) => r.productType },
    {
      id: 'principalDisbursed',
      header: t('principalDisbursed'),
      align: 'right',
      sortKey: 'principalDisbursed',
      cell: (r) => <Money value={r.principalDisbursed} />,
    },
    {
      id: 'principalPaid',
      header: t('principalPaid'),
      align: 'right',
      cell: (r) => <Money value={r.principalPaid} />,
      footer: total((r) => r.principalPaid),
    },
    {
      id: 'interestPaid',
      header: t('interestPaid'),
      align: 'right',
      cell: (r) => <Money value={r.interestPaid} />,
      footer: total((r) => r.interestPaid),
    },
    {
      id: 'serviceFeePaid',
      header: t('serviceFeePaid'),
      align: 'right',
      cell: (r) => <Money value={r.serviceFeePaid} />,
      footer: total((r) => r.serviceFeePaid),
    },
    {
      id: 'penaltyPaid',
      header: t('penaltyPaid'),
      align: 'right',
      cell: (r) => <Money value={r.penaltyPaid} />,
      footer: total((r) => r.penaltyPaid),
    },
    {
      id: 'totalPaid',
      header: t('totalPaid'),
      align: 'right',
      cell: (r) => <Money value={r.totalPaid} bold />,
      footer: total((r) => r.totalPaid, true),
    },
    { id: 'status', header: t('loanStatus'), cell: (r) => <LoanStatusBadge status={r.status} /> },
  ];

  return (
    <ReportTable
      caption={t('repayments')}
      columns={columns}
      rows={rows}
      rowKey={(r, i) => `${r.reference}:${i}`}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      {...tabSort(props, TRANSACTIONS_ORDER)}
      paging={tabPaging(result.data, props)}
      footerLabel={totalsLabel(result.data)}
    />
  );
}
