import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import {
  NIB_PUSH_HANDLERS,
  NIB_PUSH_RECONCILER,
  type NibPushReconciler,
} from './application/nib-push.ports.js';
import {
  ScriptNibPushHandlers,
  ScriptNibPushReconciler,
} from './infrastructure/script-nib-push.handlers.js';
import { NibPushController } from './presentation/nib-push.controller.js';

/** NIB USSD push payments (Telegram orders): bank callbacks and reconciliation. */
@Module({
  controllers: [NibPushController],
  providers: [
    { provide: NIB_PUSH_HANDLERS, useClass: ScriptNibPushHandlers },
    { provide: NIB_PUSH_RECONCILER, useClass: ScriptNibPushReconciler },
  ],
})
export class NibPushModule implements OnModuleInit {
  private readonly logger = new Logger('NibPushReconcile');

  constructor(
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    @Inject(NIB_PUSH_RECONCILER) private readonly reconciler: NibPushReconciler,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The worker's nib-push-reconcile-service, when listed in GEBEYA_JOBS. */
  onModuleInit(): void {
    if (!this.config.gebeya.jobs.includes('nib-push-reconcile')) return;
    const minutes = Number(this.config.gebeya.nibPushReconcileIntervalMinutes);
    this.scheduler.register({
      name: 'gebeya:nib-push-reconcile',
      everyMs: (minutes > 0 ? Math.floor(minutes) : 5) * 60 * 1000,
      run: async () => {
        const { scanned, changed, byStatus } = await this.reconciler.reconcileOnce();
        if (scanned > 0) {
          this.logger.log(
            `NIB push reconciliation finished scanned=${scanned} changed=${changed} ${JSON.stringify(byStatus)}`,
          );
        }
      },
    });
  }
}
