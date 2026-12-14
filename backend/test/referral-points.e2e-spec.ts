import { randomInt, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { EarningService } from '#modules/referrals/application/earning.service.js';
import { freshIp, unique, useApi, type ApiClient } from './support/api.js';

/**
 * The referral program and Points & Rewards end to end, over HTTP on the whole
 * app and a real SQL Server (row locks, unique indexes, raw reconciliation
 * queries), on every channel:
 *
 *   staff  — earning rules, points settings and an adjustment, each approved
 *            by a second person; the overview, the report, reconciliation and
 *            Discount Settlements;
 *   web    — affiliate A registers; buyer B orders with A's code; A earns,
 *            spends points (partial, retried, cancelled, two at once, all of
 *            an order) and confirms a points-only order with the SMS code;
 *   tg     — B's Telegram account (development bypass) sees the same wallet
 *            and orders with A's code;
 *   mini   — A in the super-app mini app (development bypass) sees the same wallet.
 *
 * Run (see docs/referral-points/06-testing.md): DATABASE_URL must name a
 * throwaway database (…_e2e); E2E_AFFILIATE_PHONE = DEV_BORROWER_ID (2519…),
 * ALLOW_MINIAPP_BYPASS=true, ALLOW_SMS_BYPASS=true, TELEGRAM_DEV_BYPASS_USER_ID.
 */

const api = useApi();
const PASSWORD = 'E2e!Passw0rd-7';

type Db = PrismaService['client'];
let db: Db;
let maker: ApiClient;
let checker: ApiClient;
let shop: { merchantId: string; itemId: string; categoryId: string };

/** 9 digits starting with 9: "0" + it is local, "251" + it is the customer id. */
const nineDigits = () => `9${String(randomInt(10_000_000, 99_999_999))}`;
const AFFILIATE = process.env.E2E_AFFILIATE_PHONE ?? `251${nineDigits()}`;
const BUYER = `251${nineDigits()}`;
const local = (customerId: string) => `0${customerId.slice(3)}`;
const TG_USER = process.env.TELEGRAM_DEV_BYPASS_USER_ID;

async function staffUser(roleName: string) {
  const role = await db.role.findUniqueOrThrow({ where: { name: roleName } });
  const phone = `09${String(randomInt(10_000_000, 99_999_999))}`;
  await db.user.create({
    data: {
      fullName: `E2E ${roleName}`,
      email: `${unique('e2e')}@example.com`,
      phoneNumber: phone,
      password: await bcrypt.hash(PASSWORD, 10),
      passwordChangeRequired: false,
      status: 'Active',
      roleId: role.id,
      createdBy: 'e2e',
      updatedBy: 'e2e',
    },
  });
  return api.as(phone, PASSWORD);
}

/** A web shop session for a phone (the SMS bypass returns the code). */
async function shopper(customerId: string) {
  const clientIp = freshIp();
  const otp = await api.call<{ devCode?: string }>('POST', '/api/v1/shopper-auth/otp', {
    body: { phone: local(customerId) },
    clientIp,
  });
  expect(otp.status, JSON.stringify(otp.body)).toBe(200);
  expect(otp.body.data.devCode, 'ALLOW_SMS_BYPASS must be on').toBeTruthy();
  const verified = await api.call<{ tokens: { accessToken: string } }>(
    'POST',
    '/api/v1/shopper-auth/verify',
    { body: { phone: local(customerId), code: otp.body.data.devCode }, clientIp },
  );
  expect(verified.status, JSON.stringify(verified.body)).toBe(200);
  const token = verified.body.data.tokens.accessToken;
  const call =
    (method: string) =>
    <T = unknown>(path: string, body?: unknown) =>
      api.call<T>(method, path, { token, body, clientIp });
  return { get: call('GET'), post: call('POST') };
}

/** Approves a pending change as the checker. */
async function approve(changeId: string) {
  const reply = await checker.post(`/api/v1/change-requests/${changeId}/decision`, {
    approved: true,
  });
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
}

interface Wallet {
  availablePoints: number;
  pendingPoints: number;
  reservedPoints: number;
  totalEarned: number;
  totalRedeemed: number;
}
const CART = () => ({ items: [{ itemId: shop.itemId, quantity: 1, optionSelections: [] }] });

let affiliate: Awaited<ReturnType<typeof shopper>>;
let buyer: Awaited<ReturnType<typeof shopper>>;
/** A customer given points by an adjustment, who spends them with "Buy now" and on Telegram. */
const CUSTOMER = `251${nineDigits()}`;
let customer: Awaited<ReturnType<typeof shopper>> | undefined;
let code = '';
let buyerOrderId = '';
let minRedemption = 100;

async function walletOf(client: Awaited<ReturnType<typeof shopper>>): Promise<Wallet> {
  const reply = await client.get<{ points: Wallet }>('/api/v1/storefront/earn');
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  return reply.body.data.points;
}

beforeAll(async () => {
  db = api.app.get(PrismaService).client;
  // A failed earlier run may have left changes waiting; a new one could not be submitted.
  await db.pendingChange.updateMany({
    where: {
      entityType: { in: ['ReferralRuleSet', 'PointsConfiguration', 'PointsAdjustment'] },
      status: 'PENDING',
    },
    data: { status: 'REJECTED', rejectionReason: 'Superseded by an e2e run' },
  });
  maker = await staffUser('Super Admin');
  checker = await staffUser('Approver');

  const category = await db.productCategory.create({ data: { name: unique('E2E category ') } });
  const merchant = await db.merchant.create({
    data: {
      name: unique('E2E Shop '),
      status: 'ACTIVE',
      accountNumber: String(randomInt(1_000_000_000, 9_999_999_999)),
    },
  });
  const item = await db.item.create({
    data: {
      merchantId: merchant.id,
      categoryId: category.id,
      name: 'E2E kettle',
      price: 1000,
      sellingOption: 'BOTH',
      status: 'ACTIVE',
      requiresMerchantAvailabilityConfirmation: false,
      trackInventory: false,
    },
  });
  shop = { merchantId: merchant.id, itemId: item.id, categoryId: category.id };
  // Self-registration needs a bank account linked to the phone.
  await db.phoneAccount.create({
    data: {
      phoneNumber: AFFILIATE,
      accountNumber: String(randomInt(1_000_000_000, 9_999_999_999)),
      isActive: true,
    },
  });
});

describe('referral program and Points & Rewards, end to end', () => {
  it('applies earning rules and points settings only after a second person approves them', async () => {
    // Values other than the ones in force, so a change is never "nothing has changed".
    const rulesInForce = await maker.get<{ rules: { minEligibleAmount?: number | null } | null }>(
      '/api/v1/referrals/rules',
    );
    expect(rulesInForce.status, JSON.stringify(rulesInForce.body)).toBe(200);
    const minEligibleAmount = rulesInForce.body.data.rules?.minEligibleAmount === 1.25 ? 1.5 : 1.25;
    const pointsInForce = await maker.get<{
      config: { settings: { minRedemptionPoints?: number } | null } | null;
    }>('/api/v1/points/overview');
    expect(pointsInForce.status, JSON.stringify(pointsInForce.body)).toBe(200);

    const rules = await maker.put<{ id: string; summary: string[] }>('/api/v1/referrals/rules', {
      config: {
        enabled: true,
        paymentTypes: { direct: true, bnpl: true },
        reward: { type: 'PER_AMOUNT', pointsPer100Etb: 10 },
        minPointsPerOrder: null,
        maxPointsPerOrder: null,
        minEligibleAmount,
        holdDays: 0,
        monthlyCapPoints: null,
        budgetPoints: null,
        maxReferredOrdersPerAffiliatePerDay: null,
        selfRegistration: { enabled: true, minRepaidLoans: 0, blockIfOverdue: true },
      },
      note: 'e2e',
    });
    expect(rules.status, JSON.stringify(rules.body)).toBe(200);
    const own = await maker.post(`/api/v1/change-requests/${rules.body.data.id}/decision`, {
      approved: true,
    });
    expect(own.status).toBeGreaterThanOrEqual(400); // the maker can't approve their own change
    await approve(rules.body.data.id);

    minRedemption =
      pointsInForce.body.data.config?.settings?.minRedemptionPoints === 100 ? 120 : 100;
    const config = await maker.put<{ id: string }>('/api/v1/points/config', {
      config: {
        ratePoints: 10,
        rateBirrCents: 100,
        redemptionEnabled: true,
        minRedemptionPoints: minRedemption,
        maxRedemptionPercent: 100,
      },
    });
    expect(config.status, JSON.stringify(config.body)).toBe(200);
    await approve(config.body.data.id);

    const overview = await maker.get<{ config: { settings: { redemptionEnabled: boolean } } }>(
      '/api/v1/points/overview',
    );
    expect(overview.body.data.config.settings.redemptionEnabled).toBe(true);
  });

  it('lets a customer register on the web shop and refuses their own code', async () => {
    affiliate = await shopper(AFFILIATE);
    const registered = await affiliate.post<{ code: string }>('/api/v1/storefront/earn/register');
    expect(registered.status, JSON.stringify(registered.body)).toBe(200);
    code = registered.body.data.code;
    expect(code).toMatch(/^[A-Z0-9]{4,16}$/);

    const own = await affiliate.post('/api/v1/storefront/earn/validate-code', { code });
    expect(own.status).toBe(403);
  });

  it('records the code on the buyer’s order and earns the affiliate points once it is paid and delivered', async () => {
    buyer = await shopper(BUYER);
    const checked = await buyer.post<{ affiliateName: string }>(
      '/api/v1/storefront/earn/validate-code',
      { code: code.toLowerCase() },
    );
    expect(checked.status, JSON.stringify(checked.body)).toBe(200);

    const placed = await buyer.post<{ id: string; paymentType: string }>(
      '/api/v1/storefront/orders',
      { ...CART(), referralCode: code },
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    buyerOrderId = placed.body.data.id;
    const referral = await db.orderReferral.findUniqueOrThrow({ where: { orderId: buyerOrderId } });
    expect(referral).toMatchObject({ codeUsed: code, status: 'ATTRIBUTED', paymentType: 'DIRECT' });

    // The customer pays on delivery (NIB USSD push): paid means delivered.
    await db.directPendingPayment.create({
      data: {
        transactionId: randomUUID(),
        orderId: buyerOrderId,
        borrowerId: BUYER,
        merchantId: shop.merchantId,
        amount: 1000,
        status: 'COMPLETED',
      },
    });
    await db.order.update({ where: { id: buyerOrderId }, data: { status: 'DELIVERED' } });

    // Delivered and paid: staff see it waiting for nothing but the earnings run,
    // and whether that run comes on this server.
    const waiting = await maker.get<{
      rows: Array<{ orderId: string; waitingFor: string }>;
      earningsJob: { state: string; everyMinutes: number };
    }>(`/api/v1/referrals/orders?search=${buyerOrderId}`);
    expect(waiting.status, JSON.stringify(waiting.body)).toBe(200);
    expect(waiting.body.data.rows).toEqual([
      expect.objectContaining({ orderId: buyerOrderId, waitingFor: 'EARNINGS_RUN' }),
    ]);
    // ON where background jobs run; this runner switches them off (JOBS_ENABLED=false).
    expect(waiting.body.data.earningsJob).toMatchObject({
      state: expect.stringMatching(/^(ON|OFF)$/),
      everyMinutes: 5,
    });
    const overview = await maker.get<{
      earnings: { unprocessed: number; job: { state: string } };
    }>('/api/v1/referrals/overview');
    expect(overview.body.data.earnings.unprocessed).toEqual(expect.any(Number));
    expect(overview.body.data.earnings.job.state).toBe(waiting.body.data.earningsJob.state);

    // The jobs need no setting: registered although GEBEYA_JOBS is empty here.
    const compliance = await maker.get<{ jobs: Array<{ name: string }> }>(
      '/api/v1/compliance/overview',
    );
    expect(compliance.status, JSON.stringify(compliance.body)).toBe(200);
    expect(compliance.body.data.jobs.map((j) => j.name)).toEqual(
      expect.arrayContaining([
        'gebeya:referral-earnings',
        'gebeya:points-redemptions',
        'gebeya:points-reconciliation',
      ]),
    );

    // "Process now" (staff, audited) earns it: points pending for the return window (0 days here).
    const processed = await maker.post<{ earned: number; errors: number }>(
      '/api/v1/referrals/earnings/run',
    );
    expect(processed.status, JSON.stringify(processed.body)).toBe(200);
    expect(processed.body.data.earned).toBeGreaterThanOrEqual(1);
    expect(
      await db.orderReferral.findUniqueOrThrow({ where: { orderId: buyerOrderId } }),
    ).toMatchObject({ status: 'EARNED' });
    const earning = api.app.get(EarningService);
    await earning.run(new Date(Date.now() + 1000)); // the window has passed: available

    const commission = await db.referralCommission.findUniqueOrThrow({
      where: { orderId: buyerOrderId },
    });
    // 10 points per 100 ETB paid: 1,000 ETB → 100 points.
    expect(commission).toMatchObject({ points: 100, status: 'AVAILABLE' });
    expect(await walletOf(affiliate)).toMatchObject({ availablePoints: 100, totalEarned: 100 });
  });

  it('adds points by an approved manual adjustment', async () => {
    const adjustment = await maker.post<{ id: string }>('/api/v1/points/adjustments', {
      phone: local(AFFILIATE),
      points: 10_000,
      reason: 'e2e goodwill',
    });
    expect(adjustment.status, JSON.stringify(adjustment.body)).toBe(201);
    expect((await walletOf(affiliate)).availablePoints).toBe(100); // not before approval
    await approve(adjustment.body.data.id);
    expect((await walletOf(affiliate)).availablePoints).toBe(10_100);
  });

  it('takes points off last, once per request id, and gives them back on cancellation', async () => {
    const quote = await affiliate.post<{
      totalAmount: number;
      pointsDiscount: number;
      points: { available: number; applied: { points: number } | null };
    }>('/api/v1/storefront/orders/customer-quote', { ...CART(), redeemPoints: 500 });
    expect(quote.status, JSON.stringify(quote.body)).toBe(200);
    expect(quote.body.data).toMatchObject({
      totalAmount: 950,
      pointsDiscount: 50,
      points: { available: 10_100, applied: { points: 500 } },
    });

    const requestId = `e2e-${randomUUID()}`;
    const first = await affiliate.post<{ id: string; paymentType: string }>(
      '/api/v1/storefront/orders',
      { ...CART(), redeemPoints: 500, requestId },
    );
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await affiliate.post<{ id: string }>('/api/v1/storefront/orders', {
      ...CART(),
      redeemPoints: 500,
      requestId,
    });
    expect(again.body.data.id).toBe(first.body.data.id);

    const orderId = first.body.data.id;
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order).toMatchObject({ totalAmount: 950, paymentType: 'DIRECT' });
    const loyalty = await db.orderItemDiscount.findMany({
      where: { orderItem: { orderId }, type: 'LOYALTY_POINTS' },
    });
    expect(loyalty).toEqual([expect.objectContaining({ scope: 'BANK', value: 500, amount: 50 })]);
    expect(await walletOf(affiliate)).toMatchObject({
      availablePoints: 9600,
      reservedPoints: 500,
    });

    const cancelled = await affiliate.post(`/api/v1/storefront/orders/${orderId}/cancel`, {
      reason: 'e2e',
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(await walletOf(affiliate)).toMatchObject({
      availablePoints: 10_100,
      reservedPoints: 0,
    });
  });

  it('never spends the same points twice, even on two orders placed at once', async () => {
    const place = () =>
      affiliate.post<{ id: string; paymentType: string; status: string }>(
        '/api/v1/storefront/orders',
        { ...CART(), redeemPoints: 10_000, requestId: `e2e-${randomUUID()}` },
      );
    const started = Date.now();
    const replies = await Promise.all([place(), place()]);
    const elapsed = Date.now() - started;
    const placed = replies.filter((r) => r.status === 201);
    const refused = replies.filter((r) => r.status !== 201);
    expect(placed, JSON.stringify(replies.map((r) => r.body))).toHaveLength(1);
    // Refused because the points are taken: not as the victim of a deadlock
    // (CONCURRENCY_CONFLICT), which SQL Server takes seconds to notice.
    expect(refused[0]!.status).toBe(409);
    expect(refused[0]!.body.error?.code, JSON.stringify(refused[0]!.body)).toBe('CONFLICT');
    expect(elapsed).toBeLessThan(4_500);
    // 10,000 points = 1,000 ETB: the whole order, so nothing to pay.
    expect(placed[0]!.body.data.paymentType).toBe('POINTS');
    expect(await walletOf(affiliate)).toMatchObject({
      availablePoints: 100,
      reservedPoints: 10_000,
    });
    buyerOrderId = placed[0]!.body.data.id; // reused below: the points-only order
  });

  it('completes an order paid entirely with points with the delivery code', async () => {
    const orderId = buyerOrderId;
    const pay = await affiliate.post(`/api/v1/storefront/orders/${orderId}/pay`, {});
    expect(pay.status).toBeGreaterThanOrEqual(400); // nothing to pay

    const sent = await affiliate.post<{ devCode?: string }>(
      `/api/v1/storefront/orders/${orderId}/delivery-code`,
    );
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const wrong = await affiliate.post(`/api/v1/storefront/orders/${orderId}/confirm-delivery`, {
      code: '000000',
    });
    expect(wrong.status).toBe(400);
    const confirmed = await affiliate.post<{ status: string; pointsOnly: boolean }>(
      `/api/v1/storefront/orders/${orderId}/confirm-delivery`,
      { code: sent.body.data.devCode },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body.data).toMatchObject({ status: 'DELIVERED', pointsOnly: true });

    expect(await walletOf(affiliate)).toMatchObject({
      availablePoints: 100,
      reservedPoints: 0,
      totalRedeemed: 10_000,
    });
    const redemption = await db.pointsRedemption.findUniqueOrThrow({ where: { orderId } });
    expect(redemption).toMatchObject({ status: 'REDEEMED', points: 10_000, paymentType: 'POINTS' });
  });

  it('owes the merchant the points through Discount Settlements', async () => {
    const lines = await maker.get<{ items: Array<{ orderId: string; amount: number }> }>(
      `/api/v1/discount-settlements/lines?view=DUE&discountRuleId=LOYALTY_POINTS&merchantId=${shop.merchantId}`,
    );
    expect(lines.status, JSON.stringify(lines.body)).toBe(200);
    const due = lines.body.data.items.filter((r) => r.orderId === buyerOrderId);
    expect(due.reduce((sum, r) => sum + Math.round(r.amount * 100), 0)).toBe(100_000);
  });

  it('shows staff the program, the referred orders and a clean reconciliation', async () => {
    const overview = await maker.get<{
      program: { open: boolean };
      affiliates: { ACTIVE: number };
    }>('/api/v1/referrals/overview');
    expect(overview.status, JSON.stringify(overview.body)).toBe(200);
    expect(overview.body.data.program.open).toBe(true);
    expect(overview.body.data.affiliates.ACTIVE).toBeGreaterThanOrEqual(1);

    const report = await maker.get<{
      rows: Array<{ status: string; codeUsed: string; commission: { points: number } | null }>;
    }>(`/api/v1/referrals/orders?search=${code}`);
    expect(report.status, JSON.stringify(report.body)).toBe(200);
    expect(report.body.data.rows).toContainEqual(
      expect.objectContaining({
        status: 'EARNED',
        codeUsed: code,
        commission: expect.objectContaining({ points: 100 }),
      }),
    );

    const reconciliation = await maker.post<{ ok: boolean }>('/api/v1/points/reconciliation');
    expect(reconciliation.status, JSON.stringify(reconciliation.body)).toBe(200);
    expect(reconciliation.body.data, JSON.stringify(reconciliation.body.data)).toMatchObject({
      ok: true,
    });

    const mine = await affiliate.get<{ rows: Array<{ state: string; points: number }> }>(
      '/api/v1/storefront/earn/orders',
    );
    expect(mine.body.data.rows).toContainEqual(
      expect.objectContaining({ state: 'AVAILABLE', points: 100 }),
    );
    expect(JSON.stringify(mine.body.data)).not.toContain(BUYER);
  });

  it.runIf(TG_USER)('gives a Telegram customer the same wallet and code at checkout', async () => {
    await db.telegramUser.upsert({
      where: { telegramUserId: TG_USER! },
      update: { borrowerId: BUYER, phoneLinkedAt: new Date() },
      create: { telegramUserId: TG_USER!, borrowerId: BUYER, phoneLinkedAt: new Date() },
    });
    const earn = await api.call<{ referral: { open: boolean }; points: Wallet }>(
      'GET',
      '/api/v1/tg/earn',
    );
    expect(earn.status, JSON.stringify(earn.body)).toBe(200);
    expect(earn.body.data.referral.open).toBe(true);

    const quote = await api.call<{ quote: { points: { available: number } | null } }>(
      'POST',
      '/api/v1/tg/orders/quote',
      { body: CART() },
    );
    expect(quote.status, JSON.stringify(quote.body)).toBe(200);
    expect(quote.body.data.quote.points).toMatchObject({ available: 0 });

    const placed = await api.call<{ order: { id: string } }>('POST', '/api/v1/tg/orders', {
      body: { ...CART(), referralCode: code },
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const referral = await db.orderReferral.findUniqueOrThrow({
      where: { orderId: placed.body.data.order.id },
    });
    expect(referral).toMatchObject({ codeUsed: code, customerId: BUYER });
    // Not delivered yet: staff see it waiting for the delivery.
    const report = await maker.get<{ rows: Array<{ waitingFor: string }> }>(
      `/api/v1/referrals/orders?search=${placed.body.data.order.id}`,
    );
    expect(report.body.data.rows).toEqual([expect.objectContaining({ waitingFor: 'DELIVERY' })]);
  });

  it('tells anyone, signed in or not, that the program is running', async () => {
    const program = await api.call<{ open: boolean; redemptionEnabled: boolean }>(
      'GET',
      '/api/v1/storefront/earn/program',
    );
    expect(program.status, JSON.stringify(program.body)).toBe(200);
    expect(program.body.data).toEqual({ open: true, redemptionEnabled: true });
  });

  it('takes a referral code and points with "Buy now", and the rest is paid at once', async (ctx) => {
    const item = await api.call<{ paymentMethods: unknown[] }>(
      'GET',
      `/api/v1/storefront/catalog/${shop.itemId}`,
    );
    // "Buy now" pays online: NIB USSD push or YagoutPay must be configured.
    if (!item.body.data.paymentMethods?.length) ctx.skip();

    customer = await shopper(CUSTOMER);
    const adjustment = await maker.post<{ id: string }>('/api/v1/points/adjustments', {
      phone: local(CUSTOMER),
      points: 30_000,
      reason: 'e2e buy now',
    });
    expect(adjustment.status, JSON.stringify(adjustment.body)).toBe(201);
    await approve(adjustment.body.data.id);

    const placed = await customer.post<{ id: string; paymentType: string; prepaid: boolean }>(
      '/api/v1/storefront/orders',
      {
        ...CART(),
        referralCode: code,
        redeemPoints: 2_000,
        requestId: `e2e-${randomUUID()}`,
        payNow: true,
      },
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    expect(placed.body.data).toMatchObject({ paymentType: 'DIRECT', prepaid: true });
    const orderId = placed.body.data.id;
    // 2,000 points = 200 ETB off last: 800 ETB is paid now.
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      totalAmount: 800,
      paymentType: 'DIRECT',
      prepaid: true,
    });
    expect(await db.orderReferral.findUniqueOrThrow({ where: { orderId } })).toMatchObject({
      codeUsed: code,
      customerId: CUSTOMER,
    });
    expect(await walletOf(customer)).toMatchObject({
      availablePoints: 28_000,
      reservedPoints: 2_000,
    });

    // Paid entirely with points, "Buy now" has nothing to pay: confirmed with the code.
    const allPoints = await customer.post<{ id: string; paymentType: string; prepaid: boolean }>(
      '/api/v1/storefront/orders',
      { ...CART(), redeemPoints: 10_000, requestId: `e2e-${randomUUID()}`, payNow: true },
    );
    expect(allPoints.status, JSON.stringify(allPoints.body)).toBe(201);
    expect(allPoints.body.data).toMatchObject({ paymentType: 'POINTS', prepaid: false });
    const pay = await customer.post(`/api/v1/storefront/orders/${allPoints.body.data.id}/pay`, {});
    expect(pay.status).toBeGreaterThanOrEqual(400);
    expect(await walletOf(customer)).toMatchObject({
      availablePoints: 18_000,
      reservedPoints: 12_000,
    });
  });

  it.runIf(TG_USER)(
    'spends points on Telegram: partly (given back on cancelling) and on a whole order',
    async (ctx) => {
      if (!customer) return ctx.skip(); // the customer with points (above)
      const wallet = customer;
      await db.telegramUser.upsert({
        where: { telegramUserId: TG_USER! },
        update: { borrowerId: CUSTOMER, phoneLinkedAt: new Date() },
        create: { telegramUserId: TG_USER!, borrowerId: CUSTOMER, phoneLinkedAt: new Date() },
      });
      const before = await walletOf(wallet);

      const quote = await api.call<{
        quote: { totalAmount: number; pointsDiscount: number; points: { available: number } };
      }>('POST', '/api/v1/tg/orders/quote', { body: { ...CART(), redeemPoints: 1_000 } });
      expect(quote.status, JSON.stringify(quote.body)).toBe(200);
      expect(quote.body.data.quote).toMatchObject({
        totalAmount: 900,
        pointsDiscount: 100,
        points: { available: before.availablePoints },
      });

      const partly = await api.call<{ order: { id: string; paymentType: string } }>(
        'POST',
        '/api/v1/tg/orders',
        { body: { ...CART(), redeemPoints: 1_000, requestId: `e2e-${randomUUID()}` } },
      );
      expect(partly.status, JSON.stringify(partly.body)).toBe(201);
      const partlyId = partly.body.data.order.id;
      expect(await walletOf(wallet)).toMatchObject({
        availablePoints: before.availablePoints - 1_000,
        reservedPoints: before.reservedPoints + 1_000,
      });
      const cancelled = await api.call('POST', `/api/v1/tg/orders/${partlyId}/cancel`, {
        body: { reason: 'e2e' },
      });
      expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
      expect(await walletOf(wallet)).toMatchObject({
        availablePoints: before.availablePoints,
        reservedPoints: before.reservedPoints,
      });

      const whole = await api.call<{ order: { id: string; paymentType: string } }>(
        'POST',
        '/api/v1/tg/orders',
        { body: { ...CART(), redeemPoints: 10_000, requestId: `e2e-${randomUUID()}` } },
      );
      expect(whole.status, JSON.stringify(whole.body)).toBe(201);
      expect(whole.body.data.order.paymentType).toBe('POINTS');
      const wholeId = whole.body.data.order.id;
      const sent = await api.call<{ devCode?: string }>(
        'POST',
        `/api/v1/tg/orders/${wholeId}/delivery-code`,
      );
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      const confirmed = await api.call<{ order: { status: string; pointsOnly: boolean } }>(
        'POST',
        `/api/v1/tg/orders/${wholeId}/confirm-delivery`,
        { body: { code: sent.body.data.devCode } },
      );
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      expect(confirmed.body.data.order).toMatchObject({ status: 'DELIVERED', pointsOnly: true });
      expect(await walletOf(wallet)).toMatchObject({
        availablePoints: before.availablePoints - 10_000,
        reservedPoints: before.reservedPoints,
        totalRedeemed: before.totalRedeemed + 10_000,
      });

      // Every wallet still agrees with its ledger and its orders.
      const reconciliation = await maker.post<{ ok: boolean }>('/api/v1/points/reconciliation');
      expect(reconciliation.body.data, JSON.stringify(reconciliation.body.data)).toMatchObject({
        ok: true,
      });
    },
  );

  it.runIf(process.env.E2E_AFFILIATE_PHONE && process.env.ALLOW_MINIAPP_BYPASS === 'true')(
    'gives the affiliate the same wallet in the super-app mini app',
    async () => {
      const connected = await api.call<{ tokens: { accessToken: string } }>(
        'POST',
        '/api/v1/borrower-auth/dev-connect',
      );
      expect(connected.status, JSON.stringify(connected.body)).toBe(200);
      const token = connected.body.data.tokens.accessToken;
      const points = await api.call<Wallet>('GET', '/api/v1/points/me', { token });
      expect(points.status, JSON.stringify(points.body)).toBe(200);
      expect(points.body.data).toMatchObject({ availablePoints: 100, totalRedeemed: 10_000 });

      const quote = await api.call<{ totalAmount: number; points: { available: number } }>(
        'POST',
        '/api/v1/bnpl/quote',
        { token, body: { ...CART(), paymentType: 'DIRECT' } },
      );
      expect(quote.status, JSON.stringify(quote.body)).toBe(200);
      expect(quote.body.data).toMatchObject({ totalAmount: 1000, points: { available: 100 } });
    },
  );

  it.runIf(TG_USER && process.env.ALLOW_MINIAPP_BYPASS === 'true')(
    'places orders of different customers at the same moment on every channel, without deadlocks',
    async () => {
      // Each order's transaction inserts its lines and then reads them back
      // (stock): on a small OrderItem table SQL Server used to scan it there,
      // and two orders placed together deadlocked.
      await db.telegramUser.upsert({
        where: { telegramUserId: TG_USER! },
        update: { borrowerId: BUYER, phoneLinkedAt: new Date() },
        create: { telegramUserId: TG_USER!, borrowerId: BUYER, phoneLinkedAt: new Date() },
      });
      const connected = await api.call<{ tokens: { accessToken: string } }>(
        'POST',
        '/api/v1/borrower-auth/dev-connect',
      );
      expect(connected.status, JSON.stringify(connected.body)).toBe(200);
      const miniToken = connected.body.data.tokens.accessToken;
      // New web customers: each phone may place 5 web orders in 10 minutes.
      const webCustomers = await Promise.all([1, 2, 3].map(() => shopper(`251${nineDigits()}`)));

      const web = (cart: ReturnType<typeof CART>) =>
        webCustomers.map((c) => c.post<{ id: string }>('/api/v1/storefront/orders', cart));
      const mini = (cart: ReturnType<typeof CART>) =>
        api.call<{ id: string }>('POST', '/api/v1/bnpl/orders', {
          token: miniToken,
          body: {
            borrowerId: AFFILIATE,
            merchantId: shop.merchantId,
            items: cart.items,
            paymentType: 'DIRECT',
          },
        });
      const telegram = (cart: ReturnType<typeof CART>) =>
        api.call<{ order: { id: string } }>('POST', '/api/v1/tg/orders', { body: cart });

      let started = Date.now();
      const replies = await Promise.all([...web(CART()), telegram(CART()), mini(CART())]);
      expect(
        replies.map((r) => r.status),
        JSON.stringify(replies.map((r) => r.body)),
      ).toEqual([201, 201, 201, 201, 201]);
      expect(Date.now() - started).toBeLessThan(4_500);

      // A stock-tracked item with 2 left: four orders at once (web and the mini
      // app) place exactly two.
      const location = await db.stockLocation.create({
        data: { name: 'E2E shop floor', merchantId: shop.merchantId, status: 'ACTIVE' },
      });
      const tracked = await db.item.create({
        data: {
          merchantId: shop.merchantId,
          categoryId: shop.categoryId,
          name: 'E2E tracked kettle',
          price: 500,
          sellingOption: 'BOTH',
          status: 'ACTIVE',
          requiresMerchantAvailabilityConfirmation: false,
          trackInventory: true,
        },
      });
      const level = await db.combinationInventoryLevel.create({
        data: {
          itemId: tracked.id,
          locationId: location.id,
          combinationKey: '',
          optionValueIds: '[]',
          quantityOnHand: 2,
        },
      });
      started = Date.now();
      const trackedCart = { items: [{ itemId: tracked.id, quantity: 1, optionSelections: [] }] };
      const stocked = await Promise.all([...web(trackedCart), mini(trackedCart)]);
      const statuses = stocked.map((r) => r.status);
      expect(
        statuses.filter((s) => s === 201),
        JSON.stringify(stocked.map((r) => r.body)),
      ).toHaveLength(2);
      // The others are refused for the stock, never as a deadlock's victim.
      for (const refused of stocked.filter((r) => r.status !== 201)) {
        expect(refused.status, JSON.stringify(refused.body)).toBe(409);
        expect(refused.body.error?.code ?? 'CONFLICT').not.toBe('CONCURRENCY_CONFLICT');
      }
      expect(Date.now() - started).toBeLessThan(4_500);
      expect(
        await db.combinationInventoryLevel.findUniqueOrThrow({ where: { id: level.id } }),
      ).toMatchObject({ quantityOnHand: 2, reservedQuantity: 2 });
    },
  );
});
