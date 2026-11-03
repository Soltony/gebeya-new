'use client';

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
import { daysSince, errorMessage, formatDay, formatEtb, plural } from '../lib/format';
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
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);
  const { totals, access } = data;
  const awaiting = data.settlements.PENDING_APPROVAL;
  const toPay = data.settlements.APPROVED;
  const settlementsNote = (count = 0) => `${plural(count, 'settlement')} (all periods)`;

  const exportWorkbook = async () => {
    setExporting(true);
    try {
      await downloadOverview(period);
    } catch (error) {
      toast({ title: 'No export', description: errorMessage(error), variant: 'destructive' });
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
            Export to Excel
          </Button>
        </div>
      </div>

      {totals.toRecover > 0 || totals.blocked > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Needs attention</AlertTitle>
          <AlertDescription className="space-y-1">
            {totals.blocked > 0 ? (
              <p>
                {totals.blocked} discount{totals.blocked === 1 ? ' is' : 's are'} in an unpaid
                settlement whose order is no longer delivered. Void that settlement and prepare it
                again before paying.
              </p>
            ) : null}
            {totals.toRecover > 0 ? (
              <p>
                {formatEtb(totals.toRecover)} was paid for orders that are no longer delivered: to
                recover from the merchants.
              </p>
            ) : null}
            <Button
              variant="link"
              className="h-auto p-0 text-destructive underline"
              onClick={() => onShowLines({ view: 'ATTENTION' })}
            >
              Show these discounts
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Outstanding (owed, not paid)"
          amount={totals.outstanding.amount}
          note={plural(totals.outstanding.count, 'discount')}
          tone="primary"
          onClick={() => onShowLines({ view: 'OUTSTANDING' })}
        />
        <Stat
          label="Due, not in a settlement"
          amount={totals.DUE.amount}
          note={
            access.prepare && totals.DUE.amount > 0
              ? `${plural(totals.DUE.count, 'discount')}, ready to prepare`
              : plural(totals.DUE.count, 'discount')
          }
          tone={totals.DUE.amount > 0 ? 'warning' : undefined}
          onClick={() => onShowLines({ view: 'DUE' })}
        />
        <Stat
          label="Awaiting approval"
          amount={awaiting?.amount ?? 0}
          note={settlementsNote(awaiting?.count)}
          onClick={() => onShowSettlements('PENDING_APPROVAL')}
        />
        <Stat
          label="Approved, to pay"
          amount={toPay?.amount ?? 0}
          note={settlementsNote(toPay?.count)}
          onClick={() => onShowSettlements('APPROVED')}
        />
        <Stat
          label="Paid"
          amount={totals.PAID.amount}
          note={plural(totals.PAID.count, 'discount')}
          tone="success"
          onClick={() => onShowLines({ view: 'PAID' })}
        />
        <Stat
          label="Not delivered yet"
          amount={totals.PENDING_DELIVERY.amount}
          note="Due once delivered"
          tone="muted"
          onClick={() => onShowLines({ view: 'PENDING_DELIVERY' })}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        The bank funded {formatEtb(totals.funded.amount)} of discounts on{' '}
        {period.from || period.to ? 'orders placed in this period' : 'all orders so far'} (
        {plural(totals.funded.count, 'discount')}); cancelled orders cost nothing (
        {formatEtb(totals.CANCELLED.amount)} not owed). A discount is due to the merchant once its
        order is delivered. “Awaiting approval” and “Approved, to pay” count every settlement,
        whatever its period.
      </p>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">By merchant</CardTitle>
          <CardDescription>
            What the bank owes each merchant, what is in settlements and what it has paid.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Merchant</TableHead>
                  <TableHead className="text-right">Not delivered yet</TableHead>
                  <TableHead className="text-right">Due</TableHead>
                  <TableHead className="text-right">In settlements</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead>Oldest due</TableHead>
                  <TableHead>Last paid</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.merchants.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                      No bank discounts on orders{' '}
                      {period.from || period.to ? 'in this period' : 'yet'}.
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
                            {m.accountNumber ?? 'No account number'}
                          </div>
                          {m.toRecover > 0 || m.blocked > 0 ? (
                            <Pill className="mt-1 border-red-300 bg-red-50 text-red-800">
                              {m.toRecover > 0
                                ? `${formatEtb(m.toRecover)} to recover`
                                : 'Check settlement'}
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
                              {age === 0 ? 'Today' : `${age} day${age === 1 ? '' : 's'}`}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatDay(m.lastPaidOn)}
                        </TableCell>
                        <TableCell className="text-right">
                          {access.prepare && m.totals.DUE.amount > 0 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onPrepare(m.merchantId)}
                            >
                              <Send className="mr-1 h-3.5 w-3.5" /> Prepare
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
                    <TableCell>Total</TableCell>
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
          <CardTitle className="text-base">By discount</CardTitle>
          <CardDescription>What each bank discount has cost, paid and still owed.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Discount</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Funded by the bank</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead className="text-right">Not delivered yet</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.discounts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      No bank discount was given{' '}
                      {period.from || period.to ? 'in this period' : 'yet'}.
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
                            {d.ruleStatus ? 'Paused' : 'Removed'}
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
