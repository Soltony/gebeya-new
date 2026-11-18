'use client';

import { useConditionWords, useOnboardingVocab, useRuleName } from './use-vocab';
import { useTranslations } from 'next-intl';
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
  blankRule,
  type FailOutcome,
  type FieldDef,
  type RegistrationPolicy,
  type Rule,
  inLocale,
} from '../../lib/policy';
import { describeConditionIn } from '../../lib/condition-words';
import type { BuilderOptions } from '../../types';
import { ConditionEditor } from './condition-editor';
import { LocalizedInput, NumberField, Setting, Pill } from './shared';

const FAIL_STYLES: Record<FailOutcome, string> = {
  DECLINE: 'border-red-300 bg-red-50 text-red-800',
  REVIEW: 'border-amber-300 bg-amber-50 text-amber-900',
  NONE: 'border-stone-300 bg-stone-50 text-stone-600',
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
  const ruleName = useRuleName();
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.rulesEditor');
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = editingId ? (policy.rules.find((r) => r.id === editingId) ?? null) : null;
  const choices = builderChoices(policy, options);
  const words = useConditionWords();
  const labelOf = (field: FieldDef | undefined, value: string) => {
    const option = field && choices[field.key]?.find((o) => o.value === value);
    return option ? inLocale(option.label, words.locale) || value : value;
  };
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
            <span className="font-medium text-foreground">{t('eachRuleIsA')}</span>{' '}
            {t('onTheAnswersAnd')}
          </p>
          <p>
            <span className="font-medium text-foreground">{t('whenItIsNot')}</span>{' '}
            {t('theApplicationIsDeclined')}
          </p>
          <p>
            <span className="font-medium text-foreground">{t('points')}</span> {t('addUpToA')}
            {scoring ? t('bestPossibleNow', { rules: maxScoreOf(policy.rules) }) : ''}
            {t('requirementsMarkedForApplicants')}
          </p>
        </CardContent>
      </Card>

      {policy.rules.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('noCriteriaEveryComplete')}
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
              aria-label={rule.enabled ? t('turnTheRuleOff') : t('turnTheRuleOn')}
              className="mt-1"
            />
            <button
              type="button"
              className="min-w-0 flex-1 space-y-1.5 text-left"
              onClick={() => setEditingId(rule.id)}
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{ruleName(rule)}</span>
                <Pill variant="outline" className={FAIL_STYLES[rule.onFail]}>
                  {rule.onFail === 'NONE' ? t('pointsOnly') : vocab.failOutcome(rule.onFail)}
                </Pill>
                {scoring && rule.points ? (
                  <Pill variant="secondary">
                    {t('pts', { value: rule.points > 0 ? `+${rule.points}` : rule.points })}
                  </Pill>
                ) : null}
                {rule.showApplicant && rule.onFail !== 'NONE' ? (
                  <Pill variant="outline" className="text-[10px]">
                    {t('shownToApplicants')}
                  </Pill>
                ) : null}
              </span>
              <span className="block text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{t('requires')} </span>
                {describeConditionIn(rule.requirement, policy, words, labelOf)}
              </span>
              {rule.appliesWhen ? (
                <span className="block text-xs text-muted-foreground">
                  <span className="font-medium">{t('onlyWhen')} </span>
                  {describeConditionIn(rule.appliesWhen, policy, words, labelOf)}
                </span>
              ) : null}
            </button>
            <div className="flex">
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setEditingId(rule.id)}
                aria-label={t('editRule')}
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
                    aria-label={t('moveUp')}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === policy.rules.length - 1}
                    onClick={() => move(index, 1)}
                    aria-label={t('moveDown')}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('duplicateRule')}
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
                    aria-label={t('removeRule')}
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
          <Plus className="mr-1 h-4 w-4" /> {t('addARule')}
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
  const ruleName = useRuleName();
  const vocab = useOnboardingVocab();
  const tLabels = useTranslations('merchantOnboarding.labels');
  const t = useTranslations('merchantOnboarding.rulesEditor');
  const set = <K extends keyof Rule>(key: K, value: Rule[K]) => onChange({ ...rule, [key]: value });
  const context = { fields: policy.fields, allowFacts: true, choices };
  return (
    <fieldset disabled={readOnly} className="space-y-6 pb-10">
      <SheetHeader>
        <SheetTitle>{ruleName(rule) || t('rule')}</SheetTitle>
        <SheetDescription>{t('aRequirementEveryApplication')}</SheetDescription>
      </SheetHeader>

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <Setting label={t('name')} hint={t('forStaffShownOn')}>
          <Input value={rule.name} onChange={(e) => set('name', e.target.value)} />
        </Setting>
        <label className="flex items-center gap-2 pt-7 text-sm">
          <Switch checked={rule.enabled} onCheckedChange={(enabled) => set('enabled', enabled)} />
          {t('on')}
        </label>
      </div>

      <Setting label={t('requirement')} hint={t('whatAQualifyingApplication')}>
        <ConditionEditor
          value={rule.requirement}
          onChange={(c) => c && set('requirement', c)}
          context={context}
        />
      </Setting>

      <Setting label={t('appliesWhen')} hint={t('optionalTheRuleIs')}>
        <ConditionEditor
          value={rule.appliesWhen}
          onChange={(appliesWhen) => set('appliesWhen', appliesWhen)}
          context={context}
          allowEmpty
          emptyLabel={t('appliesToEveryApplication')}
        />
      </Setting>

      <div className="grid gap-4 sm:grid-cols-2">
        <Setting label={t('whenItIsNot')} hint={tLabels(`failHint.${rule.onFail}`)}>
          <Select value={rule.onFail} onValueChange={(v) => set('onFail', v as FailOutcome)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FAIL_OUTCOMES.map((outcome) => (
                <SelectItem key={outcome} value={outcome}>
                  {vocab.failOutcome(outcome)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
        <Setting
          label={t('pointsWhenMet')}
          hint={policy.decision.scoring.enabled ? t('addedToTheScore') : t('scoringIsOffDecisions')}
        >
          <NumberField
            value={rule.points}
            step={1}
            onChange={(n) => set('points', Math.max(-1000, Math.min(1000, Math.round(n ?? 0))))}
          />
        </Setting>
      </div>

      <LocalizedInput
        label={t('theRequirementInWords')}
        required
        multiline
        rows={2}
        value={rule.message}
        onChange={(message) => set('message', message)}
        hint={t('writeItAsA')}
      />

      <label className="flex items-start justify-between gap-4 rounded-md border p-3">
        <span>
          <span className="block text-sm font-medium">{t('showToApplicants')}</span>
          <span className="block text-xs text-muted-foreground">
            {t('listedAmongTheRequirements')}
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
