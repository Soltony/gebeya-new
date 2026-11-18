'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Download, Loader2, Send } from 'lucide-react';
import { useState } from 'react';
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
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { cn } from '@/shared/gebeya/lib/utils';
import { downloadOverview, type Period } from '../hooks/use-settlements';
import { daysSince, errorMessage, formatDay, formatEtb } from '../lib/format';
import type { LineView, Overview } from '../types';
import { PeriodFilter, Pill, Stat } from './shared';

const money = (amount: number) => (amount ? formatEtb(amount) : '—');

/** Totals for the period: the tiles, per merchant and per discount. */
export function OverviewTab({
  data,
  loading,
  period,
  onPeriod,
  onShowLines,
  onShowSettlements,
  onPrepare,
}: Readonly<{
  data: Overview;
  loading: boolean;
  period: Period;
  onPeriod: (period: Period) => void;
  /** Opens the discounts list with these filters. */
  onShowLines: (filters: { view: LineView; merchantId?: string; discountRuleId?: string }) => void;
  onShowSettlements: (status: 'PENDING_APPROVAL' | 'APPROVED') => void;
  onPrepare: (merchantId?: string) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('discountSettlements.overviewTab');
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);
  const { totals, access } = data;
  const awaiting = data.settlements.PENDING_APPROVAL;
  const toPay = data.settlements.APPROVED;
  const settlementsNote = (count = 0) => t('settlementsAllPeriods', { count });

  const exportWorkbook = async () => {
    setExporting(true);
    try {
      await downloadOverview(period);
    } catch (error) {
      toast({
        title: t('noExport'),
        description: errorMessage(error, t('pleaseTryAgain')),
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodFilter period={period} today={data.today} onChange={onPeriod} />
        <div className="flex items-center gap-2">
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
          <Button variant="outline" size="sm" onClick={exportWorkbook} disabled={exporting}>
            {exporting ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1 h-4 w-4" />
            )}
            {t('exportToExcel')}
          </Button>
        </div>
      </div>

      {totals.toRecover > 0 || totals.blocked > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t('needsAttention')}</AlertTitle>
          <AlertDescription className="space-y-1">
            {totals.blocked > 0 ? (
              <p>{t('blockedInUnpaidSettlement', { count: totals.blocked })}</p>
            ) : null}
            {totals.toRecover > 0 ? (
              <p>{t('wasPaidForOrders', { toRecover: formatEtb(totals.toRecover) })}</p>
            ) : null}
            <Button
              variant="link"
              className="h-auto p-0 text-destructive underline"
              onClick={() => onShowLines({ view: 'ATTENTION' })}
            >
              {t('showTheseDiscounts')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label={t('outstandingOwedNotPaid')}
          amount={totals.outstanding.amount}
          note={t('nDiscounts', { count: totals.outstanding.count })}
          tone="primary"
          onClick={() => onShowLines({ view: 'OUTSTANDING' })}
        />
        <Stat
          label={t('dueNotInA')}
          amount={totals.DUE.amount}
          note={
            access.prepare && totals.DUE.amount > 0
              ? t('readyToPrepare', { count: t('nDiscounts', { count: totals.DUE.count }) })
              : t('nDiscounts', { count: totals.DUE.count })
          }
          tone={totals.DUE.amount > 0 ? 'warning' : undefined}
          onClick={() => onShowLines({ view: 'DUE' })}
        />
        <Stat
          label={t('awaitingApproval')}
          amount={awaiting?.amount ?? 0}
          note={settlementsNote(awaiting?.count)}
          onClick={() => onShowSettlements('PENDING_APPROVAL')}
        />
        <Stat
          label={t('approvedToPay')}
          amount={toPay?.amount ?? 0}
          note={settlementsNote(toPay?.count)}
          onClick={() => onShowSettlements('APPROVED')}
        />
        <Stat
          label={t('paid')}
          amount={totals.PAID.amount}
          note={t('nDiscounts', { count: totals.PAID.count })}
          tone="success"
          onClick={() => onShowLines({ view: 'PAID' })}
        />
        <Stat
          label={t('notDeliveredYet')}
          amount={totals.PENDING_DELIVERY.amount}
          note={t('dueOnceDelivered')}
          tone="muted"
          onClick={() => onShowLines({ view: 'PENDING_DELIVERY' })}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {t('fundedSummary', {
          amount: formatEtb(totals.funded.amount),
          scope: period.from || period.to ? 'period' : 'all',
          count: totals.funded.count,
          cancelled: formatEtb(totals.CANCELLED.amount),
        })}
      </p>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('byMerchant')}</CardTitle>
          <CardDescription>{t('whatTheBankOwes')}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('merchant')}</TableHead>
                  <TableHead className="text-right">{t('notDeliveredYet')}</TableHead>
                  <TableHead className="text-right">{t('due')}</TableHead>
                  <TableHead className="text-right">{t('inSettlements')}</TableHead>
                  <TableHead className="text-right">{t('outstanding')}</TableHead>
                  <TableHead className="text-right">{t('paid')}</TableHead>
                  <TableHead>{t('oldestDue')}</TableHead>
                  <TableHead>{t('lastPaid')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.merchants.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                      {t('noBankDiscountsOn')}{' '}
                      {period.from || period.to ? t('inThisPeriod') : 'yet'}.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.merchants.map((m) => {
                    const inSettlements =
                      m.totals.PENDING_APPROVAL.amount + m.totals.APPROVED.amount;
                    const age = m.oldestDueAt ? daysSince(m.oldestDueAt, data.today) : null;
                    return (
                      <TableRow key={m.merchantId}>
                        <TableCell>
                          <button
                            type="button"
                            className="text-left font-medium hover:underline"
                            onClick={() =>
                              onShowLines({ view: 'FUNDED', merchantId: m.merchantId })
                            }
                          >
                            {m.merchantName}
                          </button>
                          <div className="text-xs text-muted-foreground">
                            {m.accountNumber ?? t('noAccountNumber')}
                          </div>
                          {m.toRecover > 0 || m.blocked > 0 ? (
                            <Pill className="mt-1 border-red-300 bg-red-50 text-red-800">
                              {m.toRecover > 0
                                ? t('toRecover', { toRecover: formatEtb(m.toRecover) })
                                : t('checkSettlement')}
                            </Pill>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                          {money(m.totals.PENDING_DELIVERY.amount)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {money(m.totals.DUE.amount)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {money(inSettlements)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                          {money(m.outstanding.amount)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums text-emerald-700">
                          {money(m.totals.PAID.amount)}
                        </TableCell>
                        <TableCell>
                          {age === null ? (
                            '—'
                          ) : (
                            <span className={cn(age > 30 && 'font-medium text-amber-700')}>
                              {age === 0 ? t('today') : t('dayCount', { count: age })}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatDay(m.lastPaidOn, locale)}
                        </TableCell>
                        <TableCell className="text-right">
                          {access.prepare && m.totals.DUE.amount > 0 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onPrepare(m.merchantId)}
                            >
                              <Send className="mr-1 h-3.5 w-3.5" /> {t('prepare')}
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
              {data.merchants.length > 1 ? (
                <TableFooter>
                  <TableRow>
                    <TableCell>{t('total')}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(totals.PENDING_DELIVERY.amount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(totals.DUE.amount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(totals.PENDING_APPROVAL.amount + totals.APPROVED.amount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(totals.outstanding.amount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(totals.PAID.amount)}
                    </TableCell>
                    <TableCell colSpan={3} />
                  </TableRow>
                </TableFooter>
              ) : null}
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('byDiscount')}</CardTitle>
          <CardDescription>{t('whatEachBankDiscount')}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('discount2')}</TableHead>
                  <TableHead className="text-right">{t('orders')}</TableHead>
                  <TableHead className="text-right">{t('fundedByTheBank')}</TableHead>
                  <TableHead className="text-right">{t('paid')}</TableHead>
                  <TableHead className="text-right">{t('outstanding')}</TableHead>
                  <TableHead className="text-right">{t('notDeliveredYet')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.discounts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      {t('noBankDiscountWas')}{' '}
                      {period.from || period.to ? t('inThisPeriod') : 'yet'}.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.discounts.map((d) => (
                    <TableRow key={d.discountRuleId}>
                      <TableCell>
                        <button
                          type="button"
                          className="text-left font-medium hover:underline"
                          onClick={() =>
                            onShowLines({ view: 'FUNDED', discountRuleId: d.discountRuleId })
                          }
                        >
                          {d.name}
                        </button>
                        {d.ruleStatus !== 'ACTIVE' ? (
                          <Pill className="ml-2 text-muted-foreground">
                            {d.ruleStatus ? t('paused') : t('removed')}
                          </Pill>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {d.orders}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {money(d.funded.amount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums text-emerald-700">
                        {money(d.totals.PAID.amount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                        {money(d.outstanding.amount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                        {money(d.totals.PENDING_DELIVERY.amount)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
