// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  NIB_PAYMENT_OPTION,
  walletPaymentOption,
  type PaymentOption,
} from '@/shared/gebeya/lib/payment-summary';
import { renderApp } from '@/testing/render';
import type { OrderPayment, StoreOrder } from '../types';
import { chosenPaymentOption, PaymentPanel } from './payment-panel';

const telebirr = walletPaymentOption('telebirr');
const mpesa = walletPaymentOption('mpesa');

function payment(overrides: Partial<OrderPayment> = {}): OrderPayment {
  return {
    enabled: true,
    merchantCanReceive: true,
    state: 'UNPAID',
    canPay: true,
    amount: 1250,
    phone: '2519****3344',
    message: null,
    promptSentAt: null,
    cbsReference: null,
    paidAt: null,
    methods: [NIB_PAYMENT_OPTION, telebirr, mpesa],
    via: null,
    ...overrides,
  };
}

function order(p: OrderPayment): StoreOrder {
  return {
    id: 'ckorder000000umu9vf',
    status: 'ON_DELIVERY',
    paymentType: 'DIRECT',
    totalAmount: p.amount,
    currency: 'ETB',
    cancelReason: null,
    cancelledBy: null,
    createdAt: '2026-10-29T10:00:00Z',
    updatedAt: '2026-10-29T10:00:00Z',
    merchant: { id: 'm1', name: 'Hello Beg', contactPersonName: null, contactPersonPhone: null },
    orderItems: [],
    payment: p,
  };
}

function renderPanel(p: OrderPayment, chosen: PaymentOption | null = chosenPaymentOption(p, null)) {
  const onChoose = vi.fn();
  const onPay = vi.fn();
  const onResend = vi.fn();
  renderApp(
    <PaymentPanel
      order={order(p)}
      busy={false}
      chosen={chosen}
      onChoose={onChoose}
      onPay={onPay}
      onResend={onResend}
    />,
  );
  return { onChoose, onPay, onResend };
}

describe('PaymentPanel payment methods', () => {
  it('offers NIB and the YagoutPay wallets, and pays with the chosen one', () => {
    const { onChoose, onPay } = renderPanel(payment(), telebirr);

    expect(screen.getByRole('radio', { name: 'NIB Bank' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'M-PESA' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'telebirr' }) as HTMLInputElement).checked).toBe(
      true,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'M-PESA' }));
    expect(onChoose).toHaveBeenCalledWith('mpesa');

    fireEvent.click(screen.getByRole('button', { name: /with telebirr/ }));
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it('shows no picker when only one method is configured', () => {
    renderPanel(payment({ methods: [NIB_PAYMENT_OPTION] }));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: /^Pay / })).toBeTruthy();
  });

  it('asks the customer to approve in their wallet while the request waits, with no resend', () => {
    renderPanel(
      payment({
        state: 'AWAITING_PIN',
        canPay: false,
        promptSentAt: new Date().toISOString(),
        via: telebirr,
      }),
    );
    expect(screen.getByText(/telebirr payment request sent to 2519\*\*\*\*3344/)).toBeTruthy();
    expect(screen.getByText(/It ends when you approve or decline it/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a wallet request without a result can be sent again', () => {
    const { onResend } = renderPanel(
      payment({
        state: 'AWAITING_PIN',
        canPay: true,
        promptSentAt: new Date(Date.now() - 300_000).toISOString(),
        via: telebirr,
        message: "We didn't get a result for your telebirr payment.",
      }),
    );
    expect(screen.getByText('Waiting for telebirr to confirm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send a new telebirr request' }));
    expect(onResend).toHaveBeenCalledTimes(1);
  });

  it('a paid wallet payment shows its YagoutPay reference', () => {
    renderPanel(
      payment({
        state: 'PAID',
        canPay: false,
        via: telebirr,
        cbsReference: 'AG_20261029_70404212c3018f132baf',
        paidAt: '2026-10-29T10:05:00Z',
      }),
    );
    expect(screen.getByText(/with telebirr/)).toBeTruthy();
    expect(screen.getByText('Payment reference AG_20261029_70404212c3018f132baf')).toBeTruthy();
  });
});

describe('chosenPaymentOption', () => {
  it('prefers the pick, then the method tried last, then the first one', () => {
    const p = payment({ via: mpesa });
    expect(chosenPaymentOption(p, 'telebirr')?.id).toBe('telebirr');
    expect(chosenPaymentOption(p, null)?.id).toBe('mpesa');
    expect(chosenPaymentOption(payment(), null)?.id).toBe('nib');
    expect(chosenPaymentOption(payment({ methods: [] }), null)).toBeNull();
  });
});
