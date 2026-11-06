import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakePointsStore,
  FakeTransactionRunner,
  audit,
  changeRequests,
  staff,
} from '../testing/fakes.js';
import { AdjustmentService, type AdjustmentPayload } from './adjustment.service.js';
import { PointsConfigService, type ConfigChangePayload } from './points-config.service.js';
import { PointsQueryService } from './points-query.service.js';
import { RedemptionRefusedError } from './points.ports.js';
import { RedemptionService } from './redemption.service.js';

const tx = {};
const CUSTOMER = '251922000002';

let store: FakePointsStore;
let runner: FakeTransactionRunner;
let changes: ReturnType<typeof changeRequests>;
let config: PointsConfigService;
let redemptions: RedemptionService;
let adjustments: AdjustmentService;
let query: PointsQueryService;

async function givePoints(customerId: string, points: number) {
  await store.ensureWallet(customerId);
  await store.post({
    customerId,
    type: 'ADJUST',
    points,
    idempotencyKey: `SEED:${customerId}:${points}:${Math.random()}`,
    sourceType: 'ADJUSTMENT',
    sourceId: 'seed',
  });
}

// At 10 points = 1 ETB each point takes 10 cents off.
const reserveInput = (overrides: Partial<Parameters<RedemptionService['reserve']>[0]> = {}) => ({
  customerId: CUSTOMER,
  orderId: 'ORD001',
  requestId: 'req-1',
  points: 5000,
  orderCents: 200_000,
  paymentType: 'DIRECT' as const,
  orderPaymentType: 'DIRECT' as const,
  expectedDiscountCents: (overrides.points ?? 5000) * 10,
  ...overrides,
});

beforeEach(async () => {
  store = new FakePointsStore().withConfig({ redemptionEnabled: true });
  runner = new FakeTransactionRunner(store);
  changes = changeRequests();
  config = new PointsConfigService(store, changes, audit());
  redemptions = new RedemptionService(store, runner, config);
  adjustments = new AdjustmentService(store, changes, audit());
  query = new PointsQueryService(store, config, audit());
  await givePoints(CUSTOMER, 5000);
});

describe('redemption lifecycle', () => {
  it('quotes what an order can take, with the Birr value', async () => {
    const quote = await redemptions.quote(CUSTOMER, 200_000, 'DIRECT');
    expect(quote).toMatchObject({
      enabled: true,
      availablePoints: 5000,
      maxPoints: 5000,
      maxDiscountCents: 50_000,
      rateText: '10 points = 1 ETB',
    });
  });

  it('reserves with the order, then redeems once the order is delivered', async () => {
    const reserved = await redemptions.reserve(reserveInput(), tx);
    expect(reserved).toMatchObject({ points: 5000, discountCents: 50_000, configVersion: 1 });
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      availablePoints: 0,
      reservedPoints: 5000,
    });

    expect(await redemptions.redeem('ORD001')).toBe(true);
    expect(await redemptions.redeem('ORD001')).toBe(false); // twice is harmless
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      reservedPoints: 0,
      totalRedeemed: 5000,
    });
    expect(store.redemptions[0]).toMatchObject({ status: 'REDEEMED' });
  });

  it('releases the points of an order cancelled before delivery', async () => {
    await redemptions.reserve(reserveInput(), tx);
    expect(await redemptions.release('ORD001', 'Cancelled by customer')).toBe(true);
    expect(await redemptions.release('ORD001')).toBe(false);
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      availablePoints: 5000,
      reservedPoints: 0,
    });
  });

  it('refunds a redeemed order fully or in parts, never more than was used', async () => {
    await redemptions.reserve(reserveInput(), tx);
    await redemptions.redeem('ORD001');
    expect(await redemptions.refund('ORD001', 1000, 'Partial refund')).toBe(1000);
    await expect(redemptions.refund('ORD001', 4001)).rejects.toThrow(/At most 4000/);
    expect(await redemptions.refund('ORD001')).toBe(4000);
    expect(store.redemptions[0]).toMatchObject({ status: 'REFUNDED', refundedPoints: 5000 });
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      availablePoints: 5000,
      totalRedeemed: 0,
    });
  });

  it('can’t spend the same points twice: a second order is refused and rolled back', async () => {
    await runner.run(() => redemptions.reserve(reserveInput(), tx));
    await expect(
      runner.run(() =>
        redemptions.reserve(
          reserveInput({ orderId: 'ORD002', requestId: 'req-2', points: 100 }),
          tx,
        ),
      ),
    ).rejects.toThrow(RedemptionRefusedError);
    expect(store.redemptions.map((r) => r.orderId)).toEqual(['ORD001']);
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      availablePoints: 0,
      reservedPoints: 5000,
    });
  });

  it('refuses a repeated request id (the order and its points are recorded once)', async () => {
    await redemptions.reserve(reserveInput(), tx);
    await givePoints(CUSTOMER, 5000);
    await expect(redemptions.reserve(reserveInput({ orderId: 'ORD009' }), tx)).rejects.toThrow(
      /Unique/,
    );
  });

  it('plans without writing anything, and refuses at reservation when the value changed meanwhile', async () => {
    const plan = await redemptions.plan({ ...reserveInput({ points: 1000 }) });
    expect(plan).toMatchObject({ points: 1000, discountCents: 10_000 });
    expect(store.redemptions).toHaveLength(0);
    store.withConfig({ redemptionEnabled: true, ratePoints: 20 }); // approved between quote and order
    await expect(
      redemptions.reserve(reserveInput({ points: 1000, expectedDiscountCents: 10_000 }), tx),
    ).rejects.toThrow(/value of points changed/);
    expect(store.redemptions).toHaveLength(0);
  });

  it('refuses BNPL points that would finance less than the product’s minimum loan', async () => {
    // 2,000 ETB order, minimum loan 1,800 ETB: at most 200 ETB (2,000 points) of points.
    const bnpl = { ...reserveInput(), paymentType: 'BNPL' as const, minFinancedCents: 180_000 };
    expect((await redemptions.quote(CUSTOMER, 200_000, 'BNPL', 180_000)).maxPoints).toBe(2000);
    await expect(redemptions.plan({ ...bnpl, points: 2500 })).rejects.toThrow(
      'With these points the amount to finance would be 1750.00 ETB, below this product’s minimum loan of 1800.00 ETB. Use fewer points or pay directly.',
    );
    expect(await redemptions.plan({ ...bnpl, points: 2000 })).toMatchObject({
      discountCents: 20_000,
    });
  });

  it('records POINTS as the payment type of an order paid entirely with points', async () => {
    await givePoints(CUSTOMER, 15_000);
    await redemptions.reserve(
      reserveInput({ points: 20_000, orderPaymentType: 'POINTS', expectedDiscountCents: 200_000 }),
      tx,
    );
    expect(store.redemptions[0]).toMatchObject({ paymentType: 'POINTS', discountCents: 200_000 });
  });

  it('keeps the rate a redemption used when the global rate changes later', async () => {
    await redemptions.reserve(reserveInput({ points: 1000 }), tx);
    store.withConfig({ redemptionEnabled: true, ratePoints: 20 }); // 20 points = 1 ETB from now on
    await redemptions.redeem('ORD001');
    const redeem = store.transactions.find((t) => t.type === 'REDEEM')!;
    expect(redeem).toMatchObject({ ratePoints: 10, rateBirrCents: 100, birrCents: 10_000 });
    expect(store.redemptions[0]).toMatchObject({ discountCents: 10_000, configVersion: 1 });
    // A new redemption uses the new rate.
    const quote = await redemptions.quote(CUSTOMER, 200_000, 'DIRECT');
    expect(quote).toMatchObject({ rateText: '20 points = 1 ETB', maxDiscountCents: 20_000 });
  });

  it('settles redemptions from their order status (the sweep)', async () => {
    await givePoints(CUSTOMER, 3000);
    await redemptions.reserve(reserveInput({ points: 2000 }), tx);
    await redemptions.reserve(
      reserveInput({ orderId: 'ORD002', requestId: 'req-2', points: 2000 }),
      tx,
    );
    await redemptions.reserve(
      reserveInput({ orderId: 'ORD003', requestId: 'req-3', points: 2000 }),
      tx,
    );
    await redemptions.redeem('ORD003');
    store.orderStatus.set('ORD001', 'DELIVERED');
    store.orderStatus.set('ORD002', 'CANCELLED');
    store.orderStatus.set('ORD003', 'CANCELLED'); // cancelled after delivery (original application)
    expect(await redemptions.settleOpen()).toEqual({
      redeemed: 1,
      released: 1,
      refunded: 1,
      errors: 0,
    });
    expect(await redemptions.settleOpen()).toEqual({
      redeemed: 0,
      released: 0,
      refunded: 0,
      errors: 0,
    });
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      availablePoints: 6000,
      reservedPoints: 0,
      totalRedeemed: 2000,
    });
  });
});

describe('manual adjustments (maker–checker)', () => {
  it('posts an approved adjustment once, with the maker, checker and reason', async () => {
    const { id } = await adjustments.submit(staff('maker'), {
      phone: '0911000001',
      points: 1000,
      reason: 'Goodwill for a failed delivery',
    });
    const payload = changes.submitted[0]!.payload as AdjustmentPayload;
    expect(payload.created).toMatchObject({ customerId: '251911000001', points: 1000 });
    const first = await adjustments.apply(payload, id, 'maker', 'checker');
    const again = await adjustments.apply(payload, id, 'maker', 'checker');
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({
      type: 'ADJUST',
      points: 1000,
      createdById: 'maker',
      approvedById: 'checker',
    });
    expect(await store.findWallet('251911000001')).toMatchObject({
      availablePoints: 1000,
      totalAdjusted: 1000,
    });
  });

  it('never removes points below zero, at submission and again at approval', async () => {
    await expect(
      adjustments.submit(staff('maker'), {
        phone: CUSTOMER,
        points: -6000,
        reason: 'Correction of an error',
      }),
    ).rejects.toThrow(/below zero/);
    const { id } = await adjustments.submit(staff('maker'), {
      phone: CUSTOMER,
      points: -4000,
      reason: 'Correction of an error',
    });
    await redemptions.reserve(reserveInput({ points: 2000 }), tx); // spent meanwhile
    await expect(
      adjustments.apply(changes.submitted[0]!.payload as AdjustmentPayload, id, 'maker', 'checker'),
    ).rejects.toThrow(/below zero: the customer has 3,000 points available now/);
  });

  it('refuses bad phones, zero points, missing reasons and a second pending request', async () => {
    await expect(
      adjustments.submit(staff('m'), { phone: '123', points: 5, reason: 'Some reason' }),
    ).rejects.toThrow(/valid Ethiopian/);
    await expect(
      adjustments.submit(staff('m'), { phone: CUSTOMER, points: 0, reason: 'Some reason' }),
    ).rejects.toThrow(/whole number/);
    await expect(
      adjustments.submit(staff('m'), { phone: CUSTOMER, points: 5, reason: 'x' }),
    ).rejects.toThrow(/reason/);
    (
      changes.hasPending as unknown as { mockResolvedValue: (v: boolean) => void }
    ).mockResolvedValue(true);
    await expect(
      adjustments.submit(staff('m'), { phone: CUSTOMER, points: 5, reason: 'Some reason' }),
    ).rejects.toThrow(/already waiting/);
  });
});

describe('exchange rate and redemption policy (maker–checker)', () => {
  it('records old and new values and applies them from approval on', async () => {
    const { id, summary } = await config.submitChange(staff('maker'), {
      config: {
        ratePoints: 20,
        rateBirrCents: 100,
        redemptionEnabled: true,
        minRedemptionPoints: 100,
        maxRedemptionPercent: 100,
      },
    });
    expect(summary).toEqual([
      'Exchange rate: 10 points = 1 ETB. → Exchange rate: 20 points = 1 ETB.',
    ]);
    const payload = changes.submitted[0]!.payload as ConfigChangePayload;
    expect(payload.original.config.ratePoints).toBe(10);
    const published = await config.applyChange(payload, id, 'maker', 'checker');
    expect(published).toMatchObject({ version: 2, createdById: 'maker', approvedById: 'checker' });
    expect((await config.current()).config.ratePoints).toBe(20);
  });

  it('refuses a change built on an older version', async () => {
    const { id } = await config.submitChange(staff('maker'), {
      config: { redemptionEnabled: true, ratePoints: 5 },
    });
    store.withConfig({ redemptionEnabled: false });
    await expect(
      config.applyChange(
        changes.submitted[0]!.payload as ConfigChangePayload,
        id,
        'maker',
        'checker',
      ),
    ).rejects.toThrow(/changed after this request/);
  });
});

describe('reconciliation', () => {
  it('passes when wallets, ledger, reservations and order discounts agree', async () => {
    await redemptions.reserve(reserveInput({ points: 1000 }), tx);
    store.orderDiscountCents.set('ORD001', 10_000);
    expect((await query.reconcile()).ok).toBe(true);
  });

  it('reports a wallet edited outside the ledger and a redemption that differs from its order', async () => {
    await redemptions.reserve(reserveInput({ points: 1000 }), tx);
    store.orderDiscountCents.set('ORD001', 9_999);
    store.wallets[0]!.availablePoints += 7;
    const report = await query.reconcile();
    expect(report.ok).toBe(false);
    expect(report.wallets).toEqual([
      expect.objectContaining({ customerId: CUSTOMER, fields: ['availablePoints'] }),
    ]);
    expect(report.redemptions).toEqual([
      expect.objectContaining({
        orderId: 'ORD001',
        redemptionCents: 10_000,
        orderDiscountCents: 9_999,
      }),
    ]);
  });

  it('reports points given back on an order that was delivered after all', async () => {
    await redemptions.reserve(reserveInput({ points: 1000 }), tx);
    store.orderDiscountCents.set('ORD001', 10_000);
    await redemptions.release('ORD001', 'Cancelled by customer');
    expect((await query.reconcile()).ok).toBe(true);
    store.orderStatus.set('ORD001', 'DELIVERED'); // the merchant is owed 100 ETB the customer kept
    expect((await query.reconcile()).redemptions).toEqual([
      expect.objectContaining({ orderId: 'ORD001', status: 'RELEASED', orderStatus: 'DELIVERED' }),
    ]);
  });

  it('values the liability at today’s rate', async () => {
    const overview = await query.overview();
    expect(overview.liability.availableCents).toBe(50_000);
    expect(overview.totals.availablePoints).toBe(5000);
  });
});
