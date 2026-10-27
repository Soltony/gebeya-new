import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import { BusinessClock } from '#modules/gebeya-core/application/business-clock.js';
import { BorrowerPortalUseCases } from './application/borrower-portal.use-cases.js';
import {
  BORROWER_PORTAL,
  LOAN_HANDLERS,
  LOAN_JOBS,
  type LoanJobs,
} from './application/loan-handlers.port.js';
import {
  ScriptBorrowerPortal,
  ScriptLoanHandlers,
  ScriptLoanJobs,
} from './infrastructure/script-loan.handlers.js';
import {
  BorrowerLoansController,
  LoansAdminController,
  UssdController,
} from './presentation/loans.controller.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Loans: eligibility and credit scoring, taking a loan (ledger postings,
 * installment schedule, disbursement request), applications, the borrower
 * portal pages, the USSD channel and the daily loan jobs (interest and penalty
 * accrual, NPL flagging, provider distribution).
 */
@Module({
  controllers: [BorrowerLoansController, LoansAdminController, UssdController],
  providers: [
    { provide: LOAN_HANDLERS, useClass: ScriptLoanHandlers },
    { provide: BORROWER_PORTAL, useClass: ScriptBorrowerPortal },
    { provide: LOAN_JOBS, useClass: ScriptLoanJobs },
    BorrowerPortalUseCases,
  ],
  exports: [LOAN_JOBS],
})
export class LoansModule implements OnModuleInit {
  private readonly logger = new Logger('LoanJobs');

  constructor(
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    @Inject(LOAN_JOBS) private readonly jobs: LoanJobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: BusinessClock,
  ) {}

  /**
   * The original worker ran each job as its own long-running service; here they
   * run in the backend (one instance at a time) when listed in GEBEYA_JOBS.
   */
  onModuleInit(): void {
    const enabled = new Set(this.config.gebeya.jobs);
    const daily = (name: string, run: () => Promise<unknown>) => {
      if (!enabled.has(name)) return;
      this.scheduler.register({ name: `gebeya:${name}`, everyMs: DAY_MS, run });
      this.logger.log(`${name} scheduled every 24h`);
    };
    daily('interest-accrual', async () => {
      const result = await this.jobs.interestAccrual(this.clock.asOfDate());
      this.logger.log(
        `Daily interest accrual finished processedLoans=${result.processedLoans} totalAccrued=${result.totalAccrued}`,
      );
    });
    daily('penalty-accrual', async () => {
      const result = await this.jobs.penaltyAccrual(this.clock.asOfDate());
      this.logger.log(
        `Daily penalty accrual finished processedLoans=${result.processedLoans} totalAccrued=${result.totalAccrued}`,
      );
    });
    daily('npl', async () => {
      const result = await this.jobs.nplStatus();
      this.logger.log(
        `Daily NPL status update finished success=${result.success} updated=${result.updatedCount}`,
      );
    });
    daily('provider-distribution', () => this.jobs.providerDistribution());
  }
}
