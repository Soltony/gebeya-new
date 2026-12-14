import { Inject, Injectable, Logger } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  POINTS_LEDGER,
  TRANSACTION_RUNNER,
  type PointsLedger,
  type TransactionRunner,
} from '#modules/points/application/points.ports.js';
import { addisMonthStart } from '../domain/addis-time.js';
import {
  UNCONFIRMED_GIVE_UP_DAYS,
  computeEarning,
  pointsAfterRefund,
  qualification,
} from '../domain/earning.js';
import type { ReferralRules } from '../domain/referral-rules.js';
import { referralRulesSchema } from './referral-rules.schema.js';
import { ReferralRulesService } from './referral-rules.service.js';
import {
  REFERRAL_STORE,
  type CommissionRecord,
  type CommissionToSettle,
  type OpenReferral,
  type ReferralStore,
} from './referral.ports.js';

const DAY = 24 * 60 * 60 * 1000;
const BATCH = 200;

export interface EarningRunResult {
  scanned: number;
  earned: number;
  notEligible: number;
  cancelled: number;
  released: number;
  commissionsCancelled: number;
  reversed: number;
  errors: number;
}

/** What a commission's rules snapshot holds. */
interface RuleSnapshot {
  version: number;
  rules: ReferralRules;
  cappedBy: string | null;
  basePoints: number;
}

/**
 * Turns qualifying referred orders into points. Runs from the sweep job: it
 * reads what already happened (orders, payments, disbursements), so the
 * order and payment code never waits for it, and every step is idempotent
 * (one commission per order; one ledger entry per commission event).
 */
@Injectable()
export class EarningService {
  private readonly logger = new Logger('ReferralEarnings');

  constructor(
    @Inject(REFERRAL_STORE) private readonly store: ReferralStore,
    @Inject(POINTS_LEDGER) private readonly ledger: PointsLedger,
    @Inject(TRANSACTION_RUNNER) private readonly tx: TransactionRunner,
    private readonly rules: ReferralRulesService,
    private readonly audit: BusinessAudit,
  ) {}

  /**
   * Runs the earnings now for a staff member ("Process now"): what the job
   * does every 5 minutes, also on a server where it is not scheduled
   * (`referral-points` missing from GEBEYA_JOBS). Safe next to the job, every
   * step being idempotent. Audited with what it did.
   */
  async runNow(actorId: string, now = new Date()): Promise<EarningRunResult> {
    const result = await this.run(now);
    await this.audit.log({
      actorId,
      action: 'REFERRAL_EARNINGS_RUN',
      entity: 'ReferralCommission',
      entityId: null,
      details: { ...result },
    });
    return result;
  }

  async run(now = new Date()): Promise<EarningRunResult> {
    const result: EarningRunResult = {
      scanned: 0,
      earned: 0,
      notEligible: 0,
      cancelled: 0,
      released: 0,
      commissionsCancelled: 0,
      reversed: 0,
      errors: 0,
    };
    const current = await this.rules.current();
    let afterId: string | undefined;
    for (;;) {
      const batch = await this.store.openReferrals(BATCH, afterId);
      for (const referral of batch) {
        result.scanned++;
        try {
          await this.processReferral(referral, current.rules, now, result);
        } catch (error) {
          result.errors++;
          this.logger.error(`Referral of order ${referral.orderId} failed: ${String(error)}`);
        }
      }
      if (batch.length < BATCH) break;
      afterId = batch[batch.length - 1]!.id;
    }
    for (const commission of await this.store.commissionsToSettle(now, 1000)) {
      try {
        await this.settle(commission, now, result);
      } catch (error) {
        result.errors++;
        this.logger.error(`Commission ${commission.id} could not be settled: ${String(error)}`);
      }
    }
    return result;
  }

  private async notEligible(referral: OpenReferral, reason: string, result: EarningRunResult) {
    if (await this.store.closeReferral(referral.id, 'NOT_ELIGIBLE', reason)) result.notEligible++;
  }

  private async processReferral(
    referral: OpenReferral,
    currentRules: ReferralRules,
    now: Date,
    result: EarningRunResult,
  ): Promise<void> {
    const order = referral.order;
    if (!order) return this.notEligible(referral, 'Order not found', result);
    const state = qualification(order);
    if (state === 'CANCELLED') {
      if (await this.store.closeReferral(referral.id, 'CANCELLED', 'Order cancelled'))
        result.cancelled++;
      return;
    }
    if (state === 'WAITING') {
      if (
        order.status === 'DELIVERED' &&
        now.getTime() - referral.createdAt.getTime() > UNCONFIRMED_GIVE_UP_DAYS * DAY
      )
        await this.notEligible(referral, 'Payment was never confirmed', result);
      return;
    }

    if (referral.affiliate.status !== 'ACTIVE')
      return this.notEligible(referral, 'Affiliate inactive', result);
    const placedUnder = await this.rules.atVersion(referral.ruleVersion);
    if (!placedUnder) return this.notEligible(referral, 'Rules of the order not found', result);
    const rules = placedUnder.rules;
    const allowed =
      referral.paymentType === 'BNPL' ? rules.paymentTypes.bnpl : rules.paymentTypes.direct;
    if (!allowed) return this.notEligible(referral, 'Payment type does not earn', result);

    // The reward follows the rules the order was placed under; the spending
    // limits (monthly cap, budget) are those in force now.
    const [monthlyUsed, budgetUsed] = await Promise.all([
      currentRules.monthlyCapPoints != null
        ? this.store.earnedPoints({
            affiliateId: referral.affiliateId,
            since: addisMonthStart(now),
          })
        : Promise.resolve(0),
      currentRules.budgetPoints != null ? this.store.earnedPoints({}) : Promise.resolve(0),
    ]);
    const decision = computeEarning(rules, order.totalCents, {
      monthlyCapPoints: currentRules.monthlyCapPoints,
      monthlyUsed,
      budgetPoints: currentRules.budgetPoints,
      budgetUsed,
    });
    if (!decision.ok) return this.notEligible(referral, decision.reason, result);

    await this.ledger.ensureWallet(referral.affiliate.customerId);
    const snapshot: RuleSnapshot = {
      version: referral.ruleVersion,
      rules,
      cappedBy: decision.cappedBy,
      basePoints: decision.basePoints,
    };
    const earned = await this.tx.run(async () => {
      if (!(await this.store.closeReferral(referral.id, 'EARNED', null))) return false;
      const commission = await this.store.createCommission({
        orderId: referral.orderId,
        orderReferralId: referral.id,
        affiliateId: referral.affiliateId,
        walletCustomerId: referral.affiliate.customerId,
        ruleVersion: referral.ruleVersion,
        ruleSnapshot: JSON.stringify(snapshot),
        eligibleCents: order.totalCents,
        points: decision.points,
        holdUntil: new Date(now.getTime() + rules.holdDays * DAY),
      });
      await this.ledger.post({
        customerId: referral.affiliate.customerId,
        type: 'EARN_PENDING',
        points: decision.points,
        idempotencyKey: `EARN:${commission.id}`,
        sourceType: 'REFERRAL_COMMISSION',
        sourceId: commission.id,
        note: `Referral order ${referral.orderId}`,
      });
      return true;
    });
    if (earned) result.earned++;
  }

  private async settle(c: CommissionToSettle, now: Date, result: EarningRunResult): Promise<void> {
    const delivered = c.orderStatus === 'DELIVERED';
    if (c.status === 'PENDING' && !delivered) {
      if (await this.close(c, 'PENDING', 'CANCELLED', 'EARN_CANCEL', 'Order cancelled', now))
        result.commissionsCancelled++;
    } else if (c.status === 'PENDING' && c.holdUntil.getTime() <= now.getTime()) {
      if (await this.release(c, now)) result.released++;
    } else if (c.status === 'AVAILABLE' && !delivered) {
      if (
        await this.close(
          c,
          'AVAILABLE',
          'REVERSED',
          'REVERSAL',
          'Order cancelled after delivery',
          now,
        )
      )
        result.reversed++;
    }
  }

  private release(c: CommissionRecord, now: Date): Promise<boolean> {
    const remaining = c.points - c.reversedPoints;
    return this.tx.run(async () => {
      if (
        !(await this.store.transitionCommission(c.id, ['PENDING'], 'AVAILABLE', {
          availableAt: now,
        }))
      )
        return false;
      if (remaining > 0)
        await this.ledger.post({
          customerId: c.walletCustomerId,
          type: 'EARN_RELEASE',
          points: remaining,
          idempotencyKey: `EARN_RELEASE:${c.id}`,
          sourceType: 'REFERRAL_COMMISSION',
          sourceId: c.id,
        });
      return true;
    });
  }

  /** Takes back everything left of a commission: cancels pending points or reverses available ones. */
  private close(
    c: CommissionRecord,
    from: 'PENDING' | 'AVAILABLE',
    to: 'CANCELLED' | 'REVERSED',
    entry: 'EARN_CANCEL' | 'REVERSAL',
    reason: string,
    now: Date,
  ): Promise<boolean> {
    const remaining = c.points - c.reversedPoints;
    return this.tx.run(async () => {
      const moved = await this.store.transitionCommission(c.id, [from], to, {
        closedAt: now,
        reason,
        reversedPoints: c.points,
        whenReversed: c.reversedPoints,
      });
      if (!moved) return false;
      if (remaining > 0)
        await this.ledger.post({
          customerId: c.walletCustomerId,
          type: entry,
          points: remaining,
          idempotencyKey: `${entry}:${c.id}`,
          sourceType: 'REFERRAL_COMMISSION',
          sourceId: c.id,
          note: reason,
        });
      return true;
    });
  }

  /**
   * A refund of a referred order. `totalRefundedCents` is everything refunded
   * so far (so calling it again with the same total changes nothing); a refund
   * of the whole eligible amount takes all the points back. Returns the points
   * taken back now. There is no refund flow yet: this is ready for it.
   */
  async applyRefund(
    orderId: string,
    totalRefundedCents: number,
    now = new Date(),
  ): Promise<number> {
    const c = await this.store.findCommissionByOrder(orderId);
    if (!c || (c.status !== 'PENDING' && c.status !== 'AVAILABLE')) return 0;
    const snapshot = JSON.parse(c.ruleSnapshot) as RuleSnapshot;
    const rules = referralRulesSchema.parse(snapshot.rules);
    const remainingCents = Math.max(
      0,
      c.eligibleCents - Math.max(0, Math.trunc(totalRefundedCents)),
    );
    const keep = pointsAfterRefund(rules, c.points, remainingCents);
    const takeBack = c.points - c.reversedPoints - keep;
    if (takeBack <= 0) return 0;
    const reversed = c.reversedPoints + takeBack;
    const full = reversed === c.points;
    const entry = c.status === 'PENDING' ? 'EARN_CANCEL' : 'REVERSAL';
    const moved = await this.tx.run(async () => {
      const ok = await this.store.transitionCommission(
        c.id,
        [c.status],
        full ? (c.status === 'PENDING' ? 'CANCELLED' : 'REVERSED') : c.status,
        {
          reversedPoints: reversed,
          whenReversed: c.reversedPoints,
          ...(full ? { closedAt: now, reason: 'Order refunded' } : {}),
        },
      );
      if (!ok) return false;
      await this.ledger.post({
        customerId: c.walletCustomerId,
        type: entry,
        points: takeBack,
        idempotencyKey: `REFUND:${c.id}:${reversed}`,
        sourceType: 'REFERRAL_COMMISSION',
        sourceId: c.id,
        note: full ? 'Order refunded' : 'Order partly refunded',
      });
      return true;
    });
    return moved ? takeBack : 0;
  }
}
