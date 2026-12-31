'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Loader2, Send } from 'lucide-react';
import { PeriodFilter, Pill, Stat } from '@/features/discount-settlements/components/shared';
import { Alert, AlertDescription, AlertTitle } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { cn } from '@/shared/gebeya/lib/utils';
import { downloadOverview, type Period } from '../hooks/use-payouts';
import { daysSince, formatDay, formatEtb } from '../lib/format';
import type { Overview, PaymentView } from '../types';
import { DownloadButton, MoneyCell } from './shared';

/** A due payment older than this many days stands out. */
const LATE_DAYS = 30;

/** Totals for the period: the tiles, and what each merchant is owed. */
export function OverviewTab({
  data,
  loading,
  period,
  onPeriod,
  onShowPayments,
  onShowPayouts,
  onPrepare,
}: Readonly<{
  data: Overview;
  loading: boolean;
  period: Period;
  onPeriod: (period: Period) => void;
  /** Opens the payments list on this view. */
  onShowPayments: (filters: { view: PaymentView; merchantId?: string }) => void;
  onShowPayouts: (status: 'PENDING_APPROVAL' | 'APPROVED') => void;
  onPrepare: (merchantId: string) => void;
}>) {
  const t = useTranslations('merchantPayouts');
  const { totals, access, payouts } = data;
  const scope = period.from || period.to ? 'period' : 'all';
  const payments = (count: number) => t('common.nPayments', { count });
  const payoutsNote = (count = 0) => t('overview.payoutsAllPeriods', { count });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter
          label={t('common.customersPaid')}
          period={period}
          today={data.today}
          onChange={onPeriod}
        />
        <div className="flex items-center gap-2">
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
          <DownloadButton
            size="sm"
            label={t('common.exportToExcel')}
            download={() => downloadOverview(period)}
          />
        </div>
      </div>

      {totals.toRecover > 0 || totals.blocked > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t('overview.needsAttention')}</AlertTitle>
          <AlertDescription className="space-y-1">
            {totals.blocked > 0 ? (
              <p>
                {t(access.merchantUser ? 'overview.blockedOwn' : 'overview.blocked', {
                  count: totals.blocked,
                })}
              </p>
            ) : null}
            {totals.toRecover > 0 ? (
              <p>
                {t(access.merchantUser ? 'overview.toRecoverOwn' : 'overview.toRecover', {
                  amount: formatEtb(totals.toRecover),
                })}
              </p>
            ) : null}
            <Button
              variant="link"
              className="h-auto p-0 text-destructive underline"
              onClick={() => onShowPayments({ view: 'ATTENTION' })}
            >
              {t('overview.showThem')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label={t('payments.view.OUTSTANDING')}
          amount={totals.outstanding.amount}
          note={payments(totals.outstanding.count)}
          tone="primary"
          onClick={() => onShowPayments({ view: 'OUTSTANDING' })}
        />
        <Stat
          label={t('payments.view.DUE')}
          amount={totals.DUE.amount}
          note={
            access.prepare && totals.DUE.count > 0
              ? t('overview.readyToPrepare', { payments: payments(totals.DUE.count) })
              : payments(totals.DUE.count)
          }
          tone={totals.DUE.count > 0 ? 'warning' : undefined}
          onClick={() => onShowPayments({ view: 'DUE' })}
        />
        <Stat
          label={t('state.PENDING_APPROVAL')}
          amount={payouts.PENDING_APPROVAL?.amount ?? 0}
          note={payoutsNote(payouts.PENDING_APPROVAL?.count)}
          onClick={() => onShowPayouts('PENDING_APPROVAL')}
        />
        <Stat
          label={t('state.APPROVED')}
          amount={payouts.APPROVED?.amount ?? 0}
          note={payoutsNote(payouts.APPROVED?.count)}
          onClick={() => onShowPayouts('APPROVED')}
        />
        <Stat
          label={t('common.paid')}
          amount={totals.PAID.amount}
          note={payments(totals.PAID.count)}
          tone="success"
          onClick={() => onShowPayments({ view: 'PAID' })}
        />
        <Stat
          label={t('state.PENDING_DELIVERY')}
          amount={totals.PENDING_DELIVERY.amount}
          note={t('overview.dueOnceDelivered')}
          tone="muted"
          onClick={() => onShowPayments({ view: 'PENDING_DELIVERY' })}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {t('overview.collected', {
          amount: formatEtb(totals.collected.amount),
          count: totals.collected.count,
          scope,
        })}{' '}
        {totals.REFUND.count > 0 ? (
          <>
            {t('overview.refund', {
              amount: formatEtb(totals.REFUND.amount),
              count: totals.REFUND.count,
            })}{' '}
            <button
              type="button"
              className="font-medium text-foreground underline underline-offset-2"
              onClick={() => onShowPayments({ view: 'REFUND' })}
            >
              {t('overview.showThem')}
            </button>{' '}
          </>
        ) : null}
        {t('overview.allPeriods')}
      </p>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('overview.byMerchant')}</CardTitle>
          <CardDescription>{t('overview.byMerchantNote')}</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <MerchantTable
            data={data}
            none={t('overview.none', { scope })}
            onShowPayments={onShowPayments}
            onPrepare={onPrepare}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function MerchantTable({
  data: { merchants, totals, access, today },
  none,
  onShowPayments,
  onPrepare,
}: Readonly<{
  data: Overview;
  none: string;
  onShowPayments: (filters: { view: PaymentView; merchantId?: string }) => void;
  onPrepare: (merchantId: string) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('common.merchant')}</TableHead>
          <TableHead className="text-right">{t('state.PENDING_DELIVERY')}</TableHead>
          <TableHead className="text-right">{t('state.DUE')}</TableHead>
          <TableHead className="text-right">{t('overview.inPayouts')}</TableHead>
          <TableHead className="text-right">{t('overview.outstanding')}</TableHead>
          <TableHead className="text-right">{t('common.paid')}</TableHead>
          <TableHead>{t('overview.oldestDue')}</TableHead>
          <TableHead>{t('overview.lastPaid')}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {merchants.length === 0 ? (
          <TableRow>
            <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
              {none}
            </TableCell>
          </TableRow>
        ) : (
          merchants.map((m) => {
            const age = m.oldestDueAt ? daysSince(m.oldestDueAt, today) : null;
            return (
              <TableRow key={m.merchantId}>
                <TableCell>
                  <button
                    type="button"
                    className="text-left font-medium hover:underline"
                    onClick={() => onShowPayments({ view: 'ALL', merchantId: m.merchantId })}
                  >
                    {m.merchantName}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {m.accountNumber ?? t('common.noAccountNumber')}
                  </div>
                  {m.toRecover > 0 || m.blocked > 0 ? (
                    <Pill className="mt-1 border-red-300 bg-red-50 text-red-800">
                      {m.toRecover > 0
                        ? t('overview.toRecoverShort', { amount: formatEtb(m.toRecover) })
                        : t('overview.checkPayout')}
                    </Pill>
                  ) : null}
                </TableCell>
                <MoneyCell
                  amount={m.totals.PENDING_DELIVERY.amount}
                  className="text-muted-foreground"
                />
                <MoneyCell amount={m.totals.DUE.amount} />
                <MoneyCell amount={m.totals.PENDING_APPROVAL.amount + m.totals.APPROVED.amount} />
                <MoneyCell amount={m.outstanding.amount} className="font-semibold" />
                <MoneyCell amount={m.totals.PAID.amount} className="text-emerald-700" />
                <TableCell className="whitespace-nowrap">
                  {age === null ? (
                    '—'
                  ) : (
                    <span className={cn(age > LATE_DAYS && 'font-medium text-amber-700')}>
                      {age === 0 ? t('overview.today') : t('overview.days', { count: age })}
                    </span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDay(m.lastPaidOn, locale)}
                </TableCell>
                <TableCell className="text-right">
                  {access.prepare && m.totals.DUE.count > 0 ? (
                    <Button size="sm" variant="outline" onClick={() => onPrepare(m.merchantId)}>
                      <Send className="mr-1 h-3.5 w-3.5" /> {t('overview.prepare')}
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
      {merchants.length > 1 ? (
        <TableFooter>
          <TableRow>
            <TableCell>{t('common.total')}</TableCell>
            <MoneyCell amount={totals.PENDING_DELIVERY.amount} />
            <MoneyCell amount={totals.DUE.amount} />
            <MoneyCell amount={totals.PENDING_APPROVAL.amount + totals.APPROVED.amount} />
            <MoneyCell amount={totals.outstanding.amount} />
            <MoneyCell amount={totals.PAID.amount} />
            <TableCell colSpan={3} />
          </TableRow>
        </TableFooter>
      ) : null}
    </Table>
  );
}
