import { vi } from 'vitest';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { ChangeRequestSubmitter } from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import {
  GuardViolationError,
  applyEntry,
  balancesFromLedger,
  entryEffect,
  reconcile,
  type Balances,
} from '../domain/ledger.js';
import type { PointsConfig } from '../domain/points-config.js';
import { pointsConfigSchema } from '../application/points-config.schema.js';
import {
  InsufficientPointsError,
  WalletNotFoundError,
  type ConfigVersionRecord,
  type NewRedemption,
  type PointsStore,
  type PostEntry,
  type PostResult,
  type RedemptionRecord,
  type RedemptionStatus,
  type TransactionRecord,
  type TransactionRunner,
  type WalletRecord,
} from '../application/points.ports.js';

/** In-memory test doubles for Points & Rewards, following the same domain rules as the Prisma store. */

export function staff(id: string): GebeyaActor {
  return {
    id,
    phoneNumber: id,
    roleName: 'Points',
    isSuperAdmin: false,
    loanProviderId: null,
    branchId: null,
    merchantId: null,
    can: (module) => module === 'points',
    canEntity: () => false,
    hasRole: () => false,
  };
}

export const audit = () =>
  ({ log: vi.fn().mockResolvedValue(undefined) }) as unknown as BusinessAudit;

export function changeRequests(): ChangeRequestSubmitter & {
  submitted: Array<{ payload: unknown }>;
} {
  const submitted: Array<{ payload: unknown }> = [];
  return {
    submitted,
    submit: vi.fn(async (change) => {
      submitted.push(change);
      const now = new Date();
      return {
        id: `chg-${submitted.length}`,
        entityType: change.entityType,
        entityId: change.entityId ?? null,
        changeType: change.changeType,
        payload: JSON.stringify(change.payload),
        status: 'PENDING',
        createdById: change.createdById,
        createdAt: now,
        updatedAt: now,
      };
    }),
    hasPending: vi.fn(async () => false),
  };
}

/** Runs work as one unit: on failure, the store is restored to how it was (a rollback). */
export class FakeTransactionRunner implements TransactionRunner {
  constructor(private readonly store: FakePointsStore) {}
  async run<T>(work: () => Promise<T>): Promise<T> {
    const snapshot = this.store.snapshot();
    try {
      return await work();
    } catch (error) {
      this.store.restore(snapshot);
      throw error;
    }
  }
}

export class FakePointsStore implements PointsStore {
  wallets: WalletRecord[] = [];
  transactions: TransactionRecord[] = [];
  redemptions: RedemptionRecord[] = [];
  configs: ConfigVersionRecord[] = [];
  /** Order statuses, for redemptionsToSettle. */
  orderStatus = new Map<string, string>();
  /** LOYALTY_POINTS discount cents on each order's lines, for reconciliation. */
  orderDiscountCents = new Map<string, number>();
  private seq = 0;

  snapshot() {
    return JSON.stringify({
      wallets: this.wallets,
      transactions: this.transactions,
      redemptions: this.redemptions,
    });
  }
  restore(json: string) {
    const revive = (key: string, value: unknown) =>
      typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && key !== 'reference'
        ? new Date(value)
        : value;
    const s = JSON.parse(json, revive);
    this.wallets = s.wallets;
    this.transactions = s.transactions;
    this.redemptions = s.redemptions;
  }

  withConfig(input: Partial<PointsConfig>): this {
    this.configs.push({
      version: this.configs.length + 1,
      config: pointsConfigSchema.parse(input),
      createdById: 'maker',
      approvedById: 'checker',
      createdAt: new Date(),
    });
    return this;
  }

  async latestConfig() {
    return this.configs[this.configs.length - 1] ?? null;
  }
  async listConfigVersions() {
    return [...this.configs].reverse();
  }
  async publishConfig(input: Parameters<PointsStore['publishConfig']>[0]) {
    const record: ConfigVersionRecord = {
      version: this.configs.length + 1,
      config: input.config,
      createdById: input.createdById,
      approvedById: input.approvedById,
      createdAt: new Date(),
    };
    this.configs.push(record);
    return record;
  }

  async findWallet(customerId: string) {
    return this.wallets.find((w) => w.customerId === customerId) ?? null;
  }
  async ensureWallet(customerId: string) {
    const existing = await this.findWallet(customerId);
    if (existing) return existing;
    const now = new Date();
    const wallet: WalletRecord = {
      id: `w-${++this.seq}`,
      customerId,
      pendingPoints: 0,
      availablePoints: 0,
      reservedPoints: 0,
      totalEarned: 0,
      totalRedeemed: 0,
      totalReversed: 0,
      totalAdjusted: 0,
      version: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.wallets.push(wallet);
    return wallet;
  }

  async post(entry: PostEntry): Promise<PostResult> {
    const effect = entryEffect(entry.type, entry.points);
    const wallet = this.wallets.find((w) => w.customerId === entry.customerId);
    if (!wallet) throw new WalletNotFoundError(entry.customerId);
    wallet.version++;
    const existing = this.transactions.find((t) => t.idempotencyKey === entry.idempotencyKey);
    if (existing) return { transaction: existing, wallet, duplicate: true };
    let next: Balances;
    try {
      next = applyEntry(wallet, entry.type, effect);
    } catch (error) {
      if (error instanceof GuardViolationError)
        throw new InsufficientPointsError(error.violation, error.balances);
      throw error;
    }
    Object.assign(wallet, next, { updatedAt: new Date() });
    const transaction: TransactionRecord = {
      id: `t-${++this.seq}`,
      reference: `PTS-261105-${String(this.seq).padStart(8, '0')}`,
      idempotencyKey: entry.idempotencyKey,
      walletId: wallet.id,
      type: entry.type,
      points: effect.points,
      pendingDelta: effect.pendingDelta,
      availableDelta: effect.availableDelta,
      reservedDelta: effect.reservedDelta,
      pendingAfter: next.pendingPoints,
      availableAfter: next.availablePoints,
      reservedAfter: next.reservedPoints,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      ratePoints: entry.rate?.ratePoints ?? null,
      rateBirrCents: entry.rate?.rateBirrCents ?? null,
      birrCents: entry.birrCents ?? null,
      status: 'POSTED',
      note: entry.note ?? null,
      createdById: entry.createdById ?? null,
      approvedById: entry.approvedById ?? null,
      createdAt: new Date(),
    };
    this.transactions.push(transaction);
    return { transaction, wallet, duplicate: false };
  }

  async listWallets() {
    return { rows: this.wallets, total: this.wallets.length };
  }
  async listTransactions(filter: { customerId?: string; page: number; pageSize: number }) {
    const wallet = filter.customerId
      ? this.wallets.find((w) => w.customerId === filter.customerId)
      : null;
    const rows = this.transactions
      .filter((t) => !filter.customerId || t.walletId === wallet?.id)
      .reverse();
    return {
      rows: rows.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize),
      total: rows.length,
    };
  }
  async totals() {
    const sum = (k: keyof Balances) => this.wallets.reduce((n, w) => n + w[k], 0);
    return {
      wallets: this.wallets.length,
      pendingPoints: sum('pendingPoints'),
      availablePoints: sum('availablePoints'),
      reservedPoints: sum('reservedPoints'),
      totalEarned: sum('totalEarned'),
      totalRedeemed: sum('totalRedeemed'),
      totalReversed: sum('totalReversed'),
      totalAdjusted: sum('totalAdjusted'),
    };
  }

  async createRedemption(input: NewRedemption) {
    if (
      this.redemptions.some((r) => r.orderId === input.orderId || r.requestId === input.requestId)
    )
      throw new Error('Unique constraint failed on PointsRedemption');
    const record: RedemptionRecord = {
      id: `r-${++this.seq}`,
      orderId: input.orderId,
      walletId: input.walletId,
      customerId: input.customerId,
      requestId: input.requestId,
      points: input.points,
      discountCents: input.discountCents,
      ratePoints: input.rate.ratePoints,
      rateBirrCents: input.rate.rateBirrCents,
      configVersion: input.configVersion,
      paymentType: input.paymentType,
      status: 'RESERVED',
      refundedPoints: 0,
      closedAt: null,
      createdAt: new Date(),
    };
    this.redemptions.push(record);
    return record;
  }
  async findRedemptionByOrder(orderId: string) {
    return this.redemptions.find((r) => r.orderId === orderId) ?? null;
  }
  async findRedemptionByRequest(requestId: string) {
    return this.redemptions.find((r) => r.requestId === requestId) ?? null;
  }
  async transitionRedemption(
    orderId: string,
    from: readonly RedemptionStatus[],
    to: RedemptionStatus,
    data: { refundedPoints?: number; closedAt?: Date | null; whenRefunded?: number } = {},
  ) {
    const r = this.redemptions.find((x) => x.orderId === orderId);
    if (!r || !from.includes(r.status)) return false;
    if (data.whenRefunded != null && r.refundedPoints !== data.whenRefunded) return false;
    r.status = to;
    if (data.refundedPoints != null) r.refundedPoints = data.refundedPoints;
    if (data.closedAt !== undefined) r.closedAt = data.closedAt;
    return true;
  }
  async redemptionsToSettle() {
    return this.redemptions
      .map((r) => ({ ...r, orderStatus: this.orderStatus.get(r.orderId) ?? null }))
      .filter(
        (r) =>
          (r.status === 'RESERVED' &&
            (r.orderStatus === 'DELIVERED' ||
              r.orderStatus === 'CANCELLED' ||
              r.orderStatus === null)) ||
          (r.status === 'REDEEMED' && r.orderStatus === 'CANCELLED'),
      );
  }

  async walletMismatches() {
    return this.wallets.flatMap((w) => {
      const ledger = balancesFromLedger(this.transactions.filter((t) => t.walletId === w.id));
      const fields = reconcile(w, ledger);
      return fields.length ? [{ customerId: w.customerId, fields, wallet: w, ledger }] : [];
    });
  }
  async redemptionMismatches() {
    return this.redemptions
      .map((r) => ({
        orderId: r.orderId,
        status: r.status,
        orderStatus: this.orderStatus.get(r.orderId) ?? null,
        redemptionCents: r.discountCents,
        orderDiscountCents: this.orderDiscountCents.get(r.orderId) ?? 0,
      }))
      .filter((m) =>
        m.status === 'RELEASED'
          ? m.orderStatus === 'DELIVERED'
          : m.redemptionCents !== m.orderDiscountCents,
      );
  }
  async reservedMismatches() {
    return this.wallets.flatMap((w) => {
      const open = this.redemptions
        .filter((r) => r.walletId === w.id && r.status === 'RESERVED')
        .reduce((n, r) => n + r.points, 0);
      return open === w.reservedPoints
        ? []
        : [{ customerId: w.customerId, walletReserved: w.reservedPoints, openRedemptions: open }];
    });
  }
}
