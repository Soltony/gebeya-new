import { describe, expect, it } from 'vitest';
import {
  businessDay,
  declineReasons,
  evaluatePolicy,
  factsUsed,
  formState,
  holds,
  nextStep,
  normalizeAnswers,
  publicRequirements,
  shiftDay,
  validateAnswers,
  type Answers,
} from './engine.js';
import { DEFAULT_POLICY, policySchema, type Condition, type RegistrationPolicy } from './policy.js';

const TODAY = '2026-11-03';
const policy = (): RegistrationPolicy => policySchema.parse(DEFAULT_POLICY);

/** A complete application that meets every rule of the template. */
const good = (): Answers => ({
  businessName: 'Abebe Electronics',
  businessType: 'PLC',
  categories: ['cat-1'],
  description: 'Phones and accessories',
  businessStartDate: '2023-01-15',
  tradeLicenseNumber: 'AA/123/2015',
  tradeLicenseExpiry: '2027-06-30',
  tin: '0012345678',
  vatRegistered: true,
  monthlySales: 120000,
  region: 'AA',
  city: 'Addis Ababa',
  address: 'Bole, around Edna Mall',
  branchId: 'branch-1',
  hasPhysicalShop: true,
  contactName: 'Abebe Kebede',
  email: 'abebe@example.com',
  accountNumber: '7000123456789',
  tradeLicenseFile: ['f1'],
  tinCertificate: ['f2'],
  ownerId: ['f3'],
  vatCertificate: ['f4'],
  termsAccepted: true,
});

const noFacts = {
  accountNumberInUse: false,
  businessNameInUse: false,
  phoneHasAccount: false,
  emailHasAccount: false,
  accountLinkedToPhone: true,
  isCustomer: false,
  hasNplLoan: false,
  declinedApplications: 0,
};

const OPTIONS = { categories: ['cat-1', 'cat-2'], region: ['AA', 'OR'], branchId: ['branch-1'] };

describe('days', () => {
  it('counts months and years to the end of shorter months', () => {
    expect(shiftDay('2026-03-31', -1, 'months')).toBe('2026-02-28');
    expect(shiftDay('2024-02-29', 1, 'years')).toBe('2025-02-28');
    expect(shiftDay('2026-11-03', -6, 'months')).toBe('2026-05-03');
    expect(shiftDay('2026-12-25', 10, 'days')).toBe('2027-01-04');
  });

  it('takes today in Addis Ababa, three hours ahead of UTC', () => {
    expect(businessDay(new Date('2026-11-02T21:30:00Z'))).toBe('2026-11-03');
    expect(businessDay(new Date('2026-11-02T20:30:00Z'))).toBe('2026-11-02');
  });
});

describe('the form', () => {
  it('asks follow-up questions only when they apply', () => {
    const p = policy();
    const shown = (answers: Answers) => formState(p, answers, TODAY).visible.map((f) => f.key);
    expect(shown({ vatRegistered: false })).not.toContain('vatCertificate');
    expect(shown({ vatRegistered: true })).toContain('vatCertificate');
    expect(shown({ hasPhysicalShop: true })).toContain('shopPhotos');
  });

  it('requires a question when its condition holds', () => {
    const p = policy();
    p.fields.find((f) => f.key === 'employees')!.requiredWhen = {
      type: 'test',
      field: 'monthlySales',
      operator: 'gte',
      value: 1000000,
    };
    expect(formState(p, { monthlySales: 50000 }, TODAY).required.has('employees')).toBe(false);
    expect(formState(p, { monthlySales: 2000000 }, TODAY).required.has('employees')).toBe(true);
  });

  it('reads answers into their stored form and drops what cannot be read', () => {
    const p = policy();
    const { answers, unreadable } = normalizeAnswers(p, {
      monthlySales: '120,000',
      employees: 'many',
      categories: ['cat-1', 'cat-1', ' ', 'cat-2'],
      vatRegistered: 'true',
      businessStartDate: '2026-02-30',
      unknownQuestion: 'x',
    });
    expect(answers).toEqual({
      monthlySales: 120000,
      employees: null,
      categories: ['cat-1', 'cat-2'],
      vatRegistered: true,
      businessStartDate: null,
    });
    expect(unreadable).toEqual(['businessStartDate', 'employees']);
  });

  it('accepts a complete application', () => {
    const { issues } = validateAnswers(policy(), good(), { today: TODAY, options: OPTIONS });
    expect(issues).toEqual([]);
  });

  it('reports what is missing or wrong, question by question', () => {
    const answers: Answers = {
      ...good(),
      businessName: '',
      tin: '12345',
      email: 'not-an-email',
      accountNumber: '1000123456789',
      monthlySales: -5,
      businessStartDate: '2027-01-01',
      categories: ['cat-1', 'cat-9'],
      termsAccepted: false,
      vatCertificate: [],
      description: 'x'.repeat(501),
    };
    const { issues } = validateAnswers(policy(), answers, { today: TODAY, options: OPTIONS });
    expect(Object.fromEntries(issues.map((i) => [i.key, i.code]))).toEqual({
      businessName: 'required',
      tin: 'pattern',
      email: 'email',
      accountNumber: 'accountNumber',
      monthlySales: 'tooSmall',
      businessStartDate: 'notPast',
      categories: 'option',
      termsAccepted: 'mustAccept',
      vatCertificate: 'required',
      description: 'tooLong',
    });
    expect(issues.find((i) => i.key === 'tin')?.message?.en).toBe('Enter the 10-digit TIN.');
  });

  it('caps choices and files', () => {
    const answers = {
      ...good(),
      categories: ['a', 'b', 'c', 'd', 'e', 'f'],
      ownerId: ['1', '2', '3'],
    };
    const { issues } = validateAnswers(policy(), answers, { today: TODAY });
    expect(issues).toEqual([
      { key: 'categories', code: 'tooMany', limit: 5 },
      { key: 'ownerId', code: 'tooMany', limit: 2 },
    ]);
  });
});

describe('the criteria', () => {
  it('passes an application that meets everything, with its score', () => {
    const result = evaluatePolicy(policy(), good(), { facts: noFacts, today: TODAY });
    expect(result.outcome).toBe('PASS');
    expect(result.score).toBe(100);
    expect(result.maxScore).toBe(100);
    expect(result.rules.every((r) => r.status === 'MET')).toBe(true);
  });

  it('declines on a "decline" rule and says why', () => {
    const p = policy();
    const result = evaluatePolicy(
      p,
      { ...good(), businessStartDate: '2026-08-01' },
      { facts: noFacts, today: TODAY },
    );
    expect(result.outcome).toBe('DECLINE');
    const rule = result.rules.find((r) => r.id === 'operating-6-months')!;
    expect(rule.status).toBe('NOT_MET');
    expect(rule.tests).toEqual([
      {
        test: 'When did your business start operating? is at least 6 months ago',
        actual: '2026-08-01',
        passed: false,
      },
    ]);
    expect(declineReasons(result, p.decision).map((m) => m.en)).toEqual([
      'The business must have been operating for at least 6 months.',
    ]);
    expect(nextStep(result, p.decision)).toBe('DECLINE');
    expect(nextStep(result, { ...p.decision, autoDecline: false })).toBe('REVIEW');
    expect(declineReasons(result, { ...p.decision, showDeclineReasons: false })).toEqual([]);
  });

  it('declines on facts the server looked up', () => {
    const result = evaluatePolicy(policy(), good(), {
      facts: { ...noFacts, accountNumberInUse: true },
      today: TODAY,
    });
    expect(result.outcome).toBe('DECLINE');
  });

  it('sends doubtful applications to a reviewer, never approving them on its own', () => {
    const p = policy();
    const result = evaluatePolicy(p, good(), {
      facts: { ...noFacts, phoneHasAccount: true },
      today: TODAY,
    });
    expect(result.outcome).toBe('REVIEW');
    expect(nextStep(result, { ...p.decision, autoApprove: true })).toBe('REVIEW');
    const clean = evaluatePolicy(p, good(), { facts: noFacts, today: TODAY });
    expect(nextStep(clean, { ...p.decision, autoApprove: true })).toBe('APPROVE');
    expect(nextStep(clean, p.decision)).toBe('REVIEW');
  });

  it('uses the score marks', () => {
    const p = policy();
    p.decision.scoring = { enabled: true, declineBelow: 30, approveFrom: 70 };
    const lowSales = {
      ...good(),
      monthlySales: 1000,
      hasPhysicalShop: false,
      vatRegistered: false,
    };
    // 20 (2+ years) + 20 (account linked) = 40: between the marks.
    const middle = evaluatePolicy(p, lowSales, { facts: noFacts, today: TODAY });
    expect([middle.score, middle.outcome, middle.belowApprovalScore]).toEqual([40, 'REVIEW', true]);
    const low = evaluatePolicy(
      p,
      { ...lowSales, businessStartDate: '2026-01-01' },
      { facts: { ...noFacts, accountLinkedToPhone: false }, today: TODAY },
    );
    expect([low.score, low.outcome, low.belowDeclineScore]).toEqual([0, 'DECLINE', true]);
  });

  it('skips a rule that does not apply', () => {
    const p = policy();
    p.rules.push({
      id: 'big-needs-employees',
      name: 'Large businesses list employees',
      enabled: true,
      appliesWhen: { type: 'test', field: 'monthlySales', operator: 'gte', value: 1000000 },
      requirement: { type: 'test', field: 'employees', operator: 'gte', value: 5 },
      onFail: 'REVIEW',
      points: 0,
      message: { en: 'List your employees.', am: '' },
      showApplicant: true,
    });
    const small = evaluatePolicy(p, good(), { facts: noFacts, today: TODAY });
    expect(small.rules.at(-1)?.status).toBe('NOT_APPLICABLE');
    const big = evaluatePolicy(
      p,
      { ...good(), monthlySales: 5000000 },
      { facts: noFacts, today: TODAY },
    );
    expect(big.rules.at(-1)?.status).toBe('NOT_MET');
    expect(big.outcome).toBe('REVIEW');
  });

  it('ignores answers to questions that were not asked', () => {
    const p = policy();
    p.rules.push({
      id: 'vat-cert',
      name: 'VAT certificate',
      enabled: true,
      appliesWhen: null,
      requirement: { type: 'test', field: 'vatCertificate', operator: 'countAtLeast', value: 1 },
      onFail: 'REVIEW',
      points: 0,
      message: { en: 'VAT certificate', am: '' },
      showApplicant: false,
    });
    const result = evaluatePolicy(
      p,
      { ...good(), vatRegistered: false, vatCertificate: ['f4'] },
      { facts: noFacts, today: TODAY },
    );
    expect(result.rules.at(-1)?.status).toBe('NOT_MET');
  });
});

describe('conditions', () => {
  const scope = (answers: Answers) => ({ answers, facts: noFacts, today: TODAY });
  const test = (field: string, operator: string, value?: unknown): Condition =>
    ({ type: 'test', field, operator, value }) as Condition;

  it('treats an unanswered question as failing all but the negative tests', () => {
    const empty = scope({});
    expect(holds(test('city', 'isNotSet'), empty)).toBe(true);
    expect(holds(test('city', 'notEquals', 'Adama'), empty)).toBe(true);
    expect(holds(test('categories', 'includesNone', ['x']), empty)).toBe(true);
    expect(holds(test('city', 'equals', 'Adama'), empty)).toBe(false);
    expect(holds(test('monthlySales', 'lt', 10), empty)).toBe(false);
    expect(holds(test('vatRegistered', 'isFalse'), empty)).toBe(false);
  });

  it('compares text without regard to case or surrounding spaces', () => {
    const s = scope({ city: ' Addis Ababa ' });
    expect(holds(test('city', 'equals', 'addis ababa'), s)).toBe(true);
    expect(holds(test('city', 'oneOf', ['ADDIS ABABA', 'Adama']), s)).toBe(true);
    expect(holds(test('city', 'startsWith', 'addis'), s)).toBe(true);
    expect(holds(test('city', 'matches', '^addis'), s)).toBe(true);
  });

  it('compares dates against today', () => {
    const s = scope({ d: '2026-05-03' });
    expect(holds(test('d', 'atLeastAgo', { amount: 6, unit: 'months' }), s)).toBe(true);
    expect(holds(test('d', 'atLeastAgo', { amount: 7, unit: 'months' }), s)).toBe(false);
    expect(holds(test('d', 'lessThanAgo', { amount: 1, unit: 'years' }), s)).toBe(true);
    expect(holds(test('d', 'dateBetween', { from: '2026-01-01', to: '2026-12-31' }), s)).toBe(true);
    const expiry = scope({ d: '2026-12-03' });
    expect(holds(test('d', 'atLeastAhead', { amount: 30, unit: 'days' }), expiry)).toBe(true);
    expect(holds(test('d', 'atLeastAhead', { amount: 31, unit: 'days' }), expiry)).toBe(false);
  });

  it('combines tests with all, any and not', () => {
    const s = scope({ a: 5, b: true });
    const group = (match: 'all' | 'any', negate = false): Condition => ({
      type: 'group',
      match,
      negate,
      conditions: [test('a', 'gt', 10), test('b', 'isTrue')],
    });
    expect(holds(group('all'), s)).toBe(false);
    expect(holds(group('any'), s)).toBe(true);
    expect(holds(group('any', true), s)).toBe(false);
  });

  it('tests multiple choices and file counts', () => {
    const s = scope({ c: ['x', 'y'], f: ['1', '2', '3'] });
    expect(holds(test('c', 'includesAll', ['x', 'y']), s)).toBe(true);
    expect(holds(test('c', 'includesAny', ['z', 'y']), s)).toBe(true);
    expect(holds(test('c', 'includesNone', ['z']), s)).toBe(true);
    expect(holds(test('f', 'countAtLeast', 3), s)).toBe(true);
    expect(holds(test('f', 'countAtMost', 2), s)).toBe(false);
  });
});

describe('what applicants and the server see', () => {
  it('lists the public requirements', () => {
    expect(publicRequirements(policy()).map((r) => r.id)).toEqual([
      'operating-6-months',
      'license-valid-30-days',
      'account-not-registered',
    ]);
  });

  it('looks up only the facts the rules use', () => {
    const p = policy();
    expect([...factsUsed(p)].sort()).toEqual([
      'accountLinkedToPhone',
      'accountNumberInUse',
      'businessNameInUse',
      'emailHasAccount',
      'hasNplLoan',
      'phoneHasAccount',
    ]);
    p.rules = p.rules.filter((r) => !r.requirement || r.id === 'operating-6-months');
    expect(factsUsed(p).size).toBe(0);
  });
});
