import { describe, expect, it } from 'vitest';
import type { JobRunInfo } from '#core/application/ports/job-scheduler.port.js';
import { earningsJobStatus, REFERRAL_EARNINGS_JOB } from './earnings-job.js';

const NOW = new Date('2026-11-19T09:30:00Z');

const info = (overrides: Partial<JobRunInfo> = {}): JobRunInfo => ({
  name: REFERRAL_EARNINGS_JOB,
  everyMs: 5 * 60_000,
  lastStartedAt: new Date('2026-11-19T09:27:00Z'),
  lastFinishedAt: new Date('2026-11-19T09:27:01Z'),
  lastStatus: 'success',
  lastError: null,
  nextRunAt: new Date('2026-11-19T09:32:01Z'),
  ...overrides,
});

describe('the earnings job on this server', () => {
  it('runs: when it last ran and when it runs next', () => {
    expect(earningsJobStatus(info(), NOW)).toEqual({
      state: 'ON',
      everyMinutes: 5,
      lastRunAt: new Date('2026-11-19T09:27:01Z'),
      nextRunAt: new Date('2026-11-19T09:32:01Z'),
      error: null,
    });
    // Just started: no run yet, the first one within a minute.
    expect(
      earningsJobStatus(info({ lastStartedAt: null, lastFinishedAt: null, lastStatus: null }), NOW),
    ).toMatchObject({ state: 'ON', lastRunAt: null });
    // Another server took the run (the lock): still on.
    expect(earningsJobStatus(info({ lastStatus: 'skipped' }), NOW).state).toBe('ON');
  });

  it('is off where background jobs are switched off, or not registered at all', () => {
    // JOBS_ENABLED=false: the scheduler keeps the job but never sets a next run.
    expect(earningsJobStatus(info({ nextRunAt: null, lastStatus: null }), NOW)).toMatchObject({
      state: 'OFF',
      nextRunAt: null,
    });
    expect(earningsJobStatus(undefined, NOW)).toEqual({
      state: 'OFF',
      everyMinutes: 5,
      lastRunAt: null,
      nextRunAt: null,
      error: null,
    });
  });

  it('failed: says what went wrong, cut short', () => {
    const status = earningsJobStatus(
      info({ lastStatus: 'failed', lastError: `Connection lost ${'x'.repeat(400)}` }),
      NOW,
    );
    expect(status.state).toBe('FAILED');
    expect(status.error).toHaveLength(300);
    expect(status.error?.startsWith('Connection lost')).toBe(true);
  });

  it('is stuck when a run is more than 15 minutes overdue (it never runs again)', () => {
    const due = new Date(NOW.getTime() - 15 * 60_000);
    expect(earningsJobStatus(info({ nextRunAt: due }), NOW).state).toBe('ON');
    expect(
      earningsJobStatus(
        info({ nextRunAt: new Date(due.getTime() - 1000), lastStatus: 'failed' }),
        NOW,
      ).state,
    ).toBe('STUCK');
  });
});
