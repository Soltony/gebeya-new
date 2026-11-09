import { describe, expect, it } from 'vitest';
import { checkTaxFields, taxFieldsOf } from './tax-change.js';

const valid = { name: 'VAT', rate: 15, appliedTo: '["serviceFee","interest"]', isInclusive: false };

describe('tax change rules', () => {
  it('accepts a percentage between 0 and 100 on known loan components', () => {
    expect(checkTaxFields(valid)).toEqual({ ok: true, fields: valid });
    expect(checkTaxFields({ ...valid, rate: 0, appliedTo: '[]' }).ok).toBe(true);
    expect(checkTaxFields({ ...valid, rate: 100 }).ok).toBe(true);
    expect(checkTaxFields({ ...valid, rate: 7.5, name: null }).ok).toBe(true);
  });

  it('refuses the negative rate the assessment submitted (VA-001), and any out of range', () => {
    for (const rate of [-1000000, -0.01, 100.01, 1e9]) {
      const check = checkTaxFields({ ...valid, rate });
      expect(check.ok, String(rate)).toBe(false);
    }
    expect(checkTaxFields({ ...valid, rate: -1000000 })).toMatchObject({
      ok: false,
      message: expect.stringContaining('rate'),
    });
  });

  it('refuses a rate that is not a number', () => {
    const rates: unknown[] = ['15', null, undefined, Number.NaN, Number.POSITIVE_INFINITY, {}];
    rates.forEach((rate, i) => {
      expect(checkTaxFields({ ...valid, rate }).ok, `case ${i}`).toBe(false);
    });
  });

  it('refuses unknown components, non-lists and a non-boolean inclusive flag', () => {
    expect(checkTaxFields({ ...valid, appliedTo: '["principal"]' }).ok).toBe(false);
    expect(checkTaxFields({ ...valid, appliedTo: 'serviceFee' }).ok).toBe(false);
    expect(checkTaxFields({ ...valid, appliedTo: '{"a":1}' }).ok).toBe(false);
    expect(checkTaxFields({ ...valid, isInclusive: 'yes' }).ok).toBe(false);
    expect(checkTaxFields(undefined).ok).toBe(false);
  });

  it('keeps only the tax fields, components listed once', () => {
    const check = checkTaxFields({
      ...valid,
      id: 'other-tax',
      status: 'ACTIVE',
      appliedTo: '["interest","interest"]',
      name: '  VAT  ',
    });
    expect(check).toEqual({
      ok: true,
      fields: { name: 'VAT', rate: 15, appliedTo: '["interest"]', isInclusive: false },
    });
  });

  it('reads the new fields from the payload part the change type uses', () => {
    const payload = { created: { rate: 1 }, updated: { rate: 2 } };
    expect(taxFieldsOf('CREATE', payload)).toEqual({ rate: 1 });
    expect(taxFieldsOf('UPDATE', payload)).toEqual({ rate: 2 });
    expect(taxFieldsOf('UPDATE', null)).toBeUndefined();
  });
});
