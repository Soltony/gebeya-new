import { describe, expect, it } from 'vitest';
import { bilingual, itemName, localizeItem } from './bilingual';

describe('bilingual', () => {
  it('gives the Amharic text in Amharic and the English text otherwise', () => {
    expect(bilingual('Coffee', 'ቡና', 'am')).toBe('ቡና');
    expect(bilingual('Coffee', 'ቡና', 'en')).toBe('Coffee');
  });

  it('falls back to the other language when one was not entered', () => {
    expect(bilingual('Coffee', null, 'am')).toBe('Coffee');
    expect(bilingual('Coffee', '   ', 'am')).toBe('Coffee');
    expect(bilingual('', 'ቡና', 'en')).toBe('ቡና');
    expect(bilingual(null, undefined, 'am')).toBeNull();
  });
});

describe('localizeItem', () => {
  const item = {
    id: 'i1',
    name: 'Coffee',
    nameAm: 'ቡና',
    description: 'Roasted',
    descriptionAm: null,
  };

  it('puts the name and description in the reader language', () => {
    expect(localizeItem(item, 'am')).toMatchObject({ name: 'ቡና', description: 'Roasted' });
    expect(localizeItem({ ...item, descriptionAm: 'የተቆላ' }, 'am').description).toBe('የተቆላ');
    expect(localizeItem(item, 'en')).toMatchObject({ name: 'Coffee', description: 'Roasted' });
  });

  it('leaves out a description the item does not have', () => {
    expect(localizeItem({ name: 'Coffee', nameAm: 'ቡና' }, 'am')).toEqual({
      name: 'ቡና',
      nameAm: 'ቡና',
    });
    expect(itemName({ name: 'Coffee' }, 'am')).toBe('Coffee');
  });
});
