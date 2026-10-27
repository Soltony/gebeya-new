import { startOfDay } from 'date-fns';

/**
 * The effective "today" of every loan calculation (moved from
 * gebeya/src/lib/date-utils.ts). `override` is the configured ASOF_DATE
 * (YYYY-MM-DD), used to simulate other dates in test environments; without it
 * the real date is used. Always the start of the day.
 */
export function resolveAsOfDate(override: string | null | undefined, now: Date = new Date()): Date {
  if (override) {
    const parsed = new Date(override);
    if (!Number.isNaN(parsed.getTime())) return startOfDay(parsed);
  }
  return startOfDay(now);
}

/**
 * Parses a `yyyy-MM-dd` filter value into the local start of that day.
 * Built from the date parts rather than `new Date(str)` because the string form
 * is parsed as UTC midnight, which lands on the wrong local day/hours.
 *
 * @returns the local start of day, or null when the input is missing/malformed
 */
export function parseDayStart(value: string | null | undefined): Date | null {
  const parts = parseDayParts(value);
  if (!parts) return null;
  const [year, month, day] = parts;
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

/** Parses a `yyyy-MM-dd` filter value into the local end of that day (inclusive). */
export function parseDayEnd(value: string | null | undefined): Date | null {
  const parts = parseDayParts(value);
  if (!parts) return null;
  const [year, month, day] = parts;
  return new Date(year, month - 1, day, 23, 59, 59, 999);
}

function parseDayParts(value: string | null | undefined): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const [, year, month, day] = match;
  return [Number(year), Number(month), Number(day)];
}
