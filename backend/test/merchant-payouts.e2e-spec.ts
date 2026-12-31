import { randomInt, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import {
  YAGOUT_MODE,
  type YagoutMode,
} from '#modules/yagout-checkout/application/yagout-checkout.ports.js';
import { unique, useApi, type ApiClient, type ApiReply } from './support/api.js';

/**
 * Merchant payouts over HTTP on the whole app and a real SQL Server: which
 * YagoutPay payments a merchant is owed is decided in SQL, and unique indexes
 * keep a payment and a transfer from being used twice.
 *
 * DATABASE_URL must name a throwaway database (…_test, _ci or _e2e).
 */

const api = useApi();
const PASSWORD = 'E2e!Passw0rd-7';
const CUSTOMER = `2519${randomInt(10_000_000, 99_999_999)}`;
const BASE = '/api/v1/merchant-payouts';

interface Payment {
  orderId: string;
  state: string;
  notOwed: string | null;
  attention: boolean;
  amount: number;
  payout: { reference: string } | null;
}
interface Payout {
  id: string;
  reference: string;
  status: string;
  amount: number;
  paymentCount: number;
  sandbox: boolean;
}
interface Detail {
  payout: Payout & { transferReference: string | null };
  lines: Array<{ orderId: string; amount: number }>;
  problems: Array<{ reason: string; orders: string[] }>;
  actions: { approve: boolean; recordTransfer: boolean; void: boolean };
}
interface Overview {
  sandbox: boolean;
  totals: Record<string, { amount: number; count: number }> & { toRecover: number };
  merchants: Array<{ merchantId: string; toRecover: number; lastPaidOn: string | null }>;
}
type Prepared = { created: Payout[]; skipped: Array<{ reason: string }> };

let db: PrismaService['client'];
let maker: ApiClient;
let checker: ApiClient;
let shopOwner: ApiClient;
let shop: string;
let otherShop: string;
/** Which YagoutPay the server is set up for: settings are read once, at the start. */
let sandbox: boolean;

/** The answer's data, once the call has succeeded. */
async function ok<T>(reply: Promise<ApiReply<T>>): Promise<T> {
  const { status, body } = await reply;
  expect(status, JSON.stringify(body)).toBeLessThan(300);
  return body.data;
}

async function staff(flags: string[], merchantId?: string): Promise<ApiClient> {
  const role = await db.role.create({
    data: {
      name: unique('E2E payouts '),
      permissions: JSON.stringify({
        'merchant-payouts': Object.fromEntries(flags.map((flag) => [flag, true])),
      }),
    },
  });
  const phoneNumber = `09${randomInt(10_000_000, 99_999_999)}`;
  await db.user.create({
    data: {
      fullName: `E2E ${flags.join(' ')}`,
      email: `${unique('e2e')}@example.com`,
      phoneNumber,
      password: await bcrypt.hash(PASSWORD, 10),
      passwordChangeRequired: false,
      status: 'Active',
      roleId: role.id,
      merchantId,
      createdBy: 'e2e',
      updatedBy: 'e2e',
    },
  });
  return api.as(phoneNumber, PASSWORD);
}

/** An order and its payments, by default made on YagoutPay's live address. */
async function order(
  status: string,
  payments: Array<{
    at: string;
    amount?: number;
    method?: string;
    sandbox?: boolean | null;
    confirmed?: boolean;
  }>,
  merchantId = shop,
): Promise<string> {
  const { id } = await db.order.create({
    data: {
      borrowerId: CUSTOMER,
      merchantId,
      status,
      paymentType: 'DIRECT',
      channel: 'WEB',
      prepaid: true,
      totalAmount: 100,
    },
  });
  for (const payment of payments) await pay(id, payment, merchantId);
  return id;
}

async function pay(
  orderId: string,
  payment: Parameters<typeof order>[1][number],
  merchantId = shop,
) {
  const { method = 'YAGOUT_CHECKOUT', confirmed = true } = payment;
  await db.directPendingPayment.create({
    data: {
      transactionId: `ref${randomUUID().slice(0, 9)}`,
      orderId,
      borrowerId: CUSTOMER,
      merchantId,
      amount: payment.amount ?? 100,
      status: 'COMPLETED',
      method,
      sandbox: payment.sandbox === undefined ? false : payment.sandbox,
      completedAt: confirmed ? new Date(payment.at) : null,
      ...(confirmed ? { ft: { create: { cbsReference: randomUUID() } } } : {}),
    },
  });
}

const paymentsOf = (query = '', who = maker) =>
  ok(who.get<{ items: Payment[]; total: number; amount: number }>(`${BASE}/payments?${query}`));
const overviewOf = (query = `merchantId=${shop}`) =>
  ok(maker.get<Overview>(`${BASE}/overview?${query}`));
const detailOf = (id: string, who = maker) => ok(who.get<Detail>(`${BASE}/${id}`));
const prepare = (cutoffDate: string, merchantIds = [shop]) =>
  ok(maker.post<Prepared>(BASE, { cutoffDate, merchantIds }));
const transfer = (id: string, reference: string) =>
  maker.post<Detail>(`${BASE}/${id}/transfer`, {
    reference,
    paidOn: '2026-12-15',
    paidToAccount: '1000123456789',
  });

async function workbook(path: string, who = maker) {
  const file = await ok(who.get<{ filename: string; content: string }>(`${BASE}/${path}`));
  const book = new ExcelJS.Workbook();
  const bytes = Buffer.from(file.content, 'base64');
  await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const text = book.worksheets
    .flatMap((sheet) => sheet.getSheetValues() as unknown[][])
    .map((row) => (row ?? []).join(' | '));
  return { filename: file.filename, text: text.join('\n') };
}

beforeAll(async () => {
  db = api.app.get(PrismaService).client;
  sandbox = false;
  vi.spyOn(api.app.get<YagoutMode>(YAGOUT_MODE), 'isSandbox').mockImplementation(() => sandbox);

  await db.borrower.create({ data: { id: CUSTOMER } });
  const merchant = (name: string) =>
    db.merchant.create({
      data: {
        name: unique(name),
        status: 'ACTIVE',
        accountNumber: String(randomInt(1_000_000_000, 9_999_999_999)),
      },
    });
  shop = (await merchant('E2E payouts ')).id;
  otherShop = (await merchant('E2E other payouts ')).id;
  maker = await staff(['read', 'create', 'update', 'delete', 'approve']);
  checker = await staff(['read', 'approve']);
  shopOwner = await staff(['read'], shop);
});

describe('merchant payouts, end to end', () => {
  const orders: Record<string, string> = {};
  let payout: Payout;

  it('owes a merchant the confirmed payment of each delivered order, once', async () => {
    // 10 December in Addis Ababa ends at 21:00 UTC.
    Object.assign(orders, {
      due: await order('DELIVERED', [{ at: '2026-12-10T20:59:59Z', amount: 1200.55 }]),
      nextDay: await order('DELIVERED', [{ at: '2026-12-10T21:00:00Z', amount: 300 }]),
      onItsWay: await order('ON_DELIVERY', [{ at: '2026-12-09T08:00:00Z' }]),
      cancelled: await order('CANCELLED', [{ at: '2026-12-09T07:00:00Z', amount: 40 }]),
      // The bank's prompt already paid the merchant's own account.
      alsoPushed: await order('DELIVERED', [
        { at: '2026-12-08T08:00:00Z', amount: 60 },
        { at: '2026-12-08T09:00:00Z', amount: 60, method: 'USSD_PUSH', sandbox: null },
      ]),
      // Two on YagoutPay: the first is the merchant's.
      twice: await order('DELIVERED', [
        { at: '2026-12-08T10:00:00Z', amount: 25 },
        { at: '2026-12-08T09:00:00Z', amount: 25.1 },
      ]),
      // None of these is the merchant's money, or anybody's at NIB.
      test: await order('DELIVERED', [{ at: '2026-12-08T08:00:00Z', sandbox: true }]),
      unknown: await order('DELIVERED', [{ at: '2026-12-08T08:00:00Z', sandbox: null }]),
      unconfirmed: await order('DELIVERED', [{ at: '2026-12-08T08:00:00Z', confirmed: false }]),
      pushed: await order('DELIVERED', [
        { at: '2026-12-08T08:00:00Z', method: 'USSD_PUSH', sandbox: null },
      ]),
      other: await order('DELIVERED', [{ at: '2026-12-08T08:00:00Z' }], otherShop),
    });

    const { items, total, amount } = await paymentsOf(`merchantId=${shop}`);
    const nameOf = Object.fromEntries(Object.entries(orders).map(([name, id]) => [id, name]));
    expect(items.map((p) => [nameOf[p.orderId], p.amount, p.state, p.notOwed])).toEqual([
      ['nextDay', 300, 'DUE', null],
      ['due', 1200.55, 'DUE', null],
      ['onItsWay', 100, 'PENDING_DELIVERY', 'NOT_DELIVERED'],
      ['cancelled', 40, 'REFUND', 'ORDER_CANCELLED'],
      ['twice', 25, 'REFUND', 'PAID_TWICE'],
      ['twice', 25.1, 'DUE', null],
      ['alsoPushed', 60, 'REFUND', 'PAID_TWICE'],
    ]);
    expect({ total, amount }).toEqual({ total: 7, amount: 1750.65 });

    const { totals } = await overviewOf();
    expect(totals).toMatchObject({
      collected: { amount: 1750.65, count: 7 },
      outstanding: { amount: 1525.65, count: 3 },
      PENDING_DELIVERY: { amount: 100, count: 1 },
      REFUND: { amount: 125, count: 3 },
      toRecover: 0,
    });
  });

  it('finds payments by period, state, order and page', async () => {
    const day = await paymentsOf(`merchantId=${shop}&from=2026-12-10&to=2026-12-10`);
    expect(day.items.map((p) => p.orderId)).toEqual([orders.due]);
    const due = await paymentsOf(`merchantId=${shop}&view=DUE&page=2&pageSize=1`);
    expect(due).toMatchObject({ total: 3, items: [{ orderId: orders.due }] });
    const reference = encodeURIComponent(`#${orders.cancelled!.slice(-6).toUpperCase()}`);
    const found = await paymentsOf(`merchantId=${shop}&search=${reference}`);
    expect(found.items.map((p) => p.orderId)).toEqual([orders.cancelled]);
    expect((await paymentsOf(`merchantId=${shop}&search=%25`)).total).toBe(0);
  });

  it('shows a merchant its own payments only, and lets it change nothing', async () => {
    const own = await paymentsOf(`merchantId=${otherShop}`, shopOwner);
    expect(own.total).toBe(0);
    expect((await paymentsOf('', shopOwner)).total).toBe(7);
    const attempt = await shopOwner.post(BASE, { cutoffDate: '2026-12-10', merchantIds: [shop] });
    expect(attempt.status).toBe(403);
    expect((await checker.get(`${BASE}/due`)).status).toBe(403);
  });

  it('prepares everything due up to the cut-off day in one payout, however often it is asked', async () => {
    const due = await ok(
      maker.get<{ merchants: Array<{ merchantId: string; amount: number }> }>(
        `${BASE}/due?cutoffDate=2026-12-10`,
      ),
    );
    expect(due.merchants).toContainEqual(
      expect.objectContaining({ merchantId: shop, amount: 1225.65, paymentCount: 2, warnings: [] }),
    );

    const atOnce = await Promise.all([prepare('2026-12-10'), prepare('2026-12-10')]);
    const created = atOnce.flatMap((result) => result.created);
    expect(created).toHaveLength(1);
    expect(atOnce.flatMap((result) => result.skipped)).toHaveLength(1);
    payout = created[0]!;
    expect(payout).toMatchObject({
      reference: expect.stringMatching(/^MP-\d{6}-[2-9A-HJ-NP-Z]{6}$/),
      status: 'PENDING_APPROVAL',
      amount: 1225.65,
      paymentCount: 2,
      sandbox: false,
    });
    const { lines } = await detailOf(payout.id);
    expect(lines.map((l) => [l.orderId, l.amount])).toEqual([
      [orders.twice, 25.1],
      [orders.due, 1200.55],
    ]);
  });

  it('needs a second person, then the bank’s reference, which counts once', async () => {
    const own = await ok(
      maker.post<{ refused: Array<{ reason: string }> }>(`${BASE}/approve`, { ids: [payout.id] }),
    );
    expect(own.refused[0]?.reason).toMatch(/another person approves/);
    expect((await transfer(payout.id, 'FT26349AAAAA')).status).toBe(422);

    const approved = await ok(
      checker.post<{ approved: Array<{ id: string }> }>(`${BASE}/approve`, { ids: [payout.id] }),
    );
    expect(approved.approved).toHaveLength(1);
    const toPay = await workbook(`export?status=APPROVED&merchantId=${shop}`);
    expect(toPay.filename).toMatch(/^Merchant_payouts_to_pay_/);
    expect(toPay.text).toContain(payout.reference);

    const reference = `FT26349${randomInt(10_000, 99_999)}`;
    const paid = await ok(transfer(payout.id, reference.toLowerCase()));
    expect(paid.payout).toMatchObject({ status: 'PAID', transferReference: reference });
    expect((await transfer(payout.id, reference)).status).toBe(409);

    // The next one can't be recorded with the same transfer, not even at the database.
    const next = (await prepare('2026-12-11')).created[0]!;
    expect(next).toMatchObject({ amount: 300, paymentCount: 1 });
    await ok(checker.post(`${BASE}/approve`, { ids: [next.id] }));
    expect((await transfer(next.id, reference)).status).toBe(409);
    await expect(
      db.merchantPayout.update({ where: { id: next.id }, data: { transferReference: reference } }),
    ).rejects.toThrow();
    payout = next;
  });

  it('stops a payout when the order turns out to be paid twice, and frees the rest', async () => {
    await pay(orders.nextDay!, {
      at: '2026-12-12T08:00:00Z',
      amount: 300,
      method: 'GATEWAY',
      sandbox: null,
    });
    const refusal = await transfer(payout.id, `FT26350${randomInt(10_000, 99_999)}`);
    expect(refusal.status).toBe(422);
    expect(refusal.body.error?.message).toMatch(/was paid twice/);
    const { problems, actions } = await detailOf(payout.id);
    expect(problems).toEqual([
      { reason: 'PAID_TWICE', orders: [`#${orders.nextDay!.slice(-6).toUpperCase()}`] },
    ]);
    expect(actions).toEqual({ approve: false, recordTransfer: false, void: true });
    const attention = await paymentsOf(`merchantId=${shop}&view=ATTENTION`);
    expect(attention.items).toEqual([
      expect.objectContaining({ orderId: orders.nextDay, state: 'APPROVED', attention: true }),
    ]);

    await db.order.update({ where: { id: orders.onItsWay }, data: { status: 'DELIVERED' } });
    await ok(maker.post(`${BASE}/${payout.id}/void`, { reason: 'Paid twice by the customer' }));
    const again = (await prepare('2026-12-11')).created[0]!;
    expect((await detailOf(again.id)).lines.map((l) => l.orderId)).toEqual([orders.onItsWay]);
    payout = again;
  });

  it('says what to recover when a paid payment turns out not to be owed', async () => {
    await ok(checker.post(`${BASE}/approve`, { ids: [payout.id] }));
    await ok(transfer(payout.id, `FT26351${randomInt(10_000, 99_999)}`));
    await pay(orders.onItsWay!, {
      at: '2026-12-16T08:00:00Z',
      method: 'USSD_PUSH',
      sandbox: null,
    });
    const { totals, merchants } = await overviewOf();
    expect(totals.toRecover).toBe(100);
    expect(merchants).toEqual([
      expect.objectContaining({ merchantId: shop, toRecover: 100, lastPaidOn: '2026-12-15' }),
    ]);
    const statement = await workbook(`${payout.id}/statement`, shopOwner);
    expect(statement.filename).toBe(`Payout_${payout.reference}.xlsx`);
    expect(statement.text).toMatch(/Attention \| Order #\w+ was paid twice.*recover the money/);
  });

  it('lists each payout once per status, and the payments and totals as Excel', async () => {
    const list = await ok(
      maker.get<{ items: Payout[]; counts: Record<string, { count: number; amount: number }> }>(
        `${BASE}?merchantId=${shop}&status=PAID`,
      ),
    );
    expect(list.items.map((p) => p.amount)).toEqual([100, 1225.65]);
    expect(list.counts).toEqual({
      PAID: { count: 2, amount: 1325.65 },
      VOID: { count: 1, amount: 300 },
    });
    // A void payout pays nothing: it is listed, but not added up.
    const every = await ok(
      maker.get<{ total: number; amount: number }>(`${BASE}?merchantId=${shop}`),
    );
    expect(every).toMatchObject({ total: 3, amount: 1325.65 });
    const { text } = await workbook(`export?merchantId=${shop}`);
    expect(text).toMatch(/Total, void ones not counted \| .*1325\.65/);
    const payments = await workbook(`payments/export?merchantId=${shop}&view=ALL`);
    expect(payments.text.match(/Order paid twice/g)).toHaveLength(4);
    const overview = await workbook(`overview/export?merchantId=${shop}`);
    expect(overview.text).toContain('Paid by customers | 7 | 1750.65');
    expect((await workbook('payments/export', shopOwner)).text).not.toContain('E2E other payouts');
  });

  it('on YagoutPay’s sandbox shows and pays tests only, and says so', async () => {
    sandbox = true;
    expect((await maker.get(`${BASE}/${payout.id}`)).status).toBe(404);
    const { items } = await paymentsOf(`merchantId=${shop}`);
    // A payment nobody recorded as real is a test, too.
    expect(items.map((p) => p.orderId).sort()).toEqual([orders.test, orders.unknown].sort());
    expect(await overviewOf()).toMatchObject({
      sandbox: true,
      totals: { outstanding: { amount: 200, count: 2 } },
    });
    const test = (await prepare('2026-12-10')).created[0]!;
    expect(test).toMatchObject({ sandbox: true, paymentCount: 2 });
    const statement = await workbook(`${test.id}/statement`);
    expect(statement.filename).toBe(`TEST_Payout_${test.reference}.xlsx`);
    expect(statement.text).toMatch(/TEST \| .*No money moved/);

    sandbox = false;
    expect((await maker.get(`${BASE}/${test.id}`)).status).toBe(404);
  });
});
