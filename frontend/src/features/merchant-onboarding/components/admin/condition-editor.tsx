'use client';

import { useConditionWords, useOnboardingVocab } from './use-vocab';
import { useLocale, useTranslations } from 'next-intl';
import { FolderPlus, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/shared/shadcn/button';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Switch } from '@/shared/shadcn/switch';
import { cn } from '@/shared/gebeya/lib/utils';
import { businessDay } from '../../lib/engine';
import {
  DURATION_UNITS,
  DURATION_LABELS,
  FACT_KEYS,
  MAX_CONDITION_DEPTH,
  OPERATORS,
  VALUE_KIND_OF,
  conditionProblems,
  operatorsFor,
  subjectKind,
  type Condition,
  type ConditionValue,
  type DurationUnit,
  type FieldDef,
  type GroupCondition,
  type Operator,
  type TestCondition,
  inLocale,
} from '../../lib/policy';
import { describeConditionIn } from '../../lib/condition-words';
import type { ResolvedOption } from '../../types';
import { NumberField } from './shared';

export interface ConditionContext {
  /** Questions a test may name. */
  fields: FieldDef[];
  /** Facts may be tested (criteria); never in "show when" / "required when". */
  allowFacts: boolean;
  /** The choices of choice questions, for "is one of" and the like. */
  choices: Record<string, ResolvedOption[]>;
}

const asGroup = (condition: Condition): GroupCondition =>
  condition.type === 'group' ? condition : { type: 'group', match: 'all', conditions: [condition] };

/** The operand a fresh test of this operator starts with. */
function defaultValue(operator: Operator): ConditionValue | undefined {
  switch (OPERATORS[operator].operand) {
    case 'none':
      return undefined;
    case 'text':
    case 'pattern':
      return '';
    case 'count':
      return 1;
    case 'number':
      return 0;
    case 'numberRange':
      return { min: 0, max: 0 };
    case 'date':
      return businessDay();
    case 'dateRange':
      return { from: businessDay(), to: businessDay() };
    case 'duration':
      return { amount: 6, unit: 'months' };
    case 'list':
      return [];
  }
}

function freshTest(context: ConditionContext): TestCondition {
  const field = context.fields.find((f) => f.enabled) ?? context.fields[0];
  if (!field && context.allowFacts)
    return { type: 'test', fact: 'phoneHasAccount', operator: 'isFalse' };
  return { type: 'test', field: field?.key ?? 'businessName', operator: 'isSet' };
}

/**
 * A condition: tests on answers (and facts, for criteria) combined with
 * "all"/"any" groups, nested up to MAX_CONDITION_DEPTH. `value` null means
 * "no condition" when `allowEmpty`.
 */
export function ConditionEditor({
  value,
  onChange,
  context,
  allowEmpty,
  emptyLabel,
}: Readonly<{
  value: Condition | null;
  onChange: (value: Condition | null) => void;
  context: ConditionContext;
  allowEmpty?: boolean;
  emptyLabel?: string;
}>) {
  const t = useTranslations('merchantOnboarding.conditionEditor');
  const words = useConditionWords();
  if (!value) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed p-3 text-sm">
        <span className="text-muted-foreground">{emptyLabel ?? t('always')}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            onChange({ type: 'group', match: 'all', conditions: [freshTest(context)] })
          }
        >
          <Plus className="mr-1 h-4 w-4" /> {t('addACondition')}
        </Button>
      </div>
    );
  }
  const labelOf = (field: FieldDef | undefined, v: string) => {
    const option = field && context.choices[field.key]?.find((o) => o.value === v);
    return option ? inLocale(option.label, words.locale) || v : v;
  };
  const problems = conditionProblems(
    value,
    { fields: context.fields },
    context.allowFacts
      ? {}
      : {
          onlyFields: new Set(context.fields.map((f) => f.key)),
        },
  );
  return (
    <div className="space-y-2">
      <GroupEditor
        group={asGroup(value)}
        depth={1}
        context={context}
        onChange={(group) => onChange(group)}
        onRemove={allowEmpty ? () => onChange(null) : undefined}
      />
      <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{t('inWords')} </span>
        {describeConditionIn(value, { fields: context.fields }, words, labelOf)}
      </p>
      {problems.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-xs font-medium text-destructive">
          {problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function GroupEditor({
  group,
  depth,
  context,
  onChange,
  onRemove,
}: Readonly<{
  group: GroupCondition;
  depth: number;
  context: ConditionContext;
  onChange: (group: GroupCondition) => void;
  onRemove?: () => void;
}>) {
  const t = useTranslations('merchantOnboarding.conditionEditor');
  const set = (index: number, next: Condition) =>
    onChange({ ...group, conditions: group.conditions.map((c, i) => (i === index ? next : c)) });
  const remove = (index: number) =>
    onChange({ ...group, conditions: group.conditions.filter((_, i) => i !== index) });
  return (
    <div
      className={cn('space-y-2 rounded-md border p-3', depth > 1 ? 'bg-muted/30' : 'bg-background')}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{t('meets')}</span>
        <Select
          value={group.match}
          onValueChange={(match) => onChange({ ...group, match: match as GroupCondition['match'] })}
        >
          <SelectTrigger className="h-8 w-[120px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('allOf')}</SelectItem>
            <SelectItem value="any">{t('anyOf')}</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-muted-foreground">{t('these')}</span>
        <label className="ml-2 inline-flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={!!group.negate}
            onCheckedChange={(negate) => onChange({ ...group, negate: negate || undefined })}
            aria-label={t('turnTheGroupAround')}
          />
          {t('not')}
        </label>
        {onRemove ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto text-muted-foreground hover:text-destructive"
            onClick={onRemove}
          >
            <Trash2 className="mr-1 h-4 w-4" />
            {depth === 1 ? t('removeTheCondition') : t('removeGroup')}
          </Button>
        ) : null}
      </div>
      <div className="space-y-2">
        {group.conditions.map((condition, index) =>
          condition.type === 'group' ? (
            <GroupEditor
              key={index}
              group={condition}
              depth={depth + 1}
              context={context}
              onChange={(next) => set(index, next)}
              onRemove={() => remove(index)}
            />
          ) : (
            <TestEditor
              key={index}
              test={condition}
              context={context}
              onChange={(next) => set(index, next)}
              onRemove={group.conditions.length > 1 || depth > 1 ? () => remove(index) : undefined}
            />
          ),
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            onChange({ ...group, conditions: [...group.conditions, freshTest(context)] })
          }
        >
          <Plus className="mr-1 h-4 w-4" /> {t('test')}
        </Button>
        {depth < MAX_CONDITION_DEPTH ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onChange({
                ...group,
                conditions: [
                  ...group.conditions,
                  {
                    type: 'group',
                    match: group.match === 'all' ? 'any' : 'all',
                    conditions: [freshTest(context)],
                  },
                ],
              })
            }
          >
            <FolderPlus className="mr-1 h-4 w-4" /> {t('group')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const subjectId = (test: TestCondition) =>
  test.fact ? `fact:${test.fact}` : `field:${test.field ?? ''}`;

function TestEditor({
  test,
  context,
  onChange,
  onRemove,
}: Readonly<{
  test: TestCondition;
  context: ConditionContext;
  onChange: (test: TestCondition) => void;
  onRemove?: () => void;
}>) {
  const locale = useLocale();
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.conditionEditor');
  const kind = subjectKind(test, { fields: context.fields });
  const operators = kind ? operatorsFor(kind) : [];
  const field = test.field ? context.fields.find((f) => f.key === test.field) : undefined;

  const pickSubject = (id: string) => {
    const [source, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
    const next: TestCondition =
      source === 'fact'
        ? { type: 'test', fact: key as TestCondition['fact'], operator: 'isSet' }
        : { type: 'test', field: key, operator: 'isSet' };
    const nextKind = subjectKind(next, { fields: context.fields });
    // The first test of the kind after "is answered" / "is not answered".
    const operator = nextKind ? (operatorsFor(nextKind)[2] ?? 'isSet') : 'isSet';
    onChange({ ...next, operator, value: defaultValue(operator) });
  };

  return (
    <div className="flex flex-wrap items-start gap-2 rounded-md border bg-background p-2">
      <Select value={subjectId(test)} onValueChange={pickSubject}>
        <SelectTrigger className="h-9 w-full min-w-[220px] sm:w-[260px]">
          <SelectValue placeholder={t('questionOrFact')} />
        </SelectTrigger>
        <SelectContent className="max-h-80">
          <SelectGroup>
            <SelectLabel>{t('questions')}</SelectLabel>
            {context.fields.map((f) => (
              <SelectItem key={f.key} value={`field:${f.key}`}>
                {inLocale(f.label, locale) || f.key}
                <span className="ml-1 text-xs text-muted-foreground">
                  · {vocab.fieldType(f.type)}
                  {f.enabled ? '' : t('off')}
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
          {context.allowFacts ? (
            <SelectGroup>
              <SelectLabel>{t('factsTheSystemLooks')}</SelectLabel>
              {FACT_KEYS.map((key) => (
                <SelectItem key={key} value={`fact:${key}`}>
                  {vocab.fact(key)}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
        </SelectContent>
      </Select>

      <Select
        value={operators.includes(test.operator) ? test.operator : undefined}
        onValueChange={(operator) => {
          const op = operator as Operator;
          const sameOperand = OPERATORS[op].operand === OPERATORS[test.operator].operand;
          onChange({ ...test, operator: op, value: sameOperand ? test.value : defaultValue(op) });
        }}
      >
        <SelectTrigger className="h-9 w-full min-w-[180px] sm:w-[210px]">
          <SelectValue placeholder={t('test')} />
        </SelectTrigger>
        <SelectContent>
          {operators.map((op) => (
            <SelectItem key={op} value={op}>
              {vocab.operator(op)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="min-w-0 flex-1">
        <OperandEditor
          test={test}
          field={field}
          context={context}
          onChange={(value) => onChange({ ...test, value })}
        />
      </div>

      {onRemove ? (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-9 w-9 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          aria-label={t('removeTest')}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  );
}

function OperandEditor({
  test,
  field,
  context,
  onChange,
}: Readonly<{
  test: TestCondition;
  field: FieldDef | undefined;
  context: ConditionContext;
  onChange: (value: ConditionValue | undefined) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('merchantOnboarding.conditionEditor');
  const value = test.value;
  const object = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  switch (OPERATORS[test.operator].operand) {
    case 'none':
      return null;
    case 'text':
      return (
        <Input
          className="h-9"
          value={typeof value === 'string' ? value : ''}
          placeholder={t('text')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'pattern':
      return (
        <div className="space-y-1">
          <Input
            className="h-9 font-mono"
            value={typeof value === 'string' ? value : ''}
            placeholder={t('eGAaD')}
            onChange={(e) => onChange(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t('aRegularExpressionCapitals')}</p>
        </div>
      );
    case 'count':
    case 'number':
      return (
        <div className="flex items-center gap-2">
          <NumberField
            className="h-9 w-40"
            value={typeof value === 'number' ? value : null}
            min={OPERATORS[test.operator].operand === 'count' ? 0 : undefined}
            onChange={(n) => onChange(n ?? 0)}
          />
          <span className="text-xs text-muted-foreground">
            {test.operator === 'countAtLeast' || test.operator === 'countAtMost'
              ? field && VALUE_KIND_OF[field.type] === 'files'
                ? 'files'
                : 'choices'
              : test.operator === 'lengthAtLeast' || test.operator === 'lengthAtMost'
                ? 'characters'
                : field?.type === 'money'
                  ? t('birr')
                  : ''}
          </span>
        </div>
      );
    case 'numberRange': {
      const range = object && 'min' in object ? object : { min: 0, max: 0 };
      return (
        <div className="flex items-center gap-2">
          <NumberField
            className="h-9 w-32"
            value={range.min}
            onChange={(n) => onChange({ ...range, min: n ?? 0 })}
          />
          <span className="text-xs text-muted-foreground">{t('and')}</span>
          <NumberField
            className="h-9 w-32"
            value={range.max}
            onChange={(n) => onChange({ ...range, max: n ?? 0 })}
          />
        </div>
      );
    }
    case 'date':
      return (
        <Input
          type="date"
          className="h-9 w-44"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'dateRange': {
      const range =
        object && 'from' in object ? object : { from: businessDay(), to: businessDay() };
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            className="h-9 w-44"
            value={range.from}
            onChange={(e) => onChange({ ...range, from: e.target.value })}
          />
          <span className="text-xs text-muted-foreground">{t('and')}</span>
          <Input
            type="date"
            className="h-9 w-44"
            value={range.to}
            onChange={(e) => onChange({ ...range, to: e.target.value })}
          />
        </div>
      );
    }
    case 'duration': {
      const duration =
        object && 'unit' in object ? object : { amount: 6, unit: 'months' as DurationUnit };
      return (
        <div className="flex items-center gap-2">
          <NumberField
            className="h-9 w-24"
            min={0}
            value={duration.amount}
            onChange={(n) => onChange({ ...duration, amount: Math.max(0, Math.round(n ?? 0)) })}
          />
          <Select
            value={duration.unit}
            onValueChange={(unit) => onChange({ ...duration, unit: unit as DurationUnit })}
          >
            <SelectTrigger className="h-9 w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DURATION_UNITS.map((unit) => (
                <SelectItem key={unit} value={unit}>
                  {DURATION_LABELS[unit][1]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }
    case 'list': {
      const chosen = Array.isArray(value) ? value : [];
      const options = field ? (context.choices[field.key] ?? []) : [];
      if (options.length === 0)
        return (
          <div className="space-y-1">
            <Input
              className="h-9"
              value={chosen.join(', ')}
              placeholder={t('valuesSeparatedByCommas')}
              onChange={(e) =>
                onChange(
                  e.target.value
                    .split(',')
                    .map((v) => v.trim())
                    .filter(Boolean),
                )
              }
            />
            <p className="text-xs text-muted-foreground">{t('comparedWithoutRegardTo')}</p>
          </div>
        );
      return (
        <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
          {options.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={chosen.includes(option.value)}
                onCheckedChange={(on) =>
                  onChange(
                    on ? [...chosen, option.value] : chosen.filter((v) => v !== option.value),
                  )
                }
              />
              {inLocale(option.label, locale) || option.value}
            </label>
          ))}
        </div>
      );
    }
  }
}
