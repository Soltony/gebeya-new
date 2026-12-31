import { describe, expect, it } from 'vitest';
import { notOwedMessage, notOwedPayments } from './payout.js';

describe('payments the merchant is not owed', () => {
  it('are grouped by reason, and none when the payout is in order', () => {
    expect(notOwedPayments([{ orderRef: '#AAAAAA', notOwed: null }])).toEqual([]);
    expect(
      notOwedPayments([
        { orderRef: '#AAAAAA', notOwed: 'PAID_TWICE' },
        { orderRef: '#BBBBBB', notOwed: null },
        { orderRef: '#CCCCCC', notOwed: 'ORDER_CANCELLED' },
        { orderRef: '#DDDDDD', notOwed: 'PAID_TWICE' },
      ]),
    ).toEqual([
      { reason: 'PAID_TWICE', orders: ['#AAAAAA', '#DDDDDD'] },
      { reason: 'ORDER_CANCELLED', orders: ['#CCCCCC'] },
    ]);
  });

  it('say which orders and what to do before the money leaves', () => {
    expect(notOwedMessage([{ reason: 'PAID_TWICE', orders: ['#AAAAAA'] }], 'APPROVED')).toBe(
      'Order #AAAAAA was paid twice. The merchant is not owed this: void the payout and prepare it again.',
    );
  });

  it('say to recover the money once it has left, naming a few orders only', () => {
    const orders = ['#1', '#2', '#3', '#4', '#5', '#6', '#7'];
    expect(notOwedMessage([{ reason: 'ORDER_CANCELLED', orders }], 'PAID')).toBe(
      'Orders #1, #2, #3, #4, #5 and 2 more were cancelled. The merchant was paid for this all the same: recover the money.',
    );
  });
});
