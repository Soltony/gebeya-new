// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NIB_PAYMENT_OPTION,
  YAGOUT_PAYMENT_OPTION,
  type TelegramOrderPayment,
} from '@/shared/gebeya/lib/payment-summary';
import { renderApp } from '@/testing/render';

const telegram = vi.hoisted(() => ({
  api: vi.fn(),
  alert: vi.fn(() => Promise.resolve()),
  confirm: vi.fn(() => Promise.resolve(true)),
  haptic: vi.fn(),
  webApp: { openLink: vi.fn() } as { openLink: (url: string) => void } | null,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock('@/features/telegram/components/telegram-provider', () => ({
  useTelegram: () => telegram,
}));
vi.mock('@/features/telegram/components/use-telegram-buttons', () => ({
  useBackButton: () => false,
  useMainButton: () => false,
}));

const { OrderScreen } = await import('./order-screen');

const CHECKOUT_URL = '/pay/yagout/refabc123xyz';

function payment(overrides: Partial<TelegramOrderPayment> = {}): TelegramOrderPayment {
  return {
    enabled: true,
    merchantCanReceive: true,
    state: 'UNPAID',
    canPay: true,
    amount: 250,
    phone: '2519****3344',
    message: null,
    promptSentAt: null,
    cbsReference: null,
    paidAt: null,
    methods: [NIB_PAYMENT_OPTION, YAGOUT_PAYMENT_OPTION],
    via: null,
    checkoutUrl: null,
    ...overrides,
  };
}

function order(p: TelegramOrderPayment) {
  return {
    id: 'ckorder000000umu9vf',
    status: 'ON_DELIVERY',
    createdAt: '2026-10-30T10:00:00Z',
    cancelReason: null,
    cancelledBy: null,
    totalAmount: p.amount,
    merchant: { id: 'm1', name: 'Hello Beg', contactPersonName: null, contactPersonPhone: null },
    orderItems: [],
    payment: p,
  };
}

/** The screen on an order whose payment is `p`; `afterPay` is what paying leads to. */
async function renderScreen(p: TelegramOrderPayment, afterPay?: TelegramOrderPayment) {
  telegram.api.mockImplementation((_path: string, init?: RequestInit) =>
    Promise.resolve({ order: order(init?.method === 'POST' && afterPay ? afterPay : p) }),
  );
  renderApp(<OrderScreen orderId="ckorder000000umu9vf" justPlaced={false} />);
  await screen.findByText('Hello Beg');
}

const open = payment({
  state: 'AWAITING_PIN',
  canPay: false,
  promptSentAt: new Date().toISOString(),
  via: YAGOUT_PAYMENT_OPTION,
  checkoutUrl: CHECKOUT_URL,
});

const absoluteCheckoutUrl = () => new URL(CHECKOUT_URL, window.location.origin).href;

beforeEach(() => {
  vi.clearAllMocks();
  telegram.webApp = { openLink: vi.fn() };
  telegram.confirm.mockResolvedValue(true);
});

describe('OrderScreen paying with YagoutPay', () => {
  it('asks first, then opens YagoutPay’s page in a browser outside Telegram', async () => {
    await renderScreen(payment(), open);

    fireEvent.click(screen.getByRole('radio', { name: 'YagoutPay' }));
    expect(screen.getByText(/you can pay with telebirr, CBE or another option/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /with YagoutPay/ }));

    await waitFor(() => expect(telegram.webApp?.openLink).toHaveBeenCalledTimes(1));
    expect(telegram.confirm).toHaveBeenCalledWith(
      expect.stringContaining('secure page'),
      expect.objectContaining({ okText: 'Continue to YagoutPay' }),
    );
    expect(telegram.api).toHaveBeenCalledWith(
      '/api/tg/orders/ckorder000000umu9vf/pay',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ method: 'yagout' }) }),
    );
    expect(telegram.webApp?.openLink).toHaveBeenCalledWith(absoluteCheckoutUrl());
    expect(await screen.findByText(/Finish paying on YagoutPay/)).toBeTruthy();
  });

  it('starts nothing if the customer says no', async () => {
    telegram.confirm.mockResolvedValue(false);
    await renderScreen(payment(), open);

    fireEvent.click(screen.getByRole('radio', { name: 'YagoutPay' }));
    fireEvent.click(screen.getByRole('button', { name: /with YagoutPay/ }));

    await waitFor(() => expect(telegram.confirm).toHaveBeenCalled());
    expect(telegram.webApp?.openLink).not.toHaveBeenCalled();
  });

  it.each([
    ['YagoutPay', 502, "We couldn't reach YagoutPay. Please try again in a moment."],
    ['NIB Bank', 504, "We couldn't reach NIB Bank. Please try again in a moment."],
    ['YagoutPay', 409, 'This order is already paid.'],
  ])('when %s cannot be started (%i), says why', async (label, status, said) => {
    await renderScreen(payment());
    telegram.api.mockRejectedValueOnce(
      Object.assign(new Error(status === 409 ? said : 'A downstream service returned an error.'), {
        status,
      }),
    );

    fireEvent.click(screen.getByRole('radio', { name: label }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`with ${label}`) }));

    await waitFor(() =>
      expect(telegram.alert).toHaveBeenCalledWith(said, "Couldn't start the payment"),
    );
    expect(telegram.webApp?.openLink).not.toHaveBeenCalled();
  });

  it('an NIB payment opens nothing', async () => {
    const prompted = payment({
      state: 'AWAITING_PIN',
      canPay: false,
      promptSentAt: new Date().toISOString(),
      via: NIB_PAYMENT_OPTION,
    });
    await renderScreen(payment(), prompted);

    fireEvent.click(screen.getByRole('button', { name: /with NIB Bank/ }));

    expect(await screen.findByText(/Check your phone/)).toBeTruthy();
    expect(telegram.webApp?.openLink).not.toHaveBeenCalled();
  });

  it('while the payment is open, a tap reopens YagoutPay’s page, and nothing new can start', async () => {
    await renderScreen(open);

    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to YagoutPay' }));

    expect(telegram.webApp?.openLink).toHaveBeenCalledWith(absoluteCheckoutUrl());
    expect(screen.queryByText(/Check your phone/)).toBeNull();
  });

  it('in a plain browser (local development) it opens a new tab instead', async () => {
    telegram.webApp = null;
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null);
    await renderScreen(open);

    fireEvent.click(screen.getByRole('button', { name: 'Continue to YagoutPay' }));

    expect(opened).toHaveBeenCalledWith(absoluteCheckoutUrl(), '_blank', 'noopener');
    opened.mockRestore();
  });

  it('a payment with no result warns before a new one, and does not say to check the phone', async () => {
    await renderScreen(
      payment({
        state: 'AWAITING_PIN',
        canPay: true,
        promptSentAt: new Date(Date.now() - 1_000_000).toISOString(),
        via: YAGOUT_PAYMENT_OPTION,
        message: "We didn't get a result for your YagoutPay payment.",
      }),
      open,
    );

    expect(screen.getByText('Waiting for YagoutPay to confirm')).toBeTruthy();
    expect(screen.queryByText(/Check your phone/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start a new YagoutPay payment' }));

    await waitFor(() => expect(telegram.webApp?.openLink).toHaveBeenCalled());
    expect(telegram.confirm).toHaveBeenCalledWith(
      expect.stringContaining("If money left your account, don't pay again"),
      expect.objectContaining({ title: 'Start a new YagoutPay payment?' }),
    );
  });

  it('a paid one names YagoutPay and its reference', async () => {
    await renderScreen(
      payment({
        state: 'PAID',
        canPay: false,
        via: YAGOUT_PAYMENT_OPTION,
        cbsReference: 'AG_20261030_70701b7a0bffdb44a880',
        paidAt: '2026-10-30T10:05:00Z',
      }),
    );
    expect(screen.getByText(/with YagoutPay/)).toBeTruthy();
    expect(screen.getByText('Payment reference AG_20261030_70701b7a0bffdb44a880')).toBeTruthy();
  });

  it('with YagoutPay alone there is no picker, and no talk of a phone prompt', async () => {
    await renderScreen(payment({ methods: [YAGOUT_PAYMENT_OPTION] }));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText(/on YagoutPay's page from your mobile wallet/)).toBeTruthy();
    expect(screen.queryByText(/payment prompt to/)).toBeNull();
  });
});

describe('OrderScreen with loyalty points', () => {
  it('lists the lines before the points, so lines less points make the total', async () => {
    const paid = payment({ amount: 200 });
    telegram.api.mockImplementation(() =>
      Promise.resolve({
        order: {
          ...order(paid),
          totalAmount: 200,
          loyaltyPoints: { points: 8000, amount: 800 },
          orderItems: [
            {
              id: 'line1',
              quantity: 1,
              unitPrice: 1000,
              // After every discount: 1,000 − 800 ETB of points.
              lineTotal: 200,
              item: { id: 'kettle', name: 'Kettle' },
              variant: null,
              optionSelections: [],
              discounts: [{ type: 'LOYALTY_POINTS', amount: 800 }],
            },
          ],
        },
      }),
    );
    renderApp(<OrderScreen orderId="ckorder000000umu9vf" justPlaced={false} />);
    await screen.findByText('Kettle');

    expect(screen.getByText('1,000.00 ETB')).toBeTruthy();
    expect(screen.getByText('−800.00 ETB')).toBeTruthy();
    expect(screen.getAllByText('200.00 ETB').length).toBeGreaterThan(0);
  });
});
