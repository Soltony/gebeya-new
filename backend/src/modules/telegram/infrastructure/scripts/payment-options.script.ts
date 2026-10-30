import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { nibPushConfigScript } from '#modules/nib-push/infrastructure/scripts/config.script.js';
import {
  NIB_PAYMENT_OPTION,
  YAGOUT_PAYMENT_OPTION,
  type PaymentOption,
} from '#modules/telegram/domain/payment-summary.js';
import { yagoutCheckoutConfigScript } from '#modules/yagout-checkout/infrastructure/scripts/config.script.js';

/**
 * The ways customers can pay direct orders online, as configured: the NIB
 * USSD push (NIB_PUSH_*) first, then YagoutPay's own page (YAGOUTPAY_*).
 */
export function paymentOptionsScript(deps: ScriptDeps) {
  const { isNibPushEnabled } = nibPushConfigScript(deps);
  const { isYagoutCheckoutAvailable } = yagoutCheckoutConfigScript(deps);

  function availablePaymentOptions(): PaymentOption[] {
    return [
      ...(isNibPushEnabled() ? [NIB_PAYMENT_OPTION] : []),
      ...(isYagoutCheckoutAvailable() ? [YAGOUT_PAYMENT_OPTION] : []),
    ];
  }

  return { availablePaymentOptions };
}

export type PaymentOptionsScript = ReturnType<typeof paymentOptionsScript>;
