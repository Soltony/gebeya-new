import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { conflict, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import { normalizeEthiopianPhone } from '#modules/telegram/domain/phone.js';
import { formatPoints } from '../domain/rate.js';
import {
  InsufficientPointsError,
  POINTS_STORE,
  type PointsStore,
  type TransactionRecord,
} from './points.ports.js';

/** Maker–checker entity type of a manual adjustment; the entity id is the customer. */
export const ADJUSTMENT_ENTITY = 'PointsAdjustment';

const MAX_ADJUSTMENT = 10_000_000;

/** Stored in PendingChange.payload. */
export interface AdjustmentPayload {
  created: {
    name: string;
    customerId: string;
    /** Positive adds, negative removes. */
    points: number;
    reason: string;
  };
}

/**
 * Exceptional, manual changes to a customer's available points. Each one is
 * approved by a second person and posted as one ADJUST ledger row carrying
 * the maker, the checker and the reason. Points can't be removed below zero.
 */
@Injectable()
export class AdjustmentService {
  constructor(
    @Inject(POINTS_STORE) private readonly store: PointsStore,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    private readonly audit: BusinessAudit,
  ) {}

  async submit(
    actor: GebeyaActor,
    input: { phone: string; points: number; reason: string },
  ): Promise<{ id: string }> {
    const customerId = normalizeEthiopianPhone(input.phone);
    if (!customerId) throw refused('Enter a valid Ethiopian mobile number, e.g. 0911223344.');
    if (!Number.isInteger(input.points) || input.points === 0)
      throw refused('Enter a whole number of points to add (or a negative number to remove).');
    if (Math.abs(input.points) > MAX_ADJUSTMENT)
      throw refused(`One adjustment can change at most ${formatPoints(MAX_ADJUSTMENT)}.`);
    const reason = input.reason.trim();
    if (reason.length < 5) throw refused('Give the reason for this adjustment.');
    if (input.points < 0) {
      const wallet = await this.store.findWallet(customerId);
      if (!wallet || wallet.availablePoints + input.points < 0)
        throw refused(
          `This would take the balance below zero: the customer has ${formatPoints(Math.max(0, wallet?.availablePoints ?? 0))} available.`,
        );
    }
    if (await this.changes.hasPending(ADJUSTMENT_ENTITY, customerId))
      throw conflict('An adjustment for this customer is already waiting for approval.');
    const payload: AdjustmentPayload = {
      created: {
        name: `${input.points > 0 ? 'Add' : 'Remove'} ${formatPoints(Math.abs(input.points))} for ${customerId}`,
        customerId,
        points: input.points,
        reason,
      },
    };
    const change = await this.changes.submit({
      entityType: ADJUSTMENT_ENTITY,
      entityId: customerId,
      changeType: 'CREATE',
      payload,
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'POINTS_ADJUSTMENT_REQUESTED',
      entity: ADJUSTMENT_ENTITY,
      entityId: customerId,
      details: { changeId: change.id, points: input.points, reason },
    });
    return { id: change.id };
  }

  /** Posts an approved adjustment; the guard is checked again at this moment. */
  async apply(
    payload: AdjustmentPayload,
    changeId: string,
    makerId: string,
    checkerId: string,
  ): Promise<TransactionRecord> {
    const { customerId, points, reason } = payload.created;
    if (points > 0) await this.store.ensureWallet(customerId);
    try {
      const { transaction, duplicate } = await this.store.post({
        customerId,
        type: 'ADJUST',
        points,
        idempotencyKey: `ADJUST:${changeId}`,
        sourceType: 'ADJUSTMENT',
        sourceId: changeId,
        note: reason,
        createdById: makerId,
        approvedById: checkerId,
      });
      if (!duplicate) {
        await this.audit.log({
          actorId: checkerId,
          action: 'POINTS_ADJUSTED',
          entity: ADJUSTMENT_ENTITY,
          entityId: customerId,
          details: { changeId, points, reason, makerId, reference: transaction.reference },
        });
      }
      return transaction;
    } catch (error) {
      if (error instanceof InsufficientPointsError)
        throw refused(
          `This would take the balance below zero: the customer has ${formatPoints(Math.max(0, error.balances.availablePoints))} available now.`,
        );
      throw error;
    }
  }
}
