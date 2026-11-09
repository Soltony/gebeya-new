'use client';

import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Progress } from '@/shared/shadcn/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import {
  usePointsOverview,
  useReferralOverview,
  type Period,
} from '../../hooks/use-referral-admin';
import { addisDay, formatCents, formatCount, formatPoints, rateText } from '../../lib/format';
import type { ReferralStatus } from '../../types';
import type { ReportFilters } from './reports-tab';
import {
  AffiliateStatusBadge,
  Bullets,
  Figure,
  Loadable,
  PendingApproval,
  PeriodFilter,
  Pill,
} from './shared';

/** The program at a glance: is it on, what it gave, who refers most, what customers hold. */
export function OverviewTab({
  showPoints,
  onOpenReport,
}: Readonly<{ showPoints: boolean; onOpenReport: (filters: ReportFilters) => void }>) {
  const [period, setPeriod] = useState<Period>({});
  const overview = useReferralOverview(period);
  const points = usePointsOverview(showPoints);
  const data = overview.data;

  const referredTotal = data
    ? Object.values(data.referredOrders).reduce((sum, n) => sum + n, 0)
    : 0;
  const report = (status?: ReferralStatus) => onOpenReport({ ...period, status });

  return (
    <div className="space-y-4">
      <PeriodFilter period={period} today={addisDay()} onChange={setPeriod} />
      <Loadable query={overview}>
        {data ? (
          <>
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">Referral program</CardTitle>
                  <Pill
                    className={
                      data.program.open
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-stone-300 bg-stone-50 text-stone-600'
                    }
                  >
                    {data.program.open ? 'Accepting codes' : 'Not accepting codes'}
                  </Pill>
                  {data.program.pendingChange ? <PendingApproval what="A rules change" /> : null}
                </div>
                <CardDescription>
                  {data.program.ruleVersion
                    ? `Earning rules version ${data.program.ruleVersion}`
                    : 'No earning rules approved yet: codes are not accepted until the first ones are.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <Bullets lines={data.program.description} />
                <div className="space-y-3 text-sm">
                  <p>
                    Earned this month:{' '}
                    <strong className="tabular-nums">
                      {formatPoints(data.program.earnedThisMonth)}
                    </strong>
                    {data.program.monthlyCapPoints != null ? (
                      <span className="text-muted-foreground">
                        {' '}
                        (each affiliate at most {formatPoints(data.program.monthlyCapPoints)} a
                        month)
                      </span>
                    ) : null}
                  </p>
                  {data.program.budget ? (
                    <div className="space-y-1.5">
                      <p>
                        Program budget: {formatPoints(data.program.budget.used)} of{' '}
                        {formatPoints(data.program.budget.points)} given ·{' '}
                        <strong>{formatPoints(data.program.budget.left)} left</strong>
                      </p>
                      <Progress
                        value={Math.min(
                          100,
                          (data.program.budget.used / Math.max(1, data.program.budget.points)) *
                            100,
                        )}
                      />
                    </div>
                  ) : (
                    <p className="text-muted-foreground">
                      No program budget: {formatPoints(data.program.earnedAllTime)} given so far.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Figure
                label="Active affiliates"
                value={formatCount(data.affiliates.ACTIVE)}
                note={`${formatCount(data.affiliates.SELF)} customers · ${formatCount(data.affiliates.ADMIN)} agents · ${formatCount(data.affiliates.INACTIVE)} inactive`}
              />
              <Figure
                label="Referred orders"
                value={formatCount(referredTotal)}
                note={`${formatCount(data.referredOrders.EARNED)} earned · ${formatCount(data.referredOrders.ATTRIBUTED)} waiting`}
              />
              <Figure
                label="Points pending"
                tone="warning"
                value={formatPoints(data.points.pendingPoints)}
                note="In the return window"
              />
              <Figure
                label="Points released"
                tone="success"
                value={formatPoints(data.points.availablePoints)}
                note={
                  data.points.takenBackPoints
                    ? `${formatPoints(data.points.takenBackPoints)} cancelled or taken back`
                    : 'Available to the affiliates'
                }
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Referred orders</CardTitle>
                  <CardDescription>
                    Sales that earned points:{' '}
                    <span className="font-medium text-foreground">
                      {formatCents(data.points.eligibleCents)}
                    </span>{' '}
                    paid or financed in money.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['ATTRIBUTED', 'Waiting for delivery and payment'],
                      ['EARNED', 'Earned points'],
                      ['NOT_ELIGIBLE', 'Not eligible'],
                      ['CANCELLED', 'Order cancelled'],
                    ] as const
                  ).map(([status, label]) => (
                    <Button
                      key={status}
                      variant="outline"
                      className="h-auto justify-between py-2"
                      onClick={() => report(status)}
                    >
                      <span className="text-sm font-normal">{label}</span>
                      <span className="font-semibold tabular-nums">
                        {formatCount(data.referredOrders[status])}
                      </span>
                    </Button>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Top affiliates</CardTitle>
                  <CardDescription>By points earned in the period</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {data.top.length === 0 ? (
                    <p className="px-6 pb-6 text-sm text-muted-foreground">
                      No points earned in this period.
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Affiliate</TableHead>
                          <TableHead className="text-right">Orders</TableHead>
                          <TableHead className="text-right">Points</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.top.map((a) => (
                          <TableRow
                            key={a.affiliateId}
                            className="cursor-pointer"
                            onClick={() =>
                              onOpenReport({
                                ...period,
                                affiliateId: a.affiliateId,
                                affiliateLabel: `${a.name} (${a.code})`,
                              })
                            }
                          >
                            <TableCell>
                              <div className="font-medium">{a.name}</div>
                              <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                                {a.code}
                                {a.status !== 'ACTIVE' ? (
                                  <AffiliateStatusBadge status={a.status} />
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCount(a.commissions)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCount(a.points)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        ) : null}
      </Loadable>

      {showPoints && points.data ? (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">Points customers hold</CardTitle>
              <Pill
                className={
                  points.data.config.settings.redemptionEnabled
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-stone-300 bg-stone-50 text-stone-600'
                }
              >
                {points.data.config.settings.redemptionEnabled
                  ? 'Points accepted at checkout'
                  : 'Points not accepted at checkout'}
              </Pill>
            </div>
            <CardDescription>
              Valued at today’s rate,{' '}
              {rateText(
                points.data.config.settings.ratePoints,
                points.data.config.settings.rateBirrCents,
              )}
              . Across {formatCount(points.data.totals.wallets)} wallets; not limited to the period.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <Figure
              label="Available"
              value={formatPoints(points.data.totals.availablePoints)}
              note={formatCents(points.data.liability.availableCents)}
            />
            <Figure
              label="Pending"
              value={formatPoints(points.data.totals.pendingPoints)}
              note={formatCents(points.data.liability.pendingCents)}
            />
            <Figure
              label="Reserved for open orders"
              value={formatPoints(points.data.totals.reservedPoints)}
              note={formatCents(points.data.liability.reservedCents)}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
