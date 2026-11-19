/* Moved from gebeya/src/lib/telegram/orders.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { z } from 'zod';
import type { Prisma } from '#generated/prisma/client.js';
import type { PricedOrder } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { OrderPricingError } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import {
  orderPricingScript,
  withPointsDiscount,
} from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { loyaltyPointsScript } from '#modules/marketplace/infrastructure/scripts/loyalty-points.script.js';
import { orderTransaction } from '#modules/marketplace/infrastructure/order-transaction.js';
import { pointsDeliveryScript } from '#modules/marketplace/infrastructure/scripts/points-delivery.script.js';
import {
  CheckoutPointsRefused,
  NO_CHECKOUT_POINTS,
  type CheckoutPoints,
  type CheckoutPointsPlan,
} from '#modules/marketplace/application/checkout-points.port.js';
import {
  CheckoutReferralRefused,
  NO_CHECKOUT_REFERRALS,
  type CheckoutReferrals,
} from '#modules/marketplace/application/checkout-referrals.port.js';
import {
  OutOfStockError,
  stockScript,
} from '#modules/marketplace/infrastructure/scripts/stock.script.js';
import { CUSTOMER_CANCELLABLE_STATUSES } from '#modules/marketplace/domain/order-status.js';
import {
  PAYMENT_CANCEL_BLOCK_MINUTES,
  summarizeTelegramPayment,
  type PaymentOption,
} from '#modules/telegram/domain/payment-summary.js';
import { paymentOptionsScript } from '#modules/telegram/infrastructure/scripts/payment-options.script.js';
import {
  CHECKOUT_IN_FLIGHT_SECONDS,
  YAGOUT_CHECKOUT_METHOD,
} from '#modules/yagout-checkout/domain/checkout.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Telegram marketplace orders. Pricing is the shared marketplace pricing used
 * by the super app; this module adds the Telegram channel rules:
 *
 * - Direct (non-credit) orders only, so only DIRECT_ONLY and BOTH items.
 * - One merchant per order, every option group answered, quantities bounded.
 * - Nothing is charged when the order is placed. The customer pays on
 *   delivery with a NIB USSD push or on YagoutPay's own page (./payments),
 *   which marks it DELIVERED.
 * - Except "Buy now" (payNow): an order that needs no merchant confirmation is
 *   paid as soon as it is placed. It is `prepaid`: its payment leaves it
 *   ON_DELIVERY, and the merchant marks it DELIVERED when it is handed over.
 */

export const TELEGRAM_CHANNEL = 'TELEGRAM';

/** Orders placed from the web shop (/store); same rules, the customer verified by a one-time code. */
export const WEB_CHANNEL = 'WEB';

/** The customer placing or managing an order; Telegram orders also name the Telegram account. */
export type ChannelCustomer = { borrowerId: string; telegramUserId?: string };

export const TELEGRAM_ORDERABLE_SELLING_OPTIONS = ['DIRECT_ONLY', 'BOTH'];

export const MAX_LINE_QUANTITY = 99;

const MAX_LINES = 20;

export const telegramCartSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().min(1).max(64),
        variantId: z.string().min(1).max(64).nullish(),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        optionSelections: z
          .array(z.object({ optionValueId: z.string().min(1).max(64) }))
          .max(50)
          .default([]),
      }),
    )
    .min(1)
    .max(MAX_LINES),
});

const customerOrderSelect = {
  id: true,
  borrowerId: true,
  status: true,
  paymentType: true,
  totalAmount: true,
  currency: true,
  cancelReason: true,
  cancelledBy: true,
  // Paid when ordered: a payment does not mean it was delivered.
  prepaid: true,
  createdAt: true,
  updatedAt: true,
  // accountNumber only decides whether the order can be paid; it is not sent to the Mini App.
  merchant: {
    select: {
      id: true,
      name: true,
      contactPersonName: true,
      contactPersonPhone: true,
      accountNumber: true,
    },
  },
  orderItems: {
    select: {
      id: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      // No imageUrl: it holds base64 photos, and order screens and bot replies show none.
      item: { select: { id: true, name: true, nameAm: true } },
      variant: { select: { name: true } },
      optionSelections: {
        select: { optionValue: { select: { label: true, group: { select: { name: true } } } } },
      },
      // Merchant, bank and loyalty points discounts (the order shows the points apart).
      discounts: { select: { name: true, scope: true, type: true, value: true, amount: true } },
    },
  },
  // Never the attempt's sharedSecret.
  directPendingPayments: {
    select: {
      transactionId: true,
      status: true,
      statusDesc: true,
      amount: true,
      createdAt: true,
      completedAt: true,
      method: true,
      ft: { select: { cbsReference: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
  },
} as const;

export type TelegramCart = z.infer<typeof telegramCartSchema>;

/** A referral code and loyalty points on a web shop or Telegram order (optional). */
export const channelCheckoutSchema = z.object({
  redeemPoints: z.number().int().min(1).max(1_000_000_000).nullish(),
  /** An app-made id per checkout, kept for retries (required with points). */
  requestId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .nullish(),
  referralCode: z.string().trim().min(1).max(40).nullish(),
  /** "Buy now": the customer pays right after placing it (the order is `prepaid`). */
  payNow: z.boolean().nullish(),
});
export type ChannelCheckoutOptions = z.infer<typeof channelCheckoutSchema>;

/** The cart and its optional code and points, as POST /orders takes them. */
export const channelOrderSchema = telegramCartSchema.extend(channelCheckoutSchema.shape);

/** Checkout steps of other modules: loyalty points (modules/points) and referral codes (modules/referrals). */
export interface ChannelCheckoutExtensions {
  points?: CheckoutPoints;
  referrals?: CheckoutReferrals;
}

/** Loyalty points used on an order, from its LOYALTY_POINTS discount rows (null when none). */
function loyaltyOf(order: {
  orderItems: Array<{ discounts?: Array<{ type: string; value: number; amount: number }> }>;
}): { points: number; amount: number } | null {
  let points = 0;
  let cents = 0;
  for (const line of order.orderItems)
    for (const d of line.discounts ?? [])
      if (d.type === 'LOYALTY_POINTS') {
        points += d.value;
        cents += Math.round(d.amount * 100);
      }
  return points > 0 ? { points, amount: cents / 100 } : null;
}

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';

export class TelegramOrderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type TelegramOrderQuote = Awaited<
  ReturnType<ReturnType<typeof telegramOrdersScript>['quoteTelegramOrder']>
>;

export type TelegramCustomerOrder = ReturnType<
  ReturnType<typeof telegramOrdersScript>['toCustomerOrder']
>;

/**
 * Direct orders of one customer channel: the Telegram Mini App (default) or
 * the web shop (WEB_CHANNEL). Customers only ever see their orders of that channel.
 */
export function telegramOrdersScript(
  deps: ScriptDeps,
  channel: string = TELEGRAM_CHANNEL,
  extensions: ChannelCheckoutExtensions = {},
) {
  const { prisma, createAuditLog, console } = deps;
  const points = extensions.points ?? NO_CHECKOUT_POINTS;
  const referrals = extensions.referrals ?? NO_CHECKOUT_REFERRALS;
  const { orderUsesPoints } = loyaltyPointsScript(deps);
  const pointsDelivery = pointsDeliveryScript(deps, points);
  const { priceOrderItems, toOrderItemsCreate } = orderPricingScript(deps);
  const { checkOrderStock, reserveOrderStock, releaseOrderStock, notifyLowStockLater } =
    stockScript(deps);
  const { availablePaymentOptions } = paymentOptionsScript(deps);
  function isTelegramOrderable(item: { sellingOption?: string | null }): boolean {
    return TELEGRAM_ORDERABLE_SELLING_OPTIONS.includes(item.sellingOption || 'BNPL_ONLY');
  }

  /**
   * Checks a priced cart against the Telegram channel rules. Pricing silently
   * ignores unknown variants and option values (the super app relies on that),
   * so the raw cart is checked here as well. Returns the order's merchant id.
   */
  function assertTelegramOrderRules(cart: TelegramCart, priced: PricedOrder): string {
    const merchantIds = new Set(priced.lines.map((line) => line.item.merchantId));
    if (merchantIds.size !== 1) {
      throw new TelegramOrderError(
        400,
        'Items from different merchants must be ordered separately.',
      );
    }

    cart.items.forEach((input, index) => {
      const { item } = priced.lines[index]!;

      if (item.merchant?.status !== 'ACTIVE') {
        throw new TelegramOrderError(400, `${item.name} is not available right now.`);
      }
      if (!isTelegramOrderable(item)) {
        throw new TelegramOrderError(
          400,
          `${item.name} is only available with pay-later in the Nib app.`,
        );
      }

      if (
        input.variantId &&
        !item.variants.some((v) => v.id === input.variantId && v.status === 'ACTIVE')
      ) {
        throw new TelegramOrderError(
          400,
          `The selected version of ${item.name} is no longer available.`,
        );
      }

      const activeGroups = item.optionGroups.filter((g) => g.status === 'ACTIVE');
      const answered = new Set<string>();
      for (const { optionValueId } of input.optionSelections) {
        const group = activeGroups.find((g) =>
          g.values.some((v) => v.id === optionValueId && v.status === 'ACTIVE'),
        );
        if (!group) {
          throw new TelegramOrderError(
            400,
            `An option selected for ${item.name} is no longer available.`,
          );
        }
        if (answered.has(group.id)) {
          throw new TelegramOrderError(400, `Choose one ${group.name} for ${item.name}.`);
        }
        answered.add(group.id);
      }
      const missing = activeGroups.find(
        (g) => g.values.some((v) => v.status === 'ACTIVE') && !answered.has(g.id),
      );
      if (missing) {
        throw new TelegramOrderError(400, `Choose a ${missing.name} for ${item.name}.`);
      }
    });

    return [...merchantIds][0]!;
  }

  async function priceTelegramCart(cart: TelegramCart) {
    let priced: PricedOrder;
    try {
      priced = await priceOrderItems(cart.items);
    } catch (error) {
      if (error instanceof OrderPricingError)
        throw new TelegramOrderError(400, 'One of the items is no longer available.');
      throw error;
    }
    const merchantId = assertTelegramOrderRules(cart, priced);
    const stockProblem = await checkOrderStock(priced.lines);
    if (stockProblem) throw new TelegramOrderError(409, stockProblem);
    return { priced, merchantId };
  }

  /** The points as the last discount; refusals become TelegramOrderError. */
  async function planPoints(customerId: string, priced: PricedOrder, redeemPoints: number) {
    try {
      return await points.plan({
        customerId,
        paymentType: 'DIRECT',
        orderCents: Math.round(priced.totalAmount * 100),
        points: redeemPoints,
      });
    } catch (error) {
      if (error instanceof CheckoutPointsRefused)
        throw new TelegramOrderError(error.status, error.message);
      throw error;
    }
  }

  /** The customer's points for this cart; null when they can't be read (the price never fails because of points). */
  async function pointsQuote(customerId: string, priced: PricedOrder, redeemPoints?: number | null) {
    try {
      const limits = await points.limits({
        customerId,
        paymentType: 'DIRECT',
        orderCents: Math.round(priced.totalAmount * 100),
      });
      let applied: { points: number; discount: number } | null = null;
      let error: string | null = null;
      let after = priced;
      if (redeemPoints) {
        try {
          const plan = await planPoints(customerId, priced, redeemPoints);
          after = withPointsDiscount(priced, plan);
          applied = { points: plan.points, discount: plan.discountCents / 100 };
        } catch (e) {
          if (!(e instanceof TelegramOrderError)) throw e;
          error = e.message;
        }
      }
      return {
        priced: after,
        points: {
          enabled: limits.enabled,
          available: limits.availablePoints,
          minPoints: limits.minPoints,
          maxPoints: limits.maxPoints,
          maxDiscount: limits.maxDiscountCents / 100,
          rate: { points: limits.ratePoints, birr: limits.rateBirrCents / 100 },
          rateText: limits.rateText,
          applied,
          error,
        },
      };
    } catch (e) {
      console.error('[channel-orders] Points could not be quoted', { error: String(e) });
      return { priced, points: null };
    }
  }

  /**
   * The authoritative total for a cart, as it would be charged. With the
   * customer, it also offers their loyalty points, and takes off the points
   * asked for (the last discount).
   */
  async function quoteTelegramOrder(
    cart: TelegramCart,
    options: { customerId?: string | null; redeemPoints?: number | null } = {},
  ) {
    const { priced: base, merchantId } = await priceTelegramCart(cart);
    const withPoints = options.customerId
      ? await pointsQuote(options.customerId, base, options.redeemPoints)
      : { priced: base, points: null };
    const priced = withPoints.priced;
    const merchant = priced.lines[0]!.item.merchant;
    return {
      merchant: { id: merchantId, name: merchant?.name ?? '' },
      lines: priced.lines.map((line) => ({
        itemId: line.itemId,
        name: line.item.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountAmount: line.discountAmount,
        discounts: line.discounts.map((d) => ({
          ruleId: d.ruleId,
          name: d.name,
          scope: d.scope,
          type: d.type,
          amount: d.amount,
        })),
        lineTotal: line.lineTotal,
      })),
      totalBeforePoints: base.totalAmount,
      pointsDiscount: Math.round((base.totalAmount - priced.totalAmount) * 100) / 100,
      totalAmount: priced.totalAmount,
      currency: priced.lines[0]!.item.currency || 'ETB',
      requiresMerchantConfirmation: priced.requiresConfirmation,
      points: withPoints.points,
    };
  }

  /**
   * "Buy now" pays as soon as the order is placed, so the order must not wait
   * for the merchant, and the merchant must be able to receive the payment.
   */
  async function assertPayableNow(merchantId: string, priced: PricedOrder) {
    if (priced.requiresConfirmation) {
      throw new TelegramOrderError(
        409,
        'The shop confirms this item before you pay. Place the order, and pay once it is confirmed.',
      );
    }
    if (availablePaymentOptions().length === 0) {
      throw new TelegramOrderError(
        503,
        'Paying online is not available right now. You can still order and pay on delivery.',
      );
    }
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { accountNumber: true },
    });
    if (!merchant?.accountNumber?.trim()) {
      throw new TelegramOrderError(
        409,
        "This shop can't take payments online yet. You can still order and pay on delivery.",
      );
    }
  }

  /** The order an earlier checkout with this request id placed (a retried request), or null. */
  async function orderOfRequest(customerId: string, requestId: string) {
    let orderId: string | null;
    try {
      orderId = await points.orderOfRequest(customerId, requestId);
    } catch (error) {
      if (error instanceof CheckoutPointsRefused)
        throw new TelegramOrderError(error.status, error.message);
      throw error;
    }
    if (!orderId) return null;
    return prisma.order.findFirst({
      where: { id: orderId, borrowerId: customerId, channel },
      select: {
        id: true,
        status: true,
        totalAmount: true,
        currency: true,
        paymentType: true,
        prepaid: true,
      },
    });
  }

  async function createTelegramOrder(
    customer: ChannelCustomer,
    cart: TelegramCart,
    options: ChannelCheckoutOptions = {},
  ) {
    const redeemPoints = options.redeemPoints ?? null;
    const requestId = options.requestId ?? null;
    const referralCode = options.referralCode?.trim() || null;
    if (redeemPoints && !requestId)
      throw new TelegramOrderError(400, 'requestId is required with redeemPoints.');
    // The app retried a checkout that went through: the same order again.
    if (redeemPoints && requestId) {
      const placedBefore = await orderOfRequest(customer.borrowerId, requestId);
      if (placedBefore) return placedBefore;
    }

    const { priced: base, merchantId } = await priceTelegramCart(cart);
    // Loyalty points come off last, checked now and again when reserved.
    let plan: CheckoutPointsPlan | null = null;
    let priced = base;
    if (redeemPoints) {
      plan = await planPoints(customer.borrowerId, base, redeemPoints);
      priced = withPointsDiscount(base, plan);
    }
    // Paid entirely with points: confirmed with the delivery code, never paid.
    const paymentType = plan && priced.totalAmount === 0 ? 'POINTS' : 'DIRECT';
    // "Buy now": paid right away, so its payment will not mean it was delivered.
    const prepaid = options.payNow === true && paymentType === 'DIRECT';
    if (prepaid) await assertPayableNow(merchantId, priced);
    const referralInput = referralCode
      ? { buyerId: customer.borrowerId, code: referralCode, paymentType: 'DIRECT' as const }
      : null;
    if (referralInput) {
      try {
        await referrals.check(referralInput);
      } catch (error) {
        if (error instanceof CheckoutReferralRefused)
          throw new TelegramOrderError(error.status, error.message);
        throw error;
      }
    }

    await prisma.borrower.upsert({
      where: { id: customer.borrowerId },
      update: {},
      create: { id: customer.borrowerId },
    });

    let placed;
    try {
      // The order and its stock reservation stand or fall together (run again
      // when SQL Server picks it as a deadlock victim).
      placed = await orderTransaction(prisma, async (tx) => {
        const order = await tx.order.create({
          data: {
            borrowerId: customer.borrowerId,
            merchantId,
            totalAmount: priced.totalAmount,
            currency: priced.lines[0]!.item.currency || 'ETB',
            paymentType,
            channel,
            prepaid,
            status: priced.requiresConfirmation ? 'PENDING_MERCHANT_CONFIRMATION' : 'ON_DELIVERY',
            orderItems: { create: toOrderItemsCreate(priced) },
          },
          select: {
            id: true,
            status: true,
            totalAmount: true,
            currency: true,
            paymentType: true,
            prepaid: true,
          },
        });
        const lowStock = await reserveOrderStock(tx, order.id);
        // The code and the points are recorded with the order: all or nothing.
        if (referralInput) await referrals.attach({ ...referralInput, orderId: order.id }, tx);
        if (plan && requestId) {
          await points.reserve(
            {
              customerId: customer.borrowerId,
              paymentType: 'DIRECT',
              orderCents: Math.round(base.totalAmount * 100),
              orderId: order.id,
              requestId,
              plan,
              orderPaymentType: paymentType,
            },
            tx,
          );
        }
        return { order, lowStock };
      });
    } catch (error) {
      if (error instanceof OutOfStockError) throw new TelegramOrderError(409, error.message);
      if (error instanceof CheckoutPointsRefused || error instanceof CheckoutReferralRefused)
        throw new TelegramOrderError(error.status, error.message);
      // The same checkout placed at the same moment by a retry: that order.
      if (plan && requestId && isUniqueViolation(error)) {
        const placedBefore = await orderOfRequest(customer.borrowerId, requestId);
        if (placedBefore) return placedBefore;
      }
      throw error;
    }
    const { order } = placed;
    notifyLowStockLater(placed.lowStock);

    await createAuditLog({
      actorId: customer.borrowerId,
      action: `${channel}_ORDER_CREATED`,
      entity: 'ORDER',
      entityId: order.id,
      details: {
        telegramUserId: customer.telegramUserId,
        merchantId,
        totalAmount: order.totalAmount,
        lines: priced.lines.length,
        ...(prepaid ? { prepaid: true } : {}),
        ...(plan ? { loyaltyPoints: plan.points } : {}),
        ...(referralInput ? { referralCode: referralInput.code.toUpperCase() } : {}),
      },
    });

    return order;
  }

  type CustomerOrderRow = Prisma.OrderGetPayload<{ select: typeof customerOrderSelect }>;

  /** Replaces the raw payment attempts with what the customer needs to know about paying. */
  function toCustomerOrder(
    { directPendingPayments, borrowerId, merchant, ...order }: CustomerOrderRow,
    methods: PaymentOption[],
  ) {
    const { accountNumber, ...merchantContact } = merchant;
    const payment = summarizeTelegramPayment(
      { status: order.status, totalAmount: order.totalAmount, borrowerId },
      directPendingPayments,
      {
        methods,
        merchantCanReceive: Boolean(accountNumber?.trim()),
      },
    );
    const loyaltyPoints = loyaltyOf(order);
    return {
      ...order,
      merchant: merchantContact,
      loyaltyPoints,
      // Paid entirely with points: nothing to pay; the delivery code completes it.
      pointsOnly: order.paymentType === 'POINTS' && !!loyaltyPoints,
      payment: order.paymentType === 'POINTS' ? { ...payment, canPay: false } : payment,
    };
  }

  async function listTelegramOrders(borrowerId: string, take = 50) {
    const orders = await prisma.order.findMany({
      where: { borrowerId, channel },
      select: customerOrderSelect,
      orderBy: { createdAt: 'desc' },
      take,
    });
    const methods = availablePaymentOptions();
    return orders.map((order) => toCustomerOrder(order, methods));
  }

  /** The order, or null when it does not exist or is not this customer's Telegram order. */
  async function getTelegramOrder(borrowerId: string, orderId: string) {
    const order = await prisma.order.findFirst({
      where: { id: orderId, borrowerId, channel },
      select: customerOrderSelect,
    });
    return order ? toCustomerOrder(order, availablePaymentOptions()) : null;
  }

  async function cancelTelegramOrder(customer: ChannelCustomer, orderId: string, reason: string) {
    // A prompt the customer may still approve, or a payment the bank is still
    // confirming, would leave money on a cancelled order.
    const paymentInProgress = await prisma.directPendingPayment.findFirst({
      where: {
        orderId,
        borrowerId: customer.borrowerId,
        OR: [
          { status: 'PROCESSING' },
          {
            status: { in: ['PENDING', 'AWAITING_PIN'] },
            createdAt: { gt: new Date(Date.now() - PAYMENT_CANCEL_BLOCK_MINUTES * 60 * 1000) },
          },
          // YagoutPay's page stays open longer than a phone prompt does.
          {
            method: YAGOUT_CHECKOUT_METHOD,
            status: 'AWAITING_PIN',
            createdAt: { gt: new Date(Date.now() - CHECKOUT_IN_FLIGHT_SECONDS * 1000) },
          },
        ],
      },
      select: { id: true },
    });
    if (paymentInProgress) {
      throw new TelegramOrderError(
        409,
        'A payment for this order is in progress. Please wait for it to finish before cancelling.',
      );
    }
    // Paid on ordering ("Buy now"): the money is with the shop, which cancels and refunds.
    const paid = await prisma.directPendingPayment.findFirst({
      where: { orderId, status: 'COMPLETED' },
      select: { id: true },
    });
    if (paid) {
      throw new TelegramOrderError(
        409,
        'This order is paid. To cancel it, please contact the shop.',
      );
    }

    // Conditional update so a merchant status change in between cannot be overwritten.
    const count = await prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          borrowerId: customer.borrowerId,
          channel,
          status: { in: CUSTOMER_CANCELLABLE_STATUSES },
        },
        data: { status: 'CANCELLED', cancelReason: reason, cancelledBy: 'BORROWER' },
      });
      if (count) await releaseOrderStock(tx, orderId);
      return count;
    });

    if (count === 0) {
      const existing = await getTelegramOrder(customer.borrowerId, orderId);
      if (!existing) throw new TelegramOrderError(404, 'Order not found.');
      throw new TelegramOrderError(
        409,
        `This order is already ${existing.status === 'DELIVERED' ? 'delivered' : 'cancelled'}.`,
      );
    }
    // Its loyalty points go back to the wallet (the points job catches a missed call).
    if (await orderUsesPoints(orderId)) await points.orderCancelled(orderId, reason);

    await createAuditLog({
      actorId: customer.borrowerId,
      action: `${channel}_ORDER_CANCELLED`,
      entity: 'ORDER',
      entityId: orderId,
      details: { telegramUserId: customer.telegramUserId, reason },
    });
  }

  /** The customer's order paid entirely with points, out for delivery; else a refusal. */
  async function pointsOnlyOrder(customer: ChannelCustomer, orderId: string) {
    const order = await prisma.order.findFirst({
      where: { id: orderId, borrowerId: customer.borrowerId, channel },
      select: { id: true, borrowerId: true, status: true, paymentType: true },
    });
    if (!order) throw new TelegramOrderError(404, 'Order not found.');
    if (order.paymentType !== 'POINTS' || !(await orderUsesPoints(order.id)))
      throw new TelegramOrderError(400, 'This order is confirmed by its payment.');
    if (order.status !== 'ON_DELIVERY')
      throw new TelegramOrderError(
        409,
        'You can confirm the delivery once the order is on its way.',
      );
    return order;
  }

  /** Sends the delivery code of an order paid entirely with points to the customer's phone. */
  async function sendDeliveryCode(customer: ChannelCustomer, orderId: string) {
    const order = await pointsOnlyOrder(customer, orderId);
    return pointsDelivery.sendCode(order);
  }

  /** Confirms an order paid entirely with points with its delivery code. */
  async function confirmDelivery(customer: ChannelCustomer, orderId: string, code: string) {
    await pointsOnlyOrder(customer, orderId);
    const outcome = await pointsDelivery.confirm(orderId, code.trim());
    if (outcome === 'BAD_CODE') throw new TelegramOrderError(400, 'Invalid or expired code.');
    if (outcome === 'NOT_ON_DELIVERY')
      throw new TelegramOrderError(409, 'This order is no longer on its way.');
    await createAuditLog({
      actorId: customer.borrowerId,
      action: `${channel}_POINTS_ORDER_DELIVERED`,
      entity: 'ORDER',
      entityId: orderId,
      details: { telegramUserId: customer.telegramUserId },
    });
    return getTelegramOrder(customer.borrowerId, orderId);
  }

  return {
    isTelegramOrderable,
    assertTelegramOrderRules,
    quoteTelegramOrder,
    createTelegramOrder,
    listTelegramOrders,
    getTelegramOrder,
    cancelTelegramOrder,
    sendDeliveryCode,
    confirmDelivery,
    toCustomerOrder,
  };
}

export type TelegramOrdersScript = ReturnType<typeof telegramOrdersScript>;
