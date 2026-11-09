import { beforeEach, describe, expect, it } from 'vitest';
import { CheckoutPointsRefused } from '#modules/marketplace/application/checkout-points.port.js';
import { FakePointsStore, FakeTransactionRunner, audit, changeRequests } from '../testing/fakes.js';
import { CheckoutPointsService } from './checkout-points.service.js';
import { PointsConfigService } from './points-config.service.js';
import { RedemptionService } from './redemption.service.js';

const CUSTOMER = '251922000002';
const tx = {};

let store: FakePointsStore;
let checkout: CheckoutPointsService;

beforeEach(async () => {
  store = new FakePointsStore().withConfig({ redemptionEnabled: true });
  const config = new PointsConfigService(store, changeRequests(), audit());
  checkout = new CheckoutPointsService(
    new RedemptionService(store, new FakeTransactionRunner(store), config),
  );
  await store.ensureWallet(CUSTOMER);
  await store.post({
    customerId: CUSTOMER,
    type: 'ADJUST',
    points: 5000,
    idempotencyKey: 'SEED',
    sourceType: 'ADJUSTMENT',
    sourceId: 'seed',
  });
});

const order = { customerId: CUSTOMER, paymentType: 'DIRECT' as const, orderCents: 200_000 };

describe('checkout points (the marketplace port)', () => {
  it('offers the limits and plans the discount without writing anything', async () => {
    expect(await checkout.limits(order)).toMatchObject({
      enabled: true,
      availablePoints: 5000,
      maxPoints: 5000,
      maxDiscountCents: 50_000,
      rateText: '10 points = 1 ETB',
    });
    expect(await checkout.plan({ ...order, points: 1200 })).toEqual({
      points: 1200,
      discountCents: 12_000,
    });
    expect(store.redemptions).toHaveLength(0);
  });

  it('turns the points module’s refusals into checkout refusals', async () => {
    await expect(checkout.plan({ ...order, points: 6000 })).rejects.toBeInstanceOf(
      CheckoutPointsRefused,
    );
    await expect(checkout.plan({ ...order, points: 6000 })).rejects.toThrow(
      'You only have 5,000 points.',
    );
  });

  it('finds the order of a retried checkout, for the same customer only', async () => {
    const plan = await checkout.plan({ ...order, points: 1000 });
    await checkout.reserve(
      { ...order, orderId: 'ORD001', requestId: 'checkout-1', plan, orderPaymentType: 'DIRECT' },
      tx,
    );
    expect(await checkout.orderOfRequest(CUSTOMER, 'checkout-1')).toBe('ORD001');
    expect(await checkout.orderOfRequest(CUSTOMER, 'checkout-2')).toBeNull();
    await expect(checkout.orderOfRequest('251911111111', 'checkout-1')).rejects.toBeInstanceOf(
      CheckoutPointsRefused,
    );
    expect(await checkout.forOrder('ORD001')).toEqual({
      points: 1000,
      discountCents: 10_000,
      status: 'RESERVED',
    });
  });

  it('spends the points on delivery and gives them back on cancellation, without ever failing', async () => {
    const plan = await checkout.plan({ ...order, points: 1000 });
    await checkout.reserve(
      { ...order, orderId: 'ORD001', requestId: 'checkout-1', plan, orderPaymentType: 'DIRECT' },
      tx,
    );
    await checkout.reserve(
      { ...order, orderId: 'ORD002', requestId: 'checkout-2', plan, orderPaymentType: 'DIRECT' },
      tx,
    );
    await checkout.orderDelivered('ORD001');
    await checkout.orderCancelled('ORD002', 'Cancelled by customer');
    await checkout.orderDelivered('NO-SUCH-ORDER');
    expect(await store.findWallet(CUSTOMER)).toMatchObject({
      availablePoints: 4000,
      reservedPoints: 0,
      totalRedeemed: 1000,
    });
  });
});
