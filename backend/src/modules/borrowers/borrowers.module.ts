import { Module } from '@nestjs/common';
import { BORROWER_HANDLERS } from './application/borrower-handlers.port.js';
import { ScriptBorrowerHandlers } from './infrastructure/script-borrower.handlers.js';
import {
  BorrowerAccountsController,
  BorrowersAdminController,
} from './presentation/borrowers.controller.js';

/**
 * Borrowers: bank accounts linked to a phone number (core banking lookups),
 * customer info and statement metrics for scoring, terms acceptance, the NPL
 * list for staff.
 */
@Module({
  controllers: [BorrowerAccountsController, BorrowersAdminController],
  providers: [{ provide: BORROWER_HANDLERS, useClass: ScriptBorrowerHandlers }],
})
export class BorrowersModule {}
