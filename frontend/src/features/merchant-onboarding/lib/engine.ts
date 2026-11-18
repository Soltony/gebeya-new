/* Kept identical to backend/src/modules/merchant-onboarding/application/engine.ts (frontend-copies.spec.ts there). */
/**
 * The registration engine: one pure evaluation of a policy, used by the
 * applicant's form (which questions show, which are required, what is
 * wrong), the builder's test panel and the server (submission, a reviewer's
 * re-evaluation), so the three always agree. No I/O: the facts the server
 * looks up are passed in.
 */
import {
  ACCOUNT_NUMBER_PATTERN,
  MAX_TEXT_LENGTH,
  VALUE_KIND_OF,
  describeCondition,
  isDay,
  isFactKey,
  optionLabel,
  orderedFields,
  type Condition,
  type DecisionSettings,
  type DurationUnit,
  type FactKey,
  type FactValue,
  type Facts,
  type FailOutcome,
  type FieldDef,
  type Localized,
  type Operator,
  type RegistrationPolicy,
  type Rule,
  type TestCondition,
} from './policy';

export type AnswerValue = string | number | boolean | string[] | null;
export type Answers = Record<string, AnswerValue>;

// ── Days ────────────────────────────────────────────────────────────────────

/** Today where the business is (Addis Ababa), yyyy-mm-dd. */
export function businessDay(now: Date = new Date(), timeZone = 'Africa/Addis_Ababa'): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dayParts(day: string): [number, number, number] {
  const [y = '1970', m = '1', d = '1'] = day.split('-');
  return [Number(y), Number(m), Number(d)];
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The day `amount` days, months or years after `day` (before, when negative); month ends clamp. */
export function shiftDay(day: string, amount: number, unit: DurationUnit): string {
  const [y, m, d] = dayParts(day);
  if (unit === 'days') return isoDay(Date.UTC(y, m - 1, d + amount));
  const months = unit === 'months' ? amount : amount * 12;
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(year, month, Math.min(d, lastDay)));
}

// ── Answers ─────────────────────────────────────────────────────────────────

export function isMissing(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** A question's answer in its stored form, or null when there is none (or it cannot be read). */
export function normalizeAnswer(field: FieldDef, raw: unknown): AnswerValue {
  switch (VALUE_KIND_OF[field.type]) {
    case 'text': {
      const value = typeof raw === 'number' ? String(raw) : raw;
      if (typeof value !== 'string') return null;
      // One character over the limit is kept, so the answer is reported too long.
      const trimmed = value.trim().slice(0, MAX_TEXT_LENGTH + 1);
      return trimmed || null;
    }
    case 'number': {
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
      if (typeof raw !== 'string') return null;
      const compact = raw.replace(/[\s,]/g, '');
      if (!compact) return null;
      const n = Number(compact);
      return Number.isFinite(n) ? n : null;
    }
    case 'date':
      return typeof raw === 'string' && isDay(raw.trim()) ? raw.trim() : null;
    case 'choice': {
      const value = typeof raw === 'number' ? String(raw) : raw;
      return typeof value === 'string' && value.trim() ? value.trim() : null;
    }
    case 'choices':
    case 'files': {
      if (!Array.isArray(raw)) return null;
      const values = raw
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim());
      const unique = [...new Set(values)].slice(0, 200);
      return unique.length ? unique : null;
    }
    case 'boolean':
      if (typeof raw === 'boolean') return raw;
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      return null;
  }
}

/** Every enabled question's answer in its stored form (a draft keeps hidden ones too). */
export function normalizeAnswers(
  policy: Pick<RegistrationPolicy, 'sections' | 'fields'>,
  raw: Record<string, unknown>,
): { answers: Answers; unreadable: string[] } {
  const answers: Answers = {};
  const unreadable: string[] = [];
  for (const field of policy.fields) {
    if (!field.enabled || !(field.key in raw)) continue;
    const value = normalizeAnswer(field, raw[field.key]);
    if (value === null && !isMissing(raw[field.key])) unreadable.push(field.key);
    answers[field.key] = value;
  }
  return { answers, unreadable };
}

export interface FormState {
  /** Answers of the questions asked, in their stored form. */
  answers: Answers;
  /** Questions asked, in order. */
  visible: FieldDef[];
  /** Keys of the questions that must be answered. */
  required: Set<string>;
  /** Keys whose answer could not be read (e.g. text in a number question). */
  unreadable: string[];
}

/**
 * Which questions are asked and required, given the answers so far. "Show
 * when" and "required when" use questions above, so one pass in order settles it.
 */
export function formState(
  policy: Pick<RegistrationPolicy, 'sections' | 'fields'>,
  raw: Record<string, unknown>,
  today: string,
): FormState {
  const answers: Answers = {};
  const visible: FieldDef[] = [];
  const required = new Set<string>();
  const unreadable: string[] = [];
  for (const field of orderedFields(policy)) {
    if (!field.enabled) continue;
    const scope: Scope = { answers, facts: {}, today };
    if (field.visibleWhen && !holds(field.visibleWhen, scope)) continue;
    visible.push(field);
    const value = normalizeAnswer(field, raw[field.key]);
    if (value === null && !isMissing(raw[field.key])) unreadable.push(field.key);
    answers[field.key] = value;
    if (field.required || (field.requiredWhen && holds(field.requiredWhen, scope)))
      required.add(field.key);
  }
  return { answers, visible, required, unreadable };
}

// ── Validation ──────────────────────────────────────────────────────────────

export const ISSUE_CODES = [
  'required',
  'mustAccept',
  'unreadable',
  'tooShort',
  'tooLong',
  'pattern',
  'email',
  'phone',
  'url',
  'accountNumber',
  'integer',
  'tooSmall',
  'tooLarge',
  'notPast',
  'notFuture',
  'option',
  'tooFew',
  'tooMany',
] as const;
export type IssueCode = (typeof ISSUE_CODES)[number];

/** What is wrong with one answer. `limit` is the length, value or count the code refers to. */
export interface FieldIssue {
  key: string;
  code: IssueCode;
  limit?: number;
  /** The question's own words for a pattern it expects. */
  message?: Localized;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;

/** Longest answer when the question sets no limit. */
export function maxLengthOf(field: FieldDef): number {
  return field.maxLength ?? (field.type === 'textarea' ? 2000 : 200);
}

export function isWebAddress(value: string): boolean {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch {
    return false;
  }
}

/** The choices a question allows: given (other sources), or its own typed ones. */
function allowedValues(
  field: FieldDef,
  options: Readonly<Record<string, readonly string[]>> | undefined,
): readonly string[] | null {
  const given = options?.[field.key];
  if (given) return given;
  if (field.options?.kind === 'static') return field.options.options.map((o) => o.value);
  return null;
}

/**
 * Problems with the answers of the questions asked. `options` gives the
 * values of choices that come from elsewhere (branches, categories, lists);
 * without them, only typed choices are checked.
 */
export function validateAnswers(
  policy: Pick<RegistrationPolicy, 'sections' | 'fields'>,
  raw: Record<string, unknown>,
  context: { today: string; options?: Readonly<Record<string, readonly string[]>> },
): { state: FormState; issues: FieldIssue[] } {
  const state = formState(policy, raw, context.today);
  const issues: FieldIssue[] = [];
  const add = (key: string, code: IssueCode, extra: Partial<FieldIssue> = {}) =>
    issues.push({ key, code, ...extra });

  for (const field of state.visible) {
    const { key } = field;
    const value = state.answers[key] ?? null;
    if (state.unreadable.includes(key)) {
      add(key, 'unreadable');
      continue;
    }
    if (field.type === 'checkbox') {
      if (state.required.has(key) && value !== true) add(key, 'mustAccept');
      continue;
    }
    if (isMissing(value)) {
      if (state.required.has(key)) add(key, 'required');
      continue;
    }
    switch (VALUE_KIND_OF[field.type]) {
      case 'text': {
        const answer = String(value);
        if (field.minLength != null && answer.length < field.minLength)
          add(key, 'tooShort', { limit: field.minLength });
        else if (answer.length > maxLengthOf(field))
          add(key, 'tooLong', { limit: maxLengthOf(field) });
        else if (field.type === 'email' && !EMAIL.test(answer)) add(key, 'email');
        else if (
          field.type === 'phone' &&
          !(PHONE.test(answer) && answer.replace(/\D/g, '').length >= 7)
        )
          add(key, 'phone');
        else if (field.type === 'url' && !isWebAddress(answer)) add(key, 'url');
        else if (key === 'accountNumber' && !ACCOUNT_NUMBER_PATTERN.test(answer))
          add(key, 'accountNumber');
        else if (field.pattern && !safeTest(field.pattern, answer))
          add(key, 'pattern', { message: field.patternMessage });
        break;
      }
      case 'number': {
        const n = Number(value);
        const min = field.min ?? (field.type === 'money' ? 0 : null);
        if (field.integer && !Number.isInteger(n)) add(key, 'integer');
        else if (min != null && n < min) add(key, 'tooSmall', { limit: min });
        else if (field.max != null && n > field.max) add(key, 'tooLarge', { limit: field.max });
        break;
      }
      case 'date': {
        const day = String(value);
        if (field.dateLimit === 'past' && day > context.today) add(key, 'notPast');
        if (field.dateLimit === 'future' && day < context.today) add(key, 'notFuture');
        break;
      }
      case 'choice': {
        const allowed = allowedValues(field, context.options);
        if (allowed && !allowed.includes(String(value))) add(key, 'option');
        break;
      }
      case 'choices': {
        const chosen = value as string[];
        const allowed = allowedValues(field, context.options);
        if (allowed && chosen.some((v) => !allowed.includes(v))) add(key, 'option');
        else if (field.minSelected != null && chosen.length < field.minSelected)
          add(key, 'tooFew', { limit: field.minSelected });
        else if (field.maxSelected != null && chosen.length > field.maxSelected)
          add(key, 'tooMany', { limit: field.maxSelected });
        break;
      }
      case 'files': {
        const files = value as string[];
        if (files.length > field.maxFiles) add(key, 'tooMany', { limit: field.maxFiles });
        break;
      }
      case 'boolean':
        break;
    }
  }
  return { state, issues };
}

/** English words for an issue (server messages, the builder's test panel). */
export function issueText(issue: FieldIssue): string {
  const limit = issue.limit ?? 0;
  switch (issue.code) {
    case 'required':
      return 'Answer this question.';
    case 'mustAccept':
      return 'Tick this box to continue.';
    case 'unreadable':
      return 'This answer could not be read.';
    case 'tooShort':
      return `Enter at least ${limit} characters.`;
    case 'tooLong':
      return `Enter at most ${limit} characters.`;
    case 'pattern':
      return issue.message?.en || 'This answer is not in the expected format.';
    case 'email':
      return 'Enter a valid e-mail address.';
    case 'phone':
      return 'Enter a valid phone number.';
    case 'url':
      return 'Enter a valid web address.';
    case 'accountNumber':
      return 'The account number starts with 7 and has 13 digits.';
    case 'integer':
      return 'Enter a whole number.';
    case 'tooSmall':
      return `Enter ${limit.toLocaleString('en-US')} or more.`;
    case 'tooLarge':
      return `Enter ${limit.toLocaleString('en-US')} or less.`;
    case 'notPast':
      return 'Pick today or an earlier date.';
    case 'notFuture':
      return 'Pick today or a later date.';
    case 'option':
      return 'Pick one of the choices offered.';
    case 'tooFew':
      return `Pick at least ${limit}.`;
    case 'tooMany':
      return `Pick at most ${limit}.`;
  }
}

// ── Conditions ──────────────────────────────────────────────────────────────

export interface Scope {
  answers: Answers;
  facts: Facts;
  /** yyyy-mm-dd: what "ago" and "from today" count from. */
  today: string;
}

/** Negative tests an unanswered question meets. */
const MET_WHEN_MISSING = new Set<Operator>([
  'isNotSet',
  'notEquals',
  'notContains',
  'noneOf',
  'includesNone',
]);

function subjectValue(test: TestCondition, scope: Scope): AnswerValue | FactValue {
  if (test.fact) return isFactKey(test.fact) ? (scope.facts[test.fact] ?? null) : null;
  return test.field ? (scope.answers[test.field] ?? null) : null;
}

const lower = (value: unknown) =>
  (typeof value === 'string' ? value : (JSON.stringify(value) ?? '')).trim().toLowerCase();

function safeTest(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern, 'iu').test(value);
  } catch {
    return false;
  }
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.replace(/[\s,]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Whether one test holds (no trace). */
export function testHolds(test: TestCondition, scope: Scope): boolean {
  const value = subjectValue(test, scope);
  const { operator } = test;
  if (operator === 'isSet') return !isMissing(value);
  if (isMissing(value)) return MET_WHEN_MISSING.has(operator);
  const operand = test.value ?? null;
  const list = Array.isArray(operand) ? operand.map(lower) : [];
  const values = Array.isArray(value) ? value.map(lower) : [lower(value)];
  const n = asNumber(value);
  const target = typeof operand === 'number' ? operand : null;
  const day = typeof value === 'string' ? value : '';
  const duration = operand && typeof operand === 'object' && 'unit' in operand ? operand : null;
  switch (operator) {
    case 'isNotSet':
      return false;
    case 'equals':
      return lower(value) === lower(operand);
    case 'notEquals':
      return lower(value) !== lower(operand);
    case 'contains':
      return lower(value).includes(lower(operand));
    case 'notContains':
      return !lower(value).includes(lower(operand));
    case 'startsWith':
      return lower(value).startsWith(lower(operand));
    case 'endsWith':
      return lower(value).endsWith(lower(operand));
    case 'matches':
      return typeof operand === 'string' && safeTest(operand, String(value).trim());
    case 'lengthAtLeast':
      return target != null && String(value).trim().length >= target;
    case 'lengthAtMost':
      return target != null && String(value).trim().length <= target;
    case 'oneOf':
      return list.includes(lower(value));
    case 'noneOf':
      return !list.includes(lower(value));
    case 'eq':
      return n != null && target != null && n === target;
    case 'ne':
      return n != null && target != null && n !== target;
    case 'gt':
      return n != null && target != null && n > target;
    case 'gte':
      return n != null && target != null && n >= target;
    case 'lt':
      return n != null && target != null && n < target;
    case 'lte':
      return n != null && target != null && n <= target;
    case 'between':
      return (
        n != null &&
        !!operand &&
        typeof operand === 'object' &&
        'min' in operand &&
        n >= operand.min &&
        n <= operand.max
      );
    case 'before':
      return typeof operand === 'string' && day < operand;
    case 'after':
      return typeof operand === 'string' && day > operand;
    case 'dateBetween':
      return (
        !!operand &&
        typeof operand === 'object' &&
        'from' in operand &&
        day >= operand.from &&
        day <= operand.to
      );
    case 'atLeastAgo':
      return !!duration && day <= shiftDay(scope.today, -duration.amount, duration.unit);
    case 'lessThanAgo':
      return !!duration && day > shiftDay(scope.today, -duration.amount, duration.unit);
    case 'atLeastAhead':
      return !!duration && day >= shiftDay(scope.today, duration.amount, duration.unit);
    case 'lessThanAhead':
      return !!duration && day < shiftDay(scope.today, duration.amount, duration.unit);
    case 'includesAny':
      return values.some((v) => list.includes(v));
    case 'includesAll':
      return list.every((v) => values.includes(v));
    case 'includesNone':
      return !values.some((v) => list.includes(v));
    case 'countAtLeast':
      return target != null && Array.isArray(value) && value.length >= target;
    case 'countAtMost':
      return target != null && Array.isArray(value) && value.length <= target;
    case 'isTrue':
      return value === true;
    case 'isFalse':
      return value === false;
  }
}

/** Whether a condition holds. */
export function holds(condition: Condition, scope: Scope): boolean {
  if (condition.type === 'test') return testHolds(condition, scope);
  const results = condition.conditions.map((c) => holds(c, scope));
  const met = condition.match === 'all' ? results.every(Boolean) : results.some(Boolean);
  return condition.negate ? !met : met;
}

/** One test as a reviewer reads it: what was tested, the value seen, the result. */
export interface TestTrace {
  test: string;
  actual: string;
  passed: boolean;
}

export type LabelOf = (field: FieldDef | undefined, value: string) => string;

/** A value as a reviewer reads it. */
export function formatValue(
  value: AnswerValue | FactValue,
  field: FieldDef | undefined,
  labelOf: LabelOf = optionLabel,
): string {
  if (value === null || isMissing(value)) return 'not answered';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number')
    return `${value.toLocaleString('en-US')}${field?.type === 'money' ? ' Birr' : ''}`;
  if (Array.isArray(value)) {
    if (field?.type === 'file') return `${value.length} file${value.length === 1 ? '' : 's'}`;
    return value.map((v) => labelOf(field, v)).join(', ');
  }
  return field && VALUE_KIND_OF[field.type] === 'choice' ? labelOf(field, value) : value;
}

/**
 * How traces are worded: English by default (what the server records); the
 * builder's test panel passes words in the reader's language.
 */
export interface TraceWords {
  describe: (test: TestCondition) => string;
  format: (value: AnswerValue | FactValue, field: FieldDef | undefined) => string;
}

/** Evaluates every test (no short cut), recording each for the reviewer. */
function traced(
  condition: Condition,
  scope: Scope,
  policy: Pick<RegistrationPolicy, 'fields'>,
  out: TestTrace[],
  words: TraceWords,
): boolean {
  if (condition.type === 'test') {
    const passed = testHolds(condition, scope);
    const field = condition.field
      ? policy.fields.find((f) => f.key === condition.field)
      : undefined;
    out.push({
      test: words.describe(condition),
      actual: words.format(subjectValue(condition, scope), field),
      passed,
    });
    return passed;
  }
  const results = condition.conditions.map((c) => traced(c, scope, policy, out, words));
  const met = condition.match === 'all' ? results.every(Boolean) : results.some(Boolean);
  return condition.negate ? !met : met;
}

// ── Evaluation ──────────────────────────────────────────────────────────────

export type RuleStatus = 'MET' | 'NOT_MET' | 'NOT_APPLICABLE';

export interface RuleResult {
  id: string;
  name: string;
  status: RuleStatus;
  onFail: FailOutcome;
  /** Points this rule added to the score. */
  points: number;
  message: Localized;
  showApplicant: boolean;
  tests: TestTrace[];
}

/** PASS: meets everything; REVIEW: a reviewer must look; DECLINE: fails a "decline" rule or the score. */
export type Outcome = 'PASS' | 'REVIEW' | 'DECLINE';

export interface Evaluation {
  outcome: Outcome;
  /** Null when scoring is off. */
  score: number | null;
  maxScore: number | null;
  /** The score is below the decline mark (DECLINE without a rule). */
  belowDeclineScore: boolean;
  /** The score is below the approval mark (REVIEW without a rule). */
  belowApprovalScore: boolean;
  rules: RuleResult[];
  facts: Facts;
  today: string;
}

/** Runs every enabled rule over the answers of the questions asked and the facts. */
export function evaluatePolicy(
  policy: Pick<RegistrationPolicy, 'sections' | 'fields' | 'rules' | 'decision'>,
  raw: Record<string, unknown>,
  context: { facts: Facts; today: string; labelOf?: LabelOf; words?: TraceWords },
): Evaluation {
  const labelOf = context.labelOf ?? optionLabel;
  const words: TraceWords = context.words ?? {
    describe: (test) => describeCondition(test, policy, labelOf),
    format: (value, field) => formatValue(value, field, labelOf),
  };
  const { answers } = formState(policy, raw, context.today);
  const scope: Scope = { answers, facts: context.facts, today: context.today };
  const rules = policy.rules
    .filter((rule) => rule.enabled)
    .map((rule): RuleResult => {
      const base = {
        id: rule.id,
        name: rule.name,
        onFail: rule.onFail,
        message: rule.message,
        showApplicant: rule.showApplicant,
      };
      const applies: TestTrace[] = [];
      if (rule.appliesWhen && !traced(rule.appliesWhen, scope, policy, applies, words))
        return { ...base, status: 'NOT_APPLICABLE', points: 0, tests: applies };
      const tests: TestTrace[] = [];
      const met = traced(rule.requirement, scope, policy, tests, words);
      return { ...base, status: met ? 'MET' : 'NOT_MET', points: met ? rule.points : 0, tests };
    });

  const { scoring } = policy.decision;
  const score = scoring.enabled ? rules.reduce((sum, r) => sum + r.points, 0) : null;
  const maxScore = scoring.enabled ? maxScoreOf(policy.rules) : null;
  const belowDeclineScore =
    score != null && scoring.declineBelow != null && score < scoring.declineBelow;
  const belowApprovalScore =
    score != null && scoring.approveFrom != null && score < scoring.approveFrom;
  const failed = (onFail: FailOutcome) =>
    rules.some((r) => r.status === 'NOT_MET' && r.onFail === onFail);
  const outcome: Outcome =
    failed('DECLINE') || belowDeclineScore
      ? 'DECLINE'
      : failed('REVIEW') || belowApprovalScore
        ? 'REVIEW'
        : 'PASS';
  return {
    outcome,
    score,
    maxScore,
    belowDeclineScore,
    belowApprovalScore,
    rules,
    facts: context.facts,
    today: context.today,
  };
}

/** The highest score the rules can give: every positive rule met. */
export function maxScoreOf(rules: readonly Rule[]): number {
  return rules.filter((r) => r.enabled).reduce((sum, r) => sum + Math.max(0, r.points), 0);
}

/** What happens to a submitted application: declined or approved on its own, or a reviewer decides. */
export type NextStep = 'DECLINE' | 'APPROVE' | 'REVIEW';

export function nextStep(evaluation: Evaluation, decision: DecisionSettings): NextStep {
  if (evaluation.outcome === 'DECLINE') return decision.autoDecline ? 'DECLINE' : 'REVIEW';
  if (evaluation.outcome === 'PASS') return decision.autoApprove ? 'APPROVE' : 'REVIEW';
  return 'REVIEW';
}

/** What a reviewer is advised to do. */
export const RECOMMENDATION: Record<Outcome, 'APPROVE' | 'REVIEW' | 'DECLINE'> = {
  PASS: 'APPROVE',
  REVIEW: 'REVIEW',
  DECLINE: 'DECLINE',
};

/** The requirements an applicant did not meet, when the policy lets them see them. */
export function declineReasons(evaluation: Evaluation, decision: DecisionSettings): Localized[] {
  if (!decision.showDeclineReasons) return [];
  return evaluation.rules
    .filter((r) => r.status === 'NOT_MET' && r.onFail === 'DECLINE' && r.showApplicant)
    .map((r) => r.message);
}

/** The requirements listed for applicants before they apply. */
export function publicRequirements(
  policy: Pick<RegistrationPolicy, 'rules'>,
): Array<{ id: string; message: Localized }> {
  return policy.rules
    .filter((r) => r.enabled && r.showApplicant && r.onFail !== 'NONE')
    .map((r) => ({ id: r.id, message: r.message }));
}

/** The facts a policy's rules use, so the server looks up only those. */
export function factsUsed(policy: Pick<RegistrationPolicy, 'rules'>): Set<FactKey> {
  const used = new Set<FactKey>();
  const visit = (condition: Condition | null) => {
    if (!condition) return;
    if (condition.type === 'test') {
      if (condition.fact && isFactKey(condition.fact)) used.add(condition.fact);
      return;
    }
    condition.conditions.forEach(visit);
  };
  for (const rule of policy.rules) {
    if (!rule.enabled) continue;
    visit(rule.appliesWhen);
    visit(rule.requirement);
  }
  return used;
}
