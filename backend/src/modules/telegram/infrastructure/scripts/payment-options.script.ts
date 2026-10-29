import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { nibPushConfigScript } from '#modules/nib-push/infrastructure/scripts/config.script.js';
import {
  NIB_PAYMENT_OPTION,
  walletPaymentOption,
  type PaymentOption,
} from '#modules/telegram/domain/payment-summary.js';
import { yagoutPushConfigScript } from '#modules/yagout-push/infrastructure/scripts/config.script.js';

/**
 * The ways customers can pay direct orders online, as configured: the NIB
 * USSD push (NIB_PUSH_*) first, then the YagoutPay wallets (YAGOUTPAY_*).
 */
export function paymentOptionsScript(deps: ScriptDeps) {
  const { isNibPushEnabled } = nibPushConfigScript(deps);
  const { enabledWallets } = yagoutPushConfigScript(deps);

  function availablePaymentOptions(): PaymentOption[] {
    return [
      ...(isNibPushEnabled() ? [NIB_PAYMENT_OPTION] : []),
      ...enabledWallets().map(walletPaymentOption),
    ];
  }

  return { availablePaymentOptions };
}

export type PaymentOptionsScript = ReturnType<typeof paymentOptionsScript>;
