import type { Translate } from '@/shared/i18n/translate';
import { describeConditionIn, type ConditionWords } from './condition-words';
import {
  inLocale,
  type Condition,
  type FieldDef,
  type RegistrationPolicy,
  type Rule,
} from './policy';

/**
 * One difference between two versions of the form and criteria, in words. `area`
 * groups the changes; its name is merchantOnboarding.policyDiff.area.<area>.
 */
export interface PolicyChange {
  area: 'Registration' | 'Sections' | 'Questions' | 'Criteria' | 'Decisions' | 'Approval';
  kind: 'added' | 'removed' | 'changed';
  name: string;
  details: string[];
}

/** `t` is bound to merchantOnboarding: words under policyDiff, names under vocab. */
const yesNo = (value: boolean, t: Translate) => (value ? t('policyDiff.yes') : t('policyDiff.no'));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const words = (
  condition: Condition | null,
  policy: RegistrationPolicy,
  none: string,
  cw: ConditionWords,
) => (condition ? describeConditionIn(condition, policy, cw) : none);

function fieldDetails(
  a: FieldDef,
  b: FieldDef,
  before: RegistrationPolicy,
  after: RegistrationPolicy,
  t: Translate,
  locale: string,
) {
  const cw = { t, locale };
  const details: string[] = [];
  const note = (label: string, from: string, to: string) =>
    details.push(t('policyDiff.change', { label: t(`policyDiff.label.${label}`), from, to }));
  const always = t('policyDiff.always');
  const never = t('policyDiff.never');
  if (!same(a.label, b.label))
    note('question', `“${inLocale(a.label, locale)}”`, `“${inLocale(b.label, locale)}”`);
  if (a.type !== b.type)
    note('type', t(`vocab.fieldType.${a.type}`), t(`vocab.fieldType.${b.type}`));
  if (a.section !== b.section) note('section', a.section, b.section);
  if (a.enabled !== b.enabled) note('asked', yesNo(a.enabled, t), yesNo(b.enabled, t));
  if (a.required !== b.required) note('required', yesNo(a.required, t), yesNo(b.required, t));
  if (!same(a.visibleWhen, b.visibleWhen))
    note(
      'shownWhen',
      words(a.visibleWhen, before, always, cw),
      words(b.visibleWhen, after, always, cw),
    );
  if (!same(a.requiredWhen, b.requiredWhen))
    note(
      'requiredWhen',
      words(a.requiredWhen, before, never, cw),
      words(b.requiredWhen, after, never, cw),
    );
  if (!same(a.options, b.options)) details.push(t('policyDiff.choicesChanged'));
  if (!same(a.help, b.help)) details.push(t('policyDiff.helpChanged'));
  if (a.showTerms !== b.showTerms)
    note('linksToTerms', yesNo(a.showTerms, t), yesNo(b.showTerms, t));
  for (const key of [
    'minLength',
    'maxLength',
    'pattern',
    'min',
    'max',
    'integer',
    'dateLimit',
    'minSelected',
    'maxSelected',
    'accept',
    'maxFiles',
    'maxSizeMb',
  ] as const) {
    if (!same(a[key], b[key])) note(key, JSON.stringify(a[key]), JSON.stringify(b[key]));
  }
  return details;
}

function ruleDetails(
  a: Rule,
  b: Rule,
  before: RegistrationPolicy,
  after: RegistrationPolicy,
  t: Translate,
  locale: string,
) {
  const cw = { t, locale };
  const details: string[] = [];
  const note = (label: string, from: string, to: string) =>
    details.push(t('policyDiff.change', { label: t(`policyDiff.label.${label}`), from, to }));
  const always = t('policyDiff.always');
  if (a.name !== b.name) note('name', `“${a.name}”`, `“${b.name}”`);
  if (a.enabled !== b.enabled) note('on', yesNo(a.enabled, t), yesNo(b.enabled, t));
  if (!same(a.requirement, b.requirement))
    note('requires', words(a.requirement, before, '—', cw), words(b.requirement, after, '—', cw));
  if (!same(a.appliesWhen, b.appliesWhen))
    note(
      'appliesWhen',
      words(a.appliesWhen, before, always, cw),
      words(b.appliesWhen, after, always, cw),
    );
  if (a.onFail !== b.onFail)
    note('whenNotMet', t(`vocab.failOutcome.${a.onFail}`), t(`vocab.failOutcome.${b.onFail}`));
  if (a.points !== b.points) note('points', String(a.points), String(b.points));
  if (!same(a.message, b.message)) details.push(t('policyDiff.wordingChanged'));
  if (a.showApplicant !== b.showApplicant)
    note('shownToApplicants', yesNo(a.showApplicant, t), yesNo(b.showApplicant, t));
  return details;
}

/** Decision and approval settings, named under policyDiff.label. */
const DECISION_KEYS = [
  'autoDecline',
  'autoApprove',
  'dualControl',
  'reapplyAfterDays',
  'showDeclineReasons',
  'scoring.enabled',
  'scoring.declineBelow',
  'scoring.approveFrom',
];
const APPROVAL_KEYS = [
  'merchantStatus',
  'bnplEnabled',
  'defaultBranchId',
  'createUser',
  'roleName',
];
const labelKey = (key: string) => key.replace('.', '_');

const shown = (value: unknown, t: Translate) =>
  typeof value === 'boolean'
    ? yesNo(value, t)
    : value == null
      ? t('policyDiff.none')
      : String(value);

/**
 * What `after` changes compared with `before` (null: the built-in template).
 * `t` is bound to merchantOnboarding.
 */
export function policyDiff(
  before: RegistrationPolicy,
  after: RegistrationPolicy,
  t: Translate,
  locale = 'en',
): PolicyChange[] {
  const changes: PolicyChange[] = [];
  const openClosed = (open: boolean) => (open ? t('policyDiff.open') : t('policyDiff.closed'));

  const registration: string[] = [];
  if (before.open !== after.open)
    registration.push(
      t('policyDiff.change', {
        label: t('policyDiff.label.applications'),
        from: openClosed(before.open),
        to: openClosed(after.open),
      }),
    );
  if (!same(before.intro, after.intro)) registration.push(t('policyDiff.introChanged'));
  if (!same(before.closedMessage, after.closedMessage))
    registration.push(t('policyDiff.closedMessageChanged'));
  if (!same(before.terms, after.terms))
    registration.push(
      !before.terms?.body.en
        ? t('policyDiff.termsWritten')
        : !after.terms?.body.en
          ? t('policyDiff.termsRemoved')
          : t('policyDiff.termsChanged'),
    );
  if (registration.length)
    changes.push({
      area: 'Registration',
      kind: 'changed',
      name: t('policyDiff.sellPage'),
      details: registration,
    });

  for (const section of after.sections) {
    const old = before.sections.find((s) => s.id === section.id);
    if (!old)
      changes.push({
        area: 'Sections',
        kind: 'added',
        name: inLocale(section.title, locale),
        details: [],
      });
    else if (!same(old, section))
      changes.push({
        area: 'Sections',
        kind: 'changed',
        name: inLocale(section.title, locale),
        details: [t('policyDiff.titleOrDescriptionChanged')],
      });
  }
  for (const section of before.sections)
    if (!after.sections.some((s) => s.id === section.id))
      changes.push({
        area: 'Sections',
        kind: 'removed',
        name: inLocale(section.title, locale),
        details: [],
      });
  if (
    same(before.sections.map((s) => s.id).sort(), after.sections.map((s) => s.id).sort()) &&
    !same(
      before.sections.map((s) => s.id),
      after.sections.map((s) => s.id),
    )
  )
    changes.push({
      area: 'Sections',
      kind: 'changed',
      name: t('policyDiff.stepOrder'),
      details: [],
    });

  for (const field of after.fields) {
    const old = before.fields.find((f) => f.key === field.key);
    if (!old)
      changes.push({
        area: 'Questions',
        kind: 'added',
        name: inLocale(field.label, locale),
        details: [
          field.required
            ? t('policyDiff.typeRequired', { type: t(`vocab.fieldType.${field.type}`) })
            : t(`vocab.fieldType.${field.type}`),
        ],
      });
    else {
      const details = fieldDetails(old, field, before, after, t, locale);
      if (details.length)
        changes.push({
          area: 'Questions',
          kind: 'changed',
          name: inLocale(field.label, locale),
          details,
        });
    }
  }
  for (const field of before.fields)
    if (!after.fields.some((f) => f.key === field.key))
      changes.push({
        area: 'Questions',
        kind: 'removed',
        name: inLocale(field.label, locale),
        details: [],
      });

  for (const rule of after.rules) {
    const old = before.rules.find((r) => r.id === rule.id);
    if (!old)
      changes.push({
        area: 'Criteria',
        kind: 'added',
        name: rule.name,
        details: [
          t('policyDiff.requires', {
            condition: describeConditionIn(rule.requirement, after, { t, locale }),
          }),
          rule.points
            ? t('policyDiff.whenNotMetPoints', {
                outcome: t(`vocab.failOutcome.${rule.onFail}`),
                points: rule.points,
              })
            : t('policyDiff.whenNotMet', { outcome: t(`vocab.failOutcome.${rule.onFail}`) }),
        ],
      });
    else {
      const details = ruleDetails(old, rule, before, after, t, locale);
      if (details.length)
        changes.push({ area: 'Criteria', kind: 'changed', name: rule.name, details });
    }
  }
  for (const rule of before.rules)
    if (!after.rules.some((r) => r.id === rule.id))
      changes.push({ area: 'Criteria', kind: 'removed', name: rule.name, details: [] });

  const flat = (policy: RegistrationPolicy) => ({
    ...policy.decision,
    'scoring.enabled': policy.decision.scoring.enabled,
    'scoring.declineBelow': policy.decision.scoring.declineBelow,
    'scoring.approveFrom': policy.decision.scoring.approveFrom,
  });
  const decisions = DECISION_KEYS.filter(
    (key) =>
      !same(
        flat(before)[key as keyof ReturnType<typeof flat>],
        flat(after)[key as keyof ReturnType<typeof flat>],
      ),
  ).map((key) =>
    t('policyDiff.change', {
      label: t(`policyDiff.label.${labelKey(key)}`),
      from: shown(flat(before)[key as keyof ReturnType<typeof flat>], t),
      to: shown(flat(after)[key as keyof ReturnType<typeof flat>], t),
    }),
  );
  if (decisions.length)
    changes.push({
      area: 'Decisions',
      kind: 'changed',
      name: t('policyDiff.area.Decisions'),
      details: decisions,
    });

  const approval = APPROVAL_KEYS.filter(
    (key) =>
      !same(
        before.approval[key as keyof RegistrationPolicy['approval']],
        after.approval[key as keyof RegistrationPolicy['approval']],
      ),
  ).map((key) =>
    t('policyDiff.change', {
      label: t(`policyDiff.label.${key}`),
      from: shown(before.approval[key as keyof RegistrationPolicy['approval']], t),
      to: shown(after.approval[key as keyof RegistrationPolicy['approval']], t),
    }),
  );
  if (approval.length)
    changes.push({
      area: 'Approval',
      kind: 'changed',
      name: t('policyDiff.approvalCreates'),
      details: approval,
    });

  return changes;
}
