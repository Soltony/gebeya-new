// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/testing/render';
import { BankPaysNote } from './bank-pays-note';

const etb = (amount: number) => `${amount.toFixed(2)} ETB`;

describe('the bank payment note under an order total', () => {
  it('shows what the bank owes and where it stands, explained on hover', () => {
    renderApp(
      <BankPaysNote
        pays={{ amount: 1, points: 1, state: 'DUE', settlement: null, attention: false }}
        viewer="MERCHANT"
        formatAmount={etb}
      />,
    );
    expect(screen.getByText('Bank owes you 1.00 ETB')).toBeTruthy();
    expect(screen.getByText('Due · paid in the next discount settlement')).toBeTruthy();
    expect(
      screen.getByTitle(/through Discount Settlements, after the order is delivered/),
    ).toBeTruthy();
  });

  it('shows the payment and the settlement to correct', () => {
    renderApp(
      <BankPaysNote
        pays={{
          amount: 1000,
          points: 1000,
          state: 'PAID',
          settlement: {
            reference: 'DS-1',
            status: 'PAID',
            paidOn: '2026-11-06',
            paymentReference: 'FT1',
          },
          attention: true,
        }}
        viewer="STAFF"
        formatAmount={etb}
      />,
    );
    expect(screen.getByText('Bank paid the merchant 1000.00 ETB')).toBeTruthy();
    expect(screen.getByText('Paid on 2026-11-06 · bank ref FT1 · DS-1')).toBeTruthy();
    expect(screen.getByText(/recover this in Discount Settlements/)).toBeTruthy();
  });
});
