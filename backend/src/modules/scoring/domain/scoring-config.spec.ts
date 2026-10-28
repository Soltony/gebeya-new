import { describe, expect, it } from 'vitest';
import { checkScoringConfig, tierCoverageProblems } from './scoring-config.js';

const income = {
  name: 'NetMonthlyIncome',
  weight: 50,
  rules: [
    { field: 'OldField', condition: '>', value: '5000', score: 30 },
    { field: 'NetMonthlyIncome', condition: 'between', value: '1000-5000', score: 10 },
    { field: 'NetMonthlyIncome', condition: 'missing', value: 'ignored', score: 0 },
  ],
};

describe('checkScoringConfig', () => {
  it('accepts a valid configuration and points every rule at its parameter', () => {
    const { parameters, problems } = checkScoringConfig([income], ['NetMonthlyIncome']);
    expect(problems).toEqual([]);
    expect(parameters[0]!.rules.map((r) => r.field)).toEqual([
      'NetMonthlyIncome',
      'NetMonthlyIncome',
      'NetMonthlyIncome',
    ]);
    expect(parameters[0]!.rules[2]!.value).toBe('');
  });

  it('refuses fields the provider cannot supply and fields used twice', () => {
    const { problems } = checkScoringConfig([income, income, { ...income, name: 'CustomerName' }], [
      'NetMonthlyIncome',
    ]);
    expect(problems).toContain('NetMonthlyIncome: used more than once (it would be counted twice).');
    expect(problems).toContain('CustomerName: this field cannot be used for scoring.');
  });

  it('refuses rules that can never be read as meant', () => {
    const { problems } = checkScoringConfig(
      [
        {
          name: 'NetMonthlyIncome',
          weight: 20,
          rules: [
            { condition: '>', value: 'high', score: 5 },
            { condition: 'between', value: '9000-1000', score: 5 },
            { condition: '==', value: ' ', score: 5 },
            { condition: '>', value: '1', score: 25 },
            { condition: 'like', value: 'x', score: 1 },
          ],
        },
      ],
      ['NetMonthlyIncome'],
    );
    expect(problems).toEqual([
      'NetMonthlyIncome, rule 1: ">" needs a number or a date (yyyy-mm-dd).',
      'NetMonthlyIncome, rule 2: the range minimum must be below its maximum.',
      'NetMonthlyIncome, rule 3: enter a value.',
      'NetMonthlyIncome, rule 4: the score cannot exceed the weight (20).',
      'NetMonthlyIncome, rule 5: unknown condition "like".',
    ]);
  });

  it('needs at least one parameter, a weight and a rule', () => {
    expect(checkScoringConfig([], []).problems).toEqual(['Add at least one parameter.']);
    expect(
      checkScoringConfig([{ name: 'NetMonthlyIncome', weight: 0, rules: [] }], ['NetMonthlyIncome'])
        .problems,
    ).toEqual([
      'NetMonthlyIncome: the weight must be a whole number above 0.',
      'NetMonthlyIncome: add at least one rule.',
    ]);
  });
});

describe('tierCoverageProblems', () => {
  const { parameters } = checkScoringConfig([income], ['NetMonthlyIncome']);

  it('flags products whose top tier is below the highest possible score', () => {
    const problems = tierCoverageProblems(parameters, [
      { name: 'Short', isSalaryAdvance: false, tiers: [{ fromScore: 0, toScore: 20 }] },
      { name: 'Covered', isSalaryAdvance: false, tiers: [{ fromScore: 0, toScore: 30 }] },
      { name: 'Salary', isSalaryAdvance: true, tiers: [{ fromScore: 0, toScore: 1 }] },
      { name: 'No tiers', isSalaryAdvance: false, tiers: [] },
    ]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"Short": loan amount tiers end at score 20');
    expect(problems[0]).toContain('can score up to 30');
  });
});
