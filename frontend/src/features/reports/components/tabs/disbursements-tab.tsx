'use client';

import { useTranslations } from 'next-intl';
import { useTransactionsReport } from '../../hooks/use-reports';
import { formatDay, sumOf } from '../../lib/format';
import { reportQuery } from '../../lib/report-filters';
import type { TableSort, TransactionReportRow } from '../../types';
import { BorrowerCell, IdCell, Money, TxnStatusBadge } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

/** The transactions report's own order. */
export const TRANSACTIONS_ORDER: TableSort = { by: 'transactionDate', dir: 'desc' };

const cbsCredit = (r: TransactionReportRow) => r.cbsCreditAmount ?? 0;

export function DisbursementsTab(props: ReportTabProps) {
  const t = useTranslations('reports.disbursementsTab');
  const result = useTransactionsReport(reportQuery(props.filters, { type: 'disbursement' }));
  const rows = result.data?.data;
  const total = (pick: (row: TransactionReportRow) => number, bold?: boolean) => (
    <Money value={sumOf(rows ?? [], pick)} bold={bold} />
  );

  const columns: ReportColumn<TransactionReportRow>[] = [
    {
      id: 'date',
      header: t('date'),
      sortKey: 'transactionDate',
      cell: (r) => formatDay(r.transactionDate),
      className: 'whitespace-nowrap',
    },
    { id: 'loanId', header: t('loanId'), sortKey: 'loanId', cell: (r) => <IdCell id={r.loanId} /> },
    {
      id: 'customer',
      header: t('customer'),
      cell: (r) => (
        <BorrowerCell name={r.customerName} phone={r.borrowerId} account={r.borrowerAccount} />
      ),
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
      cell: (r) => r.disbursementCreditAccount || r.creditAccount,
      className: 'font-mono text-xs',
    },
    {
      id: 'status',
      header: t('txnStatus'),
      cell: (r) => (
        <TxnStatusBadge
          status={r.disbursementOutcome || r.disbursementStatusText || r.transactionStatus}
        />
      ),
    },
    {
      id: 'reference',
      header: t('cbsReference'),
      cell: (r) => r.cbsReference || r.reference,
      className: 'font-mono text-xs',
    },
    {
      id: 'loanAmount',
      header: t('loanAmountMls'),
      align: 'right',
      sortKey: 'principalDisbursed',
      cell: (r) => <Money value={r.principalDisbursed} />,
      footer: total((r) => r.principalDisbursed),
    },
    {
      id: 'interestFee',
      header: t('interestFeeMls'),
      align: 'right',
      cell: (r) => <Money value={r.interestOutstanding} />,
      footer: total((r) => r.interestOutstanding),
    },
    {
      id: 'serviceFee',
      header: t('serviceFeeMls'),
      align: 'right',
      cell: (r) => <Money value={r.serviceFeeOutstanding} />,
      footer: total((r) => r.serviceFeeOutstanding),
    },
    {
      id: 'netDisbursed',
      header: t('netDisbursedMls'),
      align: 'right',
      cell: (r) => <Money value={r.netDisbursed} bold />,
      footer: total((r) => r.netDisbursed, true),
    },
    {
      id: 'cbsCredit',
      header: t('cbsCreditAmount'),
      align: 'right',
      cell: (r) => <Money value={cbsCredit(r)} />,
      footer: total(cbsCredit),
    },
    {
      id: 'due',
      header: t('dueDate'),
      cell: (r) => formatDay(r.dueDate),
      className: 'whitespace-nowrap',
    },
    {
      id: 'difference',
      header: t('difference'),
      align: 'right',
      cell: (r) => <Money value={r.netDisbursed - cbsCredit(r)} />,
      footer: total((r) => r.netDisbursed - cbsCredit(r)),
    },
  ];

  return (
    <ReportTable
      caption={t('disbursements')}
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
