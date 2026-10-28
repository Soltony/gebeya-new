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
  return rows
    .map((r) => r[columnIndex])
    .filter((v) => v !== null && v !== undefined && typeof v !== 'object')
    .map((v) => String(v as string).trim())
    .filter(Boolean);
}

/** A product eligibility filter: `{ "<identifier column>": "id1,id2,…" }`. */
export function eligibilityFilterFor(columnName: string, ids: readonly string[]): string {
  return JSON.stringify({ [columnName]: ids.join(',') });
}

/** The value of an Excel cell as stored: formula results, plain text of rich text and hyperlinks. */
export function cellValue(cell: unknown): unknown {
  if (!cell || typeof cell !== 'object' || cell instanceof Date) return cell;
  const c = cell as {
    result?: unknown;
    richText?: Array<{ text?: string }>;
    text?: unknown;
  };
  if ('formula' in c || 'sharedFormula' in c) return cellValue(c.result ?? null);
  if (Array.isArray(c.richText)) return c.richText.map((r) => r.text ?? '').join('');
  if ('error' in c) return null;
  if ('text' in c) return cellValue(c.text);
  return cell;
}

/** An Ethiopian mobile number written locally: 0911223344 or 911223344. */
const LOCAL_PHONE = /^0?(9\d{8})$/;

/** A customer identifier read from a cell, and whether Excel could keep it exactly. */
export interface CellIdentifier {
  /** null for an empty cell. */
  id: string | null;
  /** A number with more digits than Excel keeps exactly (over 15): the last digits are lost. */
  unsafe: boolean;
  /** A local phone number (0911… / 911…), not the 2519… form borrowers are stored under. */
  localPhone: boolean;
}

/**
 * A customer identifier as it should be stored: the text the cell shows. A number formatted
 * with leading zeros ("0000000000") keeps them; with `phonesTo251`, local phone numbers become
 * 2519… (the form borrowers are identified by).
 */
export function identifierOf(cell: unknown, numFmt: string | undefined, phonesTo251 = false): CellIdentifier {
  const value = cellValue(cell);
  let id: string | null = null;
  let unsafe = false;
  if (typeof value === 'number') {
    unsafe = Number.isInteger(value) && Math.abs(value) > Number.MAX_SAFE_INTEGER;
    id = Number.isInteger(value) && !unsafe ? BigInt(value).toString() : String(value);
    if (numFmt && /^0+$/.test(numFmt)) id = id.padStart(numFmt.length, '0');
  } else if (value instanceof Date) {
    id = value.toISOString();
  } else if (typeof value === 'string' || typeof value === 'bigint' || typeof value === 'boolean') {
    id = String(value).trim() || null;
  }
  const phone = id ? LOCAL_PHONE.exec(id) : null;
  if (phone && phonesTo251) return { id: `251${phone[1]}`, unsafe, localPhone: false };
  return { id, unsafe, localPhone: !!phone };
}

const normalizeName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Columns that identify a customer rather than describe their credit; never scoring parameters. */
const NOT_SCORING_SIGNALS = new Set([
  'customername',
  'fullname',
  'firstname',
  'middlename',
  'lastname',
  'fathername',
  'mothername',
  'name',
  'street',
  'address',
  'housenumber',
  'nationalid',
  'nationalidnumber',
  'passportnumber',
  'phonenumber',
  'phone',
  'mobilenumber',
  'email',
  'accountnumber',
  'tinno',
]);

/** Attributes it is discriminatory to score on; still selectable, but flagged in the editor. */
const PROTECTED_ATTRIBUTES = new Set([
  'gender',
  'sex',
  'nationality',
  'maritalstatus',
  'religion',
  'ethnicity',
  'tribe',
  'race',
  'disability',
]);

/** Hard-coded behavioural parameters the scoring engine can use besides the uploaded columns. */
export const BEHAVIORAL_PARAMETERS = [
  { value: 'totalLoansCount', label: 'Total Loans Count', type: 'number', options: [] },
  { value: 'loansOnTime', label: 'Loans Paid On Time (last 5 loans)', type: 'number', options: [] },
  { value: 'loansLate', label: 'Loans Paid Late (last 5 loans)', type: 'number', options: [] },
  { value: 'loansEarly', label: 'Loans Paid Early (last 5 loans)', type: 'number', options: [] },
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

/** A field scoring rules can use, as the Scoring Engine lists it. */
export interface ScoringField {
  value: string;
  label: string;
  type: string;
  options: unknown[];
  /** A protected attribute (gender, nationality, …): scoring on it is discriminatory. */
  protected?: boolean;
}

/**
 * Scoring parameters from every config's columns, plus the behavioural ones and
 * the approved statement parameters, unique by name. Identifier columns and
 * personal details (names, addresses, ID numbers) are left out.
 */
export function customParameters(
  configColumns: readonly string[],
  statementParameters: ReadonlyArray<{ field: string; name: string }> = [],
): ScoringField[] {
  let params: ScoringField[] = configColumns.flatMap((columnsJson) => {
    try {
      const columns = JSON.parse(columnsJson) as Array<{
        name: string;
        type: string;
        isIdentifier?: boolean;
        options?: string[];
      }>;
      return columns
        .filter((col) => !col.isIdentifier && !NOT_SCORING_SIGNALS.has(normalizeName(col.name)))
        .map((col) => ({
          value: col.name,
          label: col.name,
          type:
            col.options && typeof col.options === 'object' && col.options.length > 0
              ? 'select'
              : col.type,
          options: col.options || [],
          ...(PROTECTED_ATTRIBUTES.has(normalizeName(col.name)) && { protected: true }),
        }));
    } catch {
      return [];
    }
  });
  params = params.concat(BEHAVIORAL_PARAMETERS);
  // Statement parameters defined (and approved) in the Scoring Engine
  params = params.concat(
    statementParameters.map((p) => ({
      value: p.field,
      label: `${p.name} (statement)`,
      type: 'number',
      options: [],
    })),
  );
  return Array.from(new Map(params.map((item) => [item.value, item])).values());
}
