import { Inject, Injectable } from '@nestjs/common';
import { format } from 'date-fns';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { BusinessClock } from '#modules/gebeya-core/application/business-clock.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { conflict, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import { businessDay } from './engine.js';
import {
  OPTION_RESOLVER,
  POLICY_STORE,
  type BuilderOptions,
  type OptionResolver,
  type PendingPolicyChange,
  type PolicyStore,
  type PolicyVersion,
  type PolicyVersionSummary,
} from './onboarding.ports.js';
import { DEFAULT_POLICY, parsePolicy, policySchema, type RegistrationPolicy } from './policy.js';

/** Maker–checker entity type of a change to the form and criteria. */
export const POLICY_ENTITY = 'MerchantRegistrationPolicy';
/** There is one policy: its changes all name this entity id. */
export const POLICY_ENTITY_ID = 'current';
const POLICY_NAME = 'Merchant registration form and criteria';

/** The policy in force: version 0 is the built-in template, closed. */
export interface CurrentPolicy {
  version: number;
  policy: RegistrationPolicy;
  publishedAt: Date | null;
}

/** Stored in PendingChange.payload: the version the maker started from and the new one. */
export interface PolicyChangePayload {
  original: { name: string; version: number; config: RegistrationPolicy };
  updated: { name: string; config: RegistrationPolicy; note: string | null };
}

/** Reads the published policy, and changes it through maker–checker. */
@Injectable()
export class RegistrationPolicyService {
  constructor(
    @Inject(POLICY_STORE) private readonly store: PolicyStore,
    @Inject(OPTION_RESOLVER) private readonly options: OptionResolver,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    private readonly clock: BusinessClock,
    private readonly audit: BusinessAudit,
  ) {}

  /** "Today" of the criteria: the simulated business date when one is set, else today in Addis Ababa. */
  today(): string {
    return this.clock.simulated ? format(this.clock.asOfDate(), 'yyyy-MM-dd') : businessDay();
  }

  async current(): Promise<CurrentPolicy> {
    const published = await this.store.current();
    if (published)
      return {
        version: published.version,
        policy: published.config,
        publishedAt: published.publishedAt,
      };
    return { version: 0, policy: policySchema.parse(DEFAULT_POLICY), publishedAt: null };
  }

  history(): Promise<PolicyVersionSummary[]> {
    return this.store.list();
  }

  pendingChange(): Promise<PendingPolicyChange | null> {
    return this.store.pendingChange();
  }

  version(version: number): Promise<PolicyVersion | null> {
    return this.store.find(version);
  }

  builderOptions(): Promise<BuilderOptions> {
    return this.options.builderOptions();
  }

  /** Problems the policy has with today's data: a role, branch or list that does not exist. */
  async referenceProblems(policy: RegistrationPolicy): Promise<string[]> {
    const options = await this.options.builderOptions();
    const problems: string[] = [];
    if (policy.approval.createUser && !options.roles.includes(policy.approval.roleName))
      problems.push(`There is no role named "${policy.approval.roleName}" for the merchant user`);
    if (
      policy.approval.defaultBranchId &&
      !options.branches.some((b) => b.value === policy.approval.defaultBranchId)
    )
      problems.push('The default branch does not exist (or is not active)');
    const lists = new Set(options.referenceLists.map((l) => l.code));
    for (const field of policy.fields) {
      if (field.options?.kind === 'referenceData' && !lists.has(field.options.typeCode))
        problems.push(
          `Question “${field.label.en}”: there is no reference data list "${field.options.typeCode}"`,
        );
    }
    return problems;
  }

  /** Submits a new version for approval (Merchants approvals); it takes effect when approved. */
  async submitChange(
    actor: GebeyaActor,
    input: { config: unknown; note?: string | null },
  ): Promise<{ id: string }> {
    const parsed = parsePolicy(input.config);
    if (!parsed.ok)
      throw refused('The form and criteria have problems to fix first.', {
        problems: parsed.problems,
      });
    const problems = await this.referenceProblems(parsed.policy);
    if (problems.length)
      throw refused('The form and criteria have problems to fix first.', { problems });
    if (await this.changes.hasPending(POLICY_ENTITY, POLICY_ENTITY_ID))
      throw conflict('A change to the form and criteria is already waiting for approval.');

    const current = await this.current();
    if (JSON.stringify(current.policy) === JSON.stringify(parsed.policy))
      throw refused('Nothing has changed.');
    const note = input.note?.trim() || null;
    const payload: PolicyChangePayload = {
      original: { name: POLICY_NAME, version: current.version, config: current.policy },
      updated: { name: POLICY_NAME, config: parsed.policy, note },
    };
    const change = await this.changes.submit({
      entityType: POLICY_ENTITY,
      entityId: POLICY_ENTITY_ID,
      changeType: 'UPDATE',
      payload,
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'MERCHANT_REGISTRATION_POLICY_CHANGE_REQUESTED',
      entity: POLICY_ENTITY,
      entityId: POLICY_ENTITY_ID,
      details: {
        changeId: change.id,
        fromVersion: current.version,
        open: parsed.policy.open,
        note,
      },
    });
    return { id: change.id };
  }

  /**
   * Publishes an approved change. Refused when another version was published
   * after the maker started (their change would silently undo it).
   */
  async applyChange(
    payload: PolicyChangePayload,
    makerId: string,
    checkerId: string,
  ): Promise<PolicyVersion> {
    const current = await this.current();
    if (payload.original.version !== current.version)
      throw refused(
        `The form and criteria changed after this request was made (version ${current.version} is now in force). Reject it and submit the change again.`,
      );
    const parsed = parsePolicy(payload.updated.config);
    if (!parsed.ok)
      throw refused(`This change can no longer be applied: ${parsed.problems.join('; ')}`);
    const problems = await this.referenceProblems(parsed.policy);
    if (problems.length)
      throw refused(`This change can no longer be applied: ${problems.join('; ')}`);
    const published = await this.store.publish({
      config: parsed.policy,
      note: payload.updated.note,
      publishedById: makerId,
      approvedById: checkerId,
    });
    await this.audit.log({
      actorId: checkerId,
      action: 'MERCHANT_REGISTRATION_POLICY_PUBLISHED',
      entity: POLICY_ENTITY,
      entityId: String(published.version),
      details: { version: published.version, makerId, open: parsed.policy.open },
    });
    return published;
  }
}
