// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  NIB_PAYMENT_OPTION,
  YAGOUT_PAYMENT_OPTION,
  type PaymentOption,
} from '@/shared/gebeya/lib/payment-summary';
import { renderApp } from '@/testing/render';
import type { OrderPayment, StoreOrder } from '../types';
import { chosenPaymentOption, PaymentBar, PaymentPanel } from './payment-panel';

const yagout = YAGOUT_PAYMENT_OPTION;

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
    methods: [NIB_PAYMENT_OPTION, yagout],
    via: null,
    checkoutUrl: null,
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
  it('offers NIB and YagoutPay, and pays with the chosen one', () => {
    const { onChoose, onPay } = renderPanel(payment(), yagout);

    expect(screen.getByRole('radio', { name: 'NIB Bank' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'YagoutPay' }) as HTMLInputElement).checked).toBe(
      true,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'NIB Bank' }));
    expect(onChoose).toHaveBeenCalledWith('nib');

    fireEvent.click(screen.getByRole('button', { name: /with YagoutPay/ }));
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it('shows no picker when only one method is configured', () => {
    renderPanel(payment({ methods: [NIB_PAYMENT_OPTION] }));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: /^Pay / })).toBeTruthy();
  });

  it('does not talk about a phone prompt when YagoutPay is the only method', () => {
    renderPanel(payment({ methods: [yagout] }));
    expect(screen.getByText(/go to YagoutPay’s page/)).toBeTruthy();
    expect(screen.queryByText(/prompt sent to/)).toBeNull();
  });

  it('while the customer may be paying on YagoutPay’s page, links back there and offers no new payment', () => {
    renderPanel(
      payment({
        state: 'AWAITING_PIN',
        canPay: false,
        promptSentAt: new Date().toISOString(),
        via: yagout,
        checkoutUrl: '/pay/yagout/refabc123xyz',
      }),
    );
    expect(screen.getByText('Finish paying on YagoutPay')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Continue to YagoutPay' });
    expect(link.getAttribute('href')).toBe('/pay/yagout/refabc123xyz');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('an attempt without a result can be started again', () => {
    const { onResend } = renderPanel(
      payment({
        state: 'AWAITING_PIN',
        canPay: true,
        promptSentAt: new Date(Date.now() - 1_000_000).toISOString(),
        via: yagout,
        message: "We didn't get a result for your YagoutPay payment.",
      }),
    );
    expect(screen.getByText('Waiting for YagoutPay to confirm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start a new YagoutPay payment' }));
    expect(onResend).toHaveBeenCalledTimes(1);
  });

  it('a fresh attempt without a result has nothing to do yet, and does not say to check the phone', () => {
    renderPanel(
      payment({
        state: 'AWAITING_PIN',
        canPay: false,
        promptSentAt: new Date(Date.now() - 30_000).toISOString(),
        via: yagout,
      }),
    );
    expect(screen.getByText('Waiting for YagoutPay to confirm')).toBeTruthy();
    expect(screen.queryByText('Check your phone')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('an NIB prompt still asks the customer to check their phone', () => {
    renderPanel(
      payment({
        state: 'AWAITING_PIN',
        canPay: false,
        promptSentAt: new Date().toISOString(),
        via: NIB_PAYMENT_OPTION,
      }),
    );
    expect(screen.getByText('Check your phone')).toBeTruthy();
    expect(screen.getByText(/payment prompt sent to 2519\*\*\*\*3344/)).toBeTruthy();
  });

  it('a failed YagoutPay attempt says why and how', () => {
    renderPanel(payment({ via: yagout, message: 'Insufficient balance' }));
    expect(screen.getByText('Last attempt: Insufficient balance (YagoutPay)')).toBeTruthy();
  });

  it('a paid YagoutPay payment shows its reference', () => {
    renderPanel(
      payment({
        state: 'PAID',
        canPay: false,
        via: yagout,
        cbsReference: 'AG_20261029_70404212c3018f132baf',
        paidAt: '2026-10-29T10:05:00Z',
      }),
    );
    expect(screen.getByText(/with YagoutPay/)).toBeTruthy();
    expect(screen.getByText('Payment reference AG_20261029_70404212c3018f132baf')).toBeTruthy();
  });
});

describe('chosenPaymentOption', () => {
  it('prefers the pick, then the method tried last, then the first one', () => {
    const p = payment({ via: yagout });
    expect(chosenPaymentOption(p, 'nib')?.id).toBe('nib');
    expect(chosenPaymentOption(p, null)?.id).toBe('yagout');
    expect(chosenPaymentOption(payment(), null)?.id).toBe('nib');
    expect(chosenPaymentOption(payment({ methods: [] }), null)).toBeNull();
  });
});

describe('PaymentBar (phones)', () => {
  function renderBar(o: StoreOrder) {
    const onPay = vi.fn();
    renderApp(
      <PaymentBar
        order={o}
        busy={false}
        chosen={chosenPaymentOption(o.payment, null)}
        onPay={onPay}
      />,
    );
    return onPay;
  }

  it('has one button per method, and tapping one pays with it', () => {
    const onPay = renderBar(order(payment()));
    expect(screen.getByRole('button', { name: 'NIB Bank' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'YagoutPay' }));
    expect(onPay).toHaveBeenCalledWith('yagout');
  });

  it('with one method, a single Pay button', () => {
    const onPay = renderBar(order(payment({ methods: [NIB_PAYMENT_OPTION] })));
    fireEvent.click(screen.getByRole('button', { name: /^Pay / }));
    expect(onPay).toHaveBeenCalledWith('nib');
  });

  it('is not shown while a payment is under way', () => {
    renderBar(
      order(
        payment({
          state: 'AWAITING_PIN',
          canPay: true,
          promptSentAt: new Date(Date.now() - 1_000_000).toISOString(),
        }),
      ),
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is not shown for an order paid with points', () => {
    renderBar({ ...order(payment()), pointsOnly: true });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
