/* eslint-disable */
// ─────────────────────────────────────────────────────────────────────────────
// GENERATED FILE — do not edit. Source: contracts/openapi.json (backend).
// Regenerate: npm run api:generate · Verify: npm run api:check
// ─────────────────────────────────────────────────────────────────────────────

/** Hash of the contract this file was generated from. */
export const CONTRACT_HASH = '2fb84f20d6d6b98a';

export interface ApprovalPolicyEntry {
  action: string;
  checkerPermissions: string[];
  required: boolean;
  resourceType: string;
}

export interface ApprovalRequest {
  action: string;
  after: Record<string, unknown> | null;
  before: Record<string, unknown> | null;
  canCancel: boolean;
  canDecide: boolean;
  changes: {
    after: unknown;
    before: unknown;
    field: string;
  }[];
  checker: {
    id: string;
    name: string;
  } | null;
  checkerComment: string | null;
  checkerPermissions: string[];
  createdAt: string;
  decidedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: string;
  id: string;
  maker: {
    id: string;
    name: string;
  };
  makerComment: string | null;
  resourceId: string | null;
  resourceType: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "EXPIRED" | "FAILED";
  summary: string;
  version: number;
}

export interface ApprovalSummary {
  inbox: number;
  mine: number;
}

export interface ApprovalTicket {
  action: string;
  approvalId: string;
  expiresAt: string;
  resourceId: string | null;
  resourceType: string;
  status: "PENDING";
  summary: string;
}

export interface AuditActivity {
  byCategory: {
    category: string;
    count: number;
  }[];
  denied: number;
  distinctActors: number;
  failures: number;
  topActions: {
    action: string;
    count: number;
  }[];
  total: number;
}

export interface AuditChange {
  fields: {
    after: unknown;
    before: unknown;
    field: string;
    redacted?: boolean;
  }[];
  operation: "create" | "update" | "delete" | "restore";
  proposed?: boolean;
  resourceId: string | null;
  resourceType: string;
}

export interface AuditCheckpoint {
  archiveRef: string | null;
  createdAt: string;
  createdBy: string | null;
  fromSeq: string | null;
  hash: string;
  id: string;
  kind: "ANCHOR" | "PURGE";
  recordCount: number;
  seq: string;
}

export interface AuditFacets {
  actions: {
    action: string;
    count: number;
  }[];
  resourceTypes: string[];
}

export interface AuditIntegrityReport {
  anchorsChecked: number;
  break: {
    id: string | null;
    reason: "UNSEALED" | "CHAIN_BROKEN" | "HASH_MISMATCH" | "ANCHOR_MISMATCH";
    seq: string;
  } | null;
  checked: number;
  durationMs: number;
  firstSeq: string | null;
  headHash: string | null;
  lastSeq: string | null;
  startsAfterPurge: {
    archiveRef: string | null;
    seq: string;
  } | null;
  status: "INTACT" | "BROKEN" | "EMPTY";
  verifiedAt: string;
}

export interface AuditLog {
  action: string;
  actorId: string | null;
  actorUsername: string | null;
  category: "AUTHENTICATION" | "AUTHORIZATION" | "DATA_ACCESS" | "DATA_CHANGE" | "FINANCIAL" | "SECURITY" | "SYSTEM";
  changes: Array<{
    fields: {
      after: unknown;
      before: unknown;
      field: string;
      redacted?: boolean;
    }[];
    operation: "create" | "update" | "delete" | "restore";
    proposed?: boolean;
    resourceId: string | null;
    resourceType: string;
  }>;
  correlationId: string | null;
  errorCode: string | null;
  hash: string | null;
  id: string;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
  outcome: "SUCCESS" | "FAILURE" | "DENIED";
  prevHash: string | null;
  resourceId: string | null;
  resourceType: string | null;
  seq: string;
  userAgent: string | null;
}

export interface ComplianceOverview {
  audit: {
    firstSeq: string | null;
    headHash: string | null;
    keyConfigured: boolean;
    lastSeq: string | null;
    newest: string | null;
    oldest: string | null;
    total: number;
    unsealed: number;
  };
  jobs: Array<{
    everyMs: number;
    lastError: string | null;
    lastFinishedAt: string | null;
    lastStartedAt: string | null;
    lastStatus: "success" | "failed" | "skipped" | null;
    name: string;
    nextRunAt: string | null;
  }>;
  lockout: {
    lockoutMinutes: number;
    maxFailedAttempts: number;
  };
  mfa: {
    requiredRoles: string[];
  };
  password: {
    changeOnFirstLogin: boolean;
    expiryWarningDays: number;
    historyCount: number;
    maxAgeDays: number;
    minAgeHours: number;
    minLength: number;
    requireDigit: boolean;
    requireLowercase: boolean;
    requireSymbol: boolean;
    requireUppercase: boolean;
  };
  retention: {
    enabled: boolean;
    intervalHours: number;
    policies: Array<{
      archive: boolean;
      basis: string | null;
      dataset: string;
      description: string;
      id: string;
      retentionDays: number;
    }>;
  };
  session: {
    absoluteHours: number;
    idleTimeoutMinutes: number;
    maxConcurrent: number;
    newDeviceAlerts: boolean;
  };
}

export interface DocumentFile {
  content: string;
  contentType: string;
  filename: string;
  size: number;
}

export interface DocumentSource {
  canSend: boolean;
  key: string;
}

export type ErrorCode = "INTERNAL_ERROR" | "VALIDATION_FAILED" | "BAD_REQUEST" | "NOT_FOUND" | "ROUTE_NOT_FOUND" | "METHOD_NOT_ALLOWED" | "CONFLICT" | "CONCURRENCY_CONFLICT" | "BUSINESS_RULE_VIOLATION" | "PAYLOAD_TOO_LARGE" | "UNSUPPORTED_MEDIA_TYPE" | "RATE_LIMITED" | "SERVICE_UNAVAILABLE" | "UNAUTHENTICATED" | "AUTH_INVALID_CREDENTIALS" | "AUTH_ACCOUNT_LOCKED" | "AUTH_ACCOUNT_DISABLED" | "AUTH_TOKEN_INVALID" | "AUTH_TOKEN_EXPIRED" | "AUTH_SESSION_EXPIRED" | "AUTH_SESSION_REVOKED" | "AUTH_REFRESH_TOKEN_INVALID" | "AUTH_REFRESH_TOKEN_REUSED" | "AUTH_MFA_INVALID_CODE" | "AUTH_MFA_CHALLENGE_INVALID" | "AUTH_MFA_TOO_MANY_ATTEMPTS" | "AUTH_MFA_METHOD_UNSUPPORTED" | "AUTH_EXTERNAL_TOKEN_INVALID" | "AUTH_EXTERNAL_IDENTITY_UNLINKED" | "AUTH_PROVIDER_UNAVAILABLE" | "AUTH_PASSWORD_CHANGE_INVALID" | "AUTH_PASSWORD_RESET_INVALID" | "AUTH_PASSWORD_RESET_CODE_INVALID" | "APPROVAL_NOT_PENDING" | "APPROVAL_SELF_DECISION" | "APPROVAL_ALREADY_PENDING" | "FORBIDDEN" | "SERVICE_AUTH_FAILED" | "PAYLOAD_ENCRYPTION_REQUIRED" | "PAYLOAD_DECRYPTION_FAILED" | "IDEMPOTENCY_KEY_MISSING" | "IDEMPOTENCY_KEY_INVALID" | "IDEMPOTENCY_IN_PROGRESS" | "IDEMPOTENCY_KEY_REUSED" | "EXTERNAL_SERVICE_ERROR" | "EXTERNAL_SERVICE_TIMEOUT" | "EXTERNAL_SERVICE_UNAVAILABLE";

export interface LookupOption {
  active: boolean;
  attributes: Record<string, string | number | boolean | null | null>;
  code: string;
  description: string | null;
  label: string;
  parentCode: string | null;
}

export interface Notification {
  archived: boolean;
  body: string;
  category: string;
  createdAt: string;
  id: string;
  link: string | null;
  params: Record<string, string | number | null | null> | null;
  read: boolean;
  readAt: string | null;
  senderName: string | null;
  severity: "INFO" | "SUCCESS" | "WARNING" | "CRITICAL";
  starred: boolean;
  template: string;
  threadKey: string | null;
  title: string;
  trashed: boolean;
}

export interface NotificationPreference {
  category: "APPROVAL" | "SECURITY" | "SYSTEM" | "ANNOUNCEMENT";
  email: boolean;
  inApp: boolean;
  inAppLocked: boolean;
}

export interface NotificationSummary {
  archived: number;
  categories: Record<string, {
    total: number;
    unread: number;
  }>;
  inbox: number;
  latest: Array<{
    archived: boolean;
    body: string;
    category: string;
    createdAt: string;
    id: string;
    link: string | null;
    params: Record<string, string | number | null | null> | null;
    read: boolean;
    readAt: string | null;
    senderName: string | null;
    severity: "INFO" | "SUCCESS" | "WARNING" | "CRITICAL";
    starred: boolean;
    template: string;
    threadKey: string | null;
    title: string;
    trashed: boolean;
  }>;
  starred: number;
  trash: number;
  unread: number;
}

export interface OptionSourceInfo {
  key: string;
  requiresVariant: boolean;
}

export interface PasswordPolicy {
  disallowCommon: boolean;
  disallowPersonalInfo: boolean;
  expiryWarningDays: number;
  historyCount: number;
  maxAgeDays: number;
  maxLength: number;
  minAgeHours: number;
  minLength: number;
  requireDigit: boolean;
  requireLowercase: boolean;
  requireSymbol: boolean;
  requireUppercase: boolean;
}

export interface PasswordReset {
  branchCode: string | null;
  createdAt: string;
  deletedAt: string | null;
  email: string;
  fullName: string;
  id: string;
  lastLoginAt: string | null;
  loanProviderId: string | null;
  merchantId: string | null;
  mfaEnabled: boolean;
  phoneNumber: string | null;
  roles: string[];
  smsSent: boolean;
  status: "ACTIVE" | "LOCKED" | "DISABLED" | "PENDING_ACTIVATION";
  updatedAt: string;
  username: string;
  version: number;
}

export interface PermissionDefinition {
  code: string;
  description: string | null;
}

export interface PersonalActivityEntry {
  action: string;
  actorUsername: string | null;
  byOther: boolean;
  category: string;
  changedFields: string[];
  errorCode: string | null;
  id: string;
  ipAddress: string | null;
  occurredAt: string;
  outcome: "SUCCESS" | "FAILURE" | "DENIED";
  resourceType: string | null;
  userAgent: string | null;
}

export interface PersonalActivityPage {
  items: Array<{
    action: string;
    actorUsername: string | null;
    byOther: boolean;
    category: string;
    changedFields: string[];
    errorCode: string | null;
    id: string;
    ipAddress: string | null;
    occurredAt: string;
    outcome: "SUCCESS" | "FAILURE" | "DENIED";
    resourceType: string | null;
    userAgent: string | null;
  }>;
  nextCursor: string | null;
}

export interface PersonalActivitySummary {
  changes: number;
  days: number;
  devices: number;
  failedSignIns: number;
  lastFailedSignInAt: string | null;
  signIns: number;
}

export interface PublicSettings {
  values: Record<string, string | number | boolean | null | null>;
}

export interface RecordOption {
  description: string | null;
  disabled: boolean;
  group: string | null;
  hint: string | null;
  label: string;
  value: string;
}

export interface ReferenceDataItem {
  active: boolean;
  attributes: Record<string, string | number | boolean | null | null>;
  code: string;
  createdAt: string;
  description: string | null;
  effective: boolean;
  id: string;
  label: string;
  labels: Record<string, string>;
  parentCode: string | null;
  sortOrder: number;
  typeCode: string;
  updatedAt: string;
  validFrom: string | null;
  validTo: string | null;
  version: number;
}

export interface ReferenceDataType {
  activeCount: number;
  attributes: Array<{
    key: string;
    label: string;
    options?: string[];
    required: boolean;
    type: "text" | "number" | "boolean" | "date" | "select";
  }>;
  code: string;
  createdAt: string;
  description: string | null;
  id: string;
  isSystem: boolean;
  itemCount: number;
  name: string;
  parentTypeCode: string | null;
  updatedAt: string;
  version: number;
}

export interface RetentionRun {
  dryRun: boolean;
  finishedAt: string | null;
  id: string;
  results: Array<{
    archived: number;
    archiveRef: string | null;
    cutoff: string;
    dataset: string;
    error: string | null;
    matched: number;
    notes: string | null;
    policy: string;
    purged: number;
    retentionDays: number;
  }>;
  startedAt: string;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  trigger: "SCHEDULED" | "MANUAL";
  triggeredBy: string | null;
}

export interface Role {
  code: string;
  createdAt: string;
  description: string | null;
  id: string;
  isSystem: boolean;
  name: string;
  permissions: string[];
  updatedAt: string;
  userCount: number;
  version: number;
}

export interface SentDocument {
  filename: string;
  size: number;
  subject: string;
  to: string;
}

export interface SettingDefinition {
  default: string | number | boolean | null | null;
  description: string | null;
  group: string;
  key: string;
  label: string;
  max: number | null;
  min: number | null;
  options: string[] | null;
  required: boolean;
  type: "string" | "text" | "number" | "boolean" | "select" | "email" | "url" | "color" | "image";
}

export interface Settings {
  definitions: Array<{
    default: string | number | boolean | null | null;
    description: string | null;
    group: string;
    key: string;
    label: string;
    max: number | null;
    min: number | null;
    options: string[] | null;
    required: boolean;
    type: "string" | "text" | "number" | "boolean" | "select" | "email" | "url" | "color" | "image";
  }>;
  groups: string[];
  values: Record<string, string | number | boolean | null | null>;
}

export interface SmsResult {
  sent: boolean;
}

export interface User {
  branchCode: string | null;
  createdAt: string;
  deletedAt: string | null;
  email: string;
  fullName: string;
  id: string;
  lastLoginAt: string | null;
  loanProviderId: string | null;
  merchantId: string | null;
  mfaEnabled: boolean;
  phoneNumber: string | null;
  roles: string[];
  status: "ACTIVE" | "LOCKED" | "DISABLED" | "PENDING_ACTIVATION";
  updatedAt: string;
  username: string;
  version: number;
}

export interface UserProfile {
  branchCode: string | null;
  createdAt: string;
  deletedAt: string | null;
  email: string;
  fullName: string;
  id: string;
  lastLoginAt: string | null;
  loanProviderId: string | null;
  merchantId: string | null;
  mfaEnabled: boolean;
  mfaMethod: string | null;
  mfaRequired: boolean;
  passwordChangedAt: string | null;
  passwordExpiresAt: string | null;
  permissions: string[];
  phoneNumber: string | null;
  roles: string[];
  status: "ACTIVE" | "LOCKED" | "DISABLED" | "PENDING_ACTIVATION";
  updatedAt: string;
  username: string;
  version: number;
}

/** Named DTO schemas by name: ApiSchemas['Role']. */
export interface ApiSchemas {
  ApprovalPolicyEntry: ApprovalPolicyEntry;
  ApprovalRequest: ApprovalRequest;
  ApprovalSummary: ApprovalSummary;
  ApprovalTicket: ApprovalTicket;
  AuditActivity: AuditActivity;
  AuditChange: AuditChange;
  AuditCheckpoint: AuditCheckpoint;
  AuditFacets: AuditFacets;
  AuditIntegrityReport: AuditIntegrityReport;
  AuditLog: AuditLog;
  ComplianceOverview: ComplianceOverview;
  DocumentFile: DocumentFile;
  DocumentSource: DocumentSource;
  ErrorCode: ErrorCode;
  LookupOption: LookupOption;
  Notification: Notification;
  NotificationPreference: NotificationPreference;
  NotificationSummary: NotificationSummary;
  OptionSourceInfo: OptionSourceInfo;
  PasswordPolicy: PasswordPolicy;
  PasswordReset: PasswordReset;
  PermissionDefinition: PermissionDefinition;
  PersonalActivityEntry: PersonalActivityEntry;
  PersonalActivityPage: PersonalActivityPage;
  PersonalActivitySummary: PersonalActivitySummary;
  PublicSettings: PublicSettings;
  RecordOption: RecordOption;
  ReferenceDataItem: ReferenceDataItem;
  ReferenceDataType: ReferenceDataType;
  RetentionRun: RetentionRun;
  Role: Role;
  SentDocument: SentDocument;
  SettingDefinition: SettingDefinition;
  Settings: Settings;
  SmsResult: SmsResult;
  User: User;
  UserProfile: UserProfile;
}

/** Every backend endpoint: "<METHOD> <path>" → params, query, body and response data. */
export interface ApiOperations {
  "GET /access-control/branch-users": {
    /** Branch staff (?branchId=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /access-control/branch-users": {
    /** Create a branch staff account */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /access-control/branch-users": {
    /** Update a branch staff account */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PATCH /access-control/branch-users": {
    /** Resend credentials / reset the password of a branch staff account */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /access-control/branch-users": {
    /** Delete a branch staff account (?id=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /access-control/me": {
    /** The signed-in user with role name, provider and module flags */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /access-control/pwned-password": {
    /** Whether a password appears in known breaches (k-anonymity range query) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /access-control/roles": {
    /** Roles with their module flags */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /access-control/users": {
    /** Staff accounts (scoped by provider / branch) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /access-control/users": {
    /** Create a staff account (credentials sent by SMS) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /access-control/users": {
    /** Update a staff account */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PATCH /access-control/users": {
    /** Resend the credentials SMS or reset the password */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /access-control/users": {
    /** Delete a staff account (?id=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /account/activity": {
    /** My recent activity: sign-ins, changes, security events */
    params: never;
    query: never;
    body: never;
    data: PersonalActivityPage;
    paginated: false;
  };
  "GET /account/activity/summary": {
    /** My activity figures for the last 30 days */
    params: never;
    query: never;
    body: never;
    data: PersonalActivitySummary;
    paginated: false;
  };
  "POST /account/mfa/disable": {
    /** Disable two-step verification (requires password) */
    params: never;
    query: never;
    body: {
      password: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /account/mfa/totp/confirm": {
    /** Confirm authenticator-app enrolment with a code */
    params: never;
    query: never;
    body: {
      code: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /account/mfa/totp/setup": {
    /** Start authenticator-app enrolment (returns secret + otpauth URI) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /account/password": {
    /** Change my password (ends my other sessions) */
    params: never;
    query: never;
    body: {
      currentPassword: string;
      newPassword: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /account/sessions": {
    /** My active sessions (devices) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /account/sessions/{id}": {
    /** Sign out one of my other sessions */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /account/sessions/revoke-others": {
    /** Sign out everywhere else */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /admin/applications": {
    /** Applications awaiting review */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /admin/applications": {
    /** Approve (disburse) or reject an application */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /admin/dashboard": {
    /** Dashboard figures: overall and per provider (admins), or the user’s provider */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /admin/data-fixes/repayment": {
    /** The July 2026 repayment data fix (dry run unless apply=true) */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /admin/providers": {
    /** All providers (admin layout) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /applications": {
    /** Open a loan application */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /applications/documents": {
    /** Upload a required document (form fields + base64 file from the BFF) */
    params: never;
    query: never;
    body: {
      fields?: Record<string, string>;
      files?: {
        content: string;
        field: string;
        fileName: string;
        mimeType: string;
      }[];
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /applications/submit": {
    /** Submit an application for review */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /approvals": {
    /** Approval requests: inbox (to decide), mine (submitted), history (decided by me), all */
    params: never;
    query: never;
    body: never;
    data: ApprovalRequest[];
    paginated: true;
  };
  "GET /approvals/{id}": {
    /** An approval request with its before/after diff */
    params: { id: string };
    query: never;
    body: never;
    data: ApprovalRequest;
    paginated: false;
  };
  "POST /approvals/{id}/approve": {
    /** Approve (checker ≠ maker); the change is applied immediately */
    params: { id: string };
    query: never;
    body: {
      comment?: string | null;
    };
    data: ApprovalRequest;
    paginated: false;
  };
  "POST /approvals/{id}/cancel": {
    /** Withdraw my pending request */
    params: { id: string };
    query: never;
    body: never;
    data: ApprovalRequest;
    paginated: false;
  };
  "POST /approvals/{id}/reject": {
    /** Reject with a reason (checker ≠ maker) */
    params: { id: string };
    query: never;
    body: {
      comment: string;
    };
    data: ApprovalRequest;
    paginated: false;
  };
  "GET /approvals/pending": {
    /** Pending requests for the given records (resource id → approval id); needs read access to that record type */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /approvals/policy": {
    /** Which actions require a checker (and who may decide them) */
    params: never;
    query: never;
    body: never;
    data: ApprovalPolicyEntry[];
    paginated: false;
  };
  "GET /approvals/summary": {
    /** Counters: waiting for me, and my own pending requests */
    params: never;
    query: never;
    body: never;
    data: ApprovalSummary;
    paginated: false;
  };
  "GET /audit-logs": {
    /** List audit records (paginated, filterable, searchable) */
    params: never;
    query: { page?: string; pageSize?: string; sort?: string; search?: string; "filter[id]"?: string; "filter[seq]"?: string; "filter[action]"?: string; "filter[actorUsername]"?: string; "filter[ipAddress]"?: string; "filter[category]"?: string; "filter[outcome]"?: string; "filter[actorId]"?: string; "filter[resourceType]"?: string; "filter[resourceId]"?: string; "filter[correlationId]"?: string; "filter[occurredAt]"?: string };
    body: never;
    data: AuditLog[];
    paginated: true;
  };
  "GET /audit-logs/{id}": {
    /** Get one audit record with its changes and chain link */
    params: { id: string };
    query: never;
    body: never;
    data: AuditLog;
    paginated: false;
  };
  "GET /audit-logs/activity": {
    /** Activity summary for a time window (totals, failures, top actions) */
    params: never;
    query: never;
    body: never;
    data: AuditActivity;
    paginated: false;
  };
  "GET /audit-logs/facets": {
    /** Recorded actions and resource types (for filter pickers) */
    params: never;
    query: never;
    body: never;
    data: AuditFacets;
    paginated: false;
  };
  "POST /auth/login": {
    /** Credential login → tokens or MFA challenge */
    params: never;
    query: never;
    body: {
      password: string;
      username: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /auth/logout": {
    /** End the current session (or all sessions) */
    params: never;
    query: never;
    body: {
      allSessions?: boolean;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /auth/me": {
    /** Current user with roles and effective permissions */
    params: never;
    query: never;
    body: never;
    data: UserProfile;
    paginated: false;
  };
  "POST /auth/mfa/verify": {
    /** Complete an MFA challenge (TOTP / SMS) */
    params: never;
    query: never;
    body: {
      challengeId: string;
      code: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /auth/password-policy": {
    /** Password rules (drives the live checklist in password forms) */
    params: never;
    query: never;
    body: never;
    data: PasswordPolicy;
    paginated: false;
  };
  "POST /auth/password/change": {
    /** Set a new password when sign-in requires it (expired or temporary password) */
    params: never;
    query: never;
    body: {
      changeToken: string;
      newPassword: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /auth/password/forgot": {
    /** Send a password reset code by SMS (default) or a reset link by e-mail (same answer whether or not the account exists) */
    params: never;
    query: never;
    body: {
      channel?: "sms" | "email";
      identifier: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /auth/password/reset": {
    /** Set a new password with a reset token (e-mailed link or verified SMS code) */
    params: never;
    query: never;
    body: {
      newPassword: string;
      token: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /auth/password/verify-code": {
    /** Exchange the SMS reset code for a single-use reset token (for password/reset) */
    params: never;
    query: never;
    body: {
      code: string;
      identifier: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /auth/session": {
    /** Validate and describe the current session */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /auth/token/exchange": {
    /** Exchange an external OIDC ID token for an AppCore session */
    params: never;
    query: never;
    body: {
      provider: string;
      token: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /auth/token/refresh": {
    /** Rotate the refresh token and issue a new access token */
    params: never;
    query: never;
    body: {
      refreshToken: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /bnpl/delivery-agreement": {
    /** The provider’s active delivery agreement (?providerId=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /bnpl/orders": {
    /** The borrower’s orders (?borrowerId= of the session) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /bnpl/orders": {
    /** Place a BNPL or direct order (optional referralCode; optional redeemPoints with a requestId) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /bnpl/orders": {
    /** Confirm delivery or cancel an order (an order paid entirely with points needs deliveryCode) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /bnpl/quote": {
    /** Price a basket as POST bnpl/orders will charge it (discounts included; optional paymentType, productId and redeemPoints take loyalty points off last) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower-auth/connect": {
    /** Validate a super-app token and start a borrower session */
    params: never;
    query: never;
    body: {
      superAppToken: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower-auth/dev-connect": {
    /** Development only: borrower session for DEV_BORROWER_ID */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower-auth/logout": {
    /** End the borrower session */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower-auth/me": {
    /** The borrower of the current session */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower-auth/token/refresh": {
    /** Rotate a borrower refresh token */
    params: never;
    query: never;
    body: {
      refreshToken: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/agreements": {
    /** Whether the borrower accepted the provider’s current terms */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower/agreements": {
    /** Record acceptance of the provider’s terms */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/applications/{id}": {
    /** An application with its document checklist (document upload page) */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/apply": {
    /** The apply page: provider with active products and taxes */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/dashboard": {
    /** Dashboard: providers with active products, loan history, taxes */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/eligibility": {
    /** Score and per-product limits with a provider (fresh, for the apply step) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower/eligibility/check": {
    /** Eligibility and limit for one product (the borrower of the session) */
    params: never;
    query: never;
    body: {
      productId: string;
      providerId: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/history": {
    /** Loan history with repayable totals */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower/loan-accounts": {
    /** The borrower’s accounts at the bank (core banking lookup by phone) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/loan-page": {
    /** The /loan page: shop, item detail or the dashboard (with its data) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/loans/{id}": {
    /** One of the borrower’s loans with its calculated repayment */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/phone-accounts": {
    /** Accounts linked to the borrower’s phone number */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower/phone-accounts": {
    /** Link an account (optionally making it the active one) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PATCH /borrower/phone-accounts": {
    /** Select the active account */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrower/phone-accounts/data-status": {
    /** Whether customer data is still being fetched (waits up to 20 s for it to land) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower/phone-accounts/fetch-customer": {
    /** Fetch customer info, then the statement figures in the background (provisioned as ExternalCustomerInfo for scoring) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /borrower/phone-accounts/fetch-statement": {
    /** Refresh the account’s statement figures for scoring (waits for the statement) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /borrowers/export": {
    /** Sample borrower data workbook (data export page) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /cbs/notifications": {
    /** Credit notifications received from the CBS */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /cbs/notifications/{id}/retry": {
    /** Retry collecting a credit notification */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /cbs/notifications/credit": {
    /** CBS credit notification for an NPL account */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /cbs/npl/delete": {
    /** Deletions from the CBS NPL list */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /cbs/npl/delete": {
    /** Remove accounts from the CBS NPL list */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /cbs/npl/stale": {
    /** Accounts on the CBS list that are no longer NPL here */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /cbs/npl/upload": {
    /** NPL list upload batches */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /cbs/npl/upload": {
    /** Push the NPL list to the CBS now */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /change-requests": {
    /** Submit a change for approval (entity permission checked) */
    params: never;
    query: never;
    body: {
      changeType: "CREATE" | "UPDATE" | "DELETE";
      entityId?: string;
      entityType: string;
      payload: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /change-requests/{id}/decision": {
    /** Approve (apply) or reject a pending change */
    params: { id: string };
    query: never;
    body: {
      approved: boolean;
      rejectionReason?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/general": {
    /** Pending provider, product, tax, scoring and settings changes */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/general/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/merchants": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/merchants/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/mine/merchant-portal": {
    /** The caller's own item, discount and location changes (pending or rejected) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/payments": {
    /**  */
    params: never;
    query: { page: string };
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/reversals": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /change-requests/reversals/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /compliance/audit/anchor": {
    /** Record the current chain head as an anchor */
    params: never;
    query: never;
    body: never;
    data: AuditCheckpoint;
    paginated: false;
  };
  "GET /compliance/audit/checkpoints": {
    /** Recent chain anchors and purge checkpoints */
    params: never;
    query: never;
    body: never;
    data: AuditCheckpoint[];
    paginated: false;
  };
  "POST /compliance/audit/verify": {
    /** Recompute the audit hash chain and check anchors */
    params: never;
    query: never;
    body: never;
    data: AuditIntegrityReport;
    paginated: false;
  };
  "POST /compliance/jobs/{name}/run": {
    /** Run a background job now */
    params: { name: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /compliance/overview": {
    /** Effective security, retention and audit-chain status */
    params: never;
    query: never;
    body: never;
    data: ComplianceOverview;
    paginated: false;
  };
  "GET /compliance/retention/preview": {
    /** Records each policy would remove now (no changes) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /compliance/retention/run": {
    /** Run every retention policy now (optionally as a dry run) */
    params: never;
    query: never;
    body: {
      dryRun?: boolean;
    };
    data: RetentionRun;
    paginated: false;
  };
  "GET /compliance/retention/runs": {
    /** Retention run history */
    params: never;
    query: never;
    body: never;
    data: RetentionRun[];
    paginated: true;
  };
  "GET /data-provisioning/providers/{id}/configs": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /data-provisioning/uploads/view": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /delivery-otp": {
    /** Send the delivery confirmation code by SMS */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /delivery-otp": {
    /** Verify the delivery confirmation code */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements": {
    /** Settlements, newest first, with counts and sums per status */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /discount-settlements": {
    /** Prepare one settlement per merchant with everything due up to the cut-off day; each waits for approval */
    params: never;
    query: never;
    body: {
      cutoffDate: string;
      merchantIds: string[];
      note?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/{id}": {
    /** One settlement with its discounts and what can be done */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /discount-settlements/{id}/payment": {
    /** Record the transfer the business team made (reference, value date, account): paid */
    params: { id: string };
    query: never;
    body: {
      note?: string | null;
      paidOn: string;
      paidToAccount: string;
      reference: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/{id}/statement": {
    /** The settlement statement as an Excel workbook */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /discount-settlements/{id}/void": {
    /** Void a settlement before it is paid: its discounts are due again */
    params: { id: string };
    query: never;
    body: {
      reason: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /discount-settlements/approve": {
    /** Approve settlements for payment (never one you prepared); each is approved or refused */
    params: never;
    query: never;
    body: {
      ids: string[];
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/due": {
    /** What each merchant is due for orders placed up to the cut-off day (?cutoffDate=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/export": {
    /** The settlements the filters cover as an Excel workbook (?status=APPROVED: the list to pay) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/lines": {
    /** The bank discounts on order lines, newest order first, with their count and sum */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/lines/export": {
    /** The bank discounts the filters cover, as an Excel workbook */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/overview": {
    /** Bank discounts per state, per merchant and per discount for orders placed in the period (?from=&to=&merchantId=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /discount-settlements/overview/export": {
    /** The overview as an Excel workbook (summary, by merchant, by discount) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /districts": {
    /** Districts with their branch counts */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /districts": {
    /**  */
    params: never;
    query: never;
    body: {
      name?: string;
      status?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /districts/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: {
      name?: string;
      status?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /districts/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /districts/branches": {
    /**  */
    params: never;
    query: { districtId: string };
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /districts/branches": {
    /**  */
    params: never;
    query: never;
    body: {
      districtId?: string;
      name?: string;
      status?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /districts/branches/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: {
      districtId?: string;
      name?: string;
      status?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /districts/branches/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /districts/branches/bulk": {
    /** Create branches from an Excel sheet (name, status) */
    params: never;
    query: never;
    body: {
      districtId?: string;
      fileBase64?: string;
      fileName?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /documents": {
    /** Record types the caller may print */
    params: never;
    query: never;
    body: never;
    data: DocumentSource[];
    paginated: true;
  };
  "GET /documents/{source}/{id}/pdf": {
    /** A record as a PDF document */
    params: { source: string; id: string };
    query: never;
    body: never;
    data: DocumentFile;
    paginated: false;
  };
  "POST /documents/{source}/{id}/send": {
    /** E-mail a record as a PDF attachment (needs documents:send) */
    params: { source: string; id: string };
    query: never;
    body: {
      message?: string;
      subject?: string;
      to: string;
      toName?: string;
    };
    data: SentDocument;
    paginated: false;
  };
  "POST /external/disbursement": {
    /** Send the loan’s pending disbursement (account and amount as recorded) to the bank */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /inventory": {
    /** Stock per combination and location (?itemId=&merchantId=&locationId=&lowOnly=1) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /inventory": {
    /** Apply a stock count for one item (not part of the item approval) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /inventory/movements": {
    /** Stock history, newest first (?itemId=&merchantId=&locationId=&orderId=&take=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/disbursement-control": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /lending/disbursement-control": {
    /** Switch all disbursements on or off (Super Admin) */
    params: never;
    query: never;
    body: {
      enabled: boolean;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /lending/products/{id}": {
    /** Direct product update (status toggle from the settings screen) */
    params: { id: string };
    query: never;
    body: {
      status: "Active" | "Disabled";
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /lending/products/{id}/eligibility-filter": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/products/{id}/loan-cycle": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/providers": {
    /** Loan providers with their products (scoped to the caller) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/providers/{id}/delivery-agreement": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /lending/providers/{id}/delivery-agreement": {
    /** Submit a new delivery agreement version for approval */
    params: { id: string };
    query: never;
    body: {
      content?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/providers/{id}/terms": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/settings": {
    /** Settings screen data: providers, products, uploads, terms, tax */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /lending/taxes": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /loans": {
    /** Take a loan (eligibility, ledger postings, schedule, disbursement request) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /manual-repayments": {
    /** Manual repayments (filters, paging and status summary as before) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /manual-repayments": {
    /** Key in an off-channel repayment (maker); posts only on approval */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /manual-repayments/{id}": {
    /** A manual repayment with its audit trail */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /manual-repayments/{id}/decision": {
    /** Approve (post) or reject a manual repayment (checker) */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /manual-repayments/{id}/reversal": {
    /** Request (maker) or decide (checker) the reversal of a posted repayment */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /manual-repayments/config": {
    /** Module policy (maker limit, receipts, notifications) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /manual-repayments/config": {
    /** Change the module policy (System Admin) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /manual-repayments/search": {
    /** Find a borrower loan and its payable balance */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /marketplace/items/{id}/images/{index}": {
    /** An item photo (?w=200|400|960, cacheable) */
    params: { id: string; index: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /marketplace/merchants/{id}/logo": {
    /** A merchant logo (cacheable) */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /merchant-onboarding/applications": {
    /** Applications (submitted ones unless ?status=DRAFT), with counts per status */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-onboarding/applications/{id}": {
    /** One application: answers, files, evaluation, history and what can be done */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-onboarding/applications/{id}/approve": {
    /** Approve: to Merchants approvals for a second person (dual control), else the merchant is created now */
    params: { id: string };
    query: never;
    body: {
      bnplEnabled?: boolean;
      branchId?: string | null;
      merchantStatus?: "ACTIVE" | "INACTIVE";
      note?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-onboarding/applications/{id}/decline": {
    /** Decline, with the reason the applicant reads (SMS) */
    params: { id: string };
    query: never;
    body: {
      reason: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-onboarding/applications/{id}/files/{fileId}": {
    /** A document or photo of the application (download) */
    params: { id: string; fileId: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-onboarding/applications/{id}/notes": {
    /** Add an internal note to the history */
    params: { id: string };
    query: never;
    body: {
      message: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-onboarding/applications/{id}/reevaluate": {
    /** Evaluate again with the criteria in force and fresh facts */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-onboarding/applications/{id}/request-info": {
    /** Ask the applicant to change answers or documents (SMS) */
    params: { id: string };
    query: never;
    body: {
      fields?: string[];
      message: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-onboarding/applications/{id}/test-sign-in": {
    /** Development SMS bypass only: a new temporary password for the merchant user of an approved application, shown instead of the SMS */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-onboarding/policy": {
    /** The form and criteria in force, a change waiting for approval and the builder’s lists */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchant-onboarding/policy": {
    /** Submit a new version of the form and criteria for approval */
    params: never;
    query: never;
    body: {
      config: Record<string, unknown>;
      note?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-onboarding/policy/versions": {
    /** Published versions, newest first */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-onboarding/policy/versions/{version}": {
    /** One published version */
    params: { version: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts": {
    /** Payouts, newest first, with counts and sums per status */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-payouts": {
    /** Prepare one payout per merchant with everything due up to the cut-off day; each waits for approval */
    params: never;
    query: never;
    body: {
      cutoffDate: string;
      merchantIds: string[];
      note?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/{id}": {
    /** One payout with its payments and what can be done */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/{id}/statement": {
    /** The payout statement as an Excel workbook */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-payouts/{id}/transfer": {
    /** Record the transfer the business team made (reference, value date, account): paid */
    params: { id: string };
    query: never;
    body: {
      note?: string | null;
      paidOn: string;
      paidToAccount: string;
      reference: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-payouts/{id}/void": {
    /** Void a payout before the money is transferred: its payments are due again */
    params: { id: string };
    query: never;
    body: {
      reason: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchant-payouts/approve": {
    /** Approve payouts for transfer (never one you prepared); each is approved or refused */
    params: never;
    query: never;
    body: {
      ids: string[];
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/due": {
    /** What each merchant is due for payments made up to the cut-off day (?cutoffDate=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/export": {
    /** The payouts the filters cover as an Excel workbook (?status=APPROVED: the list to pay) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/overview": {
    /** What customers paid on YagoutPay in the period, per state and per merchant (?from=&to=&merchantId=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/overview/export": {
    /** The overview as an Excel workbook (summary, by merchant) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/payments": {
    /** The payments customers made on YagoutPay, newest first, with their count and sum */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchant-payouts/payments/export": {
    /** The payments the filters cover, as an Excel workbook */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants": {
    /** Merchant records, for bank staff (branch users: their branch; merchant users: 403) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchants": {
    /** Create a merchant */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchants": {
    /** Update a merchant */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /merchants": {
    /** Delete a merchant (?id=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/categories": {
    /** Product categories (Branch page, item forms) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchants/categories": {
    /** Create a category */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchants/categories": {
    /** Update a category */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /merchants/categories": {
    /** Delete a category (?id=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/dashboard": {
    /** The merchant user’s sales dashboard */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/discount-rules": {
    /** Bank and merchant discounts with usage, and the options of the form (merchant users: theirs and the bank discounts reaching them) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchants/discount-rules": {
    /** Create a bank or merchant discount (submitted for approval) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchants/discount-rules": {
    /** Update a discount (submitted for approval; the owner never changes) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /merchants/discount-rules": {
    /** Delete a discount (?id=; submitted for approval) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/items": {
    /** Catalogue items (merchant users: their merchant) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchants/items": {
    /** Create an item (submitted for approval) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchants/items": {
    /** Update an item (submitted for approval) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /merchants/items": {
    /** Delete an item (?id=; submitted for approval) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/items/{id}/catalog": {
    /** An item as the shop shows it (admin item page) */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/options": {
    /** Merchants a picker may offer: id, name, bnplEnabled (merchant users: their own) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/orders": {
    /** Orders (merchant users: their merchant), filters and paging */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchants/orders": {
    /** Change an order’s status (confirm, ship, cancel) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/pending-changes": {
    /** The caller’s own catalogue changes awaiting approval or rejected (merchant portal) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /merchants/variants": {
    /** Variants of an item (?itemId=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /merchants/variants": {
    /** Create a variant */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /merchants/variants": {
    /** Update a variant */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /merchants/variants": {
    /** Delete a variant (?id=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /nib-push/callback": {
    /** The bank reports the result of a USSD push payment */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /nib-push/public-key": {
    /** Our public key, for the bank to encrypt callbacks */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /notifications": {
    /** List my notifications (folder, category, search, paging) */
    params: never;
    query: never;
    body: never;
    data: Notification[];
    paginated: true;
  };
  "GET /notifications/{id}": {
    /** One of my notifications */
    params: { id: string };
    query: never;
    body: never;
    data: Notification;
    paginated: false;
  };
  "POST /notifications/actions": {
    /** Bulk action: read, unread, star, unstar, archive, unarchive, trash, restore, delete */
    params: never;
    query: never;
    body: {
      action: "read" | "unread" | "star" | "unstar" | "archive" | "unarchive" | "trash" | "restore" | "delete";
      ids: string[];
    } | {
      action: "read" | "unread" | "star" | "unstar" | "archive" | "unarchive" | "trash" | "restore" | "delete";
      category?: string;
      folder: "inbox" | "unread" | "starred" | "archived" | "trash" | "all";
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /notifications/broadcast": {
    /** Send an announcement to everyone or to selected roles */
    params: never;
    query: never;
    body: {
      audience: "ALL" | "ROLES";
      body: string;
      link?: string | null;
      roles?: string[];
      severity?: "INFO" | "WARNING" | "CRITICAL";
      title: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /notifications/preferences": {
    /** My delivery channels per category */
    params: never;
    query: never;
    body: never;
    data: NotificationPreference[];
    paginated: false;
  };
  "PUT /notifications/preferences": {
    /** Save my delivery channels (security alerts stay on in-app) */
    params: never;
    query: never;
    body: {
      preferences: Array<{
        category: "APPROVAL" | "SECURITY" | "SYSTEM" | "ANNOUNCEMENT";
        email: boolean;
        inApp: boolean;
      }>;
    };
    data: NotificationPreference[];
    paginated: false;
  };
  "GET /notifications/summary": {
    /** Counters per folder/category and the latest messages (bell menu) */
    params: never;
    query: never;
    body: never;
    data: NotificationSummary;
    paginated: false;
  };
  "GET /npl-borrowers": {
    /** Borrowers flagged NPL with their unpaid loans */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /npl/status-update": {
    /** Flag borrowers past their provider’s NPL threshold now */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /options": {
    /** Option sources available to the caller */
    params: never;
    query: never;
    body: never;
    data: OptionSourceInfo[];
    paginated: false;
  };
  "GET /options/{source}": {
    /** Searchable, paginated options of a record source (permission checked per source) */
    params: { source: string };
    query: { locale?: string; parent?: string; values?: string; search?: string; pageSize?: string; page?: string };
    body: never;
    data: RecordOption[];
    paginated: true;
  };
  "POST /payments/callback": {
    /** Gateway confirmation of a BNPL repayment or direct order payment */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /payments/direct/initiate": {
    /** Gateway payment intent paying a direct (non-BNPL) order in full */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /payments/initiate": {
    /** Gateway payment intent for a loan repayment → { paymentToken, transactionId } */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /pending-payments": {
    /** Gateway payment intents awaiting confirmation (filters as before) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /pending-payments/direct": {
    /** Direct order payments awaiting confirmation */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /pending-payments/direct/resolve": {
    /** Submit a direct payment for resolution with its FT reference (maker) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /pending-payments/resolve": {
    /** Submit a pending payment for resolution with its FT reference (maker) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /permissions": {
    /** Permission catalogue (assignable permission codes) */
    params: never;
    query: never;
    body: never;
    data: PermissionDefinition[];
    paginated: false;
  };
  "POST /points/adjustments": {
    /** Submit a manual adjustment for approval */
    params: never;
    query: never;
    body: {
      phone: string;
      points: number;
      reason: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /points/config": {
    /** Submit a new exchange rate and redemption policy for approval */
    params: never;
    query: never;
    body: {
      config: Record<string, unknown>;
      note?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /points/config/history": {
    /** Every approved version of the exchange rate and redemption policy */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /points/me": {
    /** My points: available, pending, reserved, their Birr value and my history */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /points/overview": {
    /** Points outstanding and their value (the liability), and the settings in force */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /points/reconciliation": {
    /** Check every wallet against its ledger and every redemption against its order */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /points/transactions": {
    /** The ledger (?customerId=&type=&search=&page=&pageSize=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /points/wallets": {
    /** Wallets (?search=phone&page=&pageSize=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PATCH /reference-data/items/{id}": {
    /** Update an item (codes are permanent); 202 when it needs approval */
    params: { id: string };
    query: never;
    body: {
      active?: boolean;
      attributes?: Record<string, string | number | boolean | null | null>;
      description?: string | null;
      label?: string;
      labels?: Record<string, string>;
      parentCode?: string | null;
      sortOrder?: number;
      validFrom?: string | string | null;
      validTo?: string | string | null;
      version: number;
    };
    data: ReferenceDataItem;
    paginated: false;
  };
  "DELETE /reference-data/items/{id}": {
    /** Delete an item (its code is never reused); 202 when it needs approval */
    params: { id: string };
    query: never;
    body: never;
    data: ReferenceDataItem;
    paginated: false;
  };
  "GET /reference-data/lookups/{type}": {
    /** Options of a list for dropdowns (translated, effective items) */
    params: { type: string };
    query: never;
    body: never;
    data: LookupOption[];
    paginated: false;
  };
  "GET /reference-data/types": {
    /** Reference data lists */
    params: never;
    query: { page?: string; pageSize?: string; sort?: string; search?: string; "filter[isSystem]"?: string };
    body: never;
    data: ReferenceDataType[];
    paginated: true;
  };
  "POST /reference-data/types": {
    /** Create a list (with custom item attributes) */
    params: never;
    query: never;
    body: {
      attributes?: Array<{
        key: string;
        label: string;
        options?: string[];
        required?: boolean;
        type: "text" | "number" | "boolean" | "date" | "select";
      }>;
      code: string;
      description?: string | null;
      name: string;
      parentTypeCode?: string | null;
    };
    data: ReferenceDataType;
    paginated: false;
  };
  "GET /reference-data/types/{type}": {
    /** One list with its attribute definitions */
    params: { type: string };
    query: never;
    body: never;
    data: ReferenceDataType;
    paginated: false;
  };
  "PATCH /reference-data/types/{type}": {
    /** Update a list (requires the current version) */
    params: { type: string };
    query: never;
    body: {
      attributes?: Array<{
        key: string;
        label: string;
        options?: string[];
        required?: boolean;
        type: "text" | "number" | "boolean" | "date" | "select";
      }>;
      description?: string | null;
      name?: string;
      parentTypeCode?: string | null;
      version: number;
    };
    data: ReferenceDataType;
    paginated: false;
  };
  "DELETE /reference-data/types/{type}": {
    /** Delete an empty, non-system list */
    params: { type: string };
    query: never;
    body: never;
    data: ReferenceDataType;
    paginated: false;
  };
  "GET /reference-data/types/{type}/items": {
    /** Items of a list (paginated, searchable) */
    params: { type: string };
    query: { page?: string; pageSize?: string; sort?: string; search?: string; "filter[active]"?: string; "filter[parentCode]"?: string; "filter[code]"?: string };
    body: never;
    data: ReferenceDataItem[];
    paginated: true;
  };
  "POST /reference-data/types/{type}/items": {
    /** Add an item; 202 when it needs approval */
    params: { type: string };
    query: never;
    body: {
      active?: boolean;
      attributes?: Record<string, string | number | boolean | null | null>;
      code: string;
      description?: string | null;
      label: string;
      labels?: Record<string, string>;
      parentCode?: string | null;
      sortOrder?: number;
      validFrom?: string | string | null;
      validTo?: string | string | null;
    };
    data: ReferenceDataItem;
    paginated: false;
  };
  "GET /referrals/affiliates": {
    /** Affiliates (?status=&source=&search=&page=&pageSize=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /referrals/affiliates": {
    /** Add an affiliate (an agent) by the phone number of its customer account */
    params: never;
    query: never;
    body: {
      code?: string | null;
      name?: string | null;
      phone: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /referrals/affiliates/{id}": {
    /** One affiliate */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /referrals/affiliates/{id}/status": {
    /** Activate or deactivate an affiliate (immediate, audited) */
    params: { id: string };
    query: never;
    body: {
      reason?: string | null;
      status: "ACTIVE" | "INACTIVE";
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /referrals/earnings/run": {
    /** Process referred orders now, as the earnings job does every 5 minutes (also where it is not scheduled; audited) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /referrals/me": {
    /** My referral code, or whether I can get one, and how the program works */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /referrals/me/orders": {
    /** Orders placed with my code and the points they earn (?page=&pageSize=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /referrals/me/register": {
    /** Get my referral code (no approval needed) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /referrals/orders": {
    /** Referred orders and their points (?affiliateId=&status=&from=&to=&search=&page=&pageSize=); earningsJob: whether the earnings job runs on this server */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /referrals/overview": {
    /** The program at a glance (?from=&to= days, Addis Ababa): affiliates, referred orders, points earned, top affiliates, budget, and whether the earnings job runs on this server */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /referrals/rules": {
    /** The earning rules in force, their history and whether a change waits */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /referrals/rules": {
    /** Submit new earning rules for approval */
    params: never;
    query: never;
    body: {
      config: Record<string, unknown>;
      note?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /referrals/validate-code": {
    /** Check a referral code before placing an order */
    params: never;
    query: never;
    body: {
      code: string;
      paymentType: "DIRECT" | "BNPL";
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/aging-borrowers": {
    /** Overdue borrowers by aging class */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/collections": {
    /** Collections by provider and period */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/direct-payments": {
    /** Direct order payments */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/export": {
    /** The reports, or one of them, as an Excel workbook */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/income": {
    /** Income by component */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/loans": {
    /** The loan book */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/national-bank": {
    /** The National Bank return */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/provider-summary": {
    /** Per-provider summary */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/providers": {
    /** Providers the user may report on */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/subscriptions": {
    /** Borrower subscriptions */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reports/transactions": {
    /** Ledger transactions */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /reversals": {
    /** Failed disbursements and posted loans with their reversal state */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /reversals/cancel": {
    /** Request the cancellation of a loan or failed disbursement */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /reversals/reverse": {
    /** Request the reversal of a loan (applied once a checker approves) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /roles": {
    /** List roles (paginated, searchable) */
    params: never;
    query: { page?: string; pageSize?: string; sort?: string; search?: string; "filter[id]"?: string; "filter[isSystem]"?: string };
    body: never;
    data: Role[];
    paginated: true;
  };
  "POST /roles": {
    /** Create a role (only with permissions you hold); 202 when it needs approval */
    params: never;
    query: never;
    body: {
      code: string;
      description?: string | null;
      name: string;
      permissions: string[];
    };
    data: Role;
    paginated: false;
  };
  "GET /roles/{id}": {
    /** Get a role */
    params: { id: string };
    query: never;
    body: never;
    data: Role;
    paginated: false;
  };
  "PATCH /roles/{id}": {
    /** Update a role (requires the current version); 202 when it needs approval */
    params: { id: string };
    query: never;
    body: {
      description?: string | null;
      name?: string;
      permissions?: string[];
      version: number;
    };
    data: Role;
    paginated: false;
  };
  "DELETE /roles/{id}": {
    /** Delete a role (not system roles, not roles in use); 202 when it needs approval */
    params: { id: string };
    query: never;
    body: never;
    data: Role;
    paginated: false;
  };
  "GET /scoring/data-fetch-settings": {
    /** How customer info and statements are fetched for scoring */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /scoring/data-fetch-settings": {
    /** Change how customer data is fetched (saved directly, audit-logged) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/engine": {
    /** Credit score engine screen: providers, data types, parameters */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/providers/{id}/custom-parameters": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/providers/{id}/decisions": {
    /** Credit decisions of loan requests: score, breakdown, limit (audit-logged) */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/providers/{id}/history": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /scoring/providers/{id}/simulate": {
    /** Score sample values with draft rules (the evaluator eligibility uses) */
    params: { id: string };
    query: never;
    body: {
      parameters: Record<string, unknown>[];
      values: Record<string, unknown>;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/providers/{id}/status": {
    /** The current rules and the scoring change awaiting approval */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/statement-figures": {
    /** Saved statement figures of an account or a phone number (audit-logged) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /scoring/statement-parameters": {
    /** Statement parameters, with the changes awaiting approval */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /scoring/statement-parameters/preview": {
    /** Try a statement parameter on one account’s statement (audit-logged) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /settings": {
    /** Every setting with its definition and effective value */
    params: never;
    query: never;
    body: never;
    data: Settings;
    paginated: false;
  };
  "PATCH /settings": {
    /** Change settings (only the keys sent are touched) */
    params: never;
    query: never;
    body: {
      values: Record<string, string | number | boolean | null | null>;
    };
    data: Settings;
    paginated: false;
  };
  "GET /settings/public": {
    /** Settings every signed-in user may read (branding, formats) */
    params: never;
    query: never;
    body: never;
    data: PublicSettings;
    paginated: false;
  };
  "GET /shop": {
    /** Catalogue (search, category, merchant) with categories and merchants */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /shop/{id}": {
    /** One catalogue item, with the discounts on offer for it */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /shopper-auth/logout": {
    /** End the shopper session */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /shopper-auth/me": {
    /** The shopper of the current session */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /shopper-auth/otp": {
    /** Send a one-time sign-in code to a phone number */
    params: never;
    query: never;
    body: {
      phone: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /shopper-auth/token/refresh": {
    /** Rotate a shopper refresh token */
    params: never;
    query: never;
    body: {
      refreshToken: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /shopper-auth/verify": {
    /** Check the code and start a shopper session */
    params: never;
    query: never;
    body: {
      code: string;
      phone: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/campaigns": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/campaigns": {
    /**  */
    params: never;
    query: never;
    body: {
      customMessage?: string;
      name: string;
      scheduledAt?: unknown;
      scheduleType: "IMMEDIATE" | "SCHEDULED";
      targetCriteria: {
        customDateField?: "disbursedDate" | "dueDate";
        customDateFrom?: string;
        customDateTo?: string;
        loanAgeFrom?: number;
        loanAgeTo?: number;
        overdueFrom?: number;
        overdueTo?: number;
        productIds?: string[];
        providerIds?: string[];
        repaymentStatus?: "Paid" | "Unpaid";
      };
      templateId?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/campaigns/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/campaigns/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: {
      action: "cancel" | "process";
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/campaigns/preview": {
    /**  */
    params: never;
    query: never;
    body: {
      customDateField?: "disbursedDate" | "dueDate";
      customDateFrom?: string;
      customDateTo?: string;
      loanAgeFrom?: number;
      loanAgeTo?: number;
      overdueFrom?: number;
      overdueTo?: number;
      productIds?: string[];
      providerIds?: string[];
      repaymentStatus?: "Paid" | "Unpaid";
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/logs": {
    /** SMS history (filtered, paginated) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/logs": {
    /**  */
    params: never;
    query: never;
    body: {
      action: "resend-bulk";
      smsLogIds: string[];
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/logs/{id}/resend": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/preview": {
    /**  */
    params: never;
    query: never;
    body: {
      loanId?: string;
      templateContent?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/providers": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/send": {
    /**  */
    params: never;
    query: never;
    body: {
      customMessage?: string;
      loanId?: string;
      messageContent?: string;
      recipientName?: string;
      recipientPhone?: string;
      templateId?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/stats": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/templates": {
    /** SMS templates */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /sms/templates": {
    /**  */
    params: never;
    query: never;
    body: {
      content: string;
      description?: string;
      name: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /sms/templates/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PATCH /sms/templates/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: {
      content?: string;
      description?: string;
      isActive?: boolean;
      name?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /sms/templates/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /stock-locations": {
    /**  */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /stock-locations": {
    /** Request a new location (maker–checker) */
    params: never;
    query: never;
    body: {
      address?: string | null;
      branchId?: string | null;
      contactInfo?: string | null;
      name?: string;
      status?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /stock-locations/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: {
      address?: string | null;
      branchId?: string | null;
      contactInfo?: string | null;
      name?: string;
      status?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /stock-locations/{id}": {
    /**  */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/catalog": {
    /** Catalogue: items that can be paid for directly, categories, shops */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/catalog/{id}": {
    /** One catalogue item with its photos, options and stock */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/earn": {
    /** My points (first page of history) and my referral code */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/earn/orders": {
    /** Orders placed with my referral code (?page=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/earn/points": {
    /** My points history (?page=) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/earn/program": {
    /** Whether the referral program accepts codes and points can be spent at checkout (anyone: the shop shows its Earn page only then) */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/earn/register": {
    /** Get my referral code */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/earn/validate-code": {
    /** Check a referral code before placing an order */
    params: never;
    query: never;
    body: {
      code: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/merchant-application": {
    /** The phone's latest application and whether a new one can start */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "PUT /storefront/merchant-application": {
    /** Save the answers (starts a draft when none is open) */
    params: never;
    query: never;
    body: {
      answers: Record<string, unknown>;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/merchant-application/files": {
    /** Upload a document or photo for one question (base64) */
    params: never;
    query: never;
    body: {
      content: string;
      fieldKey: string;
      fileName: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/merchant-application/files/{fileId}": {
    /** One of the files of the application (download) */
    params: { fileId: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "DELETE /storefront/merchant-application/files/{fileId}": {
    /** Remove a file (while the application can be changed) */
    params: { fileId: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/merchant-application/form": {
    /** The application form, its choices and the requirements applicants see */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/merchant-application/submit": {
    /** Submit: every answer is checked and the criteria in force evaluated */
    params: never;
    query: never;
    body: {
      confirmDecline?: boolean;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/merchant-application/test-sign-in": {
    /** Development SMS bypass only: the approved application’s sign-in details (a new temporary password), shown instead of the SMS */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/merchant-application/withdraw": {
    /** Withdraw the open application */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/orders": {
    /** The shopper’s web shop orders, newest first */
    params: never;
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders": {
    /** Place an order with one merchant (paid on delivery, or right away with payNow; optional referralCode, and redeemPoints with a requestId) */
    params: never;
    query: never;
    body: {
      items: Array<{
        itemId: string;
        optionSelections?: {
          optionValueId: string;
        }[];
        quantity: number;
        variantId?: string | null;
      }>;
      payNow?: boolean | null;
      redeemPoints?: number | null;
      referralCode?: string | null;
      requestId?: string | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/orders/{id}": {
    /** One of the shopper’s orders */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders/{id}/cancel": {
    /** Cancel an order before it is delivered */
    params: { id: string };
    query: never;
    body: {
      reason?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders/{id}/confirm-delivery": {
    /** An order paid entirely with points: confirm the delivery with its code */
    params: { id: string };
    query: never;
    body: {
      code: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders/{id}/delivery-code": {
    /** An order paid entirely with points: send its delivery code by SMS */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /storefront/orders/{id}/pay": {
    /** The order with its payment state (polled while the PIN is entered) */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders/{id}/pay": {
    /** Start paying: a NIB USSD prompt to the shopper’s phone, or an attempt paid on YagoutPay’s page */
    params: { id: string };
    query: never;
    body: {
      method?: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders/customer-quote": {
    /** Price a cart for the signed-in shopper: their loyalty points, and the total with redeemPoints taken off last */
    params: never;
    query: never;
    body: {
      items: Array<{
        itemId: string;
        optionSelections?: {
          optionValueId: string;
        }[];
        quantity: number;
        variantId?: string | null;
      }>;
      redeemPoints?: number | null;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /storefront/orders/quote": {
    /** Price one merchant’s items exactly as the order would be placed */
    params: never;
    query: never;
    body: {
      items: Array<{
        itemId: string;
        optionSelections?: {
          optionValueId: string;
        }[];
        quantity: number;
        variantId?: string | null;
      }>;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /telegram/webhook": {
    /** Bot updates from Telegram */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/catalog": {
    /** Catalogue (items orderable from Telegram) */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/catalog/{id}": {
    /** One catalogue item */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/earn": {
    /** My points (first page of history) and my referral code */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/earn/orders": {
    /** Orders placed with my referral code (?page=) */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/earn/points": {
    /** My points history (?page=) */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/earn/register": {
    /** Get my referral code */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/earn/validate-code": {
    /** Check a referral code before ordering (body { code }) */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/me": {
    /** The Telegram user and their link to a borrower */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/orders": {
    /** The linked customer’s orders */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/orders": {
    /** Place an order */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/orders/{id}": {
    /** One order */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/orders/{id}/cancel": {
    /** Cancel an order */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/orders/{id}/confirm-delivery": {
    /** An order paid entirely with points: confirm the delivery with the code (body { code }) */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/orders/{id}/delivery-code": {
    /** An order paid entirely with points: send its delivery code by SMS */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /tg/orders/{id}/pay": {
    /** Payment status of an order */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/orders/{id}/pay": {
    /** Pay an order: body { method } is "nib" (NIB USSD push, the default) or "yagout" (YagoutPay’s page) */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "POST /tg/orders/quote": {
    /** Price a cart */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /users": {
    /** List users (scoped by the caller’s grant: all / branch / own); filter[deleted]=true lists the deleted ones */
    params: never;
    query: { page?: string; pageSize?: string; sort?: string; search?: string; "filter[id]"?: string; "filter[status]"?: string; "filter[branchCode]"?: string; "filter[loanProviderId]"?: string; "filter[mfaEnabled]"?: string; "filter[createdAt]"?: string; "filter[deleted]"?: string };
    body: never;
    data: User[];
    paginated: true;
  };
  "POST /users": {
    /** Create a user (transactional, idempotent, audited) */
    params: never;
    query: never;
    body: {
      branchCode?: string | null;
      email: string;
      fullName: string;
      loanProviderId?: string | null;
      merchantId?: string | null;
      password: string;
      phoneNumber?: string | null;
      roles: string[];
      username: string;
    };
    data: User;
    paginated: false;
  };
  "GET /users/{id}": {
    /** Get a user by id (ABAC: own / branch / any) */
    params: { id: string };
    query: never;
    body: never;
    data: User;
    paginated: false;
  };
  "PATCH /users/{id}": {
    /** Update a user (requires the current `version`, optimistic concurrency) */
    params: { id: string };
    query: never;
    body: {
      branchCode?: string | null;
      email?: string;
      fullName?: string;
      loanProviderId?: string | null;
      merchantId?: string | null;
      phoneNumber?: string | null;
      roles?: string[];
      status?: "ACTIVE" | "LOCKED" | "DISABLED";
      version: number;
    };
    data: User;
    paginated: false;
  };
  "DELETE /users/{id}": {
    /** Soft-delete a user and end their sessions; 202 when it needs approval */
    params: { id: string };
    query: never;
    body: never;
    data: User;
    paginated: false;
  };
  "POST /users/{id}/resend-credentials": {
    /** Send the sign-in link and e-mail to the user by SMS again (no password) */
    params: { id: string };
    query: never;
    body: never;
    data: SmsResult;
    paginated: false;
  };
  "POST /users/{id}/reset-password": {
    /** Set a temporary password (generated when none is given), send it to the user's phone by SMS and end their sessions */
    params: { id: string };
    query: never;
    body: {
      newPassword?: string | null;
    };
    data: PasswordReset;
    paginated: false;
  };
  "POST /users/{id}/restore": {
    /** Restore a soft-deleted user */
    params: { id: string };
    query: never;
    body: never;
    data: User;
    paginated: false;
  };
  "POST /users/{id}/sessions/terminate": {
    /** Sign the user out of every device */
    params: { id: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /users/{id}/unlock": {
    /** Unlock an account locked after failed sign-ins */
    params: { id: string };
    query: never;
    body: never;
    data: User;
    paginated: false;
  };
  "GET /users/me": {
    /** Current user profile (roles and effective permissions) */
    params: never;
    query: never;
    body: never;
    data: UserProfile;
    paginated: false;
  };
  "PATCH /users/me": {
    /** Update my display name and phone number (self-service) */
    params: never;
    query: never;
    body: {
      fullName?: string;
      phoneNumber?: string | null;
      version: number;
    };
    data: UserProfile;
    paginated: false;
  };
  "GET /ussd/borrowers": {
    /** Borrower data by phone number */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /ussd/borrowers/{id}/eligibility": {
    /** Score and per-product limits with a provider */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /ussd/borrowers/{id}/loans": {
    /** The borrower’s loans with repayable totals */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /ussd/borrowers/{id}/transactions": {
    /** Disbursements and repayments of the borrower */
    params: { id: string };
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /yagout-checkout/{ref}": {
    /** One payment attempt, with YagoutPay’s page for it while it can be paid */
    params: { ref: string };
    query: never;
    body: never;
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /yagout-checkout/return": {
    /** The customer is back from YagoutPay: how it ended is asked of YagoutPay */
    params: never;
    query: never;
    body: {
      ref: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "POST /yagout-checkout/webhook": {
    /** YagoutPay’s signed webhook: a payment changed */
    params: never;
    query: never;
    body: {
      rawBody: string;
      signature: string;
    };
    data: Record<string, unknown>;
    paginated: false;
  };
  "GET /health/live": {
    /** Liveness probe */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
  "GET /health/ready": {
    /** Readiness probe (database, key/value store, circuit breakers) */
    params: never;
    query: never;
    body: never;
    data: unknown;
    paginated: false;
  };
}

export type ApiOperation = keyof ApiOperations;
/** Response `data` of an endpoint, e.g. ApiData<'GET /roles/{id}'>. */
export type ApiData<K extends ApiOperation> = ApiOperations[K]['data'];
/** Request body of an endpoint, e.g. ApiBody<'POST /roles'>. */
export type ApiBody<K extends ApiOperation> = ApiOperations[K]['body'];
export type ApiQuery<K extends ApiOperation> = ApiOperations[K]['query'];

/** Backend error-code catalogue (stable product contract). */
export const API_ERROR_CODES = [
  "INTERNAL_ERROR",
  "VALIDATION_FAILED",
  "BAD_REQUEST",
  "NOT_FOUND",
  "ROUTE_NOT_FOUND",
  "METHOD_NOT_ALLOWED",
  "CONFLICT",
  "CONCURRENCY_CONFLICT",
  "BUSINESS_RULE_VIOLATION",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "UNAUTHENTICATED",
  "AUTH_INVALID_CREDENTIALS",
  "AUTH_ACCOUNT_LOCKED",
  "AUTH_ACCOUNT_DISABLED",
  "AUTH_TOKEN_INVALID",
  "AUTH_TOKEN_EXPIRED",
  "AUTH_SESSION_EXPIRED",
  "AUTH_SESSION_REVOKED",
  "AUTH_REFRESH_TOKEN_INVALID",
  "AUTH_REFRESH_TOKEN_REUSED",
  "AUTH_MFA_INVALID_CODE",
  "AUTH_MFA_CHALLENGE_INVALID",
  "AUTH_MFA_TOO_MANY_ATTEMPTS",
  "AUTH_MFA_METHOD_UNSUPPORTED",
  "AUTH_EXTERNAL_TOKEN_INVALID",
  "AUTH_EXTERNAL_IDENTITY_UNLINKED",
  "AUTH_PROVIDER_UNAVAILABLE",
  "AUTH_PASSWORD_CHANGE_INVALID",
  "AUTH_PASSWORD_RESET_INVALID",
  "AUTH_PASSWORD_RESET_CODE_INVALID",
  "APPROVAL_NOT_PENDING",
  "APPROVAL_SELF_DECISION",
  "APPROVAL_ALREADY_PENDING",
  "FORBIDDEN",
  "SERVICE_AUTH_FAILED",
  "PAYLOAD_ENCRYPTION_REQUIRED",
  "PAYLOAD_DECRYPTION_FAILED",
  "IDEMPOTENCY_KEY_MISSING",
  "IDEMPOTENCY_KEY_INVALID",
  "IDEMPOTENCY_IN_PROGRESS",
  "IDEMPOTENCY_KEY_REUSED",
  "EXTERNAL_SERVICE_ERROR",
  "EXTERNAL_SERVICE_TIMEOUT",
  "EXTERNAL_SERVICE_UNAVAILABLE"
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
