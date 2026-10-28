import { describe, expect, it } from 'vitest';
import { cellValue, customParameters, identifierOf, identifierValues } from './data-upload.js';

describe('identifierOf', () => {
  it('keeps the leading zeros a number format shows', () => {
    expect(identifierOf(12345, '0000000')).toEqual({ id: '0012345', unsafe: false, localPhone: false });
    expect(identifierOf(7000101737506, 'General').id).toBe('7000101737506');
    expect(identifierOf(' 0012345 ', undefined).id).toBe('0012345');
  });

  it('flags numbers too long for Excel to keep exactly', () => {
    expect(identifierOf(2 ** 60, undefined).unsafe).toBe(true);
    expect(identifierOf('12345678901234567', undefined).unsafe).toBe(false);
  });

  it('finds local phone numbers and converts them when asked', () => {
    expect(identifierOf(911223344, undefined)).toEqual({ id: '911223344', unsafe: false, localPhone: true });
    expect(identifierOf('0911223344', undefined, true)).toEqual({
      id: '251911223344',
      unsafe: false,
      localPhone: false,
    });
    expect(identifierOf('251911223344', undefined, true).id).toBe('251911223344');
    expect(identifierOf('7000101737506', undefined, true).id).toBe('7000101737506');
  });

  it('reads formula results and leaves empty cells empty', () => {
    expect(identifierOf({ formula: 'A1', result: 42 }, undefined).id).toBe('42');
    expect(identifierOf(null, undefined).id).toBeNull();
    expect(identifierOf('  ', undefined).id).toBeNull();
  });
});

describe('cellValue', () => {
  it('stores what the cell shows', () => {
    expect(cellValue({ richText: [{ text: 'Ab' }, { text: 'ebe' }] })).toBe('Abebe');
    expect(cellValue({ text: 'site', hyperlink: 'http://x' })).toBe('site');
    expect(cellValue({ error: '#N/A' })).toBeNull();
  });
});

describe('identifierValues', () => {
  it('drops empty cells instead of storing "undefined"', () => {
    expect(identifierValues([[' 1 '], [null], [undefined], ['2']], 0)).toEqual(['1', '2']);
  });
});

describe('customParameters', () => {
  it('leaves out identifiers and personal details and flags protected attributes', () => {
    const columns = JSON.stringify([
      { name: 'AccountNumber', type: 'string', isIdentifier: true },
      { name: 'CustomerName', type: 'string' },
      { name: 'Gender', type: 'string', options: ['Male', 'Female'] },
      { name: 'NetMonthlyIncome', type: 'number' },
    ]);
    const fields = customParameters([columns], [{ field: 'telebirr', name: 'Telebirr' }]);
    const names = fields.map((f) => f.value);
    expect(names).not.toContain('AccountNumber');
    expect(names).not.toContain('CustomerName');
    expect(fields.find((f) => f.value === 'Gender')).toMatchObject({ type: 'select', protected: true });
    expect(fields.find((f) => f.value === 'telebirr')?.label).toBe('Telebirr (statement)');
  });
});
