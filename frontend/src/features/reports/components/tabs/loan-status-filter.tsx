'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/shared/shadcn/button';
import { LOAN_STATUSES } from '../../lib/report-filters';
import type { LoanStatus } from '../../types';

const OPTIONS: Array<{ value?: LoanStatus }> = [{}, ...LOAN_STATUSES];

/** Loan status filter of the loan tabs. */
export function LoanStatusFilter({
  value,
  onChange,
}: {
  value?: LoanStatus;
  onChange: (status?: LoanStatus) => void;
}) {
  const t = useTranslations('reports.loanStatusFilter');
  const tf = useTranslations('reports.filters');
  return (
    <div role="group" aria-label={t('loanStatus')} className="inline-flex flex-wrap gap-1">
      {OPTIONS.map((option) => (
        <Button
          key={option.value ?? 'all'}
          type="button"
          size="sm"
          variant={value === option.value ? 'default' : 'outline'}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.value ? tf(`loanStatus.${option.value}`) : tf('allStatuses')}
        </Button>
      ))}
    </div>
  );
}
