/* Moved from gebeya/src/lib/telegram/orders.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { z } from 'zod';
import type { Prisma } from '#generated/prisma/client.js';
import type { PricedOrder } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { OrderPricingError } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { orderPricingScript } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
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
      item: { select: { id: true, name: true } },
      variant: { select: { name: true } },
      optionSelections: {
        select: { optionValue: { select: { label: true, group: { select: { name: true } } } } },
      },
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
export function telegramOrdersScript(deps: ScriptDeps, channel: string = TELEGRAM_CHANNEL) {
  const { prisma, createAuditLog } = deps;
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

  /** The authoritative total for a cart, as it would be charged. */
  async function quoteTelegramOrder(cart: TelegramCart) {
    const { priced, merchantId } = await priceTelegramCart(cart);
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
          amount: d.amount,
        })),
        lineTotal: line.lineTotal,
      })),
      totalAmount: priced.totalAmount,
      currency: priced.lines[0]!.item.currency || 'ETB',
      requiresMerchantConfirmation: priced.requiresConfirmation,
    };
  }

  async function createTelegramOrder(customer: ChannelCustomer, cart: TelegramCart) {
    const { priced, merchantId } = await priceTelegramCart(cart);

    await prisma.borrower.upsert({
      where: { id: customer.borrowerId },
      update: {},
      create: { id: customer.borrowerId },
    });

    let placed;
    try {
      // The order and its stock reservation stand or fall together.
      placed = await prisma.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            borrowerId: customer.borrowerId,
            merchantId,
            totalAmount: priced.totalAmount,
            currency: priced.lines[0]!.item.currency || 'ETB',
            paymentType: 'DIRECT',
            channel,
            status: priced.requiresConfirmation ? 'PENDING_MERCHANT_CONFIRMATION' : 'ON_DELIVERY',
            orderItems: { create: toOrderItemsCreate(priced) },
          },
          select: { id: true, status: true, totalAmount: true, currency: true },
        });
        return { order, lowStock: await reserveOrderStock(tx, order.id) };
      });
    } catch (error) {
      if (error instanceof OutOfStockError) throw new TelegramOrderError(409, error.message);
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
    return {
      ...order,
      merchant: merchantContact,
      payment: summarizeTelegramPayment(
        { status: order.status, totalAmount: order.totalAmount, borrowerId },
        directPendingPayments,
        {
          methods,
          merchantCanReceive: Boolean(accountNumber?.trim()),
        },
      ),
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

    await createAuditLog({
      actorId: customer.borrowerId,
      action: `${channel}_ORDER_CANCELLED`,
      entity: 'ORDER',
      entityId: orderId,
      details: { telegramUserId: customer.telegramUserId, reason },
    });
  }

  return {
    isTelegramOrderable,
    assertTelegramOrderRules,
    quoteTelegramOrder,
    createTelegramOrder,
    listTelegramOrders,
    getTelegramOrder,
    cancelTelegramOrder,
    toCustomerOrder,
  };
}

export type TelegramOrdersScript = ReturnType<typeof telegramOrdersScript>;
