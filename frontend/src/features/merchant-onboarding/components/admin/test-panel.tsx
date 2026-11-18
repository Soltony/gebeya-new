'use client';

import { useOnboardingVocab, useRuleName } from './use-vocab';
import { useLocale, useTranslations } from 'next-intl';
import { issueText as issueWords } from '../store/question';
import { CheckCircle2, CircleDashed, Eraser, XCircle } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Switch } from '@/shared/shadcn/switch';
import { cn } from '@/shared/gebeya/lib/utils';
import { builderChoices } from '../../lib/builder-choices';
import {
  evaluatePolicy,
  nextStep,
  validateAnswers,
  type AnswerValue,
  type Answers,
} from '../../lib/engine';
import { traceWordsIn } from '../../lib/condition-words';
import { optionValuesOf } from '../../lib/form-helpers';
import {
  FACTS,
  FACT_KEYS,
  inLocale,
  type FactKey,
  type Facts,
  type FieldDef,
  type RegistrationPolicy,
} from '../../lib/policy';
import type { BuilderOptions, ResolvedOption } from '../../types';
import { OutcomeBadge, Setting, Pill } from './shared';

const UNANSWERED = '__unanswered';

export interface TestCase {
  answers: Answers;
  facts: Facts;
  today: string;
}

/** Tries the draft form and criteria on made-up answers and facts, exactly as the server would. */
export function TestPanel({
  policy,
  options,
  test,
  onChange,
}: Readonly<{
  policy: RegistrationPolicy;
  options: BuilderOptions;
  test: TestCase;
  onChange: (test: TestCase) => void;
}>) {
  const ruleName = useRuleName();
  const locale = useLocale();
  const tm = useTranslations('merchantOnboarding');
  const vocab = useOnboardingVocab();
  const tLabels = useTranslations('merchantOnboarding.labels');
  const tr = useTranslations('merchantOnboarding.testPanel');
  const choices = useMemo(() => builderChoices(policy, options), [policy, options]);
  const { state, issues } = useMemo(
    () =>
      validateAnswers(policy, test.answers, {
        today: test.today,
        options: optionValuesOf(choices),
      }),
    [policy, test.answers, test.today, choices],
  );
  const labelOf = useCallback(
    (field: FieldDef | undefined, value: string) => {
      const option = field && choices[field.key]?.find((o) => o.value === value);
      return option ? inLocale(option.label, locale) || value : value;
    },
    [choices, locale],
  );
  const evaluation = useMemo(
    () =>
      evaluatePolicy(policy, test.answers, {
        facts: test.facts,
        today: test.today,
        labelOf,
        words: traceWordsIn(policy, { t: tm, locale }, labelOf),
      }),
    [policy, test, labelOf, tm, locale],
  );
  const step = nextStep(evaluation, policy.decision);
  const setAnswer = (key: string, value: AnswerValue) =>
    onChange({ ...test, answers: { ...test.answers, [key]: value } });
  const setFact = (key: FactKey, value: boolean | number) =>
    onChange({ ...test, facts: { ...test.facts, [key]: value } });

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
      <div className="space-y-4">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-base">{tr('answers')}</CardTitle>
              <CardDescription>{tr('theQuestionsAskedFor')}</CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => onChange({ ...test, answers: {} })}>
              <Eraser className="mr-1 h-4 w-4" /> {tr('clear')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {state.visible.map((field) => (
              <Setting
                key={field.key}
                label={`${inLocale(field.label, locale)}${state.required.has(field.key) ? '' : tr('optionalSuffix')}`}
              >
                <AnswerInput
                  field={field}
                  value={test.answers[field.key] ?? null}
                  options={choices[field.key] ?? []}
                  onChange={(value) => setAnswer(field.key, value)}
                />
              </Setting>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tr('factsAndDate')}</CardTitle>
            <CardDescription>{tr('whatTheServerWould')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Setting label={tr('today')} hint={tr('agoAndFromToday')}>
              <Input
                type="date"
                className="w-48"
                value={test.today}
                onChange={(e) => e.target.value && onChange({ ...test, today: e.target.value })}
              />
            </Setting>
            {FACT_KEYS.map((key) =>
              FACTS[key].kind === 'boolean' ? (
                <label key={key} className="flex items-center justify-between gap-4 text-sm">
                  {vocab.fact(key)}
                  <Switch
                    checked={test.facts[key] === true}
                    onCheckedChange={(on) => setFact(key, on)}
                  />
                </label>
              ) : (
                <label key={key} className="flex items-center justify-between gap-4 text-sm">
                  {vocab.fact(key)}
                  <Input
                    type="number"
                    min={0}
                    className="h-8 w-24"
                    value={Number(test.facts[key] ?? 0)}
                    onChange={(e) => setFact(key, Math.max(0, Number(e.target.value) || 0))}
                  />
                </label>
              ),
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tr('result')}</CardTitle>
            <CardDescription>{tLabels(`step.${step}`)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <OutcomeBadge
              outcome={evaluation.outcome}
              score={evaluation.score}
              maxScore={evaluation.maxScore}
            />
            {evaluation.belowDeclineScore ? (
              <p className="text-sm text-destructive">{tr('theScoreIsBelow')}</p>
            ) : null}
            {evaluation.belowApprovalScore ? (
              <p className="text-sm text-amber-700">{tr('theScoreIsBelow2')}</p>
            ) : null}

            {issues.length ? (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
                <p className="font-medium text-amber-900">{tr('theseAnswersWouldStop')}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-amber-900">
                  {issues.map((issue) => (
                    <li key={issue.key}>
                      {inLocale(policy.fields.find((f) => f.key === issue.key)?.label, locale)}:{' '}
                      {issueWords(issue, tm, locale)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="space-y-2">
              {evaluation.rules.map((rule) => (
                <div key={rule.id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {rule.status === 'MET' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : rule.status === 'NOT_MET' ? (
                      <XCircle
                        className={cn(
                          'h-4 w-4',
                          rule.onFail === 'NONE' ? 'text-stone-400' : 'text-red-600',
                        )}
                      />
                    ) : (
                      <CircleDashed className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="font-medium">{ruleName(rule)}</span>
                    <span className="text-xs text-muted-foreground">
                      {rule.status === 'MET'
                        ? tr('met')
                        : rule.status === 'NOT_MET'
                          ? tr('notMet', {
                              effect:
                                rule.onFail === 'NONE'
                                  ? tr('noEffect')
                                  : vocab.failOutcome(rule.onFail).toLowerCase(),
                            })
                          : tr('doesNotApply')}
                    </span>
                    {rule.points ? (
                      <Pill variant="secondary">{tr('pts', { points: rule.points })}</Pill>
                    ) : null}
                  </div>
                  <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {rule.tests.map((t, i) => (
                      <li key={i} className="flex gap-2">
                        <span className={t.passed ? 'text-emerald-600' : 'text-red-600'}>
                          {t.passed ? '✓' : '✗'}
                        </span>
                        <span>
                          {t.test}{' '}
                          <span className="text-foreground">
                            {tr('seen', { actual: t.actual })}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function AnswerInput({
  field,
  value,
  options,
  onChange,
}: Readonly<{
  field: FieldDef;
  value: AnswerValue;
  options: ResolvedOption[];
  onChange: (value: AnswerValue) => void;
}>) {
  const tr = useTranslations('merchantOnboarding.testPanel');
  const locale = useLocale();
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  switch (field.type) {
    case 'date':
      return (
        <Input
          type="date"
          className="w-48"
          value={text}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
    case 'number':
    case 'money':
      return (
        <Input
          type="number"
          className="w-48"
          value={text}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
    case 'select':
      return (
        <Select
          value={text || UNANSWERED}
          onValueChange={(v) => onChange(v === UNANSWERED ? null : v)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            <SelectItem value={UNANSWERED}>{tr('notAnswered')}</SelectItem>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {inLocale(o.label, locale) || o.value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case 'multiselect': {
      const chosen = Array.isArray(value) ? value : [];
      return (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={chosen.includes(o.value)}
                onCheckedChange={(on) =>
                  onChange(on ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))
                }
              />
              {inLocale(o.label, locale) || o.value}
            </label>
          ))}
        </div>
      );
    }
    case 'yesno':
      return (
        <Select
          value={value === true ? 'yes' : value === false ? 'no' : UNANSWERED}
          onValueChange={(v) => onChange(v === 'yes' ? true : v === 'no' ? false : null)}
        >
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNANSWERED}>{tr('notAnswered')}</SelectItem>
            <SelectItem value="yes">{tr('yes')}</SelectItem>
            <SelectItem value="no">{tr('no')}</SelectItem>
          </SelectContent>
        </Select>
      );
    case 'checkbox':
      return (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={value === true} onCheckedChange={(on) => onChange(on === true)} />
          {tr('ticked')}
        </label>
      );
    case 'file': {
      const count = Array.isArray(value) ? value.length : 0;
      return (
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            max={field.maxFiles}
            className="w-24"
            value={count}
            onChange={(e) => {
              const n = Math.max(0, Math.min(field.maxFiles, Number(e.target.value) || 0));
              onChange(n ? Array.from({ length: n }, (_, i) => `test-file-${i + 1}`) : null);
            }}
          />
          <span className="text-sm text-muted-foreground">{tr('filesUploaded')}</span>
        </div>
      );
    }
    default:
      return <Input value={text} onChange={(e) => onChange(e.target.value || null)} />;
  }
}
