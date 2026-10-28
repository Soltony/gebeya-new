/** A data provisioning config row. */
export interface ProvisioningConfigRecord {
  id: string;
  providerId: string;
  name: string;
  columns: string;
}

export interface UploadRecord {
  id: string;
  configId: string;
  fileName: string;
  rowCount: number;
  uploadedBy: string;
  uploadedAt: Date;
}

/** DATA: scoring data; ELIGIBILITY: a product's allow-list (never read by scoring). */
export type UploadPurpose = 'DATA' | 'ELIGIBILITY';

/** Rows of an upload, keyed by column name, ready to store. */
export interface ProvisioningRows {
  configId: string;
  fileName: string;
  uploadedBy: string;
  purpose: UploadPurpose;
  /** Key of the identifier column in each row. */
  idKey: string;
  rows: Array<Record<string, unknown>>;
}

/** An upload as a scope / in-use check needs it. */
export interface UploadUsage {
  id: string;
  configId: string;
  fileName: string;
  providerId: string;
  /** Products whose current eligibility list this upload is. */
  eligibilityOf: number;
}

/** A change request awaiting approval, as the Scoring Engine shows it. */
export interface PendingChangeSummary {
  id: string;
  entityId: string | null;
  changeType: string;
  createdAt: Date;
  createdById: string;
  /** File name of a pending upload (null when it could not be read). */
  fileName?: string | null;
}

/** A product's loan amount tiers (score coverage checks). */
export interface ProductTiers {
  id: string;
  name: string;
  providerId: string;
  isSalaryAdvance: boolean;
  tiers: Array<{ fromScore: number; toScore: number }>;
}

/** Filters of the credit decision list. */
export interface DecisionFilter {
  providerId: string;
  borrowerId?: string;
  productId?: string;
  isEligible?: boolean;
  page: number;
  limit: number;
}

/** A recorded credit decision (CreditScoreDecision) as the Scoring Engine lists it. */
export interface DecisionRecord {
  id: string;
  createdAt: Date;
  borrowerId: string;
  productId: string;
  productName: string | null;
  scoringConfigId: string | null;
  score: number;
  maxScore: number;
  breakdown: unknown;
  tier: { fromScore: number; toScore: number; loanAmount: number | null } | null;
  maxLoanAmount: number;
  requestedAmount: number | null;
  isEligible: boolean;
  reason: string;
  loanId: string | null;
}

/** Scoring engine and data provisioning persistence. */
export interface ScoringStore {
  /** Recorded credit decisions, newest first. */
  decisions(filter: DecisionFilter): Promise<{ items: DecisionRecord[]; total: number }>;
  /** The provider's configuration versions, oldest first (version 1 = first). */
  historyIds(providerId: string): Promise<string[]>;
  engineData(scopeProviderId: string | undefined): Promise<{ providers: unknown[]; scoringParameters: unknown[] }>;
  configColumns(providerId: string): Promise<string[]>;
  /** The approved statement parameters (fields scoring rules can use). */
  statementParameters(): Promise<Array<{ field: string; name: string }>>;
  /** The provider's current rules (the version last approved). */
  currentParameters(providerId: string): Promise<unknown[]>;
  scoringHistory(providerId: string): Promise<
    Array<{
      id: string;
      savedAt: Date;
      parameters: unknown;
      submittedById: string | null;
      approvedById: string | null;
      appliedProducts: Array<{ productId: string; assignedAt: Date; product: { name: string } }>;
    }>
  >;
  /** Each product's latest configuration assignment, for the provider's products. */
  latestAssignments(providerId: string): Promise<Map<string, string>>;
  productTiers(productIds: readonly string[]): Promise<ProductTiers[]>;
  providerExists(providerId: string): Promise<boolean>;

  configs(providerId: string): Promise<unknown[]>;
  findConfig(id: string): Promise<ProvisioningConfigRecord | null>;
  /** Products using the config through an eligibility list (deletion is refused while > 0). */
  productsUsingConfig(id: string): Promise<number>;
  findUploadUsage(id: string): Promise<UploadUsage | null>;
  productProvider(productId: string): Promise<string | null>;
  pendingChanges(entityType: string, entityIds?: readonly string[]): Promise<PendingChangeSummary[]>;

  /** Stores an upload in one transaction: borrowers created where missing, one row per identifier. */
  storeUpload(rows: ProvisioningRows): Promise<UploadRecord>;
  setProductEligibility(productId: string, uploadId: string, filter: string): Promise<void>;
  deleteUpload(id: string): Promise<void>;
  uploadRows(uploadId: string, page: number, limit: number): Promise<{ data: unknown[]; totalRows: number }>;
}
export const SCORING_STORE = Symbol('ScoringStore');
