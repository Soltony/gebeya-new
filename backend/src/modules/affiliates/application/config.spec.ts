import { describe, expect, test } from 'vitest';
import {
  BLANK_CONFIG,
  parseProgramConfig,
  pointsSettingsSchema,
  programConfigSchema,
} from './config.js';

/** What the Zod 4 port of the original Zod 3 schemas must keep doing. */
describe('program config parsing', () => {
  test('a malformed rule or config is reported in plain words, never thrown', () => {
    const rule = {
      id: 'r',
      name: 'Rule',
      event: 'LOAN_REPAID',
      beneficiary: 'AFFILIATE',
      fundedBy: 'PLATFORM',
    };
    const inputs: unknown[] = [
      {
        allowedAffiliateTypes: ['AGENT'],
        commissionRules: [{ ...rule, occurrence: { mode: 'FIRST' } }],
      },
      {
        allowedAffiliateTypes: ['AGENT'],
        commissionRules: [{ ...rule, event: 'NOPE', calc: { type: 'FIXED', amount: 1 } }],
      },
      { allowedAffiliateTypes: [], commissionRules: [], withdraw: { maxPerDay: 'x' } },
      null,
      'text',
    ];
    for (const input of inputs) {
      const result = parseProgramConfig(input);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.errors.length).toBeGreaterThan(0);
    }
    const missingCalc = parseProgramConfig(inputs[0]);
    expect(!missingCalc.success && missingCalc.errors[0]).toMatch(/^Rule 1 › Calculation: /);
    const badNumber = parseProgramConfig(inputs[2]);
    expect(!badNumber.success && badNumber.errors).toContain(
      'Withdrawals › Max per day: Enter a number',
    );
  });

  test('a section given partly gets the defaults of the rest', () => {
    const base = programConfigSchema.parse(BLANK_CONFIG);
    const parsed = parseProgramConfig({
      ...base,
      payout: { schedule: 'WEEKLY' },
      withdraw: { enabled: true },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.config.payout).toEqual({
        schedule: 'WEEKLY',
        minimumAmount: 0,
        withholdingTaxPercent: 0,
      });
      expect(parsed.config.withdraw).toEqual({
        enabled: true,
        minimum: 50,
        maxPerDay: null,
        maxPerMonth: null,
        autoApproveUpTo: 0,
      });
    }
    expect(pointsSettingsSchema.parse({ shop: { enabled: true } }).shop).toEqual({
      enabled: true,
      birrPerPoint: null,
      minPoints: 100,
      maxPointsPerDay: null,
      maxPointsPerMonth: null,
    });
  });
});
