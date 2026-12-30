import { describe, expect, test } from 'vitest';
import { checkoutPath, checkoutResultPath, isYagoutUrl, yagoutMethodLabel } from './checkout.js';

describe('isYagoutUrl', () => {
  test.each([
    'https://portal.yagoutpay.com/api/v1',
    'https://portal.yagoutpay.com/checkout/cs_1?t=abc',
    'https://yagoutpay.com/',
    'https://PORTAL.YagoutPay.com/checkout/cs_1',
  ])('%s is YagoutPay’s', (url) => expect(isYagoutUrl(url)).toBe(true));

  test.each([
    'http://portal.yagoutpay.com/checkout/cs_1',
    'https://yagoutpay.com.evil.example/checkout',
    'https://evilyagoutpay.com/checkout',
    'https://portal.yagoutpay.com@evil.example/checkout',
    'https://user@portal.yagoutpay.com/checkout',
    'javascript:alert(1)//yagoutpay.com',
    '/checkout/cs_1',
    '',
  ])('%s is not', (url) => expect(isYagoutUrl(url)).toBe(false));
});

describe('yagoutMethodLabel', () => {
  test.each([
    [null, 'YagoutPay'],
    ['TELEBIRR', 'telebirr (YagoutPay)'],
    ['CBE-MB', 'CBE Mobile Banking (YagoutPay)'],
    ['M-PESA', 'M-PESA (YagoutPay)'],
    // Recorded when the wallet was still chosen on our page.
    ['cbebirr', 'CBE Birr (YagoutPay)'],
    // One we have no name for yet.
    ['AWASH-WALLET', 'AWASH-WALLET (YagoutPay)'],
  ])('%s reads as %s', (code, label) => expect(yagoutMethodLabel(code)).toBe(label));
});

test('our own addresses carry the reference and nothing else', () => {
  expect(checkoutPath('refabc123xyz')).toBe('/pay/yagout/refabc123xyz');
  expect(checkoutResultPath('refabc123xyz')).toBe('/pay/yagout/result?ref=refabc123xyz');
  expect(checkoutResultPath()).toBe('/pay/yagout/result');
});
