import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  POLICY_ENTITY,
  RegistrationPolicyService,
  type PolicyChangePayload,
} from '../application/registration-policy.service.js';
import { APPLICATION_ENTITY, ReviewService } from '../application/review.service.js';

/**
 * Maker–checker (Merchants approvals) for merchant self-registration: a new
 * version of the form and criteria, and a reviewer's approval of an
 * application (the checker's approval creates the merchant).
 */
@Injectable()
export class MerchantOnboardingChangeHandler implements ChangeHandler {
  readonly entityTypes = [POLICY_ENTITY, APPLICATION_ENTITY] as const;

  constructor(
    private readonly policies: RegistrationPolicyService,
    private readonly reviews: ReviewService,
    private readonly prisma: PrismaService,
  ) {}

  async apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    if (change.entityType === POLICY_ENTITY) {
      const payload = JSON.parse(change.payload) as PolicyChangePayload;
      if (!payload.original || !payload.updated)
        throw refused('This change request is incomplete.');
      await this.policies.applyChange(payload, change.createdById, context.actorId);
      return;
    }
    await this.reviews.applyApproval(change, context.actorId);
  }

  async onReject(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    if (change.entityType !== APPLICATION_ENTITY) return;
    // The record was read before the rejection was saved: its reason is read now.
    const decided = await this.prisma.db.pendingChange.findUnique({
      where: { id: change.id },
      select: { rejectionReason: true },
    });
    await this.reviews.rejectApproval(
      { ...change, rejectionReason: decided?.rejectionReason ?? change.rejectionReason },
      context.actorId,
    );
  }
}
