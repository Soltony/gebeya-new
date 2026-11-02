import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import {
  AFFILIATE_HANDLERS,
  AFFILIATE_JOBS,
  type AffiliateJobs,
} from './application/affiliate-handlers.port.js';
import { AffiliateChangeHandler } from './infrastructure/affiliates.change-handler.js';
import {
  ScriptAffiliateHandlers,
  ScriptAffiliateJobs,
} from './infrastructure/script-affiliate.handlers.js';
import { AffiliatesController, EarnController } from './presentation/affiliates.controller.js';

/** Payouts and points transfers left waiting are looked at this often. */
const PAYOUT_SWEEP_MINUTES = 15;

/** The affiliate program: programs, referrals, commissions, payouts, points and the Affiliate Program account. */
@Module({
  controllers: [AffiliatesController, EarnController],
  providers: [
    { provide: AFFILIATE_HANDLERS, useClass: ScriptAffiliateHandlers },
    { provide: AFFILIATE_JOBS, useClass: ScriptAffiliateJobs },
    AffiliateChangeHandler,
  ],
})
export class AffiliatesModule implements OnModuleInit {
  private readonly logger = new Logger('AffiliateJobs');

  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly changes: AffiliateChangeHandler,
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    @Inject(AFFILIATE_JOBS) private readonly jobs: AffiliateJobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * The worker's affiliate-service, when listed in GEBEYA_JOBS: the commission
   * run every AFFILIATE_JOB_INTERVAL_MINUTES (a day by default), and the sweep
   * that sends approved payouts and points transfers left waiting and returns
   * the points of cancelled orders, every 15 minutes (the original ran it once
   * a day with the commission run). Neither ever retries a failed transfer.
   */
  onModuleInit(): void {
    this.handlers.register(this.changes);
    if (!this.config.gebeya.jobs.includes('affiliate-service')) return;
    const minutes = Number(this.config.gebeya.affiliateJobIntervalMinutes);
    this.scheduler.register({
      name: 'gebeya:affiliate-commissions',
      everyMs: (minutes > 0 ? Math.floor(minutes) : 24 * 60) * 60 * 1000,
      run: async () => {
        const result = await this.jobs.runCommissions();
        this.logger.log(`Affiliate commission run ${JSON.stringify(result)}`);
      },
    });
    this.scheduler.register({
      name: 'gebeya:affiliate-payouts',
      everyMs: PAYOUT_SWEEP_MINUTES * 60 * 1000,
      run: () => this.jobs.runPayouts(),
    });
  }
}
