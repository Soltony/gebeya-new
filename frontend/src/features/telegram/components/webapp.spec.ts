import { describe, expect, it } from 'vitest';
import { popupParams } from './webapp';

describe('popupParams', () => {
  it('keeps short texts as they are', () => {
    expect(popupParams('Pay 250.00 ETB?', 'Pay now', [{ type: 'ok', id: 'ok' }])).toEqual({
      title: 'Pay now',
      message: 'Pay 250.00 ETB?',
      buttons: [{ type: 'ok', id: 'ok' }],
    });
  });

  it('shortens what Telegram would refuse, so the popup still opens', () => {
    const params = popupParams('x'.repeat(400), 'T'.repeat(80), [
      { id: 'ok', type: 'default', text: 'B'.repeat(90) },
      { type: 'cancel' },
    ]);
    expect(params.message).toHaveLength(256);
    expect(params.message.endsWith('…')).toBe(true);
    expect(params.title).toHaveLength(64);
    expect(params.buttons[0]!.text).toHaveLength(64);
    expect(params.buttons[1]).toEqual({ type: 'cancel' });
  });

  it('leaves the title out when there is none', () => {
    expect(popupParams('Hello', undefined, [{ type: 'close' }])).not.toHaveProperty('title');
    expect(popupParams('Hello', '  ', [{ type: 'close' }])).not.toHaveProperty('title');
  });
});
