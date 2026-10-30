import { describe, expect, test } from 'vitest';
import { judgeReturn, parseTxnResponse, type YagoutTxnResponse } from './yagout-return.js';

/** The document's decrypted response (page 12). */
const DOC_RESPONSE =
  'yagout|202505060003|56212|1.00|ETH|ETB|2025-04-30|09:56:23|2058501746006825776|AG_20250430_70701b7a0bffdb44a880|Successful|0|Successful';

const txn = (overrides: Partial<YagoutTxnResponse> = {}): YagoutTxnResponse => ({
  ...parseTxnResponse(DOC_RESPONSE)!,
  ...overrides,
});

describe('parseTxnResponse', () => {
  test('reads the document’s response by position', () => {
    expect(parseTxnResponse(DOC_RESPONSE)).toEqual({
      agId: 'yagout',
      meId: '202505060003',
      orderNo: '56212',
      amount: '1.00',
      country: 'ETH',
      currency: 'ETB',
      txnDate: '2025-04-30',
      txnTime: '09:56:23',
      agRef: '2058501746006825776',
      pgRef: 'AG_20250430_70701b7a0bffdb44a880',
      status: 'Successful',
      resCode: '0',
      resMessage: 'Successful',
      extra: [],
    });
  });

  test('keeps what real returns add after the message out of the message', () => {
    expect(parseTxnResponse(`${DOC_RESPONSE}|2.01`)).toMatchObject({
      resMessage: 'Successful',
      extra: ['2.01'],
    });
  });

  test('is null for anything shorter than a result', () => {
    expect(parseTxnResponse('')).toBeNull();
    expect(parseTxnResponse('yagout|202505060003|56212')).toBeNull();
    expect(parseTxnResponse('{"status":"Successful"}')).toBeNull();
  });
});

describe('judgeReturn', () => {
  test('the document’s successful response settles the payment with its gateway reference', () => {
    expect(judgeReturn(txn(), 1)).toEqual({
      result: {
        outcome: 'SUCCESS',
        transactionRef: '56212',
        statusDesc: 'Successful',
        cbsReference: 'AG_20250430_70701b7a0bffdb44a880',
        payerAccount: null,
        amount: 1,
      },
      reason: 'YagoutPay reported Successful, code 0.',
      fee: 0,
    });
  });

  test('more than the order is YagoutPay’s fee: still paid, for the order amount', () => {
    const { result, fee } = judgeReturn(txn({ amount: '1.01' }), 1);
    expect(result).toMatchObject({ outcome: 'SUCCESS', amount: 1 });
    expect(fee).toBe(0.01);
    expect(judgeReturn(txn({ amount: '252.50' }), 250)).toMatchObject({
      result: { outcome: 'SUCCESS', amount: 250 },
      fee: 2.5,
    });
  });

  test('money is compared in cents, so binary fractions cannot pass or fail an amount', () => {
    // 0.1 + 0.2 is 0.30000000000000004 in binary, and a tenth more than a cent off nothing.
    expect(judgeReturn(txn({ amount: '0.30' }), 0.1 + 0.2)).toMatchObject({
      result: { outcome: 'SUCCESS' },
      fee: 0,
    });
    expect(judgeReturn(txn({ amount: '1.09' }), 1.1).result?.outcome).toBe('PROCESSING');
  });

  test('less than the order goes to an operator, with the reference kept', () => {
    const { result, reason } = judgeReturn(txn({ amount: '0.50' }), 1);
    expect(result).toMatchObject({
      outcome: 'PROCESSING',
      amount: 0.5,
      cbsReference: 'AG_20250430_70701b7a0bffdb44a880',
    });
    expect(reason).toBe('YagoutPay reported 0.50 paid; 1 was requested.');
  });

  test('an explicit failure fails the payment with the gateway’s reason', () => {
    const { result } = judgeReturn(
      txn({ status: 'Failed', resCode: '1', resMessage: 'Insufficient balance' }),
      1,
    );
    expect(result).toMatchObject({
      outcome: 'FAILED',
      statusDesc: 'Insufficient balance',
      cbsReference: null,
    });
  });

  test('a failure needs no well-formed references: YagoutPay may have none to give', () => {
    const { result } = judgeReturn(
      txn({ status: 'Cancelled', resCode: '', resMessage: '', agRef: '', pgRef: '' }),
      1,
    );
    expect(result).toMatchObject({ outcome: 'FAILED', statusDesc: 'Cancelled' });
  });

  test('"Successful" with a non-zero code, or a pending status, settles nothing', () => {
    for (const not of [
      txn({ resCode: '5' }),
      txn({ status: 'Pending', resCode: '', resMessage: '' }),
      txn({ status: '', resCode: '' }),
    ]) {
      const { result, reason } = judgeReturn(not, 1);
      expect(result).toBeNull();
      expect(reason).toMatch(/not a final result/);
    }
  });

  test.each([
    ['amount', { amount: '1.0x' }],
    ['country', { country: 'USA' }],
    ['currency', { currency: 'USD' }],
    ['date', { txnDate: '30 April' }],
    ['time', { txnTime: 'morning' }],
    ['aggregator reference', { agRef: '���garbled' }],
    ['gateway reference', { pgRef: 'AG_20250430_��' }],
    ['missing gateway reference', { pgRef: '' }],
  ])('a success with a malformed %s goes to an operator, not to the order', (_, bad) => {
    const { result } = judgeReturn(txn(bad), 1);
    expect(result).toMatchObject({ outcome: 'PROCESSING', cbsReference: null });
  });
});
