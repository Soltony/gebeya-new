import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { REVERSAL_HANDLERS } from './application/reversal-handlers.port.js';
import { ReversalChangeHandler } from './infrastructure/reversal.change-handler.js';
import { ScriptReversalHandlers } from './infrastructure/script-reversal.handlers.js';
import { ReversalsController } from './presentation/reversals.controller.js';

/** Reversals and cancellations of disbursements and loans (maker–checker). */
@Module({
  controllers: [ReversalsController],
  providers: [
    { provide: REVERSAL_HANDLERS, useClass: ScriptReversalHandlers },
    ReversalChangeHandler,
  ],
})
export class ReversalsModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly reversals: ReversalChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.reversals);
  }
}
