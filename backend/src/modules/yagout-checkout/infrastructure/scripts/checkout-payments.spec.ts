import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  fakeYagoutEnv,
  fakeYagoutPay,
  type FakeSession,
} from '#modules/yagout-checkout/infrastructure/testing/fake-yagoutpay.js';
import { yagoutSignature } from '#modules/yagout-checkout/infrastructure/webhook-signature.js';

// An in-memory stand-in for the Prisma calls a YagoutPay payment makes, with
// transactions that roll back on error (as in nib-push's push-payments.spec).
const { db, fakePrisma, notify } = vi.hoisted(() => {
  type Row = Record<string, any>;
  const db = {
    attempts: [] as Row[],
    fts: [] as Row[],
    orders: [] as Row[],
    logs: [] as Row[],
  };

  const isOperator = (cond: unknown): cond is Row =>
    Boolean(cond) && Object.getPrototypeOf(cond) === Object.prototype;

  /** As SQL compares: a null column is neither before nor after anything. */
  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, cond]) => {
      if (key === 'OR') return (cond as Row[]).some((option) => matches(row, option));
      const value = row[key];
      if (!isOperator(cond)) return value === cond;
      if ('in' in cond) return cond.in.includes(value);
      if ('not' in cond) return value !== cond.not;
      if (value === null || value === undefined) return false;
      if ('gt' in cond) return value > cond.gt;
      if ('lt' in cond) return value < cond.lt;
      if ('lte' in cond) return value <= cond.lte;
      throw new Error(`The fake does not know ${key}: ${JSON.stringify(cond)}`);
    });

  const updateMany =
    (rows: Row[]) =>
    async ({ where, data }: Row) => {
      let count = 0;
      for (const row of rows.filter((r) => matches(r, where))) {
        for (const [key, value] of Object.entries(data)) if (value !== undefined) row[key] = value;
        count++;
      }
      return { count };
    };

  const copy = (row: Row | undefined) => (row ? { ...row } : null);
  const restore = (rows: Row[], before: Row[]) => rows.splice(0, rows.length, ...before);

  const fakePrisma: Row = {
    directPendingPayment: {
      findUnique: async ({ where }: Row) => {
        const attempt = db.attempts.find((a) => matches(a, where));
        if (!attempt) return null;
        return { ...attempt, order: db.orders.find((o) => o.id === attempt.orderId) };
      },
      findMany: async ({ where, orderBy = {}, take }: Row) => {
        const [[key, direction] = []] = Object.entries(orderBy) as [string, string][];
        const found = db.attempts.filter((a) => matches(a, where)).map((a) => ({ ...a }) as Row);
        if (key) found.sort((a, b) => (a[key] - b[key]) * (direction === 'desc' ? -1 : 1));
        return found.slice(0, take);
      },
      create: async ({ data }: Row) => {
        const row = { createdAt: new Date(), ...data, id: `id-${data.transactionId}` };
        db.attempts.push(row);
        return { ...row };
      },
      updateMany: updateMany(db.attempts),
      count: async ({ where }: Row) => db.attempts.filter((a) => matches(a, where)).length,
    },
    directPaymentFt: {
      findUnique: async ({ where }: Row) => copy(db.fts.find((f) => matches(f, where))),
      create: async ({ data }: Row) => {
        db.fts.push({ ...data });
      },
    },
    order: {
      updateMany: updateMany(db.orders),
      findUnique: async ({ where }: Row) => copy(db.orders.find((o) => matches(o, where))),
    },
    paymentTransaction: {
      upsert: async ({ where, create, update }: Row) => {
        const kept = db.logs.find((l) => matches(l, where));
        if (kept) Object.assign(kept, update);
        else db.logs.push({ ...create });
      },
    },
    // No stock-tracked lines in these orders: delivery has no stock to commit.
    orderItemStockAllocation: { findMany: async () => [] },
    $transaction: async (run: (tx: Row) => Promise<unknown>) => {
      const before = structuredClone({ attempts: db.attempts, fts: db.fts, orders: db.orders });
      try {
        return await run(fakePrisma);
      } catch (error) {
        restore(db.attempts, before.attempts);
        restore(db.fts, before.fts);
        restore(db.orders, before.orders);
        throw error;
      }
    },
  };
  return { db, fakePrisma, notify: vi.fn(async (_transition: unknown) => undefined) };
});

vi.mock('#modules/storefront/infrastructure/scripts/customer-notifications.script.js', () => ({
  customerNotificationsScript: () => ({ notifyPaymentUpdate: notify, notifyOrderUpdate: vi.fn() }),
}));

const { fakeScriptDeps } =
  await import('#modules/gebeya-core/infrastructure/testing/fake-script-deps.js');
const deps = fakeScriptDeps({ prisma: fakePrisma as never });
const { yagoutCheckoutPaymentsScript } = await import('./checkout-payments.script.js');
const { YagoutCheckoutConfigError } = await import('./config.script.js');
const { YagoutApiError, YagoutNetworkError } = await import('./yagout-client.script.js');
const { YagoutRequestError } = await import('#modules/yagout-checkout/domain/yagout-session.js');
const {
  checkOpenCheckouts,
  checkoutView,
  closeStaleCheckouts,
  handleReturn,
  handleWebhook,
  refreshOrderCheckouts,
  startCheckout,
} = yagoutCheckoutPaymentsScript(deps);
const { createAuditLog, auditExternalApiRequest, auditExternalApiResponse, auditExternalApiError } =
  deps;

const REF = 'refabc123xyz';
const ORDER_ID = 'cmorderumu9vf';
const CUSTOMER = '251911223344';
const PAGE = `https://portal.yagoutpay.com/sandbox/checkout/cs_test_${REF}?t=secret`;
const RESULT_PATH = `/pay/yagout/result?ref=${REF}`;
const ORDER = { orderId: ORDER_ID, borrowerId: CUSTOMER };

const input = { ...ORDER, merchantId: 'm1', amount: 250, customerPhone: CUSTOMER };

let yagout: ReturnType<typeof fakeYagoutPay>;
let env: Record<string, string>;

const attempt = (id = 'a1') => db.attempts.find((a) => a.id === id)!;
const order = () => db.orders[0]!;
const auditActions = () => vi.mocked(createAuditLog).mock.calls.map(([entry]) => entry.action);
/** Everything the audit trail was given, to look for what must not be in it. */
const auditTrail = () =>
  JSON.stringify(
    [createAuditLog, auditExternalApiRequest, auditExternalApiResponse].map(
      (audit) => vi.mocked(audit).mock.calls,
    ),
  );

const SECOND = 1_000;
const HOUR = 3_600 * SECOND;
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * SECOND);
const secondsPass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * SECOND);

/**
 * An attempt the customer is paying, last asked about a minute ago, and its
 * session at YagoutPay. Returns the session, for a test to say how it ends.
 */
function openAttempt(
  changes: Record<string, unknown> = {},
  session: Partial<FakeSession> = {},
): FakeSession {
  const row = {
    id: 'a1',
    transactionId: REF,
    ...ORDER,
    merchantId: 'm1',
    amount: 250,
    status: 'AWAITING_PIN',
    statusDesc: null,
    method: 'YAGOUT_CHECKOUT',
    customerPhone: CUSTOMER,
    checkoutUrl: PAGE,
    statusCheckedAt: secondsAgo(60),
    createdAt: secondsAgo(60),
    ...changes,
  };
  db.attempts.push(row);
  return yagout.has(row.transactionId as string, session);
}

const pay = (session: FakeSession) =>
  Object.assign(session, { status: 'completed', paymentMethod: 'TELEBIRR' });

// Every test starts two days after the one before: the client's token and its
// pauses after a failure outlive a test, but not that.
let start = Date.parse('2026-12-30T09:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: (start += 48 * HOUR) });
  for (const rows of Object.values(db)) rows.length = 0;
  db.orders.push({
    id: ORDER_ID,
    status: 'ON_DELIVERY',
    channel: 'TELEGRAM',
    prepaid: false,
    merchant: { name: 'Tony Solomon' },
  });
  vi.clearAllMocks();
  yagout = fakeYagoutPay();
  vi.stubGlobal('fetch', yagout.fetch);
  env = { ...fakeYagoutEnv(), YAGOUTPAY_WEBHOOK_SECRET: 'whsec_test' };
  Object.assign(process.env, env);
});

afterEach(() => {
  for (const name of Object.keys(env)) delete process.env[name];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('startCheckout', () => {
  test('opens a session at YagoutPay, records the attempt and gives our link to it', async () => {
    const started = await startCheckout(input);

    expect(started.transactionRef).toMatch(/^ref[a-z0-9]{9}$/);
    expect(started).toMatchObject({
      status: 'AWAITING_PIN',
      checkoutUrl: `/pay/yagout/${started.transactionRef}`,
    });
    const back = `https://shop.example.et/api/payments/yagout/return/${started.transactionRef}`;
    expect(yagout.calls.at(-1)).toMatchObject({
      method: 'POST',
      path: '/checkout/sessions',
      body: {
        requestId: started.transactionRef,
        amount: 250,
        description: expect.stringMatching(/^Order #\w+$/),
        customerPhone: '0911223344',
        successUrl: back,
        failUrl: back,
        cancelUrl: back,
      },
    });
    expect(db.attempts).toEqual([
      expect.objectContaining({
        transactionId: started.transactionRef,
        orderId: ORDER_ID,
        status: 'AWAITING_PIN',
        method: 'YAGOUT_CHECKOUT',
        amount: 250,
        customerPhone: CUSTOMER,
        checkoutUrl: expect.stringMatching(/^https:\/\/portal\.yagoutpay\.com\//),
        // No money moves there: NIB must not pay the merchant for it.
        sandbox: true,
        statusCheckedAt: new Date(),
      }),
    ]);
    expect(auditActions()).toEqual(['DIRECT_PAYMENT_PUSH_REQUEST']);
  });

  test('the audit trail has no full phone number, no page address and no key', async () => {
    await startCheckout(input);

    const [entry] = vi.mocked(createAuditLog).mock.lastCall!;
    expect(entry.details).toMatchObject({ customerPhone: '2519****3344', sandbox: true });
    const trail = auditTrail();
    expect(trail).toContain('cs_test_');
    // (The actor is the customer's phone by design.)
    expect(trail.replaceAll(`"actorId":"${CUSTOMER}"`, '')).not.toContain('911223344');
    expect(trail).not.toContain('t=secret');
    expect(trail).not.toContain('yp_sk_');
    expect(trail).not.toContain('ypat_');
  });

  test('without its settings nothing is sent or recorded', async () => {
    delete process.env.YAGOUTPAY_CLIENT_SECRET;
    await expect(startCheckout(input)).rejects.toThrow(YagoutCheckoutConfigError);
    expect(yagout.calls).toHaveLength(0);
    expect(db.attempts).toHaveLength(0);
  });

  test('an amount YagoutPay does not take is not sent', async () => {
    await expect(startCheckout({ ...input, amount: 0.5 })).rejects.toThrow(YagoutRequestError);
    expect(yagout.calls).toHaveLength(0);
    expect(db.attempts).toHaveLength(0);
  });

  test('a refusal or no answer records no attempt, and is audited', async () => {
    yagout.state.refuse = {
      status: 400,
      body: { success: false, error: 'invalid_mobile', message: 'Bad number.' },
    };
    await expect(startCheckout(input)).rejects.toThrow(YagoutApiError);
    yagout.state.down = true;
    await expect(startCheckout(input)).rejects.toThrow(YagoutNetworkError);

    expect(db.attempts).toHaveLength(0);
    expect(auditExternalApiError).toHaveBeenCalledTimes(2);
  });
});

describe('checkoutView', () => {
  test('an attempt the customer can pay comes with its page', async () => {
    openAttempt();
    expect(await checkoutView(REF)).toEqual({
      state: 'OPEN',
      amount: 250,
      orderRef: expect.stringMatching(/^#/),
      merchantName: 'Tony Solomon',
      channel: 'TELEGRAM',
      orderPath: null,
      message: null,
      checkoutUrl: PAGE,
    });
  });

  test('a web shop order says which order page to go back to', async () => {
    order().channel = 'WEB';
    openAttempt();
    expect(await checkoutView(REF)).toMatchObject({
      channel: 'WEB',
      orderPath: `/store/orders/${ORDER_ID}`,
    });
  });

  test.each([
    ['past the time it can be paid in', { createdAt: 16 * 60 }, {}],
    ['settled', { status: 'COMPLETED' }, {}],
    ['no longer waiting', { status: 'PENDING' }, {}],
    ['the order was delivered another way', {}, { status: 'DELIVERED' }],
    ['the order was cancelled', {}, { status: 'CANCELLED' }],
  ])('no page to pay on once %s', async (_, { createdAt, ...changes }: any, orderChanges) => {
    openAttempt({ ...changes, ...(createdAt ? { createdAt: secondsAgo(createdAt) } : {}) });
    Object.assign(order(), orderChanges);
    const view = await checkoutView(REF);
    expect(view).not.toBeNull();
    expect(view?.checkoutUrl).toBeNull();
  });

  test.each([
    ['COMPLETED', 'PAID'],
    ['FAILED', 'FAILED'],
    ['PROCESSING', 'REVIEW'],
    ['PENDING', 'OPEN'],
  ])('an attempt that is %s reads as %s', async (status, state) => {
    openAttempt({ status });
    expect((await checkoutView(REF))?.state).toBe(state);
  });

  test('only a failure shows its reason', async () => {
    openAttempt({ status: 'FAILED', statusDesc: 'The payment was cancelled.' });
    expect((await checkoutView(REF))?.message).toBe('The payment was cancelled.');
    Object.assign(attempt(), { status: 'PENDING', statusDesc: 'Check the portal' });
    expect((await checkoutView(REF))?.message).toBeNull();
  });

  test('is null for a reference that is no YagoutPay payment', async () => {
    expect(await checkoutView('refnosuchone')).toBeNull();
    openAttempt({ method: 'USSD_PUSH' });
    expect(await checkoutView(REF)).toBeNull();
    expect(yagout.calls).toHaveLength(0);
  });

  test('looking at it finds a payment made meanwhile', async () => {
    pay(openAttempt());
    expect(await checkoutView(REF)).toMatchObject({ state: 'PAID', checkoutUrl: null });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('while YagoutPay cannot be reached it shows what is known', async () => {
    openAttempt();
    yagout.state.down = true;
    expect(await checkoutView(REF)).toMatchObject({ state: 'OPEN', checkoutUrl: PAGE });
  });
});

describe('handleReturn', () => {
  test('a paid session settles the payment: order delivered, reference kept, customer told', async () => {
    pay(openAttempt());

    const { path } = await handleReturn(REF);

    expect(attempt()).toMatchObject({
      status: 'COMPLETED',
      statusDesc: "Test payment on YagoutPay's sandbox: no money moved.",
      walletType: 'TELEBIRR',
    });
    expect(order().status).toBe('DELIVERED');
    expect(db.fts).toEqual([{ cbsReference: `cs_test_${REF}`, directPendingPaymentId: 'a1' }]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toMatchObject({
      to: 'COMPLETED',
      method: 'YAGOUT_CHECKOUT',
      cbsReference: `cs_test_${REF}`,
      orderDelivered: true,
    });
    expect(auditActions()).toContain('DIRECT_PAYMENT_SUCCESS');
    expect(path).toBe(RESULT_PATH);
  });

  test('an order paid before delivery stays on the way', async () => {
    order().prepaid = true;
    pay(openAttempt());
    await handleReturn(REF);
    expect(attempt().status).toBe('COMPLETED');
    expect(order().status).toBe('ON_DELIVERY');
  });

  test('a web shop customer goes back to their order', async () => {
    order().channel = 'WEB';
    pay(openAttempt());
    expect((await handleReturn(REF)).path).toBe(`/store/orders/${ORDER_ID}`);
  });

  test('coming back proves nothing: a session that is not paid changes nothing', async () => {
    const session = openAttempt();
    for (const status of ['open', 'pending']) {
      session.status = status;
      expect((await handleReturn(REF)).path).toBe(RESULT_PATH);
      secondsPass(2);
    }
    expect(yagout.statusCalls()).toBe(2);
    expect(attempt().status).toBe('AWAITING_PIN');
    expect(order().status).toBe('ON_DELIVERY');
    expect(db.logs).toHaveLength(0);
    expect(notify).not.toHaveBeenCalled();
  });

  test.each([
    ['failed', /didn't go through/],
    ['expired', /wasn't finished in time/],
    ['cancelled', /was cancelled/],
  ])('a session that %s fails the attempt and leaves the order to be paid', async (status, why) => {
    openAttempt({}, { status });

    await handleReturn(REF);

    expect(attempt()).toMatchObject({
      status: 'FAILED',
      statusDesc: expect.stringMatching(why),
    });
    expect(order().status).toBe('ON_DELIVERY');
    expect(db.fts).toHaveLength(0);
    expect(notify.mock.calls[0]![0]).toMatchObject({ to: 'FAILED' });
  });

  test('less than the order goes to an operator', async () => {
    pay(openAttempt({}, { amount: 100 }));

    await handleReturn(REF);

    expect(attempt()).toMatchObject({
      status: 'PROCESSING',
      statusDesc: 'YagoutPay reported 100 paid; 250 was requested.',
    });
    expect(order().status).toBe('ON_DELIVERY');
    expect(auditActions()).toContain('DIRECT_PAYMENT_NEEDS_REVIEW');
  });

  test('coming back twice changes nothing the second time', async () => {
    pay(openAttempt());
    await handleReturn(REF);
    secondsPass(60);
    await handleReturn(REF);

    expect(yagout.statusCalls()).toBe(1);
    expect(db.fts).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('keeps YagoutPay’s answer, without what opens the payment or a full number', async () => {
    pay(
      openAttempt({}, { checkoutUrl: PAGE, formUrl: PAGE, customerPhone: '0911223344', fee: 2.5 }),
    );

    await handleReturn(REF);

    expect(db.logs).toEqual([
      {
        transactionId: REF,
        txnRef: `cs_test_${REF}`,
        paymentType: 'DIRECT',
        status: 'PROCESSED',
        payload: expect.any(String),
      },
    ]);
    expect(JSON.parse(db.logs[0]!.payload)).toEqual({
      outcome: 'SUCCESS',
      session: {
        sessionId: `cs_test_${REF}`,
        requestId: REF,
        amount: 250,
        currency: 'ETB',
        status: 'completed',
        paymentMethod: 'TELEBIRR',
        customerPhone: '0911****3344',
        fee: 2.5,
      },
    });
  });

  test('a failed notification does not fail the customer’s return', async () => {
    pay(openAttempt());
    notify.mockRejectedValueOnce(new Error('telegram is down'));
    expect((await handleReturn(REF)).path).toBe(RESULT_PATH);
    expect(attempt().status).toBe('COMPLETED');
  });

  test('with YagoutPay out of reach the customer still gets their page, and nothing changes', async () => {
    pay(openAttempt());
    yagout.state.down = true;
    expect((await handleReturn(REF)).path).toBe(RESULT_PATH);
    expect(attempt().status).toBe('AWAITING_PIN');

    // Found as soon as YagoutPay answers again.
    yagout.state.down = false;
    secondsPass(30);
    await handleReturn(REF);
    expect(attempt().status).toBe('COMPLETED');
  });

  test('a reference that is no YagoutPay payment gets the general page', async () => {
    expect(await handleReturn('refnosuchone')).toEqual({ path: '/pay/yagout/result' });
    openAttempt({ method: 'USSD_PUSH' });
    expect(await handleReturn(REF)).toEqual({ path: '/pay/yagout/result' });
    expect(yagout.calls).toHaveLength(0);
  });
});

describe('refreshOrderCheckouts', () => {
  test('returns what changed, for the caller to tell the customer', async () => {
    pay(openAttempt());
    expect(await refreshOrderCheckouts(ORDER)).toEqual([
      expect.objectContaining({ to: 'COMPLETED', orderDelivered: true }),
    ]);
    expect(notify).not.toHaveBeenCalled();
  });

  test('asks at most every five seconds, however often the page looks', async () => {
    openAttempt();
    for (let looks = 0; looks < 10; looks++) {
      await refreshOrderCheckouts(ORDER);
      secondsPass(1);
    }
    expect(yagout.statusCalls()).toBe(2);
  });

  test('two pages looking at once ask once', async () => {
    openAttempt();
    await Promise.all([refreshOrderCheckouts(ORDER), refreshOrderCheckouts(ORDER)]);
    expect(yagout.statusCalls()).toBe(1);
  });

  test('a payment that went through after all completes the order', async () => {
    pay(openAttempt({ status: 'FAILED', createdAt: secondsAgo(3 * 3600) }));
    expect(await refreshOrderCheckouts(ORDER)).toEqual([
      expect.objectContaining({ from: 'FAILED', to: 'COMPLETED', needsRefund: null }),
    ]);
    expect(order().status).toBe('DELIVERED');
  });

  test('…and is flagged for a refund when the customer has paid another way by then', async () => {
    order().status = 'DELIVERED';
    db.attempts.push({ id: 'nib', orderId: ORDER_ID, method: 'USSD_PUSH', status: 'COMPLETED' });
    pay(openAttempt({ status: 'FAILED' }));
    expect(await refreshOrderCheckouts(ORDER)).toEqual([
      expect.objectContaining({ to: 'COMPLETED', needsRefund: 'DUPLICATE_PAYMENT' }),
    ]);
    expect(auditActions()).toContain('DIRECT_PAYMENT_NEEDS_REFUND');
  });

  test.each([
    ['settled', { status: 'COMPLETED' }],
    ['with an operator', { status: 'PROCESSING' }],
    ['from before YagoutPay could be asked', { status: 'PENDING', checkoutUrl: null }],
    ['of NIB', { method: 'USSD_PUSH' }],
    ['failed too long ago', { status: 'FAILED', createdAt: 7 * 3600 }],
    ['opened more than a day ago', { status: 'PENDING', createdAt: 25 * 3600 }],
  ])('a payment %s is not asked about', async (_, { createdAt, ...changes }: any) => {
    openAttempt({ ...changes, ...(createdAt ? { createdAt: secondsAgo(createdAt) } : {}) });
    expect(await refreshOrderCheckouts(ORDER)).toEqual([]);
    expect(yagout.statusCalls()).toBe(0);
  });

  test('only this customer’s order is looked at', async () => {
    pay(openAttempt());
    await refreshOrderCheckouts({ ...ORDER, borrowerId: '251911000000' });
    await refreshOrderCheckouts({ ...ORDER, orderId: 'another' });
    expect(yagout.statusCalls()).toBe(0);
  });
});

describe('checkOpenCheckouts', () => {
  const others = (count: number, changes: (n: number) => Record<string, unknown> = () => ({})) =>
    Array.from({ length: count }, (_, n) =>
      openAttempt({
        id: `b${n}`,
        transactionId: `refbackground${n}`,
        orderId: `order${n}`,
        ...changes(n),
      }),
    );

  test('finds the payments of customers who never came back, and tells them', async () => {
    const [first, second] = others(3);
    pay(first!);
    second!.status = 'cancelled';

    expect(await checkOpenCheckouts()).toEqual({
      asked: 3,
      changed: { COMPLETED: 1, FAILED: 1 },
    });
    expect(['b0', 'b1', 'b2'].map((id) => attempt(id).status)).toEqual([
      'COMPLETED',
      'FAILED',
      'AWAITING_PIN',
    ]);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  test('asks less often about payments that are likely over', async () => {
    const asked = (status: string, minutes: number) => ({
      status,
      statusCheckedAt: secondsAgo(minutes * 60),
      createdAt: secondsAgo(3600),
    });
    const due: Record<string, unknown>[] = [asked('PENDING', 6), asked('FAILED', 16)];
    const notDue = [asked('PENDING', 4), asked('FAILED', 14)];
    others(4, (n) => [...due, ...notDue][n]!);

    expect((await checkOpenCheckouts()).asked).toBe(2);
    const paths = yagout.calls.map((c) => c.path).filter((path) => path.includes('background'));
    expect(paths.sort()).toEqual(
      [0, 1].map((n) => `/checkout/sessions/by-request/refbackground${n}`),
    );
  });

  test('leaves alone what YagoutPay cannot be asked about', async () => {
    others(
      3,
      (n) =>
        [
          { checkoutUrl: null, status: 'PENDING' },
          { method: 'USSD_PUSH' },
          { status: 'PENDING', createdAt: secondsAgo(25 * 3600) },
        ][n]!,
    );
    expect(await checkOpenCheckouts()).toEqual({ asked: 0, changed: {} });
    expect(yagout.calls).toHaveLength(0);
  });

  test('stops at the first call without an answer', async () => {
    others(5);
    let tries = 0;
    vi.stubGlobal('fetch', async () => {
      tries++;
      throw new TypeError('fetch failed');
    });
    expect(await checkOpenCheckouts()).toEqual({ asked: 0, changed: {} });
    expect(tries).toBe(1);
  });

  test('one payment YagoutPay does not know does not keep the others waiting', async () => {
    const [unknown, paid] = others(2);
    yagout.sessions.delete(unknown!.requestId);
    pay(paid!);
    expect(await checkOpenCheckouts()).toEqual({ asked: 2, changed: { COMPLETED: 1 } });
    expect(attempt('b0').status).toBe('AWAITING_PIN');
  });

  test('without its settings it does nothing, and does not fail', async () => {
    others(1);
    delete process.env.YAGOUTPAY_CLIENT_ID;
    expect(await checkOpenCheckouts()).toEqual({ asked: 0, changed: {} });
  });
});

describe('closeStaleCheckouts', () => {
  test('stops waiting for YagoutPay attempts past their time, and only those', async () => {
    const old = secondsAgo(15 * 60 + 1);
    openAttempt({ id: 'old', createdAt: old });
    openAttempt({ id: 'young', createdAt: secondsAgo(10 * 60) });
    openAttempt({ id: 'nib', method: 'USSD_PUSH', createdAt: old });

    expect(await closeStaleCheckouts({ orderId: ORDER_ID })).toBe(1);

    expect(['old', 'young', 'nib'].map((id) => attempt(id).status)).toEqual([
      'PENDING',
      'AWAITING_PIN',
      'AWAITING_PIN',
    ]);
    expect(attempt('old').statusDesc).toMatch(/may have left its page/);
  });

  test('one that is paid later is still found', async () => {
    const session = openAttempt({ createdAt: secondsAgo(20 * 60) }, { status: 'pending' });
    await refreshOrderCheckouts(ORDER);
    expect(attempt().status).toBe('PENDING');

    pay(session);
    secondsPass(2 * 3600);
    expect(await checkOpenCheckouts()).toEqual({ asked: 1, changed: { COMPLETED: 1 } });
    expect(order().status).toBe('DELIVERED');
  });
});

describe('handleWebhook', () => {
  /** A delivery as YagoutPay signs it. */
  function event(type: string, data: object = { requestId: REF }, secret = 'whsec_test') {
    const rawBody = JSON.stringify({ id: 'evt_1', type, data });
    const t = String(Math.floor(Date.now() / 1000));
    return { rawBody, signature: `t=${t},v1=${yagoutSignature(rawBody, t, secret)}` };
  }

  test('settles the payment from its status, and tells the customer', async () => {
    pay(openAttempt());
    expect(await handleWebhook(event('payment.succeeded'))).toBe('HANDLED');
    expect(attempt().status).toBe('COMPLETED');
    expect(order().status).toBe('DELIVERED');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('does not wait for the status to be due again', async () => {
    pay(openAttempt({ statusCheckedAt: new Date() }));
    expect(await handleWebhook(event('payment.succeeded'))).toBe('HANDLED');
    expect(attempt().status).toBe('COMPLETED');
  });

  test('what the event says is not enough: YagoutPay has to confirm it, and sends it again', async () => {
    openAttempt({}, { status: 'pending' });
    const said = event('payment.succeeded', { requestId: REF, status: 'completed', amount: 250 });
    expect(await handleWebhook(said)).toBe('NOT_CONFIRMED');
    expect(attempt().status).toBe('AWAITING_PIN');
    expect(order().status).toBe('ON_DELIVERY');
  });

  test('so does one that comes while the status cannot be asked for', async () => {
    pay(openAttempt());
    yagout.state.down = true;
    expect(await handleWebhook(event('payment.succeeded'))).toBe('NOT_CONFIRMED');
    yagout.state.down = false;
    secondsPass(60);
    expect(await handleWebhook(event('payment.succeeded'))).toBe('HANDLED');
    expect(attempt().status).toBe('COMPLETED');
  });

  test('a failure, then the success that YagoutPay may still send', async () => {
    const session = openAttempt({}, { status: 'failed' });
    expect(await handleWebhook(event('payment.failed'))).toBe('HANDLED');
    expect(attempt().status).toBe('FAILED');

    pay(session);
    secondsPass(3600);
    expect(await handleWebhook(event('payment.succeeded'))).toBe('HANDLED');
    expect(attempt().status).toBe('COMPLETED');
    expect(order().status).toBe('DELIVERED');
  });

  test('the same event again changes nothing', async () => {
    pay(openAttempt());
    await handleWebhook(event('payment.succeeded'));
    expect(await handleWebhook(event('payment.succeeded'))).toBe('HANDLED');
    expect(await handleWebhook(event('checkout.completed'))).toBe('HANDLED');
    expect(yagout.statusCalls()).toBe(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('an event without a result yet is taken, and nothing changes', async () => {
    openAttempt({}, { status: 'pending' });
    expect(await handleWebhook(event('payment.pending'))).toBe('HANDLED');
    expect(attempt().status).toBe('AWAITING_PIN');
  });

  test.each([
    ['not signed with our secret', () => event('payment.succeeded', undefined, 'whsec_other')],
    ['with a changed body', () => ({ ...event('payment.succeeded'), rawBody: '{"type":"x"}' })],
    ['without a signature', () => ({ ...event('payment.succeeded'), signature: '' })],
  ])('one %s is refused before anything is looked up', async (_, delivery) => {
    pay(openAttempt());
    expect(await handleWebhook(delivery())).toBe('BAD_SIGNATURE');
    expect(yagout.calls).toHaveLength(0);
    expect(attempt().status).toBe('AWAITING_PIN');
  });

  test.each([
    ['a test from YagoutPay’s portal', 'webhook.test', {}],
    ['a payment that is not ours', 'payment.succeeded', { requestId: 'theirs' }],
    ['a refund', 'refund.succeeded', { requestId: REF }],
  ])('%s is taken and left alone', async (_, type, data) => {
    pay(openAttempt());
    expect(await handleWebhook(event(type, data))).toBe('IGNORED');
    expect(yagout.calls).toHaveLength(0);
  });

  test('without a webhook secret nothing is believed', async () => {
    pay(openAttempt());
    delete process.env.YAGOUTPAY_WEBHOOK_SECRET;
    expect(await handleWebhook(event('payment.succeeded'))).toBe('NOT_SET_UP');
    expect(attempt().status).toBe('AWAITING_PIN');
  });
});
