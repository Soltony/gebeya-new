import { Inject, Injectable } from '@nestjs/common';
import {
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '#core/application/ports/transaction.port.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { conflict, notFound, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  STAFF_DIRECTORY,
  type StaffDirectory,
} from '#modules/gebeya-core/application/staff-directory.port.js';
import {
  APPLICATION_STATUSES,
  DECLINABLE_STATUSES,
  localPhone,
  type ApplicationStatus,
} from '../domain/application.js';
import { ApplicationDecisions, type DecisionActor } from './application-decisions.service.js';
import { fileAnswers, labelsFrom } from './applicant.service.js';
import { RECOMMENDATION, evaluatePolicy, factsUsed } from './engine.js';
import {
  APPLICANT_NOTIFIER,
  APPLICATION_STORE,
  FACT_LOOKUP,
  OPTION_RESOLVER,
  type ApplicantNotifier,
  type ApplicationRecord,
  type ApplicationStore,
  type ApprovalOverrides,
  type EventRecord,
  type FactLookup,
  type FileRecord,
  type OptionResolver,
  type ResolvedOption,
} from './onboarding.ports.js';
import type { FieldDef, Section } from './policy.js';
import { RegistrationPolicyService } from './registration-policy.service.js';
import { TestSignIn } from './test-sign-in.service.js';

/** Maker–checker entity type of a reviewer's approval (Merchants approvals). */
export const APPLICATION_ENTITY = 'MerchantApplication';

export type ApplicationItem = ApplicationRecord & { branchName: string | null };

export interface ApplicationDetail {
  application: ApplicationItem;
  files: FileRecord[];
  events: EventRecord[];
  /** The form the answers were given on: the evaluated version, else the current one. */
  form: { version: number; sections: Section[]; fields: FieldDef[] };
  choices: Record<string, ResolvedOption[]>;
  merchant: { id: string; name: string; status: string } | null;
  currentVersion: number;
  /** An approval goes to Merchants approvals for a second person. */
  dualControl: boolean;
  /** What an approval gives the merchant unless the reviewer chooses otherwise. */
  approvalDefaults: { bnplEnabled: boolean; merchantStatus: 'ACTIVE' | 'INACTIVE' };
  recommendation: 'APPROVE' | 'REVIEW' | 'DECLINE' | null;
  actions: {
    requestInfo: boolean;
    decline: boolean;
    approve: boolean;
    reevaluate: boolean;
    note: boolean;
  };
  /** DEV ONLY (ALLOW_SMS_BYPASS): no SMS went out; the merchant user's sign-in details can be shown. */
  testSignIn: boolean;
}

/** The PendingChange payload of a reviewer's approval: what the checker reads and applies. */
export interface ApprovalChangePayload {
  created: {
    name: string;
    applicationId: string;
    reference: string;
    phone: string;
    contactName: string | null;
    email: string | null;
    accountNumber: string | null;
    branchId: string | null;
    branchName: string | null;
    outcome: string | null;
    score: number | null;
    maxScore: number | null;
    policyVersion: number | null;
    unmet: string[];
    note: string | null;
    overrides: ApprovalOverrides;
  };
}

/** Staff: the applications queue, each application and the decisions on it. */
@Injectable()
export class ReviewService {
  constructor(
    private readonly policies: RegistrationPolicyService,
    @Inject(APPLICATION_STORE) private readonly store: ApplicationStore,
    @Inject(OPTION_RESOLVER) private readonly options: OptionResolver,
    @Inject(FACT_LOOKUP) private readonly facts: FactLookup,
    @Inject(APPLICANT_NOTIFIER) private readonly notifier: ApplicantNotifier,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    @Inject(STAFF_DIRECTORY) private readonly staff: StaffDirectory,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    private readonly decisions: ApplicationDecisions,
    private readonly testSignIns: TestSignIn,
    private readonly audit: BusinessAudit,
  ) {}

  /** Submitted applications (drafts only when asked for), newest first; branch staff see their branch's. */
  async list(
    actor: GebeyaActor,
    query: {
      status?: ApplicationStatus;
      outcome?: string;
      search?: string;
      page: number;
      pageSize: number;
    },
  ) {
    const statuses = query.status
      ? [query.status]
      : APPLICATION_STATUSES.filter((s) => s !== 'DRAFT');
    const { items, total } = await this.store.list({
      statuses,
      outcome: query.outcome,
      branchId: actor.branchId,
      search: query.search?.trim() || undefined,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return {
      items: await this.withBranchNames(items),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts: await this.store.countByStatus(actor.branchId),
    };
  }

  async detail(actor: GebeyaActor, id: string): Promise<ApplicationDetail> {
    const application = await this.load(actor, id);
    const current = await this.policies.current();
    const evaluated = application.policyVersion
      ? await this.policies.version(application.policyVersion)
      : null;
    const policy = evaluated?.config ?? current.policy;
    const [files, events, choices, [item], merchant] = await Promise.all([
      this.store.files(id),
      this.store.events(id),
      this.options.resolve(policy),
      this.withBranchNames([application]),
      application.merchantId ? this.store.merchant(application.merchantId) : null,
    ]);
    const canUpdate = actor.can('merchant-applications', 'update');
    const status = application.status;
    return {
      application: item ?? { ...application, branchName: null },
      files,
      events,
      form: {
        version: evaluated?.version ?? current.version,
        sections: policy.sections,
        fields: policy.fields,
      },
      choices,
      merchant,
      currentVersion: current.version,
      dualControl: current.policy.decision.dualControl,
      approvalDefaults: {
        bnplEnabled: current.policy.approval.bnplEnabled,
        merchantStatus: current.policy.approval.merchantStatus,
      },
      recommendation: application.evaluation
        ? RECOMMENDATION[application.evaluation.outcome]
        : null,
      actions: {
        requestInfo: canUpdate && status === 'IN_REVIEW',
        decline: canUpdate && (DECLINABLE_STATUSES as readonly string[]).includes(status),
        approve: canUpdate && status === 'IN_REVIEW',
        reevaluate: canUpdate && status === 'IN_REVIEW',
        note: canUpdate,
      },
      testSignIn: canUpdate && this.testSignIns.availableFor(application),
    };
  }

  async file(actor: GebeyaActor, id: string, fileId: string) {
    await this.load(actor, id);
    const found = await this.store.fileContent(id, fileId);
    if (!found) throw notFound('File not found.');
    return found;
  }

  /** Asks the applicant to change answers or documents; they resubmit, and it is evaluated again. */
  async requestInfo(actor: GebeyaActor, id: string, input: { message: string; fields: string[] }) {
    const application = await this.load(actor, id);
    if (application.status !== 'IN_REVIEW')
      throw refused('Information can be asked for while the application is in review.');
    const { policy } = await this.policies.current();
    const known = new Set(policy.fields.filter((f) => f.enabled).map((f) => f.key));
    const fields = [...new Set(input.fields)].filter((key) => known.has(key));
    const updated = await this.store.update(
      id,
      { status: 'INFO_REQUESTED', applicantMessage: input.message, requestedFields: fields },
      ['IN_REVIEW'],
    );
    if (!updated)
      throw conflict('This application was changed by someone else meanwhile. Reload it.');
    const who = await this.actorOf(actor);
    await this.store.addEvent(id, {
      type: 'INFO_REQUESTED',
      actorType: 'STAFF',
      actorId: actor.id,
      actorName: who.name,
      message: input.message,
      details: { fields },
    });
    const smsSent = await this.notifier.infoRequested(updated, input.message);
    await this.audit.log({
      actorId: actor.id,
      action: 'MERCHANT_APPLICATION_INFO_REQUESTED',
      entity: APPLICATION_ENTITY,
      entityId: id,
      details: { reference: application.reference, fields, smsSent },
    });
    return this.detail(actor, id);
  }

  async decline(actor: GebeyaActor, id: string, input: { reason: string }) {
    const application = await this.load(actor, id);
    if (!(DECLINABLE_STATUSES as readonly string[]).includes(application.status))
      throw refused('Only an application in review or waiting for information can be declined.');
    const { policy } = await this.policies.current();
    await this.decisions.decline(application, {
      from: DECLINABLE_STATUSES,
      actor: await this.actorOf(actor),
      policy,
      reason: input.reason,
      reasons: [],
    });
    return this.detail(actor, id);
  }

  /**
   * Approves: with dual control, the approval waits in Merchants approvals for
   * a second person (who cannot be this reviewer); without it, the merchant is
   * created now.
   */
  async approve(
    actor: GebeyaActor,
    id: string,
    input: { note?: string | null; overrides: ApprovalOverrides },
  ) {
    const application = await this.load(actor, id);
    if (application.status !== 'IN_REVIEW')
      throw refused('Only an application in review can be approved.');
    const { policy } = await this.policies.current();
    const who = await this.actorOf(actor);
    const note = input.note?.trim() || null;
    if (!policy.decision.dualControl) {
      await this.decisions.approve(application, {
        from: ['IN_REVIEW'],
        actor: who,
        policy,
        overrides: input.overrides,
        details: { note },
      });
      return this.detail(actor, id);
    }

    const [item] = await this.withBranchNames([
      { ...application, branchId: input.overrides.branchId ?? application.branchId },
    ]);
    const payload: ApprovalChangePayload = {
      created: {
        name: application.businessName ?? application.reference,
        applicationId: id,
        reference: application.reference,
        phone: localPhone(application.phone),
        contactName: application.contactName,
        email: application.email,
        accountNumber:
          typeof application.answers.accountNumber === 'string'
            ? application.answers.accountNumber
            : null,
        branchId: item?.branchId ?? null,
        branchName: item?.branchName ?? null,
        outcome: application.outcome,
        score: application.score,
        maxScore: application.evaluation?.maxScore ?? null,
        policyVersion: application.policyVersion,
        // Requirements only: a points-only rule not met is no reason to hesitate.
        unmet:
          application.evaluation?.rules
            .filter((r) => r.status === 'NOT_MET' && r.onFail !== 'NONE')
            .map((r) => r.name) ?? [],
        note,
        overrides: input.overrides,
      },
    };
    const change = await this.tx.run(async () => {
      const claimed = await this.store.update(id, { status: 'APPROVAL_PENDING' }, ['IN_REVIEW']);
      if (!claimed)
        throw conflict('This application was changed by someone else meanwhile. Reload it.');
      const submitted = await this.changes.submit({
        entityType: APPLICATION_ENTITY,
        entityId: id,
        changeType: 'CREATE',
        payload,
        createdById: actor.id,
      });
      await this.store.update(id, { pendingChangeId: submitted.id }, ['APPROVAL_PENDING']);
      await this.store.addEvent(id, {
        type: 'APPROVAL_SUBMITTED',
        actorType: 'STAFF',
        actorId: actor.id,
        actorName: who.name,
        message: note,
        details: { changeId: submitted.id, overrides: input.overrides },
      });
      return submitted;
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'MERCHANT_APPLICATION_APPROVAL_SUBMITTED',
      entity: APPLICATION_ENTITY,
      entityId: id,
      details: { reference: application.reference, changeId: change.id },
    });
    return this.detail(actor, id);
  }

  /** Evaluates again with the criteria in force and fresh facts (the status does not change). */
  async reevaluate(actor: GebeyaActor, id: string) {
    const application = await this.load(actor, id);
    if (application.status !== 'IN_REVIEW')
      throw refused('Only an application in review can be evaluated again.');
    const { version, policy } = await this.policies.current();
    const files = await this.store.files(id);
    const answers = { ...application.answers, ...fileAnswers(policy, files) };
    const choices = await this.options.resolve(policy);
    const facts = await this.facts.lookup({
      applicationId: id,
      phone: application.phone,
      answers,
      keys: factsUsed(policy),
    });
    const evaluation = evaluatePolicy(policy, answers, {
      facts,
      today: this.policies.today(),
      labelOf: labelsFrom(choices),
    });
    const updated = await this.store.update(
      id,
      {
        evaluation,
        outcome: evaluation.outcome,
        score: evaluation.score,
        policyVersion: version,
      },
      ['IN_REVIEW'],
    );
    if (!updated)
      throw conflict('This application was changed by someone else meanwhile. Reload it.');
    const who = await this.actorOf(actor);
    await this.store.addEvent(id, {
      type: 'REEVALUATED',
      actorType: 'STAFF',
      actorId: actor.id,
      actorName: who.name,
      details: {
        fromVersion: application.policyVersion,
        toVersion: version,
        previousOutcome: application.outcome,
        outcome: evaluation.outcome,
        previousScore: application.score,
        score: evaluation.score,
      },
    });
    return this.detail(actor, id);
  }

  /** DEV ONLY (ALLOW_SMS_BYPASS): the sign-in details the approval SMS would have carried. */
  async testSignIn(actor: GebeyaActor, id: string) {
    return this.testSignIns.issue(await this.load(actor, id), actor.id);
  }

  /** An internal note on the history (never shown to the applicant). */
  async note(actor: GebeyaActor, id: string, input: { message: string }) {
    await this.load(actor, id);
    const who = await this.actorOf(actor);
    await this.store.addEvent(id, {
      type: 'NOTE',
      actorType: 'STAFF',
      actorId: actor.id,
      actorName: who.name,
      message: input.message,
    });
    return this.detail(actor, id);
  }

  // ── Merchants approvals (the checker) ─────────────────────────────────────

  /** The checker approved a reviewer's approval: the merchant is created now. */
  async applyApproval(
    change: { id: string; entityId: string | null; payload: string; createdById: string },
    checkerId: string,
  ) {
    const payload = JSON.parse(change.payload) as Partial<ApprovalChangePayload>;
    const id = payload.created?.applicationId ?? change.entityId;
    const application = id ? await this.store.find(id) : null;
    if (!application) throw refused('The application no longer exists.');
    if (application.status !== 'APPROVAL_PENDING' || application.pendingChangeId !== change.id)
      throw refused('The application is no longer waiting for this approval.');
    const { policy } = await this.policies.current();
    await this.decisions.approve(application, {
      from: ['APPROVAL_PENDING'],
      actor: { type: 'STAFF', id: checkerId, name: await this.staff.displayName(checkerId) },
      policy,
      overrides: payload.created?.overrides ?? {},
      details: { changeId: change.id, approvalSubmittedBy: change.createdById },
    });
  }

  /** The checker rejected it: back in review, with the checker's reason on the history. */
  async rejectApproval(
    change: { id: string; entityId: string | null; rejectionReason: string | null },
    checkerId: string,
  ) {
    const application = change.entityId ? await this.store.find(change.entityId) : null;
    if (application?.status !== 'APPROVAL_PENDING' || application.pendingChangeId !== change.id)
      return;
    await this.store.update(application.id, { status: 'IN_REVIEW', pendingChangeId: null }, [
      'APPROVAL_PENDING',
    ]);
    await this.store.addEvent(application.id, {
      type: 'APPROVAL_REJECTED',
      actorType: 'STAFF',
      actorId: checkerId,
      actorName: await this.staff.displayName(checkerId),
      message: change.rejectionReason,
      details: { changeId: change.id },
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** The application, when the actor may see it (branch staff: their branch only). */
  private async load(actor: GebeyaActor, id: string): Promise<ApplicationRecord> {
    const application = await this.store.find(id);
    if (!application || (actor.branchId && application.branchId !== actor.branchId))
      throw notFound('Application not found.');
    return application;
  }

  private async actorOf(actor: GebeyaActor): Promise<DecisionActor> {
    return { type: 'STAFF', id: actor.id, name: await this.staff.displayName(actor.id) };
  }

  private async withBranchNames(items: ApplicationRecord[]): Promise<ApplicationItem[]> {
    const names = await this.store.branchNames(
      items.map((i) => i.branchId).filter((b): b is string => !!b),
    );
    return items.map((item) => ({
      ...item,
      branchName: item.branchId ? (names.get(item.branchId) ?? null) : null,
    }));
  }
}
