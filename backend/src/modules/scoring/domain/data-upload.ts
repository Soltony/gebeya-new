/* eslint-disable @typescript-eslint/no-explicit-any -- uploaded rows are free-form (ported as-is) */
/**
 * Data provisioning upload rules (moved unchanged from gebeya/src/app/api/
 * settings/data-provisioning-uploads and the approvals route). Pure functions.
 */

export const MAX_UPLOAD_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** "Net Monthly Income" → "netMonthlyIncome" (keys of provisioned data). */
export function toCamelCase(str: string): string {
  if (!str) return '';
  return str
    .replace(/[^a-zA-Z0-9]+(.)?/g, (_match, chr: string | undefined) => (chr ? chr.toUpperCase() : ''))
    .replace(/^./, (match) => match.toLowerCase());
}

/** Header row (as text) and data rows of a worksheet read as a grid. */
export function splitSheet(grid: unknown[][]): { headers: string[]; rows: unknown[][] } {
  const headers = grid.length > 0 ? grid[0]!.map((h) => String(h)) : [];
  const rows = grid.length > 1 ? grid.slice(1) : [];
  return { headers, rows };
}

export interface DataColumnLike {
  name: string;
  isIdentifier?: boolean;
}

/** The identifier column of a data provisioning config. */
export function identifierColumn(columnsJson: string): DataColumnLike | undefined {
  return (JSON.parse(columnsJson) as DataColumnLike[]).find((c) => c.isIdentifier);
}

/** One uploaded row keyed by the camel-cased headers. */
export function rowObject(headers: string[], row: unknown[]): Record<string, any> {
  const out: Record<string, any> = {};
  headers.forEach((header, index) => {
    out[header] = row[index];
  });
  return out;
}

/** The identifier values of the rows (trimmed, empty ones dropped). */
export function identifierValues(rows: unknown[][], columnIndex: number): string[] {
  if (columnIndex === -1) return [];
  return rows.map((r) => String(r[columnIndex]).trim()).filter(Boolean);
}

/** A product eligibility filter: `{ "<identifier column>": "id1,id2,…" }`. */
export function eligibilityFilterFor(columnName: string, ids: readonly string[]): string {
  return JSON.stringify({ [columnName]: ids.join(',') });
}

/** Hard-coded behavioural parameters the scoring engine can use besides the uploaded columns. */
export const BEHAVIORAL_PARAMETERS = [
  { value: 'totalLoansCount', label: 'Total Loans Count', type: 'number', options: [] },
  { value: 'loansOnTime', label: 'Loans Paid On Time', type: 'number', options: [] },
  { value: 'loansLate', label: 'Loans Paid Late', type: 'number', options: [] },
  { value: 'loansEarly', label: 'Loans Paid Early', type: 'number', options: [] },
  // Account statement derived metrics
  { value: 'monthsAtEbirr', label: 'Months with eBirr Activity', type: 'number', options: [] },
  { value: 'txCountRelevant', label: 'Relevant Transaction Count', type: 'number', options: [] },
  { value: 'billPaymentsCount', label: 'Bill Payments Count', type: 'number', options: [] },
  { value: 'avgMonthlyDeposit', label: 'Avg Monthly Deposit', type: 'number', options: [] },
  {
    value: 'avgUniqueDepositSources',
    label: 'Avg Unique Deposit Sources / Month',
    type: 'number',
    options: [],
  },
  { value: 'avgMonthlyAirtimeCount', label: 'Avg Monthly Airtime Purchases', type: 'number', options: [] },
  { value: 'avgMonthlyAirtimeValue', label: 'Avg Monthly Airtime Value', type: 'number', options: [] },
  {
    value: 'withdrawalToDepositRatio',
    label: 'Withdrawal-to-Deposit Ratio',
    type: 'number',
    options: [],
  },
  { value: 'avgBalance', label: 'Avg Balance', type: 'number', options: [] },
];

/** Scoring parameters from every config's columns, plus the behavioural ones, unique by name. */
export function customParameters(configColumns: readonly string[]) {
  let params: Array<{ value: string; label: string; type: string; options: unknown[] }> =
    configColumns.flatMap((columnsJson) => {
      try {
        const columns = JSON.parse(columnsJson) as Array<{
          name: string;
          type: string;
          options?: string[];
        }>;
        return columns.map((col) => ({
          value: col.name,
          label: col.name,
          type:
            col.options && typeof col.options === 'object' && col.options.length > 0
              ? 'select'
              : col.type,
          options: col.options || [],
        }));
      } catch {
        return [];
      }
    });
  params = params.concat(BEHAVIORAL_PARAMETERS);
  return Array.from(new Map(params.map((item) => [item.value, item])).values());
}
