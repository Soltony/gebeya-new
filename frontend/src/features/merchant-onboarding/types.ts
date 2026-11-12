import type { Answers, Evaluation } from './lib/engine';
import type { FieldDef, Localized, RegistrationPolicy, Section } from './lib/policy';

/** What the backend's merchant-onboarding module answers (dates as ISO strings). */

export type ApplicationStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'INFO_REQUESTED'
  | 'APPROVAL_PENDING'
  | 'APPROVED'
  | 'DECLINED'
  | 'WITHDRAWN';

export interface ResolvedOption {
  value: string;
  label: Localized;
}

// ── The applicant (web shop) ────────────────────────────────────────────────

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
  message: string | null;
  requestedFields: string[];
  declineReasons: Localized[];
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
}

export interface ApplicantState {
  application: ApplicantApplication | null;
  canApply: boolean;
  reapplyFrom: string | null;
  /** Development SMS bypass only (backend ALLOW_SMS_BYPASS): no SMS went out, the sign-in details can be shown. */
  testSignIn: boolean;
}

/** What the merchant user signs in with; shown on screen under the development SMS bypass only. */
export interface SignInDetails {
  phoneNumber: string;
  email: string;
  password: string;
}

// ── Staff ───────────────────────────────────────────────────────────────────

export interface ApplicationItem {
  id: string;
  reference: string;
  phone: string;
  status: ApplicationStatus;
  businessName: string | null;
  contactName: string | null;
  email: string | null;
  branchId: string | null;
  branchName: string | null;
  answers: Answers;
  policyVersion: number | null;
  evaluation: Evaluation | null;
  outcome: 'PASS' | 'REVIEW' | 'DECLINE' | null;
  score: number | null;
  applicantMessage: string | null;
  declineReasons: Localized[];
  requestedFields: string[];
  pendingChangeId: string | null;
  merchantId: string | null;
  userId: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationList {
  items: ApplicationItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: Partial<Record<ApplicationStatus, number>>;
}

export interface ApplicationFile {
  id: string;
  fieldKey: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
}

export type EventType =
  | 'CREATED'
  | 'SUBMITTED'
  | 'RESUBMITTED'
  | 'INFO_REQUESTED'
  | 'REEVALUATED'
  | 'NOTE'
  | 'APPROVAL_SUBMITTED'
  | 'APPROVAL_REJECTED'
  | 'APPROVED'
  | 'DECLINED'
  | 'WITHDRAWN';

export interface ApplicationEvent {
  id: string;
  type: EventType;
  actorType: 'APPLICANT' | 'STAFF' | 'SYSTEM';
  actorId: string | null;
  actorName: string | null;
  message: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface ApplicationDetail {
  application: ApplicationItem;
  files: ApplicationFile[];
  events: ApplicationEvent[];
  form: { version: number; sections: Section[]; fields: FieldDef[] };
  choices: Record<string, ResolvedOption[]>;
  merchant: { id: string; name: string; status: string } | null;
  currentVersion: number;
  dualControl: boolean;
  approvalDefaults: { bnplEnabled: boolean; merchantStatus: 'ACTIVE' | 'INACTIVE' };
  recommendation: 'APPROVE' | 'REVIEW' | 'DECLINE' | null;
  actions: {
    requestInfo: boolean;
    decline: boolean;
    approve: boolean;
    reevaluate: boolean;
    note: boolean;
  };
  /** Development SMS bypass only: no SMS went out, the merchant user's sign-in details can be shown. */
  testSignIn: boolean;
}

export interface BuilderOptions {
  productCategories: ResolvedOption[];
  branches: ResolvedOption[];
  districts: ResolvedOption[];
  referenceLists: Array<{ code: string; name: string; items: ResolvedOption[] }>;
  roles: string[];
}

export interface PendingPolicyChange {
  id: string;
  createdAt: string;
  createdById: string;
  makerName: string | null;
  note: string | null;
}

export interface PolicyState {
  current: { version: number; policy: RegistrationPolicy; publishedAt: string | null };
  pending: PendingPolicyChange | null;
  options: BuilderOptions;
}

export interface PolicyVersionSummary {
  version: number;
  note: string | null;
  publishedAt: string;
  publishedById: string | null;
  approvedById: string | null;
  publishedByName: string | null;
  approvedByName: string | null;
}

export interface PolicyVersion {
  version: number;
  config: RegistrationPolicy;
  note: string | null;
  publishedAt: string;
  publishedById: string | null;
  approvedById: string | null;
}

export interface ApproveRequest {
  note?: string | null;
  branchId?: string | null;
  bnplEnabled?: boolean;
  merchantStatus?: 'ACTIVE' | 'INACTIVE';
}
