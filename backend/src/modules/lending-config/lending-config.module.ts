import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { LENDING_CONFIG_STORE } from './application/lending-config.ports.js';
import { LendingConfigUseCases } from './application/lending-config.use-cases.js';
import { LendingConfigChangeHandler } from './infrastructure/lending-config.change-handler.js';
import { PrismaLendingConfigStore } from './infrastructure/prisma-lending-config.store.js';
import { LendingConfigController } from './presentation/lending-config.controller.js';

/**
 * Lending configuration: loan providers and products, loan cycles, terms,
 * delivery agreements, tax and the disbursement kill switch setting (the switch
 * itself, DISBURSEMENT_SWITCH, is in the shared kernel so every money-moving
 * module can read it).
 */
@Module({
  controllers: [LendingConfigController],
  providers: [
    { provide: LENDING_CONFIG_STORE, useClass: PrismaLendingConfigStore },
    LendingConfigUseCases,
    LendingConfigChangeHandler,
  ],
})
export class LendingConfigModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly changes: LendingConfigChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.changes);
  }
}
