/**
 * A loan product's amount range: what a borrower may take, from `minLoan` to
 * `maxLoan`. Products reach the database only through the maker–checker queue,
 * whose payloads are free-form JSON, so the range is checked when a change is
 * submitted and again when it is approved (a change queued before this check).
 */

const given = (value: unknown) => value !== undefined && value !== null && value !== '';

const amount = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** What is wrong with the range, or null. An amount left out is not compared. */
export function loanAmountRangeProblem(minLoan: unknown, maxLoan: unknown): string | null {
  for (const [label, value] of [
    ['minimum', minLoan],
    ['maximum', maxLoan],
  ] as const) {
    if (!given(value)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value))
      return `The ${label} loan amount must be a number.`;
    if (value < 0) return `The ${label} loan amount cannot be negative.`;
  }
  if (typeof minLoan === 'number' && typeof maxLoan === 'number' && minLoan > maxLoan)
    return `The minimum loan amount (${amount(minLoan)}) cannot be more than the maximum (${amount(maxLoan)}).`;
  return null;
}

/**
 * The range a product change leaves the product with: the change's amounts,
 * and the stored product's where an update leaves one out.
 */
export function rangeAfterChange(
  change: Record<string, unknown> | undefined,
  stored: { minLoan: number | null; maxLoan: number | null } | null,
): { minLoan: unknown; maxLoan: unknown } {
  const pick = (key: 'minLoan' | 'maxLoan') =>
    change && key in change ? change[key] : (stored?.[key] ?? null);
  return { minLoan: pick('minLoan'), maxLoan: pick('maxLoan') };
}
