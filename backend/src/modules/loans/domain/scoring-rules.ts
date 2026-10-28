/**
 * Credit-scoring rule helpers (moved from gebeya/src/lib/utils.ts). The one
 * evaluator used by loan eligibility, the Scoring Engine preview and the
 * approval checks, so the three always agree.
 */

/** "Monthly income" → "monthlyIncome" (separators removed, next letter upper-cased). */
export const toCamelCase = (str: string): string => {
  if (!str) return '';
  return str
    .replace(/[^a-zA-Z0-9]+(.)?/g, (_match, chr: string | undefined) => (chr ? chr.toUpperCase() : ''))
    .replace(/^./, (match) => match.toLowerCase());
};

/** Conditions a rule can use. `missing` matches a borrower who has no value for the field. */
export const RULE_CONDITIONS = ['>', '<', '>=', '<=', '==', '!=', 'between', 'missing'] as const;

const THOUSANDS = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const DATE_RANGE = /^\s*(\d{4}-\d{2}-\d{2})\s*-\s*(\d{4}-\d{2}-\d{2})\s*$/;
const NUMBER_RANGE = /^\s*([+-]?[\d.,]+)\s*-\s*([+-]?[\d.,]+)\s*$/;

const isMissing = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const asText = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return JSON.stringify(value) ?? '';
};

/** A number from a number or numeric text ("12,000" included); null for anything else. */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  const n = Number(THOUSANDS.test(text) ? text.replace(/,/g, '') : text);
  return Number.isFinite(n) ? n : null;
}

/** Epoch milliseconds of a Date or an ISO date text (yyyy-mm-dd, time optional); null otherwise. */
export function toDate(value: unknown): number | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value !== 'string' || !ISO_DATE.test(value.trim())) return null;
  const t = Date.parse(value.trim());
  return Number.isNaN(t) ? null : t;
}

/** A "between" value: "min-max" numbers (negatives allowed) or "yyyy-mm-dd - yyyy-mm-dd". */
export function parseRange(
  ruleValue: string,
): { kind: 'number' | 'date'; min: number; max: number } | null {
  const dates = DATE_RANGE.exec(ruleValue);
  if (dates) {
    const min = toDate(dates[1]);
    const max = toDate(dates[2]);
    return min !== null && max !== null ? { kind: 'date', min, max } : null;
  }
  const numbers = NUMBER_RANGE.exec(ruleValue);
  if (numbers) {
    const min = toNumber(numbers[1]);
    const max = toNumber(numbers[2]);
    return min !== null && max !== null ? { kind: 'number', min, max } : null;
  }
  return null;
}

function compare(left: number, condition: string, right: number): boolean {
  switch (condition) {
    case '>':
      return left > right;
    case '<':
      return left < right;
    case '>=':
      return left >= right;
    case '<=':
      return left <= right;
    case '==':
      return left === right;
    case '!=':
      return left !== right;
    default:
      return false;
  }
}

/**
 * Whether a borrower value satisfies a rule. Numbers and ISO dates support
 * > < >= <= == != and "between" (inclusive); text supports == and !=
 * (case-insensitive). A missing value matches only `missing`.
 */
export const evaluateCondition = (
  inputValue: unknown,
  condition: string,
  ruleValue: string,
): boolean => {
  if (condition === 'missing') return isMissing(inputValue);
  if (isMissing(inputValue)) return false;
  const value = String(ruleValue ?? '');

  if (condition === 'between') {
    const range = parseRange(value);
    if (!range) return false;
    const input = range.kind === 'date' ? toDate(inputValue) : toNumber(inputValue);
    return input !== null && input >= range.min && input <= range.max;
  }

  const leftNumber = toNumber(inputValue);
  const rightNumber = toNumber(value);
  if (leftNumber !== null && rightNumber !== null) return compare(leftNumber, condition, rightNumber);

  const leftDate = toDate(inputValue);
  const rightDate = toDate(value);
  if (leftDate !== null && rightDate !== null) return compare(leftDate, condition, rightDate);

  const left = asText(inputValue).trim().toLowerCase();
  const right = value.trim().toLowerCase();
  if (condition === '==') return left === right;
  if (condition === '!=') return left !== right;
  return false;
};

export interface ScoringRuleLike {
  field: string;
  condition: string;
  value: string;
  score: number;
}

export interface ScoringParameterLike {
  name: string;
  weight: number;
  rules?: readonly ScoringRuleLike[] | null;
}

/** How one parameter contributed to a score. */
export interface ParameterScore {
  parameter: string;
  weight: number;
  /** The borrower's value for the parameter (null when missing). */
  value: unknown;
  points: number;
  /** The rule that gave the points (null when none matched). */
  rule: { condition: string; value: string; score: number } | null;
}

export interface ScoreResult {
  score: number;
  maxScore: number;
  breakdown: ParameterScore[];
}

/** The highest score a configuration can give: each parameter's best rule, capped at its weight. */
export function maxAchievableScore(parameters: readonly ScoringParameterLike[]): number {
  return parameters.reduce((sum, param) => {
    const best = Math.max(0, ...(param.rules ?? []).map((r) => Number(r.score) || 0));
    return sum + Math.max(0, Math.min(best, Number(param.weight) || 0));
  }, 0);
}

/**
 * Scores a borrower: per parameter, the highest-scoring matching rule counts,
 * capped at the parameter's weight; the total is rounded.
 */
export function scoreParameters(
  parameters: readonly ScoringParameterLike[],
  valueOf: (field: string) => unknown,
): ScoreResult {
  let total = 0;
  const breakdown = parameters.map((param): ParameterScore => {
    let best: ScoringRuleLike | null = null;
    for (const rule of param.rules ?? []) {
      if (!evaluateCondition(valueOf(rule.field), rule.condition, rule.value)) continue;
      if (best === null || rule.score > best.score) best = rule;
    }
    const points = Math.max(0, Math.min(best?.score ?? 0, param.weight));
    total += points;
    const value = valueOf(param.name);
    return {
      parameter: param.name,
      weight: param.weight,
      value: isMissing(value) ? null : value,
      points,
      rule: best ? { condition: best.condition, value: best.value, score: best.score } : null,
    };
  });
  return { score: Math.round(total), maxScore: maxAchievableScore(parameters), breakdown };
}
