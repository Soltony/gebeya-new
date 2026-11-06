import { describe, expect, it } from 'vitest';
import { addisDayStart, addisMonthStart, addisNextMonthStart } from '../domain/addis-time.js';
import { checkAttribution, type AttributionFacts } from '../domain/attribution.js';
import {
  CODE_ALPHABET,
  RESERVED_CODE_WORDS,
  codeProblem,
  generateCode,
  normalizeCode,
  shortPersonName,
} from '../domain/codes.js';
import { describeChanges, describeForCustomer } from '../domain/referral-rules.js';
import { DEFAULT_RULES, parseRules, referralRulesSchema } from './referral-rules.schema.js';
import { checkSelfRegistration, type CustomerFacts } from '../domain/registration.js';

const ON = referralRulesSchema.parse({ enabled: true });

describe('codes', () => {
  it('reads what a buyer typed as stored: upper case, no spaces or dashes', () => {
    expect(normalizeCode(' ali-12 3 ')).toBe('ALI123');
    expect(normalizeCode(null)).toBe('');
  });

  it('refuses malformed and reserved codes chosen by staff', () => {
    expect(codeProblem('AB1')).toMatch(/4 to 16/);
    expect(codeProblem('12345')).toMatch(/at least one letter/);
    expect(codeProblem('MYBANK1')).toMatch(/reserved/);
    expect(codeProblem('ALI123')).toBeNull();
  });

  it('generates unique-looking codes from the unambiguous alphabet, never a reserved word', () => {
    // A sequence that would spell BANK first, then free letters.
    const bank = 'BANKBAN'.split('').map((c) => CODE_ALPHABET.indexOf(c));
    let i = 0;
    const sequence = [...bank, 0, 1, 2, 3, 4, 5, 6];
    const code = generateCode(() => sequence[i++ % sequence.length]!);
    expect(code).toHaveLength(7);
    expect(RESERVED_CODE_WORDS.some((w) => code.includes(w))).toBe(false);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]+$/);
  });

  it('names a customer affiliate by first name and initial', () => {
    expect(shortPersonName('Abebe Kebede Alemu')).toBe('Abebe K.');
    expect(shortPersonName('Abebe')).toBe('Abebe');
  });
});

describe('earning rules', () => {
  it('start switched off with a 7-day return window and a 1 ETB minimum', () => {
    expect(DEFAULT_RULES.enabled).toBe(false);
    expect(DEFAULT_RULES.holdDays).toBe(7);
    expect(DEFAULT_RULES.minEligibleAmount).toBe(1);
    expect(DEFAULT_RULES.paymentTypes).toEqual({ direct: true, bnpl: true });
  });

  it('reports every problem in readable words', () => {
    const result = parseRules({
      paymentTypes: { direct: false, bnpl: false },
      minPointsPerOrder: 50,
      maxPointsPerOrder: 10,
      reward: { type: 'PER_AMOUNT', pointsPer100Etb: 1.234 },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Payment types: Choose at least one/),
        expect.stringMatching(/Maximum points per order: Must be at least the minimum/),
        expect.stringMatching(/Points per 100 ETB: Use at most 2 decimals/),
      ]),
    );
  });

  it('describes only what changes for the approver', () => {
    const after = referralRulesSchema.parse({ enabled: true, holdDays: 14 });
    const changes = describeChanges(DEFAULT_RULES, after);
    expect(changes).toEqual([
      'Referral codes: not accepted. → Referral codes: accepted at checkout.',
      'Return window: 7 day(s) before the points can be used. → Return window: 14 day(s) before the points can be used.',
    ]);
  });

  it('tells customers that only the referring customer earns', () => {
    expect(describeForCustomer(ON).join(' ')).toMatch(/Only you earn points/);
  });
});

describe('attribution', () => {
  const affiliate = {
    id: 'a1',
    customerId: '251911000001',
    code: 'ALI123',
    name: 'Ali Mohammed',
    source: 'SELF',
    status: 'ACTIVE',
  };
  const facts = (overrides: Partial<AttributionFacts> = {}): AttributionFacts => ({
    rules: ON,
    ruleVersion: 1,
    affiliate,
    paymentType: 'DIRECT',
    buyerPhones: ['251922000002'],
    affiliatePhones: ['251911000001'],
    referredToday: 0,
    ...overrides,
  });

  it('accepts a valid code and names the customer affiliate by first name and initial', () => {
    expect(checkAttribution(facts())).toMatchObject({ ok: true, affiliateName: 'Ali M.' });
  });

  it('reads an unknown and an inactive code the same', () => {
    const unknown = checkAttribution(facts({ affiliate: null }));
    const inactive = checkAttribution(facts({ affiliate: { ...affiliate, status: 'INACTIVE' } }));
    expect(unknown).toMatchObject({ ok: false, reason: 'INVALID_CODE' });
    expect(inactive).toEqual(unknown);
  });

  it('refuses codes while the program is off or before any rules were approved', () => {
    expect(checkAttribution(facts({ ruleVersion: 0 }))).toMatchObject({ reason: 'NOT_ACCEPTING' });
    expect(checkAttribution(facts({ rules: DEFAULT_RULES }))).toMatchObject({
      reason: 'NOT_ACCEPTING',
    });
  });

  it('follows the payment types the rules allow', () => {
    const noBnpl = referralRulesSchema.parse({ enabled: true, paymentTypes: { bnpl: false } });
    expect(checkAttribution(facts({ rules: noBnpl, paymentType: 'BNPL' }))).toMatchObject({
      reason: 'PAYMENT_TYPE',
    });
    expect(checkAttribution(facts({ rules: noBnpl, paymentType: 'DIRECT' })).ok).toBe(true);
  });

  it('refuses self-referral by the same phone or a linked phone', () => {
    expect(checkAttribution(facts({ buyerPhones: ['251911000001'] }))).toMatchObject({
      reason: 'SELF_REFERRAL',
    });
    expect(
      checkAttribution(
        facts({ buyerPhones: ['251933000003'], affiliatePhones: ['251911000001', '251933000003'] }),
      ),
    ).toMatchObject({ reason: 'SELF_REFERRAL' });
  });

  it('applies the daily limit per code', () => {
    const limited = referralRulesSchema.parse({
      enabled: true,
      maxReferredOrdersPerAffiliatePerDay: 3,
    });
    expect(checkAttribution(facts({ rules: limited, referredToday: 2 })).ok).toBe(true);
    expect(checkAttribution(facts({ rules: limited, referredToday: 3 }))).toMatchObject({
      reason: 'DAILY_LIMIT',
    });
  });

  it('keeps no memory of earlier orders: the same buyer can use any code again', () => {
    // Attribution has no "already referred" fact at all: every order decides on its own.
    expect(checkAttribution(facts()).ok).toBe(true);
    expect(checkAttribution(facts()).ok).toBe(true);
  });
});

describe('self-registration', () => {
  const ok: CustomerFacts = {
    repaidLoans: 0,
    hasOverdue: false,
    isNpl: false,
    hasLinkedAccount: true,
  };

  it('is open to any active customer by default', () => {
    expect(checkSelfRegistration(ON, 1, ok)).toEqual({ eligible: true, reasons: [] });
  });

  it('is closed while the program is off or sign-up is off', () => {
    expect(checkSelfRegistration(DEFAULT_RULES, 0, ok).eligible).toBe(false);
    const noSignUp = referralRulesSchema.parse({
      enabled: true,
      selfRegistration: { enabled: false },
    });
    expect(checkSelfRegistration(noSignUp, 2, ok).reasons[0]).toMatch(/not open/);
  });

  it('refuses NPL customers always, and overdue ones when the rules say so', () => {
    expect(checkSelfRegistration(ON, 1, { ...ok, isNpl: true }).reasons[0]).toMatch(/long overdue/);
    expect(checkSelfRegistration(ON, 1, { ...ok, hasOverdue: true }).reasons[0]).toMatch(
      /overdue payment/,
    );
    const lenient = referralRulesSchema.parse({
      enabled: true,
      selfRegistration: { blockIfOverdue: false },
    });
    expect(checkSelfRegistration(lenient, 1, { ...ok, hasOverdue: true }).eligible).toBe(true);
  });

  it('needs a linked bank account and the repaid loans the rules ask for', () => {
    const strict = referralRulesSchema.parse({
      enabled: true,
      selfRegistration: { minRepaidLoans: 2 },
    });
    const check = checkSelfRegistration(strict, 1, {
      ...ok,
      hasLinkedAccount: false,
      repaidLoans: 1,
    });
    expect(check.reasons).toEqual([
      expect.stringMatching(/bank account linked/),
      'Fully repay 2 loans to get your code (you have repaid 1).',
    ]);
  });
});

describe('Addis Ababa days and months', () => {
  it('start at 21:00 UTC the evening before', () => {
    expect(addisDayStart(new Date('2026-11-05T20:59:00Z')).toISOString()).toBe(
      '2026-11-04T21:00:00.000Z',
    );
    expect(addisDayStart(new Date('2026-11-05T21:00:00Z')).toISOString()).toBe(
      '2026-11-05T21:00:00.000Z',
    );
  });

  it('roll over months and years', () => {
    expect(addisMonthStart(new Date('2026-11-30T22:00:00Z')).toISOString()).toBe(
      '2026-11-30T21:00:00.000Z',
    );
    expect(addisNextMonthStart(new Date('2026-12-15T10:00:00Z')).toISOString()).toBe(
      '2026-12-31T21:00:00.000Z',
    );
  });
});
