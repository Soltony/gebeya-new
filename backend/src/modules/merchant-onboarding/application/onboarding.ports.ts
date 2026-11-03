import type {
  ActorType,
  ApplicationStatus,
  ContentType,
  EventType,
} from '../domain/application.js';
import type { Answers, Evaluation } from './engine.js';
import type { FactKey, Facts, Localized, RegistrationPolicy } from './policy.js';

// ── Policy versions ─────────────────────────────────────────────────────────

export interface PolicyVersion {
  version: number;
  config: RegistrationPolicy;
  note: string | null;
  publishedAt: Date;
  publishedById: string | null;
  approvedById: string | null;
}

export type PolicyVersionSummary = Omit<PolicyVersion, 'config'> & {
  publishedByName: string | null;
  approvedByName: string | null;
};

/** A change to the form and criteria waiting in Merchants approvals. */
export interface PendingPolicyChange {
  id: string;
  createdAt: Date;
  createdById: string;
  makerName: string | null;
  note: string | null;
}

export interface PolicyStore {
  /** The version in force (the newest), or null before the first is published. */
  current(): Promise<PolicyVersion | null>;
  find(version: number): Promise<PolicyVersion | null>;
  list(): Promise<PolicyVersionSummary[]>;
  pendingChange(): Promise<PendingPolicyChange | null>;
  /** Publishes the next version (the newest + 1). */
  publish(input: {
    config: RegistrationPolicy;
    note: string | null;
    publishedById: string;
    approvedById: string;
  }): Promise<PolicyVersion>;
}
export const POLICY_STORE = Symbol('MerchantRegistrationPolicyStore');

// ── Applications ────────────────────────────────────────────────────────────

export interface ApplicationRecord {
  id: string;
  reference: string;
  phone: string;
  status: ApplicationStatus;
  businessName: string | null;
  contactName: string | null;
  email: string | null;
  branchId: string | null;
  answers: Answers;
  policyVersion: number | null;
  evaluation: Evaluation | null;
  outcome: string | null;
  score: number | null;
  applicantMessage: string | null;
  declineReasons: Localized[];
  requestedFields: string[];
  pendingChangeId: string | null;
  merchantId: string | null;
  userId: string | null;
  submittedAt: Date | null;
  decidedAt: Date | null;
  decidedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ApplicationChanges = Partial<
  Omit<ApplicationRecord, 'id' | 'reference' | 'phone' | 'createdAt' | 'updatedAt'>
>;

export interface FileRecord {
  id: string;
  fieldKey: string;
  fileName: string;
  contentType: ContentType;
  size: number;
  createdAt: Date;
}

export interface EventRecord {
  id: string;
  type: EventType;
  actorType: ActorType;
  actorId: string | null;
  actorName: string | null;
  message: string | null;
  details: Record<string, unknown> | null;
  createdAt: Date;
}

export type NewEvent = Omit<EventRecord, 'id' | 'createdAt' | 'actorName' | 'message' | 'details'> &
  Partial<Pick<EventRecord, 'actorName' | 'message' | 'details'>>;

export interface ApplicationFilter {
  statuses?: readonly ApplicationStatus[];
  outcome?: string;
  /** Branch staff: their branch's applications only. */
  branchId?: string | null;
  /** Reference, business name, contact name, e-mail or phone. */
  search?: string;
  skip: number;
  take: number;
}

export interface ApplicationStore {
  /** A new draft with a unique reference. */
  create(phone: string): Promise<ApplicationRecord>;
  find(id: string): Promise<ApplicationRecord | null>;
  /** The phone's newest application, whatever its status. */
  latestForPhone(phone: string): Promise<ApplicationRecord | null>;
  /** The phone's newest declined application. */
  lastDeclinedForPhone(phone: string): Promise<ApplicationRecord | null>;
  countDeclinedForPhone(phone: string, exceptId: string): Promise<number>;
  /**
   * Applies changes only while the application is in one of `from` (null:
   * any status); null when it no longer is (someone else moved it first).
   */
  update(
    id: string,
    changes: ApplicationChanges,
    from: readonly ApplicationStatus[] | null,
  ): Promise<ApplicationRecord | null>;
  list(filter: ApplicationFilter): Promise<{ items: ApplicationRecord[]; total: number }>;
  countByStatus(branchId: string | null): Promise<Partial<Record<ApplicationStatus, number>>>;
  /** Branch names by id, for lists. */
  branchNames(ids: readonly string[]): Promise<Map<string, string>>;
  /** The merchant an approval created. */
  merchant(id: string): Promise<{ id: string; name: string; status: string } | null>;

  files(applicationId: string): Promise<FileRecord[]>;
  addFile(
    applicationId: string,
    file: { fieldKey: string; fileName: string; contentType: ContentType; content: Buffer },
  ): Promise<FileRecord>;
  fileContent(
    applicationId: string,
    fileId: string,
  ): Promise<{ file: FileRecord; content: Buffer } | null>;
  deleteFile(applicationId: string, fileId: string): Promise<boolean>;
  /** Removes the files of questions no longer asked; returns how many went. */
  deleteFilesExcept(applicationId: string, keepIds: readonly string[]): Promise<number>;

  addEvent(applicationId: string, event: NewEvent): Promise<void>;
  events(applicationId: string): Promise<EventRecord[]>;
}
export const APPLICATION_STORE = Symbol('MerchantApplicationStore');

// ── What the policy refers to elsewhere ─────────────────────────────────────

/** Looks up the facts criteria may test (policy.ts FACTS). */
export interface FactLookup {
  lookup(input: {
    applicationId: string;
    phone: string;
    answers: Answers;
    keys: ReadonlySet<FactKey>;
  }): Promise<Facts>;
}
export const FACT_LOOKUP = Symbol('MerchantApplicationFactLookup');

export interface ResolvedOption {
  value: string;
  label: Localized;
}

/** Choices of the questions whose choices come from elsewhere (branches, categories, lists). */
export interface OptionResolver {
  /** Every choice question's options, keyed by question; typed choices included. */
  resolve(policy: RegistrationPolicy): Promise<Record<string, ResolvedOption[]>>;
  /** What the builder offers: lists to pick from and the roles an approval may give. */
  builderOptions(): Promise<BuilderOptions>;
}
export const OPTION_RESOLVER = Symbol('MerchantRegistrationOptionResolver');

export interface BuilderOptions {
  productCategories: ResolvedOption[];
  branches: ResolvedOption[];
  districts: ResolvedOption[];
  referenceLists: Array<{ code: string; name: string; items: ResolvedOption[] }>;
  roles: string[];
}

// ── Effects of a decision ───────────────────────────────────────────────────

export interface ProvisionInput {
  application: ApplicationRecord;
  policy: RegistrationPolicy;
  /** Staff choices made when approving (they override the answers and the policy). */
  overrides: ApprovalOverrides;
  actorId: string;
}

export interface ApprovalOverrides {
  branchId?: string | null;
  bnplEnabled?: boolean;
  merchantStatus?: 'ACTIVE' | 'INACTIVE';
}

export interface ProvisionResult {
  merchantId: string;
  merchantName: string;
  /** The merchant user, when the policy creates one, with the password to send. */
  user: { id: string; phoneNumber: string; email: string; password: string } | null;
}

/** What the merchant user signs in with (the approval SMS carries it). */
export interface SignInDetails {
  phoneNumber: string;
  email: string;
  password: string;
}

/** Creates the merchant (and its user) for an approved application, in one transaction. */
export interface MerchantProvisioner {
  provision(input: ProvisionInput): Promise<ProvisionResult>;
  /**
   * Gives the merchant user an approval created a new temporary password, to
   * change at first sign-in; null when that user is gone or moved to another
   * merchant.
   */
  newPassword(userId: string, merchantId: string, actorId: string): Promise<SignInDetails | null>;
}
export const MERCHANT_PROVISIONER = Symbol('MerchantProvisioner');

/** SMS to applicants. Best effort: never throws, says whether the message went out. */
export interface ApplicantNotifier {
  received(application: ApplicationRecord): Promise<boolean>;
  infoRequested(application: ApplicationRecord, message: string): Promise<boolean>;
  approved(application: ApplicationRecord, result: ProvisionResult): Promise<boolean>;
  declined(application: ApplicationRecord, reapplyFrom: string | null): Promise<boolean>;
}
export const APPLICANT_NOTIFIER = Symbol('MerchantApplicantNotifier');
