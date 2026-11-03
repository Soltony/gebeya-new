'use client';

import { ArrowDown, ArrowUp, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
import { Switch } from '@/shared/shadcn/switch';
import { cn } from '@/shared/gebeya/lib/utils';
import { builderChoices, uniqueKey } from '../../lib/builder-choices';
import { maxScoreOf } from '../../lib/engine';
import {
  FAIL_OUTCOMES,
  FAIL_OUTCOME_LABELS,
  blankRule,
  describeCondition,
  type FailOutcome,
  type FieldDef,
  type RegistrationPolicy,
  type Rule,
} from '../../lib/policy';
import type { BuilderOptions } from '../../types';
import { ConditionEditor } from './condition-editor';
import { LocalizedInput, NumberField, Setting, Pill } from './shared';

const FAIL_STYLES: Record<FailOutcome, string> = {
  DECLINE: 'border-red-300 bg-red-50 text-red-800',
  REVIEW: 'border-amber-300 bg-amber-50 text-amber-900',
  NONE: 'border-stone-300 bg-stone-50 text-stone-600',
};

const FAIL_HINTS: Record<FailOutcome, string> = {
  DECLINE:
    'The application is declined (on its own, or a reviewer is advised to decline, as the decision settings say).',
  REVIEW: 'A reviewer must look at it: it is never approved on its own.',
  NONE: 'Nothing happens; meeting it only adds points.',
};

/** The criteria: requirements over the answers and the facts the system looks up. */
export function RulesEditor({
  policy,
  options,
  readOnly,
  onChange,
}: Readonly<{
  policy: RegistrationPolicy;
  options: BuilderOptions;
  readOnly: boolean;
  onChange: (policy: RegistrationPolicy) => void;
}>) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = editingId ? (policy.rules.find((r) => r.id === editingId) ?? null) : null;
  const choices = builderChoices(policy, options);
  const labelOf = (field: FieldDef | undefined, value: string) =>
    (field && choices[field.key]?.find((o) => o.value === value)?.label.en) ?? value;
  const scoring = policy.decision.scoring.enabled;

  const setRules = (rules: Rule[]) => onChange({ ...policy, rules });
  const ids = () => new Set(policy.rules.map((r) => r.id));
  const move = (index: number, by: -1 | 1) => {
    const rules = [...policy.rules];
    const [rule] = rules.splice(index, 1);
    rules.splice(index + by, 0, rule!);
    setRules(rules);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-3 p-4 text-sm text-muted-foreground md:grid-cols-3">
          <p>
            <span className="font-medium text-foreground">Each rule is a requirement</span> on the
            answers and on facts the system looks up (an account already registered, an existing
            Gebeya account, a non-performing loan…). Tests combine with “all of” / “any of” groups.
          </p>
          <p>
            <span className="font-medium text-foreground">When it is not met</span> the application
            is declined, goes to a reviewer, or nothing happens. A rule can apply only to some
            applications (“applies when”).
          </p>
          <p>
            <span className="font-medium text-foreground">Points</span> add up to a score when
            scoring is on
            {scoring ? ` (best possible now: ${maxScoreOf(policy.rules)})` : ''}. Requirements
            marked for applicants are listed on the “Sell on Gebeya” page and given as decline
            reasons.
          </p>
        </CardContent>
      </Card>

      {policy.rules.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          No criteria: every complete application is accepted for review.
        </p>
      ) : null}

      {policy.rules.map((rule, index) => (
        <Card key={rule.id} className={cn(!rule.enabled && 'opacity-60')}>
          <CardContent className="flex flex-wrap items-start gap-4 p-4">
            <Switch
              checked={rule.enabled}
              disabled={readOnly}
              onCheckedChange={(enabled) =>
                setRules(policy.rules.map((r) => (r === rule ? { ...r, enabled } : r)))
              }
              aria-label={rule.enabled ? 'Turn the rule off' : 'Turn the rule on'}
              className="mt-1"
            />
            <button
              type="button"
              className="min-w-0 flex-1 space-y-1.5 text-left"
              onClick={() => setEditingId(rule.id)}
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{rule.name}</span>
                <Pill variant="outline" className={FAIL_STYLES[rule.onFail]}>
                  {rule.onFail === 'NONE' ? 'Points only' : FAIL_OUTCOME_LABELS[rule.onFail]}
                </Pill>
                {scoring && rule.points ? (
                  <Pill variant="secondary">
                    {rule.points > 0 ? `+${rule.points}` : rule.points} pts
                  </Pill>
                ) : null}
                {rule.showApplicant && rule.onFail !== 'NONE' ? (
                  <Pill variant="outline" className="text-[10px]">
                    Shown to applicants
                  </Pill>
                ) : null}
              </span>
              <span className="block text-sm text-muted-foreground">
                <span className="font-medium text-foreground">Requires: </span>
                {describeCondition(rule.requirement, policy, labelOf)}
              </span>
              {rule.appliesWhen ? (
                <span className="block text-xs text-muted-foreground">
                  <span className="font-medium">Only when: </span>
                  {describeCondition(rule.appliesWhen, policy, labelOf)}
                </span>
              ) : null}
            </button>
            <div className="flex">
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setEditingId(rule.id)}
                aria-label="Edit rule"
              >
                <Pencil className="h-4 w-4" />
              </Button>
              {readOnly ? null : (
                <>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    aria-label="Move up"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === policy.rules.length - 1}
                    onClick={() => move(index, 1)}
                    aria-label="Move down"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Duplicate rule"
                    onClick={() => {
                      const id = uniqueKey(`${rule.id}-copy`, ids());
                      const rules = [...policy.rules];
                      rules.splice(index + 1, 0, { ...rule, id, name: `${rule.name} (copy)` });
                      setRules(rules);
                      setEditingId(id);
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="hover:text-destructive"
                    aria-label="Remove rule"
                    onClick={() => setRules(policy.rules.filter((r) => r !== rule))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      ))}

      {readOnly ? null : (
        <Button
          variant="outline"
          onClick={() => {
            const rule = blankRule(uniqueKey('rule', ids()), policy);
            setRules([...policy.rules, rule]);
            setEditingId(rule.id);
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Add a rule
        </Button>
      )}

      <Sheet open={!!editing} onOpenChange={(open) => (open ? undefined : setEditingId(null))}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
          {editing ? (
            <RuleSettings
              rule={editing}
              policy={policy}
              choices={choices}
              readOnly={readOnly}
              onChange={(next) =>
                setRules(policy.rules.map((r) => (r.id === editing.id ? next : r)))
              }
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function RuleSettings({
  rule,
  policy,
  choices,
  readOnly,
  onChange,
}: Readonly<{
  rule: Rule;
  policy: RegistrationPolicy;
  choices: ReturnType<typeof builderChoices>;
  readOnly: boolean;
  onChange: (rule: Rule) => void;
}>) {
  const set = <K extends keyof Rule>(key: K, value: Rule[K]) => onChange({ ...rule, [key]: value });
  const context = { fields: policy.fields, allowFacts: true, choices };
  return (
    <fieldset disabled={readOnly} className="space-y-6 pb-10">
      <SheetHeader>
        <SheetTitle>{rule.name || 'Rule'}</SheetTitle>
        <SheetDescription>
          A requirement every application is checked against when it is submitted (and when a
          reviewer evaluates it again).
        </SheetDescription>
      </SheetHeader>

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <Setting label="Name" hint="For staff: shown on the application and the approval.">
          <Input value={rule.name} onChange={(e) => set('name', e.target.value)} />
        </Setting>
        <label className="flex items-center gap-2 pt-7 text-sm">
          <Switch checked={rule.enabled} onCheckedChange={(enabled) => set('enabled', enabled)} />
          On
        </label>
      </div>

      <Setting label="Requirement" hint="What a qualifying application meets.">
        <ConditionEditor
          value={rule.requirement}
          onChange={(c) => c && set('requirement', c)}
          context={context}
        />
      </Setting>

      <Setting label="Applies when" hint="Optional: the rule is skipped for other applications.">
        <ConditionEditor
          value={rule.appliesWhen}
          onChange={(appliesWhen) => set('appliesWhen', appliesWhen)}
          context={context}
          allowEmpty
          emptyLabel="Applies to every application"
        />
      </Setting>

      <div className="grid gap-4 sm:grid-cols-2">
        <Setting label="When it is not met" hint={FAIL_HINTS[rule.onFail]}>
          <Select value={rule.onFail} onValueChange={(v) => set('onFail', v as FailOutcome)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FAIL_OUTCOMES.map((outcome) => (
                <SelectItem key={outcome} value={outcome}>
                  {FAIL_OUTCOME_LABELS[outcome]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
        <Setting
          label="Points when met"
          hint={
            policy.decision.scoring.enabled
              ? 'Added to the score (negative points take some off).'
              : 'Scoring is off (Decisions tab): points are not counted.'
          }
        >
          <NumberField
            value={rule.points}
            step={1}
            onChange={(n) => set('points', Math.max(-1000, Math.min(1000, Math.round(n ?? 0))))}
          />
        </Setting>
      </div>

      <LocalizedInput
        label="The requirement in words"
        required
        multiline
        rows={2}
        value={rule.message}
        onChange={(message) => set('message', message)}
        hint="Write it as a requirement, e.g. “The business must have been operating for at least 6 months.”"
      />

      <label className="flex items-start justify-between gap-4 rounded-md border p-3">
        <span>
          <span className="block text-sm font-medium">Show to applicants</span>
          <span className="block text-xs text-muted-foreground">
            Listed among the requirements on the “Sell on Gebeya” page, and given as a reason when
            an application is declined for it. Turn off for checks applicants should not see (for
            example a non-performing loan).
          </span>
        </span>
        <Switch
          checked={rule.showApplicant}
          onCheckedChange={(showApplicant) => set('showApplicant', showApplicant)}
        />
      </label>
    </fieldset>
  );
}
