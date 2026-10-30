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
  YAGOUTPAY_POST_URL: 'https://uatcheckout.yagoutpay.com/checksumGatewayPage',
  YAGOUTPAY_MERCHANT_ID: '202505060003',
  YAGOUTPAY_ENCRYPTION_KEY: 'SjgTPThS1TWrD06ElFjRC3BoIgOXEh/xJ2IC+k+tVVM=',
  YAGOUTPAY_CUSTOMER_EMAIL: 'payments@example.et',
  NEXT_PUBLIC_APP_URL: 'https://shop.example.et',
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
});

afterEach(() => {
  for (const name of Object.keys(YAGOUT_ENV)) delete process.env[name];
});

describe('payTelegramOrder: choosing how to pay', () => {
  test('choosing YagoutPay records an attempt for the order total, to pay on its page', async () => {
    await pay('yagout');

    expect(db.attempts).toHaveLength(1);
    expect(db.attempts[0]).toMatchObject({
      orderId: 'order1',
      method: 'YAGOUT_CHECKOUT',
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
    // Clients from when the wallet was chosen on our page.
    expect(await refusal(pay('telebirr'))).toMatchObject({ status: 400 });
  });

  test('without a method, NIB is assumed; when only YagoutPay exists the customer must choose', async () => {
    expect(await refusal(pay())).toEqual({
      status: 400,
      message: 'Please choose how you want to pay.',
    });
  });

  test('nothing configured means paying online is unavailable', async () => {
    for (const name of Object.keys(YAGOUT_ENV)) delete process.env[name];
    expect(await refusal(pay('yagout'))).toMatchObject({ status: 503 });
  });

  test('without the e-mail YagoutPay requires, it is not on offer', async () => {
    delete process.env.YAGOUTPAY_CUSTOMER_EMAIL;
    expect(await refusal(pay('yagout'))).toMatchObject({ status: 503 });
  });

  test('settings YagoutPay cannot work with mean it is not on offer, and nothing is recorded', async () => {
    process.env.YAGOUTPAY_POST_URL = 'https://evil.example.test/checksumGatewayPage';
    expect(await refusal(pay('yagout'))).toMatchObject({ status: 503 });
    expect(db.attempts).toHaveLength(0);
  });

  test('while the customer may be paying on YagoutPay’s page, no other payment starts', async () => {
    db.attempts.push({
      orderId: 'order1',
      method: 'YAGOUT_CHECKOUT',
      status: 'AWAITING_PIN',
      createdAt: new Date(Date.now() - 600_000),
    });

    expect(await refusal(pay('yagout'))).toEqual({
      status: 409,
      message:
        "Your YagoutPay payment is still open. Finish it on YagoutPay's page, or wait until it ends before paying again.",
    });
    expect(db.attempts).toHaveLength(1);
  });

  test('a YagoutPay payment under review blocks paying again, without blaming the bank', async () => {
    db.attempts.push({
      orderId: 'order1',
      method: 'YAGOUT_CHECKOUT',
      status: 'PROCESSING',
      createdAt: new Date(Date.now() - 600_000),
    });

    expect(await refusal(pay('yagout'))).toEqual({
      status: 409,
      message: "Your last payment is still being confirmed. Please don't pay again.",
    });
  });

  test('an attempt without a result can be retried once the resend wait is over', async () => {
    db.attempts.push({
      orderId: 'order1',
      method: 'YAGOUT_CHECKOUT',
      status: 'PENDING',
      createdAt: new Date(Date.now() - 300_000),
    });

    await pay('yagout');
    expect(db.attempts.filter((a) => a.status === 'AWAITING_PIN')).toHaveLength(1);
  });
});
