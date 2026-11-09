import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { conflict, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  describePointsConfig,
  describePointsConfigChanges,
  type PointsConfig,
} from '../domain/points-config.js';
import { DEFAULT_POINTS_CONFIG, parsePointsConfig } from './points-config.schema.js';
import { POINTS_STORE, type ConfigVersionRecord, type PointsStore } from './points.ports.js';

/** Maker–checker entity type of a change to the exchange rate and redemption policy. */
export const CONFIG_ENTITY = 'PointsConfiguration';
export const CONFIG_ENTITY_ID = 'current';
const CONFIG_NAME = 'Points exchange rate and redemption policy';

const VERSION_ZERO: ConfigVersionRecord = {
  version: 0,
  config: DEFAULT_POINTS_CONFIG,
  createdById: null,
  approvedById: null,
  createdAt: null,
};

/** Stored in PendingChange.payload. */
export interface ConfigChangePayload {
  original: { name: string; version: number; config: PointsConfig };
  updated: { name: string; config: PointsConfig; note: string | null };
  /** Old → new, in plain words, for the approval screen. */
  summary: string[];
}

/**
 * The global exchange rate and redemption policy. Changes apply from their
 * approval on: every redemption keeps the rate it used, so past redemptions
 * never change.
 */
@Injectable()
export class PointsConfigService {
  constructor(
    @Inject(POINTS_STORE) private readonly store: PointsStore,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    private readonly audit: BusinessAudit,
  ) {}

  async current(): Promise<ConfigVersionRecord> {
    return (await this.store.latestConfig()) ?? VERSION_ZERO;
  }

  history(): Promise<ConfigVersionRecord[]> {
    return this.store.listConfigVersions();
  }

  hasPendingChange(): Promise<boolean> {
    return this.changes.hasPending(CONFIG_ENTITY, CONFIG_ENTITY_ID);
  }

  async submitChange(
    actor: GebeyaActor,
    input: { config: unknown; note?: string | null },
  ): Promise<{ id: string; summary: string[] }> {
    const parsed = parsePointsConfig(input.config);
    if (!parsed.ok)
      throw refused('The points settings have problems to fix first.', {
        problems: parsed.problems,
      });
    if (await this.hasPendingChange())
      throw conflict('A change to the points settings is already waiting for approval.');
    const current = await this.current();
    const summary = describePointsConfigChanges(current.config, parsed.config);
    if (!summary.length) throw refused('Nothing has changed.');
    const note = input.note?.trim() || null;
    const payload: ConfigChangePayload = {
      original: { name: CONFIG_NAME, version: current.version, config: current.config },
      updated: { name: CONFIG_NAME, config: parsed.config, note },
      summary,
    };
    const change = await this.changes.submit({
      entityType: CONFIG_ENTITY,
      entityId: CONFIG_ENTITY_ID,
      changeType: 'UPDATE',
      payload,
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'POINTS_CONFIG_CHANGE_REQUESTED',
      entity: CONFIG_ENTITY,
      entityId: CONFIG_ENTITY_ID,
      details: { changeId: change.id, fromVersion: current.version, summary, note },
    });
    return { id: change.id, summary };
  }

  /** Publishes an approved change; refused when another version was published meanwhile. */
  async applyChange(
    payload: ConfigChangePayload,
    changeId: string,
    makerId: string,
    checkerId: string,
  ): Promise<ConfigVersionRecord> {
    const current = await this.current();
    if (payload.original.version !== current.version)
      throw refused(
        `The points settings changed after this request was made (version ${current.version} is now in force). Reject it and submit the change again.`,
      );
    const parsed = parsePointsConfig(payload.updated.config);
    if (!parsed.ok)
      throw refused(`This change can no longer be applied: ${parsed.problems.join('; ')}`);
    const published = await this.store.publishConfig({
      config: parsed.config,
      createdById: makerId,
      approvedById: checkerId,
      changeRequestId: changeId,
    });
    // Old and new values, who made and approved the change, and when: the audit trail of the rate.
    await this.audit.log({
      actorId: checkerId,
      action: 'POINTS_CONFIG_PUBLISHED',
      entity: CONFIG_ENTITY,
      entityId: String(published.version),
      details: {
        version: published.version,
        makerId,
        changeId,
        before: payload.original.config,
        after: parsed.config,
        settings: describePointsConfig(parsed.config),
      },
    });
    return published;
  }
}
