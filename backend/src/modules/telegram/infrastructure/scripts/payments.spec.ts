import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// Just enough Prisma for choosing how an order is paid.
const { db, fakePrisma } = vi.hoisted(() => {
  type Row = Record<string, any>;
  const db = { attempts: [] as Row[], orders: [] as Row[] };
  const fakePrisma: Row = {
    order: {
      findFirst: async ({ where }: Row) => {
        const order = db.orders.find((o) => o.id === where.id && o.borrowerId === where.borrowerId);
        return order ? { ...order } : null;
      },
    },
    directPendingPayment: {
      findMany: async ({ where }: Row) =>
        db.attempts
          .filter((a) => a.orderId === where.orderId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((a) => ({ ...a })),
      create: async ({ data }: Row) => {
        const row = { createdAt: new Date(), ...data, id: `id-${data.transactionId}` };
        db.attempts.push(row);
        return { ...row };
      },
      updateMany: async () => ({ count: 0 }),
    },
  };
  return { db, fakePrisma };
});

vi.mock('#modules/storefront/infrastructure/scripts/customer-notifications.script.js', () => ({
  customerNotificationsScript: () => ({ notifyPaymentUpdate: vi.fn(), notifyOrderUpdate: vi.fn() }),
}));

const { fakeScriptDeps } =
  await import('#modules/gebeya-core/infrastructure/testing/fake-script-deps.js');
const { telegramPaymentsScript } = await import('./payments.script.js');
const { payTelegramOrder } = telegramPaymentsScript(
  fakeScriptDeps({ prisma: fakePrisma as never }),
);

const YAGOUT_ENV = {
  YAGOUTPAY_API_URL: 'https://uat.example.test/apiIntegration',
  YAGOUTPAY_MERCHANT_ID: '202505060003',
  YAGOUTPAY_ENCRYPTION_KEY: 'SjgTPThS1TWrD06ElFjRC3BoIgOXEh/xJ2IC+k+tVVM=',
};
const NIB_ENV = ['NIB_PUSH_BASE_URL', 'NIB_PUSH_USERNAME', 'NIB_PUSH_PASSWORD', 'NIB_PUSH_COMPANY'];

const customer = { borrowerId: '251911223344' };
const pay = (method?: string) => payTelegramOrder(customer, 'order1', {}, { method });

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e as { status: number; message: string },
  );
  expect(error).not.toBeNull();
  return { status: error!.status, message: error!.message };
}

beforeEach(() => {
  db.attempts.length = 0;
  db.orders.length = 0;
  db.orders.push({
    id: 'order1',
    borrowerId: '251911223344',
    status: 'ON_DELIVERY',
    paymentType: 'DIRECT',
    totalAmount: 250,
    merchantId: 'm1',
    merchant: { name: 'Tony Solomon', accountNumber: '7000101737506' },
  });
  for (const name of NIB_ENV) delete process.env[name];
  Object.assign(process.env, YAGOUT_ENV);
  // The wallet request waits for the customer; these tests only look at what starts it.
  vi.stubGlobal('fetch', () => new Promise(() => {}));
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of Object.keys(YAGOUT_ENV)) delete process.env[name];
});

describe('payTelegramOrder: choosing how to pay', () => {
  test('a chosen wallet sends a YagoutPay request for the order total', async () => {
    await pay('telebirr');

    expect(db.attempts).toHaveLength(1);
    expect(db.attempts[0]).toMatchObject({
      orderId: 'order1',
      method: 'YAGOUT_PUSH',
      walletType: 'telebirr',
      status: 'AWAITING_PIN',
      amount: 250,
    });
  });

  test('a method that is not configured is refused', async () => {
    expect(await refusal(pay('nib'))).toEqual({
      status: 400,
      message: 'This way of paying is not available. Please choose another one.',
    });
    expect(await refusal(pay('paypal'))).toMatchObject({ status: 400 });
  });

  test('without a method, NIB is assumed; when only wallets exist the customer must choose', async () => {
    expect(await refusal(pay())).toEqual({
      status: 400,
      message: 'Please choose how you want to pay.',
    });
  });

  test('nothing configured means paying online is unavailable', async () => {
    for (const name of Object.keys(YAGOUT_ENV)) delete process.env[name];
    expect(await refusal(pay('telebirr'))).toMatchObject({ status: 503 });
  });

  test('while a wallet request waits for the customer, no other payment starts', async () => {
    db.attempts.push({
      orderId: 'order1',
      method: 'YAGOUT_PUSH',
      walletType: 'mpesa',
      status: 'AWAITING_PIN',
      createdAt: new Date(Date.now() - 150_000),
    });

    expect(await refusal(pay('telebirr'))).toEqual({
      status: 409,
      message:
        'Your M-PESA payment request is waiting for your approval. Approve it on your phone, or wait until it ends before paying again.',
    });
    expect(db.attempts).toHaveLength(1);
  });

  test('a wallet payment under review blocks paying again, without blaming the bank', async () => {
    db.attempts.push({
      orderId: 'order1',
      method: 'YAGOUT_PUSH',
      walletType: 'telebirr',
      status: 'PROCESSING',
      createdAt: new Date(Date.now() - 600_000),
    });

    expect(await refusal(pay('telebirr'))).toEqual({
      status: 409,
      message: "Your last payment is still being confirmed. Please don't pay again.",
    });
  });

  test('a wallet request without a result can be retried once the resend wait is over', async () => {
    db.attempts.push({
      orderId: 'order1',
      method: 'YAGOUT_PUSH',
      walletType: 'telebirr',
      status: 'PENDING',
      createdAt: new Date(Date.now() - 300_000),
    });

    await pay('telebirr');
    expect(db.attempts.filter((a) => a.status === 'AWAITING_PIN')).toHaveLength(1);
  });
});
