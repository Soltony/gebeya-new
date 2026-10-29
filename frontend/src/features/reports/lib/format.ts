import { format } from 'date-fns';

const money = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const count = new Intl.NumberFormat('en-US');

/** Amounts as the reports show them: 2 decimals, grouped thousands. */
export function formatMoney(amount: number | null | undefined): string {
  return amount === null || amount === undefined || Number.isNaN(amount)
    ? '0.00'
    : money.format(amount);
}

export function formatCount(value: number): string {
  return count.format(value);
}

/** A date (ISO string) on the user's calendar, or '' when there is none. */
export function formatDay(value: string | Date | null | undefined, withTime = false): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : format(date, withTime ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd');
}

/** Sums a numeric field over rows (page totals). */
export function sumOf<T>(rows: T[], value: (row: T) => number | null | undefined): number {
  return rows.reduce((total, row) => total + (value(row) || 0), 0);
}
