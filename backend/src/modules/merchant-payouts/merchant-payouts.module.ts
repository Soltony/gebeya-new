import { Module } from '@nestjs/common';
import { WORKBOOK_WRITER } from '#modules/discount-settlements/application/settlement.ports.js';
import { ExcelJsWorkbookWriter } from '#modules/discount-settlements/infrastructure/exceljs-workbook.writer.js';
import { YagoutCheckoutModule } from '#modules/yagout-checkout/yagout-checkout.module.js';
import { PAYOUT_STORE } from './application/payout.ports.js';
import { PayoutExports } from './application/payout-exports.service.js';
import { PayoutService } from './application/payout.service.js';
import { PrismaPayoutStore } from './infrastructure/prisma-payout.store.js';
import { MerchantPayoutsController } from './presentation/merchant-payouts.controller.js';

/**
 * Merchant payouts: customers' YagoutPay payments land in NIB's own YagoutPay
 * wallet, so NIB pays the merchants for them. The report of those payments, what
 * is due to each merchant once its orders are delivered, and the payouts that pay
 * it: prepared, approved by a second person, transferred by the business team,
 * recorded with the bank's transfer reference.
 */
@Module({
  imports: [YagoutCheckoutModule],
  controllers: [MerchantPayoutsController],
  providers: [
    { provide: PAYOUT_STORE, useClass: PrismaPayoutStore },
    { provide: WORKBOOK_WRITER, useClass: ExcelJsWorkbookWriter },
    PayoutService,
    PayoutExports,
  ],
})
export class MerchantPayoutsModule {}
