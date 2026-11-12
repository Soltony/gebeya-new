/* Kept identical to backend/src/modules/merchant-onboarding/application/policy.ts (frontend-copies.spec.ts there). */
/**
 * The merchant registration policy: everything an administrator configures
 * about merchant self-registration. It is one JSON document, published in
 * numbered versions (MerchantRegistrationPolicyVersion.config) through
 * maker–checker, and validated here on both sides: in the policy builder and
 * again by the server when a change is submitted and approved.
 *
 *   form       sections and questions of any type, each with conditions for
 *              when it shows and when it is required
 *   criteria   rules over the answers and over facts the system looks up; a
 *              rule that is not met declines the application, sends it to a
 *              reviewer or only costs it points
 *   decision   what happens on its own (decline, approve) and what staff decide
 *   approval   the merchant and the merchant user an approval creates
 *
 * Shared by client and server code: keep it free of Prisma and Node-only imports.
 */
import { z } from 'zod';

// ── Limits ──────────────────────────────────────────────────────────────────

export const MAX_SECTIONS = 12;
export const MAX_FIELDS = 80;
export const MAX_RULES = 100;
export const MAX_OPTIONS = 200;
/** Groups inside groups, counting the outermost one. */
export const MAX_CONDITION_DEPTH = 4;
/** Tests in one condition, at every depth. */
export const MAX_CONDITION_TESTS = 40;
/** The largest file an applicant may upload, whatever a question allows. */
export const MAX_FILE_MB = 10;
export const MAX_FILES_PER_FIELD = 10;
/** Text answers never exceed this, whatever a question allows. */
export const MAX_TEXT_LENGTH = 5000;
/** The merchant terms, in each language. */
export const MAX_TERMS_LENGTH = 20000;

// ── Text in both languages ──────────────────────────────────────────────────

export const LOCALES = ['en', 'am'] as const;
export type Locale = (typeof LOCALES)[number];

/** English is required; Amharic falls back to English when left empty. */
export type Localized = { en: string; am: string };

const localized = (max: number) =>
  z.object({
    en: z.string().trim().min(1, 'Enter the English text').max(max),
    am: z.string().trim().max(max).default(''),
  });

const optionalLocalized = (max: number) =>
  z.object({
    en: z.string().trim().max(max).default(''),
    am: z.string().trim().max(max).default(''),
  });

export const text = (en: string, am = ''): Localized => ({ en, am });
export const NO_TEXT: Localized = { en: '', am: '' };

/** The text in the locale, falling back to English. */
export function inLocale(value: Localized | null | undefined, locale: string): string {
  if (!value) return '';
  return (locale === 'am' && value.am.trim()) || value.en;
}

// ── Questions ───────────────────────────────────────────────────────────────

export const FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'money',
  'date',
  'select',
  'multiselect',
  'yesno',
  'checkbox',
  'phone',
  'email',
  'url',
  'file',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Short text',
  textarea: 'Long text',
  number: 'Number',
  money: 'Amount (Birr)',
  date: 'Date',
  select: 'One choice',
  multiselect: 'Several choices',
  yesno: 'Yes / no',
  checkbox: 'Tick box (e.g. accept terms)',
  phone: 'Phone number',
  email: 'E-mail',
  url: 'Web address',
  file: 'Document or photo upload',
};

/** What kind of value a question holds; operators are defined per kind. */
export const VALUE_KINDS = [
  'text',
  'number',
  'date',
  'choice',
  'choices',
  'boolean',
  'files',
] as const;
export type ValueKind = (typeof VALUE_KINDS)[number];

export const VALUE_KIND_OF: Record<FieldType, ValueKind> = {
  text: 'text',
  textarea: 'text',
  phone: 'text',
  email: 'text',
  url: 'text',
  number: 'number',
  money: 'number',
  date: 'date',
  select: 'choice',
  multiselect: 'choices',
  yesno: 'boolean',
  checkbox: 'boolean',
  file: 'files',
};

/** Where the choices of a select or multiselect question come from. */
export const OPTION_SOURCES = [
  'static',
  'productCategories',
  'branches',
  'districts',
  'referenceData',
] as const;
export type OptionSourceKind = (typeof OPTION_SOURCES)[number];

export const OPTION_SOURCE_LABELS: Record<OptionSourceKind, string> = {
  static: 'Choices typed here',
  productCategories: 'Product categories (Marketplace)',
  branches: 'NIB branches (Branch page)',
  districts: 'Districts',
  referenceData: 'A reference data list',
};

export type Option = { value: string; label: Localized };

export type OptionSource =
  | { kind: 'static'; options: Option[] }
  | { kind: 'productCategories' }
  | { kind: 'branches' }
  | { kind: 'districts' }
  | { kind: 'referenceData'; typeCode: string };

const optionSchema = z.object({
  value: z
    .string()
    .trim()
    .min(1, 'Every choice needs a value')
    .max(80)
    .regex(/^[\w.-]+$/, 'Choice values use letters, digits, ".", "-" and "_" only'),
  label: localized(200),
});

const optionSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('static'), options: z.array(optionSchema).max(MAX_OPTIONS) }),
  z.object({ kind: z.literal('productCategories') }),
  z.object({ kind: z.literal('branches') }),
  z.object({ kind: z.literal('districts') }),
  z.object({
    kind: z.literal('referenceData'),
    typeCode: z.string().trim().min(1, 'Pick a reference data list').max(64),
  }),
]);

export const FILE_KINDS = ['pdf', 'image'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const FILE_KIND_LABELS: Record<FileKind, string> = {
  pdf: 'PDF',
  image: 'Photo (JPEG, PNG, WebP)',
};

/** Dates a date question accepts (finer limits belong in the criteria). */
export const DATE_LIMITS = ['any', 'past', 'future'] as const;
export type DateLimit = (typeof DATE_LIMITS)[number];

export const DATE_LIMIT_LABELS: Record<DateLimit, string> = {
  any: 'Any date',
  past: 'Today or earlier',
  future: 'Today or later',
};

/**
 * The questions every application has: they become the merchant and its
 * user. Their key and type are fixed; the always-required ones can be
 * relabelled but not turned off or made optional.
 */
export const CORE_FIELD_KEYS = [
  'businessName',
  'contactName',
  'email',
  'accountNumber',
  'branchId',
  'logo',
  'additionalContactInfo',
] as const;
export type CoreFieldKey = (typeof CORE_FIELD_KEYS)[number];

export const CORE_FIELDS: Record<
  CoreFieldKey,
  { type: FieldType; alwaysRequired: boolean; becomes: string }
> = {
  businessName: { type: 'text', alwaysRequired: true, becomes: 'the merchant name' },
  contactName: {
    type: 'text',
    alwaysRequired: true,
    becomes: "the contact person and the merchant user's name",
  },
  email: {
    type: 'email',
    alwaysRequired: true,
    becomes: "the contact e-mail and the merchant user's e-mail",
  },
  accountNumber: {
    type: 'text',
    alwaysRequired: false,
    becomes: 'the NIB account the merchant is paid into (13 digits, starting with 7)',
  },
  branchId: {
    type: 'select',
    alwaysRequired: false,
    becomes: 'the branch that serves the merchant (choices: the NIB branches)',
  },
  logo: { type: 'file', alwaysRequired: false, becomes: 'the shop logo (one photo)' },
  additionalContactInfo: {
    type: 'textarea',
    alwaysRequired: false,
    becomes: "the merchant's other contact details",
  },
};

export const isCoreField = (key: string): key is CoreFieldKey =>
  (CORE_FIELD_KEYS as readonly string[]).includes(key);

/** Merchant account numbers (the Branch page's rule). */
export const ACCOUNT_NUMBER_PATTERN = /^7\d{12}$/;

// ── Conditions ──────────────────────────────────────────────────────────────

export const DURATION_UNITS = ['days', 'months', 'years'] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];
export type Duration = { amount: number; unit: DurationUnit };

/** What a test compares against. */
export const OPERAND_TYPES = [
  'none',
  'text',
  'pattern',
  'count',
  'number',
  'numberRange',
  'date',
  'dateRange',
  'duration',
  'list',
] as const;
export type OperandType = (typeof OPERAND_TYPES)[number];

const ALL_KINDS = VALUE_KINDS;

/**
 * Tests a condition can make ("…" marks where the compared value goes in a
 * sentence). An unanswered question meets only "is not answered" and the
 * negative tests ("is not", "does not contain", "is none of", "includes none
 * of"); every other test fails on it.
 */
export const OPERATORS = {
  isSet: { label: 'is answered', kinds: ALL_KINDS, operand: 'none' },
  isNotSet: { label: 'is not answered', kinds: ALL_KINDS, operand: 'none' },
  equals: { label: 'is', kinds: ['text'], operand: 'text' },
  notEquals: { label: 'is not', kinds: ['text'], operand: 'text' },
  contains: { label: 'contains', kinds: ['text'], operand: 'text' },
  notContains: { label: 'does not contain', kinds: ['text'], operand: 'text' },
  startsWith: { label: 'starts with', kinds: ['text'], operand: 'text' },
  endsWith: { label: 'ends with', kinds: ['text'], operand: 'text' },
  matches: { label: 'matches the pattern', kinds: ['text'], operand: 'pattern' },
  lengthAtLeast: { label: 'has at least … characters', kinds: ['text'], operand: 'count' },
  lengthAtMost: { label: 'has at most … characters', kinds: ['text'], operand: 'count' },
  oneOf: { label: 'is one of', kinds: ['text', 'choice'], operand: 'list' },
  noneOf: { label: 'is none of', kinds: ['text', 'choice'], operand: 'list' },
  eq: { label: 'equals', kinds: ['number'], operand: 'number' },
  ne: { label: 'does not equal', kinds: ['number'], operand: 'number' },
  gt: { label: 'is more than', kinds: ['number'], operand: 'number' },
  gte: { label: 'is at least', kinds: ['number'], operand: 'number' },
  lt: { label: 'is less than', kinds: ['number'], operand: 'number' },
  lte: { label: 'is at most', kinds: ['number'], operand: 'number' },
  between: { label: 'is between', kinds: ['number'], operand: 'numberRange' },
  before: { label: 'is before', kinds: ['date'], operand: 'date' },
  after: { label: 'is after', kinds: ['date'], operand: 'date' },
  dateBetween: { label: 'is between', kinds: ['date'], operand: 'dateRange' },
  atLeastAgo: { label: 'is at least … ago', kinds: ['date'], operand: 'duration' },
  lessThanAgo: { label: 'is less than … ago', kinds: ['date'], operand: 'duration' },
  atLeastAhead: { label: 'is at least … from today', kinds: ['date'], operand: 'duration' },
  lessThanAhead: { label: 'is less than … from today', kinds: ['date'], operand: 'duration' },
  includesAny: { label: 'includes any of', kinds: ['choices'], operand: 'list' },
  includesAll: { label: 'includes all of', kinds: ['choices'], operand: 'list' },
  includesNone: { label: 'includes none of', kinds: ['choices'], operand: 'list' },
  countAtLeast: { label: 'has at least', kinds: ['choices', 'files'], operand: 'count' },
  countAtMost: { label: 'has at most', kinds: ['choices', 'files'], operand: 'count' },
  isTrue: { label: 'is yes', kinds: ['boolean'], operand: 'none' },
  isFalse: { label: 'is no', kinds: ['boolean'], operand: 'none' },
} as const satisfies Record<
  string,
  { label: string; kinds: readonly ValueKind[]; operand: OperandType }
>;
export type Operator = keyof typeof OPERATORS;
export const OPERATOR_KEYS = Object.keys(OPERATORS) as [Operator, ...Operator[]];

/** Operators a value kind supports, in the order the builder lists them. */
export function operatorsFor(kind: ValueKind): Operator[] {
  return OPERATOR_KEYS.filter((op) => (OPERATORS[op].kinds as readonly ValueKind[]).includes(kind));
}

/**
 * Facts the server looks up when an application is submitted (or a reviewer
 * evaluates it again). Criteria can test them like answers; the questions'
 * "show when" and "required when" cannot, since the form does not know them.
 */
export const FACTS = {
  accountNumberInUse: {
    kind: 'boolean',
    label: 'The account number already belongs to a merchant',
  },
  businessNameInUse: {
    kind: 'boolean',
    label: 'The business name is already used by a merchant',
  },
  phoneHasAccount: {
    kind: 'boolean',
    label: "The applicant's phone already has a staff or merchant account",
  },
  emailHasAccount: {
    kind: 'boolean',
    label: 'The e-mail is already used by a staff or merchant account',
  },
  accountLinkedToPhone: {
    kind: 'boolean',
    label: "The account number is linked to the applicant's phone in the NIB super app",
  },
  isCustomer: {
    kind: 'boolean',
    label: 'The applicant is already a Gebeya customer (borrowed or ordered)',
  },
  hasNplLoan: {
    kind: 'boolean',
    label: 'The applicant is listed as non-performing (NPL)',
  },
  declinedApplications: {
    kind: 'number',
    label: 'Applications from this phone declined before',
  },
} as const satisfies Record<string, { kind: ValueKind; label: string }>;
export type FactKey = keyof typeof FACTS;
export const FACT_KEYS = Object.keys(FACTS) as [FactKey, ...FactKey[]];
export type FactValue = boolean | number | string | null;
export type Facts = Partial<Record<FactKey, FactValue>>;

export const isFactKey = (key: string): key is FactKey =>
  (FACT_KEYS as readonly string[]).includes(key);

export type ConditionValue =
  | null
  | string
  | number
  | string[]
  | { min: number; max: number }
  | { from: string; to: string }
  | Duration;

/** One test: a question (`field`) or a fact (`fact`), an operator and what it compares against. */
export type TestCondition = {
  type: 'test';
  field?: string;
  fact?: FactKey;
  operator: Operator;
  value?: ConditionValue;
};

export const MATCH_MODES = ['all', 'any'] as const;
export type MatchMode = (typeof MATCH_MODES)[number];

/** Tests and groups combined: all of them (and) or any of them (or); `negate` turns it into "not". */
export type GroupCondition = {
  type: 'group';
  match: MatchMode;
  negate?: boolean;
  conditions: Condition[];
};

export type Condition = TestCondition | GroupCondition;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date (yyyy-mm-dd)');

const conditionValueSchema = z.union([
  z.null(),
  z.number(),
  z.string().max(500),
  z.array(z.string().max(200)).max(MAX_OPTIONS),
  z.object({ min: z.number(), max: z.number() }),
  z.object({ from: isoDay, to: isoDay }),
  z.object({ amount: z.number().int().min(0).max(1200), unit: z.enum(DURATION_UNITS) }),
]);

const testSchema = z.object({
  type: z.literal('test'),
  field: z.string().max(40).optional(),
  fact: z.enum(FACT_KEYS).optional(),
  operator: z.enum(OPERATOR_KEYS),
  value: conditionValueSchema.optional(),
});

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    testSchema,
    z.object({
      type: z.literal('group'),
      match: z.enum(MATCH_MODES),
      negate: z.boolean().optional(),
      conditions: z.array(conditionSchema).max(MAX_CONDITION_TESTS),
    }),
  ]),
);

// ── The form ────────────────────────────────────────────────────────────────

const sectionSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-z][a-zA-Z0-9-]{0,39}$/, 'Section ids start with a letter'),
  title: localized(120),
  description: optionalLocalized(500).prefault({}),
});
export type Section = z.output<typeof sectionSchema>;

const fieldSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-zA-Z0-9]{0,39}$/,
      'Question keys start with a small letter and use letters and digits only',
    ),
  type: z.enum(FIELD_TYPES),
  section: z.string().trim().min(1),
  label: localized(200),
  help: optionalLocalized(500).prefault({}),
  placeholder: optionalLocalized(120).prefault({}),
  /** Off: not asked (the answer is ignored, criteria see it as not answered). */
  enabled: z.boolean().default(true),
  required: z.boolean().default(false),
  /** Also required when this holds (questions above it only). */
  requiredWhen: conditionSchema.nullable().default(null),
  /** Asked only when this holds (questions above it only). */
  visibleWhen: conditionSchema.nullable().default(null),
  /** Shown to reviewers only: never to the applicant on a summary or a decline. */
  internalNote: z.string().trim().max(500).default(''),
  /** Checkbox: "Read the merchant terms" beside the statement, opening the policy's terms. */
  showTerms: z.boolean().default(false),
  // Text
  minLength: z.number().int().min(0).max(MAX_TEXT_LENGTH).nullable().default(null),
  maxLength: z.number().int().min(1).max(MAX_TEXT_LENGTH).nullable().default(null),
  pattern: z.string().max(300).nullable().default(null),
  patternMessage: optionalLocalized(200).prefault({}),
  // Numbers
  min: z.number().nullable().default(null),
  max: z.number().nullable().default(null),
  integer: z.boolean().default(false),
  // Dates
  dateLimit: z.enum(DATE_LIMITS).default('any'),
  // Choices
  options: optionSourceSchema.nullable().default(null),
  minSelected: z.number().int().min(0).max(MAX_OPTIONS).nullable().default(null),
  maxSelected: z.number().int().min(1).max(MAX_OPTIONS).nullable().default(null),
  // Files
  accept: z.array(z.enum(FILE_KINDS)).default(['pdf', 'image']),
  maxFiles: z.number().int().min(1).max(MAX_FILES_PER_FIELD).default(1),
  maxSizeMb: z.number().min(0.1).max(MAX_FILE_MB).default(5),
});
export type FieldDef = z.output<typeof fieldSchema>;

// ── Criteria ────────────────────────────────────────────────────────────────

export const FAIL_OUTCOMES = ['DECLINE', 'REVIEW', 'NONE'] as const;
export type FailOutcome = (typeof FAIL_OUTCOMES)[number];

export const FAIL_OUTCOME_LABELS: Record<FailOutcome, string> = {
  DECLINE: 'Decline the application',
  REVIEW: 'Send it to a reviewer',
  NONE: 'Nothing (points only)',
};

const ruleSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[\w-]{1,40}$/),
  name: z.string().trim().min(1, 'Name the rule').max(120),
  enabled: z.boolean().default(true),
  /** The rule is skipped (not applicable) unless this holds. */
  appliesWhen: conditionSchema.nullable().default(null),
  /** What a qualifying application meets. */
  requirement: conditionSchema,
  onFail: z.enum(FAIL_OUTCOMES),
  /** Added to the score when the requirement is met (scoring on). */
  points: z.number().int().min(-1000).max(1000).default(0),
  /** The requirement in words, for applicants and reviewers. */
  message: localized(500),
  /** Listed among the requirements applicants see, and given as the reason of a decline. */
  showApplicant: z.boolean().default(true),
});
export type Rule = z.output<typeof ruleSchema>;

// ── Decision and approval ───────────────────────────────────────────────────

const decisionSchema = z.object({
  /** A "decline" rule that is not met declines at once; off: a reviewer decides. */
  autoDecline: z.boolean().default(true),
  /** An application that meets everything is approved at once (no reviewer). */
  autoApprove: z.boolean().default(false),
  /** A reviewer's approval needs a second person (Merchants approvals). */
  dualControl: z.boolean().default(true),
  scoring: z
    .object({
      enabled: z.boolean().default(false),
      /** Below this score the application counts as failing a "decline" rule. */
      declineBelow: z.number().int().min(-100000).max(100000).nullable().default(null),
      /** Below this score it goes to a reviewer (no automatic approval). */
      approveFrom: z.number().int().min(-100000).max(100000).nullable().default(null),
    })
    .prefault({}),
  /** Days before a declined applicant may apply again (0: at once). */
  reapplyAfterDays: z.number().int().min(0).max(365).default(30),
  /** Applicants see which requirements they did not meet. */
  showDeclineReasons: z.boolean().default(true),
});
export type DecisionSettings = z.output<typeof decisionSchema>;

export const MERCHANT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

const approvalSchema = z.object({
  merchantStatus: z.enum(MERCHANT_STATUSES).default('ACTIVE'),
  bnplEnabled: z.boolean().default(true),
  /** The branch of merchants whose application names none. */
  defaultBranchId: z.string().trim().max(64).nullable().default(null),
  /** Create the merchant user (sign-in details by SMS to the applicant's phone). */
  createUser: z.boolean().default(true),
  /** The role of that user, by name. */
  roleName: z.string().trim().min(1).max(100).default('Merchant'),
});
export type ApprovalSettings = z.output<typeof approvalSchema>;

// ── The policy ──────────────────────────────────────────────────────────────

const basePolicySchema = z.object({
  /** Applications are accepted. */
  open: z.boolean().default(false),
  closedMessage: localized(500),
  intro: z.object({ title: localized(120), body: optionalLocalized(2000).prefault({}) }),
  /**
   * The merchant terms applicants accept, readable from the checkbox questions
   * that link to them. Each application keeps the policy version it was
   * submitted under, so the terms it accepted are known.
   */
  terms: z
    .object({
      title: optionalLocalized(120).prefault({}),
      body: optionalLocalized(MAX_TERMS_LENGTH).prefault({}),
    })
    .prefault({}),
  sections: z.array(sectionSchema).min(1, 'Add a section').max(MAX_SECTIONS),
  fields: z.array(fieldSchema).max(MAX_FIELDS),
  rules: z.array(ruleSchema).max(MAX_RULES),
  decision: decisionSchema.prefault({}),
  approval: approvalSchema.prefault({}),
});

export const policySchema = basePolicySchema.superRefine((policy, ctx) => {
  for (const problem of policyProblems(policy)) {
    ctx.addIssue({ code: 'custom', message: problem.message, path: problem.path });
  }
});
export type RegistrationPolicy = z.output<typeof basePolicySchema>;
export type RegistrationPolicyInput = z.input<typeof basePolicySchema>;

/** The policy, or the problems that keep it from being published. */
export function parsePolicy(
  raw: unknown,
): { ok: true; policy: RegistrationPolicy } | { ok: false; problems: string[] } {
  const result = policySchema.safeParse(raw);
  if (result.success) return { ok: true, policy: result.data };
  return {
    ok: false,
    problems: result.error.issues.map((issue) =>
      issue.path.length ? `${describePath(raw, issue.path)}: ${issue.message}` : issue.message,
    ),
  };
}

/** "Question “TIN”" rather than "fields.7.pattern". */
function describePath(raw: unknown, path: readonly PropertyKey[]): string {
  const [area, index] = path;
  const list =
    raw && typeof raw === 'object' && typeof area === 'string'
      ? (raw as Record<string, unknown>)[area]
      : undefined;
  const item = Array.isArray(list) && typeof index === 'number' ? (list[index] as unknown) : null;
  const named = (value: unknown, key: string): string | null => {
    if (!value || typeof value !== 'object') return null;
    const v = (value as Record<string, unknown>)[key];
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object' && typeof (v as Localized).en === 'string')
      return (v as Localized).en;
    return null;
  };
  if (area === 'fields') return `Question “${named(item, 'label') ?? named(item, 'key') ?? '?'}”`;
  if (area === 'rules') return `Rule “${named(item, 'name') ?? '?'}”`;
  if (area === 'sections') return `Section “${named(item, 'title') ?? '?'}”`;
  return path.map(String).join('.');
}

/** Questions in the order applicants see them: section by section. */
export function orderedFields(policy: Pick<RegistrationPolicy, 'sections' | 'fields'>): FieldDef[] {
  const rank = new Map(policy.sections.map((s, i) => [s.id, i]));
  return policy.fields
    .map((field, index) => ({ field, index }))
    .sort(
      (a, b) =>
        (rank.get(a.field.section) ?? 999) - (rank.get(b.field.section) ?? 999) ||
        a.index - b.index,
    )
    .map((entry) => entry.field);
}

type Problem = { message: string; path: Array<string | number> };

/** Checks across the policy: references, fixed questions, operators and operands. */
export function policyProblems(policy: RegistrationPolicy): Problem[] {
  const problems: Problem[] = [];
  const add = (message: string, ...path: Array<string | number>) =>
    problems.push({ message, path });

  const sectionIds = new Set<string>();
  policy.sections.forEach((section, i) => {
    if (sectionIds.has(section.id)) add(`Two sections have the id "${section.id}"`, 'sections', i);
    sectionIds.add(section.id);
  });

  const fieldsByKey = new Map<string, FieldDef>();
  policy.fields.forEach((field, i) => {
    if (fieldsByKey.has(field.key)) add(`Two questions have the key "${field.key}"`, 'fields', i);
    fieldsByKey.set(field.key, field);
    if (!sectionIds.has(field.section)) add('Its section does not exist', 'fields', i, 'section');
  });

  for (const key of CORE_FIELD_KEYS) {
    const core = CORE_FIELDS[key];
    const index = policy.fields.findIndex((f) => f.key === key);
    const field = policy.fields[index];
    if (!field) {
      add(`The form must keep the "${key}" question (it becomes ${core.becomes})`);
      continue;
    }
    if (field.type !== core.type)
      add(`Must stay a "${core.type}" question`, 'fields', index, 'type');
    if (core.alwaysRequired && (!field.enabled || !field.required || field.visibleWhen))
      add('Is always asked and always required', 'fields', index);
  }
  const branch = fieldsByKey.get('branchId');
  if (branch && branch.options?.kind !== 'branches')
    add('Its choices must be the NIB branches', 'fields', policy.fields.indexOf(branch), 'options');
  const logo = fieldsByKey.get('logo');
  if (logo && (logo.maxFiles !== 1 || logo.accept.join() !== 'image'))
    add('Takes exactly one photo', 'fields', policy.fields.indexOf(logo));

  const order = orderedFields(policy);
  order.forEach((field) => {
    const i = policy.fields.indexOf(field);
    const at = (...path: Array<string | number>) => ['fields', i, ...path];
    const kind = VALUE_KIND_OF[field.type];
    if (kind === 'choice' || kind === 'choices') {
      if (!field.options) add('Choose where its choices come from', ...at('options'));
      else if (field.options.kind === 'static') {
        if (field.options.options.length === 0) add('Add at least one choice', ...at('options'));
        const values = new Set<string>();
        for (const option of field.options.options) {
          if (values.has(option.value))
            add(`Two choices have the value "${option.value}"`, ...at('options'));
          values.add(option.value);
        }
      }
    }
    if (field.type === 'file' && field.accept.length === 0)
      add('Accept PDFs, photos or both', ...at('accept'));
    if (field.showTerms && field.type === 'checkbox' && !policy.terms.body.en)
      add(
        'Links to the merchant terms: write them first (Decisions & approval › Merchant terms)',
        ...at('showTerms'),
      );
    if (field.minLength != null && field.maxLength != null && field.minLength > field.maxLength)
      add('The shortest length is above the longest', ...at('minLength'));
    if (field.min != null && field.max != null && field.min > field.max)
      add('The smallest value is above the largest', ...at('min'));
    if (
      field.minSelected != null &&
      field.maxSelected != null &&
      field.minSelected > field.maxSelected
    )
      add('The fewest choices is above the most', ...at('minSelected'));
    if (field.pattern) {
      if (!isValidPattern(field.pattern))
        add('The pattern is not a valid regular expression', ...at('pattern'));
      if (!field.patternMessage.en)
        add('Say what the pattern expects (English text)', ...at('patternMessage'));
    }
    // "Show when" and "required when" may only use questions above this one.
    const above = new Set(order.slice(0, order.indexOf(field)).map((f) => f.key));
    for (const [name, condition] of [
      ['visibleWhen', field.visibleWhen],
      ['requiredWhen', field.requiredWhen],
    ] as const) {
      if (!condition) continue;
      for (const message of conditionProblems(condition, policy, { onlyFields: above }))
        add(message, ...at(name));
    }
  });

  const ruleIds = new Set<string>();
  policy.rules.forEach((rule, i) => {
    if (ruleIds.has(rule.id)) add(`Two rules have the id "${rule.id}"`, 'rules', i);
    ruleIds.add(rule.id);
    for (const message of conditionProblems(rule.requirement, policy))
      add(message, 'rules', i, 'requirement');
    if (rule.appliesWhen)
      for (const message of conditionProblems(rule.appliesWhen, policy))
        add(message, 'rules', i, 'appliesWhen');
  });

  const { scoring } = policy.decision;
  if (
    scoring.declineBelow != null &&
    scoring.approveFrom != null &&
    scoring.declineBelow > scoring.approveFrom
  )
    add('The score that declines is above the score that approves', 'decision', 'scoring');
  return problems;
}

/** Problems in one condition: unknown questions, operators that do not fit, missing operands. */
export function conditionProblems(
  condition: Condition,
  policy: Pick<RegistrationPolicy, 'fields'>,
  options: { onlyFields?: Set<string> } = {},
): string[] {
  const problems: string[] = [];
  let tests = 0;
  const visit = (node: Condition, depth: number) => {
    if (node.type === 'group') {
      if (depth > MAX_CONDITION_DEPTH)
        problems.push(`Groups go at most ${MAX_CONDITION_DEPTH} deep`);
      if (node.conditions.length === 0) problems.push('A group has no tests');
      node.conditions.forEach((child) => visit(child, depth + 1));
      return;
    }
    tests += 1;
    problems.push(...testProblems(node, policy, options));
  };
  visit(condition, 1);
  if (tests > MAX_CONDITION_TESTS)
    problems.push(`A condition has at most ${MAX_CONDITION_TESTS} tests`);
  return problems;
}

/** The value kind a test looks at, or null when its subject is unknown. */
export function subjectKind(
  test: Pick<TestCondition, 'field' | 'fact'>,
  policy: Pick<RegistrationPolicy, 'fields'>,
): ValueKind | null {
  if (test.fact) return isFactKey(test.fact) ? FACTS[test.fact].kind : null;
  const field = policy.fields.find((f) => f.key === test.field);
  return field ? VALUE_KIND_OF[field.type] : null;
}

function testProblems(
  test: TestCondition,
  policy: Pick<RegistrationPolicy, 'fields'>,
  options: { onlyFields?: Set<string> },
): string[] {
  if (!!test.field === !!test.fact) return ['A test names one question or one fact'];
  if (test.fact && options.onlyFields)
    return ['"Show when" and "required when" can only test questions (facts are looked up later)'];
  if (test.field && options.onlyFields && !options.onlyFields.has(test.field))
    return [`"${test.field}" is not a question above this one`];
  const kind = subjectKind(test, policy);
  if (!kind) return [`Unknown question "${test.field ?? test.fact}"`];
  const operator = OPERATORS[test.operator];
  if (!(operator.kinds as readonly ValueKind[]).includes(kind))
    return [`"${operator.label}" does not apply to ${test.field ?? test.fact}`];
  const problem = operandProblem(operator.operand, test.value);
  return problem ? [problem] : [];
}

function operandProblem(operand: OperandType, value: ConditionValue | undefined): string | null {
  const object =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  switch (operand) {
    case 'none':
      return null;
    case 'text':
      return typeof value === 'string' && value.trim() ? null : 'Enter the text to compare with';
    case 'pattern':
      return typeof value === 'string' && isValidPattern(value) ? null : 'Enter a valid pattern';
    case 'count':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0
        ? null
        : 'Enter a whole number';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : 'Enter a number';
    case 'numberRange':
      return object &&
        typeof object.min === 'number' &&
        typeof object.max === 'number' &&
        object.min <= object.max
        ? null
        : 'Enter the lowest and highest numbers';
    case 'date':
      return typeof value === 'string' && isDay(value) ? null : 'Pick a date';
    case 'dateRange':
      return object &&
        typeof object.from === 'string' &&
        typeof object.to === 'string' &&
        isDay(object.from) &&
        isDay(object.to) &&
        object.from <= object.to
        ? null
        : 'Pick the first and last dates';
    case 'duration':
      return object &&
        typeof object.amount === 'number' &&
        (DURATION_UNITS as readonly unknown[]).includes(object.unit)
        ? null
        : 'Enter how long';
    case 'list':
      return Array.isArray(value) && value.length > 0 ? null : 'Pick at least one value';
  }
}

export function isValidPattern(pattern: string): boolean {
  try {
    new RegExp(pattern, 'iu');
    return true;
  } catch {
    return false;
  }
}

/** A real calendar day written yyyy-mm-dd. */
export function isDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// ── Words for the builder, reviewers and the approval page ─────────────────

export const DURATION_LABELS: Record<DurationUnit, [string, string]> = {
  days: ['day', 'days'],
  months: ['month', 'months'],
  years: ['year', 'years'],
};

export function formatDuration(duration: Duration): string {
  const [one, many] = DURATION_LABELS[duration.unit];
  return `${duration.amount} ${duration.amount === 1 ? one : many}`;
}

/** A question's or fact's name, for sentences. */
export function subjectLabel(
  test: Pick<TestCondition, 'field' | 'fact'>,
  policy: Pick<RegistrationPolicy, 'fields'>,
): string {
  if (test.fact) return isFactKey(test.fact) ? FACTS[test.fact].label : test.fact;
  return policy.fields.find((f) => f.key === test.field)?.label.en ?? test.field ?? '?';
}

/** Choice labels of static options (other sources show their values). */
export function optionLabel(field: FieldDef | undefined, value: string): string {
  if (field?.options?.kind === 'static')
    return field.options.options.find((o) => o.value === value)?.label.en ?? value;
  return value;
}

export function describeOperand(
  test: TestCondition,
  policy: Pick<RegistrationPolicy, 'fields'>,
  labelOf: (field: FieldDef | undefined, value: string) => string = optionLabel,
): string {
  const value = test.value;
  const field = policy.fields.find((f) => f.key === test.field);
  switch (OPERATORS[test.operator].operand) {
    case 'none':
      return '';
    case 'list':
      return Array.isArray(value) ? value.map((v) => labelOf(field, v)).join(', ') : '';
    case 'numberRange':
      return value && typeof value === 'object' && 'min' in value
        ? `${value.min.toLocaleString('en-US')} and ${value.max.toLocaleString('en-US')}`
        : '';
    case 'dateRange':
      return value && typeof value === 'object' && 'from' in value
        ? `${value.from} and ${value.to}`
        : '';
    case 'duration':
      return value && typeof value === 'object' && 'unit' in value ? formatDuration(value) : '';
    case 'number':
      return typeof value === 'number' ? value.toLocaleString('en-US') : '';
    case 'count':
      return typeof value === 'number'
        ? test.operator === 'countAtLeast' || test.operator === 'countAtMost'
          ? `${value} ${VALUE_KIND_OF[field?.type ?? 'text'] === 'files' ? 'files' : 'choices'}`
          : String(value)
        : '';
    default:
      return typeof value === 'string' ? `“${value}”` : '';
  }
}

/** "Business start date is at least 6 months ago", "all of: (…) and (…)". */
export function describeCondition(
  condition: Condition,
  policy: Pick<RegistrationPolicy, 'fields'>,
  labelOf?: (field: FieldDef | undefined, value: string) => string,
): string {
  if (condition.type === 'test') {
    // Yes/no questions and facts read as statements: "Registered for VAT? — yes".
    if (condition.operator === 'isTrue' || condition.operator === 'isFalse')
      return `${subjectLabel(condition, policy)} — ${condition.operator === 'isTrue' ? 'yes' : 'no'}`;
    const operand = describeOperand(condition, policy, labelOf);
    const label: string = OPERATORS[condition.operator].label;
    const predicate = label.includes('…')
      ? label.replace('…', operand || '…')
      : [label, operand].filter(Boolean).join(' ');
    return `${subjectLabel(condition, policy)} ${predicate}`;
  }
  const parts = condition.conditions.map((c) => {
    const text = describeCondition(c, policy, labelOf);
    return c.type === 'group' ? `(${text})` : text;
  });
  const joined = parts.join(condition.match === 'all' ? ' and ' : ' or ');
  return condition.negate ? `not (${joined})` : joined;
}

// ── Building blocks for the builder ─────────────────────────────────────────

export const blankField = (key: string, type: FieldType, section: string): FieldDef =>
  fieldSchema.parse({
    key,
    type,
    section,
    label: text('New question'),
    ...(type === 'select' || type === 'multiselect'
      ? { options: { kind: 'static', options: [{ value: 'option1', label: text('Option 1') }] } }
      : {}),
    ...(type === 'file' ? { accept: ['pdf', 'image'] } : {}),
  });

export const blankRule = (id: string, policy: Pick<RegistrationPolicy, 'fields'>): Rule => {
  const first = policy.fields.find((f) => f.enabled) ?? policy.fields[0];
  return ruleSchema.parse({
    id,
    name: 'New rule',
    requirement: {
      type: 'group',
      match: 'all',
      conditions: [{ type: 'test', field: first?.key ?? 'businessName', operator: 'isSet' }],
    },
    onFail: 'REVIEW',
    message: text('Describe the requirement'),
  });
};

// ── The template a new installation starts from ────────────────────────────

const opt = (value: string, en: string, am: string): Option => ({ value, label: text(en, am) });
const cond = (
  subject: { field: string } | { fact: FactKey },
  operator: Operator,
  value?: ConditionValue,
): TestCondition => ({ type: 'test', ...subject, operator, ...(value !== undefined && { value }) });
const all = (...conditions: Condition[]): GroupCondition => ({
  type: 'group',
  match: 'all',
  conditions,
});

/**
 * A starting text for the merchant terms, in both languages: what selling on
 * Gebeya involves as the system works. Legal text: the bank reviews and adapts
 * it before publishing (the editor offers it when the terms are empty).
 */
export const TERMS_TEMPLATE: { title: Localized; body: Localized } = {
  title: text('Gebeya merchant terms', 'የገበያ የነጋዴ ውሎች'),
  body: text(
    [
      'These terms apply when your business sells on Gebeya, the marketplace of Nib International Bank.',
      '1. Your information. What you give us in your application, and later in the merchant portal, must be true and kept up to date. We may check it and ask for documents.',
      '2. Your products. You list only products you are allowed to sell, with accurate names, photos, prices and stock. The price includes everything the customer pays for the product.',
      '3. Orders. You confirm or cancel orders promptly, and deliver what was ordered, in the condition described, to the address agreed with the customer.',
      '4. Payments. Customers pay online when they order or when their order arrives, by NIB or a mobile wallet, and payments go to the NIB account you gave us. When a paid order is cancelled, the customer is refunded.',
      '5. Discounts. A discount you offer is paid by you. A discount the bank offers is paid back to you by the bank, as shown in the merchant portal.',
      "6. Customers' data. You use customers' names, phone numbers and addresses only to fulfil their orders.",
      '7. Suspension. We may pause your shop or end these terms if you break them, or if we see fraud or repeated complaints. We tell you why by SMS or in the merchant portal.',
      '8. Changes. We may update these terms. We tell you before a change takes effect; selling after that means you accept it.',
    ].join('\n\n'),
    [
      'እነዚህ ውሎች ንግድዎ የንብ ኢንተርናሽናል ባንክ የገበያ ቦታ በሆነው ገበያ ላይ ሲሸጥ ተፈጻሚ ይሆናሉ።',
      '1. መረጃዎ። በማመልከቻዎ፣ በኋላም በነጋዴ ፖርታሉ የሚሰጡን መረጃ እውነተኛና ወቅታዊ መሆን አለበት። ልናረጋግጠውና ሰነዶችን ልንጠይቅ እንችላለን።',
      '2. ምርቶችዎ። ለመሸጥ የተፈቀደልዎትን ምርቶች ብቻ በትክክለኛ ስም፣ ፎቶ፣ ዋጋና ክምችት ያቀርባሉ። ዋጋው ደንበኛው ለምርቱ የሚከፍለውን ሁሉ ያካትታል።',
      '3. ትዕዛዞች። ትዕዛዞችን በፍጥነት ያረጋግጣሉ ወይም ይሰርዛሉ፤ የታዘዘውን በተገለጸው ሁኔታ ከደንበኛው ጋር በተስማሙበት አድራሻ ያደርሳሉ።',
      '4. ክፍያዎች። ደንበኞች ሲያዝዙ ወይም ትዕዛዛቸው ሲደርስ በንብ ወይም በሞባይል ዋሌት በመስመር ላይ ይከፍላሉ፤ ክፍያዎቹ ወደሰጡን የንብ ሂሳብ ይገባሉ። የተከፈለበት ትዕዛዝ ሲሰረዝ ገንዘቡ ለደንበኛው ይመለሳል።',
      '5. ቅናሾች። እርስዎ የሚያቀርቡትን ቅናሽ እርስዎ ይሸፍናሉ። ባንኩ የሚያቀርበውን ቅናሽ ባንኩ በነጋዴ ፖርታሉ እንደሚታየው ይመልስልዎታል።',
      '6. የደንበኞች መረጃ። የደንበኞችን ስም፣ ስልክ ቁጥርና አድራሻ ትዕዛዛቸውን ለመፈጸም ብቻ ይጠቀማሉ።',
      '7. ማገድ። እነዚህን ውሎች ከጣሱ፣ ወይም ማጭበርበር ወይም ተደጋጋሚ ቅሬታ ካየን ሱቅዎን ልናግድ ወይም እነዚህን ውሎች ልናቋርጥ እንችላለን። ምክንያቱን በኤስኤምኤስ ወይም በነጋዴ ፖርታሉ እናሳውቅዎታለን።',
      '8. ለውጦች። እነዚህን ውሎች ልናሻሽል እንችላለን። ለውጡ ከመተግበሩ በፊት እናሳውቅዎታለን፤ ከዚያ በኋላ መሸጥዎን ከቀጠሉ ለውጡን እንደተቀበሉ ይቆጠራል።',
    ].join('\n\n'),
  ),
};

/**
 * The starting point: closed, so nothing is accepted until an administrator
 * reviews the form and criteria and publishes them with registration open.
 */
export const DEFAULT_POLICY: RegistrationPolicyInput = {
  open: false,
  closedMessage: text(
    'We are not accepting new merchants right now. Please check back soon.',
    'በአሁኑ ጊዜ አዲስ ነጋዴዎችን እየተቀበልን አይደለም። እባክዎ በቅርቡ ይመልከቱ።',
  ),
  intro: {
    title: text('Sell on Gebeya', 'በገበያ ላይ ይሽጡ'),
    body: text(
      'Reach customers who shop in the NIB super app, on Telegram and on the web. Apply in a few minutes: we review every application and reply by SMS.',
      'በንብ ሱፐር አፕ፣ በቴሌግራም እና በድረ-ገጽ የሚገዙ ደንበኞችን ያግኙ። በጥቂት ደቂቃዎች ውስጥ ያመልክቱ፤ እያንዳንዱን ማመልከቻ እንገመግማለን፣ ምላሹንም በኤስኤምኤስ እንልካለን።',
    ),
  },
  terms: TERMS_TEMPLATE,
  sections: [
    { id: 'business', title: text('Your business', 'ስለ ንግድዎ') },
    { id: 'location', title: text('Location', 'አድራሻ') },
    { id: 'contact', title: text('Contact and payments', 'መገናኛ እና ክፍያ') },
    { id: 'documents', title: text('Documents and confirmation', 'ሰነዶች እና ማረጋገጫ') },
  ],
  fields: [
    {
      key: 'businessName',
      type: 'text',
      section: 'business',
      label: text('Business name', 'የንግድ ስም'),
      help: text(
        'As it appears on your trade license. Customers see this name.',
        'በንግድ ፈቃድዎ ላይ እንደተጻፈው። ደንበኞች ይህን ስም ያያሉ።',
      ),
      required: true,
      maxLength: 100,
    },
    {
      key: 'businessType',
      type: 'select',
      section: 'business',
      label: text('Type of business', 'የንግድ ዓይነት'),
      required: true,
      options: {
        kind: 'static',
        options: [
          opt('SOLE', 'Sole proprietorship', 'የግል ንግድ ድርጅት'),
          opt('PLC', 'Private limited company (PLC)', 'ኃላፊነቱ የተወሰነ የግል ማኅበር'),
          opt('SHARE', 'Share company', 'አክሲዮን ማኅበር'),
          opt('PARTNERSHIP', 'Partnership', 'የሽርክና ማኅበር'),
          opt('COOPERATIVE', 'Cooperative', 'የኅብረት ሥራ ማኅበር'),
        ],
      },
    },
    {
      key: 'categories',
      type: 'multiselect',
      section: 'business',
      label: text('What do you sell?', 'ምን ይሸጣሉ?'),
      help: text('Choose up to 5 categories.', 'እስከ 5 ዓይነቶች ይምረጡ።'),
      required: true,
      maxSelected: 5,
      options: { kind: 'productCategories' },
    },
    {
      key: 'description',
      type: 'textarea',
      section: 'business',
      label: text('Describe your business', 'ስለ ንግድዎ ይግለጹ'),
      required: true,
      maxLength: 500,
    },
    {
      key: 'businessStartDate',
      type: 'date',
      section: 'business',
      label: text('When did your business start operating?', 'ንግድዎ ሥራ የጀመረው መቼ ነው?'),
      required: true,
      dateLimit: 'past',
    },
    {
      key: 'tradeLicenseNumber',
      type: 'text',
      section: 'business',
      label: text('Trade license number', 'የንግድ ፈቃድ ቁጥር'),
      required: true,
      maxLength: 50,
    },
    {
      key: 'tradeLicenseExpiry',
      type: 'date',
      section: 'business',
      label: text('Trade license expiry date', 'የንግድ ፈቃድ የሚያበቃበት ቀን'),
      required: true,
    },
    {
      key: 'tin',
      type: 'text',
      section: 'business',
      label: text('Taxpayer identification number (TIN)', 'የግብር ከፋይ መለያ ቁጥር (TIN)'),
      required: true,
      pattern: '^\\d{10}$',
      patternMessage: text('Enter the 10-digit TIN.', 'ባለ 10 አሃዝ የግብር ከፋይ መለያ ቁጥር ያስገቡ።'),
    },
    {
      key: 'vatRegistered',
      type: 'yesno',
      section: 'business',
      label: text('Are you registered for VAT?', 'ለተጨማሪ እሴት ታክስ (VAT) ተመዝግበዋል?'),
      required: true,
    },
    {
      key: 'monthlySales',
      type: 'money',
      section: 'business',
      label: text('Estimated monthly sales', 'የወር ሽያጭ ግምት'),
      help: text('In Birr.', 'በብር።'),
      required: true,
      min: 0,
    },
    {
      key: 'employees',
      type: 'number',
      section: 'business',
      label: text('Number of employees', 'የሠራተኞች ብዛት'),
      integer: true,
      min: 0,
      max: 100000,
    },
    {
      key: 'logo',
      type: 'file',
      section: 'business',
      label: text('Shop logo', 'የሱቅ አርማ'),
      help: text('Shown next to your products.', 'ከምርቶችዎ ጎን ይታያል።'),
      accept: ['image'],
      maxFiles: 1,
      maxSizeMb: 2,
    },
    {
      key: 'region',
      type: 'select',
      section: 'location',
      label: text('Region', 'ክልል'),
      required: true,
      options: { kind: 'referenceData', typeCode: 'regions' },
    },
    {
      key: 'city',
      type: 'text',
      section: 'location',
      label: text('City or town', 'ከተማ'),
      required: true,
      maxLength: 80,
    },
    {
      key: 'address',
      type: 'textarea',
      section: 'location',
      label: text('Business address', 'የንግድ አድራሻ'),
      help: text('Sub-city, woreda, street or a landmark.', 'ክፍለ ከተማ፣ ወረዳ፣ መንገድ ወይም የሚታወቅ ቦታ።'),
      required: true,
      maxLength: 300,
    },
    {
      key: 'branchId',
      type: 'select',
      section: 'location',
      label: text('Nearest NIB branch', 'በአቅራቢያዎ ያለ የንብ ባንክ ቅርንጫፍ'),
      required: true,
      options: { kind: 'branches' },
    },
    {
      key: 'hasPhysicalShop',
      type: 'yesno',
      section: 'location',
      label: text('Do you have a physical shop?', 'አካላዊ ሱቅ አለዎት?'),
      required: true,
    },
    {
      key: 'contactName',
      type: 'text',
      section: 'contact',
      label: text("Contact person's full name", 'የተጠሪ ሰው ሙሉ ስም'),
      help: text('This person signs in to the merchant portal.', 'ይህ ሰው ወደ ነጋዴዎች መግቢያ ይገባል።'),
      required: true,
      maxLength: 100,
    },
    {
      key: 'email',
      type: 'email',
      section: 'contact',
      label: text('E-mail address', 'የኢሜይል አድራሻ'),
      required: true,
      maxLength: 120,
    },
    {
      key: 'accountNumber',
      type: 'text',
      section: 'contact',
      label: text('NIB account number', 'የንብ ባንክ ሂሳብ ቁጥር'),
      help: text(
        'Payments for your orders go to this account: 13 digits, starting with 7.',
        'የትዕዛዞችዎ ክፍያ ወደዚህ ሂሳብ ይገባል፤ በ7 የሚጀምር ባለ 13 አሃዝ ቁጥር።',
      ),
      required: true,
    },
    {
      key: 'additionalContactInfo',
      type: 'textarea',
      section: 'contact',
      label: text('Other contact details', 'ሌሎች የመገናኛ መረጃዎች'),
      help: text(
        'Another phone number, a website or a social media page.',
        'ሌላ ስልክ ቁጥር፣ ድረ-ገጽ ወይም የማኅበራዊ ሚዲያ ገጽ።',
      ),
      maxLength: 300,
    },
    {
      key: 'tradeLicenseFile',
      type: 'file',
      section: 'documents',
      label: text('Trade license', 'የንግድ ፈቃድ'),
      help: text('A scan or a clear photo.', 'ስካን ወይም ግልጽ ፎቶ።'),
      required: true,
      maxFiles: 2,
    },
    {
      key: 'tinCertificate',
      type: 'file',
      section: 'documents',
      label: text('TIN certificate', 'የTIN ሰርተፊኬት'),
      required: true,
    },
    {
      key: 'ownerId',
      type: 'file',
      section: 'documents',
      label: text("Owner's ID", 'የባለቤቱ መታወቂያ'),
      help: text(
        'Kebele ID, Fayda ID or passport (both sides).',
        'የቀበሌ መታወቂያ፣ ፋይዳ ወይም ፓስፖርት (ሁለቱም ገጾች)።',
      ),
      required: true,
      maxFiles: 2,
    },
    {
      key: 'vatCertificate',
      type: 'file',
      section: 'documents',
      label: text('VAT registration certificate', 'የVAT ምዝገባ ሰርተፊኬት'),
      required: true,
      visibleWhen: all(cond({ field: 'vatRegistered' }, 'isTrue')),
    },
    {
      key: 'shopPhotos',
      type: 'file',
      section: 'documents',
      label: text('Photos of your shop', 'የሱቅዎ ፎቶዎች'),
      accept: ['image'],
      maxFiles: 5,
      visibleWhen: all(cond({ field: 'hasPhysicalShop' }, 'isTrue')),
    },
    {
      key: 'termsAccepted',
      type: 'checkbox',
      section: 'documents',
      label: text(
        "I confirm the information is correct and accept Gebeya's merchant terms.",
        'የሰጠሁት መረጃ ትክክል መሆኑን አረጋግጣለሁ፤ የገበያን የነጋዴ ውሎች እቀበላለሁ።',
      ),
      required: true,
      showTerms: true,
    },
  ],
  rules: [
    {
      id: 'operating-6-months',
      name: 'Operating for at least 6 months',
      requirement: all(
        cond({ field: 'businessStartDate' }, 'atLeastAgo', { amount: 6, unit: 'months' }),
      ),
      onFail: 'DECLINE',
      message: text(
        'The business must have been operating for at least 6 months.',
        'ንግዱ ቢያንስ ለ6 ወራት ሥራ ላይ የቆየ መሆን አለበት።',
      ),
    },
    {
      id: 'license-valid-30-days',
      name: 'Trade license valid for 30 more days',
      requirement: all(
        cond({ field: 'tradeLicenseExpiry' }, 'atLeastAhead', { amount: 30, unit: 'days' }),
      ),
      onFail: 'DECLINE',
      message: text(
        'The trade license must be valid for at least 30 more days.',
        'የንግድ ፈቃዱ ቢያንስ ለተጨማሪ 30 ቀናት የሚያገለግል መሆን አለበት።',
      ),
    },
    {
      id: 'account-not-registered',
      name: 'Account not registered to another merchant',
      requirement: all(cond({ fact: 'accountNumberInUse' }, 'isFalse')),
      onFail: 'DECLINE',
      message: text(
        'The NIB account must not be registered to another merchant already.',
        'የንብ ባንክ ሂሳቡ ቀደም ሲል ለሌላ ነጋዴ የተመዘገበ መሆን የለበትም።',
      ),
    },
    {
      id: 'name-not-in-use',
      name: 'Business name not used by a merchant',
      requirement: all(cond({ fact: 'businessNameInUse' }, 'isFalse')),
      onFail: 'REVIEW',
      message: text('A merchant with this business name already exists.'),
      showApplicant: false,
    },
    {
      id: 'phone-without-account',
      name: 'Phone without a Gebeya account',
      requirement: all(cond({ fact: 'phoneHasAccount' }, 'isFalse')),
      onFail: 'REVIEW',
      message: text('This phone number already has a Gebeya staff or merchant account.'),
      showApplicant: false,
    },
    {
      id: 'email-not-in-use',
      name: 'E-mail not used by a Gebeya account',
      requirement: all(cond({ fact: 'emailHasAccount' }, 'isFalse')),
      onFail: 'REVIEW',
      message: text('This e-mail address is already used by a Gebeya account.'),
      showApplicant: false,
    },
    {
      id: 'no-npl',
      name: 'No non-performing loan',
      requirement: all(cond({ fact: 'hasNplLoan' }, 'isFalse')),
      onFail: 'REVIEW',
      message: text('The applicant is listed with a non-performing loan.'),
      showApplicant: false,
    },
    {
      id: 'sales-50k',
      name: 'Monthly sales of 50,000 Birr or more',
      requirement: all(cond({ field: 'monthlySales' }, 'gte', 50000)),
      onFail: 'NONE',
      points: 30,
      message: text('Monthly sales of 50,000 Birr or more.'),
      showApplicant: false,
    },
    {
      id: 'physical-shop',
      name: 'Has a physical shop',
      requirement: all(cond({ field: 'hasPhysicalShop' }, 'isTrue')),
      onFail: 'NONE',
      points: 20,
      message: text('Has a physical shop.'),
      showApplicant: false,
    },
    {
      id: 'operating-2-years',
      name: 'Operating for 2 years or more',
      requirement: all(
        cond({ field: 'businessStartDate' }, 'atLeastAgo', { amount: 2, unit: 'years' }),
      ),
      onFail: 'NONE',
      points: 20,
      message: text('Operating for 2 years or more.'),
      showApplicant: false,
    },
    {
      id: 'account-linked',
      name: "Account linked to the applicant's phone",
      requirement: all(cond({ fact: 'accountLinkedToPhone' }, 'isTrue')),
      onFail: 'NONE',
      points: 20,
      message: text("The NIB account is linked to the applicant's phone in the super app."),
      showApplicant: false,
    },
    {
      id: 'vat-registered',
      name: 'Registered for VAT',
      requirement: all(cond({ field: 'vatRegistered' }, 'isTrue')),
      onFail: 'NONE',
      points: 10,
      message: text('Registered for VAT.'),
      showApplicant: false,
    },
  ],
  decision: {
    autoDecline: true,
    autoApprove: false,
    dualControl: true,
    scoring: { enabled: true, declineBelow: null, approveFrom: null },
    reapplyAfterDays: 30,
    showDeclineReasons: true,
  },
  approval: {
    merchantStatus: 'ACTIVE',
    bnplEnabled: true,
    defaultBranchId: null,
    createUser: true,
    roleName: 'Merchant',
  },
};
