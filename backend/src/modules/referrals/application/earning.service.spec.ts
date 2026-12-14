import { beforeEach, describe, expect, it } from 'vitest';
import { PointsLedgerService } from '#modules/points/application/points-ledger.service.js';
import { FakePointsStore, FakeTransactionRunner } from '#modules/points/testing/fakes.js';
import { computeEarning, qualification, rewardPoints, waitingFor } from '../domain/earning.js';
import { referralRulesSchema, type ReferralRulesInput } from './referral-rules.schema.js';
import {
  FakeCustomerDirectory,
  FakeReferralStore,
  audit,
  changeRequests,
} from '../testing/fakes.js';
import { AttributionService } from './attribution.service.js';
import { EarningService } from './earning.service.js';
import { ReferralRulesService } from './referral-rules.service.js';

const tx = {};
const DAY = 24 * 60 * 60 * 1000;
const BUYER = '251922000002';
const ALI = '251911000001';
const BETI = '251911000009';
const T0 = new Date('2026-11-05T09:00:00Z');

let store: FakeReferralStore;
let points: FakePointsStore;
let attribution: AttributionService;
let earning: EarningService;
let auditLog: ReturnType<typeof audit>;

function setUp(
  rules: ReferralRulesInput = { enabled: true, reward: { type: 'FIXED', points: 300 } },
) {
  store = new FakeReferralStore().withRules(rules);
  points = new FakePointsStore();
  const rulesService = new ReferralRulesService(store, changeRequests(), audit());
  attribution = new AttributionService(store, new FakeCustomerDirectory(), rulesService);
  auditLog = audit();
  earning = new EarningService(
    store,
    new PointsLedgerService(points),
    new FakeTransactionRunner(points),
    rulesService,
    auditLog,
  );
  store.withAffiliate({ customerId: ALI, code: 'ALI123' });
  store.withAffiliate({ customerId: BETI, code: 'BETI456', name: 'Beti Alemu' });
}

async function order(
  orderId: string,
  code: string,
  facts: Parameters<FakeReferralStore['setOrder']>[1] = {},
) {
  const paymentType = facts.paymentType === 'BNPL' ? 'BNPL' : 'DIRECT';
  await attribution.attach({ buyerId: BUYER, code, paymentType, orderId }, tx);
  store.setOrder(orderId, { paymentType, ...facts });
}

const paid = { status: 'DELIVERED', directPaid: true };
const wallet = (customerId: string) => points.wallets.find((w) => w.customerId === customerId);

beforeEach(() => setUp());

describe('earning rules (pure)', () => {
  const rules = (input: ReferralRulesInput) =>
    referralRulesSchema.parse({ enabled: true, ...input });

  it('pays fixed points, or points per 100 ETB rounded down, within min and max', () => {
    expect(rewardPoints(rules({ reward: { type: 'FIXED', points: 300 } }), 123_456)).toBe(300);
    expect(
      rewardPoints(rules({ reward: { type: 'PER_AMOUNT', pointsPer100Etb: 5 } }), 150_000),
    ).toBe(75);
    expect(
      rewardPoints(rules({ reward: { type: 'PER_AMOUNT', pointsPer100Etb: 2.5 } }), 99_999),
    ).toBe(24);
    const bounded = rules({
      reward: { type: 'PER_AMOUNT', pointsPer100Etb: 1 },
      minPointsPerOrder: 20,
      maxPointsPerOrder: 50,
    });
    expect(rewardPoints(bounded, 100_000)).toBe(20);
    expect(rewardPoints(bounded, 10_000_000)).toBe(50);
  });

  it('lowers points to fit the monthly cap and the budget, and records nothing past them', () => {
    const r = rules({ reward: { type: 'FIXED', points: 300 } });
    expect(
      computeEarning(r, 150_000, {
        monthlyCapPoints: 1000,
        monthlyUsed: 800,
        budgetPoints: null,
        budgetUsed: 0,
      }),
    ).toMatchObject({
      ok: true,
      points: 200,
      cappedBy: 'Monthly limit per affiliate',
    });
    expect(
      computeEarning(r, 150_000, {
        monthlyCapPoints: null,
        monthlyUsed: 0,
        budgetPoints: 5000,
        budgetUsed: 5000,
      }),
    ).toEqual({
      ok: false,
      reason: 'Program budget reached',
    });
  });

  it('never earns on an order with nothing paid in money (points can’t earn points)', () => {
    expect(
      computeEarning(rules({}), 0, {
        monthlyCapPoints: null,
        monthlyUsed: 0,
        budgetPoints: null,
        budgetUsed: 0,
      }),
    ).toMatchObject({
      ok: false,
    });
  });

  it('qualifies a delivered order only once its money is confirmed', () => {
    const base = {
      status: 'DELIVERED',
      paymentType: 'DIRECT',
      totalCents: 1000,
      directPaid: false,
      bnplDisbursed: false,
    };
    expect(qualification(base)).toBe('WAITING');
    expect(qualification({ ...base, directPaid: true })).toBe('QUALIFIED');
    expect(qualification({ ...base, paymentType: 'BNPL', directPaid: true })).toBe('WAITING');
    expect(qualification({ ...base, paymentType: 'BNPL', bnplDisbursed: true })).toBe('QUALIFIED');
    expect(qualification({ ...base, status: 'ON_DELIVERY', directPaid: true })).toBe('WAITING');
    expect(qualification({ ...base, status: 'CANCELLED' })).toBe('CANCELLED');
  });

  it('says what an order that has not earned yet waits for', () => {
    const base = {
      status: 'DELIVERED',
      paymentType: 'DIRECT',
      totalCents: 1000,
      directPaid: false,
      bnplDisbursed: false,
    };
    expect(waitingFor({ ...base, status: 'ON_DELIVERY' })).toBe('DELIVERY');
    expect(waitingFor(base)).toBe('PAYMENT');
    expect(waitingFor({ ...base, paymentType: 'BNPL' })).toBe('DISBURSEMENT');
    expect(waitingFor({ ...base, paymentType: 'BNPL', disbursementFailed: true })).toBe(
      'DISBURSEMENT_FAILED',
    );
    // Nothing left to wait for: the next earnings run settles it.
    expect(waitingFor({ ...base, directPaid: true })).toBe('EARNINGS_RUN');
    expect(waitingFor({ ...base, paymentType: 'BNPL', bnplDisbursed: true })).toBe('EARNINGS_RUN');
    expect(waitingFor({ ...base, status: 'CANCELLED' })).toBe('EARNINGS_RUN');
  });
});

describe('earning from referred orders', () => {
  it('works the specification example: three orders, two affiliates, each recorded on its own', async () => {
    await order('ORD001', 'ALI123', paid);
    await order('ORD002', 'BETI456', paid);
    await order('ORD003', 'ALI123', paid);
    const result = await earning.run(T0);
    expect(result).toMatchObject({ scanned: 3, earned: 3, errors: 0 });
    expect(store.commissions.map((c) => [c.orderId, c.walletCustomerId, c.points])).toEqual([
      ['ORD001', ALI, 300],
      ['ORD002', BETI, 300],
      ['ORD003', ALI, 300],
    ]);
    expect(wallet(ALI)).toMatchObject({ pendingPoints: 600, availablePoints: 0, totalEarned: 600 });
    expect(wallet(BETI)).toMatchObject({ pendingPoints: 300 });
    // Only the referring affiliate earns: the buyer has no wallet at all.
    expect(wallet(BUYER)).toBeUndefined();
  });

  it('runs at once for a staff member, and records it in the audit trail', async () => {
    await order('ORD001', 'ALI123', paid);
    const result = await earning.runNow('staff-1', T0);
    expect(result).toMatchObject({ scanned: 1, earned: 1, errors: 0 });
    expect(store.referrals[0]!.status).toBe('EARNED');
    expect(auditLog.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'staff-1',
        action: 'REFERRAL_EARNINGS_RUN',
        details: expect.objectContaining({ scanned: 1, earned: 1 }),
      }),
    );
  });

  it('processes each order once, however often the job runs', async () => {
    await order('ORD001', 'ALI123', paid);
    await earning.run(T0);
    await earning.run(T0);
    expect(store.commissions).toHaveLength(1);
    expect(points.transactions.filter((t) => t.type === 'EARN_PENDING')).toHaveLength(1);
  });

  it('waits for a delivered direct order’s payment, and gives up after 60 days', async () => {
    await order('ORD001', 'ALI123', { status: 'DELIVERED', directPaid: false });
    expect((await earning.run(T0)).earned).toBe(0);
    expect(store.referrals[0]!.status).toBe('ATTRIBUTED');
    await earning.run(new Date(Date.now() + 61 * DAY));
    expect(store.referrals[0]).toMatchObject({
      status: 'NOT_ELIGIBLE',
      statusReason: 'Payment was never confirmed',
    });
  });

  it('earns on BNPL once the loan is disbursed to the merchant, not on repayments', async () => {
    await order('ORD001', 'ALI123', {
      paymentType: 'BNPL',
      status: 'DELIVERED',
      bnplDisbursed: false,
    });
    expect((await earning.run(T0)).earned).toBe(0);
    store.setOrder('ORD001', { bnplDisbursed: true });
    expect((await earning.run(T0)).earned).toBe(1);
    // Nothing else about the loan (instalments) ever produces another commission.
    expect((await earning.run(T0)).earned).toBe(0);
  });

  it('earns on the actual amount paid, after discounts and points', async () => {
    setUp({ enabled: true, reward: { type: 'PER_AMOUNT', pointsPer100Etb: 10 } });
    // 2,000 ETB item, 500 ETB of the buyer's own points: 1,500 ETB paid in money.
    await order('ORD001', 'ALI123', { ...paid, totalCents: 150_000 });
    await earning.run(T0);
    expect(store.commissions[0]).toMatchObject({ eligibleCents: 150_000, points: 150 });
  });

  it('closes referrals of cancelled orders and of inactive affiliates without points', async () => {
    await order('ORD001', 'ALI123', { status: 'CANCELLED' });
    await order('ORD002', 'BETI456', paid);
    store.affiliates.find((a) => a.code === 'BETI456')!.status = 'INACTIVE';
    const result = await earning.run(T0);
    expect(result).toMatchObject({ cancelled: 1, notEligible: 1, earned: 0 });
    expect(store.referrals.map((r) => r.statusReason)).toEqual([
      'Order cancelled',
      'Affiliate inactive',
    ]);
  });

  it('follows the rules the order was placed under, even if they changed later', async () => {
    await order('ORD001', 'ALI123', paid);
    store.withRules({
      enabled: true,
      reward: { type: 'FIXED', points: 999 },
      paymentTypes: { direct: false },
    });
    await earning.run(T0);
    expect(store.commissions[0]).toMatchObject({ points: 300, ruleVersion: 1 });
  });

  it('applies the monthly cap in force now, by calendar month in Addis Ababa', async () => {
    setUp({ enabled: true, reward: { type: 'FIXED', points: 300 }, monthlyCapPoints: 500 });
    store.now = T0;
    await order('ORD001', 'ALI123', paid);
    await order('ORD002', 'ALI123', paid);
    await order('ORD003', 'ALI123', paid);
    const result = await earning.run(T0);
    expect(store.commissions.map((c) => c.points)).toEqual([300, 200]);
    expect(result).toMatchObject({ earned: 2, notEligible: 1 });
    expect(store.referrals[2]!.statusReason).toBe('Monthly limit per affiliate reached');
  });
});

describe('return window, cancellation and refunds', () => {
  beforeEach(async () => {
    await order('ORD001', 'ALI123', paid);
    await earning.run(T0);
  });

  it('keeps points pending for the 7-day return window, then makes them available', async () => {
    expect((await earning.run(new Date(T0.getTime() + 6 * DAY))).released).toBe(0);
    expect((await earning.run(new Date(T0.getTime() + 7 * DAY))).released).toBe(1);
    expect(wallet(ALI)).toMatchObject({ pendingPoints: 0, availablePoints: 300 });
    expect(store.commissions[0]!.status).toBe('AVAILABLE');
    expect((await earning.run(new Date(T0.getTime() + 8 * DAY))).released).toBe(0);
  });

  it('cancels pending points when the order is cancelled before they are available', async () => {
    store.setOrder('ORD001', { status: 'CANCELLED' });
    expect((await earning.run(T0)).commissionsCancelled).toBe(1);
    expect(wallet(ALI)).toMatchObject({ pendingPoints: 0, totalEarned: 0 });
    expect(store.commissions[0]).toMatchObject({ status: 'CANCELLED', reversedPoints: 300 });
  });

  it('reverses available points when a delivered order is cancelled later', async () => {
    await earning.run(new Date(T0.getTime() + 7 * DAY));
    store.setOrder('ORD001', { status: 'CANCELLED' });
    expect((await earning.run(new Date(T0.getTime() + 8 * DAY))).reversed).toBe(1);
    expect(wallet(ALI)).toMatchObject({ availablePoints: 0, totalReversed: 300 });
  });

  it('reverses a full refund, and a refund applied twice only once', async () => {
    await earning.run(new Date(T0.getTime() + 7 * DAY));
    expect(await earning.applyRefund('ORD001', 150_000)).toBe(300);
    expect(await earning.applyRefund('ORD001', 150_000)).toBe(0);
    expect(store.commissions[0]!.status).toBe('REVERSED');
    expect(wallet(ALI)!.availablePoints).toBe(0);
  });
});

describe('partial refunds', () => {
  it('works the points out again on what is left and takes back the difference', async () => {
    setUp({ enabled: true, reward: { type: 'PER_AMOUNT', pointsPer100Etb: 10 } });
    await order('ORD001', 'ALI123', { ...paid, totalCents: 200_000 }); // 200 points
    await earning.run(T0);
    expect(await earning.applyRefund('ORD001', 50_000)).toBe(50); // 1,500 ETB left: 150 points
    expect(await earning.applyRefund('ORD001', 50_000)).toBe(0); // same total again
    expect(store.commissions[0]).toMatchObject({ status: 'PENDING', reversedPoints: 50 });
    await earning.run(new Date(T0.getTime() + 7 * DAY));
    expect(wallet(ALI)).toMatchObject({ pendingPoints: 0, availablePoints: 150 });
    expect(await earning.applyRefund('ORD001', 120_000)).toBe(70); // 800 ETB left: 80 points
    expect(wallet(ALI)).toMatchObject({ availablePoints: 80, totalReversed: 70 });
  });
});
