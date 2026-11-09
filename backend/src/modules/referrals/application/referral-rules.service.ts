import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { conflict, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import { describeChanges, describeRules, type ReferralRules } from '../domain/referral-rules.js';
import { DEFAULT_RULES, parseRules } from './referral-rules.schema.js';
import {
  REFERRAL_STORE,
  type ReferralStore,
  type RuleSetRecord,
  type RuleSetSummary,
} from './referral.ports.js';

/** Maker–checker entity type of a change to the earning rules. */
export const RULES_ENTITY = 'ReferralRuleSet';
/** There is one rule set: its changes all name this entity id. */
export const RULES_ENTITY_ID = 'current';
const RULES_NAME = 'Referral earning rules';

/** Before the first approved change: the built-in rules, switched off. */
const VERSION_ZERO: RuleSetRecord = {
  version: 0,
  rules: DEFAULT_RULES,
  createdById: null,
  approvedById: null,
  createdAt: null,
};

/** Stored in PendingChange.payload: the version the maker started from and the new rules. */
export interface RulesChangePayload {
  original: { name: string; version: number; config: ReferralRules };
  updated: { name: string; config: ReferralRules; note: string | null };
  /** For the approval screen: what changes, in plain words. */
  summary: string[];
}

/** Reads the earning rules in force, and changes them through maker–checker. */
@Injectable()
export class ReferralRulesService {
  constructor(
    @Inject(REFERRAL_STORE) private readonly store: ReferralStore,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    private readonly audit: BusinessAudit,
  ) {}

  /** The rules in force: version 0 (switched off) until a change is approved. */
  async current(): Promise<RuleSetRecord> {
    return (await this.store.latestRules()) ?? VERSION_ZERO;
  }

  /** The rules an order placed under `version` follows. */
  atVersion(version: number): Promise<RuleSetRecord | null> {
    return version === 0 ? Promise.resolve(VERSION_ZERO) : this.store.rulesVersion(version);
  }

  history(): Promise<RuleSetSummary[]> {
    return this.store.listRuleVersions();
  }

  hasPendingChange(): Promise<boolean> {
    return this.changes.hasPending(RULES_ENTITY, RULES_ENTITY_ID);
  }

  /** Submits new rules for approval; they take effect when another person approves them. */
  async submitChange(
    actor: GebeyaActor,
    input: { config: unknown; note?: string | null },
  ): Promise<{ id: string; summary: string[] }> {
    const parsed = parseRules(input.config);
    if (!parsed.ok)
      throw refused('The earning rules have problems to fix first.', { problems: parsed.problems });
    if (await this.hasPendingChange())
      throw conflict('A change to the earning rules is already waiting for approval.');

    const current = await this.current();
    const summary = describeChanges(current.rules, parsed.rules);
    if (!summary.length) throw refused('Nothing has changed.');
    const note = input.note?.trim() || null;
    const payload: RulesChangePayload = {
      original: { name: RULES_NAME, version: current.version, config: current.rules },
      updated: { name: RULES_NAME, config: parsed.rules, note },
      summary,
    };
    const change = await this.changes.submit({
      entityType: RULES_ENTITY,
      entityId: RULES_ENTITY_ID,
      changeType: 'UPDATE',
      payload,
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'REFERRAL_RULES_CHANGE_REQUESTED',
      entity: RULES_ENTITY,
      entityId: RULES_ENTITY_ID,
      details: { changeId: change.id, fromVersion: current.version, summary, note },
    });
    return { id: change.id, summary };
  }

  /**
   * Publishes an approved change. Refused when another version was published
   * after the maker started, which their change would silently undo.
   */
  async applyChange(
    payload: RulesChangePayload,
    changeId: string,
    makerId: string,
    checkerId: string,
  ): Promise<RuleSetRecord> {
    const current = await this.current();
    if (payload.original.version !== current.version)
      throw refused(
        `The earning rules changed after this request was made (version ${current.version} is now in force). Reject it and submit the change again.`,
      );
    const parsed = parseRules(payload.updated.config);
    if (!parsed.ok)
      throw refused(`This change can no longer be applied: ${parsed.problems.join('; ')}`);
    const published = await this.store.publishRules({
      rules: parsed.rules,
      createdById: makerId,
      approvedById: checkerId,
      changeRequestId: changeId,
    });
    await this.audit.log({
      actorId: checkerId,
      action: 'REFERRAL_RULES_PUBLISHED',
      entity: RULES_ENTITY,
      entityId: String(published.version),
      details: {
        version: published.version,
        makerId,
        changeId,
        rules: describeRules(parsed.rules),
      },
    });
    return published;
  }
}
