import { Inject, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { CHECKOUT_POINTS } from '#modules/marketplace/application/checkout-points.port.js';
import { AdjustmentService } from './application/adjustment.service.js';
import { CheckoutPointsService } from './application/checkout-points.service.js';
import { PointsConfigService } from './application/points-config.service.js';
import { PointsLedgerService } from './application/points-ledger.service.js';
import { PointsQueryService } from './application/points-query.service.js';
import { POINTS_LEDGER, POINTS_STORE, TRANSACTION_RUNNER } from './application/points.ports.js';
import { RedemptionService } from './application/redemption.service.js';
import { PointsChangeHandler } from './infrastructure/points.change-handler.js';
import {
  PrismaPointsStore,
  PrismaTransactionRunner,
} from './infrastructure/prisma-points.store.js';
import {
  PointsAdminController,
  PointsCustomerController,
} from './presentation/points.controller.js';

const MINUTE = 60_000;

/**
 * Points & Rewards: one points wallet per customer, an insert-only ledger,
 * the global exchange rate and redemption policy (versioned, changed through
 * Approvals), redemptions at checkout, manual adjustments (Approvals) and
 * reconciliation. Reusable by any loyalty activity; referrals are one.
 */
@Module({
  controllers: [PointsAdminController, PointsCustomerController],
  providers: [
    { provide: POINTS_STORE, useClass: PrismaPointsStore },
    { provide: TRANSACTION_RUNNER, useClass: PrismaTransactionRunner },
    PointsConfigService,
    PointsLedgerService,
    { provide: POINTS_LEDGER, useExisting: PointsLedgerService },
    RedemptionService,
    CheckoutPointsService,
    { provide: CHECKOUT_POINTS, useExisting: CheckoutPointsService },
    AdjustmentService,
    PointsQueryService,
    PointsChangeHandler,
  ],
  exports: [
    POINTS_LEDGER,
    RedemptionService,
    PointsConfigService,
    TRANSACTION_RUNNER,
    CHECKOUT_POINTS,
    PointsQueryService,
  ],
})
export class PointsModule implements OnModuleInit {
  private readonly logger = new Logger('PointsJobs');

  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly changes: PointsChangeHandler,
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    private readonly redemptions: RedemptionService,
    private readonly query: PointsQueryService,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.changes);
    // On every backend where background jobs are on (JOBS_ENABLED, the
    // default), with nothing to set: the scheduler's lock makes each run
    // happen once across servers, and settling is idempotent. Needed while
    // points can be spent: it redeems the points of orders that payment
    // callbacks deliver.
    this.scheduler.register({
      name: 'gebeya:points-redemptions',
      everyMs: 5 * MINUTE,
      run: async () => {
        const result = await this.redemptions.settleOpen();
        if (result.redeemed || result.released || result.refunded || result.errors)
          this.logger.log(`Points redemptions settled ${JSON.stringify(result)}`);
      },
    });
    this.scheduler.register({
      name: 'gebeya:points-reconciliation',
      everyMs: 24 * 60 * MINUTE,
      run: async () => {
        const report = await this.query.reconcile();
        if (!report.ok)
          this.logger.error(
            `Points reconciliation found mismatches: ${report.wallets.length} wallet(s), ${report.redemptions.length} redemption(s), ${report.reserved.length} reserved balance(s)`,
          );
      },
    });
  }
}
