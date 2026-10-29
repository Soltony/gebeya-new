import { describe, expect, test } from 'vitest';
import {
  buildWalletPushRequest,
  formatWalletPhone,
  YagoutRequestError,
  type WalletPushRequestInput,
} from './yagout-request.js';

const input: WalletPushRequestInput = {
  aggregatorId: 'yagout',
  merchantId: '202505060003',
  orderNo: 'refk3j2h1g8d4',
  amount: 1250.5,
  pgId: '67ee846571e740418d688c3f',
  paymode: 'WA',
  schemeId: '7',
  wallet: 'telebirr',
  mobileNumber: '965680964',
  emailId: '',
  notes: ['Order #UMU9VF', "Abebe's Shop & Co", 'TELEGRAM'],
};

describe('buildWalletPushRequest', () => {
  test('has the document’s sections and field names, key for key and in order', () => {
    const request = buildWalletPushRequest(input);
    // The plain request example on pages 18-19 of the integration document.
    expect(Object.keys(request)).toEqual([
      'card_details',
      'other_details',
      'ship_details',
      'txn_details',
      'item_details',
      'cust_details',
      'pg_details',
      'bill_details',
    ]);
    expect(Object.keys(request.card_details)).toEqual([
      'cardNumber',
      'expiryMonth',
      'expiryYear',
      'cvv',
      'cardName',
    ]);
    expect(Object.keys(request.other_details)).toEqual([
      'udf1',
      'udf2',
      'udf3',
      'udf4',
      'udf5',
      'udf6',
      'udf7',
    ]);
    expect(Object.keys(request.ship_details)).toEqual([
      'shipAddress',
      'shipCity',
      'shipState',
      'shipCountry',
      'shipZip',
      'shipDays',
      'addressCount',
    ]);
    expect(Object.keys(request.item_details)).toEqual(['itemCount', 'itemValue', 'itemCategory']);
    expect(Object.keys(request.bill_details)).toEqual([
      'billAddress',
      'billCity',
      'billState',
      'billCountry',
      'billZip',
    ]);
  });

  test('fills the transaction, customer and wallet sections as the example does', () => {
    const request = buildWalletPushRequest(input);
    // "sucessUrl" is the document's own spelling.
    expect(request.txn_details).toEqual({
      agId: 'yagout',
      meId: '202505060003',
      orderNo: 'refk3j2h1g8d4',
      amount: '1250.50',
      country: 'ETH',
      currency: 'ETB',
      transactionType: 'SALE',
      sucessUrl: '',
      failureUrl: '',
      channel: 'API',
    });
    expect(request.cust_details).toEqual({
      customerName: '',
      emailId: '',
      mobileNumber: '965680964',
      uniqueId: '',
      isLoggedIn: 'Y',
    });
    expect(request.pg_details).toEqual({
      pg_Id: '67ee846571e740418d688c3f',
      paymode: 'WA',
      scheme_Id: '7',
      wallet_type: 'telebirr',
    });
    expect(Object.values(request.card_details).every((v) => v === '')).toBe(true);
  });

  test('keeps only the characters the document allows in udf fields', () => {
    const { other_details } = buildWalletPushRequest(input);
    expect(other_details).toMatchObject({
      udf1: 'Order #UMU9VF',
      udf2: 'Abebe s Shop Co',
      udf3: 'TELEGRAM',
      udf4: '',
    });
    const long = buildWalletPushRequest({ ...input, notes: ['x'.repeat(150)] });
    expect(long.other_details.udf1).toHaveLength(100);
  });

  test('refuses an order number YagoutPay would reject, and amounts it cannot carry', () => {
    expect(() => buildWalletPushRequest({ ...input, orderNo: 'ref-123' })).toThrow(
      YagoutRequestError,
    );
    expect(() => buildWalletPushRequest({ ...input, amount: 0 })).toThrow(YagoutRequestError);
    expect(() => buildWalletPushRequest({ ...input, amount: 100_000_000 })).toThrow(
      YagoutRequestError,
    );
    expect(buildWalletPushRequest({ ...input, amount: 1 }).txn_details.amount).toBe('1.00');
  });
});

describe('formatWalletPhone', () => {
  test('gives the 9-digit national number by default, as the document’s example', () => {
    expect(formatWalletPhone('251965680964', 'national')).toBe('965680964');
    expect(formatWalletPhone('0965680964', 'national')).toBe('965680964');
    expect(formatWalletPhone('+251 96 568 0964', 'national')).toBe('965680964');
  });

  test('can give the local or international form instead', () => {
    expect(formatWalletPhone('251965680964', 'local')).toBe('0965680964');
    expect(formatWalletPhone('251712345678', 'international')).toBe('251712345678');
  });

  test('refuses anything that is not an Ethiopian mobile number', () => {
    for (const phone of ['251111234567', '12345', '2519656809641']) {
      expect(() => formatWalletPhone(phone, 'national')).toThrow(YagoutRequestError);
    }
  });
});
