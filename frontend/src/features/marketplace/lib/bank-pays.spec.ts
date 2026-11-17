import { describe, expect, it } from 'vitest';
import { translator } from '@/testing/i18n';
import { bankPaysLabel, type BankPays } from './bank-pays';

const t = translator('marketplace.bankPays');

const etb = (amount: number) => `${amount.toFixed(2)} ETB`;

const pays = (over: Partial<BankPays> = {}): BankPays => ({
  amount: 1,
  points: 1,
  state: 'DUE',
  settlement: null,
  attention: false,
  ...over,
});

const inSettlement = (status: string, paid = false) => ({
  reference: 'DS-261106-7F3K9Q',
  status,
  paidOn: paid ? '2026-11-06' : null,
  paymentReference: paid ? 'FT26310ABC' : null,
});

describe('what the Orders screen says the bank pays', () => {
  it.each([
    [
      pays({ state: 'PENDING_DELIVERY' }),
      'neutral',
      'Bank will pay you 1.00 ETB',
      'After the order is delivered',
    ],
    [
      pays({ state: 'DUE' }),
      'waiting',
      'Bank owes you 1.00 ETB',
      'Due · paid in the next discount settlement',
    ],
    [
      pays({ state: 'PENDING_APPROVAL', settlement: inSettlement('PENDING_APPROVAL') }),
      'waiting',
      'Bank owes you 1.00 ETB',
      'In settlement DS-261106-7F3K9Q, awaiting approval',
    ],
    [
      pays({ state: 'APPROVED', settlement: inSettlement('APPROVED') }),
      'approved',
      'Bank owes you 1.00 ETB',
      'Settlement DS-261106-7F3K9Q approved: payment on its way',
    ],
    [
      pays({ state: 'PAID', settlement: inSettlement('PAID', true) }),
      'paid',
      'Bank paid you 1.00 ETB',
      'Paid on 2026-11-06 · bank ref FT26310ABC · DS-261106-7F3K9Q',
    ],
    [
      pays({ state: 'CANCELLED' }),
      'neutral',
      'Nothing owed by the bank',
      'The order was cancelled',
    ],
  ] as const)('%#: %s', (value, tone, title, detail) => {
    expect(bankPaysLabel(value, 'MERCHANT', etb, t)).toMatchObject({
      tone,
      title,
      detail,
      warning: null,
    });
  });

  it('names the merchant to staff', () => {
    expect(bankPaysLabel(pays(), 'STAFF', etb, t).title).toBe('Bank owes the merchant 1.00 ETB');
    expect(bankPaysLabel(pays(), 'STAFF', etb, t).explanation).toContain('pays the merchant');
  });

  it('explains what the amount is made of', () => {
    expect(bankPaysLabel(pays(), 'MERCHANT', etb, t).explanation).toContain(
      'loyalty points and bank discounts',
    );
    expect(bankPaysLabel(pays({ points: 0 }), 'MERCHANT', etb, t).explanation).not.toContain(
      'loyalty',
    );
  });

  it('warns when a settled order is no longer delivered', () => {
    const paid = pays({ state: 'PAID', settlement: inSettlement('PAID', true), attention: true });
    expect(bankPaysLabel(paid, 'MERCHANT', etb, t).warning).toBe(
      'The order is no longer delivered: the bank will take this back.',
    );
    expect(bankPaysLabel(paid, 'STAFF', etb, t).warning).toContain(
      'recover this in Discount Settlements',
    );
    const approved = pays({
      state: 'APPROVED',
      settlement: inSettlement('APPROVED'),
      attention: true,
    });
    expect(bankPaysLabel(approved, 'MERCHANT', etb, t).warning).toContain('this won’t be paid');
  });
});
