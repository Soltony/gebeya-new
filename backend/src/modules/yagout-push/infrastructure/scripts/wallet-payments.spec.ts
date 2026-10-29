import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// An in-memory stand-in for the Prisma calls a wallet payment makes, with
// transactions that roll back on error (as in nib-push's push-payments.spec).
const { db, fakePrisma, notify } = vi.hoisted(() => {
  type Row = Record<string, any>;
  const db = {
    attempts: [] as Row[],
    fts: [] as Row[],
    orders: [] as Row[],
    logs: [] as Row[],
  };

  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, cond]) => {
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        if ('in' in cond) return cond.in.includes(row[key]);
        if ('not' in cond) return row[key] !== cond.not;
        if ('gte' in cond) return row[key] >= cond.gte;
        if ('lt' in cond) return row[key] < cond.lt;
      }
      return row[key] === cond;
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

  const fakePrisma: Row = {
    directPendingPayment: {
      findUnique: async ({ where }: Row) => copy(db.attempts.find((a) => matches(a, where))),
      findMany: async ({ where }: Row) =>
        db.attempts.filter((a) => matches(a, where)).map((a) => ({ ...a })),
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
      upsert: async ({ create }: Row) => {
        db.logs.push({ ...create });
      },
    },
    // No stock-tracked lines in these orders: delivery has no stock to commit.
    orderItemStockAllocation: { findMany: async () => [] },
    $transaction: async (run: (tx: Row) => Promise<unknown>) => {
      const snapshot = JSON.parse(
        JSON.stringify({ attempts: db.attempts, fts: db.fts, orders: db.orders }),
      );
      try {
        return await run(fakePrisma);
      } catch (error) {
        db.attempts.splice(0, db.attempts.length, ...snapshot.attempts);
        db.fts.splice(0, db.fts.length, ...snapshot.fts);
        db.orders.splice(0, db.orders.length, ...snapshot.orders);
        throw error;
      }
    },
  };
  return { db, fakePrisma, notify: vi.fn(async () => undefined) };
});

vi.mock('#modules/storefront/infrastructure/scripts/customer-notifications.script.js', () => ({
  customerNotificationsScript: () => ({ notifyPaymentUpdate: notify, notifyOrderUpdate: vi.fn() }),
}));

const { fakeScriptDeps } =
  await import('#modules/gebeya-core/infrastructure/testing/fake-script-deps.js');
const deps = fakeScriptDeps({ prisma: fakePrisma as never });
const { yagoutWalletPaymentsScript } = await import('./wallet-payments.script.js');
const { YagoutPushConfigError } = await import('./config.script.js');
const { decryptYagout, encryptYagout } =
  await import('#modules/yagout-push/infrastructure/yagout-crypto.js');
const { closeStaleWalletRequests, startWalletPayment } = yagoutWalletPaymentsScript(deps);
const { createAuditLog } = deps;

const KEY = 'SjgTPThS1TWrD06ElFjRC3BoIgOXEh/xJ2IC+k+tVVM=';
const API_URL = 'https://uat.example.test/ms-transaction-core-1-0/apiRedirection/apiIntegration';
const ENV = {
  YAGOUTPAY_API_URL: API_URL,
  YAGOUTPAY_MERCHANT_ID: '202505060003',
  YAGOUTPAY_ENCRYPTION_KEY: KEY,
};

const input = {
  orderId: 'order1',
  borrowerId: '251911223344',
  merchantId: 'm1',
  amount: 250,
  customerPhone: '251911223344',
  wallet: 'telebirr',
  merchantName: 'Tony Solomon',
  description: 'Order #UMU9VF',
  channel: 'TELEGRAM',
};

type Sent = { url: string; body: { merchantId: string; merchantRequest: string }; plain: any };

/** What the stubbed endpoint received, decrypted. */
let sent: Sent[] = [];

/**
 * Stubs YagoutPay: `reply` gets the decrypted request and returns the
 * decrypted response (encrypted here as YagoutPay would), a raw Response, or throws.
 */
function stubYagout(reply: (plain: any) => unknown | Response | Promise<unknown | Response>) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const plain = JSON.parse(decryptYagout(body.merchantRequest, KEY));
    sent.push({ url, body, plain });
    const out = await reply(plain);
    if (out instanceof Response) return out;
    return new Response(
      JSON.stringify({
        merchantId: '202505060003',
        status: 'Success',
        statusMessage: 'No Error',
        response: encryptYagout(JSON.stringify(out), KEY),
      }),
      { status: 200 },
    );
  });
}

function txnResponse(plain: any, changes: Record<string, string> = {}) {
  return {
    txn_response: {
      ag_id: 'yagout',
      me_id: '202505060003',
      order_no: plain.txn_details.orderNo,
      amount: plain.txn_details.amount,
      country: 'ETH',
      currency: 'ETB',
      txn_date: '2026-10-29',
      txn_time: '10:00:00',
      ag_ref: '2058701746715046364',
      pg_ref: 'AG_20261029_70404212c3018f132baf',
      status: 'Successful',
      res_code: '0',
      res_message: 'Successful',
      ...changes,
    },
    pg_details: {
      pg_id: '67ee846571e740418d688c3f',
      pg_name: 'YAGOUTPAY_MIDDLEWARE',
      paymode: 'WA',
    },
  };
}

const attempt = () => db.attempts[0]!;
const order = () => db.orders[0]!;
const auditActions = () => vi.mocked(createAuditLog).mock.calls.map(([entry]) => entry.action);

beforeEach(() => {
  db.attempts.length = 0;
  db.fts.length = 0;
  db.orders.length = 0;
  db.logs.length = 0;
  db.orders.push({ id: 'order1', status: 'ON_DELIVERY' });
  sent = [];
  notify.mockClear();
  vi.mocked(createAuditLog).mockClear();
  Object.assign(process.env, ENV);
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of [...Object.keys(ENV), 'YAGOUTPAY_WALLETS', 'YAGOUTPAY_PHONE_FORMAT']) {
    delete process.env[name];
  }
});

describe('startWalletPayment', () => {
  test('sends the documented request and records the attempt while the customer approves', async () => {
    let approve!: () => void;
    const approved = new Promise<void>((resolve) => (approve = resolve));
    stubYagout(async (plain) => {
      await approved;
      return txnResponse(plain);
    });

    const result = await startWalletPayment(input);

    expect(result.status).toBe('AWAITING_PIN');
    expect(attempt()).toMatchObject({
      transactionId: result.transactionRef,
      status: 'AWAITING_PIN',
      method: 'YAGOUT_PUSH',
      walletType: 'telebirr',
      customerPhone: '251911223344',
      amount: 250,
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const [{ url, body, plain }] = sent as [Sent];
    expect(url).toBe(API_URL);
    expect(body.merchantId).toBe('202505060003');
    expect(plain.txn_details).toMatchObject({
      agId: 'yagout',
      meId: '202505060003',
      orderNo: result.transactionRef,
      amount: '250.00',
      channel: 'API',
    });
    expect(plain.cust_details.mobileNumber).toBe('911223344');
    expect(plain.pg_details).toEqual({
      pg_Id: '67ee846571e740418d688c3f',
      paymode: 'WA',
      scheme_Id: '7',
      wallet_type: 'telebirr',
    });
    expect(plain.other_details).toMatchObject({
      udf1: 'Order #UMU9VF',
      udf2: 'Tony Solomon',
      udf3: 'TELEGRAM',
    });

    approve();
    const transition = await result.settled;

    expect(transition).toMatchObject({
      method: 'YAGOUT_PUSH',
      from: 'AWAITING_PIN',
      to: 'COMPLETED',
      orderDelivered: true,
      cbsReference: 'AG_20261029_70404212c3018f132baf',
    });
    expect(attempt().status).toBe('COMPLETED');
    expect(db.fts).toEqual([
      { cbsReference: 'AG_20261029_70404212c3018f132baf', directPendingPaymentId: attempt().id },
    ]);
    expect(order().status).toBe('DELIVERED');
    expect(notify).toHaveBeenCalledWith(transition);
    expect(auditActions()).toEqual(['DIRECT_PAYMENT_PUSH_REQUEST', 'DIRECT_PAYMENT_SUCCESS']);
    expect(db.logs[0]).toMatchObject({
      transactionId: result.transactionRef,
      txnRef: 'AG_20261029_70404212c3018f132baf',
      paymentType: 'DIRECT',
      status: 'PROCESSED',
    });
  });

  test('a declined payment fails the attempt and leaves the order on delivery', async () => {
    stubYagout((plain) =>
      txnResponse(plain, { status: 'Failed', res_code: '1', res_message: 'Insufficient balance' }),
    );

    const transition = await (await startWalletPayment(input)).settled;

    expect(transition).toMatchObject({ to: 'FAILED', statusDesc: 'Insufficient balance' });
    expect(attempt()).toMatchObject({ status: 'FAILED', statusDesc: 'Insufficient balance' });
    expect(order().status).toBe('ON_DELIVERY');
    expect(db.fts).toEqual([]);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('an amount other than the one requested goes to an operator', async () => {
    stubYagout((plain) => txnResponse(plain, { amount: '25.00' }));

    const transition = await (await startWalletPayment(input)).settled;

    expect(transition?.to).toBe('PROCESSING');
    expect(order().status).toBe('ON_DELIVERY');
  });

  test('no answer in time leaves the attempt open for an operator', async () => {
    stubYagout(() => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });

    expect(await (await startWalletPayment(input)).settled).toBeNull();

    expect(attempt().status).toBe('PENDING');
    expect(attempt().statusDesc).toMatch(/^No answer from YagoutPay \(.*no answer in time\)/);
    expect(attempt().statusDesc).toMatch(/Check the YagoutPay portal/);
    expect(order().status).toBe('ON_DELIVERY');
    expect(notify).not.toHaveBeenCalled();
  });

  test('a request that never left (DNS, refused, TLS) fails, so the customer can try again', async () => {
    stubYagout(() => {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }),
      });
    });

    const transition = await (await startWalletPayment(input)).settled;

    expect(transition).toMatchObject({
      to: 'FAILED',
      statusDesc: 'The payment service could not be reached. Please try again.',
    });
  });

  test('a server fault leaves the attempt open: the wallet may have been asked', async () => {
    stubYagout(() => new Response('upstream timed out', { status: 504 }));

    expect(await (await startWalletPayment(input)).settled).toBeNull();
    expect(attempt()).toMatchObject({ status: 'PENDING' });
    expect(attempt().statusDesc).toMatch(/HTTP 504/);
  });

  test('a refused request fails with YagoutPay’s reason', async () => {
    stubYagout(
      () =>
        new Response(JSON.stringify({ status: 'Failure', statusMessage: 'Invalid merchant' }), {
          status: 200,
        }),
    );

    const transition = await (await startWalletPayment(input)).settled;

    expect(transition).toMatchObject({
      to: 'FAILED',
      statusDesc: 'YagoutPay refused the request: Invalid merchant',
    });
  });

  test('an answer about another order changes nothing but the note', async () => {
    stubYagout((plain) => txnResponse(plain, { order_no: 'refsomeoneelse' }));

    expect(await (await startWalletPayment(input)).settled).toBeNull();
    expect(attempt().status).toBe('PENDING');
    expect(order().status).toBe('ON_DELIVERY');
  });

  test('the phone format and wallets come from the settings', async () => {
    process.env.YAGOUTPAY_PHONE_FORMAT = 'international';
    process.env.YAGOUTPAY_WALLETS = 'mpesa';
    stubYagout((plain) => txnResponse(plain));

    await (
      await startWalletPayment({ ...input, wallet: 'mpesa' })
    ).settled;
    expect(sent[0]!.plain.cust_details.mobileNumber).toBe('251911223344');
    expect(sent[0]!.plain.pg_details.wallet_type).toBe('mpesa');

    await expect(startWalletPayment(input)).rejects.toBeInstanceOf(YagoutPushConfigError);
  });

  test('without its settings nothing is recorded or sent', async () => {
    delete process.env.YAGOUTPAY_ENCRYPTION_KEY;
    stubYagout((plain) => txnResponse(plain));

    await expect(startWalletPayment(input)).rejects.toBeInstanceOf(YagoutPushConfigError);
    expect(db.attempts).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('closeStaleWalletRequests', () => {
  test('closes only wallet requests still waiting past the in-flight window', async () => {
    const now = new Date('2026-10-29T10:00:00Z');
    const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);
    db.attempts.push(
      {
        id: 'old',
        method: 'YAGOUT_PUSH',
        status: 'AWAITING_PIN',
        orderId: 'order1',
        createdAt: ago(300),
      },
      {
        id: 'young',
        method: 'YAGOUT_PUSH',
        status: 'AWAITING_PIN',
        orderId: 'order1',
        createdAt: ago(60),
      },
      {
        id: 'nib',
        method: 'USSD_PUSH',
        status: 'AWAITING_PIN',
        orderId: 'order1',
        createdAt: ago(300),
      },
    );

    expect(await closeStaleWalletRequests({ orderId: 'order1' }, now)).toBe(1);

    const status = Object.fromEntries(db.attempts.map((a) => [a.id, a.status]));
    expect(status).toEqual({ old: 'PENDING', young: 'AWAITING_PIN', nib: 'AWAITING_PIN' });
    expect(db.attempts[0]!.statusDesc).toMatch(/request was interrupted/);
  });
});
