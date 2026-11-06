import { vi } from 'vitest';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { BusinessClock } from '#modules/gebeya-core/application/business-clock.js';
import type { ChangeRequestSubmitter } from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import {
  AlreadyAffiliateError,
  CodeTakenError,
  type AffiliateRecord,
  type CommissionRecord,
  type CommissionStatus,
  type CommissionToSettle,
  type CustomerDirectory,
  type NewAffiliate,
  type NewCommission,
  type NewOrderReferral,
  type OpenReferral,
  type OrderReferralRecord,
  type ReferralStore,
  type ReferredOrderFacts,
  type RuleSetRecord,
} from '../application/referral.ports.js';
import {
  referralRulesSchema,
  type ReferralRulesInput,
} from '../application/referral-rules.schema.js';
import type { CustomerFacts } from '../domain/registration.js';

/** Test doubles for the referral module: an in-memory store and customer directory. */

export function staff(id: string): GebeyaActor {
  return {
    id,
    phoneNumber: id,
    roleName: 'Affiliates',
    isSuperAdmin: false,
    loanProviderId: null,
    branchId: null,
    merchantId: null,
    can: (module) => module === 'affiliates',
    canEntity: () => false,
    hasRole: () => false,
  };
}

export const audit = () =>
  ({ log: vi.fn().mockResolvedValue(undefined) }) as unknown as BusinessAudit;

export const clock = (asOf = new Date('2026-11-05T09:00:00Z')) =>
  ({ asOfDate: () => asOf, simulated: false }) as unknown as BusinessClock;

export function changeRequests(): ChangeRequestSubmitter & { submitted: unknown[] } {
  const submitted: unknown[] = [];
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

export class FakeReferralStore implements ReferralStore {
  versions: RuleSetRecord[] = [];
  affiliates: AffiliateRecord[] = [];
  referrals: OrderReferralRecord[] = [];
  /** Codes `createAffiliate` refuses as taken, once each (simulates a clash). */
  takenCodes = new Set<string>();
  private seq = 0;

  withRules(input: ReferralRulesInput, version = this.versions.length + 1): this {
    this.versions.push({
      version,
      rules: referralRulesSchema.parse(input),
      createdById: 'maker',
      approvedById: 'checker',
      createdAt: new Date('2026-11-01T00:00:00Z'),
    });
    return this;
  }

  withAffiliate(
    partial: Partial<AffiliateRecord> & Pick<AffiliateRecord, 'customerId' | 'code'>,
  ): AffiliateRecord {
    const now = new Date('2026-11-01T00:00:00Z');
    const affiliate: AffiliateRecord = {
      id: `aff-${++this.seq}`,
      name: 'Ali Mohammed',
      source: 'SELF',
      status: 'ACTIVE',
      statusReason: null,
      createdById: null,
      statusChangedById: null,
      statusChangedAt: null,
      createdAt: now,
      updatedAt: now,
      ...partial,
    };
    this.affiliates.push(affiliate);
    return affiliate;
  }

  async latestRules() {
    return [...this.versions].sort((a, b) => b.version - a.version)[0] ?? null;
  }
  async rulesVersion(version: number) {
    return this.versions.find((v) => v.version === version) ?? null;
  }
  async listRuleVersions() {
    return this.versions.map((v) => ({
      version: v.version,
      createdById: v.createdById!,
      approvedById: v.approvedById!,
      createdAt: v.createdAt!,
    }));
  }
  async publishRules(input: Parameters<ReferralStore['publishRules']>[0]) {
    const record: RuleSetRecord = {
      version: (await this.latestRules())?.version ?? 0,
      rules: input.rules,
      createdById: input.createdById,
      approvedById: input.approvedById,
      createdAt: new Date(),
    };
    record.version += 1;
    this.versions.push(record);
    return record;
  }
  async findAffiliate(id: string) {
    return this.affiliates.find((a) => a.id === id) ?? null;
  }
  async findAffiliateByCode(code: string) {
    return this.affiliates.find((a) => a.code === code) ?? null;
  }
  async findAffiliateByCustomer(phones: readonly string[]) {
    return this.affiliates.find((a) => phones.includes(a.customerId)) ?? null;
  }
  async createAffiliate(input: NewAffiliate) {
    if (this.takenCodes.delete(input.code) || this.affiliates.some((a) => a.code === input.code))
      throw new CodeTakenError();
    if (this.affiliates.some((a) => a.customerId === input.customerId))
      throw new AlreadyAffiliateError();
    return this.withAffiliate({ ...input, status: 'ACTIVE' });
  }
  async setAffiliateStatus(id: string, input: Parameters<ReferralStore['setAffiliateStatus']>[1]) {
    const affiliate = this.affiliates.find((a) => a.id === id)!;
    Object.assign(affiliate, {
      status: input.status,
      statusReason: input.reason,
      statusChangedById: input.actorId,
      statusChangedAt: input.at,
    });
    return affiliate;
  }
  async listAffiliates() {
    return {
      rows: this.affiliates.map((a) => ({
        ...a,
        referredOrders: this.referrals.filter((r) => r.affiliateId === a.id).length,
      })),
      total: this.affiliates.length,
    };
  }
  async countReferredOrdersSince(affiliateId: string, since: Date) {
    return this.referrals.filter((r) => r.affiliateId === affiliateId && r.createdAt >= since)
      .length;
  }
  async createOrderReferral(input: NewOrderReferral) {
    if (this.referrals.some((r) => r.orderId === input.orderId))
      throw new Error('Unique constraint failed on OrderReferral_orderId_key');
    const record: OrderReferralRecord = {
      ...input,
      id: `ref-${String(++this.seq).padStart(4, '0')}`,
      status: 'ATTRIBUTED',
      statusReason: null,
      createdAt: new Date(),
    };
    this.referrals.push(record);
    return record;
  }

  // ── Earning ──────────────────────────────────────────────────────────────
  /** Order facts by order id (what the database would join). */
  orders = new Map<string, ReferredOrderFacts>();
  commissions: CommissionRecord[] = [];

  setOrder(orderId: string, facts: Partial<ReferredOrderFacts>) {
    const current = this.orders.get(orderId) ?? {
      status: 'ON_DELIVERY',
      paymentType: 'DIRECT',
      totalCents: 150_000,
      directPaid: false,
      bnplDisbursed: false,
    };
    this.orders.set(orderId, { ...current, ...facts });
  }

  async openReferrals(limit: number, afterId?: string): Promise<OpenReferral[]> {
    return this.referrals
      .filter((r) => r.status === 'ATTRIBUTED' && (!afterId || r.id > afterId))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((r) => {
        const a = this.affiliates.find((x) => x.id === r.affiliateId)!;
        return {
          ...r,
          order: this.orders.get(r.orderId) ?? null,
          affiliate: { id: a.id, customerId: a.customerId, status: a.status },
        };
      });
  }
  async closeReferral(
    id: string,
    status: Exclude<OrderReferralRecord['status'], 'ATTRIBUTED'>,
    reason: string | null,
  ) {
    const r = this.referrals.find((x) => x.id === id);
    if (!r || r.status !== 'ATTRIBUTED') return false;
    Object.assign(r, { status, statusReason: reason });
    return true;
  }
  async earnedPoints(filter: { affiliateId?: string; since?: Date }) {
    return this.commissions
      .filter(
        (c) =>
          (!filter.affiliateId || c.affiliateId === filter.affiliateId) &&
          (!filter.since || c.createdAt >= filter.since),
      )
      .reduce((n, c) => n + c.points - c.reversedPoints, 0);
  }
  async createCommission(input: NewCommission): Promise<CommissionRecord> {
    if (this.commissions.some((c) => c.orderId === input.orderId))
      throw new Error('Unique constraint failed on ReferralCommission_orderId_key');
    const record: CommissionRecord = {
      ...input,
      id: `com-${++this.seq}`,
      reversedPoints: 0,
      status: 'PENDING',
      availableAt: null,
      closedAt: null,
      reason: null,
      createdAt: this.now ?? new Date(),
    };
    this.commissions.push(record);
    return record;
  }
  /** The clock commissions are created at (tests of monthly caps). */
  now: Date | null = null;
  async findCommissionByOrder(orderId: string) {
    return this.commissions.find((c) => c.orderId === orderId) ?? null;
  }
  async commissionsToSettle(now: Date): Promise<CommissionToSettle[]> {
    return this.commissions
      .map((c) => ({ ...c, orderStatus: this.orders.get(c.orderId)?.status ?? null }))
      .filter(
        (c) =>
          (c.status === 'PENDING' && (c.holdUntil <= now || c.orderStatus !== 'DELIVERED')) ||
          (c.status === 'AVAILABLE' && c.orderStatus !== 'DELIVERED'),
      );
  }
  async transitionCommission(
    id: string,
    from: readonly CommissionStatus[],
    to: CommissionStatus,
    data: Parameters<ReferralStore['transitionCommission']>[3],
  ) {
    const c = this.commissions.find((x) => x.id === id);
    if (!c || !from.includes(c.status)) return false;
    if (data.whenReversed != null && c.reversedPoints !== data.whenReversed) return false;
    const { whenReversed: _ignored, ...changes } = data;
    Object.assign(c, { status: to }, changes);
    return true;
  }
}

/** Customers keyed by phone; `links` groups phone numbers that share a bank account. */
export class FakeCustomerDirectory implements CustomerDirectory {
  facts_: Record<string, Partial<CustomerFacts>> = {};
  names: Record<string, string> = {};
  links: string[][] = [];

  async phonesOf(customerId: string) {
    const group = this.links.find((g) => g.includes(customerId)) ?? [customerId];
    return [customerId, ...group.filter((p) => p !== customerId)];
  }
  async facts(phones: readonly string[]): Promise<CustomerFacts> {
    const merged = phones.map((p) => this.facts_[p] ?? {});
    return {
      repaidLoans: merged.reduce((n, f) => n + (f.repaidLoans ?? 0), 0),
      hasOverdue: merged.some((f) => f.hasOverdue),
      isNpl: merged.some((f) => f.isNpl),
      hasLinkedAccount: merged.some((f) => f.hasLinkedAccount ?? true),
    };
  }
  async accountName(phones: readonly string[]) {
    for (const p of phones) if (this.names[p]) return this.names[p];
    return null;
  }
}
