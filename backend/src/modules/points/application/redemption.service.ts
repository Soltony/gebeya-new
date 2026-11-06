import { Inject, Injectable, Logger } from '@nestjs/common';
import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';
import { describeRate, type ExchangeRate } from '../domain/rate.js';
import {
  planRedemption,
  redemptionLimits,
  type CheckoutPaymentType,
  type RedemptionPaymentType,
} from '../domain/redemption.js';
import { PointsConfigService } from './points-config.service.js';
import {
  InsufficientPointsError,
  POINTS_STORE,
  RedemptionRefusedError,
  TRANSACTION_RUNNER,
  type PointsStore,
  type RedemptionRecord,
  type TransactionRunner,
} from './points.ports.js';

export interface RedemptionQuote {
  enabled: boolean;
  availablePoints: number;
  minPoints: number;
  maxPoints: number;
  maxDiscountCents: number;
  rate: ExchangeRate;
  rateText: string;
}

export interface ReservedRedemption {
  points: number;
  discountCents: number;
  rate: ExchangeRate;
  configVersion: number;
}

/** An order's points, before anything is written. */
export interface PlanInput {
  customerId: string;
  points: number;
  /** The order total after merchant and bank discounts, in cents. */
  orderCents: number;
  paymentType: CheckoutPaymentType;
  /** BNPL: the loan product's minimum loan, in cents. */
  minFinancedCents?: number | null;
}

export interface SettleResult {
  redeemed: number;
  released: number;
  refunded: number;
  errors: number;
}

/**
 * Points used as a discount at checkout. The points are reserved with the
 * order (in its transaction), redeemed when the order is delivered (paid for
 * DIRECT, delivered for BNPL), released when it is cancelled first, and
 * refunded when a redeemed order is refunded or cancelled later. Each step is
 * one ledger entry with its own idempotency key, so repeating it is harmless.
 */
@Injectable()
export class RedemptionService {
  private readonly logger = new Logger('PointsRedemption');

  constructor(
    @Inject(POINTS_STORE) private readonly store: PointsStore,
    @Inject(TRANSACTION_RUNNER) private readonly tx: TransactionRunner,
    private readonly config: PointsConfigService,
  ) {}

  /** What the customer can use on an order of `orderCents` (checkout shows this). */
  async quote(
    customerId: string,
    orderCents: number,
    paymentType: CheckoutPaymentType,
    minFinancedCents: number | null = null,
  ): Promise<RedemptionQuote> {
    const [wallet, current] = await Promise.all([
      this.store.findWallet(customerId),
      this.config.current(),
    ]);
    const limits = redemptionLimits({
      orderCents,
      availablePoints: wallet?.availablePoints ?? 0,
      config: current.config,
      paymentType,
      minFinancedCents,
    });
    return { ...limits, rateText: describeRate(limits.rate) };
  }

  /** The discount `points` give on an order, without writing anything. Throws RedemptionRefusedError. */
  async plan(input: PlanInput): Promise<ReservedRedemption> {
    const [wallet, current] = await Promise.all([
      this.store.findWallet(input.customerId),
      this.config.current(),
    ]);
    const plan = planRedemption({
      orderCents: input.orderCents,
      availablePoints: wallet?.availablePoints ?? 0,
      config: current.config,
      paymentType: input.paymentType,
      minFinancedCents: input.minFinancedCents,
      requestedPoints: input.points,
    });
    if (!plan.ok)
      throw new RedemptionRefusedError(plan.message, plan.reason === 'INVALID' ? 400 : 409);
    return {
      points: plan.points,
      discountCents: plan.discountCents,
      rate: plan.rate,
      configVersion: current.version,
    };
  }

  /**
   * Reserves the points for an order inside the order's transaction `db`.
   * The order was priced with `expectedDiscountCents`; when the wallet or the
   * settings give anything else now, it is refused. Throws
   * RedemptionRefusedError (the order is rolled back with it).
   */
  async reserve(
    input: PlanInput & {
      orderId: string;
      requestId: string;
      expectedDiscountCents: number;
      /** POINTS when the points pay all of the order. */
      orderPaymentType: RedemptionPaymentType;
    },
    db: TransactionHandle,
  ): Promise<ReservedRedemption> {
    const [wallet, current] = await Promise.all([
      this.store.findWallet(input.customerId, db),
      this.config.current(),
    ]);
    const plan = planRedemption({
      orderCents: input.orderCents,
      availablePoints: wallet?.availablePoints ?? 0,
      config: current.config,
      paymentType: input.paymentType,
      minFinancedCents: input.minFinancedCents,
      requestedPoints: input.points,
    });
    if (!plan.ok) throw new RedemptionRefusedError(plan.message);
    if (plan.discountCents !== input.expectedDiscountCents)
      throw new RedemptionRefusedError(
        'The value of points changed. Please review your order and try again.',
      );
    await this.store.createRedemption(
      {
        orderId: input.orderId,
        walletId: wallet!.id,
        customerId: input.customerId,
        requestId: input.requestId,
        points: plan.points,
        discountCents: plan.discountCents,
        rate: plan.rate,
        configVersion: current.version,
        paymentType: input.orderPaymentType,
      },
      db,
    );
    try {
      await this.store.post(
        {
          customerId: input.customerId,
          type: 'RESERVE',
          points: plan.points,
          idempotencyKey: `RESERVE:${input.orderId}`,
          sourceType: 'ORDER',
          sourceId: input.orderId,
          rate: plan.rate,
          birrCents: plan.discountCents,
        },
        db,
      );
    } catch (error) {
      // Another request used the points between reading the wallet and now.
      if (error instanceof InsufficientPointsError)
        throw new RedemptionRefusedError(
          'Your points changed. Please review your order and try again.',
        );
      throw error;
    }
    return {
      points: plan.points,
      discountCents: plan.discountCents,
      rate: plan.rate,
      configVersion: current.version,
    };
  }

  /** The redemption an earlier checkout with this request id made, or null. */
  findByRequest(requestId: string): Promise<RedemptionRecord | null> {
    return this.store.findRedemptionByRequest(requestId);
  }

  /** The redemption of an order, or null. */
  findByOrder(orderId: string): Promise<RedemptionRecord | null> {
    return this.store.findRedemptionByOrder(orderId);
  }

  /** The order was delivered: the reserved points are spent. False when there was nothing to redeem. */
  redeem(orderId: string): Promise<boolean> {
    return this.tx.run(async () => {
      const redemption = await this.store.findRedemptionByOrder(orderId);
      if (!redemption) return false;
      const moved = await this.store.transitionRedemption(orderId, ['RESERVED'], 'REDEEMED', {
        closedAt: new Date(),
      });
      if (!moved) return false;
      await this.store.post(
        this.entry(redemption, 'REDEEM', redemption.points, `REDEEM:${orderId}`),
      );
      return true;
    });
  }

  /** The order was cancelled before delivery: the points go back to the wallet. */
  release(orderId: string, reason: string | null = null): Promise<boolean> {
    return this.tx.run(async () => {
      const redemption = await this.store.findRedemptionByOrder(orderId);
      if (!redemption) return false;
      const moved = await this.store.transitionRedemption(orderId, ['RESERVED'], 'RELEASED', {
        closedAt: new Date(),
      });
      if (!moved) return false;
      await this.store.post({
        ...this.entry(redemption, 'RESERVE_RELEASE', redemption.points, `RELEASE:${orderId}`),
        note: reason,
      });
      return true;
    });
  }

  /**
   * A redeemed order was refunded (all of it when `points` is omitted, or
   * part of it) or cancelled after delivery: the points go back to the
   * wallet. Returns the points refunded now.
   */
  refund(orderId: string, points?: number, reason: string | null = null): Promise<number> {
    return this.tx.run(async () => {
      const redemption = await this.store.findRedemptionByOrder(orderId);
      if (!redemption || redemption.status !== 'REDEEMED') return 0;
      const refundable = redemption.points - redemption.refundedPoints;
      const n = points ?? refundable;
      if (!Number.isInteger(n) || n <= 0 || n > refundable)
        throw new RedemptionRefusedError(
          `At most ${refundable} points of this order can be refunded.`,
          400,
        );
      const refunded = redemption.refundedPoints + n;
      const moved = await this.store.transitionRedemption(
        orderId,
        ['REDEEMED'],
        refunded === redemption.points ? 'REFUNDED' : 'REDEEMED',
        { refundedPoints: refunded, whenRefunded: redemption.refundedPoints },
      );
      if (!moved) return 0;
      await this.store.post({
        ...this.entry(redemption, 'REDEEM_REFUND', n, `REFUND:${orderId}:${refunded}`),
        note: reason,
      });
      return n;
    });
  }

  /** Brings redemptions in line with their orders (the sweep job; also catches missed calls). */
  async settleOpen(limit = 200): Promise<SettleResult> {
    const result: SettleResult = { redeemed: 0, released: 0, refunded: 0, errors: 0 };
    for (const r of await this.store.redemptionsToSettle(limit)) {
      try {
        if (r.status === 'RESERVED' && r.orderStatus === 'DELIVERED') {
          if (await this.redeem(r.orderId)) result.redeemed++;
        } else if (r.status === 'RESERVED') {
          if (await this.release(r.orderId, 'Order cancelled')) result.released++;
        } else if (r.status === 'REDEEMED') {
          if ((await this.refund(r.orderId, undefined, 'Order cancelled after delivery')) > 0)
            result.refunded++;
        }
      } catch (error) {
        result.errors++;
        this.logger.error(
          `Redemption of order ${r.orderId} could not be settled: ${String(error)}`,
        );
      }
    }
    return result;
  }

  private entry(
    redemption: RedemptionRecord,
    type: 'REDEEM' | 'RESERVE_RELEASE' | 'REDEEM_REFUND',
    points: number,
    idempotencyKey: string,
  ) {
    const rate = { ratePoints: redemption.ratePoints, rateBirrCents: redemption.rateBirrCents };
    return {
      customerId: redemption.customerId,
      type,
      points,
      idempotencyKey,
      sourceType: 'ORDER' as const,
      sourceId: redemption.orderId,
      rate,
      birrCents: Math.floor((points * rate.rateBirrCents) / rate.ratePoints),
    };
  }
}
