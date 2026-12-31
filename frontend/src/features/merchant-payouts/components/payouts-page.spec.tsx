// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderApp } from '@/testing/render';
import type {
  DueList,
  Overview,
  PaymentsPage,
  PaymentState,
  Payout,
  PayoutAccess,
  PayoutDetail,
  PayoutList,
  YagoutPayment,
} from '../types';
import { PayoutsPage } from './payouts-page';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

const NOTHING = { amount: 0, count: 0 };
const NO_TOTALS: Record<PaymentState, { amount: number; count: number }> = {
  PENDING_DELIVERY: NOTHING,
  DUE: NOTHING,
  PENDING_APPROVAL: NOTHING,
  APPROVED: NOTHING,
  PAID: NOTHING,
  REFUND: NOTHING,
};
const STAFF: PayoutAccess = {
  merchantUser: false,
  prepare: true,
  approve: true,
  recordTransfer: true,
  void: true,
};
const MERCHANT: PayoutAccess = {
  merchantUser: true,
  prepare: false,
  approve: false,
  recordTransfer: false,
  void: false,
};

function overview(overrides: Partial<Overview> = {}): Overview {
  const due = { amount: 1500, count: 2 };
  const totals = { ...NO_TOTALS, DUE: due, REFUND: { amount: 40, count: 1 } };
  const shop = (merchantId: string, merchantName: string) => ({
    merchantId,
    merchantName,
    accountNumber: '1000123456789',
    totals,
    outstanding: due,
    toRecover: 0,
    blocked: 0,
    oldestDueAt: '2026-12-29T08:00:00Z',
    lastPaidOn: null,
  });
  return {
    sandbox: false,
    period: { from: null, to: null },
    today: '2026-12-31',
    totals: {
      ...totals,
      collected: { amount: 1540, count: 3 },
      outstanding: due,
      toRecover: 0,
      blocked: 0,
    },
    merchants: [shop('m1', 'Hello Beg'), shop('m2', 'Abay Mart')],
    payouts: { PENDING_APPROVAL: { amount: 300, count: 2 } },
    access: STAFF,
    ...overrides,
  };
}

function payout(overrides: Partial<Payout> = {}): Payout {
  return {
    id: 'p1',
    reference: 'MP-261231-AAAAAA',
    merchantId: 'm1',
    merchantName: 'Hello Beg',
    accountNumber: '1000123456789',
    cutoffDate: '2026-12-30',
    firstPaidAt: '2026-12-20T08:00:00Z',
    lastPaidAt: '2026-12-29T08:00:00Z',
    paymentCount: 2,
    amount: 100,
    currency: 'ETB',
    sandbox: false,
    status: 'PENDING_APPROVAL',
    note: null,
    preparedById: 'someone-else',
    preparedByName: 'Mimi Maker',
    approvedById: null,
    approvedByName: null,
    approvedAt: null,
    transferReference: null,
    paidOn: null,
    paidToAccount: null,
    transferNote: null,
    transferRecordedByName: null,
    transferRecordedAt: null,
    voidedByName: null,
    voidedAt: null,
    voidReason: null,
    createdAt: '2026-12-31T08:00:00Z',
    ...overrides,
  };
}

const list = (items: Payout[], access = STAFF): PayoutList => ({
  items,
  total: items.length,
  amount: items.reduce((sum, p) => sum + p.amount, 0),
  counts: { [items[0]!.status]: { count: items.length, amount: 0 } },
  page: 1,
  pageSize: 20,
  access,
});

const detail = (p: Payout, overrides: Partial<PayoutDetail> = {}): PayoutDetail => ({
  payout: p,
  lines: [],
  problems: [],
  actions: { approve: false, recordTransfer: false, void: false },
  needsAnotherApprover: false,
  ...overrides,
});

const show = (tab: string) => screen.findByRole('tab', { name: new RegExp(tab) });

describe('Merchant payouts', () => {
  it('prepares a payout from a merchant’s row, for that merchant only', async () => {
    const due = (merchantId: string, merchantName: string, amount: number) => ({
      merchantId,
      merchantName,
      accountNumber: null,
      merchantStatus: 'ACTIVE',
      paymentCount: 1,
      amount,
      firstPaidAt: '2026-12-29T08:00:00Z',
      lastPaidAt: '2026-12-29T08:00:00Z',
      warnings: ['NO_ACCOUNT_NUMBER' as const],
    });
    const api = mockApi({
      'GET /api/merchant-payouts/overview': overview(),
      'GET /api/merchant-payouts/due': {
        cutoffDate: '2026-12-31',
        today: '2026-12-31',
        merchants: [due('m1', 'Hello Beg', 1500), due('m2', 'Abay Mart', 70)],
        total: { amount: 1570, paymentCount: 2, merchants: 2 },
      } satisfies DueList,
      'POST /api/merchant-payouts': { created: [payout()], skipped: [] },
    });
    renderApp(<PayoutsPage />);

    const row = (await screen.findByRole('button', { name: 'Abay Mart' })).closest('tr')!;
    // Real payments: nothing says "test".
    expect(screen.queryByText('Test mode')).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Prepare' }));

    const dialog = await screen.findByRole('dialog');
    const chosen = await within(dialog).findByRole('checkbox', { name: 'Choose Abay Mart' });
    const other = within(dialog).getByRole('checkbox', { name: 'Choose Hello Beg' });
    expect([chosen, other].map((box) => box.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
    ]);
    expect(within(dialog).getAllByText(/No account number on file/)).toHaveLength(2);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Prepare 1 payout' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls.find((call) => call.method === 'POST')?.body).toEqual({
      cutoffDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
      merchantIds: ['m2'],
    });
  });

  it('lets a checker approve what others prepared, never their own', async () => {
    const api = mockApi({
      'GET /api/merchant-payouts/overview': overview(),
      'GET /api/merchant-payouts': list([
        payout(),
        payout({ id: 'p2', reference: 'MP-261231-BBBBBB', preparedById: 'u-1', amount: 200 }),
      ]),
      'POST /api/merchant-payouts/approve': {
        approved: [{ id: 'p1', reference: 'MP-261231-AAAAAA' }],
        refused: [],
      },
    });
    renderApp(<PayoutsPage />);

    fireEvent.mouseDown(await show('Payouts'));
    const mine = await screen.findByRole('checkbox', { name: 'Select MP-261231-BBBBBB' });
    expect((mine as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve 1 (100.00 ETB)' }));
    await waitFor(() =>
      expect(api.calls.find((call) => call.path.endsWith('/approve'))?.body).toEqual({
        ids: ['p1'],
      }),
    );
  });

  it('records the transfer of an approved payout, and says when it is only a test', async () => {
    const approved = payout({ status: 'APPROVED', sandbox: true });
    const api = mockApi({
      'GET /api/merchant-payouts/overview': overview({ sandbox: true }),
      'GET /api/merchant-payouts': list([approved]),
      'GET /api/merchant-payouts/p1': detail(approved, {
        actions: { approve: false, recordTransfer: true, void: true },
      }),
      'POST /api/merchant-payouts/p1/transfer': detail(payout({ status: 'PAID' })),
    });
    renderApp(<PayoutsPage />);

    await screen.findByText('Test mode');
    fireEvent.mouseDown(await show('Payouts'));
    fireEvent.click(await screen.findByRole('button', { name: 'MP-261231-AAAAAA' }));
    await screen.findByText('Test payout: no money moved, so transfer nothing.');
    fireEvent.click(screen.getByRole('button', { name: 'Record transfer' }));

    const dialog = await screen.findByRole('dialog', { name: 'Record transfer' });
    expect(within(dialog).getByText(/This is a test payout/)).toBeTruthy();
    const submit = within(dialog).getByRole('button', { name: 'Record transfer of 100.00 ETB' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Transfer reference (FT)'), {
      target: { value: ' FT24310ABC12 ' },
    });
    fireEvent.change(within(dialog).getByLabelText('Paid into account'), {
      target: { value: '1000999999999' },
    });
    // Another account than the merchant's own is worth a second look.
    expect(within(dialog).getByText(/Not the merchant’s account on file/)).toBeTruthy();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(api.calls.find((call) => call.path.endsWith('/transfer'))?.body).toMatchObject({
        reference: 'FT24310ABC12',
        paidToAccount: '1000999999999',
      }),
    );
  });

  it('keeps a payout with a payment the merchant is not owed from going ahead', async () => {
    const stuck = payout();
    mockApi({
      'GET /api/merchant-payouts/overview': overview(),
      'GET /api/merchant-payouts': list([stuck]),
      'GET /api/merchant-payouts/p1': detail(stuck, {
        problems: [{ reason: 'PAID_TWICE', orders: ['#4F9K2Q', '#7H2M1X'] }],
        actions: { approve: false, recordTransfer: false, void: true },
      }),
    });
    renderApp(<PayoutsPage />);

    fireEvent.mouseDown(await show('Payouts'));
    fireEvent.click(await screen.findByRole('button', { name: 'MP-261231-AAAAAA' }));
    await screen.findByText('Orders #4F9K2Q, #7H2M1X were paid twice.');
    expect(screen.getByText(/void the payout and prepare it again/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve for payment' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Void' })).toBeTruthy();
  });

  it('says that a list of every status does not add up the void payouts', async () => {
    const paid = payout({ id: 'p2', reference: 'MP-261231-BBBBBB', status: 'PAID', amount: 70 });
    mockApi({
      'GET /api/merchant-payouts/overview': overview(),
      'GET /api/merchant-payouts': {
        ...list([paid, payout({ status: 'VOID' })]),
        amount: 70,
        counts: { PAID: { count: 1, amount: 70 }, VOID: { count: 1, amount: 100 } },
      } satisfies PayoutList,
    });
    renderApp(<PayoutsPage />);

    fireEvent.mouseDown(await show('Payouts'));
    await screen.findByText('MP-261231-BBBBBB');
    expect(screen.queryByText(/void ones not counted/)).toBeNull();
    fireEvent.mouseDown(await show('^All'));
    await screen.findByText(/2 payouts · .*void ones not counted/);
  });

  it('shows merchant users their own payments, with nothing to decide', async () => {
    const payment: YagoutPayment = {
      paymentId: 'pay-1',
      orderId: 'order-4f9k2q',
      orderRef: '#4F9K2Q',
      orderStatus: 'CANCELLED',
      paidAt: '2026-12-29T08:00:00Z',
      customer: '0911223344',
      channel: 'WEB',
      transactionRef: 'YGT-1',
      yagoutReference: 'session-1',
      walletType: 'TELEBIRR',
      amount: 40,
      notOwed: 'ORDER_CANCELLED',
      merchantId: 'm1',
      merchantName: 'Hello Beg',
      state: 'REFUND',
      payout: null,
      attention: false,
    };
    const api = mockApi({
      'GET /api/merchant-payouts/overview': overview({ access: MERCHANT }),
      'GET /api/merchant-payouts/payments': {
        items: [payment],
        total: 1,
        amount: 40,
        page: 1,
        pageSize: 50,
      } satisfies PaymentsPage,
    });
    renderApp(<PayoutsPage />);

    await screen.findByText(/what NIB still owes you/);
    expect(screen.queryByRole('button', { name: /Prepare/ })).toBeNull();
    // What goes back to customers, one click away.
    fireEvent.click(screen.getByRole('button', { name: 'Show these payments' }));
    await screen.findByText('#4F9K2Q');
    expect(screen.getByText('telebirr')).toBeTruthy();
    expect(screen.getByText('Order cancelled')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Merchant' })).toBeNull();
    const asked = api.calls.find((call) => call.path.endsWith('/payments'));
    expect(asked?.query.get('view')).toBe('REFUND');
  });
});
