'use client';

import { useTranslations } from 'next-intl';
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
  const t = useTranslations('reports.reportSummary');
  if (error && summaries.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-3 text-sm text-destructive">
        {t('couldNotLoadThe')} {error instanceof Error ? error.message : t('somethingWentWrong')}
      </p>
    );
  }

  const loading = isLoading && summaries.length === 0;
  const total = (pick: (s: ProviderSummary) => number) =>
    summaries.reduce((sum, s) => sum + (pick(s) || 0), 0);
  const amount = (pick: (s: ProviderSummary) => number) =>
    loading ? '—' : formatMoney(total(pick));
  const hint = (text: () => string) => (loading ? t('loading') : text());
  const npl = (s: ProviderSummary, field: 'buckets' | 'bucketAmounts') =>
    NPL_CLASSES.reduce((sum, c) => sum + (s.agingReport[field][c] || 0), 0);

  const items: StatItem[] = [
    {
      id: 'disbursed',
      label: t('disbursed'),
      value: amount((s) => s.portfolioSummary.disbursed),
      hint: hint(() =>
        t('periodLoans', {
          period: periodLabel,
          count: formatCount(total((s) => s.portfolioSummary.disbursedCount)),
        }),
      ),
      icon: <Banknote />,
      tone: 'primary',
    },
    {
      id: 'collected',
      label: t('collected'),
      value: amount((s) => s.collectionsReport.total),
      hint: hint(() => periodLabel),
      icon: <HandCoins />,
      tone: 'success',
    },
    {
      id: 'outstanding',
      label: t('outstandingNow'),
      value: amount((s) => s.receivables.total),
      hint: hint(() =>
        t('principalOpenLoans', {
          principal: formatMoney(total((s) => s.receivables.principal)),
          count: formatCount(total((s) => s.portfolioSummary.openCount)),
        }),
      ),
      icon: <Wallet />,
      tone: 'info',
    },
    {
      id: 'overdue',
      label: t('overdueNow'),
      value: amount((s) => s.agingReport.totalOverdueAmount),
      hint: hint(() =>
        t('loansBorrowers', {
          loans: formatCount(total((s) => s.agingReport.totalOverdue)),
          borrowers: formatCount(total((s) => s.agingReport.borrowerCount)),
        }),
      ),
      icon: <AlarmClock />,
      tone: 'warning',
    },
    {
      id: 'npl',
      label: t('npl90Days'),
      value: amount((s) => npl(s, 'bucketAmounts')),
      hint: hint(() => `${formatCount(total((s) => npl(s, 'buckets')))} loans`),
      icon: <ShieldAlert />,
      tone: 'danger',
    },
  ];

  return <StatStrip items={items} />;
}
