import { Injectable } from '@nestjs/common';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type {
  YagoutCheckout,
  YagoutCheckoutView,
  YagoutClientDetails,
  YagoutReturnFields,
} from '../application/yagout-checkout.ports.js';
import { yagoutCheckoutPaymentsScript } from './scripts/checkout-payments.script.js';

/** The YagoutPay checkout script, bound to this backend. */
@Injectable()
export class ScriptYagoutCheckout implements YagoutCheckout {
  private readonly payments: ReturnType<typeof yagoutCheckoutPaymentsScript>;

  constructor(scripts: ScriptDepsFactory) {
    this.payments = yagoutCheckoutPaymentsScript(scripts.create('YagoutCheckout'));
  }

  view(transactionRef: string): Promise<YagoutCheckoutView | null> {
    return this.payments.checkoutView(transactionRef);
  }

  handleReturn(fields: YagoutReturnFields, client: YagoutClientDetails): Promise<{ path: string }> {
    return this.payments.handleReturn(fields, client);
  }
}
