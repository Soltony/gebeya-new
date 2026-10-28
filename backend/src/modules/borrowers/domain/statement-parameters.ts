/* Moved from Loan/src/lib/statement-parameters.ts (Credit_scoring branch): the definition rules, unchanged (storage and approval in infrastructure/scripts/statement-parameters.script.ts). */
import { fieldFromName, parseWords, type StatementParameterDefinition } from './statement-utils.js';

/**
 * @fileOverview Statement parameters: statement figures defined in the Scoring Engine without code
 * ("count of Telebirr transactions per month", "share of income spent on bills" ...).
 *
 * They are created, changed and removed through maker-checker approval (PendingChange with
 * entityType "StatementParameter"). Approved definitions are computed with the built-in figures
 * (see statement-figures.script.ts) and offered as fields to scoring rules.
 */

export const DIRECTIONS = ['IN', 'OUT', 'BOTH'] as const;
export const MEASURES = ['COUNT_PER_MONTH', 'AMOUNT_PER_MONTH', 'MONTHS_WITH_ANY', 'SHARE_OF_INCOME'] as const;

/** Field names scoring already uses: built-in statement figures and loan history. */
const RESERVED_FIELDS = [
  'monthsAtEbirr', 'txCountRelevant', 'billPaymentsCount', 'avgMonthlyDeposit', 'avgUniqueDepositSources',
  'avgMonthlyAirtimeCount', 'avgMonthlyAirtimeValue', 'withdrawalToDepositRatio', 'avgBalance', 'accountMetricsRaw',
  'totalLoansCount', 'loansOnTime', 'loansLate', 'loansEarly', 'loansOnTimeTop5', 'loansLateTop5', 'loansEarlyTop5', 'id',
];

const MAX_WORDS = 20;

/** A definition with every value checked and tidied, or the first problem found. */
export function validateDefinition(
  input: any
): { ok: true; definition: StatementParameterDefinition } | { ok: false; error: string } {
  const name = String(input?.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 3 || name.length > 60) return { ok: false, error: 'Name must be 3 to 60 characters.' };

  const field = input?.field ? String(input.field) : fieldFromName(name);
  if (!/^[a-z][A-Za-z0-9]{2,49}$/.test(field)) {
    return { ok: false, error: 'Name must start with a letter and contain letters or digits.' };
  }
  if (RESERVED_FIELDS.some((f) => f.toLowerCase() === field.toLowerCase())) {
    return { ok: false, error: `"${field}" is already a built-in scoring field. Choose another name.` };
  }

  const direction = String(input?.direction ?? '');
  if (!(DIRECTIONS as readonly string[]).includes(direction)) return { ok: false, error: 'Choose money in, money out or both.' };
  const measure = String(input?.measure ?? '');
  if (!(MEASURES as readonly string[]).includes(measure)) return { ok: false, error: 'Choose what to measure.' };
  if (measure === 'SHARE_OF_INCOME' && direction === 'BOTH') {
    return { ok: false, error: 'Share of income needs money in or money out, not both.' };
  }

  const match = parseWords(input?.matchWords);
  const exclude = parseWords(input?.excludeWords);
  if (match.length === 0) return { ok: false, error: 'Enter at least one word to match.' };
  for (const w of [...match, ...exclude]) {
    if (w.length < 2 || w.length > 40) return { ok: false, error: `"${w}": each word must be 2 to 40 characters.` };
  }
  if (match.length > MAX_WORDS || exclude.length > MAX_WORDS) return { ok: false, error: `Use at most ${MAX_WORDS} words per list.` };

  let minAmount: number | null = null;
  if (input?.minAmount !== undefined && input?.minAmount !== null && String(input.minAmount).trim() !== '') {
    minAmount = Number(input.minAmount);
    if (!Number.isFinite(minAmount) || minAmount < 0) return { ok: false, error: 'Minimum amount must be 0 or more.' };
  }

  return {
    ok: true,
    definition: {
      field,
      name,
      direction: direction as StatementParameterDefinition['direction'],
      matchWords: match.join(', '),
      excludeWords: exclude.length ? exclude.join(', ') : null,
      measure: measure as StatementParameterDefinition['measure'],
      minAmount,
    },
  };
}

export function toDefinition(row: {
  field: string; name: string; direction: string; matchWords: string; excludeWords?: string | null; measure: string; minAmount?: number | null;
}): StatementParameterDefinition {
  return {
    field: row.field,
    name: row.name,
    direction: row.direction as StatementParameterDefinition['direction'],
    matchWords: row.matchWords,
    excludeWords: row.excludeWords ?? null,
    measure: row.measure as StatementParameterDefinition['measure'],
    minAmount: row.minAmount ?? null,
  };
}
