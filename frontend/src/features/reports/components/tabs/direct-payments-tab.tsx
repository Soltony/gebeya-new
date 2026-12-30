'use client';

import { useTranslations } from 'next-intl';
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

/** Order payments made directly (super-app gateway, NIB USSD push and YagoutPay). */
export function DirectPaymentsTab(props: ReportTabProps) {
  const t = useTranslations('reports.directPaymentsTab');
  const tg = useTranslations('gebeya.labels');
  const result = useDirectPaymentsReport(reportQuery(props.filters));
  const rows = result.data?.data;

  const columns: ReportColumn<DirectPaymentRow>[] = [
    {
      id: 'date',
      header: t('date'),
      cell: (r) => formatDay(r.createdAt, true),
      className: 'whitespace-nowrap',
    },
    {
      id: 'status',
      header: t('paymentStatus'),
      className: 'max-w-[260px]',
      cell: (r) => (
        <>
          <StatusBadge status={r.status} method={r.method ?? ''} />
          <div className="mt-1 text-xs text-muted-foreground">
            {r.awaitingApproval
              ? t('markedPaidWaitingFor')
              : r.statusDesc || directPaymentStatusCopy(r.status, r.method, tg).hint}
          </div>
          {!r.awaitingApproval && isResolvableDirectPaymentStatus(r.status) ? (
            <a
              href="/admin/pending-payments?type=orders"
              className="text-xs text-primary underline"
            >
              {t('settleInPendingPayments')}
            </a>
          ) : null}
        </>
      ),
    },
    {
      id: 'order',
      header: t('order'),
      cell: (r) => (
        <>
          <div className="font-mono">{r.orderRef}</div>
          <div className="text-xs text-muted-foreground">
            {orderChannelLabel(r.channel, tg)} · {r.orderStatus}
          </div>
        </>
      ),
    },
    {
      id: 'customer',
      header: t('customer'),
      cell: (r) => (
        <>
          <div>{r.borrowerName}</div>
          <div className="font-mono text-xs text-muted-foreground">{r.borrowerPhone}</div>
        </>
      ),
    },
    {
      id: 'merchant',
      header: t('merchant'),
      cell: (r) => (
        <>
          <div>{r.merchantName}</div>
          <div className="font-mono text-xs text-muted-foreground">{r.merchantAccount}</div>
        </>
      ),
    },
    {
      id: 'amount',
      header: t('amount'),
      align: 'right',
      cell: (r) => <Money value={r.amount} />,
      footer: <Money value={sumOf(rows ?? [], (r) => r.amount)} bold />,
    },
    {
      id: 'method',
      header: t('method'),
      cell: (r) => directPaymentMethodLabel(r.method, r.walletType, tg),
    },
    {
      id: 'ft',
      // A YagoutPay payment's reference is YagoutPay's (its session), not a bank FT.
      header: t('bankRefFtYagoutpay'),
      cell: (r) => r.cbsReference || '—',
      className: 'font-mono text-xs',
    },
    {
      id: 'paidAt',
      header: t('paidAt'),
      cell: (r) => formatDay(r.completedAt, true) || '—',
      className: 'whitespace-nowrap',
    },
    {
      id: 'transactionId',
      header: t('transactionId'),
      cell: (r) => r.transactionId,
      className: 'font-mono text-xs',
    },
  ];

  return (
    <ReportTable
      caption={t('directPayments')}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      paging={tabPaging(result.data, props)}
      footerLabel={totalsLabel(result.data)}
      emptyMessage={t('noDirectPaymentRecords')}
    />
  );
}
