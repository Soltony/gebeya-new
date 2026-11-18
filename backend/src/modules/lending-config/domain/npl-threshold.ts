/**
 * A loan provider's NPL threshold: how many days past its due date an unpaid
 * loan may be before its borrower is flagged non-performing (NPL). 0 flags a
 * borrower as soon as a loan is overdue. Checked when a provider change is
 * submitted and approved, and by the daily NPL job.
 */

/** At most ten years: beyond that the threshold is a typing mistake. */
export const MAX_NPL_THRESHOLD_DAYS = 3650;

/** What is wrong with a threshold, or null. */
export function nplThresholdProblem(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isInteger(value))
    return 'The NPL threshold must be a whole number of days.';
  if (value < 0) return 'The NPL threshold cannot be negative.';
  if (value > MAX_NPL_THRESHOLD_DAYS)
    return `The NPL threshold cannot be more than ${MAX_NPL_THRESHOLD_DAYS.toLocaleString('en-US')} days.`;
  return null;
}
