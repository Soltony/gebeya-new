import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { REPAYMENT_HANDLERS } from './application/repayment-handlers.port.js';
import { PaymentResolutionChangeHandler } from './infrastructure/payment-resolution.change-handler.js';
import { ScriptRepaymentHandlers } from './infrastructure/script-repayment.handlers.js';
import {
  BorrowerPaymentsController,
  PaymentCallbackController,
  RepaymentsController,
} from './presentation/repayments.controller.js';

/**
 * Repayments: super-app gateway payments (intent + callback), pending-payment
 * resolution (maker–checker), direct order payments and manual (off-channel)
 * repayments. Every channel posts through the same repayment waterfall
 * (bnpl-repayment.script.ts).
 */
@Module({
  controllers: [BorrowerPaymentsController, PaymentCallbackController, RepaymentsController],
  providers: [
    { provide: REPAYMENT_HANDLERS, useClass: ScriptRepaymentHandlers },
    PaymentResolutionChangeHandler,
  ],
})
export class RepaymentsModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly paymentResolutions: PaymentResolutionChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.paymentResolutions);
  }
}
