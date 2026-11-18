'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useMemo } from 'react';
import { DEFAULT_POLICY } from '../../lib/policy';
import type {
  CoreFieldKey,
  DateLimit,
  FactKey,
  FailOutcome,
  FieldType,
  FileKind,
  Operator,
  OptionSourceKind,
} from '../../lib/policy';
import type { ConditionWords } from '../../lib/condition-words';

/**
 * The builder's words (question types, tests, facts…) in the viewer's language,
 * from merchantOnboarding.vocab. The English names in lib/policy.ts stay for keys
 * and for what the server stores.
 */
export function useOnboardingVocab() {
  const t = useTranslations('merchantOnboarding.vocab');
  return useMemo(
    () => ({
      fieldType: (type: FieldType) => t(`fieldType.${type}`),
      optionSource: (kind: OptionSourceKind) => t(`optionSource.${kind}`),
      fileKind: (kind: FileKind) => t(`fileKind.${kind}`),
      dateLimit: (limit: DateLimit) => t(`dateLimit.${limit}`),
      failOutcome: (outcome: FailOutcome) => t(`failOutcome.${outcome}`),
      becomes: (key: CoreFieldKey) => t(`becomes.${key}`),
      operator: (op: Operator) => t(`operator.${op}`),
      fact: (key: FactKey) => t(`fact.${key}`),
    }),
    [t],
  );
}

export type OnboardingVocab = ReturnType<typeof useOnboardingVocab>;

/** Words for condition sentences (lib/condition-words) in the viewer's language. */
export function useConditionWords(): ConditionWords {
  const t = useTranslations('merchantOnboarding');
  const locale = useLocale();
  return useMemo(() => ({ t, locale }), [t, locale]);
}

/** English names of the built-in starting rules, by id. */
const DEFAULT_RULE_NAMES = new Map((DEFAULT_POLICY.rules ?? []).map((r) => [r.id, r.name]));

/**
 * A rule's name for staff: the built-in starting rules in the viewer's language
 * while they keep their id and English name; a name staff wrote shows as written.
 */
export function useRuleName() {
  const t = useTranslations('merchantOnboarding.defaultRules');
  return useCallback(
    (rule: { id: string; name: string }) =>
      DEFAULT_RULE_NAMES.get(rule.id) === rule.name && t.has(rule.id) ? t(rule.id) : rule.name,
    [t],
  );
}
