import { formatEtb, orderRef } from '#modules/marketplace/domain/order-status.js';
import type { PushTransition } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { BRAND_NAME } from '#modules/telegram/infrastructure/scripts/messages.script.js';
import { WEB_CHANNEL } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { YAGOUT_CHECKOUT_METHOD } from '#modules/yagout-checkout/domain/checkout.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const orderSelect = {
  id: true,
  status: true,
  channel: true,
  borrowerId: true,
  totalAmount: true,
  cancelReason: true,
  cancelledBy: true,
  merchant: { select: { name: true } },
} as const;

type OrderSummary = {
  id: string;
  status: string;
  totalAmount: number;
  cancelReason: string | null;
  cancelledBy: string | null;
  merchant: { name: string } | null;
};

/**
 * Order updates for web shop customers, by SMS to the verified phone (Telegram
 * customers hear about theirs in the bot chat). Best effort: failures are
 * logged, never thrown, so an SMS outage never fails the order operation.
 */
export function webNotificationsScript(deps: ScriptDeps) {
  const { prisma, console, sendSms, env } = deps;

  function orderUrl(orderId: string): string {
    const base = (env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');
    return base ? `${base}/store/orders/${orderId}` : '';
  }

  function orderText(order: OrderSummary, event: 'CREATED' | 'STATUS_CHANGED'): string | null {
    const ref = orderRef(order.id);
    const merchant = order.merchant?.name ?? 'the merchant';
    const link = orderUrl(order.id);
    const track = link ? ` Track it: ${link}` : '';
    if (event === 'CREATED') {
      return order.status === 'PENDING_MERCHANT_CONFIRMATION'
        ? `${BRAND_NAME}: order ${ref} (${formatEtb(order.totalAmount)}) is placed. ${merchant} will confirm it shortly. Nothing is charged until delivery.${track}`
        : `${BRAND_NAME}: order ${ref} (${formatEtb(order.totalAmount)}) is placed with ${merchant}. You pay when it arrives.${track}`;
    }
    switch (order.status) {
      case 'ON_DELIVERY':
        return `${BRAND_NAME}: ${merchant} confirmed order ${ref}. It's on the way — pay ${formatEtb(order.totalAmount)} when it arrives.${track}`;
      case 'DELIVERED':
        return `${BRAND_NAME}: order ${ref} is delivered. Thank you for shopping with ${merchant}!`;
      case 'CANCELLED':
        // The customer cancelled it themselves on the site; no need to tell them.
        if (order.cancelledBy === 'BORROWER') return null;
        return `${BRAND_NAME}: ${merchant} cancelled order ${ref}${order.cancelReason ? ` — ${order.cancelReason}` : ''}. Nothing was charged.`;
      default:
        return null;
    }
  }

  async function send(order: { id: string; borrowerId: string }, text: string, event: string) {
    const result = await sendSms(order.borrowerId, text, { orderId: order.id, event });
    if (!result.ok) {
      console.error('[web-shop] SMS notification failed', {
        orderId: order.id,
        event,
        error: result.error ?? result.status,
      });
    }
  }

  async function notifyWebOrderUpdate(orderId: string, event: 'CREATED' | 'STATUS_CHANGED') {
    try {
      const order = await prisma.order.findUnique({ where: { id: orderId }, select: orderSelect });
      if (order?.channel !== WEB_CHANNEL) return;
      const text = orderText(order, event);
      if (text) await send(order, text, event);
    } catch (error) {
      console.error('[web-shop] order notification failed', {
        orderId,
        event,
        error: String(error),
      });
    }
  }

  /** Confirms a completed payment, NIB or YagoutPay (failures are shown on the order page). */
  async function notifyWebPaymentUpdate(transition: PushTransition) {
    if (transition.to !== 'COMPLETED' || transition.needsRefund) return;
    try {
      const order = await prisma.order.findUnique({
        where: { id: transition.orderId },
        select: orderSelect,
      });
      if (order?.channel !== WEB_CHANNEL) return;
      const kind = transition.method === YAGOUT_CHECKOUT_METHOD ? 'Payment' : 'Bank';
      const reference = transition.cbsReference
        ? ` ${kind} reference ${transition.cbsReference}.`
        : '';
      await send(
        order,
        `${BRAND_NAME}: we received your payment of ${formatEtb(transition.amount)} for order ${orderRef(order.id)}.${reference}`,
        'PAYMENT_COMPLETED',
      );
    } catch (error) {
      console.error('[web-shop] payment notification failed', {
        orderId: transition.orderId,
        error: String(error),
      });
    }
  }

  return { notifyWebOrderUpdate, notifyWebPaymentUpdate };
}

export type WebNotificationsScript = ReturnType<typeof webNotificationsScript>;
