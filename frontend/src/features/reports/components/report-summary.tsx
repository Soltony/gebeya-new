'use client';

import { AlarmClock, Banknote, HandCoins, ShieldAlert, Wallet } from 'lucide-react';
import { StatStrip, type StatItem } from '@/shared/ui/stat-strip';
import { formatCount, formatMoney } from '../lib/format';
import type { AgingClass, ProviderSummary } from '../types';

/** Classes past 90 days: non-performing. */
const NPL_CLASSES: AgingClass[] = ['Substandard', 'Doubtful', 'Loss'];

/**
 * Headline figures above the tabs, added up over the providers in view:
 * what was disbursed and collected in the period, and what is outstanding,
 * overdue and non-performing now.
 */
export function ReportSummary({
  summaries,
  isLoading,
  error,
  periodLabel,
}: {
  summaries: ProviderSummary[];
  isLoading: boolean;
  error: unknown;
  periodLabel: string;
}) {
  if (error && summaries.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-3 text-sm text-destructive">
        Could not load the summary:{' '}
        {error instanceof Error ? error.message : 'Something went wrong.'}
      </p>
    );
  }

  const loading = isLoading && summaries.length === 0;
  const total = (pick: (s: ProviderSummary) => number) =>
    summaries.reduce((sum, s) => sum + (pick(s) || 0), 0);
  const amount = (pick: (s: ProviderSummary) => number) =>
    loading ? '—' : formatMoney(total(pick));
  const hint = (text: () => string) => (loading ? 'Loading…' : text());
  const npl = (s: ProviderSummary, field: 'buckets' | 'bucketAmounts') =>
    NPL_CLASSES.reduce((sum, c) => sum + (s.agingReport[field][c] || 0), 0);

  const items: StatItem[] = [
    {
      id: 'disbursed',
      label: 'Disbursed',
      value: amount((s) => s.portfolioSummary.disbursed),
      hint: hint(
        () =>
          `${periodLabel} · ${formatCount(total((s) => s.portfolioSummary.disbursedCount))} loans`,
      ),
      icon: <Banknote />,
      tone: 'primary',
    },
    {
      id: 'collected',
      label: 'Collected',
      value: amount((s) => s.collectionsReport.total),
      hint: hint(() => periodLabel),
      icon: <HandCoins />,
      tone: 'success',
    },
    {
      id: 'outstanding',
      label: 'Outstanding now',
      value: amount((s) => s.receivables.total),
      hint: hint(
        () =>
          `Principal ${formatMoney(total((s) => s.receivables.principal))} · ${formatCount(
            total((s) => s.portfolioSummary.openCount),
          )} open loans`,
      ),
      icon: <Wallet />,
      tone: 'info',
    },
    {
      id: 'overdue',
      label: 'Overdue now',
      value: amount((s) => s.agingReport.totalOverdueAmount),
      hint: hint(
        () =>
          `${formatCount(total((s) => s.agingReport.totalOverdue))} loans · ${formatCount(
            total((s) => s.agingReport.borrowerCount),
          )} borrowers`,
      ),
      icon: <AlarmClock />,
      tone: 'warning',
    },
    {
      id: 'npl',
      label: 'NPL (90+ days)',
      value: amount((s) => npl(s, 'bucketAmounts')),
      hint: hint(() => `${formatCount(total((s) => npl(s, 'buckets')))} loans`),
      icon: <ShieldAlert />,
      tone: 'danger',
    },
  ];

  return <StatStrip items={items} />;
}
