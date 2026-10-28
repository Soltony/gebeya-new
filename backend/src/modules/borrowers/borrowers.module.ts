import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { BORROWER_HANDLERS } from './application/borrower-handlers.port.js';
import { ScriptBorrowerHandlers } from './infrastructure/script-borrower.handlers.js';
import { StatementParameterChangeHandler } from './infrastructure/statement-parameter.change-handler.js';
import {
  BorrowerAccountsController,
  BorrowersAdminController,
  CustomerDataAdminController,
} from './presentation/borrowers.controller.js';

/**
 * Borrowers: bank accounts linked to a phone number (core banking lookups),
 * customer info and statement figures for scoring (fetched in the background,
 * with the Scoring Engine's data-fetch settings and statement parameters),
 * terms acceptance, the NPL list for staff.
 */
@Module({
  controllers: [BorrowerAccountsController, BorrowersAdminController, CustomerDataAdminController],
  providers: [
    { provide: BORROWER_HANDLERS, useClass: ScriptBorrowerHandlers },
    StatementParameterChangeHandler,
  ],
})
export class BorrowersModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly statementParameters: StatementParameterChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.statementParameters);
  }
}
