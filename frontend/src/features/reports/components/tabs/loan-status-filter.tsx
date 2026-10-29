'use client';

import { Button } from '@/shared/shadcn/button';
import { LOAN_STATUSES } from '../../lib/report-filters';
import type { LoanStatus } from '../../types';

const OPTIONS: Array<{ value?: LoanStatus; label: string }> = [
  { label: 'All statuses' },
  ...LOAN_STATUSES,
];

/** Loan status filter of the loan tabs. */
export function LoanStatusFilter({
  value,
  onChange,
}: {
  value?: LoanStatus;
  onChange: (status?: LoanStatus) => void;
}) {
  return (
    <div role="group" aria-label="Loan status" className="inline-flex flex-wrap gap-1">
      {OPTIONS.map((option) => (
        <Button
          key={option.label}
          type="button"
          size="sm"
          variant={value === option.value ? 'default' : 'outline'}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
