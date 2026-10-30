/* Moved from gebeya/src/lib/telegram/payment-summary.test.ts. */
import { describe, expect, test } from 'vitest';
import {
  isCheckoutInFlight,
  NIB_PAYMENT_OPTION,
  summarizeTelegramPayment,
  YAGOUT_PAYMENT_OPTION,
  type PaymentAttemptForSummary,
  type PaymentOption,
} from './payment-summary.js';

const now = new Date('2026-10-21T10:00:00Z');
const order = { status: 'ON_DELIVERY', totalAmount: 250, borrowerId: '251911223344' };

function attempt(
  status: string,
  secondsAgo: number,
  extra: Partial<PaymentAttemptForSummary> = {},
): PaymentAttemptForSummary {
  return {
    status,
    statusDesc: null,
    amount: 250,
    createdAt: new Date(now.getTime() - secondsAgo * 1000),
    completedAt: null,
    ft: null,
    ...extra,
  };
}

const summarize = (
  attempts: PaymentAttemptForSummary[],
  o = order,
  enabled = true,
  merchantCanReceive = true,
  methods: PaymentOption[] = enabled ? [NIB_PAYMENT_OPTION] : [],
) => summarizeTelegramPayment(o, attempts, { methods, merchantCanReceive, now });

function yagoutAttempt(
  status: string,
  secondsAgo: number,
  extra: Partial<PaymentAttemptForSummary> = {},
): PaymentAttemptForSummary {
  return attempt(status, secondsAgo, {
    method: 'YAGOUT_CHECKOUT',
    transactionId: 'refabc123xyz',
    ...extra,
  });
}

describe('summarizeTelegramPayment', () => {
  test('an order on delivery with no attempts can be paid', () => {
    expect(summarize([])).toMatchObject({
      state: 'UNPAID',
      canPay: true,
      amount: 250,
      phone: '2519****3344',
      message: null,
    });
  });

  test('paying waits for the merchant and stops once the order is closed', () => {
    for (const status of ['PENDING_MERCHANT_CONFIRMATION', 'DELIVERED', 'CANCELLED']) {
      expect(summarize([], { ...order, status }).canPay).toBe(false);
    }
  });

  test('nothing can be paid when push payments are not configured', () => {
    expect(summarize([], order, false)).toMatchObject({ enabled: false, canPay: false });
  });

  test('a merchant without an NIB account cannot be paid, not even by resending', () => {
    expect(summarize([], order, true, false)).toMatchObject({
      merchantCanReceive: false,
      canPay: false,
    });
    expect(summarize([attempt('AWAITING_PIN', 120)], order, true, false).canPay).toBe(false);
  });

  test('a fresh prompt cannot be resent yet; an old one can', () => {
    expect(summarize([attempt('AWAITING_PIN', 20)])).toMatchObject({
      state: 'AWAITING_PIN',
      canPay: false,
      promptSentAt: '2026-10-21T09:59:40.000Z',
    });
    expect(summarize([attempt('AWAITING_PIN', 61)])).toMatchObject({
      state: 'AWAITING_PIN',
      canPay: true,
    });
  });

  test('an unanswered transfer request says so', () => {
    expect(summarize([attempt('PENDING', 5)]).message).toMatch(/couldn't confirm/);
  });

  test('the last failure is shown and the customer can try again', () => {
    expect(
      summarize([attempt('FAILED', 30, { statusDesc: 'Insufficient balance' })]),
    ).toMatchObject({
      state: 'UNPAID',
      canPay: true,
      message: 'Insufficient balance',
    });
  });

  test('any completed attempt means paid, even behind a newer one', () => {
    const paid = attempt('COMPLETED', 300, {
      completedAt: new Date(now.getTime() - 290_000),
      ft: { cbsReference: 'FT25290AAAAA' },
    });
    expect(summarize([attempt('FAILED', 30), paid])).toMatchObject({
      state: 'PAID',
      canPay: false,
      cbsReference: 'FT25290AAAAA',
      paidAt: '2026-10-21T09:55:10.000Z',
    });
  });

  test('an unanswered prompt behind a newer failed one still means "maybe paid"', () => {
    // refi98b4jjl5 was approved but never confirmed; the resend after it was rejected by the bank.
    const summary = summarize([
      attempt('FAILED', 30, { statusDesc: 'schema error' }),
      attempt('AWAITING_PIN', 1800),
    ]);
    expect(summary).toMatchObject({
      state: 'AWAITING_PIN',
      canPay: true,
      promptSentAt: '2026-10-21T09:30:00.000Z',
    });
  });

  test('a payment under review blocks paying again', () => {
    expect(summarize([attempt('FAILED', 10), attempt('PROCESSING', 120)])).toMatchObject({
      state: 'PROCESSING',
      canPay: false,
    });
  });
});

describe('summarizeTelegramPayment with YagoutPay', () => {
  const both = [NIB_PAYMENT_OPTION, YAGOUT_PAYMENT_OPTION];
  const url = '/pay/yagout/refabc123xyz';

  test('lists the configured methods, NIB first; YagoutPay alone still enables paying', () => {
    expect(summarize([], order, true, true, both)).toMatchObject({
      enabled: true,
      canPay: true,
      methods: [
        { id: 'nib', kind: 'NIB_PUSH', label: 'NIB Bank' },
        { id: 'yagout', kind: 'YAGOUT_CHECKOUT', label: 'YagoutPay' },
      ],
      via: null,
      checkoutUrl: null,
    });
    expect(summarize([], order, true, true, [YAGOUT_PAYMENT_OPTION])).toMatchObject({
      enabled: true,
      canPay: true,
    });
  });

  test('while the customer may be paying on its page nothing new can start, and the page can be reopened', () => {
    for (const secondsAgo of [5, 90, 899]) {
      expect(
        summarize([yagoutAttempt('AWAITING_PIN', secondsAgo)], order, true, true, both),
      ).toMatchObject({
        state: 'AWAITING_PIN',
        canPay: false,
        message: null,
        via: { id: 'yagout', kind: 'YAGOUT_CHECKOUT' },
        checkoutUrl: url,
      });
    }
  });

  test('past the window the page cannot be reopened; it no longer blocks, and says so', () => {
    const summary = summarize([yagoutAttempt('AWAITING_PIN', 901)], order, true, true, both);
    expect(summary).toMatchObject({ state: 'AWAITING_PIN', canPay: true, checkoutUrl: null });
    expect(summary.message).toMatch(/didn't get a result for your YagoutPay payment/);
  });

  test('an order no longer on delivery has no page to go back to', () => {
    const delivered = { ...order, status: 'DELIVERED' };
    expect(
      summarize([yagoutAttempt('AWAITING_PIN', 60)], delivered, true, true, both),
    ).toMatchObject({ checkoutUrl: null, canPay: false });
  });

  test('an attempt without a result may be retried after the resend wait', () => {
    expect(summarize([yagoutAttempt('PENDING', 30)], order, true, true, both).canPay).toBe(false);
    const later = summarize([yagoutAttempt('PENDING', 61)], order, true, true, both);
    expect(later).toMatchObject({ state: 'AWAITING_PIN', canPay: true, checkoutUrl: null });
    expect(later.message).toMatch(/If money left your account, don't pay again/);
  });

  test('a declined payment shows why and how it was paid', () => {
    expect(
      summarize(
        [yagoutAttempt('FAILED', 30, { statusDesc: 'Insufficient balance' })],
        order,
        true,
        true,
        both,
      ),
    ).toMatchObject({
      state: 'UNPAID',
      canPay: true,
      message: 'Insufficient balance',
      via: { id: 'yagout' },
      checkoutUrl: null,
    });
  });

  test('a paid one shows its YagoutPay reference', () => {
    const paid = yagoutAttempt('COMPLETED', 60, {
      completedAt: new Date(now.getTime() - 50_000),
      ft: { cbsReference: 'AG_20251021_abc123' },
    });
    expect(summarize([paid], order, true, true, both)).toMatchObject({
      state: 'PAID',
      cbsReference: 'AG_20251021_abc123',
      via: { id: 'yagout', kind: 'YAGOUT_CHECKOUT' },
      checkoutUrl: null,
    });
  });

  test('isCheckoutInFlight only holds for waiting checkouts younger than the window', () => {
    const at = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000);
    const checkout = { method: 'YAGOUT_CHECKOUT', status: 'AWAITING_PIN' };
    expect(isCheckoutInFlight({ ...checkout, createdAt: at(899) }, now)).toBe(true);
    expect(isCheckoutInFlight({ ...checkout, createdAt: at(901) }, now)).toBe(false);
    expect(isCheckoutInFlight({ ...checkout, status: 'PENDING', createdAt: at(5) }, now)).toBe(
      false,
    );
    expect(
      isCheckoutInFlight({ method: 'USSD_PUSH', status: 'AWAITING_PIN', createdAt: at(5) }, now),
    ).toBe(false);
  });
});
