import type { LoanProduct, ScoringParameter } from '@/shared/gebeya/lib/types';

/**
 * Scoring Engine editor helpers. The checks mirror the backend's (scoring/domain/scoring-config.ts)
 * so the maker sees problems while editing; the backend checks again on submit and on approval.
 * Texts come from the `scoring` messages (features/scoring/i18n).
 */

/** `useTranslations('scoring')`. */
export type ScoringTranslate = (key: string, values?: Record<string, string | number>) => string;

/** A field scoring rules can use (GET /api/settings/custom-parameters). */
export interface ScoringField {
  value: string;
  label: string;
  /** select (has options), number, date, string */
  type?: string;
  options?: unknown[];
  /** A protected attribute (gender, nationality, …): scoring on it is discriminatory. */
  protected?: boolean;
}

/** Message key of each condition (scoring.conditions.*). */
const CONDITION_KEYS: Record<string, string> = {
  '>': 'gt',
  '<': 'lt',
  '>=': 'gte',
  '<=': 'lte',
  '==': 'eq',
  '!=': 'ne',
  between: 'between',
  missing: 'missing',
};

export const conditionLabel = (t: ScoringTranslate, condition: string) =>
  CONDITION_KEYS[condition] ? t(`conditions.${CONDITION_KEYS[condition]}`) : condition;

/**
 * The conditions a field supports. Only dropdown fields are limited to equality: text columns
 * often hold numbers or dates (ExternalCustomerInfo keeps DateOfBirth as text).
 */
export function conditionsFor(field: ScoringField | undefined): string[] {
  if (field?.type === 'select') return ['==', '!=', 'missing'];
  return ['>', '<', '>=', '<=', '==', '!=', 'between', 'missing'];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "min - max" (also older "min-max", negative numbers and dates included) as its two ends. */
export function splitRange(value: string): [string, string] {
  const text = value || '';
  if (text.includes(' - ')) {
    const [min = '', max = ''] = text.split(' - ');
    return [min.trim(), max.trim()];
  }
  const dates = /^\s*(\d{4}-\d{2}-\d{2})\s*-\s*(\d{4}-\d{2}-\d{2})?\s*$/.exec(text);
  if (dates) return [dates[1] ?? '', dates[2] ?? ''];
  const numbers = /^\s*(-?[\d.,]*)-(-?[\d.,]*)\s*$/.exec(text);
  if (numbers) return [numbers[1] ?? '', numbers[2] ?? ''];
  return [text, ''];
}

export const joinRange = (min: string, max: string) => `${min.trim()} - ${max.trim()}`;

const isNumber = (value: string) => {
  const text = value.trim().replace(/,/g, '');
  return text !== '' && Number.isFinite(Number(text));
};
const isComparable = (value: string) => isNumber(value) || DATE.test(value.trim());

/** A rule as a short phrase ("> 5000", "between 1000 and 5000", "has no value"). */
export function describeRule(t: ScoringTranslate, condition: string, value: string): string {
  if (condition === 'missing') return t('describe.missing');
  if (condition === 'between') {
    const [min, max] = splitRange(value);
    return t('describe.between', { min, max });
  }
  return t('describe.compare', { condition, value });
}

/** The highest score the rules can give: each parameter's best rule, capped at its weight. */
export function maxPossibleScore(parameters: ScoringParameter[]): number {
  return parameters.reduce((sum, param) => {
    const best = Math.max(0, ...(param.rules || []).map((r) => Number(r.score) || 0));
    return sum + Math.max(0, Math.min(best, Number(param.weight) || 0));
  }, 0);
}

/** What has to be fixed before the configuration can be submitted. */
export function draftProblems(
  t: ScoringTranslate,
  parameters: ScoringParameter[],
  fields: ScoringField[],
): string[] {
  const problems: string[] = [];
  if (parameters.length === 0) problems.push(t('problems.addParameter'));
  const known = new Set(fields.map((f) => f.value));
  const seen = new Set<string>();
  parameters.forEach((param, index) => {
    const label = param.name || t('problems.parameterN', { n: index + 1 });
    if (!param.name) problems.push(t('problems.chooseField', { label }));
    else if (fields.length > 0 && !known.has(param.name)) {
      problems.push(t('problems.fieldUnavailable', { label }));
    }
    if (param.name && seen.has(param.name.toLowerCase())) {
      problems.push(t('problems.usedTwice', { label }));
    }
    seen.add(param.name.toLowerCase());
    if (!Number.isInteger(param.weight) || param.weight <= 0) {
      problems.push(t('problems.weight', { label }));
    }
    if (!param.rules?.length) problems.push(t('problems.addRule', { label }));
    (param.rules || []).forEach((rule, ruleIndex) => {
      const n = ruleIndex + 1;
      if (rule.condition === 'between') {
        const [min, max] = splitRange(rule.value);
        if (!isComparable(min) || !isComparable(max)) {
          problems.push(t('problems.range', { label, n }));
        } else if (
          (isNumber(min) && Number(min.replace(/,/g, '')) >= Number(max.replace(/,/g, ''))) ||
          (DATE.test(min) && min >= max)
        ) {
          problems.push(t('problems.rangeOrder', { label, n }));
        }
      } else if (['>', '<', '>=', '<='].includes(rule.condition) && !isComparable(rule.value)) {
        problems.push(t('problems.needsNumber', { label, n }));
      } else if (['==', '!='].includes(rule.condition) && !rule.value.trim()) {
        problems.push(t('problems.enterValue', { label, n }));
      }
      if (rule.score > param.weight) problems.push(t('problems.scoreTooHigh', { label, n }));
    });
  });
  return problems;
}

/**
 * Products whose loan amount tiers stop below the highest possible score: borrowers above the top
 * tier would match no tier and be declined. Salary advance products are not scored.
 */
export function tierWarnings(
  t: ScoringTranslate,
  maxScore: number,
  products: LoanProduct[],
): Record<string, string> {
  const warnings: Record<string, string> = {};
  for (const product of products) {
    const tiers = product.loanAmountTiers || [];
    if (product.isSalaryAdvance || tiers.length === 0) continue;
    const top = Math.max(...tiers.map((tier) => Number(tier.toScore)));
    if (maxScore > top) {
      warnings[product.id] = t('problems.tierWarning', { top, from: top + 1, max: maxScore });
    }
  }
  return warnings;
}
