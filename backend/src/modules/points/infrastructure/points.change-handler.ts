import { Injectable } from '@nestjs/common';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  ADJUSTMENT_ENTITY,
  AdjustmentService,
  type AdjustmentPayload,
} from '../application/adjustment.service.js';
import {
  CONFIG_ENTITY,
  PointsConfigService,
  type ConfigChangePayload,
} from '../application/points-config.service.js';

/**
 * Maker–checker for Points & Rewards: a new exchange rate and redemption
 * policy, and manual adjustments of a customer's points.
 */
@Injectable()
export class PointsChangeHandler implements ChangeHandler {
  readonly entityTypes = [CONFIG_ENTITY, ADJUSTMENT_ENTITY] as const;

  constructor(
    private readonly config: PointsConfigService,
    private readonly adjustments: AdjustmentService,
  ) {}

  async apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    const payload = JSON.parse(change.payload) as Partial<ConfigChangePayload & AdjustmentPayload>;
    if (change.entityType === CONFIG_ENTITY) {
      if (!payload.original || !payload.updated)
        throw refused('This change request is incomplete.');
      await this.config.applyChange(
        payload as ConfigChangePayload,
        change.id,
        change.createdById,
        context.actorId,
      );
      return;
    }
    if (!payload.created) throw refused('This change request is incomplete.');
    await this.adjustments.apply(
      payload as AdjustmentPayload,
      change.id,
      change.createdById,
      context.actorId,
    );
  }
}
