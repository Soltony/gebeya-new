import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  SheetSpec,
  WorkbookFile,
} from '#modules/discount-settlements/application/settlement.ports.js';
import { addisDay, dayEnd, dayStart } from '#modules/discount-settlements/domain/settlement.js';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import type { NotOwedReason } from '../domain/payout.js';
import { PayoutExports } from './payout-exports.service.js';
import {
  PaymentsTakenError,
  TransferReferenceTakenError,
  type MerchantTotals,
  type PaymentFilter,
  type PayoutChanges,
  type PayoutLineRecord,
  type PayoutRecord,
} from './payout.ports.js';
import { PayoutService } from './payout.service.js';

/** A staff member holding the given merchant-payouts flags. */
function actor(
  id: string,
  flags: string[],
  scope: { merchantId?: string; branchId?: string } = {},
): GebeyaActor {
  return {
    id,
    phoneNumber: id,
    roleName: 'Finance',
    isSuperAdmin: false,
    loanProviderId: null,
    branchId: scope.branchId ?? null,
    merchantId: scope.merchantId ?? null,
    can: (module, action) => module === 'merchant-payouts' && flags.includes(action),
    canEntity: () => false,
    hasRole: () => false,
  };
}

const maker = actor('maker', ['read', 'create', 'update', 'delete']);
const checker = actor('checker', ['read', 'approve', 'update']);

function payout(overrides: Partial<PayoutRecord> = {}): PayoutRecord {
  return {
    id: 'p1',
    reference: 'MP-261231-AAAAAA',
    merchantId: 'm1',
    merchantName: 'Hello Beg',
    merchantBranchId: 'b1',
    accountNumber: '1000123456789',
    cutoffDate: '2026-12-30',
    firstPaidAt: new Date('2026-12-20T08:00:00Z'),
    lastPaidAt: new Date('2026-12-29T08:00:00Z'),
    paymentCount: 2,
    amount: 1500,
    currency: 'ETB',
    sandbox: false,
    status: 'PENDING_APPROVAL',
    note: null,
    preparedById: 'maker',
    approvedById: null,
    approvedAt: null,
    transferReference: null,
    paidOn: null,
    paidToAccount: null,
    transferNote: null,
    transferRecordedById: null,
    transferRecordedAt: null,
    voidedById: null,
    voidedAt: null,
    voidReason: null,
    createdAt: new Date('2026-12-31T06:00:00Z'),
    updatedAt: new Date('2026-12-31T06:00:00Z'),
    ...overrides,
  };
}

const line = (orderId: string, notOwed: NotOwedReason | null = null): PayoutLineRecord => ({
  id: `line-${orderId}`,
  paymentId: `payment-${orderId}`,
  orderId,
  orderStatus: 'DELIVERED',
  paidAt: new Date('2026-12-20T08:00:00Z'),
  customer: '251911223344',
  channel: 'WEB',
  transactionRef: 'refabc123xyz',
  yagoutReference: '2a12ffc8-1d67-46f8-87ba-3b62000e8ac7',
  walletType: 'TELEBIRR',
  amount: 750,
  notOwed,
});

/** The store, in memory: payouts by id and what they cover. */
function fakeStore() {
  const rows = new Map<string, PayoutRecord>();
  const lines = new Map<string, PayoutLineRecord[]>();
  return {
    rows,
    lineRows: lines,
    find: vi.fn((id: string) => Promise.resolve(rows.get(id) ?? null)),
    findByTransferReference: vi.fn((reference: string, sandbox: boolean) =>
      Promise.resolve(
        [...rows.values()].find(
          (p) => p.transferReference === reference && p.sandbox === sandbox,
        ) ?? null,
      ),
    ),
    lines: vi.fn((id: string) => Promise.resolve(lines.get(id) ?? [])),
    userNames: vi.fn(() => Promise.resolve(new Map([['maker', 'Abebe M']]))),
    merchant: vi.fn((id: string) =>
      Promise.resolve(id === 'm1' ? { id, name: 'Hello Beg', branchId: 'b1' } : null),
    ),
    prepare: vi.fn(),
    due: vi.fn(),
    merchantTotals: vi.fn((_filter: PaymentFilter): Promise<MerchantTotals[]> =>
      Promise.resolve([]),
    ),
    countByStatus: vi.fn(() => Promise.resolve({})),
    payments: vi.fn((_filter: PaymentFilter) =>
      Promise.resolve({ items: [], total: 0, amount: 0 }),
    ),
    list: vi.fn(() => Promise.resolve({ items: [...rows.values()], total: rows.size, amount: 0 })),
    move: vi.fn((id: string, from: string, to: PayoutRecord['status'], changes: PayoutChanges) => {
      const row = rows.get(id);
      if (!row || row.status !== from) return Promise.resolve(null);
      const moved = { ...row, ...changes, status: to };
      rows.set(id, moved);
      return Promise.resolve(moved);
    }),
  };
}

const today = addisDay(new Date());
let store: ReturnType<typeof fakeStore>;
let audit: { log: ReturnType<typeof vi.fn> };
let sandbox: boolean;
let service: PayoutService;

beforeEach(() => {
  store = fakeStore();
  audit = { log: vi.fn(() => Promise.resolve()) };
  sandbox = false;
  service = new PayoutService(
    store,
    { isSandbox: () => sandbox },
    audit as unknown as BusinessAudit,
  );
});

describe('approval', () => {
  it('is never given by the person who prepared it', async () => {
    store.rows.set('p1', payout());
    const result = await service.approve(actor('maker', ['approve']), ['p1']);
    expect(result.approved).toEqual([]);
    expect(result.refused[0]?.reason).toMatch(/another person approves/);
    expect(store.rows.get('p1')?.status).toBe('PENDING_APPROVAL');
  });

  it('moves it to approved and records the checker', async () => {
    store.rows.set('p1', payout());
    const result = await service.approve(checker, ['p1', 'p1']);
    expect(result).toEqual({
      approved: [{ id: 'p1', reference: 'MP-261231-AAAAAA' }],
      refused: [],
    });
    expect(store.rows.get('p1')).toMatchObject({ status: 'APPROVED', approvedById: 'checker' });
    expect(audit.log).toHaveBeenCalledWith({
      actorId: 'checker',
      action: 'MERCHANT_PAYOUT_APPROVED',
      entity: 'MerchantPayout',
      entityId: 'p1',
      details: {
        reference: 'MP-261231-AAAAAA',
        merchantName: 'Hello Beg',
        amount: 1500,
        preparedById: 'maker',
      },
    });
  });

  it('is refused when the merchant is not owed a payment in it', async () => {
    store.rows.set('p1', payout());
    store.lineRows.set('p1', [line('cm0000000abc123'), line('cm0000000def456', 'PAID_TWICE')]);
    const result = await service.approve(checker, ['p1']);
    expect(result.approved).toEqual([]);
    expect(result.refused[0]?.reason).toBe(
      'Order #DEF456 was paid twice. The merchant is not owed this: void the payout and prepare it again.',
    );
    expect(store.move).not.toHaveBeenCalled();
  });

  it('needs the approve flag and refuses merchant users', async () => {
    await expect(service.approve(maker, ['p1'])).rejects.toThrow(/not allowed/);
    await expect(
      service.approve(actor('mu', ['read', 'approve'], { merchantId: 'm1' }), ['p1']),
    ).rejects.toThrow(/only view/);
  });

  it('decides each payout on its own', async () => {
    store.rows.set('p1', payout());
    store.rows.set('p2', payout({ id: 'p2', reference: 'MP-2', preparedById: 'checker' }));
    store.rows.set('p3', payout({ id: 'p3', reference: 'MP-3', status: 'PAID' }));
    store.rows.set('p4', payout({ id: 'p4', reference: 'MP-4' }));
    store.move.mockImplementationOnce(() => Promise.resolve(null)); // p1: decided meanwhile
    const result = await service.approve(checker, ['p1', 'p2', 'p3', 'p4', 'missing']);
    expect(result.approved.map((a) => a.id)).toEqual(['p4']);
    expect(result.refused.map((r) => r.reason)).toEqual([
      'Someone else decided it meanwhile.',
      'You prepared it: another person approves it.',
      'It is paid.',
      'Payout not found.',
    ]);
  });
});

describe('recording the transfer', () => {
  const transfer = { reference: ' ft24310abc12 ', paidOn: today, paidToAccount: '1000123456789' };

  it('marks an approved payout paid, with the reference in one spelling', async () => {
    store.rows.set('p1', payout({ status: 'APPROVED', approvedById: 'checker' }));
    const detail = await service.recordTransfer(maker, 'p1', { ...transfer, note: ' by RTGS ' });
    expect(detail.payout).toMatchObject({
      status: 'PAID',
      transferReference: 'FT24310ABC12',
      paidOn: today,
      transferNote: 'by RTGS',
      transferRecordedByName: 'Abebe M',
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'MERCHANT_PAYOUT_PAID',
        details: expect.objectContaining({
          transferReference: 'FT24310ABC12',
          paidToAccount: '1000123456789',
        }),
      }),
    );
  });

  it('waits for the approval, and never happens to a void payout', async () => {
    store.rows.set('p1', payout());
    await expect(service.recordTransfer(maker, 'p1', transfer)).rejects.toThrow(/not approved yet/);
    store.rows.set('p1', payout({ status: 'VOID' }));
    await expect(service.recordTransfer(maker, 'p1', transfer)).rejects.toThrow(/is void/);
  });

  it('never records a payout twice', async () => {
    store.rows.set('p1', payout({ status: 'PAID', transferReference: 'FT1' }));
    await expect(service.recordTransfer(maker, 'p1', transfer)).rejects.toThrow(
      /already paid \(FT1\)/,
    );
  });

  it('never records one transfer on two payouts', async () => {
    store.rows.set('p1', payout({ status: 'APPROVED' }));
    store.rows.set(
      'p2',
      payout({ id: 'p2', reference: 'MP-2', status: 'PAID', transferReference: 'FT24310ABC12' }),
    );
    await expect(service.recordTransfer(maker, 'p1', transfer)).rejects.toThrow(
      /already recorded on payout MP-2 \(Hello Beg\)/,
    );
    expect(store.rows.get('p1')?.status).toBe('APPROVED');
  });

  it('reports a reference taken at the same moment, and a payout moved at the same moment', async () => {
    store.rows.set('p1', payout({ status: 'APPROVED' }));
    store.move.mockRejectedValueOnce(new TransferReferenceTakenError('taken'));
    await expect(service.recordTransfer(maker, 'p1', transfer)).rejects.toThrow(/taken/);
    store.move.mockImplementationOnce(() => Promise.resolve(null));
    await expect(service.recordTransfer(maker, 'p1', transfer)).rejects.toThrow(/meanwhile/);
  });

  it('refuses wrong dates, a bad reference and payments the merchant is not owed', async () => {
    store.rows.set('p1', payout({ status: 'APPROVED' }));
    const record = (changes: Partial<typeof transfer>) =>
      service.recordTransfer(maker, 'p1', { ...transfer, ...changes });
    await expect(record({ paidOn: '2999-01-01' })).rejects.toThrow(/future/);
    await expect(record({ paidOn: '2026-12-19' })).rejects.toThrow(/before the payments/);
    await expect(record({ paidOn: '2026-02-30' })).rejects.toThrow(/value date/);
    await expect(record({ reference: '=1+1' })).rejects.toThrow(/transfer reference/);
    await expect(record({ paidToAccount: '  ' })).rejects.toThrow(/account/);
    store.lineRows.set('p1', [line('cm0000000abc123', 'ORDER_CANCELLED')]);
    await expect(record({})).rejects.toThrow(/#ABC123 was cancelled.*void the payout/);
    expect(store.rows.get('p1')?.status).toBe('APPROVED');
  });
});

describe('voiding', () => {
  it('frees a payout whose money was not transferred, with the reason', async () => {
    store.rows.set('p1', payout({ status: 'APPROVED' }));
    store.lineRows.set('p1', [line('cm0000000abc123', 'PAID_TWICE')]);
    const detail = await service.void(maker, 'p1', { reason: ' Wrong cut-off day ' });
    expect(detail.payout).toMatchObject({
      status: 'VOID',
      voidedById: 'maker',
      voidReason: 'Wrong cut-off day',
    });
    // It holds no payment any more, so nothing in it needs attention.
    expect(detail.problems).toEqual([]);
    expect(detail.lines[0]?.notOwed).toBeNull();
  });

  it('lets a checker reject one waiting for approval, but not an approved one', async () => {
    store.rows.set('p1', payout());
    store.rows.set('p2', payout({ id: 'p2', status: 'APPROVED' }));
    await service.void(checker, 'p1', { reason: 'Amount looks wrong' });
    expect(store.rows.get('p1')?.status).toBe('VOID');
    await expect(service.void(checker, 'p2', { reason: 'Changed my mind' })).rejects.toThrow(
      /not allowed/,
    );
  });

  it('never happens to a paid payout, nor twice, nor by a merchant user', async () => {
    store.rows.set('p1', payout({ status: 'PAID' }));
    await expect(service.void(maker, 'p1', { reason: 'Paid twice?' })).rejects.toThrow(
      /money has been transferred/,
    );
    store.rows.set('p1', payout({ status: 'VOID' }));
    await expect(service.void(maker, 'p1', { reason: 'Once more' })).rejects.toThrow(
      /already void/,
    );
    await expect(
      service.void(actor('mu', ['delete'], { merchantId: 'm1' }), 'p1', { reason: 'No reason' }),
    ).rejects.toThrow(/only view/);
  });
});

describe('one payout', () => {
  it('says what the signed-in person can do next', async () => {
    store.rows.set('p1', payout());
    store.lineRows.set('p1', [line('cm0000000abc123')]);
    const next = async (who: GebeyaActor) => {
      const { actions, needsAnotherApprover } = await service.detail(who, 'p1');
      return { ...actions, needsAnotherApprover };
    };
    const nothing = { approve: false, recordTransfer: false, void: false };
    expect(await next(checker)).toEqual({
      ...nothing,
      approve: true,
      void: true,
      needsAnotherApprover: false,
    });
    expect(await next(actor('maker', ['read', 'approve']))).toEqual({
      ...nothing,
      void: true,
      needsAnotherApprover: true,
    });
    expect(await next(actor('mu', ['read', 'approve'], { merchantId: 'm1' }))).toEqual({
      ...nothing,
      needsAnotherApprover: false,
    });

    store.rows.set('p1', payout({ status: 'APPROVED' }));
    expect(await next(checker)).toMatchObject({ ...nothing, recordTransfer: true });
    expect(await next(maker)).toMatchObject({ approve: false, recordTransfer: true, void: true });
  });

  it('cannot go ahead with a payment the merchant is not owed', async () => {
    store.rows.set('p1', payout());
    store.lineRows.set('p1', [line('cm0000000abc123', 'PAID_TWICE')]);
    const detail = await service.detail(checker, 'p1');
    expect(detail.problems).toEqual([{ reason: 'PAID_TWICE', orders: ['#ABC123'] }]);
    expect(detail.actions).toEqual({ approve: false, recordTransfer: false, void: true });
  });

  it('is hidden from other merchants and other branches', async () => {
    store.rows.set('p1', payout());
    await expect(service.detail(actor('mu', ['read'], { merchantId: 'm2' }), 'p1')).rejects.toThrow(
      /not found/,
    );
    await expect(service.detail(actor('bs', ['read'], { branchId: 'b2' }), 'p1')).rejects.toThrow(
      /not found/,
    );
    expect((await service.detail(actor('bs', ['read'], { branchId: 'b1' }), 'p1')).payout.id).toBe(
      'p1',
    );
  });
});

describe('preparing', () => {
  const input = { cutoffDate: today, merchantIds: ['m1'] };

  it('creates one payout per merchant for the whole cut-off day, and audits it', async () => {
    store.prepare.mockResolvedValueOnce(payout());
    const result = await service.prepare(maker, {
      ...input,
      merchantIds: ['m1', 'm1'],
      note: ' Week 53 ',
    });
    expect(result.created).toEqual([expect.objectContaining({ preparedByName: 'Abebe M' })]);
    expect(store.prepare).toHaveBeenCalledTimes(1);
    expect(store.prepare).toHaveBeenCalledWith({
      merchantId: 'm1',
      sandbox: false,
      cutoffDate: today,
      cutoffEnd: dayEnd(today),
      note: 'Week 53',
      preparedById: 'maker',
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MERCHANT_PAYOUT_PREPARED', entityId: 'p1' }),
    );
  });

  it('reports merchants with nothing due, unknown ones and payments taken meanwhile', async () => {
    store.prepare.mockResolvedValueOnce(null);
    let result = await service.prepare(maker, { ...input, merchantIds: ['m1', 'zz'] });
    expect(result.created).toEqual([]);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      `Nothing is due for payments made up to ${today}.`,
      'Merchant not found.',
    ]);

    store.prepare.mockRejectedValueOnce(new PaymentsTakenError('taken'));
    result = await service.prepare(maker, input);
    expect(result.skipped[0]?.reason).toMatch(/same moment/);

    // Another branch's merchant is not theirs to pay.
    result = await service.prepare(actor('bs', ['create'], { branchId: 'b2' }), input);
    expect(result.skipped[0]?.reason).toBe('Merchant not found.');
  });

  it('refuses a cut-off day in the future', async () => {
    await expect(service.prepare(maker, { ...input, cutoffDate: '2999-01-01' })).rejects.toThrow(
      /future/,
    );
    await expect(service.due(maker, '2026-13-01')).rejects.toThrow(/last payment day/);
  });

  it('warns about merchants without an account or not active, largest amount first', async () => {
    const due = {
      merchantName: 'Hello Beg',
      accountNumber: '1000',
      merchantStatus: 'ACTIVE',
      paymentCount: 1,
      firstPaidAt: new Date(),
      lastPaidAt: new Date(),
    };
    store.due.mockResolvedValueOnce([
      { ...due, merchantId: 'm1', amount: 10.1 },
      { ...due, merchantId: 'm2', amount: 20.2, accountNumber: null, merchantStatus: 'INACTIVE' },
    ]);
    const result = await service.due(maker);
    expect(result.merchants.map((m) => [m.merchantId, m.warnings])).toEqual([
      ['m2', ['NO_ACCOUNT_NUMBER', 'MERCHANT_NOT_ACTIVE']],
      ['m1', []],
    ]);
    expect(result.total).toEqual({ amount: 30.3, paymentCount: 2, merchants: 2 });
  });
});

describe('reports', () => {
  it('add up what every merchant is owed', async () => {
    const none = { amount: 0, count: 0 };
    const totals = {
      PENDING_DELIVERY: { amount: 100, count: 1 },
      DUE: { amount: 0.1, count: 1 },
      PENDING_APPROVAL: none,
      APPROVED: { amount: 0.2, count: 1 },
      PAID: { amount: 50, count: 2 },
      REFUND: { amount: 7, count: 1 },
    };
    const merchant = (id: string, changes: Partial<MerchantTotals> = {}): MerchantTotals => ({
      merchantId: id,
      merchantName: id,
      accountNumber: null,
      totals,
      toRecover: 0,
      blocked: 0,
      oldestDueAt: null,
      lastPaidOn: null,
      ...changes,
    });
    store.merchantTotals.mockResolvedValueOnce([
      merchant('m1', { totals: { ...totals, DUE: none, APPROVED: none } }),
      merchant('m2', { toRecover: 50, blocked: 1 }),
    ]);
    const overview = await service.overview(maker, { from: '2026-12-01', to: '2026-12-31' });
    expect(store.merchantTotals).toHaveBeenCalledWith(
      expect.objectContaining({ from: dayStart('2026-12-01'), to: dayEnd('2026-12-31') }),
    );
    expect(overview.merchants.map((m) => [m.merchantId, m.outstanding])).toEqual([
      ['m2', { amount: 0.3, count: 2 }],
      ['m1', { amount: 0, count: 0 }],
    ]);
    expect(overview.totals).toMatchObject({
      collected: { amount: 314.3, count: 10 },
      outstanding: { amount: 0.3, count: 2 },
      toRecover: 50,
      blocked: 1,
    });
  });

  it('list what the view asks for, and only the caller’s merchants', async () => {
    const query = { view: 'OUTSTANDING', search: ' #ABC123 ', page: 2, pageSize: 50 } as const;
    await service.payments(actor('mu', ['read'], { merchantId: 'm1', branchId: 'b1' }), query);
    expect(store.payments).toHaveBeenCalledWith(
      expect.objectContaining({
        visibility: { merchantId: 'm1', branchId: null },
        states: ['DUE', 'PENDING_APPROVAL', 'APPROVED'],
        search: 'ABC123',
      }),
      { skip: 50, take: 50 },
    );
    await service.payments(actor('bs', ['read'], { branchId: 'b1' }), {
      ...query,
      view: 'ATTENTION',
    });
    expect(store.payments.mock.lastCall![0]).toMatchObject({
      visibility: { merchantId: null, branchId: 'b1' },
      attentionOnly: true,
    });
    await expect(
      service.payments(maker, { ...query, from: '2026-12-31', to: '2026-12-01' }),
    ).rejects.toThrow(/ends before/);
  });
});

describe('while the server uses YagoutPay’s sandbox', () => {
  /** The workbook the exports hand to the writer. */
  const written = { filename: '', sheets: [] as SheetSpec<unknown>[] };
  const exports = () =>
    new PayoutExports(service, store, {
      write: (filename, sheets) => {
        Object.assign(written, { filename, sheets });
        return Promise.resolve({ filename } as WorkbookFile);
      },
    });

  it('shows and prepares test payments only, and says so in the audit trail', async () => {
    sandbox = true;
    store.prepare.mockResolvedValueOnce(payout({ sandbox: true }));
    await service.prepare(maker, { cutoffDate: today, merchantIds: ['m1'] });
    expect(store.prepare).toHaveBeenCalledWith(expect.objectContaining({ sandbox: true }));
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ details: expect.objectContaining({ sandbox: true }) }),
    );
    const overview = await service.overview(maker, {});
    expect(overview.sandbox).toBe(true);
    expect(store.merchantTotals).toHaveBeenCalledWith(expect.objectContaining({ sandbox: true }));
  });

  it('a payout of test payments is gone once it is live, and the other way round', async () => {
    store.rows.set('test', payout({ id: 'test', sandbox: true, status: 'APPROVED' }));
    store.rows.set('real', payout({ id: 'real', status: 'APPROVED' }));
    const transfer = { reference: 'FT24310ABC12', paidOn: today, paidToAccount: '1000' };
    await expect(service.recordTransfer(maker, 'test', transfer)).rejects.toThrow(/not found/);
    expect((await service.approve(checker, ['test'])).refused[0]?.reason).toBe('Payout not found.');
    sandbox = true;
    await expect(service.recordTransfer(maker, 'real', transfer)).rejects.toThrow(/not found/);
    expect((await service.recordTransfer(maker, 'test', transfer)).payout.status).toBe('PAID');
  });

  it('marks its Excel files as tests', async () => {
    store.rows.set('p1', payout({ status: 'APPROVED' }));
    await exports().payoutList(maker, { status: 'APPROVED' });
    expect(written.filename).toBe(`Merchant_payouts_to_pay_${today}.xlsx`);
    expect(JSON.stringify(written.sheets[0]?.heading)).not.toContain('TEST');

    sandbox = true;
    store.rows.set('p1', payout({ status: 'APPROVED', sandbox: true }));
    await exports().payoutList(maker, { status: 'APPROVED' });
    expect(written.filename).toBe(`TEST_Merchant_payouts_to_pay_${today}.xlsx`);
    expect(written.sheets[0]?.heading?.[0]).toEqual(['TEST', expect.stringMatching(/No money/)]);
    await exports().statement(maker, 'p1');
    expect(written.filename).toBe('TEST_Payout_MP-261231-AAAAAA.xlsx');
  });
});
