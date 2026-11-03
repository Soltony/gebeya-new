'use client';

import { CheckCircle2, CircleDashed, Eraser, XCircle } from 'lucide-react';
import { useMemo } from 'react';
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
  issueText,
  nextStep,
  validateAnswers,
  type AnswerValue,
  type Answers,
} from '../../lib/engine';
import { optionValuesOf } from '../../lib/form-helpers';
import {
  FACTS,
  FACT_KEYS,
  FAIL_OUTCOME_LABELS,
  type FactKey,
  type Facts,
  type FieldDef,
  type RegistrationPolicy,
} from '../../lib/policy';
import type { BuilderOptions, ResolvedOption } from '../../types';
import { OutcomeBadge, Setting, Pill } from './shared';

const UNANSWERED = '__unanswered';

const STEP_TEXT = {
  DECLINE: 'Declined on its own',
  APPROVE: 'Approved on its own: the merchant is created',
  REVIEW: 'Goes to a reviewer',
} as const;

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
  const choices = useMemo(() => builderChoices(policy, options), [policy, options]);
  const { state, issues } = useMemo(
    () =>
      validateAnswers(policy, test.answers, {
        today: test.today,
        options: optionValuesOf(choices),
      }),
    [policy, test.answers, test.today, choices],
  );
  const evaluation = useMemo(
    () =>
      evaluatePolicy(policy, test.answers, {
        facts: test.facts,
        today: test.today,
        labelOf: (field, value) =>
          (field && choices[field.key]?.find((o) => o.value === value)?.label.en) ?? value,
      }),
    [policy, test, choices],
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
              <CardTitle className="text-base">Answers</CardTitle>
              <CardDescription>
                The questions asked for these answers (follow-ups appear as you answer).
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => onChange({ ...test, answers: {} })}>
              <Eraser className="mr-1 h-4 w-4" /> Clear
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {state.visible.map((field) => (
              <Setting
                key={field.key}
                label={`${field.label.en}${state.required.has(field.key) ? '' : ' (optional)'}`}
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
            <CardTitle className="text-base">Facts and date</CardTitle>
            <CardDescription>
              What the server would look up when the application is submitted.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Setting label="Today" hint="“Ago” and “from today” count from this day.">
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
                  {FACTS[key].label}
                  <Switch
                    checked={test.facts[key] === true}
                    onCheckedChange={(on) => setFact(key, on)}
                  />
                </label>
              ) : (
                <label key={key} className="flex items-center justify-between gap-4 text-sm">
                  {FACTS[key].label}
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
            <CardTitle className="text-base">Result</CardTitle>
            <CardDescription>{STEP_TEXT[step]}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <OutcomeBadge
              outcome={evaluation.outcome}
              score={evaluation.score}
              maxScore={evaluation.maxScore}
            />
            {evaluation.belowDeclineScore ? (
              <p className="text-sm text-destructive">The score is below the decline mark.</p>
            ) : null}
            {evaluation.belowApprovalScore ? (
              <p className="text-sm text-amber-700">
                The score is below the mark for approving on its own.
              </p>
            ) : null}

            {issues.length ? (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
                <p className="font-medium text-amber-900">
                  These answers would stop the applicant from submitting:
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-amber-900">
                  {issues.map((issue) => (
                    <li key={issue.key}>
                      {policy.fields.find((f) => f.key === issue.key)?.label.en}: {issueText(issue)}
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
                    <span className="font-medium">{rule.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {rule.status === 'MET'
                        ? 'met'
                        : rule.status === 'NOT_MET'
                          ? `not met · ${rule.onFail === 'NONE' ? 'no effect' : FAIL_OUTCOME_LABELS[rule.onFail].toLowerCase()}`
                          : 'does not apply'}
                    </span>
                    {rule.points ? <Pill variant="secondary">+{rule.points} pts</Pill> : null}
                  </div>
                  <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {rule.tests.map((t, i) => (
                      <li key={i} className="flex gap-2">
                        <span className={t.passed ? 'text-emerald-600' : 'text-red-600'}>
                          {t.passed ? '✓' : '✗'}
                        </span>
                        <span>
                          {t.test} <span className="text-foreground">— seen: {t.actual}</span>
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
            <SelectItem value={UNANSWERED}>Not answered</SelectItem>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label.en}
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
              {o.label.en}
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
            <SelectItem value={UNANSWERED}>Not answered</SelectItem>
            <SelectItem value="yes">Yes</SelectItem>
            <SelectItem value="no">No</SelectItem>
          </SelectContent>
        </Select>
      );
    case 'checkbox':
      return (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={value === true} onCheckedChange={(on) => onChange(on === true)} />
          Ticked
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
          <span className="text-sm text-muted-foreground">files uploaded</span>
        </div>
      );
    }
    default:
      return <Input value={text} onChange={(e) => onChange(e.target.value || null)} />;
  }
}
