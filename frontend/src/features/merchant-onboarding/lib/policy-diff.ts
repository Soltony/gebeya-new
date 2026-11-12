import {
  FAIL_OUTCOME_LABELS,
  FIELD_TYPE_LABELS,
  describeCondition,
  type Condition,
  type FieldDef,
  type RegistrationPolicy,
  type Rule,
} from './policy';

/** One difference between two versions of the form and criteria, in words. */
export interface PolicyChange {
  area: 'Registration' | 'Sections' | 'Questions' | 'Criteria' | 'Decisions' | 'Approval';
  kind: 'added' | 'removed' | 'changed';
  name: string;
  details: string[];
}

const yesNo = (value: boolean) => (value ? 'yes' : 'no');
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const words = (condition: Condition | null, policy: RegistrationPolicy, none: string) =>
  condition ? describeCondition(condition, policy) : none;

function fieldDetails(
  a: FieldDef,
  b: FieldDef,
  before: RegistrationPolicy,
  after: RegistrationPolicy,
) {
  const details: string[] = [];
  const note = (label: string, from: string, to: string) =>
    details.push(`${label}: ${from} → ${to}`);
  if (!same(a.label, b.label)) note('question', `“${a.label.en}”`, `“${b.label.en}”`);
  if (a.type !== b.type) note('type', FIELD_TYPE_LABELS[a.type], FIELD_TYPE_LABELS[b.type]);
  if (a.section !== b.section) note('section', a.section, b.section);
  if (a.enabled !== b.enabled) note('asked', yesNo(a.enabled), yesNo(b.enabled));
  if (a.required !== b.required) note('required', yesNo(a.required), yesNo(b.required));
  if (!same(a.visibleWhen, b.visibleWhen))
    note(
      'shown when',
      words(a.visibleWhen, before, 'always'),
      words(b.visibleWhen, after, 'always'),
    );
  if (!same(a.requiredWhen, b.requiredWhen))
    note(
      'required when',
      words(a.requiredWhen, before, 'never'),
      words(b.requiredWhen, after, 'never'),
    );
  if (!same(a.options, b.options)) details.push('choices changed');
  if (!same(a.help, b.help)) details.push('help text changed');
  if (a.showTerms !== b.showTerms)
    note('links to the merchant terms', yesNo(a.showTerms), yesNo(b.showTerms));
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

function ruleDetails(a: Rule, b: Rule, before: RegistrationPolicy, after: RegistrationPolicy) {
  const details: string[] = [];
  const note = (label: string, from: string, to: string) =>
    details.push(`${label}: ${from} → ${to}`);
  if (a.name !== b.name) note('name', `“${a.name}”`, `“${b.name}”`);
  if (a.enabled !== b.enabled) note('on', yesNo(a.enabled), yesNo(b.enabled));
  if (!same(a.requirement, b.requirement))
    note('requires', words(a.requirement, before, '—'), words(b.requirement, after, '—'));
  if (!same(a.appliesWhen, b.appliesWhen))
    note(
      'applies when',
      words(a.appliesWhen, before, 'always'),
      words(b.appliesWhen, after, 'always'),
    );
  if (a.onFail !== b.onFail)
    note('when not met', FAIL_OUTCOME_LABELS[a.onFail], FAIL_OUTCOME_LABELS[b.onFail]);
  if (a.points !== b.points) note('points', String(a.points), String(b.points));
  if (!same(a.message, b.message)) details.push('wording changed');
  if (a.showApplicant !== b.showApplicant)
    note('shown to applicants', yesNo(a.showApplicant), yesNo(b.showApplicant));
  return details;
}

const DECISION_LABELS: Record<string, string> = {
  autoDecline: 'decline on its own',
  autoApprove: 'approve on its own',
  dualControl: 'two people approve',
  reapplyAfterDays: 'days before applying again',
  showDeclineReasons: 'tell applicants why',
  'scoring.enabled': 'use a score',
  'scoring.declineBelow': 'decline below score',
  'scoring.approveFrom': 'approve on its own from score',
};

const APPROVAL_LABELS: Record<string, string> = {
  merchantStatus: 'merchant status',
  bnplEnabled: 'pay later (BNPL)',
  defaultBranchId: 'branch when none is named',
  createUser: 'create the merchant user',
  roleName: 'role of the merchant user',
};

const shown = (value: unknown) =>
  typeof value === 'boolean' ? yesNo(value) : value == null ? 'none' : String(value);

/** What `after` changes compared with `before` (null: the built-in template). */
export function policyDiff(before: RegistrationPolicy, after: RegistrationPolicy): PolicyChange[] {
  const changes: PolicyChange[] = [];

  const registration: string[] = [];
  if (before.open !== after.open)
    registration.push(
      `applications: ${before.open ? 'open' : 'closed'} → ${after.open ? 'open' : 'closed'}`,
    );
  if (!same(before.intro, after.intro)) registration.push('page title or introduction changed');
  if (!same(before.closedMessage, after.closedMessage))
    registration.push('message while closed changed');
  if (!same(before.terms, after.terms))
    registration.push(
      !before.terms?.body.en
        ? 'merchant terms written'
        : !after.terms?.body.en
          ? 'merchant terms removed'
          : 'merchant terms changed',
    );
  if (registration.length)
    changes.push({
      area: 'Registration',
      kind: 'changed',
      name: 'The “Sell on Gebeya” page',
      details: registration,
    });

  for (const section of after.sections) {
    const old = before.sections.find((s) => s.id === section.id);
    if (!old)
      changes.push({ area: 'Sections', kind: 'added', name: section.title.en, details: [] });
    else if (!same(old, section))
      changes.push({
        area: 'Sections',
        kind: 'changed',
        name: section.title.en,
        details: ['title or description changed'],
      });
  }
  for (const section of before.sections)
    if (!after.sections.some((s) => s.id === section.id))
      changes.push({ area: 'Sections', kind: 'removed', name: section.title.en, details: [] });
  if (
    same(before.sections.map((s) => s.id).sort(), after.sections.map((s) => s.id).sort()) &&
    !same(
      before.sections.map((s) => s.id),
      after.sections.map((s) => s.id),
    )
  )
    changes.push({ area: 'Sections', kind: 'changed', name: 'Order of the steps', details: [] });

  for (const field of after.fields) {
    const old = before.fields.find((f) => f.key === field.key);
    if (!old)
      changes.push({
        area: 'Questions',
        kind: 'added',
        name: field.label.en,
        details: [`${FIELD_TYPE_LABELS[field.type]}${field.required ? ', required' : ''}`],
      });
    else {
      const details = fieldDetails(old, field, before, after);
      if (details.length)
        changes.push({ area: 'Questions', kind: 'changed', name: field.label.en, details });
    }
  }
  for (const field of before.fields)
    if (!after.fields.some((f) => f.key === field.key))
      changes.push({ area: 'Questions', kind: 'removed', name: field.label.en, details: [] });

  for (const rule of after.rules) {
    const old = before.rules.find((r) => r.id === rule.id);
    if (!old)
      changes.push({
        area: 'Criteria',
        kind: 'added',
        name: rule.name,
        details: [
          `requires: ${describeCondition(rule.requirement, after)}`,
          `when not met: ${FAIL_OUTCOME_LABELS[rule.onFail]}${rule.points ? `; ${rule.points} points` : ''}`,
        ],
      });
    else {
      const details = ruleDetails(old, rule, before, after);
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
  const decisions = Object.entries(DECISION_LABELS)
    .filter(
      ([key]) =>
        !same(
          flat(before)[key as keyof ReturnType<typeof flat>],
          flat(after)[key as keyof ReturnType<typeof flat>],
        ),
    )
    .map(
      ([key, label]) =>
        `${label}: ${shown(flat(before)[key as keyof ReturnType<typeof flat>])} → ${shown(flat(after)[key as keyof ReturnType<typeof flat>])}`,
    );
  if (decisions.length)
    changes.push({ area: 'Decisions', kind: 'changed', name: 'Decisions', details: decisions });

  const approval = Object.entries(APPROVAL_LABELS)
    .filter(
      ([key]) =>
        !same(
          before.approval[key as keyof RegistrationPolicy['approval']],
          after.approval[key as keyof RegistrationPolicy['approval']],
        ),
    )
    .map(
      ([key, label]) =>
        `${label}: ${shown(before.approval[key as keyof RegistrationPolicy['approval']])} → ${shown(after.approval[key as keyof RegistrationPolicy['approval']])}`,
    );
  if (approval.length)
    changes.push({
      area: 'Approval',
      kind: 'changed',
      name: 'What an approval creates',
      details: approval,
    });

  return changes;
}
