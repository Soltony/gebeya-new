import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { summarizeTelegramPayment } from '#modules/telegram/domain/payment-summary.js';
import { YAGOUT_CHECKOUT_METHOD } from '../domain/checkout.js';
import { judgeSession } from '../domain/yagout-session.js';

/**
 * The frontend has its own copy of how YagoutPay payments are named and where
 * their pages are, and translates what customers are told about them.
 */
const here = dirname(fileURLToPath(import.meta.url));
const frontendLib = join(here, '../../../../../frontend/src/shared/gebeya/lib');
const read = (...path: string[]) => readFileSync(join(...path), 'utf8').replace(/\r\n/g, '\n');

/** What the customer reads once a session has ended as `status`. */
const reasonFor = (status: string) =>
  judgeSession(
    {
      sessionId: 'cs_1',
      requestId: 'ref1',
      status,
      amount: 250,
      currency: 'ETB',
      paymentMethod: null,
    },
    { transactionRef: 'ref1', amount: 250, sandbox: false },
  )?.statusDesc;

const withoutResult = () =>
  summarizeTelegramPayment(
    { status: 'ON_DELIVERY', totalAmount: 250, borrowerId: '251911223344' },
    [
      {
        method: YAGOUT_CHECKOUT_METHOD,
        status: 'PENDING',
        statusDesc: null,
        amount: 250,
        createdAt: new Date(0),
        completedAt: null,
        ft: null,
      },
    ],
    { methods: [], merchantCanReceive: true },
  ).message;

describe('what the frontend knows about YagoutPay', () => {
  test('its copy of domain/checkout.ts is the same, below its header line', () => {
    const [, ...copy] = read(frontendLib, 'yagout-checkout.ts').split('\n');
    expect(copy.join('\n')).toBe(read(here, '../domain/checkout.ts'));
  });

  test.each([
    ['failed', reasonFor('failed')],
    ['expired', reasonFor('expired')],
    ['cancelled', reasonFor('cancelled')],
    ['without a result', withoutResult()],
  ])('it has a translation for a payment %s', (_, sentence) => {
    expect(sentence).toBeTruthy();
    expect(read(frontendLib, 'server-text.ts')).toContain(sentence);
  });
});
