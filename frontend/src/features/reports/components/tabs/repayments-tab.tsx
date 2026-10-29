'use client';

import { useTransactionsReport } from '../../hooks/use-reports';
import { formatDay, sumOf } from '../../lib/format';
import { reportQuery } from '../../lib/report-filters';
import type { TransactionReportRow } from '../../types';
import { BorrowerCell, IdCell, LoanStatusBadge, Money, TxnStatusBadge } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import { TRANSACTIONS_ORDER } from './disbursements-tab';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

export function RepaymentsTab(props: ReportTabProps) {
  const result = useTransactionsReport(reportQuery(props.filters, { type: 'repayment' }));
  const rows = result.data?.data;
  const total = (pick: (row: TransactionReportRow) => number, bold?: boolean) => (
    <Money value={sumOf(rows ?? [], pick)} bold={bold} />
  );

  const columns: ReportColumn<TransactionReportRow>[] = [
    { id: 'provider', header: 'Provider', cell: (r) => r.provider },
    { id: 'loanId', header: 'Loan ID', sortKey: 'loanId', cell: (r) => <IdCell id={r.loanId} /> },
    {
      id: 'customer',
      header: 'Customer',
      cell: (r) => (
        <BorrowerCell name={r.customerName} phone={r.borrowerId} account={r.borrowerAccount} />
      ),
    },
    {
      id: 'date',
      header: 'Transaction Date',
      sortKey: 'transactionDate',
      cell: (r) => formatDay(r.transactionDate),
      className: 'whitespace-nowrap',
    },
    {
      id: 'due',
      header: 'Due Date',
      cell: (r) => formatDay(r.dueDate),
      className: 'whitespace-nowrap',
    },
    {
      id: 'debitAccount',
      header: 'Debit Account',
      cell: (r) => r.debitAccount,
      className: 'font-mono text-xs',
    },
    {
      id: 'creditAccount',
      header: 'Credit Account',
      cell: (r) => r.borrowerAccount || r.creditAccount,
      className: 'font-mono text-xs',
    },
    {
      id: 'txnStatus',
      header: 'Txn Status',
      cell: (r) => <TxnStatusBadge status={r.transactionStatus} />,
    },
    {
      id: 'reference',
      header: 'Reference',
      cell: (r) => r.reference,
      className: 'font-mono text-xs',
    },
    { id: 'product', header: 'Product Type', cell: (r) => r.productType },
    {
      id: 'principalDisbursed',
      header: 'Principal Disbursed',
      align: 'right',
      sortKey: 'principalDisbursed',
      cell: (r) => <Money value={r.principalDisbursed} />,
    },
    {
      id: 'principalPaid',
      header: 'Principal Paid',
      align: 'right',
      cell: (r) => <Money value={r.principalPaid} />,
      footer: total((r) => r.principalPaid),
    },
    {
      id: 'interestPaid',
      header: 'Interest Paid',
      align: 'right',
      cell: (r) => <Money value={r.interestPaid} />,
      footer: total((r) => r.interestPaid),
    },
    {
      id: 'serviceFeePaid',
      header: 'Service Fee Paid',
      align: 'right',
      cell: (r) => <Money value={r.serviceFeePaid} />,
      footer: total((r) => r.serviceFeePaid),
    },
    {
      id: 'penaltyPaid',
      header: 'Penalty Paid',
      align: 'right',
      cell: (r) => <Money value={r.penaltyPaid} />,
      footer: total((r) => r.penaltyPaid),
    },
    {
      id: 'totalPaid',
      header: 'Total Paid',
      align: 'right',
      cell: (r) => <Money value={r.totalPaid} bold />,
      footer: total((r) => r.totalPaid, true),
    },
    { id: 'status', header: 'Loan Status', cell: (r) => <LoanStatusBadge status={r.status} /> },
  ];

  return (
    <ReportTable
      caption="Repayments"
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
