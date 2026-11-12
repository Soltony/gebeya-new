import { createCipheriv, createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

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
      findUnique: async ({ where }: Row) => {
        const attempt = db.attempts.find((a) => matches(a, where));
        if (!attempt) return null;
        return { ...attempt, order: db.orders.find((o) => o.id === attempt.orderId) };
      },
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
const { YagoutRequestError } = await import('#modules/yagout-checkout/domain/yagout-request.js');
const { decryptYagout, encryptYagout } =
  await import('#modules/yagout-checkout/infrastructure/yagout-crypto.js');
const { checkoutView, closeStaleCheckouts, handleReturn, startCheckout } =
  yagoutCheckoutPaymentsScript(deps);
const { createAuditLog } = deps;

const KEY = 'SjgTPThS1TWrD06ElFjRC3BoIgOXEh/xJ2IC+k+tVVM=';
const MERCHANT = '202507070002';
const POST_URL =
  'https://checkout.yagoutpay.com/ms-transaction-core-1-0/paymentRedirection/checksumGatewayPage';
const ENV = {
  YAGOUTPAY_POST_URL: POST_URL,
  YAGOUTPAY_MERCHANT_ID: MERCHANT,
  YAGOUTPAY_ENCRYPTION_KEY: KEY,
  YAGOUTPAY_CUSTOMER_EMAIL: 'payments@example.et',
  NEXT_PUBLIC_APP_URL: 'https://shop.example.et/',
};

const REF = 'refabc123xyz';
const ORDER_ID = 'cmorderumu9vf';

const input = {
  orderId: ORDER_ID,
  borrowerId: '251911223344',
  merchantId: 'm1',
  amount: 250,
  customerPhone: '251911223344',
};

const GENERIC_PATH = '/pay/yagout/result';

const attempt = () => db.attempts[0]!;
const order = () => db.orders[0]!;
const auditActions = () => vi.mocked(createAuditLog).mock.calls.map(([entry]) => entry.action);

/** An attempt waiting for the customer, as startCheckout leaves it. */
function waitingAttempt(changes: Record<string, unknown> = {}) {
  db.attempts.push({
    id: 'a1',
    transactionId: REF,
    orderId: ORDER_ID,
    borrowerId: '251911223344',
    merchantId: 'm1',
    amount: 250,
    status: 'AWAITING_PIN',
    statusDesc: null,
    method: 'YAGOUT_CHECKOUT',
    customerPhone: '251911223344',
    createdAt: new Date(),
    ...changes,
  });
}

function txnPlain(changes: Partial<Record<string, string>> = {}): string {
  const fields = {
    agId: 'yagout',
    meId: MERCHANT,
    orderNo: REF,
    amount: '250.00',
    country: 'ETH',
    currency: 'ETB',
    date: '2026-10-30',
    time: '09:56:23',
    agRef: '2058501746006825776',
    pgRef: 'AG_20261030_70701b7a0bffdb44a880',
    status: 'Successful',
    code: '0',
    message: 'Successful',
    ...changes,
  };
  return Object.values(fields).join('|');
}

/** What YagoutPay's page posts back: me_id in plain text, the rest encrypted. */
function returned(changes: Partial<Record<string, string>> = {}, outcome = 'success') {
  return {
    outcome,
    me_id: MERCHANT,
    txn_response: encryptYagout(txnPlain(changes), KEY),
    pg_details: encryptYagout('67ee846571e740418d688c3f|YAGOUTPAY_MIDDLEWARE|WA|7', KEY),
    fraud_details: encryptYagout('|NA|', KEY),
  };
}

beforeEach(() => {
  db.attempts.length = 0;
  db.fts.length = 0;
  db.orders.length = 0;
  db.logs.length = 0;
  db.orders.push({
    id: ORDER_ID,
    status: 'ON_DELIVERY',
    channel: 'TELEGRAM',
    prepaid: false,
    merchant: { name: 'Tony Solomon' },
  });
  notify.mockClear();
  vi.mocked(createAuditLog).mockClear();
  Object.assign(process.env, ENV);
});

afterEach(() => {
  for (const name of [...Object.keys(ENV), 'YAGOUTPAY_PHONE_FORMAT']) delete process.env[name];
});

describe('startCheckout', () => {
  test('records the attempt and points to the hand-off page, sending nothing itself', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const started = await startCheckout(input);

    expect(started.status).toBe('AWAITING_PIN');
    expect(started.transactionRef).toMatch(/^ref[a-z0-9]{9}$/);
    expect(started.checkoutUrl).toBe(`/pay/yagout/${started.transactionRef}`);
    expect(attempt()).toMatchObject({
      transactionId: started.transactionRef,
      orderId: ORDER_ID,
      status: 'AWAITING_PIN',
      method: 'YAGOUT_CHECKOUT',
      amount: 250,
      customerPhone: '251911223344',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(auditActions()).toEqual(['DIRECT_PAYMENT_PUSH_REQUEST']);
    vi.unstubAllGlobals();
  });

  test('never audits the phone in full', async () => {
    await startCheckout(input);
    // (The actor is the customer's phone by design; the details never hold it in full.)
    const [entry] = vi.mocked(createAuditLog).mock.lastCall!;
    expect(entry.details).toMatchObject({ customerPhone: '2519****3344' });
    const [, request] = vi.mocked(deps.auditExternalApiRequest).mock.lastCall!;
    expect(request.body).toMatchObject({ mobileNo: '2519****3344' });
    expect(JSON.stringify(request)).not.toContain('911223344');
  });

  test('without its settings nothing is recorded', async () => {
    delete process.env.YAGOUTPAY_POST_URL;
    await expect(startCheckout(input)).rejects.toThrow(YagoutCheckoutConfigError);
    expect(db.attempts).toHaveLength(0);
  });

  test('a request that cannot be built records nothing', async () => {
    await expect(startCheckout({ ...input, customerPhone: 'not a phone' })).rejects.toThrow(
      YagoutRequestError,
    );
    await expect(startCheckout({ ...input, amount: 0 })).rejects.toThrow(YagoutRequestError);
    expect(db.attempts).toHaveLength(0);
  });
});

describe('checkoutView', () => {
  test('an attempt the customer can pay comes with the signed form', async () => {
    waitingAttempt();

    const view = await checkoutView(REF);

    expect(view).toMatchObject({
      state: 'OPEN',
      amount: 250,
      orderRef: expect.stringMatching(/^#/),
      merchantName: 'Tony Solomon',
      channel: 'TELEGRAM',
      orderPath: null,
      message: null,
    });
    expect(view?.form?.postUrl).toBe(POST_URL);
    expect(view?.form?.fields.me_id).toBe(MERCHANT);

    const plain = decryptYagout(view!.form!.fields.merchant_request, KEY);
    expect(plain.split('~')[0]).toBe(
      `yagout|${MERCHANT}|${REF}|250.00|ETH|ETB|SALE|` +
        'https://shop.example.et/api/payments/yagout/return/success|' +
        'https://shop.example.et/api/payments/yagout/return/failure|WEB',
    );
    expect(plain.split('~')[1]).toBe('|||');
    expect(plain.split('~')[3]).toBe('|payments@example.et|0911223344||Y');

    const digest = createHash('sha256').update(`${MERCHANT}~${REF}~250.00~ETH~ETB`).digest('hex');
    expect(decryptYagout(view!.form!.fields.hash, KEY)).toBe(digest);
  });

  test('the same attempt always gives the same form, so reopening the page is safe', async () => {
    waitingAttempt();
    const first = await checkoutView(REF);
    const second = await checkoutView(REF);
    expect(second?.form).toEqual(first?.form);
  });

  test('the phone format comes from the settings', async () => {
    process.env.YAGOUTPAY_PHONE_FORMAT = 'international';
    waitingAttempt();
    const view = await checkoutView(REF);
    expect(decryptYagout(view!.form!.fields.merchant_request, KEY).split('~')[3]).toBe(
      '|payments@example.et|251911223344||Y',
    );
  });

  test('a web shop order says which order page to go back to', async () => {
    order().channel = 'WEB';
    waitingAttempt();
    expect(await checkoutView(REF)).toMatchObject({
      channel: 'WEB',
      orderPath: `/store/orders/${ORDER_ID}`,
    });
  });

  test.each([
    ['past the in-flight window', { createdAt: new Date(Date.now() - 16 * 60 * 1000) }, {}],
    ['already settled', { status: 'COMPLETED' }, {}],
    ['no longer waiting', { status: 'PENDING' }, {}],
    ['the order was delivered another way', {}, { status: 'DELIVERED' }],
    ['the order was cancelled', {}, { status: 'CANCELLED' }],
  ])('no form to post once %s', async (_, attemptChanges, orderChanges) => {
    waitingAttempt(attemptChanges);
    Object.assign(order(), orderChanges);
    const view = await checkoutView(REF);
    expect(view).not.toBeNull();
    expect(view?.form).toBeNull();
  });

  test.each([
    ['COMPLETED', 'PAID'],
    ['FAILED', 'FAILED'],
    ['PROCESSING', 'REVIEW'],
    ['PENDING', 'OPEN'],
  ])('an attempt that is %s reads as %s', async (status, state) => {
    waitingAttempt({ status });
    expect((await checkoutView(REF))?.state).toBe(state);
  });

  test('only a failure shows its reason', async () => {
    waitingAttempt({ status: 'FAILED', statusDesc: 'Insufficient balance' });
    expect((await checkoutView(REF))?.message).toBe('Insufficient balance');
    attempt().status = 'PENDING';
    attempt().statusDesc = 'Check the portal';
    expect((await checkoutView(REF))?.message).toBeNull();
  });

  test('is null for a reference that is no YagoutPay payment', async () => {
    expect(await checkoutView('refnosuchone')).toBeNull();
    waitingAttempt({ method: 'USSD_PUSH' });
    expect(await checkoutView(REF)).toBeNull();
  });

  test('settings that broke since the attempt started mean no form, not an error', async () => {
    waitingAttempt();
    process.env.YAGOUTPAY_ENCRYPTION_KEY = 'short';
    expect((await checkoutView(REF))?.form).toBeNull();
  });
});

describe('handleReturn', () => {
  test('a success settles the payment: order delivered, reference kept, customer told', async () => {
    waitingAttempt();

    const { path } = await handleReturn(returned());

    expect(attempt()).toMatchObject({ status: 'COMPLETED', statusDesc: 'Successful' });
    expect(order().status).toBe('DELIVERED');
    expect(db.fts).toEqual([
      { cbsReference: 'AG_20261030_70701b7a0bffdb44a880', directPendingPaymentId: 'a1' },
    ]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toMatchObject({
      to: 'COMPLETED',
      method: 'YAGOUT_CHECKOUT',
      cbsReference: 'AG_20261030_70701b7a0bffdb44a880',
      orderDelivered: true,
    });
    expect(auditActions()).toContain('DIRECT_PAYMENT_SUCCESS');
    expect(path).toBe(`/pay/yagout/result?ref=${REF}`);
  });

  test('a real return’s extra field stays out of what people see, and in the log', async () => {
    waitingAttempt();

    await handleReturn(returned({ message: 'Successful|2.01' }));

    expect(attempt()).toMatchObject({ status: 'COMPLETED', statusDesc: 'Successful' });
    expect(JSON.parse(db.logs[0]!.payload).sections.txn_response.extra).toEqual(['2.01']);
  });

  test('a web shop customer goes back to their order', async () => {
    order().channel = 'WEB';
    waitingAttempt();
    expect((await handleReturn(returned())).path).toBe(`/store/orders/${ORDER_ID}`);
  });

  test('YagoutPay’s fee on top still completes the order, and is logged', async () => {
    waitingAttempt();

    await handleReturn(returned({ amount: '252.50' }));

    expect(attempt().status).toBe('COMPLETED');
    expect(order().status).toBe('DELIVERED');
    expect(JSON.parse(db.logs[0]!.payload)).toMatchObject({ gatewayAmount: '252.50', fee: 2.5 });
  });

  test('less than the order goes to an operator', async () => {
    waitingAttempt();

    await handleReturn(returned({ amount: '100.00' }));

    expect(attempt().status).toBe('PROCESSING');
    expect(attempt().statusDesc).toBe('YagoutPay reported 100.00 paid; 250 was requested.');
    expect(order().status).toBe('ON_DELIVERY');
    expect(auditActions()).toContain('DIRECT_PAYMENT_NEEDS_REVIEW');
  });

  test('a declined payment fails the attempt and leaves the order on delivery', async () => {
    waitingAttempt();

    await handleReturn(
      returned({ status: 'Failed', code: '1', message: 'Insufficient balance' }, 'failure'),
    );

    expect(attempt()).toMatchObject({ status: 'FAILED', statusDesc: 'Insufficient balance' });
    expect(order().status).toBe('ON_DELIVERY');
    expect(db.fts).toHaveLength(0);
    expect(notify.mock.calls[0]![0]).toMatchObject({ to: 'FAILED' });
  });

  test('which URL was called decides nothing: only the decrypted result does', async () => {
    waitingAttempt();
    await handleReturn(returned({ status: 'Failed', code: '1', message: 'No' }, 'success'));
    expect(attempt().status).toBe('FAILED');

    db.attempts.length = 0;
    waitingAttempt();
    await handleReturn(returned({}, 'failure'));
    expect(attempt().status).toBe('COMPLETED');
  });

  test('a result that is not final leaves the payment open for an operator', async () => {
    waitingAttempt();

    await handleReturn(returned({ status: 'Pending', code: '', message: 'Waiting' }));

    expect(attempt().status).toBe('PENDING');
    expect(attempt().statusDesc).toMatch(/not a final result.*Check the YagoutPay portal/);
    expect(order().status).toBe('ON_DELIVERY');
    expect(notify).not.toHaveBeenCalled();
  });

  test('the browser posting it twice changes nothing the second time', async () => {
    waitingAttempt();
    const post = returned();

    await handleReturn(post);
    await handleReturn(post);

    expect(attempt().status).toBe('COMPLETED');
    expect(db.fts).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('a success after a failure goes to an operator, as with the bank', async () => {
    waitingAttempt({ status: 'FAILED' });
    await handleReturn(returned());
    expect(attempt().status).toBe('PROCESSING');
    expect(order().status).toBe('ON_DELIVERY');
  });

  test('a late success still settles an attempt closed without a result', async () => {
    waitingAttempt({ status: 'PENDING' });
    await handleReturn(returned());
    expect(attempt().status).toBe('COMPLETED');
    expect(order().status).toBe('DELIVERED');
  });

  test('keeps every section it can read in the payment log', async () => {
    waitingAttempt();
    await handleReturn({ ...returned(), other_details: 'not encrypted with our key' });
    const log = db.logs[0]!;
    expect(log).toMatchObject({
      transactionId: REF,
      txnRef: 'AG_20261030_70701b7a0bffdb44a880',
      paymentType: 'DIRECT',
      status: 'PROCESSED',
    });
    const { sections, outcome, returnedTo } = JSON.parse(log.payload);
    expect(outcome).toBe('SUCCESS');
    expect(returnedTo).toBe('success');
    expect(sections.pg_details).toBe('67ee846571e740418d688c3f|YAGOUTPAY_MIDDLEWARE|WA|7');
    expect(sections.other_details).toBeUndefined();
    expect(attempt().status).toBe('COMPLETED');
  });

  test('a failed notification does not fail the customer’s return', async () => {
    waitingAttempt();
    notify.mockRejectedValueOnce(new Error('telegram is down'));
    expect((await handleReturn(returned())).path).toBe(`/pay/yagout/result?ref=${REF}`);
    expect(attempt().status).toBe('COMPLETED');
  });

  describe('anyone can post here: nothing counts unless it is ours', () => {
    const untouched = () => {
      expect(attempt().status).toBe('AWAITING_PIN');
      expect(order().status).toBe('ON_DELIVERY');
      expect(db.logs).toHaveLength(0);
      expect(notify).not.toHaveBeenCalled();
    };

    test.each([
      ['no txn_response', { outcome: 'success' }],
      ['not base64 of anything', { outcome: 'success', txn_response: 'garbage' }],
      [
        'encrypted with another key',
        {
          outcome: 'success',
          txn_response: encryptYagout(txnPlain(), Buffer.alloc(32, 7).toString('base64')),
        },
      ],
      ['not a result', { outcome: 'success', txn_response: encryptYagout('hello', KEY) }],
      ['another merchant’s result', returned({ meId: '202505060003' })],
      ['another aggregator’s result', returned({ agId: 'other' })],
    ])('%s: ignored, and sent to the same page as anything unusable', async (_, post) => {
      waitingAttempt();
      expect(await handleReturn(post as never)).toEqual({ path: GENERIC_PATH });
      untouched();
    });

    test('a result for no attempt of ours is ignored', async () => {
      waitingAttempt();
      expect(await handleReturn(returned({ orderNo: 'refnosuchone' }))).toEqual({
        path: GENERIC_PATH,
      });
      untouched();
    });

    test('a result naming an NIB attempt is ignored', async () => {
      waitingAttempt({ method: 'USSD_PUSH' });
      expect(await handleReturn(returned())).toEqual({ path: GENERIC_PATH });
      untouched();
    });

    test('broken settings ignore the post rather than fail it', async () => {
      waitingAttempt();
      delete process.env.YAGOUTPAY_ENCRYPTION_KEY;
      expect(await handleReturn(returned())).toEqual({ path: GENERIC_PATH });
      untouched();
    });

    /**
     * The real attack: the customer's browser carries the ciphertext, and AES-CBC
     * without a signature lets them rewrite a block with no key. Rewriting
     * "Failed" into "Successful" garbles the block before it, so it must not pass.
     */
    test('a "Failed" rewritten to "Successful" without the key does not pay the order', async () => {
      waitingAttempt();
      // A reference of the length that puts "|Failed" at the start of a block, so
      // only the reference is garbled and every field separator stays in place.
      const head = txnPlain({ pgRef: '', status: '' }).split('||')[0]!;
      const length = 32 + ((16 - ((head.length + 1 + 32) % 16)) % 16);
      const pgRef = `AG_20261030_${'a'.repeat(length - 12)}`;
      const plain = txnPlain({ pgRef, status: 'Failed', code: '1', message: 'Declined by bank' });
      const start = plain.indexOf('|Failed');
      expect(start % 16).toBe(0);

      const iv = Buffer.from('0123456789abcdef', 'utf8');
      const cipher = createCipheriv('aes-256-cbc', Buffer.from(KEY, 'base64'), iv);
      const bytes = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const want = Buffer.from('|Successful|0|De', 'utf8');
      const have = Buffer.from(plain.slice(start, start + 16), 'utf8');
      for (let i = 0; i < 16; i++) bytes[start - 16 + i]! ^= have[i]! ^ want[i]!;
      const forged = bytes.toString('base64');

      // The rewrite worked: it now says "Successful" with code 0, behind a garbled reference.
      const opened = decryptYagout(forged, KEY);
      expect(opened).toContain('|Successful|0|De');
      expect(opened).not.toContain(pgRef);

      await handleReturn({ outcome: 'success', txn_response: forged });

      expect(attempt().status).toBe('PROCESSING');
      expect(order().status).toBe('ON_DELIVERY');
      expect(db.fts).toHaveLength(0);
    });
  });
});

describe('closeStaleCheckouts', () => {
  test('closes only YagoutPay attempts still waiting past the in-flight window', async () => {
    const now = new Date('2026-10-30T10:00:00Z');
    const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);
    db.attempts.push(
      {
        id: 'old',
        method: 'YAGOUT_CHECKOUT',
        status: 'AWAITING_PIN',
        orderId: ORDER_ID,
        createdAt: ago(901),
      },
      {
        id: 'young',
        method: 'YAGOUT_CHECKOUT',
        status: 'AWAITING_PIN',
        orderId: ORDER_ID,
        createdAt: ago(600),
      },
      {
        id: 'nib',
        method: 'USSD_PUSH',
        status: 'AWAITING_PIN',
        orderId: ORDER_ID,
        createdAt: ago(901),
      },
    );

    expect(await closeStaleCheckouts({ orderId: ORDER_ID }, now)).toBe(1);

    const status = Object.fromEntries(db.attempts.map((a) => [a.id, a.status]));
    expect(status).toEqual({ old: 'PENDING', young: 'AWAITING_PIN', nib: 'AWAITING_PIN' });
    expect(db.attempts[0]!.statusDesc).toMatch(/may have left its page/);
  });
});
