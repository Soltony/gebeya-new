/* Moved from gebeya/src/lib/telegram/payments.ts; YagoutPay checkout added beside the NIB push. */
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import { NibPushConfigError } from '#modules/nib-push/infrastructure/scripts/config.script.js';
import {
  NibPushHttpError,
  NibPushNetworkError,
} from '#modules/nib-push/infrastructure/scripts/client.script.js';
import { NibPushCryptoError } from '#modules/nib-push/infrastructure/crypto.js';
import type { PushTransition } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import {
  OPEN_PUSH_STATUSES,
  PUSH_METHOD,
  PUSH_STATUS_CHECK_SELECT,
  PushStatus,
} from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { pushPaymentsScript } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { BRAND_NAME } from '#modules/telegram/infrastructure/scripts/messages.script.js';
import {
  TELEGRAM_CHANNEL,
  WEB_CHANNEL,
  type ChannelCustomer,
  TelegramOrderError,
} from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { paymentOptionsScript } from '#modules/telegram/infrastructure/scripts/payment-options.script.js';
import {
  isCheckoutInFlight,
  NIB_PAYMENT_OPTION,
  PAYMENT_RESEND_AFTER_SECONDS,
  type PaymentOption,
} from '#modules/telegram/domain/payment-summary.js';
import { maskPhone } from '#modules/telegram/domain/phone.js';
import { YAGOUT_CHECKOUT_METHOD, YAGOUT_LABEL } from '#modules/yagout-checkout/domain/checkout.js';
import { YagoutRequestError } from '#modules/yagout-checkout/domain/yagout-session.js';
import { yagoutCheckoutPaymentsScript } from '#modules/yagout-checkout/infrastructure/scripts/checkout-payments.script.js';
import { YagoutCheckoutConfigError } from '#modules/yagout-checkout/infrastructure/scripts/config.script.js';
import {
  YagoutApiError,
  YagoutNetworkError,
} from '#modules/yagout-checkout/infrastructure/scripts/yagout-client.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Paying for Telegram orders with a NIB USSD push or on YagoutPay's own page
 * (telebirr, CBE, ...). As with direct payments in the super app, the
 * customer pays when the order arrives (ON_DELIVERY) and the confirmed
 * payment marks the order DELIVERED. The prompt goes to the phone linked to
 * the Telegram account, which Telegram itself verified (web shop orders: the
 * phone verified by a one-time code). An NIB payment goes straight to the
 * merchant's NIB account (guide §10.3, dynamic routing); a YagoutPay payment to
 * our YagoutPay merchant account.
 */

/** Where the customer pays, in the messages they see. */
const PAYING_WHERE: Record<string, string> = {
  [TELEGRAM_CHANNEL]: 'in Telegram',
  [WEB_CHANNEL]: 'online',
};

/** YagoutPay's refusals that are about this customer or order: another way of paying may work. */
const YAGOUT_ORDER_REFUSALS = ['validation_error', 'customer_phone_required', 'invalid_mobile'];

const inFlight = new Set<string>();

export type PayChoice = {
  /** A PaymentOption id: "nib" (the default) or "yagout". */
  method?: string | null;
};

/** Paying Telegram (default) or web shop orders with a NIB USSD push or on YagoutPay's page. */
export function telegramPaymentsScript(deps: ScriptDeps, channel: string = TELEGRAM_CHANNEL) {
  const { prisma, console } = deps;
  const where = PAYING_WHERE[channel] ?? 'online';
  const UNAVAILABLE = `Paying ${where} is not available right now. Please try again later.`;
  const MERCHANT_NOT_SET_UP = `This merchant can't take payments ${where} yet. Please arrange payment with the merchant.`;
  const { availablePaymentOptions } = paymentOptionsScript(deps);
  const { refreshPushStatus, startPushPayment } = pushPaymentsScript(deps);
  const { refreshOrderCheckouts, startCheckout } = yagoutCheckoutPaymentsScript(deps);
  // Stops a double-tapped Pay button from sending two prompts. Per process, like
  // the rate limiter; the resend window below covers requests that get past it.

  /** The option the customer chose; NIB when they named none (clients from before the choice). */
  function chooseOption(method: string | null | undefined): PaymentOption {
    const options = availablePaymentOptions();
    if (options.length === 0) throw new TelegramOrderError(503, UNAVAILABLE);
    const wanted = method?.trim().toLowerCase() || NIB_PAYMENT_OPTION.id;
    const option = options.find((o) => o.id === wanted);
    if (option) return option;
    throw new TelegramOrderError(
      400,
      method
        ? 'This way of paying is not available. Please choose another one.'
        : 'Please choose how you want to pay.',
    );
  }

  /**
   * Starts paying for the order by the chosen method: a prompt to the customer's
   * phone, or an attempt they pay on YagoutPay's page (the order's
   * payment.checkoutUrl takes them there). Call refreshTelegramOrderPayment
   * first, so a resend never charges twice for a prompt that was approved while
   * its result was late.
   */
  async function payTelegramOrder(
    customer: ChannelCustomer,
    orderId: string,
    request: { ipAddress?: string; userAgent?: string },
    choice: PayChoice = {},
  ): Promise<void> {
    const option = chooseOption(choice.method);
    if (inFlight.has(orderId))
      throw new TelegramOrderError(409, 'Your payment prompt is already being sent.');
    inFlight.add(orderId);

    try {
      const order = await prisma.order.findFirst({
        where: { id: orderId, borrowerId: customer.borrowerId, channel },
        select: {
          id: true,
          status: true,
          paymentType: true,
          totalAmount: true,
          merchantId: true,
          merchant: { select: { name: true, accountNumber: true } },
        },
      });
      if (!order) throw new TelegramOrderError(404, 'Order not found.');

      const attempts = await prisma.directPendingPayment.findMany({
        where: { orderId },
        select: { status: true, createdAt: true, method: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      if (attempts.some((a) => a.status === PushStatus.COMPLETED))
        throw new TelegramOrderError(409, 'This order is already paid.');
      const processing = attempts.find((a) => a.status === PushStatus.PROCESSING);
      if (processing) {
        throw new TelegramOrderError(
          409,
          processing.method === YAGOUT_CHECKOUT_METHOD
            ? "Your last payment is still being confirmed. Please don't pay again."
            : "The bank is still confirming your last payment. Please don't pay again.",
        );
      }

      if (order.paymentType !== 'DIRECT')
        throw new TelegramOrderError(400, `This order is not paid ${where}.`);
      if (order.status === 'PENDING_MERCHANT_CONFIRMATION') {
        throw new TelegramOrderError(409, 'You can pay once the merchant confirms your order.');
      }
      if (order.status === 'CANCELLED')
        throw new TelegramOrderError(409, 'This order was cancelled.');
      if (order.status !== 'ON_DELIVERY')
        throw new TelegramOrderError(409, 'This order is already delivered.');

      // Until YagoutPay says the payment is over, they may still pay on its page.
      if (attempts.some((a) => isCheckoutInFlight(a))) {
        throw new TelegramOrderError(
          409,
          `Your ${YAGOUT_LABEL} payment is still open. Finish it on ${YAGOUT_LABEL}'s page, or wait until it ends before paying again.`,
        );
      }

      const latest = attempts[0];
      if (latest && OPEN_PUSH_STATUSES.includes(latest.status)) {
        const waitSeconds = Math.ceil(
          PAYMENT_RESEND_AFTER_SECONDS - (Date.now() - latest.createdAt.getTime()) / 1000,
        );
        if (waitSeconds > 0) {
          throw new TelegramOrderError(
            409,
            `A payment prompt was just sent to your phone. If it didn't arrive, you can resend it in ${waitSeconds} seconds.`,
          );
        }
      }

      const creditAccount = order.merchant?.accountNumber?.trim();
      if (!creditAccount) {
        console.error('[telegram-pay] merchant has no account number to credit', {
          orderId,
          merchantId: order.merchantId,
        });
        throw new TelegramOrderError(409, MERCHANT_NOT_SET_UP);
      }

      if (option.kind === 'YAGOUT_CHECKOUT') {
        await payOnYagout(customer, order, request);
        return;
      }

      let result;
      try {
        result = await startPushPayment({
          orderId: order.id,
          borrowerId: customer.borrowerId,
          merchantId: order.merchantId,
          amount: order.totalAmount,
          customerPhone: customer.borrowerId,
          creditAccount,
          merchantName: order.merchant?.name || BRAND_NAME,
          description: `Order ${orderRef(order.id)}`,
          request,
        });
      } catch (error) {
        if (error instanceof NibPushConfigError) {
          console.error('[telegram-pay] NIB push is misconfigured:', error.message);
          throw new TelegramOrderError(503, UNAVAILABLE);
        }
        if (
          error instanceof NibPushNetworkError ||
          error instanceof NibPushHttpError ||
          error instanceof NibPushCryptoError
        ) {
          console.error('[telegram-pay] could not start the push', {
            orderId,
            error: error.message,
          });
          throw new TelegramOrderError(
            502,
            "We couldn't reach the bank. Please try again in a moment.",
          );
        }
        throw error;
      }

      if (result.status === 'FAILED') {
        if (/user not found/i.test(result.message)) {
          throw new TelegramOrderError(
            422,
            `Your number ${maskPhone(customer.borrowerId)} isn't registered with NIB International Bank, so it can't receive a payment prompt. Please arrange payment with the merchant.`,
          );
        }
        throw new TelegramOrderError(
          502,
          `The bank couldn't send the payment prompt: ${result.message}`,
        );
      }
    } finally {
      inFlight.delete(orderId);
    }
  }

  /**
   * Opens a payment for the customer to make on YagoutPay's page. How it ends is
   * known long after this returns; the order's payment shows it.
   */
  async function payOnYagout(
    customer: ChannelCustomer,
    order: { id: string; totalAmount: number; merchantId: string },
    request: { ipAddress?: string; userAgent?: string },
  ): Promise<void> {
    try {
      await startCheckout({
        orderId: order.id,
        borrowerId: customer.borrowerId,
        merchantId: order.merchantId,
        amount: order.totalAmount,
        customerPhone: customer.borrowerId,
        request,
      });
    } catch (error) {
      if (error instanceof YagoutCheckoutConfigError) {
        console.error('[telegram-pay] YagoutPay is misconfigured:', error.message);
        throw new TelegramOrderError(503, UNAVAILABLE);
      }
      const isOurs =
        error instanceof YagoutRequestError ||
        error instanceof YagoutNetworkError ||
        error instanceof YagoutApiError;
      if (!isOurs) throw error;

      console.error('[telegram-pay] could not start the YagoutPay payment', {
        orderId: order.id,
        error: error.message,
      });
      const refused =
        error instanceof YagoutRequestError ||
        (error instanceof YagoutApiError && YAGOUT_ORDER_REFUSALS.includes(error.code ?? ''));
      if (refused) {
        throw new TelegramOrderError(
          422,
          `We couldn't start a ${YAGOUT_LABEL} payment for this order with ${maskPhone(customer.borrowerId)}. Please choose another way to pay.`,
        );
      }
      throw new TelegramOrderError(
        502,
        `We couldn't reach ${YAGOUT_LABEL}. Please try again in a moment.`,
      );
    }
  }

  /**
   * Asks the bank about the order's unfinished USSD push attempts (at most once
   * every 10 seconds each), and YagoutPay about its checkouts. Called while the
   * customer waits for a result and before another payment starts. Returns what
   * changed, for notifications.
   */
  async function refreshTelegramOrderPayment(
    borrowerId: string,
    orderId: string,
  ): Promise<PushTransition[]> {
    const transitions = await refreshOrderCheckouts({ orderId, borrowerId });

    const attempts = await prisma.directPendingPayment.findMany({
      where: {
        orderId,
        borrowerId,
        method: PUSH_METHOD,
        status: { in: [...OPEN_PUSH_STATUSES, PushStatus.PROCESSING] },
        order: { channel },
      },
      select: PUSH_STATUS_CHECK_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    for (const attempt of attempts) {
      const transition = await refreshPushStatus(attempt);
      if (transition) transitions.push(transition);
    }
    return transitions;
  }

  return { payTelegramOrder, refreshTelegramOrderPayment };
}

export type TelegramPaymentsScript = ReturnType<typeof telegramPaymentsScript>;
