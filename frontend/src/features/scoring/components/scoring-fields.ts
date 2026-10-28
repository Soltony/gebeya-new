import type { LoanProduct, ScoringParameter } from '@/shared/gebeya/lib/types';

/**
 * Scoring Engine editor helpers. The checks mirror the backend's (scoring/domain/scoring-config.ts)
 * so the maker sees problems while editing; the backend checks again on submit and on approval.
 */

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

export const CONDITION_LABELS: Record<string, string> = {
  '>': '> (Greater Than)',
  '<': '< (Less Than)',
  '>=': '>= (Greater or Equal)',
  '<=': '<= (Less or Equal)',
  '==': '== (Equal)',
  '!=': '!= (Not Equal)',
  between: 'Between',
  missing: 'Has no value',
};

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

/** A rule as a short sentence ("> 5000", "between 1000 and 5000", "has no value"). */
export function describeRule(condition: string, value: string): string {
  if (condition === 'missing') return 'has no value';
  if (condition === 'between') {
    const [min, max] = splitRange(value);
    return `between ${min} and ${max}`;
  }
  return `${condition} ${value}`;
}

/** The highest score the rules can give: each parameter's best rule, capped at its weight. */
export function maxPossibleScore(parameters: ScoringParameter[]): number {
  return parameters.reduce((sum, param) => {
    const best = Math.max(0, ...(param.rules || []).map((r) => Number(r.score) || 0));
    return sum + Math.max(0, Math.min(best, Number(param.weight) || 0));
  }, 0);
}

/** What has to be fixed before the configuration can be submitted. */
export function draftProblems(parameters: ScoringParameter[], fields: ScoringField[]): string[] {
  const problems: string[] = [];
  if (parameters.length === 0) problems.push('Add at least one parameter.');
  const known = new Set(fields.map((f) => f.value));
  const seen = new Set<string>();
  parameters.forEach((param, index) => {
    const label = param.name || `Parameter ${index + 1}`;
    if (!param.name) problems.push(`${label}: choose a field.`);
    else if (fields.length > 0 && !known.has(param.name)) {
      problems.push(`${label}: this field cannot be used for scoring.`);
    }
    if (param.name && seen.has(param.name.toLowerCase())) problems.push(`${label}: used twice.`);
    seen.add(param.name.toLowerCase());
    if (!Number.isInteger(param.weight) || param.weight <= 0) {
      problems.push(`${label}: the weight must be a whole number above 0.`);
    }
    if (!param.rules?.length) problems.push(`${label}: add at least one rule.`);
    (param.rules || []).forEach((rule, ruleIndex) => {
      const ruleLabel = `${label}, rule ${ruleIndex + 1}`;
      if (rule.condition === 'between') {
        const [min, max] = splitRange(rule.value);
        if (!isComparable(min) || !isComparable(max)) {
          problems.push(`${ruleLabel}: enter both ends of the range.`);
        } else if (
          (isNumber(min) && Number(min.replace(/,/g, '')) >= Number(max.replace(/,/g, ''))) ||
          (DATE.test(min) && min >= max)
        ) {
          problems.push(`${ruleLabel}: the minimum must be below the maximum.`);
        }
      } else if (['>', '<', '>=', '<='].includes(rule.condition) && !isComparable(rule.value)) {
        problems.push(`${ruleLabel}: needs a number or a date.`);
      } else if (['==', '!='].includes(rule.condition) && !rule.value.trim()) {
        problems.push(`${ruleLabel}: enter a value.`);
      }
      if (rule.score > param.weight) problems.push(`${ruleLabel}: the score exceeds the weight.`);
    });
  });
  return problems;
}

/**
 * Products whose loan amount tiers stop below the highest possible score: borrowers above the top
 * tier would match no tier and be declined. Salary advance products are not scored.
 */
export function tierWarnings(maxScore: number, products: LoanProduct[]): Record<string, string> {
  const warnings: Record<string, string> = {};
  for (const product of products) {
    const tiers = product.loanAmountTiers || [];
    if (product.isSalaryAdvance || tiers.length === 0) continue;
    const top = Math.max(...tiers.map((t) => Number(t.toScore)));
    if (maxScore > top) {
      warnings[product.id] =
        `Tiers end at score ${top}; borrowers scoring ${top + 1}–${maxScore} would be declined. Extend the product's tiers first.`;
    }
  }
  return warnings;
}
