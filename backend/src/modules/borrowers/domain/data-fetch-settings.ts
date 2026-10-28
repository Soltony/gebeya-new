/* Moved from Loan/src/lib/data-fetch-settings.ts (Credit_scoring branch): the settings rules, unchanged (storage in infrastructure/scripts/data-fetch-settings.script.ts). */

/**
 * @fileOverview How customer data is fetched: set in the Scoring Engine, stored in one row.
 */

export type DataFetchSettings = {
  /** Complete months of statement the figures cover. */
  statementMonths: number;
  /** An account's statement is fetched again when its figures are older than this. */
  statementRefreshDays: number;
  /** Figures older than this are not used for scoring at all. */
  statementMaxAgeDays: number;
  /** How often customer info is fetched again; 0 = fetch once and keep. */
  customerInfoRefreshDays: number;
  updatedAt: Date | null;
};

export const DEFAULT_DATA_FETCH_SETTINGS: DataFetchSettings = {
  statementMonths: 6,
  statementRefreshDays: 7,
  statementMaxAgeDays: 31,
  customerInfoRefreshDays: 0,
  updatedAt: null,
};

/** 12 months is the most the data API allows in one statement request (366 days). */
export const DATA_FETCH_LIMITS = {
  statementMonths: { min: 1, max: 12 },
  statementRefreshDays: { min: 1, max: 90 },
  statementMaxAgeDays: { min: 1, max: 365 },
  customerInfoRefreshDays: { min: 0, max: 365 },
} as const;

type Field = keyof typeof DATA_FETCH_LIMITS;

export function validateDataFetchSettings(
  input: any
): { ok: true; settings: Omit<DataFetchSettings, 'updatedAt'> } | { ok: false; error: string } {
  const out = {} as Omit<DataFetchSettings, 'updatedAt'>;
  for (const field of Object.keys(DATA_FETCH_LIMITS) as Field[]) {
    const { min, max } = DATA_FETCH_LIMITS[field];
    const value = Number(input?.[field]);
    if (!Number.isInteger(value) || value < min || value > max) {
      return { ok: false, error: `${field} must be a whole number between ${min} and ${max}.` };
    }
    out[field] = value;
  }
  if (out.statementMaxAgeDays < out.statementRefreshDays) {
    return { ok: false, error: 'Figures may not be dropped sooner than they are refreshed.' };
  }
  return { ok: true, settings: out };
}
