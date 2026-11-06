'use client';

import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { cn } from '@/shared/gebeya/lib/utils';
import { Pill } from '@/features/discount-settlements/components/shared';
import {
  AFFILIATE_STATUS_LABELS,
  COMMISSION_STATUS_LABELS,
  COMMISSION_STATUS_STYLES,
  REFERRAL_STATUS_LABELS,
  REFERRAL_STATUS_STYLES,
  errorMessage,
} from '../../lib/format';
import type { AffiliateStatus, CommissionStatus, ReferralStatus } from '../../types';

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
  return (
    <Pill
      className={
        status === 'ACTIVE'
          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
          : 'border-stone-300 bg-white text-stone-500'
      }
    >
      {AFFILIATE_STATUS_LABELS[status]}
    </Pill>
  );
}

export function ReferralStatusBadge({ status }: Readonly<{ status: ReferralStatus }>) {
  return <Pill className={REFERRAL_STATUS_STYLES[status]}>{REFERRAL_STATUS_LABELS[status]}</Pill>;
}

export function CommissionStatusBadge({ status }: Readonly<{ status: CommissionStatus }>) {
  return (
    <Pill className={COMMISSION_STATUS_STYLES[status]}>{COMMISSION_STATUS_LABELS[status]}</Pill>
  );
}

/** A change waits for a second person in Approvals. */
export function PendingApproval({ what }: Readonly<{ what: string }>) {
  return (
    <Pill className="border-violet-300 bg-violet-50 text-violet-800">{what} awaiting approval</Pill>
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
        <p className="text-sm text-destructive">{errorMessage(query.error)}</p>
        <Button variant="outline" size="sm" onClick={() => query.refetch()}>
          Try again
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

/** "Not set" for an empty optional limit. */
export const orNone = (value: number | null | undefined, format: (n: number) => string) =>
  value == null ? 'No limit' : format(value);
