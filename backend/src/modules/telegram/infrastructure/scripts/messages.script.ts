/* Moved from gebeya/src/lib/telegram/messages.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import type { ReplyMarkup } from '#modules/telegram/infrastructure/scripts/bot-api.script.js';
import { telegramBotApiScript } from '#modules/telegram/infrastructure/scripts/bot-api.script.js';
import { telegramConfigScript } from '#modules/telegram/infrastructure/scripts/config.script.js';
import { formatEtb, orderRef, orderStatusCopy } from '#modules/marketplace/domain/order-status.js';
import { YAGOUT_CHECKOUT_METHOD } from '#modules/yagout-checkout/domain/checkout.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Text and keyboards the bot sends. Kept together so wording stays consistent
 * between command replies and order notifications.
 */

export const BRAND_NAME = 'Gebeya';

export const shareContactKeyboard: ReplyMarkup = {
  keyboard: [[{ text: '📱 Share my phone number', request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
  input_field_placeholder: 'Tap the button below',
};

export const askForPhoneText =
  'To place orders, please share your phone number. Merchants use it to arrange delivery, ' +
  'and it links your orders to you.';

export const phoneMismatchText = 'Please share <b>your own</b> number using the button below.';

export const unsupportedPhoneText = `${BRAND_NAME} currently supports Ethiopian mobile numbers (+251 9… or +251 7…) only.`;

/**
 * What /earn shows: the customer's points and referral code, as the Earn
 * screen reads them (CustomerEarnService.overview).
 */
export interface EarnOverview {
  points: {
    availablePoints: number;
    pendingPoints: number;
    reservedPoints: number;
    availableValueCents: number;
    rateText: string;
    redemptionEnabled: boolean;
    minRedemptionPoints: number;
  };
  referral: {
    open: boolean;
    affiliate: { code: string; status: string } | null;
    registration: { eligible: boolean; reasons: string[] } | null;
  };
}

/** The customer's points and referral code, for the bot's /earn. */
export interface BotEarn {
  overview(customerId: string): Promise<EarnOverview>;
}

/** Bot message texts and keyboards. */
export function telegramMessagesScript(deps: ScriptDeps) {
  const { escapeHtml } = telegramBotApiScript(deps);
  const { getMiniAppUrl, getSupportText } = telegramConfigScript(deps);
  /** Mini App URL for a path inside /tg, e.g. "/orders/abc". */
  function miniAppUrl(path = ''): string {
    return `${getMiniAppUrl()}${path}`;
  }

  function openAppKeyboard(text = `🛍 Open ${BRAND_NAME}`, path = ''): ReplyMarkup {
    return { inline_keyboard: [[{ text, web_app: { url: miniAppUrl(path) } }]] };
  }

  function welcomeText(firstName?: string): string {
    const greeting = firstName ? `Hi ${escapeHtml(firstName)}! ` : '';
    return (
      `${greeting}Welcome to <b>${BRAND_NAME}</b> 🛍\n\n` +
      'Browse products from verified merchants and order them right here in Telegram. ' +
      "You'll get a message here whenever your order status changes."
    );
  }

  function phoneLinkedText(maskedPhone: string): string {
    return `✅ Your number <b>${escapeHtml(maskedPhone)}</b> is linked. You can now place orders — open the shop from the menu button.`;
  }

  function helpText(): string {
    const support = getSupportText();
    return (
      `<b>${BRAND_NAME} bot</b>\n\n` +
      '/shop — browse products\n' +
      '/orders — your recent orders\n' +
      '/earn — your points and referral code\n' +
      '/phone — link your phone number\n' +
      '/help — this message' +
      (support ? `\n\n${escapeHtml(support)}` : '')
    );
  }

  type OrderSummary = {
    id: string;
    status: string;
    totalAmount: number;
    merchant: { name: string } | null;
    orderItems: Array<{ quantity: number; item: { name: string } }>;
  };

  function describeItems(order: OrderSummary): string {
    const shown = order.orderItems
      .slice(0, 3)
      .map((i) => `${i.quantity} × ${escapeHtml(i.item.name)}`);
    const extra = order.orderItems.length - shown.length;
    return shown.join('\n') + (extra > 0 ? `\n+${extra} more` : '');
  }

  function orderNotificationText(
    order: OrderSummary & { cancelReason?: string | null },
    event: 'CREATED' | 'STATUS_CHANGED',
  ): string {
    const copy = orderStatusCopy(order.status);
    const heading =
      event === 'CREATED'
        ? '🛍 <b>Order received</b>'
        : `${copy.emoji} <b>Order ${escapeHtml(copy.label.toLowerCase())}</b>`;
    const lines = [
      heading,
      `${orderRef(order.id)} · ${escapeHtml(order.merchant?.name ?? '')}`,
      '',
      describeItems(order),
      `Total: <b>${formatEtb(order.totalAmount)}</b>`,
      '',
      copy.description,
    ];
    if (order.status === 'CANCELLED' && order.cancelReason)
      lines.push(`Reason: ${escapeHtml(order.cancelReason)}`);
    return lines.join('\n');
  }

  type PaymentNotice = {
    to: 'COMPLETED' | 'FAILED' | 'PROCESSING';
    amount: number;
    statusDesc: string | null;
    cbsReference: string | null;
    orderDelivered: boolean;
    /** USSD_PUSH (NIB) or YAGOUT_CHECKOUT (paid on YagoutPay's page). */
    method?: string;
  };

  function paymentNotificationText(order: OrderSummary, payment: PaymentNotice): string {
    const heading = `${orderRef(order.id)} · ${escapeHtml(order.merchant?.name ?? '')}`;
    const viaYagout = payment.method === YAGOUT_CHECKOUT_METHOD;
    switch (payment.to) {
      case 'COMPLETED':
        return [
          '✅ <b>Payment received</b>',
          heading,
          '',
          `Paid: <b>${formatEtb(payment.amount)}</b>`,
          ...(payment.cbsReference
            ? [
                `${viaYagout ? 'Payment' : 'Bank'} reference: <code>${escapeHtml(payment.cbsReference)}</code>`,
              ]
            : []),
          '',
          payment.orderDelivered
            ? 'Your order is now marked as delivered. Thank you!'
            : 'Thank you!',
        ].join('\n');
      case 'FAILED':
        return [
          '❌ <b>Payment not completed</b>',
          heading,
          '',
          escapeHtml(payment.statusDesc || 'The payment was not approved.'),
          '',
          'Open the order to try again.',
        ].join('\n');
      case 'PROCESSING':
        return [
          '🕒 <b>Confirming your payment</b>',
          heading,
          '',
          viaYagout
            ? "We're confirming your payment. Please don't pay again — we'll update the order once it's confirmed."
            : "The bank is confirming your payment. Please don't pay again — we'll update the order once it's confirmed.",
        ].join('\n');
    }
  }

  function recentOrdersText(orders: OrderSummary[]): string {
    if (orders.length === 0) return "You haven't placed any orders yet.";
    const rows = orders.map((o) => {
      const copy = orderStatusCopy(o.status);
      return `${copy.emoji} ${orderRef(o.id)} · ${escapeHtml(o.merchant?.name ?? '')} · ${formatEtb(o.totalAmount)} — ${escapeHtml(copy.label)}`;
    });
    return `<b>Your recent orders</b>\n\n${rows.join('\n')}`;
  }

  /** /earn: the customer's points and referral code (the Earn tab has the rest). */
  function earnText({ points, referral }: EarnOverview): string {
    const count = (n: number) => new Intl.NumberFormat('en-US').format(Math.max(0, n));
    const lines = [
      '🎁 <b>Your points and referral code</b>',
      '',
      `Points: <b>${count(points.availablePoints)}</b> (worth ${formatEtb(points.availableValueCents / 100)} · ${escapeHtml(points.rateText)})`,
    ];
    if (points.pendingPoints > 0 || points.reservedPoints > 0) {
      lines.push(
        `Pending: ${count(points.pendingPoints)} · Held for open orders: ${count(points.reservedPoints)}`,
      );
    }
    lines.push(
      points.redemptionEnabled
        ? `Use them at checkout for a discount (at least ${count(points.minRedemptionPoints)} points).`
        : 'Paying with points at checkout will open soon.',
      '',
    );
    const affiliate = referral.affiliate;
    if (affiliate) {
      lines.push(`Your referral code: <code>${escapeHtml(affiliate.code)}</code>`);
      lines.push(
        affiliate.status === 'ACTIVE'
          ? 'Friends enter it when they order. Once their order is delivered and paid, you earn points.'
          : 'Your code is paused, so it can’t be used on orders right now. Points you already have stay yours.',
      );
    } else if (referral.open && referral.registration?.eligible) {
      lines.push(
        'Get your referral code in the app, share it, and earn points when friends order.',
      );
    } else {
      const reasons = referral.registration?.reasons.length
        ? referral.registration.reasons
        : ['Invites are not open right now. Please check again later.'];
      lines.push(...reasons.map((reason) => `• ${escapeHtml(reason)}`));
    }
    return lines.join('\n');
  }

  return {
    miniAppUrl,
    openAppKeyboard,
    welcomeText,
    phoneLinkedText,
    helpText,
    orderNotificationText,
    paymentNotificationText,
    recentOrdersText,
    earnText,
  };
}

export type TelegramMessagesScript = ReturnType<typeof telegramMessagesScript>;
