import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { CHECKOUT_REFERRALS } from '#modules/marketplace/application/checkout-referrals.port.js';
import { PointsModule, REFERRAL_POINTS_SERVICE } from '#modules/points/points.module.js';
import { AffiliateService } from './application/affiliate.service.js';
import { AttributionService } from './application/attribution.service.js';
import { CustomerEarnService } from './application/customer-earn.service.js';
import { EarningService } from './application/earning.service.js';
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
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly earnings: EarningService,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.changes);
    if (!this.config.gebeya.jobs.includes(REFERRAL_POINTS_SERVICE)) return;
    // Every 5 minutes: qualifying orders earn pending points, the return
    // window releases them, cancellations take them back. Never blocks an order.
    this.scheduler.register({
      name: 'gebeya:referral-earnings',
      everyMs: 5 * 60_000,
      run: async () => {
        const result = await this.earnings.run();
        const changed = Object.entries(result).some(([key, n]) => key !== 'scanned' && n > 0);
        if (changed) this.logger.log(`Referral earnings run ${JSON.stringify(result)}`);
      },
    });
  }
}
