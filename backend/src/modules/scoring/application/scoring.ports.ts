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

/** Rows of an upload, keyed by camel-cased headers, ready to store. */
export interface ProvisioningRows {
  configId: string;
  fileName: string;
  uploadedBy: string;
  /** Identifier key (camel-cased identifier column name). */
  idKey: string;
  rows: Array<Record<string, unknown>>;
}

/** Scoring engine and data provisioning persistence. */
export interface ScoringStore {
  engineData(scopeProviderId: string | undefined): Promise<{ providers: unknown[]; scoringParameters: unknown[] }>;
  configColumns(providerId: string): Promise<string[]>;
  scoringHistory(providerId: string): Promise<unknown[]>;
  deleteScoringHistory(id: string): Promise<void>;

  configs(providerId: string): Promise<unknown[]>;
  findConfig(id: string): Promise<ProvisioningConfigRecord | null>;
  createConfig(data: { providerId: string; name: string; columns: unknown }): Promise<unknown>;
  updateConfig(id: string, data: { name: string; columns: unknown }): Promise<unknown>;
  /** Products using the config through an eligibility list (deletion is refused while > 0). */
  productsUsingConfig(id: string): Promise<number>;
  deleteConfig(id: string): Promise<void>;

  /** Stores an upload: borrowers upserted, rows merged into this upload's data, in one transaction. */
  storeUpload(rows: ProvisioningRows): Promise<UploadRecord>;
  setProductEligibility(productId: string, uploadId: string, filter: string): Promise<void>;
  findUpload(id: string): Promise<UploadRecord | null>;
  deleteUpload(id: string): Promise<void>;
  uploadRows(uploadId: string, page: number, limit: number): Promise<{ data: unknown[]; totalRows: number }>;
}
export const SCORING_STORE = Symbol('ScoringStore');
