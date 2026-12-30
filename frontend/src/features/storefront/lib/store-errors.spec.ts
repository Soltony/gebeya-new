import { describe, expect, it } from 'vitest';
import { ApiClientError } from '@/shared/errors/api-client-error';
import { payErrorMessage } from './store-errors';

const t = (key: string) => key;
const failure = (
  status: number,
  code: string,
  message = 'A downstream service returned an error.',
) => new ApiClientError({ status, code, message });

describe('payErrorMessage', () => {
  it.each([
    ['yagout', 'errors.yagout'],
    ['nib', 'errors.bank'],
    [undefined, 'errors.bank'],
  ])('names what did not answer (%s)', (method, text) => {
    expect(payErrorMessage(failure(502, 'EXTERNAL_SERVICE_ERROR'), t, method)).toBe(text);
    expect(payErrorMessage(failure(504, 'EXTERNAL_SERVICE_TIMEOUT'), t, method)).toBe(text);
  });

  it('leaves every other refusal as it is', () => {
    const paid = failure(409, 'CONFLICT', 'This order is already paid.');
    expect(payErrorMessage(paid, t, 'yagout')).toBe('This order is already paid.');
    expect(payErrorMessage(failure(503, 'SERVICE_UNAVAILABLE'), t, 'yagout')).toBe(
      'errors.unavailable',
    );
    expect(payErrorMessage(new Error('x'), t, 'yagout')).toBe('errors.generic');
  });
});
