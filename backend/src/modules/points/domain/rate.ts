/**
 * The points exchange rate and exact money arithmetic. Points are whole
 * numbers and money is handled in whole cents, so no floating-point rounding
 * ever decides an amount.
 *
 * A rate reads "ratePoints points are worth rateBirrCents cents", e.g.
 * 10 points = 100 cents (1 ETB). Rounding rules:
 *   • the value of points is rounded DOWN to the cent: the bank never pays
 *     more than points are worth;
 *   • the points an amount can take are rounded DOWN: the discount never
 *     exceeds the amount allowed.
 */

export interface ExchangeRate {
  ratePoints: number;
  rateBirrCents: number;
}

/** A Birr amount (e.g. Order.totalAmount, a Float column) as whole cents, rounded to the nearest cent. */
export function toCents(amount: number): number {
  return Math.round(Number(amount) * 100 + (Number(amount) >= 0 ? 1e-9 : -1e-9));
}

/** Whole cents as a Birr amount with 2 decimals. */
export function fromCents(cents: number): number {
  return cents / 100;
}

/** Cents as a Decimal(18,2) string, e.g. 150050 → "1500.50". */
export function centsToDecimalString(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** What `points` are worth in cents, rounded down. */
export function pointsValueCents(points: number, rate: ExchangeRate): number {
  return Math.floor((points * rate.rateBirrCents) / rate.ratePoints);
}

/** The most points whose value does not exceed `cents`. */
export function maxPointsForCents(cents: number, rate: ExchangeRate): number {
  if (cents <= 0) return 0;
  return Math.floor((cents * rate.ratePoints) / rate.rateBirrCents);
}

/** "10 points = 1 ETB", "3 points = 0.50 ETB". */
export function describeRate(rate: ExchangeRate): string {
  const etb =
    rate.rateBirrCents % 100 === 0
      ? String(rate.rateBirrCents / 100)
      : centsToDecimalString(rate.rateBirrCents);
  return `${rate.ratePoints.toLocaleString('en-US')} ${rate.ratePoints === 1 ? 'point' : 'points'} = ${etb} ETB`;
}

/** "1,234 points". */
export function formatPoints(points: number): string {
  return `${points.toLocaleString('en-US')} ${Math.abs(points) === 1 ? 'point' : 'points'}`;
}

/** "1,500.50 ETB". */
export function formatEtbCents(cents: number): string {
  return `${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
}
