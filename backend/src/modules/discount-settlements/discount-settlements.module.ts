import { Module } from '@nestjs/common';
import { SETTLEMENT_STORE, WORKBOOK_WRITER } from './application/settlement.ports.js';
import { SettlementExports } from './application/settlement-exports.service.js';
import { SettlementService } from './application/settlement.service.js';
import { ExcelJsWorkbookWriter } from './infrastructure/exceljs-workbook.writer.js';
import { PrismaSettlementStore } from './infrastructure/prisma-settlement.store.js';
import { DiscountSettlementsController } from './presentation/discount-settlements.controller.js';

/**
 * Bank discount settlements: the report of every discount the bank funds
 * (OrderItemDiscount rows with scope BANK), what is due to each merchant once
 * its orders are delivered, and the settlements that pay it: prepared,
 * approved by a second person, paid by the business team, recorded with the
 * bank's transfer reference.
 */
@Module({
  controllers: [DiscountSettlementsController],
  providers: [
    { provide: SETTLEMENT_STORE, useClass: PrismaSettlementStore },
    { provide: WORKBOOK_WRITER, useClass: ExcelJsWorkbookWriter },
    SettlementService,
    SettlementExports,
  ],
})
export class DiscountSettlementsModule {}
