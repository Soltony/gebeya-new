'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Loader2, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { cn } from '@/shared/gebeya/lib/utils';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { RelativeTime } from '@/shared/ui/relative-time';
import { Pill } from '@/features/discount-settlements/components/shared';
import { useRunEarnings } from '../../hooks/use-referral-admin';
import {
  codeLabel,
  COMMISSION_STATUS_STYLES,
  REFERRAL_STATUS_STYLES,
  errorMessage,
} from '../../lib/format';
import type {
  AffiliateStatus,
  CommissionStatus,
  EarningsJob,
  EarningsJobState,
  ReferralStatus,
  WaitingFor,
} from '../../types';

export {
  FilterChip,
  Pager,
  PeriodFilter,
  Pill,
} from '@/features/discount-settlements/components/shared';

/** One figure: a value with what it counts. */
export function Figure({
  label,
  value,
  note,
  tone,
}: Readonly<{
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: 'primary' | 'warning' | 'success' | 'muted';
}>) {
  return (
    <Card className={cn(tone === 'primary' && 'border-primary/60 bg-primary/5')}>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p
          className={cn(
            'mt-1 text-xl font-semibold tabular-nums',
            tone === 'warning' && 'text-amber-700',
            tone === 'success' && 'text-emerald-700',
            tone === 'muted' && 'text-muted-foreground',
          )}
        >
          {value}
        </p>
        {note ? <p className="mt-0.5 text-xs text-muted-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  );
}

export function AffiliateStatusBadge({ status }: Readonly<{ status: AffiliateStatus }>) {
  const tLabels = useTranslations('referralPoints.labels');
  return (
    <Pill
      className={
        status === 'ACTIVE'
          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
          : 'border-stone-300 bg-white text-stone-500'
      }
    >
      {codeLabel(tLabels, 'affiliateStatus', status)}
    </Pill>
  );
}

export function ReferralStatusBadge({ status }: Readonly<{ status: ReferralStatus }>) {
  const tLabels = useTranslations('referralPoints.labels');
  return (
    <Pill className={REFERRAL_STATUS_STYLES[status]}>
      {codeLabel(tLabels, 'referralStatus', status)}
    </Pill>
  );
}

export function CommissionStatusBadge({ status }: Readonly<{ status: CommissionStatus }>) {
  const tLabels = useTranslations('referralPoints.labels');
  return (
    <Pill className={COMMISSION_STATUS_STYLES[status]}>
      {codeLabel(tLabels, 'commissionStatus', status)}
    </Pill>
  );
}

const WAITING_TONES: Record<WaitingFor, string> = {
  DELIVERY: 'text-muted-foreground',
  PAYMENT: 'text-muted-foreground',
  DISBURSEMENT: 'text-muted-foreground',
  DISBURSEMENT_FAILED: 'text-red-700',
  // Nothing but the earnings run holds it: if it stays, the job isn't running.
  EARNINGS_RUN: 'text-amber-700',
};

/**
 * What a referred order not settled yet waits for (under its "Waiting" badge).
 * `jobState`: the earnings job on the server, so that "at the next earnings
 * run" is said only where that run comes.
 */
export function WaitingNote({
  waitingFor,
  jobState,
}: Readonly<{ waitingFor: WaitingFor; jobState?: EarningsJobState }>) {
  const tLabels = useTranslations('referralPoints.labels');
  const t = useTranslations('referralPoints.earningsRun');
  const noRunComing = waitingFor === 'EARNINGS_RUN' && jobState != null && jobState !== 'ON';
  return (
    <div
      className={cn(
        'mt-1 max-w-[240px] text-xs',
        noRunComing ? 'text-red-700' : WAITING_TONES[waitingFor],
      )}
    >
      {noRunComing ? t('readyJobStopped') : codeLabel(tLabels, 'waitingFor', waitingFor)}
    </div>
  );
}

const JOB_TONES: Record<EarningsJobState, string> = {
  ON: 'text-muted-foreground',
  OFF: 'text-amber-700',
  FAILED: 'text-red-700',
  STUCK: 'text-red-700',
};

/** Whether the earnings job runs on the server that answered, and when it last did. */
export function EarningsJobNote({
  job,
  className,
}: Readonly<{ job: EarningsJob; className?: string }>) {
  const t = useTranslations('referralPoints.earningsRun.job');
  const locale = useLocale();
  let text: ReactNode;
  if (job.state === 'ON') {
    text = (
      <>
        <span
          aria-hidden
          className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500 align-middle"
        />
        {t('on', { minutes: job.everyMinutes })} ·{' '}
        {job.lastRunAt ? (
          <>
            {t('lastRun')} <RelativeTime value={job.lastRunAt} locale={locale} />
          </>
        ) : (
          t('notRunYet')
        )}
      </>
    );
  } else if (job.state === 'OFF') {
    text = t('off');
  } else if (job.state === 'FAILED') {
    text = (
      <>
        {t('failed', { minutes: job.everyMinutes })}
        {job.error ? <span className="mt-0.5 block break-words font-mono">{job.error}</span> : null}
      </>
    );
  } else {
    text = t('stuck');
  }
  return <p className={cn('text-xs', JOB_TONES[job.state], className)}>{text}</p>;
}

/**
 * "Process now": the earnings run at once, as the job does every 5 minutes
 * (also where it isn't scheduled), then says what it did.
 */
export function RunEarningsButton({
  variant = 'outline',
  className,
}: Readonly<{ variant?: 'outline' | 'default'; className?: string }>) {
  const t = useTranslations('referralPoints.earningsRun');
  const te = useTranslations('errors');
  const { toast } = useToast();
  const run = useRunEarnings();
  return (
    <Button
      variant={variant}
      className={className}
      disabled={run.isPending}
      onClick={() =>
        run.mutate(undefined, {
          onSuccess: (result) =>
            toast({
              title: t('done'),
              description: [
                t('summary', {
                  earned: result.earned,
                  released: result.released,
                  notEligible: result.notEligible,
                  cancelled: result.cancelled,
                }),
                result.errors ? t('errors', { errors: result.errors }) : null,
              ]
                .filter(Boolean)
                .join(' '),
              variant: result.errors ? 'destructive' : undefined,
            }),
          onError: (e) =>
            toast({
              title: t('failed'),
              description: errorMessage(e, te('generic')),
              variant: 'destructive',
            }),
        })
      }
    >
      {run.isPending ? (
        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
      ) : (
        <RefreshCw className="mr-1 h-4 w-4" />
      )}
      {t('processNow')}
    </Button>
  );
}

/** A change waits for a second person in Approvals. */
export function PendingApproval({ what }: Readonly<{ what: string }>) {
  const t = useTranslations('referralPoints.shared');
  return (
    <Pill className="border-violet-300 bg-violet-50 text-violet-800">
      {t('awaitingApproval', { what })}
    </Pill>
  );
}

/** Loading, failed, or the content. */
export function Loadable({
  query,
  children,
}: Readonly<{
  query: { isLoading: boolean; error: unknown; refetch: () => unknown; data?: unknown };
  children: ReactNode;
}>) {
  const te = useTranslations('errors');
  const t = useTranslations('referralPoints.shared');
  if (query.isLoading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (query.error && !query.data) {
    return (
      <div className="space-y-3 p-6">
        <p className="text-sm text-destructive">{errorMessage(query.error, te('generic'))}</p>
        <Button variant="outline" size="sm" onClick={() => query.refetch()}>
          {t('tryAgain')}
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}

/** Plain-language lines (rules, settings). */
export function Bullets({ lines }: Readonly<{ lines: string[] }>) {
  if (!lines.length) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** "No limit" for an empty optional limit (`noLimit` is that text in the viewer's language). */
export const orNone = (
  value: number | null | undefined,
  format: (n: number) => string,
  noLimit: string,
) => (value == null ? noLimit : format(value));
