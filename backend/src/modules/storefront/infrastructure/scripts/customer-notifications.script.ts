import type { PushTransition } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { webNotificationsScript } from './web-notifications.script.js';

/**
 * Order and payment updates to the customer, on the channel the order came
 * from: the Telegram bot chat, or an SMS for web shop orders. Each notifier
 * ignores orders of other channels and never throws.
 */
export function customerNotificationsScript(deps: ScriptDeps) {
  const { notifyTelegramOrderUpdate, notifyTelegramPaymentUpdate } =
    telegramNotificationsScript(deps);
  const { notifyWebOrderUpdate, notifyWebPaymentUpdate } = webNotificationsScript(deps);

  async function notifyOrderUpdate(orderId: string, event: 'CREATED' | 'STATUS_CHANGED') {
    await notifyTelegramOrderUpdate(orderId, event);
    await notifyWebOrderUpdate(orderId, event);
  }

  async function notifyPaymentUpdate(transition: PushTransition) {
    await notifyTelegramPaymentUpdate(transition);
    await notifyWebPaymentUpdate(transition);
  }

  return { notifyOrderUpdate, notifyPaymentUpdate };
}

export type CustomerNotificationsScript = ReturnType<typeof customerNotificationsScript>;
