import { Inject, Injectable } from '@nestjs/common';
import {
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '#core/application/ports/transaction.port.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { conflict } from '#modules/gebeya-core/application/gebeya-error.js';
import type { ActorType, ApplicationStatus } from '../domain/application.js';
import { businessDay, shiftDay } from './engine.js';
import {
  APPLICANT_NOTIFIER,
  APPLICATION_STORE,
  MERCHANT_PROVISIONER,
  type ApplicantNotifier,
  type ApplicationRecord,
  type ApplicationStore,
  type ApprovalOverrides,
  type MerchantProvisioner,
} from './onboarding.ports.js';
import type { Localized, RegistrationPolicy } from './policy.js';

/** Who decides: a staff member, or the system applying the policy. */
export interface DecisionActor {
  type: ActorType;
  id: string;
  name: string | null;
}

const CHANGED_MEANWHILE = 'This application was changed by someone else meanwhile. Reload it.';

/**
 * The two decisions and their effects, whoever makes them: the policy on its
 * own at submission, a reviewer, or the checker of a reviewer's approval.
 */
@Injectable()
export class ApplicationDecisions {
  constructor(
    @Inject(APPLICATION_STORE) private readonly store: ApplicationStore,
    @Inject(MERCHANT_PROVISIONER) private readonly provisioner: MerchantProvisioner,
    @Inject(APPLICANT_NOTIFIER) private readonly notifier: ApplicantNotifier,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    private readonly audit: BusinessAudit,
  ) {}

  /**
   * Creates the merchant (and its user) and marks the application approved,
   * all or nothing; the applicant gets the sign-in details by SMS afterwards.
   */
  async approve(
    application: ApplicationRecord,
    input: {
      from: readonly ApplicationStatus[];
      actor: DecisionActor;
      policy: RegistrationPolicy;
      overrides?: ApprovalOverrides;
      details?: Record<string, unknown>;
    },
  ): Promise<ApplicationRecord> {
    const { actor } = input;
    const { updated, result } = await this.tx.run(async () => {
      const claimed = await this.store.update(
        application.id,
        {
          status: 'APPROVED',
          decidedAt: new Date(),
          decidedById: actor.id,
          pendingChangeId: null,
          applicantMessage: null,
          requestedFields: [],
        },
        input.from,
      );
      if (!claimed) throw conflict(CHANGED_MEANWHILE);
      const result = await this.provisioner.provision({
        application: claimed,
        policy: input.policy,
        overrides: input.overrides ?? {},
        actorId: actor.id,
      });
      const updated = await this.store.update(
        application.id,
        { merchantId: result.merchantId, userId: result.user?.id ?? null },
        ['APPROVED'],
      );
      await this.store.addEvent(application.id, {
        type: 'APPROVED',
        actorType: actor.type,
        actorId: actor.id,
        actorName: actor.name,
        details: {
          merchantId: result.merchantId,
          merchantName: result.merchantName,
          userCreated: !!result.user,
          ...input.details,
        },
      });
      return { updated: updated ?? claimed, result };
    });
    const smsSent = await this.notifier.approved(updated, result);
    await this.audit.log({
      actorId: actor.id,
      action: 'MERCHANT_APPLICATION_APPROVED',
      entity: 'MerchantApplication',
      entityId: application.id,
      details: {
        reference: application.reference,
        merchantId: result.merchantId,
        userId: result.user?.id ?? null,
        automatic: actor.type === 'SYSTEM',
        smsSent,
      },
    });
    return updated;
  }

  /**
   * Declines: with the reviewer's reason, or (automatic) with the
   * requirements not met that the policy lets the applicant see.
   */
  async decline(
    application: ApplicationRecord,
    input: {
      from: readonly ApplicationStatus[];
      actor: DecisionActor;
      policy: RegistrationPolicy;
      reason: string | null;
      reasons: Localized[];
    },
  ): Promise<ApplicationRecord> {
    const { actor } = input;
    const updated = await this.store.update(
      application.id,
      {
        status: 'DECLINED',
        decidedAt: new Date(),
        decidedById: actor.id,
        applicantMessage: input.reason,
        declineReasons: input.reasons,
        requestedFields: [],
      },
      input.from,
    );
    if (!updated) throw conflict(CHANGED_MEANWHILE);
    await this.store.addEvent(application.id, {
      type: 'DECLINED',
      actorType: actor.type,
      actorId: actor.id,
      actorName: actor.name,
      message: input.reason ?? (input.reasons.map((r) => r.en).join(' ') || null),
    });
    const days = input.policy.decision.reapplyAfterDays;
    const reapplyFrom = days > 0 ? shiftDay(businessDay(), days, 'days') : null;
    const smsSent = await this.notifier.declined(updated, reapplyFrom);
    await this.audit.log({
      actorId: actor.id,
      action: 'MERCHANT_APPLICATION_DECLINED',
      entity: 'MerchantApplication',
      entityId: application.id,
      details: { reference: application.reference, automatic: actor.type === 'SYSTEM', smsSent },
    });
    return updated;
  }
}
