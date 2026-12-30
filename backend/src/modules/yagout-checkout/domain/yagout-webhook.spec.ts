import { describe, expect, test } from 'vitest';
import { isCheckoutEvent, isPaidEvent, readEvent } from './yagout-webhook.js';

describe('readEvent', () => {
  test('takes the type and our reference', () => {
    const body = JSON.stringify({
      id: 'evt_1',
      type: 'payment.succeeded',
      createdAt: '2026-12-30T12:00:00+00:00',
      data: { sessionId: 'cs_1', requestId: 'refabc123xyz', status: 'completed', amount: 250 },
    });
    expect(readEvent(body)).toEqual({
      type: 'payment.succeeded',
      transactionRef: 'refabc123xyz',
    });
  });

  test('an event about something else has no reference of ours', () => {
    expect(readEvent('{"type":"b2c.completed","data":{"id":"b2c_1"}}')).toEqual({
      type: 'b2c.completed',
      transactionRef: null,
    });
    expect(readEvent('{"type":"webhook.test"}')).toEqual({
      type: 'webhook.test',
      transactionRef: null,
    });
  });

  test.each(['', 'not json', 'null', '[]', '"text"', '{}', '{"type":1}'])(
    '%s is no event',
    (body) => expect(readEvent(body)).toBeNull(),
  );
});

test('which events are about a checkout, and which say it was paid', () => {
  expect(['payment.failed', 'checkout.cancelled', 'refund.succeeded'].map(isCheckoutEvent)).toEqual(
    [true, true, false],
  );
  expect(
    ['payment.succeeded', 'checkout.completed', 'payment.pending', 'b2c.completed'].map(
      isPaidEvent,
    ),
  ).toEqual([true, true, false, false]);
});
