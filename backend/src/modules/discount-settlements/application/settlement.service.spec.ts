import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { addisDay } from '../domain/settlement.js';
import {
  DiscountsTakenError,
  PaymentReferenceTakenError,
  type SettlementChanges,
  type SettlementRecord,
  type SettlementStore,
} from './settlement.ports.js';
import { SettlementService } from './settlement.service.js';

/** A staff member holding the given discount-settlements flags. */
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
    can: (module, action) => module === 'discount-settlements' && flags.includes(action),
    canEntity: () => false,
    hasRole: () => false,
  };
}

const maker = actor('maker', ['read', 'create', 'update', 'delete']);
const checker = actor('checker', ['read', 'approve', 'update']);

function settlement(overrides: Partial<SettlementRecord> = {}): SettlementRecord {
  return {
    id: 's1',
    reference: 'DS-261103-AAAAAA',
    merchantId: 'm1',
    merchantName: 'Hello Beg',
    merchantBranchId: 'b1',
    accountNumber: '1000123456789',
    cutoffDate: '2026-11-02',
    firstOrderAt: new Date('2026-10-20T08:00:00Z'),
    lastOrderAt: new Date('2026-11-01T08:00:00Z'),
    lineCount: 3,
    orderCount: 2,
    amount: 150,
    currency: 'ETB',
    status: 'PENDING_APPROVAL',
    note: null,
    preparedById: 'maker',
    approvedById: null,
    approvedAt: null,
    paymentReference: null,
    paidOn: null,
    paidToAccount: null,
    paymentNote: null,
    paymentRecordedById: null,
    paymentRecordedAt: null,
    voidedById: null,
    voidedAt: null,
    voidReason: null,
    createdAt: new Date('2026-11-03T06:00:00Z'),
    updatedAt: new Date('2026-11-03T06:00:00Z'),
    ...overrides,
  };
}

/** The store, in memory: settlements by id and the orders no longer delivered. */
function fakeStore() {
  const rows = new Map<string, SettlementRecord>();
  const undelivered = new Map<string, Array<{ orderId: string; status: string | null }>>();
  const store = {
    rows,
    undelivered,
    find: vi.fn((id: string) => Promise.resolve(rows.get(id) ?? null)),
    findByPaymentReference: vi.fn((reference: string) =>
      Promise.resolve([...rows.values()].find((s) => s.paymentReference === reference) ?? null),
    ),
    undeliveredOrders: vi.fn((id: string) => Promise.resolve(undelivered.get(id) ?? [])),
    settlementLines: vi.fn(() => Promise.resolve([])),
    userNames: vi.fn(() => Promise.resolve(new Map<string, string>())),
    merchant: vi.fn((id: string) =>
      Promise.resolve(
        id === 'm1' ? { id, name: 'Hello Beg', branchId: 'b1', accountNumber: null } : null,
      ),
    ),
    prepare: vi.fn(),
    move: vi.fn(
      (id: string, from: string, to: SettlementRecord['status'], changes: SettlementChanges) => {
        const row = rows.get(id);
        if (!row || row.status !== from) return Promise.resolve(null);
        const moved = { ...row, ...changes, status: to };
        rows.set(id, moved);
        return Promise.resolve(moved);
      },
    ),
  };
  return store;
}

describe('SettlementService', () => {
  let store: ReturnType<typeof fakeStore>;
  let audit: { log: ReturnType<typeof vi.fn> };
  let service: SettlementService;
  const today = addisDay(new Date());

  beforeEach(() => {
    store = fakeStore();
    audit = { log: vi.fn(() => Promise.resolve()) };
    service = new SettlementService(
      store as unknown as SettlementStore,
      audit as unknown as BusinessAudit,
    );
  });

  describe('approval', () => {
    it('is never given by the person who prepared it', async () => {
      store.rows.set('s1', settlement());
      const result = await service.approve(actor('maker', ['approve']), ['s1']);
      expect(result.approved).toEqual([]);
      expect(result.refused[0]?.reason).toMatch(/another person approves/);
      expect(store.rows.get('s1')?.status).toBe('PENDING_APPROVAL');
    });

    it('moves it to approved and records the checker', async () => {
      store.rows.set('s1', settlement());
      const result = await service.approve(checker, ['s1']);
      expect(result.approved).toEqual([{ id: 's1', reference: 'DS-261103-AAAAAA' }]);
      expect(store.rows.get('s1')).toMatchObject({ status: 'APPROVED', approvedById: 'checker' });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DISCOUNT_SETTLEMENT_APPROVED', entityId: 's1' }),
      );
    });

    it('is refused while an order in it is no longer delivered', async () => {
      store.rows.set('s1', settlement());
      store.undelivered.set('s1', [{ orderId: 'cm0order00000abc123', status: 'ON_DELIVERY' }]);
      const result = await service.approve(checker, ['s1']);
      expect(result.refused[0]?.reason).toMatch(/#ABC123 is no longer delivered/);
    });

    it('needs the approve flag and refuses merchant users', async () => {
      await expect(service.approve(maker, ['s1'])).rejects.toThrow(/not allowed/);
      await expect(
        service.approve(actor('mu', ['read', 'approve'], { merchantId: 'm1' }), ['s1']),
      ).rejects.toThrow(/only view/);
    });

    it('decides each settlement on its own', async () => {
      store.rows.set('s1', settlement());
      store.rows.set('s2', settlement({ id: 's2', reference: 'DS-2', preparedById: 'checker' }));
      const result = await service.approve(checker, ['s1', 's2', 'missing']);
      expect(result.approved.map((a) => a.id)).toEqual(['s1']);
      expect(result.refused.map((r) => r.id)).toEqual(['s2', 'missing']);
    });
  });

  describe('recording the payment', () => {
    const payment = { reference: ' ft24310abc12 ', paidOn: today, paidToAccount: '1000123456789' };

    it('marks an approved settlement paid with the reference in one spelling', async () => {
      store.rows.set('s1', settlement({ status: 'APPROVED', approvedById: 'checker' }));
      await service.recordPayment(maker, 's1', payment);
      expect(store.rows.get('s1')).toMatchObject({
        status: 'PAID',
        paymentReference: 'FT24310ABC12',
        paidOn: today,
        paymentRecordedById: 'maker',
      });
    });

    it('waits for the approval', async () => {
      store.rows.set('s1', settlement());
      await expect(service.recordPayment(maker, 's1', payment)).rejects.toThrow(/not approved yet/);
    });

    it('never records a settlement twice', async () => {
      store.rows.set('s1', settlement({ status: 'PAID', paymentReference: 'FT1' }));
      await expect(service.recordPayment(maker, 's1', payment)).rejects.toThrow(/already paid/);
    });

    it('never records one transfer on two settlements', async () => {
      store.rows.set('s1', settlement({ status: 'APPROVED' }));
      store.rows.set(
        's2',
        settlement({ id: 's2', reference: 'DS-2', status: 'PAID', paymentReference: 'FT24310ABC12' }),
      );
      await expect(service.recordPayment(maker, 's1', payment)).rejects.toThrow(
        /already recorded on settlement DS-2/,
      );
      expect(store.rows.get('s1')?.status).toBe('APPROVED');
    });

    it('reports a reference taken at the same moment', async () => {
      store.rows.set('s1', settlement({ status: 'APPROVED' }));
      store.move.mockRejectedValueOnce(new PaymentReferenceTakenError('taken'));
      await expect(service.recordPayment(maker, 's1', payment)).rejects.toThrow(/taken/);
    });

    it('refuses future dates, bad references and orders no longer delivered', async () => {
      store.rows.set('s1', settlement({ status: 'APPROVED' }));
      await expect(
        service.recordPayment(maker, 's1', { ...payment, paidOn: '2999-01-01' }),
      ).rejects.toThrow(/future/);
      await expect(
        service.recordPayment(maker, 's1', { ...payment, paidOn: '2026-10-01' }),
      ).rejects.toThrow(/before the orders/);
      await expect(
        service.recordPayment(maker, 's1', { ...payment, reference: '=1+1' }),
      ).rejects.toThrow(/transfer reference/);
      store.undelivered.set('s1', [{ orderId: 'order-x', status: 'CANCELLED' }]);
      await expect(service.recordPayment(maker, 's1', payment)).rejects.toThrow(/Void this/);
    });
  });

  describe('voiding', () => {
    it('frees an unpaid settlement, with the reason', async () => {
      store.rows.set('s1', settlement({ status: 'APPROVED' }));
      await service.void(maker, 's1', { reason: 'Wrong cut-off day' });
      expect(store.move).toHaveBeenCalledWith(
        's1',
        'APPROVED',
        'VOID',
        expect.objectContaining({ voidedById: 'maker', voidReason: 'Wrong cut-off day' }),
      );
    });

    it('lets a checker reject one waiting for approval, but not an approved one', async () => {
      store.rows.set('s1', settlement());
      store.rows.set('s2', settlement({ id: 's2', status: 'APPROVED' }));
      await service.void(checker, 's1', { reason: 'Amount looks wrong' });
      expect(store.rows.get('s1')?.status).toBe('VOID');
      await expect(service.void(checker, 's2', { reason: 'Changed my mind' })).rejects.toThrow(
        /not allowed/,
      );
    });

    it('never voids a paid settlement', async () => {
      store.rows.set('s1', settlement({ status: 'PAID' }));
      await expect(service.void(maker, 's1', { reason: 'Paid twice?' })).rejects.toThrow(
        /money has been transferred/,
      );
    });
  });

  describe('visibility', () => {
    it('hides other merchants’ settlements from merchant users and other branches', async () => {
      store.rows.set('s1', settlement());
      const otherMerchant = actor('mu', ['read'], { merchantId: 'm2' });
      const otherBranch = actor('bs', ['read'], { branchId: 'b2' });
      await expect(service.detail(otherMerchant, 's1')).rejects.toThrow(/not found/);
      await expect(service.detail(otherBranch, 's1')).rejects.toThrow(/not found/);
      const own = await service.detail(actor('mu', ['read'], { merchantId: 'm1' }), 's1');
      expect(own.actions).toEqual({ approve: false, recordPayment: false, void: false });
    });

    it('tells the preparer that someone else approves', async () => {
      store.rows.set('s1', settlement());
      const detail = await service.detail(actor('maker', ['read', 'approve']), 's1');
      expect(detail.actions.approve).toBe(false);
      expect(detail.approveNote).toMatch(/another person approves/);
    });
  });

  describe('preparing', () => {
    it('reports merchants with nothing due and discounts taken meanwhile', async () => {
      store.prepare.mockResolvedValueOnce(null);
      let result = await service.prepare(maker, { cutoffDate: today, merchantIds: ['m1', 'zz'] });
      expect(result.created).toEqual([]);
      expect(result.skipped.map((s) => s.reason)).toEqual([
        expect.stringMatching(/Nothing is due/),
        'Merchant not found.',
      ]);

      store.prepare.mockRejectedValueOnce(new DiscountsTakenError('taken'));
      result = await service.prepare(maker, { cutoffDate: today, merchantIds: ['m1'] });
      expect(result.skipped[0]?.reason).toMatch(/same moment/);
    });

    it('refuses a cut-off day in the future', async () => {
      await expect(
        service.prepare(maker, { cutoffDate: '2999-01-01', merchantIds: ['m1'] }),
      ).rejects.toThrow(/future/);
    });

    it('creates the settlement and audits it', async () => {
      store.prepare.mockResolvedValueOnce(settlement());
      const result = await service.prepare(maker, {
        cutoffDate: today,
        merchantIds: ['m1', 'm1'],
        note: ' Week 45 ',
      });
      expect(result.created).toHaveLength(1);
      expect(store.prepare).toHaveBeenCalledTimes(1);
      expect(store.prepare).toHaveBeenCalledWith(
        expect.objectContaining({ merchantId: 'm1', note: 'Week 45', preparedById: 'maker' }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DISCOUNT_SETTLEMENT_PREPARED' }),
      );
    });
  });
});
