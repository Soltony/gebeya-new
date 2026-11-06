import { describe, expect, it } from 'vitest';
import {
  EMPTY_BALANCES,
  GuardViolationError,
  InvalidEntryError,
  applyEntry,
  balancesFromLedger,
  entryEffect,
  ledgerReference,
  reconcile,
  type Balances,
  type EntryType,
} from '../domain/ledger.js';
import { describePointsConfigChanges } from '../domain/points-config.js';
import {
  DEFAULT_POINTS_CONFIG,
  parsePointsConfig,
  pointsConfigSchema,
} from './points-config.schema.js';
import {
  centsToDecimalString,
  describeRate,
  maxPointsForCents,
  pointsValueCents,
  toCents,
} from '../domain/rate.js';
import { planRedemption, redemptionLimits } from '../domain/redemption.js';

const TEN_PER_ETB = { ratePoints: 10, rateBirrCents: 100 };
const ON = pointsConfigSchema.parse({ redemptionEnabled: true });

describe('exchange rate and exact money', () => {
  it('reads Float amounts as whole cents and writes Decimal strings', () => {
    expect(toCents(1500.5)).toBe(150050);
    expect(toCents(1.005)).toBe(101);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(centsToDecimalString(150050)).toBe('1500.50');
    expect(centsToDecimalString(7)).toBe('0.07');
    expect(centsToDecimalString(-250)).toBe('-2.50');
  });

  it('rounds the value of points down to the cent', () => {
    expect(pointsValueCents(5000, TEN_PER_ETB)).toBe(50_000); // 500 ETB
    const third = { ratePoints: 3, rateBirrCents: 100 }; // 3 points = 1 ETB
    expect(pointsValueCents(1, third)).toBe(33); // 0.333… → 0.33
    expect(pointsValueCents(3, third)).toBe(100);
  });

  it('gives the most points whose value fits an amount', () => {
    expect(maxPointsForCents(50_000, TEN_PER_ETB)).toBe(5000);
    expect(maxPointsForCents(99, TEN_PER_ETB)).toBe(9);
    expect(maxPointsForCents(0, TEN_PER_ETB)).toBe(0);
  });

  it('describes the rate in plain words', () => {
    expect(describeRate(TEN_PER_ETB)).toBe('10 points = 1 ETB');
    expect(describeRate({ ratePoints: 3, rateBirrCents: 50 })).toBe('3 points = 0.50 ETB');
  });
});

describe('ledger entries', () => {
  const walk = (steps: Array<[EntryType, number]>, start: Balances = EMPTY_BALANCES) =>
    steps.reduce((b, [type, n]) => applyEntry(b, type, entryEffect(type, n)), start);

  it('moves earned points from pending to available', () => {
    const b = walk([
      ['EARN_PENDING', 300],
      ['EARN_RELEASE', 300],
    ]);
    expect(b).toMatchObject({ pendingPoints: 0, availablePoints: 300, totalEarned: 300 });
  });

  it('reserves, redeems, releases and refunds', () => {
    const b = walk([
      ['ADJUST', 1000],
      ['RESERVE', 400],
      ['REDEEM', 400],
      ['RESERVE', 100],
      ['RESERVE_RELEASE', 100],
      ['REDEEM_REFUND', 150],
    ]);
    expect(b).toMatchObject({
      availablePoints: 750,
      reservedPoints: 0,
      totalRedeemed: 250,
      totalAdjusted: 1000,
    });
  });

  it('never spends more than is available, nor takes pending or reserved below zero', () => {
    const start = walk([['ADJUST', 100]]);
    expect(() => walk([['RESERVE', 101]], start)).toThrow(GuardViolationError);
    expect(() => walk([['ADJUST', -101]], start)).toThrow(/INSUFFICIENT_AVAILABLE/);
    expect(() => walk([['EARN_RELEASE', 1]], start)).toThrow(/INSUFFICIENT_PENDING/);
    expect(() => walk([['REDEEM', 1]], start)).toThrow(/INSUFFICIENT_RESERVED/);
  });

  it('lets only a reversal take available below zero (points already spent)', () => {
    const b = walk([['REVERSAL', 50]], walk([['ADJUST', 20]]));
    expect(b).toMatchObject({ availablePoints: -30, totalReversed: 50 });
  });

  it('refuses zero, fractional and negative amounts', () => {
    expect(() => entryEffect('RESERVE', 0)).toThrow(InvalidEntryError);
    expect(() => entryEffect('RESERVE', 1.5)).toThrow(InvalidEntryError);
    expect(() => entryEffect('RESERVE', -5)).toThrow(InvalidEntryError);
    expect(entryEffect('ADJUST', -5).availableDelta).toBe(-5);
  });

  it('reconciles a wallet against its rows, also from per-type sums that cancel out', () => {
    const rows = (
      [
        ['EARN_PENDING', 300],
        ['EARN_RELEASE', 300],
        ['ADJUST', 50],
        ['ADJUST', -50],
        ['RESERVE', 120],
      ] as Array<[EntryType, number]>
    ).map(([type, n]) => ({ type, ...entryEffect(type, n) }));
    const ledger = balancesFromLedger(rows);
    const wallet = walk([
      ['EARN_PENDING', 300],
      ['EARN_RELEASE', 300],
      ['ADJUST', 50],
      ['ADJUST', -50],
      ['RESERVE', 120],
    ]);
    expect(reconcile(wallet, ledger)).toEqual([]);
    // Per-type sums: the two adjustments sum to 0 points.
    const adjustSum = {
      type: 'ADJUST' as const,
      points: 0,
      pendingDelta: 0,
      availableDelta: 0,
      reservedDelta: 0,
    };
    expect(balancesFromLedger([adjustSum]).totalAdjusted).toBe(0);
    expect(reconcile({ ...wallet, availablePoints: wallet.availablePoints + 1 }, ledger)).toEqual([
      'availablePoints',
    ]);
  });

  it('makes readable references with the Addis Ababa day', () => {
    const ref = ledgerReference(new Date('2026-11-05T22:30:00Z'), () => 0);
    expect(ref).toBe('PTS-261106-AAAAAAAA');
  });
});

describe('points settings', () => {
  it('default to 10 points = 1 ETB with redemption off', () => {
    expect(DEFAULT_POINTS_CONFIG).toEqual({
      ratePoints: 10,
      rateBirrCents: 100,
      redemptionEnabled: false,
      minRedemptionPoints: 100,
      maxRedemptionPercent: 100,
    });
  });

  it('reject invalid settings with readable problems', () => {
    const result = parsePointsConfig({ ratePoints: 0, maxRedemptionPercent: 150 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(' ')).toMatch(/Points: .*Most of an order/);
  });

  it('describe what changes, old and new', () => {
    const after = pointsConfigSchema.parse({ ratePoints: 20, redemptionEnabled: true });
    expect(describePointsConfigChanges(DEFAULT_POINTS_CONFIG, after)).toEqual([
      'Exchange rate: 10 points = 1 ETB. → Exchange rate: 20 points = 1 ETB.',
      'Redemption: off. → Redemption: customers can use points as a discount at checkout.',
    ]);
  });
});

describe('redemption', () => {
  it('works the specification example: 2,000 ETB, 5,000 points, 10 points = 1 ETB', () => {
    const plan = planRedemption({
      orderCents: 200_000,
      availablePoints: 5000,
      config: ON,
      paymentType: 'DIRECT',
      requestedPoints: 5000,
    });
    expect(plan).toMatchObject({ ok: true, points: 5000, discountCents: 50_000 });
    // Remaining payment: 2,000 − 500 = 1,500 ETB.
    if (plan.ok) expect(200_000 - plan.discountCents).toBe(150_000);
  });

  it('works the BNPL example: 10,000 ETB less 500 ETB of points finances 9,500 ETB', () => {
    const plan = planRedemption({
      orderCents: 1_000_000,
      availablePoints: 5000,
      config: ON,
      paymentType: 'BNPL',
      requestedPoints: 5000,
    });
    expect(plan.ok && 1_000_000 - plan.discountCents).toBe(950_000);
  });

  it('allows full redemption for direct payment, and keeps 1 ETB to finance for BNPL', () => {
    const direct = redemptionLimits({
      orderCents: 20_000,
      availablePoints: 9999,
      config: ON,
      paymentType: 'DIRECT',
    });
    expect(direct).toMatchObject({ maxPoints: 2000, maxDiscountCents: 20_000 });
    const bnpl = redemptionLimits({
      orderCents: 20_000,
      availablePoints: 9999,
      config: ON,
      paymentType: 'BNPL',
    });
    expect(bnpl).toMatchObject({ maxPoints: 1990, maxDiscountCents: 19_900 });
  });

  it('caps the discount at the maximum percentage of the order', () => {
    const half = pointsConfigSchema.parse({ redemptionEnabled: true, maxRedemptionPercent: 50 });
    const limits = redemptionLimits({
      orderCents: 200_000,
      availablePoints: 50_000,
      config: half,
      paymentType: 'DIRECT',
    });
    expect(limits).toMatchObject({ maxPoints: 10_000, maxDiscountCents: 100_000 });
    expect(
      planRedemption({
        orderCents: 200_000,
        availablePoints: 50_000,
        config: half,
        paymentType: 'DIRECT',
        requestedPoints: 10_001,
      }),
    ).toMatchObject({
      ok: false,
      reason: 'ABOVE_MAXIMUM',
      message: 'You can use up to 10,000 points on this order.',
    });
  });

  it('refuses when off, too few points, below the minimum, or not whole', () => {
    const base = { orderCents: 200_000, availablePoints: 500, paymentType: 'DIRECT' as const };
    expect(
      planRedemption({ ...base, config: DEFAULT_POINTS_CONFIG, requestedPoints: 200 }),
    ).toMatchObject({ reason: 'DISABLED' });
    expect(planRedemption({ ...base, config: ON, requestedPoints: 600 })).toMatchObject({
      reason: 'INSUFFICIENT',
      message: 'You only have 500 points.',
    });
    expect(planRedemption({ ...base, config: ON, requestedPoints: 99 })).toMatchObject({
      reason: 'BELOW_MINIMUM',
    });
    expect(planRedemption({ ...base, config: ON, requestedPoints: 150.5 })).toMatchObject({
      reason: 'INVALID',
    });
  });

  it('never lets the discount exceed the order', () => {
    const limits = redemptionLimits({
      orderCents: 12_345,
      availablePoints: 1_000_000,
      config: ON,
      paymentType: 'DIRECT',
    });
    expect(limits.maxDiscountCents).toBeLessThanOrEqual(12_345);
    expect(limits.maxPoints).toBe(1234); // 1,234 points = 123.40 ETB ≤ 123.45 ETB
  });

  it('keeps a BNPL order at the product’s minimum loan, and says so', () => {
    const bnpl = {
      orderCents: 1_000_000,
      availablePoints: 100_000,
      config: ON,
      paymentType: 'BNPL' as const,
      minFinancedCents: 800_000, // minimum loan 8,000 ETB
    };
    expect(redemptionLimits(bnpl)).toMatchObject({ maxPoints: 20_000, maxDiscountCents: 200_000 });
    expect(planRedemption({ ...bnpl, requestedPoints: 20_000 })).toMatchObject({
      ok: true,
      discountCents: 200_000,
    });
    expect(planRedemption({ ...bnpl, requestedPoints: 20_010 })).toMatchObject({
      ok: false,
      reason: 'BELOW_MIN_LOAN',
      message:
        'With these points the amount to finance would be 7999.00 ETB, below this product’s minimum loan of 8000.00 ETB. Use fewer points or pay directly.',
    });
    // An order already below the minimum loan takes no points at all.
    expect(redemptionLimits({ ...bnpl, orderCents: 700_000 }).maxPoints).toBe(0);
    // Direct orders ignore it.
    expect(redemptionLimits({ ...bnpl, paymentType: 'DIRECT' }).maxPoints).toBe(100_000);
  });

  it('refuses points worth less than a cent', () => {
    const tiny = pointsConfigSchema.parse({
      redemptionEnabled: true,
      ratePoints: 1000,
      rateBirrCents: 1,
      minRedemptionPoints: 1,
    });
    expect(
      planRedemption({
        orderCents: 10_000,
        availablePoints: 5000,
        config: tiny,
        paymentType: 'DIRECT',
        requestedPoints: 999,
      }),
    ).toMatchObject({ ok: false, reason: 'INVALID' });
  });
});
