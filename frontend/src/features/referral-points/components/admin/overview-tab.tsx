'use client';

import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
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
import { describeRules } from '../../lib/describe';
import { addisDay, formatCents, formatCount, formatPoints, rateText } from '../../lib/format';
import type { EarningsJobState, ReferralOverview, ReferralStatus } from '../../types';
import type { ReportFilters } from './reports-tab';
import {
  AffiliateStatusBadge,
  Bullets,
  EarningsJobNote,
  Figure,
  Loadable,
  PendingApproval,
  PeriodFilter,
  Pill,
  RunEarningsButton,
} from './shared';

/** Why they wait, by what the earnings job does on this server. */
const BANNER_TEXT = {
  ON: 'bannerTextOn',
  OFF: 'bannerTextOff',
  FAILED: 'bannerTextFailed',
  STUCK: 'bannerTextStuck',
} as const satisfies Record<EarningsJobState, string>;

/**
 * Delivered and paid referred orders the earnings run has left alone: says
 * why (the job is off, failing or hung on this server, or processing them
 * fails), and processes them now.
 */
function UnprocessedWarning({
  earnings,
}: Readonly<{ earnings: NonNullable<ReferralOverview['earnings']> }>) {
  const t = useTranslations('referralPoints.earningsRun');
  const { can } = usePermissions();
  const job = earnings.job;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900"
    >
      <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">
          {earnings.more
            ? t('bannerTitleMore', { count: earnings.unprocessed })
            : t('bannerTitle', { count: earnings.unprocessed })}
        </p>
        <p className="text-sm">
          {job
            ? t(BANNER_TEXT[job.state])
            : t('bannerText', { minutes: earnings.unprocessedAfterMinutes })}
        </p>
        {job?.state === 'FAILED' && job.error ? (
          <p className="break-words font-mono text-xs">{job.error}</p>
        ) : null}
      </div>
      {can('affiliates:update') ? <RunEarningsButton variant="default" /> : null}
    </div>
  );
}

/** The program at a glance: is it on, what it gave, who refers most, what customers hold. */
export function OverviewTab({
  showPoints,
  onOpenReport,
}: Readonly<{ showPoints: boolean; onOpenReport: (filters: ReportFilters) => void }>) {
  const td = useTranslations('referralPoints.describe');
  const tLabels = useTranslations('referralPoints.labels');
  const t = useTranslations('referralPoints.overviewTab');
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
            {data.earnings?.unprocessed ? <UnprocessedWarning earnings={data.earnings} /> : null}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">{t('referralProgram')}</CardTitle>
                  <Pill
                    className={
                      data.program.open
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-stone-300 bg-stone-50 text-stone-600'
                    }
                  >
                    {data.program.open ? t('acceptingCodes') : t('notAcceptingCodes')}
                  </Pill>
                  {data.program.pendingChange ? <PendingApproval what={t('aRulesChange')} /> : null}
                </div>
                <CardDescription>
                  {data.program.ruleVersion
                    ? t('earningRulesVersion', { ruleVersion: data.program.ruleVersion })
                    : t('noEarningRulesApproved')}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <Bullets
                  lines={
                    data.program.rules
                      ? describeRules(data.program.rules, td)
                      : data.program.description
                  }
                />
                <div className="space-y-3 text-sm">
                  <p>
                    {t('earnedThisMonth')}{' '}
                    <strong className="tabular-nums">
                      {formatPoints(data.program.earnedThisMonth, tLabels)}
                    </strong>
                    {data.program.monthlyCapPoints != null ? (
                      <span className="text-muted-foreground">
                        {' '}
                        {t('eachAffiliateAtMost', {
                          monthlyCapPoints: formatPoints(data.program.monthlyCapPoints, tLabels),
                        })}
                      </span>
                    ) : null}
                  </p>
                  {data.program.budget ? (
                    <div className="space-y-1.5">
                      <p>
                        {t('programBudgetOfGiven', {
                          used: formatPoints(data.program.budget.used, tLabels),
                          points: formatPoints(data.program.budget.points, tLabels),
                        })}{' '}
                        <strong>
                          {t('left', { left: formatPoints(data.program.budget.left, tLabels) })}
                        </strong>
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
                      {t('noProgramBudgetGiven', {
                        earnedAllTime: formatPoints(data.program.earnedAllTime, tLabels),
                      })}
                    </p>
                  )}
                  {data.earnings?.job ? <EarningsJobNote job={data.earnings.job} /> : null}
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Figure
                label={t('activeAffiliates')}
                value={formatCount(data.affiliates.ACTIVE)}
                note={t('customersAgentsInactive', {
                  SELF: formatCount(data.affiliates.SELF),
                  ADMIN: formatCount(data.affiliates.ADMIN),
                  INACTIVE: formatCount(data.affiliates.INACTIVE),
                })}
              />
              <Figure
                label={t('referredOrders')}
                value={formatCount(referredTotal)}
                note={t('earnedWaiting', {
                  EARNED: formatCount(data.referredOrders.EARNED),
                  ATTRIBUTED: formatCount(data.referredOrders.ATTRIBUTED),
                })}
              />
              <Figure
                label={t('pointsPending')}
                tone="warning"
                value={formatPoints(data.points.pendingPoints, tLabels)}
                note={t('inTheReturnWindow')}
              />
              <Figure
                label={t('pointsReleased')}
                tone="success"
                value={formatPoints(data.points.availablePoints, tLabels)}
                note={
                  data.points.takenBackPoints
                    ? t('cancelledOrTakenBack', {
                        takenBackPoints: formatPoints(data.points.takenBackPoints, tLabels),
                      })
                    : t('availableToTheAffiliates')
                }
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">{t('referredOrders')}</CardTitle>
                  <CardDescription>
                    {t('salesThatEarnedPoints')}{' '}
                    <span className="font-medium text-foreground">
                      {formatCents(data.points.eligibleCents)}
                    </span>{' '}
                    {t('paidOrFinancedIn')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['ATTRIBUTED', t('referralState.ATTRIBUTED')],
                      ['EARNED', t('referralState.EARNED')],
                      ['NOT_ELIGIBLE', t('referralState.NOT_ELIGIBLE')],
                      ['CANCELLED', t('referralState.CANCELLED')],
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
                  <CardTitle className="text-base">{t('topAffiliates')}</CardTitle>
                  <CardDescription>{t('byPointsEarnedIn')}</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {data.top.length === 0 ? (
                    <p className="px-6 pb-6 text-sm text-muted-foreground">
                      {t('noPointsEarnedIn')}
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('affiliate')}</TableHead>
                          <TableHead className="text-right">{t('orders')}</TableHead>
                          <TableHead className="text-right">{t('points')}</TableHead>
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
              <CardTitle className="text-base">{t('pointsCustomersHold')}</CardTitle>
              <Pill
                className={
                  points.data.config.settings.redemptionEnabled
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-stone-300 bg-stone-50 text-stone-600'
                }
              >
                {points.data.config.settings.redemptionEnabled
                  ? t('pointsAcceptedAtCheckout')
                  : t('pointsNotAcceptedAt')}
              </Pill>
            </div>
            <CardDescription>
              {t('valuedAtTodayS', {
                ratePoints: rateText(
                  points.data.config.settings.ratePoints,
                  points.data.config.settings.rateBirrCents,
                  tLabels,
                ),
                wallets: formatCount(points.data.totals.wallets),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <Figure
              label={t('available')}
              value={formatPoints(points.data.totals.availablePoints, tLabels)}
              note={formatCents(points.data.liability.availableCents)}
            />
            <Figure
              label={t('pending')}
              value={formatPoints(points.data.totals.pendingPoints, tLabels)}
              note={formatCents(points.data.liability.pendingCents)}
            />
            <Figure
              label={t('reservedForOpenOrders')}
              value={formatPoints(points.data.totals.reservedPoints, tLabels)}
              note={formatCents(points.data.liability.reservedCents)}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
