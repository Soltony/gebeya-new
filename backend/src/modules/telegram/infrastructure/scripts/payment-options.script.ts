import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { nibPushConfigScript } from '#modules/nib-push/infrastructure/scripts/config.script.js';
import {
  NIB_PAYMENT_OPTION,
  YAGOUT_PAYMENT_OPTION,
  type PaymentOption,
} from '#modules/telegram/domain/payment-summary.js';
import { YAGOUT_SANDBOX_LABEL } from '#modules/yagout-checkout/domain/checkout.js';
import { yagoutCheckoutConfigScript } from '#modules/yagout-checkout/infrastructure/scripts/config.script.js';

/**
 * The ways customers can pay direct orders online, as configured: the NIB
 * USSD push (NIB_PUSH_*) first, then YagoutPay's own page (YAGOUTPAY_*). Its
 * sandbox is named as a test: nothing paid there is real.
 */
export function paymentOptionsScript(deps: ScriptDeps) {
  const { isNibPushEnabled } = nibPushConfigScript(deps);
  const { yagoutCheckoutMode } = yagoutCheckoutConfigScript(deps);

  function yagoutOption(): PaymentOption | null {
    const mode = yagoutCheckoutMode();
    if (mode === 'SANDBOX') return { ...YAGOUT_PAYMENT_OPTION, label: YAGOUT_SANDBOX_LABEL };
    return mode ? YAGOUT_PAYMENT_OPTION : null;
  }

  function availablePaymentOptions(): PaymentOption[] {
    const yagout = yagoutOption();
    return [...(isNibPushEnabled() ? [NIB_PAYMENT_OPTION] : []), ...(yagout ? [yagout] : [])];
  }

  return { availablePaymentOptions };
}

export type PaymentOptionsScript = ReturnType<typeof paymentOptionsScript>;
