import { describe, expect, test } from 'vitest';
import {
  buildSessionRequest,
  judgeSession,
  localPhone,
  readSession,
  YagoutRequestError,
  type YagoutSession,
} from './yagout-session.js';

const REF = 'refabc123xyz';

const session = (changes: Partial<YagoutSession> = {}): YagoutSession => ({
  sessionId: 'cs_1',
  requestId: REF,
  status: 'completed',
  amount: 250,
  currency: 'ETB',
  paymentMethod: 'TELEBIRR',
  ...changes,
});

const judge = (changes: Partial<YagoutSession> = {}, sandbox = false) =>
  judgeSession(session(changes), { transactionRef: REF, amount: 250, sandbox });

describe('buildSessionRequest', () => {
  const input = {
    transactionRef: REF,
    amount: 250.5,
    description: 'Order #UMU9VF',
    customerPhone: '251911223344',
    returnUrl: `https://shop.example.et/api/payments/yagout/return/${REF}`,
  };

  test('is what YagoutPay documents, with the phone as people write it', () => {
    expect(buildSessionRequest(input)).toEqual({
      requestId: REF,
      amount: 250.5,
      description: 'Order #UMU9VF',
      customerPhone: '0911223344',
      successUrl: input.returnUrl,
      failUrl: input.returnUrl,
      cancelUrl: input.returnUrl,
    });
  });

  test('a number that is no Ethiopian mobile is left out: YagoutPay asks for one', () => {
    expect(buildSessionRequest({ ...input, customerPhone: '447911123456' })).not.toHaveProperty(
      'customerPhone',
    );
  });

  test.each([0, 0.99, -5, Number.NaN, Number.POSITIVE_INFINITY])(
    '%s birr cannot be paid there',
    (amount) => expect(() => buildSessionRequest({ ...input, amount })).toThrow(YagoutRequestError),
  );
});

test.each([
  ['251911223344', '0911223344'],
  ['+251 71 122 3344', '0711223344'],
  ['0911223344', '0911223344'],
  ['911223344', '0911223344'],
  ['251811223344', null],
  ['25191122334', null],
  ['', null],
])('localPhone(%s) is %s', (phone, local) => expect(localPhone(phone)).toBe(local));

describe('readSession', () => {
  test('reads what settling needs, whatever else is there', () => {
    expect(
      readSession({
        sessionId: 'cs_1',
        requestId: REF,
        status: 'Completed',
        amount: '250.00',
        currency: 'etb',
        paymentMethod: 'TELEBIRR',
        livemode: false,
        secondsRemaining: 0,
      }),
    ).toEqual(session());
  });

  test('fields YagoutPay leaves out are null', () => {
    expect(readSession({ status: 'open' })).toEqual({
      sessionId: null,
      requestId: null,
      status: 'open',
      amount: null,
      currency: null,
      paymentMethod: null,
    });
  });

  test.each([null, undefined, 'completed', [], {}, { status: '' }, { status: 1 }])(
    '%j is no session',
    (data) => expect(readSession(data)).toBeNull(),
  );
});

describe('judgeSession', () => {
  test('completed is paid, with YagoutPay’s reference', () => {
    expect(judge()).toEqual({
      outcome: 'SUCCESS',
      transactionRef: REF,
      statusDesc: 'Paid on YagoutPay.',
      cbsReference: 'cs_1',
      payerAccount: null,
      amount: 250,
    });
  });

  test('a sandbox payment says that no money moved', () => {
    expect(judge({}, true)?.statusDesc).toMatch(/sandbox: no money moved/);
  });

  test.each(['open', 'pending', 'something_new'])('%s is no result yet', (status) =>
    expect(judge({ status })).toBeNull(),
  );

  test.each(['failed', 'expired', 'cancelled'])('%s is not paid, without a reference', (status) =>
    expect(judge({ status })).toMatchObject({ outcome: 'FAILED', cbsReference: null }),
  );

  test('what YagoutPay adds on top is its fee: the order is paid', () => {
    expect(judge({ amount: 252.5 })).toMatchObject({ outcome: 'SUCCESS', amount: 250 });
  });

  test('less than the order, or another currency, goes to an operator', () => {
    expect(judge({ amount: 249.99 })).toMatchObject({
      outcome: 'PROCESSING',
      statusDesc: 'YagoutPay reported 249.99 paid; 250 was requested.',
      cbsReference: 'cs_1',
    });
    expect(judge({ currency: 'USD' })).toMatchObject({ outcome: 'PROCESSING' });
  });

  test('an answer without the amount is believed: it is the session we opened', () => {
    expect(judge({ amount: null, currency: null })).toMatchObject({ outcome: 'SUCCESS' });
  });
});
