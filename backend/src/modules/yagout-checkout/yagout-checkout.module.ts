import { Module } from '@nestjs/common';
import { YAGOUT_CHECKOUT } from './application/yagout-checkout.ports.js';
import { ScriptYagoutCheckout } from './infrastructure/script-yagout-checkout.js';
import { YagoutCheckoutController } from './presentation/yagout-checkout.controller.js';

/** YagoutPay checkout: customers pay direct orders on YagoutPay's own page. */
@Module({
  controllers: [YagoutCheckoutController],
  providers: [{ provide: YAGOUT_CHECKOUT, useClass: ScriptYagoutCheckout }],
})
export class YagoutCheckoutModule {}
