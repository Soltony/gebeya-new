/**
 * Registration conditions in the reader's language, for staff screens (the
 * builder, the test panel, the approval's list of changes). policy.ts and
 * engine.ts stay identical to the server's copies and keep their English
 * sentences, which the server stores with each evaluation; this module words
 * the same conditions through the merchantOnboarding messages instead.
 *
 * Each operator is a whole sentence ("{subject} is at least {value} ago" /
 * "{subject} ቢያንስ ከ{value} በፊት ነው") because the word order differs by language.
 */
import type { Translate } from '@/shared/i18n/translate';
import { isMissing, type AnswerValue, type LabelOf, type TraceWords } from './engine';
import {
  inLocale,
  isFactKey,
  OPERATORS,
  VALUE_KIND_OF,
  type Condition,
  type Duration,
  type FactValue,
  type FieldDef,
  type RegistrationPolicy,
  type TestCondition,
} from './policy';

/** A translator bound to `merchantOnboarding`, and the reader's locale (for bilingual labels). */
export interface ConditionWords {
  t: Translate;
  locale: string;
}

type Fields = Pick<RegistrationPolicy, 'fields'>;

const number = (n: number) => n.toLocaleString('en-US');
const separator = (locale: string) => (locale === 'am' ? '፣ ' : ', ');

/** A static choice's label in the reader's language; other sources show their values. */
export function choiceLabel(field: FieldDef | undefined, value: string, locale: string): string {
  if (field?.options?.kind === 'static') {
    const option = field.options.options.find((o) => o.value === value);
    if (option) return inLocale(option.label, locale) || value;
  }
  return value;
}

/** The question's or fact's name. */
export function subjectIn(
  test: Pick<TestCondition, 'field' | 'fact'>,
  policy: Fields,
  words: ConditionWords,
): string {
  if (test.fact) return isFactKey(test.fact) ? words.t(`vocab.fact.${test.fact}`) : test.fact;
  const field = policy.fields.find((f) => f.key === test.field);
  return field ? inLocale(field.label, words.locale) || field.key : (test.field ?? '?');
}

export function durationIn(duration: Duration, words: ConditionWords): string {
  return words.t(`condition.duration.${duration.unit}`, { count: duration.amount });
}

function operandIn(
  test: TestCondition,
  policy: Fields,
  words: ConditionWords,
  labelOf: LabelOf,
): string {
  const value = test.value;
  const field = policy.fields.find((f) => f.key === test.field);
  switch (OPERATORS[test.operator].operand) {
    case 'none':
      return '';
    case 'list':
      return Array.isArray(value)
        ? value.map((v) => labelOf(field, v)).join(separator(words.locale))
        : '';
    case 'duration':
      return value && typeof value === 'object' && 'unit' in value ? durationIn(value, words) : '';
    case 'number':
      return typeof value === 'number' ? number(value) : '';
    case 'count':
      if (typeof value !== 'number') return '';
      if (test.operator === 'countAtLeast' || test.operator === 'countAtMost')
        return words.t(
          VALUE_KIND_OF[field?.type ?? 'text'] === 'files'
            ? 'condition.files'
            : 'condition.choices',
          { count: value },
        );
      return String(value);
    case 'numberRange':
    case 'dateRange':
      return '';
    default:
      return typeof value === 'string' ? `“${value}”` : '';
  }
}

/** "Business start date is at least 6 months ago", "(…) and (…)", in the reader's language. */
export function describeConditionIn(
  condition: Condition,
  policy: Fields,
  words: ConditionWords,
  labelOf: LabelOf = (field, value) => choiceLabel(field, value, words.locale),
): string {
  const { t } = words;
  if (condition.type === 'test') {
    const subject = subjectIn(condition, policy, words);
    const value = condition.value;
    if (condition.operator === 'between' || condition.operator === 'dateBetween') {
      const range =
        value && typeof value === 'object' && 'min' in value
          ? { min: number(value.min), max: number(value.max) }
          : value && typeof value === 'object' && 'from' in value
            ? { min: value.from, max: value.to }
            : { min: '…', max: '…' };
      return t(`condition.op.${condition.operator}`, { subject, ...range });
    }
    return t(`condition.op.${condition.operator}`, {
      subject,
      value: operandIn(condition, policy, words, labelOf) || '…',
    });
  }
  const parts = condition.conditions.map((c) => {
    const text = describeConditionIn(c, policy, words, labelOf);
    return c.type === 'group' ? `(${text})` : text;
  });
  const joined = parts.join(` ${t(condition.match === 'all' ? 'condition.and' : 'condition.or')} `);
  return condition.negate ? t('condition.not', { condition: joined }) : joined;
}

/** An answer or fact as a reviewer reads it. */
export function formatValueIn(
  value: AnswerValue | FactValue,
  field: FieldDef | undefined,
  words: ConditionWords,
  labelOf: LabelOf = (f, v) => choiceLabel(f, v, words.locale),
): string {
  const { t } = words;
  if (value === null || isMissing(value)) return t('condition.notAnswered');
  if (typeof value === 'boolean') return t(value ? 'condition.yes' : 'condition.no');
  if (typeof value === 'number')
    return field?.type === 'money' ? t('condition.birr', { amount: number(value) }) : number(value);
  if (Array.isArray(value)) {
    if (field?.type === 'file') return t('condition.files', { count: value.length });
    return value.map((v) => labelOf(field, v)).join(separator(words.locale));
  }
  return field && VALUE_KIND_OF[field.type] === 'choice' ? labelOf(field, value) : value;
}

/** Evaluation traces (engine.evaluatePolicy's `words`) in the reader's language. */
export function traceWordsIn(policy: Fields, words: ConditionWords, labelOf?: LabelOf): TraceWords {
  return {
    describe: (test) => describeConditionIn(test, policy, words, labelOf),
    format: (value, field) => formatValueIn(value, field, words, labelOf),
  };
}
