/* Moved from gebeya/src/lib/telegram/payment-summary.test.ts. */
import { describe, expect, test } from 'vitest';
import {
  isWalletRequestInFlight,
  NIB_PAYMENT_OPTION,
  summarizeTelegramPayment,
  walletPaymentOption,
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

const telebirr = walletPaymentOption('telebirr');

const summarize = (
  attempts: PaymentAttemptForSummary[],
  o = order,
  enabled = true,
  merchantCanReceive = true,
  methods: PaymentOption[] = enabled ? [NIB_PAYMENT_OPTION] : [],
) => summarizeTelegramPayment(o, attempts, { methods, merchantCanReceive, now });

function walletAttempt(
  status: string,
  secondsAgo: number,
  extra: Partial<PaymentAttemptForSummary> = {},
): PaymentAttemptForSummary {
  return attempt(status, secondsAgo, { method: 'YAGOUT_PUSH', walletType: 'telebirr', ...extra });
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

describe('summarizeTelegramPayment with YagoutPay wallets', () => {
  const both = [NIB_PAYMENT_OPTION, telebirr];

  test('lists the configured methods, NIB first; wallets alone still enable paying', () => {
    expect(summarize([], order, true, true, both)).toMatchObject({
      enabled: true,
      canPay: true,
      methods: [
        { id: 'nib', kind: 'NIB_PUSH', label: 'NIB Bank' },
        { id: 'telebirr', kind: 'WALLET', label: 'telebirr' },
      ],
      via: null,
    });
    expect(summarize([], order, true, true, [telebirr])).toMatchObject({
      enabled: true,
      canPay: true,
    });
  });

  test('nothing new can start while a wallet request waits for the customer, however old', () => {
    for (const secondsAgo of [5, 90, 200]) {
      expect(
        summarize([walletAttempt('AWAITING_PIN', secondsAgo)], order, true, true, both),
      ).toMatchObject({
        state: 'AWAITING_PIN',
        canPay: false,
        message: null,
        via: { id: 'telebirr', kind: 'WALLET' },
      });
    }
  });

  test('a wallet request whose answer was lost no longer blocks, and says so', () => {
    const summary = summarize([walletAttempt('AWAITING_PIN', 300)], order, true, true, both);
    expect(summary).toMatchObject({ state: 'AWAITING_PIN', canPay: true });
    expect(summary.message).toMatch(/didn't get a result for your telebirr payment/);
  });

  test('a wallet request without a result may be retried after the resend wait', () => {
    expect(summarize([walletAttempt('PENDING', 30)], order, true, true, both).canPay).toBe(false);
    const later = summarize([walletAttempt('PENDING', 61)], order, true, true, both);
    expect(later).toMatchObject({ state: 'AWAITING_PIN', canPay: true });
    expect(later.message).toMatch(/If money left your account, don't pay again/);
  });

  test('a declined wallet payment shows why and which wallet', () => {
    expect(
      summarize(
        [walletAttempt('FAILED', 30, { statusDesc: 'Insufficient balance' })],
        order,
        true,
        true,
        both,
      ),
    ).toMatchObject({
      state: 'UNPAID',
      canPay: true,
      message: 'Insufficient balance',
      via: { id: 'telebirr' },
    });
  });

  test('a wallet payment shows its YagoutPay reference', () => {
    const paid = walletAttempt('COMPLETED', 60, {
      completedAt: new Date(now.getTime() - 50_000),
      ft: { cbsReference: 'AG_20251021_abc123' },
    });
    expect(summarize([paid], order, true, true, both)).toMatchObject({
      state: 'PAID',
      cbsReference: 'AG_20251021_abc123',
      via: { id: 'telebirr', kind: 'WALLET' },
    });
  });

  test('isWalletRequestInFlight only holds for waiting wallet requests younger than the window', () => {
    const at = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000);
    const wallet = { method: 'YAGOUT_PUSH', status: 'AWAITING_PIN' };
    expect(isWalletRequestInFlight({ ...wallet, createdAt: at(239) }, now)).toBe(true);
    expect(isWalletRequestInFlight({ ...wallet, createdAt: at(241) }, now)).toBe(false);
    expect(isWalletRequestInFlight({ ...wallet, status: 'PENDING', createdAt: at(5) }, now)).toBe(
      false,
    );
    expect(
      isWalletRequestInFlight(
        { method: 'USSD_PUSH', status: 'AWAITING_PIN', createdAt: at(5) },
        now,
      ),
    ).toBe(false);
  });
});
