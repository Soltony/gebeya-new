import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import {
  YAGOUT_CHECKOUT,
  YAGOUT_MODE,
  YAGOUT_STATUS_CHECKER,
  type YagoutStatusChecker,
} from './application/yagout-checkout.ports.js';
import {
  ScriptYagoutCheckout,
  ScriptYagoutMode,
  ScriptYagoutStatusChecker,
} from './infrastructure/script-yagout-checkout.js';
import { YagoutCheckoutController } from './presentation/yagout-checkout.controller.js';

const STATUS_CHECK_EVERY_MS = 60_000;

/** YagoutPay checkout: customers pay direct orders on YagoutPay's own page. */
@Module({
  controllers: [YagoutCheckoutController],
  providers: [
    { provide: YAGOUT_CHECKOUT, useClass: ScriptYagoutCheckout },
    { provide: YAGOUT_STATUS_CHECKER, useClass: ScriptYagoutStatusChecker },
    { provide: YAGOUT_MODE, useClass: ScriptYagoutMode },
  ],
  exports: [YAGOUT_MODE],
})
export class YagoutCheckoutModule implements OnModuleInit {
  private readonly logger = new Logger('YagoutStatus');

  constructor(
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    @Inject(YAGOUT_STATUS_CHECKER) private readonly checker: YagoutStatusChecker,
  ) {}

  onModuleInit(): void {
    // On every backend where background jobs are on (JOBS_ENABLED, the default),
    // with nothing to set: a payment whose customer closed the page is found
    // here, webhooks or not.
    this.scheduler.register({
      name: 'gebeya:yagout-status',
      everyMs: STATUS_CHECK_EVERY_MS,
      run: async () => {
        const { asked, changed } = await this.checker.checkOnce();
        if (Object.keys(changed).length > 0)
          this.logger.log(
            `YagoutPay payments checked asked=${asked} changed=${JSON.stringify(changed)}`,
          );
      },
    });
  }
}
