import { createHmac } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { isYagoutSignature } from './webhook-signature.js';

const SECRET = 'whsec_test';
const NOW = new Date('2026-12-30T12:00:00Z');
const T = String(NOW.getTime() / 1000);
const BODY = '{"id":"evt_1","type":"payment.succeeded","data":{"requestId":"ref1","note":"ሰላም"}}';

/** Signed as the documentation's own sample does. */
const sign = (body = BODY, t = T, secret = SECRET) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex')}`;

const check = (header: string, body = BODY, now = NOW) =>
  isYagoutSignature(body, header, SECRET, now);

describe('isYagoutSignature', () => {
  test('takes YagoutPay’s signature, in either letter case', () => {
    expect(check(sign())).toBe(true);
    expect(check(sign().replace(/v1=.*/, (v1) => `v1=${v1.slice(3).toUpperCase()}`))).toBe(true);
  });

  test('a changed body, time or secret is refused', () => {
    expect(check(sign(), `${BODY} `)).toBe(false);
    expect(check(sign(), JSON.stringify(JSON.parse(BODY), null, 1))).toBe(false);
    expect(check(sign().replace(T, String(Number(T) + 1)))).toBe(false);
    expect(check(sign(BODY, T, 'whsec_other'))).toBe(false);
  });

  test('a delivery more than five minutes off is refused, so an old one cannot be sent again', () => {
    const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
    expect(check(sign(), BODY, minutes(4.9))).toBe(true);
    expect(check(sign(), BODY, minutes(5.1))).toBe(false);
    expect(check(sign(), BODY, minutes(-5.1))).toBe(false);
  });

  test.each(['', 't=1', 'v1=abc', `t=${T},v1=abc`, `t=now,v1=${'a'.repeat(64)}`])(
    '"%s" is no signature',
    (header) => expect(check(header)).toBe(false),
  );
});
