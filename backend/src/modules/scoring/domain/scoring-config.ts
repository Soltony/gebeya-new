import {
  maxAchievableScore,
  parseRange,
  RULE_CONDITIONS,
  toDate,
  toNumber,
} from '#modules/loans/domain/scoring-rules.js';

/** One rule of a submitted scoring configuration, normalised. */
export interface ConfigRule {
  field: string;
  condition: string;
  value: string;
  score: number;
}

/** One parameter of a submitted scoring configuration, normalised. */
export interface ConfigParameter {
  name: string;
  weight: number;
  rules: ConfigRule[];
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

const isComparable = (value: string): boolean => toNumber(value) !== null || toDate(value) !== null;

/**
 * Normalises a submitted configuration (each rule reads its parameter's field)
 * and lists what is wrong with it. `availableFields` are the parameters the
 * provider's data can supply.
 */
export function checkScoringConfig(
  submitted: unknown,
  availableFields: readonly string[],
): { parameters: ConfigParameter[]; problems: string[] } {
  const problems: string[] = [];
  if (!Array.isArray(submitted)) {
    return { parameters: [], problems: ['The configuration has no parameter list.'] };
  }
  if (submitted.length === 0) problems.push('Add at least one parameter.');

  const available = new Set(availableFields);
  const seen = new Set<string>();
  const parameters = submitted.map((raw, index): ConfigParameter => {
    const param = asRecord(raw);
    const name = text(param['name']).trim();
    const label = name || `Parameter ${index + 1}`;
    const weight = Number(param['weight']);

    if (!name) problems.push(`${label}: choose a field.`);
    else if (!available.has(name)) problems.push(`${label}: this field cannot be used for scoring.`);
    if (name && seen.has(name.toLowerCase())) {
      problems.push(`${label}: used more than once (it would be counted twice).`);
    }
    seen.add(name.toLowerCase());
    if (!Number.isInteger(weight) || weight <= 0) {
      problems.push(`${label}: the weight must be a whole number above 0.`);
    }

    const rawRules = Array.isArray(param['rules']) ? (param['rules'] as unknown[]) : [];
    if (rawRules.length === 0) problems.push(`${label}: add at least one rule.`);
    const rules = rawRules.map((rawRule, ruleIndex): ConfigRule => {
      const rule = asRecord(rawRule);
      const ruleLabel = `${label}, rule ${ruleIndex + 1}`;
      const condition = text(rule['condition']);
      const value = condition === 'missing' ? '' : text(rule['value']).trim();
      const score = Number(rule['score']);

      if (!(RULE_CONDITIONS as readonly string[]).includes(condition)) {
        problems.push(`${ruleLabel}: unknown condition "${condition}".`);
      } else if (condition === 'between') {
        const range = parseRange(value);
        if (!range) problems.push(`${ruleLabel}: enter both ends of the range.`);
        else if (range.min >= range.max) {
          problems.push(`${ruleLabel}: the range minimum must be below its maximum.`);
        }
      } else if (['>', '<', '>=', '<='].includes(condition) && !isComparable(value)) {
        problems.push(`${ruleLabel}: "${condition}" needs a number or a date (yyyy-mm-dd).`);
      } else if ((condition === '==' || condition === '!=') && !value) {
        problems.push(`${ruleLabel}: enter a value.`);
      }
      if (!Number.isInteger(score) || score < 0) {
        problems.push(`${ruleLabel}: the score must be a whole number of 0 or more.`);
      } else if (Number.isInteger(weight) && score > weight) {
        problems.push(`${ruleLabel}: the score cannot exceed the weight (${weight}).`);
      }
      return { field: name, condition, value, score };
    });

    return { name, weight, rules };
  });

  return { parameters, problems };
}

/** A product's loan amount tiers, as far as score coverage is concerned. */
export interface ProductTierRange {
  name: string;
  isSalaryAdvance: boolean;
  tiers: ReadonlyArray<{ fromScore: number; toScore: number }>;
}

/**
 * Products whose tiers stop below the configuration's highest possible score:
 * borrowers above the top tier would match no tier and be declined. Salary
 * advance products do not use scoring; products without tiers lend nothing yet.
 */
export function tierCoverageProblems(
  parameters: readonly ConfigParameter[],
  products: readonly ProductTierRange[],
): string[] {
  const maxScore = maxAchievableScore(parameters);
  const problems: string[] = [];
  for (const product of products) {
    if (product.isSalaryAdvance || product.tiers.length === 0) continue;
    const top = Math.max(...product.tiers.map((t) => t.toScore));
    if (maxScore > top) {
      problems.push(
        `"${product.name}": loan amount tiers end at score ${top}, but this configuration can score up to ${maxScore}. ` +
          `Borrowers scoring above ${top} would be declined; extend the product's tiers first.`,
      );
    }
  }
  return problems;
}
