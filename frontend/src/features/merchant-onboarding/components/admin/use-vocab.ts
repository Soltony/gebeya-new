'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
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
