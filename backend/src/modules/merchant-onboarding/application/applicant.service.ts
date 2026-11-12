import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '#core/domain/errors/app-error.js';
import { decodeBase64, hasHiddenActiveExtension } from '#core/domain/uploads.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { conflict, notFound, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  EDITABLE_STATUSES,
  MAX_APPLICATION_BYTES,
  MAX_APPLICATION_FILES,
  SYSTEM_ACTOR,
  WITHDRAWABLE_STATUSES,
  cleanFileName,
  fileKindOf,
  isEditable,
  isOpen,
  sniffContentType,
  type ApplicationStatus,
} from '../domain/application.js';
import { ApplicationDecisions, type DecisionActor } from './application-decisions.service.js';
import {
  businessDay,
  declineReasons,
  evaluatePolicy,
  factsUsed,
  nextStep,
  normalizeAnswers,
  publicRequirements,
  shiftDay,
  validateAnswers,
  type Answers,
  type Evaluation,
  type LabelOf,
} from './engine.js';
import {
  APPLICANT_NOTIFIER,
  APPLICATION_STORE,
  FACT_LOOKUP,
  OPTION_RESOLVER,
  type ApplicantNotifier,
  type ApplicationRecord,
  type ApplicationStore,
  type FactLookup,
  type FileRecord,
  type OptionResolver,
  type ResolvedOption,
} from './onboarding.ports.js';
import {
  FILE_KIND_LABELS,
  MAX_FILE_MB,
  optionLabel,
  type FieldDef,
  type Localized,
  type RegistrationPolicy,
  type Section,
} from './policy.js';
import { RegistrationPolicyService } from './registration-policy.service.js';
import { TestSignIn } from './test-sign-in.service.js';

/** The form as applicants get it: questions, choices and the requirements they can read. */
export interface PublicForm {
  version: number;
  open: boolean;
  closedMessage: Localized;
  intro: RegistrationPolicy['intro'];
  /** The merchant terms, when written: read from the checkbox questions that link to them. */
  terms: RegistrationPolicy['terms'] | null;
  sections: Section[];
  fields: FieldDef[];
  choices: Record<string, ResolvedOption[]>;
  requirements: Array<{ id: string; message: Localized }>;
  reapplyAfterDays: number;
}

export interface ApplicantFile {
  id: string;
  fieldKey: string;
  fileName: string;
  contentType: string;
  size: number;
}

export interface ApplicantApplication {
  id: string;
  reference: string;
  status: ApplicationStatus;
  answers: Answers;
  files: ApplicantFile[];
  /** What a reviewer asked for, or why they declined. */
  message: string | null;
  requestedFields: string[];
  /** Requirements an automatic decline found unmet. */
  declineReasons: Localized[];
  createdAt: Date;
  updatedAt: Date;
  submittedAt: Date | null;
  decidedAt: Date | null;
}

export interface ApplicantState {
  application: ApplicantApplication | null;
  /** A new application can be started now. */
  canApply: boolean;
  /** The day a declined applicant may apply again (yyyy-mm-dd), while it is ahead. */
  reapplyFrom: string | null;
  /** DEV ONLY (ALLOW_SMS_BYPASS): no SMS went out; the approval's sign-in details can be shown. */
  testSignIn: boolean;
}

const SYSTEM: DecisionActor = { type: 'SYSTEM', id: SYSTEM_ACTOR, name: 'Automatic decision' };
/** Answers of one application, as JSON, at most this long. */
const MAX_ANSWERS_LENGTH = 100_000;

const toFile = (f: FileRecord): ApplicantFile => ({
  id: f.id,
  fieldKey: f.fieldKey,
  fileName: f.fileName,
  contentType: f.contentType,
  size: f.size,
});

/** Each file question's answer: the ids of the files uploaded for it. */
export function fileAnswers(policy: RegistrationPolicy, files: readonly FileRecord[]): Answers {
  const answers: Answers = {};
  for (const field of policy.fields) {
    if (field.type !== 'file') continue;
    const ids = files.filter((f) => f.fieldKey === field.key).map((f) => f.id);
    answers[field.key] = ids.length ? ids : null;
  }
  return answers;
}

/** Choice labels from the resolved options (branch names, categories, list items). */
export function labelsFrom(choices: Record<string, ResolvedOption[]>): LabelOf {
  return (field, value) =>
    (field && choices[field.key]?.find((o) => o.value === value)?.label.en) ??
    optionLabel(field, value);
}

const optionValues = (choices: Record<string, ResolvedOption[]>) =>
  Object.fromEntries(Object.entries(choices).map(([key, list]) => [key, list.map((o) => o.value)]));

/**
 * The applicant's side (web shop, phone verified by a one-time code): one
 * application per phone at a time, saved as a draft, submitted, evaluated
 * against the policy in force and decided on its own or by staff.
 */
@Injectable()
export class ApplicantService {
  constructor(
    private readonly policies: RegistrationPolicyService,
    @Inject(APPLICATION_STORE) private readonly store: ApplicationStore,
    @Inject(OPTION_RESOLVER) private readonly options: OptionResolver,
    @Inject(FACT_LOOKUP) private readonly facts: FactLookup,
    @Inject(APPLICANT_NOTIFIER) private readonly notifier: ApplicantNotifier,
    private readonly decisions: ApplicationDecisions,
    private readonly testSignIns: TestSignIn,
    private readonly audit: BusinessAudit,
  ) {}

  async form(): Promise<PublicForm> {
    const { version, policy } = await this.policies.current();
    return {
      version,
      open: policy.open,
      closedMessage: policy.closedMessage,
      intro: policy.intro,
      terms: policy.terms.body.en ? policy.terms : null,
      sections: policy.sections,
      fields: policy.fields.filter((f) => f.enabled).map((f) => ({ ...f, internalNote: '' })),
      choices: await this.options.resolve(policy),
      requirements: publicRequirements(policy),
      reapplyAfterDays: policy.decision.reapplyAfterDays,
    };
  }

  async state(phone: string): Promise<ApplicantState> {
    const { policy } = await this.policies.current();
    const latest = await this.store.latestForPhone(phone);
    const reapplyFrom = await this.reapplyFrom(phone, policy, latest);
    const canApply =
      policy.open &&
      !reapplyFrom &&
      (!latest || (!isOpen(latest.status) && latest.status !== 'APPROVED'));
    if (!latest) return { application: null, canApply, reapplyFrom, testSignIn: false };
    const files = await this.store.files(latest.id);
    return {
      application: {
        id: latest.id,
        reference: latest.reference,
        status: latest.status,
        answers: { ...latest.answers, ...fileAnswers(policy, files) },
        files: files.map(toFile),
        message: latest.applicantMessage,
        requestedFields: latest.requestedFields,
        declineReasons: latest.declineReasons,
        createdAt: latest.createdAt,
        updatedAt: latest.updatedAt,
        submittedAt: latest.submittedAt,
        decidedAt: latest.decidedAt,
      },
      canApply,
      reapplyFrom,
      testSignIn: this.testSignIns.availableFor(latest),
    };
  }

  /** DEV ONLY (ALLOW_SMS_BYPASS): the sign-in details the approval SMS would have carried. */
  async testSignIn(phone: string) {
    const latest = await this.store.latestForPhone(phone);
    if (!latest) throw notFound('You have no application.');
    return this.testSignIns.issue(latest, phone);
  }

  /** Saves the answers (file questions excepted: their files are the answer). */
  async saveDraft(phone: string, raw: Record<string, unknown>): Promise<ApplicantState> {
    const { policy } = await this.policies.current();
    const application = await this.editable(phone, policy);
    const { answers } = normalizeAnswers(policy, raw);
    for (const field of policy.fields) if (field.type === 'file') delete answers[field.key];
    if (JSON.stringify(answers).length > MAX_ANSWERS_LENGTH)
      throw refused('The answers are too long to save.');
    const saved = await this.store.update(
      application.id,
      { answers, ...summaryOf(answers) },
      EDITABLE_STATUSES,
    );
    if (!saved) throw conflict('Your application changed in another window. Reload the page.');
    return this.state(phone);
  }

  async uploadFile(
    phone: string,
    input: { fieldKey: string; fileName: string; content: string },
  ): Promise<ApplicantFile> {
    const { policy } = await this.policies.current();
    const field = policy.fields.find(
      (f) => f.key === input.fieldKey && f.enabled && f.type === 'file',
    );
    if (!field) throw refused('This question does not take files.');
    const application = await this.editable(phone, policy);
    if (hasHiddenActiveExtension(input.fileName))
      throw refused(
        'The file name has more than one extension. Rename it so it ends in a single extension.',
      );
    const content = decodeBase64(input.content);
    if (!content) throw refused('The file could not be read. Choose it again.');
    if (content.length === 0) throw refused('The file is empty.');
    const limitMb = Math.min(field.maxSizeMb, MAX_FILE_MB);
    if (content.length > limitMb * 1024 * 1024)
      throw refused(`The file is larger than ${limitMb} MB.`, { limitMb });
    const contentType = sniffContentType(content);
    if (!contentType || !field.accept.includes(fileKindOf(contentType)))
      throw refused(`Upload ${field.accept.map((k) => FILE_KIND_LABELS[k]).join(' or ')}.`, {
        accept: field.accept,
      });
    const files = await this.store.files(application.id);
    if (files.filter((f) => f.fieldKey === field.key).length >= field.maxFiles)
      throw refused(
        field.maxFiles === 1
          ? 'This question takes one file: remove it first to upload another.'
          : `This question takes at most ${field.maxFiles} files: remove one first.`,
      );
    const total = files.reduce((sum, f) => sum + f.size, 0);
    if (files.length >= MAX_APPLICATION_FILES || total + content.length > MAX_APPLICATION_BYTES)
      throw refused('This application holds as many files as it can.');
    const saved = await this.store.addFile(application.id, {
      fieldKey: field.key,
      fileName: cleanFileName(input.fileName, contentType),
      contentType,
      content,
    });
    return toFile(saved);
  }

  async deleteFile(phone: string, fileId: string): Promise<void> {
    const latest = await this.store.latestForPhone(phone);
    if (!latest || !isEditable(latest.status))
      throw refused('Files can only be removed while you can change your application.');
    if (!(await this.store.deleteFile(latest.id, fileId))) throw notFound('File not found.');
  }

  async file(phone: string, fileId: string) {
    const latest = await this.store.latestForPhone(phone);
    const found = latest ? await this.store.fileContent(latest.id, fileId) : null;
    if (!found) throw notFound('File not found.');
    return found;
  }

  /**
   * Submits the application: every answer checked, then evaluated against the
   * policy in force. When the policy would decline it on requirements the
   * applicant can see, they are told first and confirm (or correct a mistake).
   */
  async submit(phone: string, input: { confirmDecline?: boolean }): Promise<ApplicantState> {
    const { version, policy } = await this.policies.current();
    const application = await this.store.latestForPhone(phone);
    if (!application || !isEditable(application.status))
      throw refused('There is no application to submit.');
    if (application.status === 'DRAFT' && !policy.open) throw refused(policy.closedMessage.en);

    const files = await this.store.files(application.id);
    const answers = { ...application.answers, ...fileAnswers(policy, files) };
    const choices = await this.options.resolve(policy);
    const today = this.policies.today();
    const { state, issues } = validateAnswers(policy, answers, {
      today,
      options: optionValues(choices),
    });
    if (issues.length) throw refused('Some answers need your attention.', { issues });

    const facts = await this.facts.lookup({
      applicationId: application.id,
      phone,
      answers: state.answers,
      keys: factsUsed(policy),
    });
    const evaluation = evaluatePolicy(policy, state.answers, {
      facts,
      today,
      labelOf: labelsFrom(choices),
    });
    const step = nextStep(evaluation, policy.decision);
    const reasons = declineReasons(evaluation, policy.decision);
    if (step === 'DECLINE' && reasons.length && !input.confirmDecline)
      throw refused('Your application does not meet these requirements.', {
        wouldDecline: true,
        reasons,
      });

    // Files of questions no longer asked are not kept.
    const kept = state.visible
      .filter((f) => f.type === 'file')
      .flatMap((f) => (state.answers[f.key] as string[] | null) ?? []);
    await this.store.deleteFilesExcept(application.id, kept);

    const resubmitted = application.status === 'INFO_REQUESTED';
    let submitted = await this.store.update(
      application.id,
      {
        status: 'IN_REVIEW',
        answers: withoutFiles(state.answers, policy),
        ...summaryOf(state.answers),
        policyVersion: version,
        evaluation,
        outcome: evaluation.outcome,
        score: evaluation.score,
        submittedAt: new Date(),
        applicantMessage: null,
        requestedFields: [],
        declineReasons: [],
      },
      EDITABLE_STATUSES,
    );
    if (!submitted) throw conflict('Your application changed in another window. Reload the page.');
    await this.store.addEvent(application.id, {
      type: resubmitted ? 'RESUBMITTED' : 'SUBMITTED',
      actorType: 'APPLICANT',
      actorId: phone,
      details: summaryOfEvaluation(evaluation, version, step),
    });
    await this.audit.log({
      actorId: phone,
      action: 'MERCHANT_APPLICATION_SUBMITTED',
      entity: 'MerchantApplication',
      entityId: application.id,
      details: {
        reference: application.reference,
        ...summaryOfEvaluation(evaluation, version, step),
      },
    });

    if (step === 'DECLINE') {
      await this.decisions.decline(submitted, {
        from: ['IN_REVIEW'],
        actor: SYSTEM,
        policy,
        reason: null,
        reasons,
      });
    } else if (step === 'APPROVE') {
      try {
        await this.decisions.approve(submitted, { from: ['IN_REVIEW'], actor: SYSTEM, policy });
      } catch (error) {
        // A refusal (the name was taken meanwhile, no such role…): a reviewer takes over.
        if (!(error instanceof AppError)) throw error;
        submitted = (await this.store.find(application.id)) ?? submitted;
        await this.store.addEvent(application.id, {
          type: 'NOTE',
          actorType: 'SYSTEM',
          actorId: SYSTEM_ACTOR,
          actorName: SYSTEM.name,
          message: `Automatic approval was not possible: ${error.message} A reviewer decides.`,
        });
        await this.notifier.received(submitted);
      }
    } else {
      await this.notifier.received(submitted);
    }
    return this.state(phone);
  }

  async withdraw(phone: string): Promise<ApplicantState> {
    const latest = await this.store.latestForPhone(phone);
    if (!latest || !(WITHDRAWABLE_STATUSES as readonly string[]).includes(latest.status))
      throw refused('There is no application you can withdraw.');
    const withdrawn = await this.store.update(
      latest.id,
      { status: 'WITHDRAWN' },
      WITHDRAWABLE_STATUSES,
    );
    if (!withdrawn) throw conflict('Your application changed meanwhile. Reload the page.');
    // A draft was never submitted: its documents are not kept.
    if (latest.status === 'DRAFT') await this.store.deleteFilesExcept(latest.id, []);
    await this.store.addEvent(latest.id, {
      type: 'WITHDRAWN',
      actorType: 'APPLICANT',
      actorId: phone,
    });
    await this.audit.log({
      actorId: phone,
      action: 'MERCHANT_APPLICATION_WITHDRAWN',
      entity: 'MerchantApplication',
      entityId: latest.id,
      details: { reference: latest.reference, from: latest.status },
    });
    return this.state(phone);
  }

  /** The application the applicant can change now, starting one when none is open. */
  private async editable(phone: string, policy: RegistrationPolicy): Promise<ApplicationRecord> {
    const latest = await this.store.latestForPhone(phone);
    if (latest && isOpen(latest.status)) {
      if (!isEditable(latest.status))
        throw refused('Your application is being reviewed: it cannot be changed now.');
      return latest;
    }
    if (!policy.open) throw refused(policy.closedMessage.en);
    if (latest?.status === 'APPROVED')
      throw refused('This phone number already has an approved merchant application.');
    const reapplyFrom = await this.reapplyFrom(phone, policy, latest);
    if (reapplyFrom) throw refused(`You can apply again from ${reapplyFrom}.`, { reapplyFrom });
    const created = await this.store.create(phone);
    await this.store.addEvent(created.id, {
      type: 'CREATED',
      actorType: 'APPLICANT',
      actorId: phone,
    });
    return created;
  }

  /** The day a declined applicant may apply again, while it is still ahead. */
  private async reapplyFrom(
    phone: string,
    policy: RegistrationPolicy,
    latest: ApplicationRecord | null,
  ): Promise<string | null> {
    const days = policy.decision.reapplyAfterDays;
    if (days <= 0 || (latest && isOpen(latest.status))) return null;
    const declined =
      latest?.status === 'DECLINED' ? latest : await this.store.lastDeclinedForPhone(phone);
    if (!declined?.decidedAt) return null;
    const from = shiftDay(businessDay(declined.decidedAt), days, 'days');
    return from > this.policies.today() ? from : null;
  }
}

/** Lists and search use these, copied from the answers. */
function summaryOf(answers: Answers) {
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
  return {
    businessName: text(answers.businessName, 200),
    contactName: text(answers.contactName, 200),
    email: text(answers.email, 200)?.toLowerCase() ?? null,
    branchId: text(answers.branchId, 64),
  };
}

function withoutFiles(answers: Answers, policy: RegistrationPolicy): Answers {
  const result: Answers = { ...answers };
  for (const field of policy.fields) if (field.type === 'file') delete result[field.key];
  return result;
}

function summaryOfEvaluation(evaluation: Evaluation, version: number, step: string) {
  return {
    policyVersion: version,
    outcome: evaluation.outcome,
    score: evaluation.score,
    nextStep: step,
    unmet: evaluation.rules.filter((r) => r.status === 'NOT_MET').map((r) => r.id),
  };
}
