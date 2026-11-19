import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakeCustomerDirectory,
  FakeReferralStore,
  audit,
  changeRequests,
} from '../testing/fakes.js';
import { ReferralReportService, customerView } from './referral-report.service.js';
import type {
  ReferralFigures,
  ReferralReports,
  ReferredOrderFilter,
  ReferredOrderRow,
} from './referral-reports.ports.js';
import { ReferralRulesService } from './referral-rules.service.js';

const AFFILIATE_PHONE = '251911000001';

const row = (overrides: Partial<ReferredOrderRow> = {}): ReferredOrderRow => ({
  referralId: 'ref-1',
  orderId: 'cmorder00a1b2c3',
  placedAt: new Date('2026-11-02T10:00:00Z'),
  codeUsed: 'ALI123',
  affiliate: { id: 'aff-1', code: 'ALI123', name: 'Ali Mohammed' },
  customerId: '251922000002',
  paymentType: 'DIRECT',
  ruleVersion: 1,
  status: 'EARNED',
  statusReason: null,
  order: {
    status: 'DELIVERED',
    paymentType: 'DIRECT',
    totalCents: 150_000,
    directPaid: true,
    bnplDisbursed: false,
    disbursementFailed: false,
  },
  commission: {
    points: 150,
    reversedPoints: 0,
    status: 'PENDING',
    eligibleCents: 150_000,
    holdUntil: new Date('2026-11-09T10:00:00Z'),
    availableAt: null,
    reason: null,
  },
  ...overrides,
});

/** Reports over a fixed list of rows (the SQL is covered against SQL Server in Phase 8). */
class FakeReports implements ReferralReports {
  rows: ReferredOrderRow[] = [];
  filters: ReferredOrderFilter[] = [];
  unprocessed = 0;
  unprocessedBefore: Date[] = [];
  unprocessedQualified(before: Date) {
    this.unprocessedBefore.push(before);
    return Promise.resolve(this.unprocessed);
  }
  figures(): Promise<ReferralFigures> {
    return Promise.resolve({
      affiliates: { ACTIVE: 2, INACTIVE: 1, SELF: 2, ADMIN: 1 },
      referredOrders: { ATTRIBUTED: 1, EARNED: 3, NOT_ELIGIBLE: 1, CANCELLED: 0 },
      points: {
        pendingPoints: 150,
        availablePoints: 300,
        takenBackPoints: 0,
        eligibleCents: 450_000,
        commissions: 3,
      },
      top: [],
    });
  }
  referredOrders(filter: ReferredOrderFilter) {
    this.filters.push(filter);
    const rows = this.rows.filter(
      (r) => !filter.affiliateId || r.affiliate.id === filter.affiliateId,
    );
    return Promise.resolve({ rows, total: rows.length });
  }
}

let store: FakeReferralStore;
let reports: FakeReports;
let service: ReferralReportService;

beforeEach(() => {
  store = new FakeReferralStore().withRules({ enabled: true, budgetPoints: 1000 });
  reports = new FakeReports();
  const rules = new ReferralRulesService(store, changeRequests(), audit());
  service = new ReferralReportService(reports, store, new FakeCustomerDirectory(), rules);
});

describe('referral reports', () => {
  it('adds the program in force and the budget left to the figures', async () => {
    const overview = await service.overview({});
    expect(overview).toMatchObject({
      referredOrders: { EARNED: 3 },
      points: { pendingPoints: 150, availablePoints: 300 },
      program: {
        open: true,
        ruleVersion: 1,
        pendingChange: false,
        budget: { points: 1000, used: 0, left: 1000 },
      },
    });
    expect(overview.program.description.length).toBeGreaterThan(0);
  });

  it('shows an affiliate their own referred orders, without anything about the buyer', async () => {
    const ali = store.withAffiliate({ customerId: AFFILIATE_PHONE, code: 'ALI123' });
    reports.rows = [row({ affiliate: { id: ali.id, code: 'ALI123', name: 'Ali Mohammed' } })];
    const mine = await service.forCustomer(AFFILIATE_PHONE);
    expect(reports.filters[0]).toMatchObject({ affiliateId: ali.id });
    expect(mine).toEqual({
      total: 1,
      rows: [
        {
          reference: '#A1B2C3',
          placedAt: new Date('2026-11-02T10:00:00Z'),
          state: 'PENDING',
          points: 150,
          availableOn: new Date('2026-11-09T10:00:00Z'),
          note: 'Pending until the return period ends.',
        },
      ],
    });
    expect(JSON.stringify(mine)).not.toContain('251922000002');
  });

  it('tells staff what each referred order not settled yet waits for', async () => {
    const facts = {
      status: 'DELIVERED',
      paymentType: 'DIRECT',
      totalCents: 1000,
      directPaid: false,
      bnplDisbursed: false,
      disbursementFailed: false,
    };
    const waiting = { status: 'ATTRIBUTED' as const, commission: null };
    reports.rows = [
      row({ ...waiting, referralId: 'r1', order: { ...facts, status: 'ON_DELIVERY' } }),
      row({ ...waiting, referralId: 'r2', order: facts }),
      row({
        ...waiting,
        referralId: 'r3',
        paymentType: 'BNPL',
        order: { ...facts, paymentType: 'BNPL', disbursementFailed: true },
      }),
      row({ ...waiting, referralId: 'r4', order: { ...facts, directPaid: true } }),
      row({ referralId: 'r5' }),
    ];

    const { rows } = await service.referredOrders({ page: 1, pageSize: 20 });

    expect(rows.map((r) => [r.referralId, r.waitingFor])).toEqual([
      ['r1', 'DELIVERY'],
      ['r2', 'PAYMENT'],
      ['r3', 'DISBURSEMENT_FAILED'],
      // Delivered and paid, yet not earned: the earnings run has not been.
      ['r4', 'EARNINGS_RUN'],
      ['r5', null],
    ]);
  });

  it('counts paid orders the earnings run has left alone for 15 minutes', async () => {
    reports.unprocessed = 2;
    const overview = await service.overview({}, new Date('2026-11-18T13:00:00Z'));
    expect(overview.earnings).toEqual({ unprocessed: 2, unprocessedAfterMinutes: 15, more: false });
    expect(reports.unprocessedBefore).toEqual([new Date('2026-11-18T12:45:00Z')]);
  });

  it('shows nothing to a customer who is not an affiliate', async () => {
    expect(await service.forCustomer('251900000000')).toEqual({ rows: [], total: 0 });
    expect(reports.filters).toHaveLength(0);
  });

  it('says in plain words where each referred order stands', () => {
    expect(customerView(row({ status: 'ATTRIBUTED', commission: null }))).toMatchObject({
      state: 'WAITING',
      points: null,
    });
    expect(
      customerView(
        row({
          status: 'NOT_ELIGIBLE',
          statusReason: 'Below the minimum amount paid in money',
          commission: null,
        }),
      ),
    ).toMatchObject({ state: 'NOT_ELIGIBLE', note: 'Below the minimum amount paid in money' });
    expect(customerView(row({ status: 'CANCELLED', commission: null }))).toMatchObject({
      state: 'CANCELLED',
    });
    const available = row().commission!;
    expect(
      customerView(row({ commission: { ...available, status: 'AVAILABLE', reversedPoints: 50 } })),
    ).toMatchObject({ state: 'AVAILABLE', points: 100 });
    expect(customerView(row({ commission: { ...available, status: 'CANCELLED' } }))).toMatchObject({
      state: 'CANCELLED',
      points: 0,
    });
    expect(
      customerView(row({ commission: { ...available, status: 'REVERSED', reversedPoints: 150 } })),
    ).toMatchObject({ state: 'TAKEN_BACK', points: 0 });
  });
});
