import { describe, expect, it, vi } from 'vitest';
import type { JobScheduler, ScheduledJob } from '#core/application/ports/job-scheduler.port.js';
import type { ChangeHandlerRegistry } from '#modules/change-requests/application/change-request.ports.js';
import type { PointsQueryService } from '#modules/points/application/points-query.service.js';
import type { RedemptionService } from '#modules/points/application/redemption.service.js';
import { PointsModule } from '#modules/points/points.module.js';
import type { PointsChangeHandler } from '#modules/points/infrastructure/points.change-handler.js';
import type { EarningService } from './application/earning.service.js';
import type { ReferralsChangeHandler } from './infrastructure/referrals.change-handler.js';
import { ReferralsModule } from './referrals.module.js';

function scheduler() {
  const jobs: ScheduledJob[] = [];
  const fake: JobScheduler = {
    register: (job) => void jobs.push(job),
    trigger: () => Promise.resolve('ran'),
    list: () => [],
  };
  return { fake, jobs };
}

const handlers: ChangeHandlerRegistry = { register: vi.fn() } as unknown as ChangeHandlerRegistry;

/**
 * The referral and points jobs need no server setting: until 2026-11-19 they
 * ran only with `referral-points` in GEBEYA_JOBS, and a server set up
 * without it never earned, released or settled points.
 */
describe('the referral and points jobs', () => {
  it('are registered without any setting, every 5 minutes and daily', async () => {
    const { fake, jobs } = scheduler();
    const earnings = { run: vi.fn().mockResolvedValue({ scanned: 0, earned: 0 }) };
    new ReferralsModule(
      handlers,
      {} as ReferralsChangeHandler,
      fake,
      earnings as unknown as EarningService,
    ).onModuleInit();
    const redemptions = { settleOpen: vi.fn().mockResolvedValue({}) };
    const query = { reconcile: vi.fn().mockResolvedValue({ ok: true }) };
    new PointsModule(
      handlers,
      {} as PointsChangeHandler,
      fake,
      redemptions as unknown as RedemptionService,
      query as unknown as PointsQueryService,
    ).onModuleInit();

    expect(jobs.map((j) => [j.name, j.everyMs])).toEqual([
      ['gebeya:referral-earnings', 5 * 60_000],
      ['gebeya:points-redemptions', 5 * 60_000],
      ['gebeya:points-reconciliation', 24 * 60 * 60_000],
    ]);
    for (const job of jobs) await job.run();
    expect(earnings.run).toHaveBeenCalledOnce();
    expect(redemptions.settleOpen).toHaveBeenCalledOnce();
    expect(query.reconcile).toHaveBeenCalledOnce();
  });
});
