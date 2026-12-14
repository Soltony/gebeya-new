import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { CHECKOUT_REFERRALS } from '#modules/marketplace/application/checkout-referrals.port.js';
import { PointsModule } from '#modules/points/points.module.js';
import { AffiliateService } from './application/affiliate.service.js';
import { AttributionService } from './application/attribution.service.js';
import { CustomerEarnService } from './application/customer-earn.service.js';
import { EarningService } from './application/earning.service.js';
import { REFERRAL_EARNINGS_EVERY_MS, REFERRAL_EARNINGS_JOB } from './application/earnings-job.js';
import { ReferralReportService } from './application/referral-report.service.js';
import { REFERRAL_REPORTS } from './application/referral-reports.ports.js';
import { ReferralRulesService } from './application/referral-rules.service.js';
import { CUSTOMER_DIRECTORY, REFERRAL_STORE } from './application/referral.ports.js';
import { PrismaCustomerDirectory } from './infrastructure/prisma-customer.directory.js';
import { PrismaReferralReports } from './infrastructure/prisma-referral.reports.js';
import { PrismaReferralStore } from './infrastructure/prisma-referral.store.js';
import { ReferralsChangeHandler } from './infrastructure/referrals.change-handler.js';
import {
  ReferralsAdminController,
  ReferralsCustomerController,
} from './presentation/referrals.controller.js';

/**
 * Affiliate Referral: affiliates (customers who register on the Earn page and
 * agents staff add), the referral code on each order, and the earning rules
 * (versioned, changed through Approvals). Earnings are points in the central
 * wallet (modules/points); nobody is paid cash.
 */
@Module({
  // Earnings are points in the central wallet.
  imports: [PointsModule],
  controllers: [ReferralsAdminController, ReferralsCustomerController],
  providers: [
    { provide: REFERRAL_STORE, useClass: PrismaReferralStore },
    { provide: CUSTOMER_DIRECTORY, useClass: PrismaCustomerDirectory },
    { provide: REFERRAL_REPORTS, useClass: PrismaReferralReports },
    ReferralReportService,
    CustomerEarnService,
    ReferralRulesService,
    AffiliateService,
    AttributionService,
    EarningService,
    { provide: CHECKOUT_REFERRALS, useExisting: AttributionService },
    ReferralsChangeHandler,
  ],
  // Checkout codes for every channel; the Earn page's data for the web shop and Telegram.
  exports: [CHECKOUT_REFERRALS, CustomerEarnService],
})
export class ReferralsModule implements OnModuleInit {
  private readonly logger = new Logger('ReferralJobs');

  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly changes: ReferralsChangeHandler,
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    private readonly earnings: EarningService,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.changes);
    // Every 5 minutes: qualifying orders earn pending points, the return
    // window releases them, cancellations take them back. Never blocks an order.
    // It runs on every backend where background jobs are on (JOBS_ENABLED, the
    // default), with nothing to set: the scheduler's lock in the key/value
    // store makes each run happen once across servers, and every step is
    // idempotent. (Until 2026-11-19 it also needed `referral-points` in
    // GEBEYA_JOBS, so a server set up without that entry never ran it.)
    this.scheduler.register({
      name: REFERRAL_EARNINGS_JOB,
      everyMs: REFERRAL_EARNINGS_EVERY_MS,
      run: async () => {
        const result = await this.earnings.run();
        const changed = Object.entries(result).some(([key, n]) => key !== 'scanned' && n > 0);
        if (changed) this.logger.log(`Referral earnings run ${JSON.stringify(result)}`);
      },
    });
  }
}
