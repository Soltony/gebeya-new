import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import { LOAN_JOBS, type LoanJobs } from '#modules/loans/application/loan-handlers.port.js';
import { LoansModule } from '#modules/loans/loans.module.js';
import { CBS_NPL_HANDLERS, CBS_NPL_JOBS, type CbsNplJobs } from './application/cbs-npl.ports.js';
import {
  ScriptCbsNplHandlers,
  ScriptCbsNplJobs,
} from './infrastructure/script-cbs-npl.handlers.js';
import { CbsNplController, CbsWebhookController } from './presentation/cbs-npl.controller.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** NPL collection through the core banking system (upload, deletions, credit notifications). */
@Module({
  imports: [LoansModule],
  controllers: [CbsNplController, CbsWebhookController],
  providers: [
    { provide: CBS_NPL_HANDLERS, useClass: ScriptCbsNplHandlers },
    { provide: CBS_NPL_JOBS, useClass: ScriptCbsNplJobs },
  ],
})
export class CbsNplModule implements OnModuleInit {
  private readonly logger = new Logger('CbsNplJobs');

  constructor(
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    @Inject(CBS_NPL_JOBS) private readonly jobs: CbsNplJobs,
    @Inject(LOAN_JOBS) private readonly loanJobs: LoanJobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The worker's cbs-npl-upload-service and cbs-npl-retry-service, when listed in GEBEYA_JOBS. */
  onModuleInit(): void {
    const enabled = new Set(this.config.gebeya.jobs);
    if (enabled.has('cbs-npl-upload')) {
      this.scheduler.register({
        name: 'gebeya:cbs-npl-upload',
        everyMs: DAY_MS,
        run: async () => {
          // Flag newly overdue borrowers first so the upload always pushes a fresh list.
          try {
            const npl = await this.loanJobs.nplStatus();
            this.logger.log(
              `Pre-upload NPL status update finished success=${npl.success} updated=${npl.updatedCount}`,
            );
          } catch (error) {
            this.logger.error(`Pre-upload NPL status update failed: ${String(error)}`);
          }
          const result = await this.jobs.upload();
          this.logger.log(
            `Daily CBS NPL upload finished success=${result.success} batch=${result.batchId} sent=${result.accountsSentCount} inserted=${result.insertedCount ?? 'n/a'} existing=${result.alreadyExistsCount ?? 'n/a'}`,
          );
        },
      });
    }
    if (enabled.has('cbs-npl-retry')) {
      const minutes = Number(this.config.gebeya.nplRetryIntervalMinutes);
      const everyMs = (minutes > 0 ? Math.floor(minutes) : 5) * 60 * 1000;
      this.scheduler.register({
        name: 'gebeya:cbs-npl-retry',
        everyMs,
        run: async () => {
          const result = await this.jobs.retrySweep();
          if (result.eligible > 0) {
            this.logger.log(
              `CBS NPL retry sweep finished scanned=${result.scanned} eligible=${result.eligible} retried=${result.retried} collected=${result.collected} stillFailing=${result.stillFailing}`,
            );
          }
        },
      });
    }
  }
}
