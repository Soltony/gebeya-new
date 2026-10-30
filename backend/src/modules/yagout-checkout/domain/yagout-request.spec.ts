import { describe, expect, test } from 'vitest';
import {
  buildHostedRequest,
  formatCheckoutAmount,
  formatCustomerPhone,
  YagoutRequestError,
  type HostedRequestInput,
} from './yagout-request.js';

const input: HostedRequestInput = {
  aggregatorId: 'yagout',
  merchantId: '202507070002',
  orderNo: 'refk3j2h1g8d4',
  amount: '1250.50',
  successUrl: 'https://shop.example.et/api/payments/yagout/return/success',
  failureUrl: 'https://shop.example.et/api/payments/yagout/return/failure',
  emailId: 'payments@example.et',
  mobileNo: '0965680964',
};

describe('buildHostedRequest', () => {
  test('frames the sections exactly as the document’s worked example', () => {
    // The document's example (page 11), with only the values it leaves blank filled in.
    const example = buildHostedRequest({
      aggregatorId: 'yagout',
      merchantId: '202505060003',
      orderNo: '49340',
      amount: '1',
      successUrl: 'http://localhost/Response.php',
      failureUrl: 'http://localhost/Response.php',
      emailId: 'a@b.et',
      mobileNo: '0965680964',
    });
    expect(example).toBe(
      'yagout|202505060003|49340|1|ETH|ETB|SALE|http://localhost/Response.php|http://localhost/Response.php|WEB' +
        '~|||~||||~|a@b.et|0965680964||Y~||||~||||||~||~~||||',
    );
  });

  test('has nine sections of the document’s widths', () => {
    const sections = buildHostedRequest(input)
      .split('~')
      .map((section) => section.split('|').length);
    // txn, pg, card, cust, bill, ship, item, upi, other
    expect(sections).toEqual([10, 4, 5, 5, 5, 7, 3, 1, 5]);
  });

  test('leaves pg_details blank, so the customer chooses on YagoutPay’s page', () => {
    expect(buildHostedRequest(input).split('~')[1]).toBe('|||');
  });

  test('sends the customer’s e-mail and phone, logged in', () => {
    expect(buildHostedRequest(input).split('~')[3]).toBe('|payments@example.et|0965680964||Y');
  });

  test('refuses a value holding a delimiter: the gateway would misread every later field', () => {
    for (const field of ['successUrl', 'emailId', 'mobileNo', 'merchantId'] as const) {
      expect(() => buildHostedRequest({ ...input, [field]: 'a|b' })).toThrow(YagoutRequestError);
      expect(() => buildHostedRequest({ ...input, [field]: 'a~b' })).toThrow(YagoutRequestError);
    }
  });

  test('refuses an order number YagoutPay would reject', () => {
    for (const orderNo of ['', 'has space', 'dash-ed', 'x'.repeat(71)]) {
      expect(() => buildHostedRequest({ ...input, orderNo })).toThrow(YagoutRequestError);
    }
  });

  test('refuses a request with no e-mail or no phone: both are mandatory', () => {
    expect(() => buildHostedRequest({ ...input, emailId: '' })).toThrow(YagoutRequestError);
    expect(() => buildHostedRequest({ ...input, mobileNo: '' })).toThrow(YagoutRequestError);
  });
});

describe('formatCheckoutAmount', () => {
  test('always has two decimals: the hash must cover the very text in the request', () => {
    expect(formatCheckoutAmount(1)).toBe('1.00');
    expect(formatCheckoutAmount(1250.5)).toBe('1250.50');
  });

  test('refuses amounts the request cannot carry', () => {
    for (const amount of [0, -1, Number.NaN, 100_000_000]) {
      expect(() => formatCheckoutAmount(amount)).toThrow(YagoutRequestError);
    }
  });
});

describe('formatCustomerPhone', () => {
  test('gives the local number by default form, as YagoutPay’s page shows it', () => {
    expect(formatCustomerPhone('251965680964', 'local')).toBe('0965680964');
    expect(formatCustomerPhone('0965680964', 'local')).toBe('0965680964');
    expect(formatCustomerPhone('965680964', 'local')).toBe('0965680964');
    expect(formatCustomerPhone('+251 765 680 964', 'local')).toBe('0765680964');
  });

  test('can give the national or international form instead', () => {
    expect(formatCustomerPhone('251965680964', 'national')).toBe('965680964');
    expect(formatCustomerPhone('0965680964', 'international')).toBe('251965680964');
  });

  test('refuses anything that is not an Ethiopian mobile number', () => {
    for (const phone of ['', '12345', '251865680964', '265680964', 'abc']) {
      expect(() => formatCustomerPhone(phone, 'local')).toThrow(YagoutRequestError);
    }
  });
});
