import { Injectable } from '@nestjs/common';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type {
  YagoutCheckout,
  YagoutCheckoutView,
  YagoutStatusChecker,
  YagoutWebhookDelivery,
  YagoutWebhookOutcome,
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

  handleReturn(transactionRef: string): Promise<{ path: string }> {
    return this.payments.handleReturn(transactionRef);
  }

  handleWebhook(delivery: YagoutWebhookDelivery): Promise<YagoutWebhookOutcome> {
    return this.payments.handleWebhook(delivery);
  }
}

/** The background check, logging under its own name. */
@Injectable()
export class ScriptYagoutStatusChecker implements YagoutStatusChecker {
  private readonly payments: ReturnType<typeof yagoutCheckoutPaymentsScript>;

  constructor(scripts: ScriptDepsFactory) {
    this.payments = yagoutCheckoutPaymentsScript(scripts.create('YagoutStatus'));
  }

  checkOnce(): Promise<{ asked: number; changed: Record<string, number> }> {
    return this.payments.checkOpenCheckouts();
  }
}
