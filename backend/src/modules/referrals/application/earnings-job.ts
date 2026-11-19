import type { JobRunInfo } from '#core/application/ports/job-scheduler.port.js';

/** The scheduled job that earns, releases and takes back referral points. */
export const REFERRAL_EARNINGS_JOB = 'gebeya:referral-earnings';
export const REFERRAL_EARNINGS_EVERY_MS = 5 * 60_000;

/**
 * A run still not finished this long after it was due hangs: the scheduler
 * starts the next run only when one finishes, so it never runs again until
 * the backend restarts.
 */
export const STUCK_AFTER_MS = 15 * 60_000;
const ERROR_MAX_LENGTH = 300;

/**
 * The earnings job on the server that answered:
 * - `ON`: it runs every 5 minutes;
 * - `OFF`: background jobs are switched off on this server (`JOBS_ENABLED=false`);
 * - `FAILED`: its last run failed (it tries again at the next one);
 * - `STUCK`: a run is overdue by more than 15 minutes (it hangs).
 */
export type EarningsJobState = 'ON' | 'OFF' | 'FAILED' | 'STUCK';

export interface EarningsJobStatus {
  state: EarningsJobState;
  everyMinutes: number;
  /** When its last run on this server finished; null: none since the server started. */
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  /** FAILED: what went wrong, cut short. */
  error: string | null;
}

/** Where the earnings job stands, from the scheduler's record of it (undefined: not registered). */
export function earningsJobStatus(info: JobRunInfo | undefined, now: Date): EarningsJobStatus {
  const status: EarningsJobStatus = {
    state: 'ON',
    everyMinutes: Math.round((info?.everyMs ?? REFERRAL_EARNINGS_EVERY_MS) / 60_000),
    lastRunAt: info?.lastFinishedAt ?? null,
    nextRunAt: info?.nextRunAt ?? null,
    error: null,
  };
  // The scheduler sets a next run only where background jobs are on.
  if (!info?.nextRunAt) return { ...status, state: 'OFF' };
  if (now.getTime() - info.nextRunAt.getTime() > STUCK_AFTER_MS)
    return { ...status, state: 'STUCK' };
  if (info.lastStatus === 'failed')
    return {
      ...status,
      state: 'FAILED',
      error: info.lastError ? info.lastError.slice(0, ERROR_MAX_LENGTH) : null,
    };
  return status;
}
