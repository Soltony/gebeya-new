'use client';

import { StatusBadge } from '@/features/repayments/components/direct-payments-panel';
import {
  directPaymentMethodLabel,
  directPaymentStatusCopy,
  isResolvableDirectPaymentStatus,
} from '@/shared/gebeya/lib/direct-payment-status';
import { orderChannelLabel } from '@/shared/gebeya/lib/order-status';
import { useDirectPaymentsReport } from '../../hooks/use-reports';
import { formatDay, sumOf } from '../../lib/format';
import { reportQuery } from '../../lib/report-filters';
import type { DirectPaymentRow } from '../../types';
import { Money } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import { tabPaging, type ReportTabProps } from './tab-props';

/** Order payments made directly (super-app gateway, NIB USSD push and YagoutPay wallets). */
export function DirectPaymentsTab(props: ReportTabProps) {
  const result = useDirectPaymentsReport(reportQuery(props.filters));
  const rows = result.data?.data;

  const columns: ReportColumn<DirectPaymentRow>[] = [
    {
      id: 'date',
      header: 'Date',
      cell: (r) => formatDay(r.createdAt, true),
      className: 'whitespace-nowrap',
    },
    {
      id: 'status',
      header: 'Payment Status',
      className: 'max-w-[260px]',
      cell: (r) => (
        <>
          <StatusBadge status={r.status} method={r.method ?? ''} />
          <div className="mt-1 text-xs text-muted-foreground">
            {r.awaitingApproval
              ? 'Marked paid; waiting for approval.'
              : r.statusDesc || directPaymentStatusCopy(r.status, r.method).hint}
          </div>
          {!r.awaitingApproval && isResolvableDirectPaymentStatus(r.status) ? (
            <a
              href="/admin/pending-payments?type=orders"
              className="text-xs text-primary underline"
            >
              Settle in Pending Payments
            </a>
          ) : null}
        </>
      ),
    },
    {
      id: 'order',
      header: 'Order',
      cell: (r) => (
        <>
          <div className="font-mono">{r.orderRef}</div>
          <div className="text-xs text-muted-foreground">
            {orderChannelLabel(r.channel)} · {r.orderStatus}
          </div>
        </>
      ),
    },
    {
      id: 'customer',
      header: 'Customer',
      cell: (r) => (
        <>
          <div>{r.borrowerName}</div>
          <div className="font-mono text-xs text-muted-foreground">{r.borrowerPhone}</div>
        </>
      ),
    },
    {
      id: 'merchant',
      header: 'Merchant',
      cell: (r) => (
        <>
          <div>{r.merchantName}</div>
          <div className="font-mono text-xs text-muted-foreground">{r.merchantAccount}</div>
        </>
      ),
    },
    {
      id: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (r) => <Money value={r.amount} />,
      footer: <Money value={sumOf(rows ?? [], (r) => r.amount)} bold />,
    },
    {
      id: 'method',
      header: 'Method',
      cell: (r) => directPaymentMethodLabel(r.method, r.walletType),
    },
    {
      id: 'ft',
      // A wallet payment's reference is YagoutPay's (pg_ref), not a bank FT.
      header: 'Bank Ref (FT) / YagoutPay Ref',
      cell: (r) => r.cbsReference || '—',
      className: 'font-mono text-xs',
    },
    {
      id: 'paidAt',
      header: 'Paid At',
      cell: (r) => formatDay(r.completedAt, true) || '—',
      className: 'whitespace-nowrap',
    },
    {
      id: 'transactionId',
      header: 'Transaction ID',
      cell: (r) => r.transactionId,
      className: 'font-mono text-xs',
    },
  ];

  return (
    <ReportTable
      caption="Direct payments"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      paging={tabPaging(result.data, props)}
      footerLabel={totalsLabel(result.data)}
      emptyMessage="No direct payment records found."
    />
  );
}
