import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { SCORING_STORE } from './application/scoring.ports.js';
import { ScoringUseCases } from './application/scoring.use-cases.js';
import { PrismaScoringStore } from './infrastructure/prisma-scoring.store.js';
import { ScoringChangeHandler } from './infrastructure/scoring.change-handler.js';
import { ScoringController } from './presentation/scoring.controller.js';

/** Credit score engine: scoring rules and history, data provisioning types and uploads. */
@Module({
  controllers: [ScoringController],
  providers: [
    { provide: SCORING_STORE, useClass: PrismaScoringStore },
    ScoringUseCases,
    ScoringChangeHandler,
  ],
})
export class ScoringModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly changes: ScoringChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.changes);
  }
}
