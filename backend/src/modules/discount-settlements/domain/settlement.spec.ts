import { describe, expect, it } from 'vitest';
import {
  addisDay,
  dayEnd,
  dayStart,
  daysBetween,
  isDay,
  lineState,
  needsAttention,
  normalizePaymentReference,
  settlementReference,
  sumAmounts,
} from './settlement.js';

describe('bank discount line state', () => {
  it('follows the order until a settlement takes the discount', () => {
    expect(lineState(null, 'PENDING_MERCHANT_CONFIRMATION')).toBe('PENDING_DELIVERY');
    expect(lineState(null, 'ON_DELIVERY')).toBe('PENDING_DELIVERY');
    expect(lineState(null, 'DELIVERED')).toBe('DUE');
    expect(lineState(null, 'CANCELLED')).toBe('CANCELLED');
  });

  it('follows the settlement once taken, whatever the order does', () => {
    expect(lineState('PENDING_APPROVAL', 'DELIVERED')).toBe('PENDING_APPROVAL');
    expect(lineState('APPROVED', 'DELIVERED')).toBe('APPROVED');
    expect(lineState('PAID', 'DELIVERED')).toBe('PAID');
    expect(lineState('PAID', 'CANCELLED')).toBe('PAID');
  });

  it('flags a settled discount whose order is no longer delivered', () => {
    expect(needsAttention('APPROVED', 'DELIVERED')).toBe(false);
    expect(needsAttention('APPROVED', 'ON_DELIVERY')).toBe(true);
    expect(needsAttention('PAID', 'CANCELLED')).toBe(true);
    expect(needsAttention('PAID', null)).toBe(true);
    expect(needsAttention(null, 'CANCELLED')).toBe(false);
    expect(needsAttention('VOID', 'CANCELLED')).toBe(false);
  });
});

describe('amounts', () => {
  it('add up in cents', () => {
    expect(sumAmounts([0.1, 0.2])).toBe(0.3);
    expect(sumAmounts([1000.05, 2.1, 0.85])).toBe(1003);
    expect(sumAmounts([])).toBe(0);
  });
});

describe('Addis Ababa days', () => {
  it('start at 21:00 UTC the day before', () => {
    expect(dayStart('2026-11-03').toISOString()).toBe('2026-11-02T21:00:00.000Z');
    expect(dayEnd('2026-11-03').toISOString()).toBe('2026-11-03T21:00:00.000Z');
  });

  it('put an instant on the day it is in Addis Ababa', () => {
    expect(addisDay(new Date('2026-11-02T20:59:59Z'))).toBe('2026-11-02');
    expect(addisDay(new Date('2026-11-02T21:00:00Z'))).toBe('2026-11-03');
  });

  it('count whole days between instants', () => {
    expect(daysBetween(new Date('2026-11-01T08:00:00Z'), new Date('2026-11-03T22:00:00Z'))).toBe(3);
    expect(daysBetween(new Date('2026-11-03T08:00:00Z'), new Date('2026-11-01T08:00:00Z'))).toBe(0);
  });

  it('accept real calendar days only', () => {
    expect(isDay('2026-11-03')).toBe(true);
    expect(isDay('2026-02-29')).toBe(false);
    expect(isDay('2026-11-3')).toBe(false);
    expect(isDay('03/11/2026')).toBe(false);
  });
});

describe('references', () => {
  it('names the Addis Ababa day of preparation', () => {
    const reference = settlementReference(
      new Date('2026-11-02T22:30:00Z'),
      Uint8Array.from([0, 1, 2, 3, 30, 31]),
    );
    expect(reference).toBe('DS-261103-2345YZ');
  });

  it('keep transfer references in one spelling', () => {
    expect(normalizePaymentReference(' ft24310abc12 ')).toBe('FT24310ABC12');
    expect(normalizePaymentReference('FT 2431 0ABC')).toBe('FT24310ABC');
    expect(normalizePaymentReference('TT/2026/0091')).toBe('TT/2026/0091');
    expect(normalizePaymentReference('ab')).toBeNull();
    expect(normalizePaymentReference('=SUM(A1)')).toBeNull();
  });
});
