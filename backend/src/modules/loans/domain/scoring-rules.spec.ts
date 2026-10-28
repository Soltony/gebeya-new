import { describe, expect, it } from 'vitest';
import {
  evaluateCondition,
  maxAchievableScore,
  parseRange,
  scoreParameters,
  toNumber,
} from './scoring-rules.js';

describe('evaluateCondition', () => {
  it('compares numbers, including text with thousands separators', () => {
    expect(evaluateCondition(12000, '>', '10000')).toBe(true);
    expect(evaluateCondition('12,000', '>', '10000')).toBe(true);
    expect(evaluateCondition('12,000.50', '>=', '12,000.5')).toBe(true);
    expect(evaluateCondition('5', '==', '5.0')).toBe(true);
  });

  it('compares ISO dates', () => {
    expect(evaluateCondition('1990-05-01', '<', '2000-01-01')).toBe(true);
    expect(evaluateCondition('1990-05-01T00:00:00.000Z', '>=', '1990-05-01')).toBe(true);
    expect(evaluateCondition('2001-02-03', '<', '2000-01-01')).toBe(false);
  });

  it('reads "between" with negative numbers and with dates, both ends included', () => {
    expect(evaluateCondition(-3, 'between', '-5--1')).toBe(true);
    expect(evaluateCondition(0, 'between', '-5--1')).toBe(false);
    expect(evaluateCondition('5000', 'between', '5000-10000')).toBe(true);
    expect(evaluateCondition('1995-06-30', 'between', '1990-01-01 - 1999-12-31')).toBe(true);
    expect(evaluateCondition('10', 'between', '10-')).toBe(false);
  });

  it('compares text case-insensitively, == and != only', () => {
    expect(evaluateCondition('Male ', '==', 'male')).toBe(true);
    expect(evaluateCondition('Female', '!=', 'male')).toBe(true);
    expect(evaluateCondition('Teacher', '>', 'A')).toBe(false);
  });

  it('matches a missing value only with "missing"', () => {
    for (const missing of [undefined, null, '', '   ']) {
      expect(evaluateCondition(missing, 'missing', '')).toBe(true);
      expect(evaluateCondition(missing, '>=', '0')).toBe(false);
      expect(evaluateCondition(missing, '!=', 'x')).toBe(false);
    }
    expect(evaluateCondition(0, 'missing', '')).toBe(false);
  });
});

describe('parseRange and toNumber', () => {
  it('parse what the editor stores', () => {
    expect(parseRange('1,000-5,000')).toEqual({ kind: 'number', min: 1000, max: 5000 });
    expect(parseRange('abc')).toBeNull();
    expect(toNumber('1e3')).toBe(1000);
    expect(toNumber(' ')).toBeNull();
  });
});

describe('scoreParameters', () => {
  const parameters = [
    {
      name: 'NetMonthlyIncome',
      weight: 50,
      rules: [
        { field: 'NetMonthlyIncome', condition: '>', value: '0', score: 10 },
        { field: 'NetMonthlyIncome', condition: '>', value: '5000', score: 30 },
        { field: 'NetMonthlyIncome', condition: '>', value: '10000', score: 80 },
        { field: 'NetMonthlyIncome', condition: 'missing', value: '', score: 5 },
      ],
    },
    {
      name: 'Gender',
      weight: 10,
      rules: [{ field: 'Gender', condition: '==', value: 'Female', score: 10 }],
    },
  ];

  it('takes the best matching rule of each parameter, capped at its weight', () => {
    const values: Record<string, unknown> = { NetMonthlyIncome: '12,500', Gender: 'Male' };
    const result = scoreParameters(parameters, (field) => values[field]);
    expect(result.score).toBe(50);
    expect(result.maxScore).toBe(60);
    expect(result.breakdown).toEqual([
      {
        parameter: 'NetMonthlyIncome',
        weight: 50,
        value: '12,500',
        points: 50,
        rule: { condition: '>', value: '10000', score: 80 },
      },
      { parameter: 'Gender', weight: 10, value: 'Male', points: 0, rule: null },
    ]);
  });

  it('gives the "missing" points to a borrower without the value', () => {
    const result = scoreParameters(parameters, () => undefined);
    expect(result.score).toBe(5);
    expect(result.breakdown[0]).toMatchObject({ value: null, points: 5 });
  });

  it('counts the highest possible score from the rules, not only the weights', () => {
    expect(
      maxAchievableScore([
        { name: 'a', weight: 40, rules: [{ field: 'a', condition: '>', value: '1', score: 25 }] },
        { name: 'b', weight: 10, rules: [] },
      ]),
    ).toBe(25);
  });
});
