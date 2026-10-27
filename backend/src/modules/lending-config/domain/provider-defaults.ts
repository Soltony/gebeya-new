/**
 * What every new loan provider is created with (moved unchanged from
 * gebeya/src/app/api/approvals and settings/providers).
 */

/** The provider's ledger: receivables, received (cash) and income accounts. */
export const DEFAULT_LEDGER_ACCOUNTS = [
  // Assets (Receivables)
  { name: 'Principal Receivable', type: 'Receivable', category: 'Principal' },
  { name: 'Interest Receivable', type: 'Receivable', category: 'Interest' },
  { name: 'Service Fee Receivable', type: 'Receivable', category: 'ServiceFee' },
  { name: 'Penalty Receivable', type: 'Receivable', category: 'Penalty' },
  { name: 'Tax Receivable', type: 'Receivable', category: 'Tax' },
  // Cash / Received
  { name: 'Principal Received', type: 'Received', category: 'Principal' },
  { name: 'Interest Received', type: 'Received', category: 'Interest' },
  { name: 'Service Fee Received', type: 'Received', category: 'ServiceFee' },
  { name: 'Penalty Received', type: 'Received', category: 'Penalty' },
  { name: 'Tax Received', type: 'Received', category: 'Tax' },
  // Income
  { name: 'Interest Income', type: 'Income', category: 'Interest' },
  { name: 'Service Fee Income', type: 'Income', category: 'ServiceFee' },
  { name: 'Penalty Income', type: 'Income', category: 'Penalty' },
] as const;

/** Columns of the provider-scoped "ExternalCustomerInfo" data provisioning type. */
export const EXTERNAL_CUSTOMER_INFO_COLUMNS = [
  { id: 'col-ext-0', name: 'AccountNumber', type: 'string', isIdentifier: true, options: [] },
  { id: 'col-ext-1', name: 'AccountOpeningDate', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-2', name: 'CustomerName', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-3', name: 'Country', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-4', name: 'Street', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-5', name: 'City', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-6', name: 'Nationality', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-7', name: 'Residence', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-8', name: 'NationalId', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-9', name: 'ResidenceRegion', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-10', name: 'Gender', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-11', name: 'DateOfBirth', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-12', name: 'MaritalStatus', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-13', name: 'Occupation', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-14', name: 'EmployersName', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-15', name: 'NetMonthlyIncome', type: 'number', isIdentifier: false, options: [] },
  { id: 'col-ext-16', name: 'Woreda', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-17', name: 'MotherName', type: 'string', isIdentifier: false, options: [] },
  { id: 'col-ext-18', name: 'SubCity', type: 'string', isIdentifier: false, options: [] },
] as const;

/** Product fields that may change while the product has unpaid loans (no contract terms). */
export const SAFE_FIELDS_WITH_ACTIVE_LOANS: ReadonlySet<string> = new Set([
  'salaryAdvanceMappings',
  'status',
  'eligibilityFilter',
  'eligibilityUploadId',
  'dataProvisioningEnabled',
  'dataProvisioningConfigId',
]);

/** Parses a stored JSON column, falling back to a default. */
export function safeJsonParse<T>(json: string | null | undefined, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
