import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { forbidden, notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  STAFF_DIRECTORY,
  type StaffDirectory,
} from '#modules/gebeya-core/application/staff-directory.port.js';
import { scoreParameters, type ScoringParameterLike } from '#modules/loans/domain/scoring-rules.js';
import { customParameters } from '../domain/data-upload.js';
import { SCORING_STORE, type ScoringStore } from './scoring.ports.js';

type UploadView = { id: string; configId: string; uploadedBy: string } & Record<string, unknown>;
type ConfigView = { id: string; uploads?: UploadView[] } & Record<string, unknown>;

/** A draft parameter as the Scoring Engine sends it for a preview. */
const asParameter = (raw: unknown): ScoringParameterLike => {
  const param = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = typeof param['name'] === 'string' ? param['name'] : '';
  const rules = Array.isArray(param['rules']) ? (param['rules'] as Array<Record<string, unknown>>) : [];
  return {
    name,
    weight: Number(param['weight']) || 0,
    // Every rule reads its parameter's field, as approval stores it.
    rules: rules.map((rule) => ({
      field: name,
      condition: typeof rule['condition'] === 'string' ? rule['condition'] : '',
      value: typeof rule['value'] === 'string' || typeof rule['value'] === 'number' ? String(rule['value']) : '',
      score: Number(rule['score']) || 0,
    })),
  };
};

/**
 * Credit score engine and data provisioning (moved from the scoring and settings
 * routes). Changes go through the change requests (ScoringChangeHandler); this
 * serves the screen. Staff tied to a provider see only that provider.
 */
@Injectable()
export class ScoringUseCases {
  constructor(
    @Inject(SCORING_STORE) private readonly store: ScoringStore,
    @Inject(STAFF_DIRECTORY) private readonly staff: StaffDirectory,
    private readonly audit: BusinessAudit,
  ) {}

  private assertScope(actor: GebeyaActor, providerId: string | null) {
    if (!providerId) throw notFound('Not found.');
    if (actor.loanProviderId && actor.loanProviderId !== providerId) {
      throw forbidden('You can only see your own provider.');
    }
  }

  /** The engine screen: providers (scoped like settings), configs with uploads, parameters. */
  async engine(actor: GebeyaActor) {
    const data = await this.store.engineData(actor.loanProviderId ?? undefined);
    for (const provider of data.providers as Array<{ dataProvisioningConfigs?: ConfigView[] }>) {
      await this.withUploadDetails(provider.dataProvisioningConfigs ?? []);
    }
    return data;
  }

  async customParameters(actor: GebeyaActor, providerId: string) {
    this.assertScope(actor, providerId);
    const [columns, statementParameters] = await Promise.all([
      this.store.configColumns(providerId),
      this.store.statementParameters(),
    ]);
    return customParameters(columns, statementParameters);
  }

  /** The provider's current rules and the scoring change awaiting approval, if any. */
  async status(actor: GebeyaActor, providerId: string) {
    this.assertScope(actor, providerId);
    const [parameters, pending] = await Promise.all([
      this.store.currentParameters(providerId),
      this.store.pendingChanges('ScoringRules', [providerId]),
    ]);
    const change = pending[0];
    return {
      parameters,
      pending: change
        ? {
            id: change.id,
            createdAt: change.createdAt,
            submittedBy: await this.staff.displayName(change.createdById),
          }
        : null,
    };
  }

  /**
   * Saved configurations, newest first: version number, maker and checker, the products each was
   * applied to and the products it is in effect for (their latest assignment).
   */
  async history(actor: GebeyaActor, providerId: string) {
    this.assertScope(actor, providerId);
    const [history, latest] = await Promise.all([
      this.store.scoringHistory(providerId),
      this.store.latestAssignments(providerId),
    ]);
    const names = await this.names(
      history.flatMap((h) => [h.submittedById, h.approvedById]).filter((v): v is string => !!v),
    );
    return history.map((item, index) => ({
      ...item,
      version: history.length - index,
      submittedBy: item.submittedById ? (names.get(item.submittedById) ?? null) : null,
      approvedBy: item.approvedById ? (names.get(item.approvedById) ?? null) : null,
      activeProducts: item.appliedProducts
        .filter((p) => latest.get(p.productId) === item.id)
        .map((p) => p.product.name),
    }));
  }

  /** Scores sample values with a draft configuration: the evaluator loan eligibility uses. */
  simulate(
    actor: GebeyaActor,
    providerId: string,
    input: { parameters: unknown[]; values: Record<string, unknown> },
  ) {
    this.assertScope(actor, providerId);
    const parameters = input.parameters.map(asParameter);
    return scoreParameters(parameters, (field) => input.values[field]);
  }

  /**
   * Recorded credit decisions of loan requests, newest first, with the configuration version used.
   * They show customers' financial figures, so every lookup goes to the audit trail.
   */
  async decisions(
    actor: GebeyaActor,
    providerId: string,
    query: { borrower?: string; productId?: string; outcome?: 'approved' | 'declined'; page: number; limit: number },
  ) {
    this.assertScope(actor, providerId);
    // A phone number can be typed the local way (0911223344); borrowers are stored as 2519….
    const typed = query.borrower?.replace(/\s+/g, '') || undefined;
    const borrowerId = typed && /^0?9\d{8}$/.test(typed) ? `251${typed.slice(-9)}` : typed;
    const [{ items, total }, historyIds] = await Promise.all([
      this.store.decisions({
        providerId,
        borrowerId,
        productId: query.productId,
        isEligible: query.outcome ? query.outcome === 'approved' : undefined,
        page: query.page,
        limit: query.limit,
      }),
      this.store.historyIds(providerId),
    ]);
    await this.audit.log({
      actorId: actor.id,
      action: 'CREDIT_DECISIONS_VIEWED',
      entity: 'CreditScoreDecision',
      details: { providerId, borrowerId: borrowerId ?? null, productId: query.productId ?? null },
    });
    const versions = new Map(historyIds.map((id, index) => [id, index + 1]));
    return {
      items: items.map((item) => ({
        ...item,
        version: item.scoringConfigId ? (versions.get(item.scoringConfigId) ?? null) : null,
      })),
      total,
      page: query.page,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async configs(actor: GebeyaActor, providerId: string) {
    this.assertScope(actor, providerId);
    const configs = (await this.store.configs(providerId)) as ConfigView[];
    await this.withUploadDetails(configs);
    return configs;
  }

  async viewUpload(actor: GebeyaActor, uploadId: string, page: number, limit: number) {
    const upload = await this.store.findUploadUsage(uploadId);
    this.assertScope(actor, upload?.providerId ?? null);
    const { data, totalRows } = await this.store.uploadRows(uploadId, page, limit);
    return { data, page, limit, totalRows, totalPages: Math.ceil(totalRows / limit) };
  }

  /**
   * Uploads as the screen lists them: who uploaded (older rows hold a user id), whether their
   * removal is awaiting approval, and each config's uploads still awaiting approval.
   */
  private async withUploadDetails(configs: ConfigView[]) {
    const uploads = configs.flatMap((c) => c.uploads ?? []);
    const pending = await this.store.pendingChanges('DataProvisioningUpload', [
      ...configs.map((c) => c.id),
      ...uploads.map((u) => u.id),
    ]);
    const names = await this.names([
      ...uploads.map((u) => u.uploadedBy),
      ...pending.map((p) => p.createdById),
    ]);
    const removing = new Set(pending.filter((p) => p.changeType === 'DELETE').map((p) => p.entityId));
    for (const upload of uploads) {
      upload.uploadedBy = names.get(upload.uploadedBy) ?? upload.uploadedBy;
      upload['pendingDeletion'] = removing.has(upload.id);
    }
    for (const config of configs) {
      config['pendingUploads'] = pending
        .filter((p) => p.changeType === 'CREATE' && p.entityId === config.id)
        .map((p) => ({
          id: p.id,
          fileName: p.fileName ?? null,
          createdAt: p.createdAt,
          submittedBy: names.get(p.createdById) ?? p.createdById,
        }));
    }
  }

  /** Display names of staff ids (other values come back unchanged). */
  private async names(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const resolved = await Promise.all(
      unique.map(async (id) => [id, await this.staff.displayName(id)] as const),
    );
    return new Map(resolved);
  }
}
