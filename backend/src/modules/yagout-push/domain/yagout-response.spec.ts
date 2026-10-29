import { describe, expect, test } from 'vitest';
import { judgeWalletPushAnswer, readTxnResponse } from './yagout-response.js';

/** The decrypted response printed on page 22 of the integration document. */
const DOC_RESPONSE = {
  txn_response: {
    ag_id: 'yagout',
    me_id: '202505060003',
    order_no: '00012100',
    amount: '1.00',
    country: 'ETH',
    currency: 'ETB',
    txn_date: '2025-05-09',
    txn_time: '07:42:51',
    ag_ref: '2058701746715046364',
    pg_ref: 'AG_20250509_70404212c3018f132baf',
    status: 'Successful',
    res_code: '0',
    res_message: 'Successful',
  },
  pg_details: {
    pg_id: '67ee846571e740418d688c3f',
    pg_name: 'YAGOUTPAY_MIDDLEWARE',
    paymode: 'WA',
  },
  fraud_details: {},
  other_details: { udf_1: '', udf_2: '', udf_3: '', udf_4: '', udf_5: '' },
};

const expected = { orderNo: '00012100', merchantId: '202505060003' };

/** An envelope as the API sends it; `open` stands in for decrypting `response`. */
function answer(decrypted: unknown, httpStatus = 200) {
  return {
    answer: {
      httpStatus,
      body: {
        merchantId: '202505060003',
        status: 'Success',
        statusMessage: 'No Error',
        response: 'ENCRYPTED',
      },
    },
    open: (encrypted: string) => {
      expect(encrypted).toBe('ENCRYPTED');
      return decrypted;
    },
  };
}

function withTxn(changes: Record<string, string>) {
  return { ...DOC_RESPONSE, txn_response: { ...DOC_RESPONSE.txn_response, ...changes } };
}

function judge(decrypted: unknown, httpStatus = 200) {
  const a = answer(decrypted, httpStatus);
  return judgeWalletPushAnswer(a.answer, a.open, expected);
}

describe('judgeWalletPushAnswer', () => {
  test('the document’s successful response settles the payment with its gateway reference', () => {
    const verdict = judge(DOC_RESPONSE);
    expect(verdict.result).toEqual({
      outcome: 'SUCCESS',
      transactionRef: '00012100',
      statusDesc: 'Successful',
      cbsReference: 'AG_20250509_70404212c3018f132baf',
      payerAccount: null,
      amount: 1,
    });
    expect(verdict.txn?.agRef).toBe('2058701746715046364');
    expect(verdict.decrypted).toBe(DOC_RESPONSE);
  });

  test('without a gateway reference the aggregator reference is recorded', () => {
    expect(judge(withTxn({ pg_ref: '' })).result?.cbsReference).toBe('2058701746715046364');
  });

  test('an explicit failure fails the payment with the gateway’s reason', () => {
    const verdict = judge(
      withTxn({ status: 'Failed', res_code: '1', res_message: 'Insufficient balance' }),
    );
    expect(verdict.result).toMatchObject({
      outcome: 'FAILED',
      statusDesc: 'Insufficient balance',
      // A reference on a failure is not money moving.
      cbsReference: null,
    });
  });

  test('"Successful" with a non-zero code, or a pending status, settles nothing', () => {
    for (const changes of [
      { status: 'Successful', res_code: '1' },
      { status: 'Successful', res_code: '' },
      { status: 'Pending', res_code: '' },
      { status: 'Initiated', res_code: '100' },
      { status: 'Something new', res_code: '0' },
    ]) {
      const verdict = judge(withTxn(changes));
      expect(verdict.result).toBeNull();
      expect(verdict.reason).toMatch(/not a final result/);
    }
  });

  test('an answer about another order or merchant settles nothing', () => {
    expect(judge(withTxn({ order_no: 'refOTHER' })).result).toBeNull();
    expect(judge(withTxn({ me_id: '999' })).result).toBeNull();
  });

  test('an answer that cannot be decrypted or holds no transaction settles nothing', () => {
    const undecryptable = judgeWalletPushAnswer(
      answer(null).answer,
      () => {
        throw new Error('bad decrypt');
      },
      expected,
    );
    expect(undecryptable).toMatchObject({
      result: null,
      reason: expect.stringMatching(/decrypted/),
    });
    expect(judge({ pg_details: {} }).result).toBeNull();
  });

  test('a server fault settles nothing: the wallet may have been asked', () => {
    const verdict = judgeWalletPushAnswer(
      { httpStatus: 502, body: '<html>Bad gateway</html>' },
      () => null,
      expected,
    );
    expect(verdict.result).toBeNull();
    expect(verdict.reason).toMatch(/HTTP 502/);
  });

  test('a refused request (no transaction in the answer) fails: no wallet was asked', () => {
    for (const [httpStatus, body] of [
      [200, { merchantId: '202505060003', status: 'Failure', statusMessage: 'Invalid merchant' }],
      [400, { status: 'Failure', statusMessage: 'Decryption failed' }],
      [403, 'Forbidden'],
    ] as const) {
      const verdict = judgeWalletPushAnswer({ httpStatus, body }, () => null, expected);
      expect(verdict.result?.outcome).toBe('FAILED');
      expect(verdict.result?.statusDesc).toMatch(/^YagoutPay refused the request: /);
    }
  });

  test('an accepted request without a result settles nothing', () => {
    const verdict = judgeWalletPushAnswer(
      { httpStatus: 200, body: { status: 'Success', statusMessage: 'No Error' } },
      () => null,
      expected,
    );
    expect(verdict.result).toBeNull();
  });

  test('an answer we cannot recognise settles nothing (it may have been processed)', () => {
    for (const body of ['<html>Checkout</html>', null, {}]) {
      const verdict = judgeWalletPushAnswer({ httpStatus: 200, body }, () => null, expected);
      expect(verdict.result).toBeNull();
      expect(verdict.reason).toMatch(/answered without a result/);
    }
  });

  test('a failure envelope carrying an encrypted error, but no transaction, fails', () => {
    const verdict = judgeWalletPushAnswer(
      {
        httpStatus: 200,
        body: { status: 'Failure', statusMessage: 'Wallet not enabled', response: 'ENCRYPTED' },
      },
      () => ({ error: 'Wallet not enabled for merchant' }),
      expected,
    );
    expect(verdict.result).toMatchObject({
      outcome: 'FAILED',
      statusDesc: 'YagoutPay refused the request: Wallet not enabled',
    });
  });
});

describe('readTxnResponse', () => {
  test('reads camelCase keys and the hosted flow’s positional form too', () => {
    expect(
      readTxnResponse({ txnResponse: { orderNo: 'r1', status: 'Successful', resCode: '0' } }),
    ).toMatchObject({ orderNo: 'r1', status: 'Successful', resCode: '0' });
    expect(
      readTxnResponse({
        txn_response:
          'yagout|202505060003|56212|1.00|ETH|ETB|2025-04-30|09:56:23|2058501746006825776|AG_20250430_70701b7a0bffdb44a880|Successful|0|Successful',
      }),
    ).toMatchObject({
      orderNo: '56212',
      pgRef: 'AG_20250430_70701b7a0bffdb44a880',
      status: 'Successful',
      resCode: '0',
    });
  });

  test('is null when there is no transaction result', () => {
    expect(readTxnResponse(null)).toBeNull();
    expect(readTxnResponse('not json')).toBeNull();
    expect(readTxnResponse({ txn_response: {} })).toBeNull();
  });
});
