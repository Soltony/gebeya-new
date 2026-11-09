/**
 * Day and month boundaries in Addis Ababa (UTC+3 all year, no daylight
 * saving), whatever time zone the server runs in. Daily and monthly referral
 * limits count by these.
 */
const OFFSET_MS = 3 * 60 * 60 * 1000;

/** The instant the Addis Ababa day containing `now` began. */
export function addisDayStart(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - OFFSET_MS,
  );
}

/** The instant the Addis Ababa calendar month containing `now` began. */
export function addisMonthStart(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MS);
}

/** The instant the next Addis Ababa calendar month begins. */
export function addisNextMonthStart(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1) - OFFSET_MS);
}
