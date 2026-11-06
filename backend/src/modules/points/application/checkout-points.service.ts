import { Injectable, Logger } from '@nestjs/common';
import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';
import {
  CheckoutPointsRefused,
  type CheckoutPoints,
  type CheckoutPointsLimits,
  type CheckoutPointsOrder,
  type CheckoutPointsPlan,
  type OrderPoints,
} from '#modules/marketplace/application/checkout-points.port.js';
import { RedemptionRefusedError } from './points.ports.js';
import { RedemptionService } from './redemption.service.js';

/** Refusals of the points module, as checkout shows them. */
async function asCheckoutRefusal<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RedemptionRefusedError)
      throw new CheckoutPointsRefused(error.message, error.status);
    throw error;
  }
}

/**
 * The marketplace's checkout port (CHECKOUT_POINTS), implemented with the
 * redemption service. Delivery and cancellation calls never fail: the
 * redemptions job settles whatever they miss within minutes.
 */
@Injectable()
export class CheckoutPointsService implements CheckoutPoints {
  private readonly logger = new Logger('CheckoutPoints');

  constructor(private readonly redemptions: RedemptionService) {}

  async limits(order: CheckoutPointsOrder): Promise<CheckoutPointsLimits> {
    const q = await this.redemptions.quote(
      order.customerId,
      order.orderCents,
      order.paymentType,
      order.minFinancedCents ?? null,
    );
    return {
      enabled: q.enabled,
      availablePoints: q.availablePoints,
      minPoints: q.minPoints,
      maxPoints: q.maxPoints,
      maxDiscountCents: q.maxDiscountCents,
      ratePoints: q.rate.ratePoints,
      rateBirrCents: q.rate.rateBirrCents,
      rateText: q.rateText,
    };
  }

  plan(order: CheckoutPointsOrder & { points: number }): Promise<CheckoutPointsPlan> {
    return asCheckoutRefusal(async () => {
      const plan = await this.redemptions.plan(order);
      return { points: plan.points, discountCents: plan.discountCents };
    });
  }

  async orderOfRequest(customerId: string, requestId: string): Promise<string | null> {
    const redemption = await this.redemptions.findByRequest(requestId);
    if (!redemption) return null;
    if (redemption.customerId !== customerId)
      throw new CheckoutPointsRefused('This checkout was already used. Please try again.', 409);
    return redemption.orderId;
  }

  reserve(
    order: CheckoutPointsOrder & {
      orderId: string;
      requestId: string;
      plan: CheckoutPointsPlan;
      orderPaymentType: 'DIRECT' | 'BNPL' | 'POINTS';
    },
    db: TransactionHandle,
  ): Promise<void> {
    return asCheckoutRefusal(async () => {
      if (order.plan.points <= 0)
        throw new RedemptionRefusedError('Enter a whole number of points.', 400);
      await this.redemptions.reserve(
        {
          customerId: order.customerId,
          points: order.plan.points,
          orderCents: order.orderCents,
          paymentType: order.paymentType,
          minFinancedCents: order.minFinancedCents,
          orderId: order.orderId,
          requestId: order.requestId,
          expectedDiscountCents: order.plan.discountCents,
          orderPaymentType: order.orderPaymentType,
        },
        db,
      );
    });
  }

  async forOrder(orderId: string): Promise<OrderPoints | null> {
    const r = await this.redemptions.findByOrder(orderId);
    return r ? { points: r.points, discountCents: r.discountCents, status: r.status } : null;
  }

  async orderDelivered(orderId: string): Promise<void> {
    try {
      await this.redemptions.redeem(orderId);
    } catch (error) {
      this.logger.error(`Points of delivered order ${orderId} not redeemed yet: ${String(error)}`);
    }
  }

  async orderCancelled(orderId: string, reason: string | null): Promise<void> {
    try {
      await this.redemptions.release(orderId, reason);
    } catch (error) {
      this.logger.error(`Points of cancelled order ${orderId} not released yet: ${String(error)}`);
    }
  }
}
