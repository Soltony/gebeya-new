'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { FilterChip, Pager, PeriodFilter } from '@/features/discount-settlements/components/shared';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { paidWithLabel } from '@/shared/gebeya/lib/yagout-checkout';
import {
  downloadPayments,
  useOverview,
  usePayments,
  type PaymentFilters,
} from '../hooks/use-payouts';
import { formatDateTime, formatDay, formatEtb, orderChannelLabel } from '../lib/format';
import type { Overview, PaymentView, YagoutPayment } from '../types';
import { DownloadButton, Rows, StateBadge } from './shared';

const PAGE_SIZE = 50;
const ANY = 'ANY';

/** The views, named under merchantPayouts.payments.view. */
const VIEWS: PaymentView[] = [
  'ALL',
  'OUTSTANDING',
  'DUE',
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
  'PENDING_DELIVERY',
  'REFUND',
  'ATTENTION',
];

/** Every payment customers made on YagoutPay, with where its money stands. */
export function PaymentsTab({
  filters,
  onFilters,
  overview,
  onOpenPayout,
}: Readonly<{
  filters: PaymentFilters;
  onFilters: (filters: PaymentFilters) => void;
  overview: Overview;
  onOpenPayout: (id: string) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  const tg = useTranslations('gebeya.labels');
  const [page, setPage] = useState(1);
  const [text, setText] = useState(filters.search ?? '');
  const payments = usePayments({ ...filters, page, pageSize: PAGE_SIZE });
  // Every merchant with a payment, whatever the period of the overview.
  const merchants = useOverview({}).data?.merchants ?? overview.merchants;
  const { merchantUser } = overview.access;
  const change = (next: Partial<PaymentFilters>) => {
    setPage(1);
    onFilters({ ...filters, ...next });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter
          label={t('common.customersPaid')}
          period={filters}
          today={overview.today}
          onChange={({ from, to }) => change({ from, to })}
        />
        <DownloadButton
          size="sm"
          label={t('common.exportToExcel')}
          download={() => downloadPayments(filters)}
        />
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={filters.view}
              onValueChange={(view) => change({ view: view as PaymentView })}
            >
              <SelectTrigger className="w-[260px]" aria-label={t('payments.show')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VIEWS.map((view) => (
                  <SelectItem key={view} value={view}>
                    {t(`payments.view.${view}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {merchantUser ? null : (
              <Select
                value={filters.merchantId ?? ANY}
                onValueChange={(id) => change({ merchantId: id === ANY ? undefined : id })}
              >
                <SelectTrigger className="w-[220px]" aria-label={t('common.merchant')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>{t('payments.everyMerchant')}</SelectItem>
                  {merchants.map((m) => (
                    <SelectItem key={m.merchantId} value={m.merchantId}>
                      {m.merchantName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <form
              className="relative min-w-[220px] flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                change({ search: text.trim() || undefined });
              }}
            >
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                aria-label={t('payments.search')}
                placeholder={t('payments.search')}
                maxLength={100}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </form>
          </div>
          {filters.search ? (
            <FilterChip
              label={`“${filters.search}”`}
              onClear={() => {
                setText('');
                change({ search: undefined });
              }}
            />
          ) : null}

          <div className="flex min-h-5 items-center gap-2 text-sm">
            {payments.data ? (
              <span>
                {t('common.nPayments', { count: payments.data.total })} ·{' '}
                <span className="font-semibold tabular-nums">
                  {formatEtb(payments.data.amount)}
                </span>
              </span>
            ) : null}
            {payments.isFetching ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('payments.paidAt')}</TableHead>
                  <TableHead>{t('common.order')}</TableHead>
                  <TableHead>{t('common.customer')}</TableHead>
                  <TableHead>{t('payments.paidWith')}</TableHead>
                  <TableHead className="text-right">{t('common.amount')}</TableHead>
                  <TableHead>{t('common.status')}</TableHead>
                  <TableHead>{t('common.payout')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <Rows query={payments} columns={7} none={t('payments.none')}>
                  {(payments.data?.items ?? []).map((p) => (
                    <TableRow key={p.paymentId}>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(p.paidAt, locale)}
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs">{p.orderRef}</div>
                        <div className="text-xs text-muted-foreground">{p.merchantName}</div>
                      </TableCell>
                      <TableCell>
                        <div className="tabular-nums">{p.customer}</div>
                        <div className="text-xs text-muted-foreground">
                          {orderChannelLabel(p.channel, tg)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div>{paidWithLabel(p.walletType) ?? '—'}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {p.transactionRef}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                        {formatEtb(p.amount)}
                      </TableCell>
                      <TableCell>
                        <StateBadge state={p.state} />
                        <Reason payment={p} merchantUser={merchantUser} />
                      </TableCell>
                      <TableCell>
                        {p.payout ? (
                          <button
                            type="button"
                            className="text-left hover:underline"
                            onClick={() => onOpenPayout(p.payout!.id)}
                          >
                            <div className="whitespace-nowrap font-mono text-xs">
                              {p.payout.reference}
                            </div>
                            {p.payout.paidOn ? (
                              <div className="text-xs text-muted-foreground">
                                {formatDay(p.payout.paidOn, locale)} · {p.payout.transferReference}
                              </div>
                            ) : null}
                          </button>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </Rows>
              </TableBody>
            </Table>
          </div>
          {payments.data ? (
            <Pager page={page} pageSize={PAGE_SIZE} total={payments.data.total} onPage={setPage} />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/** Why the merchant is not owed the payment, and what staff do about it when it is in a payout. */
function Reason({
  payment: { state, notOwed, attention },
  merchantUser,
}: Readonly<{ payment: YagoutPayment; merchantUser: boolean }>) {
  const t = useTranslations('merchantPayouts');
  if (!notOwed || state === 'PENDING_DELIVERY') return null;
  const reason = t(`notOwed.${notOwed}`);
  if (!attention) return <div className="mt-1 text-xs text-muted-foreground">{reason}</div>;
  return (
    <div className="mt-1 flex items-center gap-1 text-xs text-red-700">
      <AlertTriangle className="h-3 w-3 shrink-0" />
      {merchantUser
        ? reason
        : t(state === 'PAID' ? 'payments.recover' : 'payments.voidPayout', { reason })}
    </div>
  );
}
