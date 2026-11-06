import { Injectable } from '@nestjs/common';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  ReferralRulesService,
  RULES_ENTITY,
  type RulesChangePayload,
} from '../application/referral-rules.service.js';

/** Maker–checker for the referral program: a new version of the earning rules. */
@Injectable()
export class ReferralsChangeHandler implements ChangeHandler {
  readonly entityTypes = [RULES_ENTITY] as const;

  constructor(private readonly rules: ReferralRulesService) {}

  async apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    const payload = JSON.parse(change.payload) as RulesChangePayload;
    if (!payload?.original || !payload?.updated)
      throw refused('This change request is incomplete.');
    await this.rules.applyChange(payload, change.id, change.createdById, context.actorId);
  }
}
