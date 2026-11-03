import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  refused,
} from '#modules/gebeya-core/application/gebeya-error.js';
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import {
  FUNDED_STATES,
  LINE_STATES,
  OUTSTANDING_STATES,
  addisDay,
  dayEnd,
  dayStart,
  isDay,
  normalizePaymentReference,
  sumAmounts,
  type LineState,
  type SettlementStatus,
} from '../domain/settlement.js';
import {
  DiscountsTakenError,
  PaymentReferenceTakenError,
  SETTLEMENT_STORE,
  type DueMerchant,
  type LineFilter,
  type MerchantTotals,
  type SettlementFilter,
  type SettlementLineRecord,
  type SettlementRecord,
  type SettlementStore,
  type StateTotals,
  type Visibility,
} from './settlement.ports.js';

/** Permission module of the settlements (Create = prepare, Update = record payments, Delete = void, Approve). */
export const SETTLEMENTS_MODULE = 'discount-settlements';
/** Audit entity of every settlement event. */
export const SETTLEMENT_ENTITY = 'DiscountSettlement';

/** What the discounts report lists: a state, or a group of them. */
export const LINE_VIEWS = [...LINE_STATES, 'FUNDED', 'OUTSTANDING', 'ATTENTION', 'ALL'] as const;
export type LineView = (typeof LINE_VIEWS)[number];

export interface PeriodQuery {
  /** Orders placed from this day … */
  from?: string;
  /** … to this day, inclusive (Addis Ababa days). */
  to?: string;
  merchantId?: string;
}

export interface LinesQuery extends PeriodQuery {
  view: LineView;
  discountRuleId?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface SettlementListQuery {
  status?: SettlementStatus;
  merchantId?: string;
  search?: string;
  /** Prepared from this day to that day, inclusive. */
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export interface Totals extends StateTotals {
  /** Owed and not paid yet: due, waiting for approval, approved. */
  outstanding: { amount: number; count: number };
  /** Every discount the bank funds (cancelled orders left out). */
  funded: { amount: number; count: number };
  toRecover: number;
  blocked: number;
}

export type SettlementView = SettlementRecord & {
  preparedByName: string | null;
  approvedByName: string | null;
  paymentRecordedByName: string | null;
  voidedByName: string | null;
};

export type SettlementLineView = SettlementLineRecord & {
  orderRef: string;
  /** The order is no longer delivered. */
  attention: boolean;
};

export interface SettlementDetail {
  settlement: SettlementView;
  lines: SettlementLineView[];
  /** Why it cannot go ahead as it is (orders no longer delivered). */
  problems: string[];
  actions: { approve: boolean; recordPayment: boolean; void: boolean };
  /** Why the signed-in person cannot approve it, when that is the next step. */
  approveNote: string | null;
}

export type DueMerchantView = DueMerchant & {
  /** Problems the business team should know before paying. */
  warnings: string[];
};

export interface Access {
  merchantUser: boolean;
  prepare: boolean;
  approve: boolean;
  recordPayment: boolean;
  void: boolean;
}

const emptyTotals = (): StateTotals =>
  Object.fromEntries(LINE_STATES.map((state) => [state, { amount: 0, count: 0 }])) as StateTotals;

/** Adds `from` into `into`, in cents. */
function addTotals(into: StateTotals, from: StateTotals) {
  for (const state of LINE_STATES) {
    into[state] = {
      amount: sumAmounts([into[state].amount, from[state].amount]),
      count: into[state].count + from[state].count,
    };
  }
}

function groupOf(totals: StateTotals, states: readonly LineState[]) {
  return {
    amount: sumAmounts(states.map((state) => totals[state].amount)),
    count: states.reduce((sum, state) => sum + totals[state].count, 0),
  };
}

/**
 * Bank discount settlements: the report of every discount the bank funds,
 * what is due to each merchant, and the settlements that pay it (prepare,
 * approve by a second person, record the transfer, void before payment).
 */
@Injectable()
export class SettlementService {
  constructor(
    @Inject(SETTLEMENT_STORE) private readonly store: SettlementStore,
    private readonly audit: BusinessAudit,
  ) {}

  /** Today in Addis Ababa: cut-offs and payments can't be later. */
  today(): string {
    return addisDay(new Date());
  }

  access(actor: GebeyaActor): Access {
    const staff = !actor.merchantId;
    const can = (action: string) => staff && actor.can(SETTLEMENTS_MODULE, action);
    return {
      merchantUser: !staff,
      prepare: can('create'),
      approve: can('approve'),
      recordPayment: can('update'),
      void: can('delete') || can('approve'),
    };
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  /** Totals per merchant and per discount, for orders placed in the period. */
  async overview(actor: GebeyaActor, query: PeriodQuery) {
    const filter = this.lineFilter(actor, query);
    const settlementFilter: SettlementFilter = {
      visibility: filter.visibility,
      merchantId: query.merchantId,
    };
    const [merchants, discounts, settlements] = await Promise.all([
      this.store.merchantTotals(filter),
      this.store.discountTotals(filter),
      this.store.countByStatus(settlementFilter),
    ]);
    const totals = emptyTotals();
    for (const merchant of merchants) addTotals(totals, merchant.totals);
    return {
      period: { from: query.from ?? null, to: query.to ?? null },
      today: this.today(),
      totals: this.withGroups(totals, merchants),
      merchants: merchants
        .map((m) => ({ ...m, outstanding: groupOf(m.totals, OUTSTANDING_STATES) }))
        .sort(
          (a, b) =>
            b.outstanding.amount - a.outstanding.amount ||
            a.merchantName.localeCompare(b.merchantName),
        ),
      discounts: discounts
        .map((d) => ({
          ...d,
          funded: groupOf(d.totals, FUNDED_STATES),
          outstanding: groupOf(d.totals, OUTSTANDING_STATES),
        }))
        .sort((a, b) => b.funded.amount - a.funded.amount || a.name.localeCompare(b.name)),
      settlements,
      access: this.access(actor),
    };
  }

  /** The bank discounts themselves, newest order first. */
  async lines(actor: GebeyaActor, query: LinesQuery) {
    const filter = this.lineFilter(actor, query, query.view);
    const { items, total, amount } = await this.store.lines(filter, {
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return {
      items: items.map((line) => ({ ...line, orderRef: orderRef(line.orderId) })),
      total,
      amount,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  // ── Preparing ─────────────────────────────────────────────────────────────

  /** What each merchant is due for orders placed up to the cut-off day (today by default). */
  async due(actor: GebeyaActor, cutoffDate?: string) {
    this.require(actor, 'create', 'prepare settlements');
    const cutoff = this.checkCutoff(cutoffDate ?? this.today());
    const merchants = await this.store.due(this.visibility(actor), dayEnd(cutoff));
    const items: DueMerchantView[] = merchants
      .map((m) => ({ ...m, warnings: this.warningsFor(m) }))
      .sort((a, b) => b.amount - a.amount || a.merchantName.localeCompare(b.merchantName));
    return {
      cutoffDate: cutoff,
      today: this.today(),
      merchants: items,
      total: {
        amount: sumAmounts(items.map((m) => m.amount)),
        lineCount: items.reduce((sum, m) => sum + m.lineCount, 0),
        merchants: items.length,
      },
    };
  }

  /**
   * One settlement per merchant with everything due to it for orders placed up
   * to the cut-off day. Each waits for a second person's approval.
   */
  async prepare(
    actor: GebeyaActor,
    input: { cutoffDate: string; merchantIds: string[]; note?: string | null },
  ) {
    this.require(actor, 'create', 'prepare settlements');
    const cutoffDate = this.checkCutoff(input.cutoffDate);
    const note = input.note?.trim() || null;
    const created: SettlementView[] = [];
    const skipped: Array<{ merchantId: string; merchantName: string | null; reason: string }> = [];

    for (const merchantId of [...new Set(input.merchantIds)]) {
      const merchant = await this.store.merchant(merchantId);
      if (!merchant || !this.seesMerchant(actor, merchant)) {
        skipped.push({ merchantId, merchantName: null, reason: 'Merchant not found.' });
        continue;
      }
      try {
        const settlement = await this.store.prepare({
          merchantId,
          cutoffDate,
          cutoffEnd: dayEnd(cutoffDate),
          note,
          preparedById: actor.id,
        });
        if (!settlement) {
          skipped.push({
            merchantId,
            merchantName: merchant.name,
            reason: `Nothing is due for orders placed up to ${cutoffDate}.`,
          });
          continue;
        }
        await this.audit.log({
          actorId: actor.id,
          action: 'DISCOUNT_SETTLEMENT_PREPARED',
          entity: SETTLEMENT_ENTITY,
          entityId: settlement.id,
          details: {
            reference: settlement.reference,
            merchantId,
            merchantName: settlement.merchantName,
            amount: settlement.amount,
            lineCount: settlement.lineCount,
            cutoffDate,
          },
        });
        created.push(await this.view(settlement));
      } catch (error) {
        if (!(error instanceof DiscountsTakenError)) throw error;
        skipped.push({
          merchantId,
          merchantName: merchant.name,
          reason:
            'Someone prepared a settlement with some of these discounts at the same moment. Check the settlements and try again.',
        });
      }
    }
    return { created, skipped };
  }

  // ── Settlements ───────────────────────────────────────────────────────────

  async list(actor: GebeyaActor, query: SettlementListQuery) {
    const filter = this.settlementFilter(actor, query);
    const [{ items, total, amount }, counts] = await Promise.all([
      this.store.list(filter, {
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.store.countByStatus({ ...filter, statuses: undefined }),
    ]);
    return {
      items: await this.views(items),
      total,
      amount,
      counts,
      page: query.page,
      pageSize: query.pageSize,
      access: this.access(actor),
    };
  }

  async detail(actor: GebeyaActor, id: string): Promise<SettlementDetail> {
    const settlement = await this.load(actor, id);
    const lines = await this.store.settlementLines(id);
    const unpaid = settlement.status === 'PENDING_APPROVAL' || settlement.status === 'APPROVED';
    const undelivered = lines.filter((line) => line.orderStatus !== 'DELIVERED');
    const problems =
      settlement.status === 'VOID' ? [] : this.problemsOf(undelivered, settlement.status);
    const access = this.access(actor);
    const ownWork = settlement.preparedById === actor.id;
    return {
      settlement: await this.view(settlement),
      lines: lines.map((line) => ({
        ...line,
        orderRef: orderRef(line.orderId),
        attention: settlement.status !== 'VOID' && line.orderStatus !== 'DELIVERED',
      })),
      problems,
      actions: {
        approve:
          access.approve &&
          settlement.status === 'PENDING_APPROVAL' &&
          !ownWork &&
          undelivered.length === 0,
        recordPayment:
          access.recordPayment && settlement.status === 'APPROVED' && undelivered.length === 0,
        void:
          unpaid &&
          (settlement.status === 'PENDING_APPROVAL'
            ? access.void
            : !access.merchantUser && actor.can(SETTLEMENTS_MODULE, 'delete')),
      },
      approveNote:
        settlement.status === 'PENDING_APPROVAL' && access.approve && ownWork
          ? 'You prepared this settlement: another person approves it.'
          : null,
    };
  }

  /**
   * The checker approves settlements for payment: never their own, and never
   * one with an order no longer delivered. Each is approved or refused on its own.
   */
  async approve(actor: GebeyaActor, ids: string[]) {
    this.require(actor, 'approve', 'approve settlements');
    const approved: Array<{ id: string; reference: string }> = [];
    const refusedList: Array<{ id: string; reference: string | null; reason: string }> = [];
    for (const id of [...new Set(ids)]) {
      const settlement = await this.store.find(id);
      if (!settlement || !this.seesSettlement(actor, settlement)) {
        refusedList.push({ id, reference: null, reason: 'Settlement not found.' });
        continue;
      }
      const reason = await this.approvalProblem(actor, settlement);
      if (reason) {
        refusedList.push({ id, reference: settlement.reference, reason });
        continue;
      }
      const moved = await this.store.move(id, 'PENDING_APPROVAL', 'APPROVED', {
        approvedById: actor.id,
        approvedAt: new Date(),
      });
      if (!moved) {
        refusedList.push({
          id,
          reference: settlement.reference,
          reason: 'Someone else decided it meanwhile.',
        });
        continue;
      }
      await this.audit.log({
        actorId: actor.id,
        action: 'DISCOUNT_SETTLEMENT_APPROVED',
        entity: SETTLEMENT_ENTITY,
        entityId: id,
        details: {
          reference: settlement.reference,
          merchantName: settlement.merchantName,
          amount: settlement.amount,
          preparedById: settlement.preparedById,
        },
      });
      approved.push({ id, reference: settlement.reference });
    }
    return { approved, refused: refusedList };
  }

  /** Records the transfer the business team made: the settlement is paid. */
  async recordPayment(
    actor: GebeyaActor,
    id: string,
    input: { reference: string; paidOn: string; paidToAccount: string; note?: string | null },
  ): Promise<SettlementDetail> {
    this.require(actor, 'update', 'record payments');
    const settlement = await this.load(actor, id);
    if (settlement.status === 'PAID')
      throw conflict(
        `This settlement is already paid (${settlement.paymentReference ?? 'no reference'}).`,
      );
    if (settlement.status !== 'APPROVED')
      throw refused(
        settlement.status === 'PENDING_APPROVAL'
          ? 'This settlement is not approved yet. Pay it once a second person has approved it.'
          : 'A voided settlement is not paid.',
      );

    const reference = normalizePaymentReference(input.reference);
    if (!reference)
      throw badRequest(
        'Enter the bank’s transfer reference as printed (letters, digits, - / .), e.g. FT24310ABC12.',
      );
    if (!isDay(input.paidOn)) throw badRequest('Enter the value date of the transfer.');
    if (input.paidOn > this.today()) throw badRequest('The transfer can’t be dated in the future.');
    if (input.paidOn < addisDay(settlement.firstOrderAt))
      throw badRequest('The transfer can’t be dated before the orders it pays for.');
    const paidToAccount = input.paidToAccount.trim();
    if (!paidToAccount) throw badRequest('Enter the account the money was paid into.');

    const undelivered = await this.store.undeliveredOrders(id);
    if (undelivered.length)
      throw refused(this.problemsOf(undelivered, settlement.status).join(' '));

    const holder = await this.store.findByPaymentReference(reference);
    if (holder && holder.id !== id) throw this.referenceTaken(reference, holder);

    let moved: SettlementRecord | null;
    try {
      moved = await this.store.move(id, 'APPROVED', 'PAID', {
        paymentReference: reference,
        paidOn: input.paidOn,
        paidToAccount,
        paymentNote: input.note?.trim() || null,
        paymentRecordedById: actor.id,
        paymentRecordedAt: new Date(),
      });
    } catch (error) {
      if (!(error instanceof PaymentReferenceTakenError)) throw error;
      const taken = await this.store.findByPaymentReference(reference);
      throw taken ? this.referenceTaken(reference, taken) : conflict(error.message);
    }
    if (!moved) throw conflict('Someone else changed this settlement meanwhile. Reload it.');
    await this.audit.log({
      actorId: actor.id,
      action: 'DISCOUNT_SETTLEMENT_PAID',
      entity: SETTLEMENT_ENTITY,
      entityId: id,
      details: {
        reference: settlement.reference,
        merchantName: settlement.merchantName,
        amount: settlement.amount,
        paymentReference: reference,
        paidOn: input.paidOn,
        paidToAccount,
      },
    });
    return this.detail(actor, id);
  }

  /**
   * Cancels a settlement before it is paid: its discounts are due again and go
   * into the next one. A checker voids what they will not approve.
   */
  async void(actor: GebeyaActor, id: string, input: { reason: string }): Promise<SettlementDetail> {
    if (actor.merchantId) throw forbidden('Merchant users can only view settlements.');
    const settlement = await this.load(actor, id);
    if (settlement.status === 'PAID')
      throw refused('A paid settlement can’t be voided: the money has been transferred.');
    if (settlement.status === 'VOID') throw conflict('This settlement is already void.');
    const allowed =
      actor.can(SETTLEMENTS_MODULE, 'delete') ||
      (settlement.status === 'PENDING_APPROVAL' && actor.can(SETTLEMENTS_MODULE, 'approve'));
    if (!allowed) throw forbidden('You are not allowed to void this settlement.');

    const moved = await this.store.move(id, settlement.status, 'VOID', {
      voidedById: actor.id,
      voidedAt: new Date(),
      voidReason: input.reason.trim(),
    });
    if (!moved) throw conflict('Someone else changed this settlement meanwhile. Reload it.');
    await this.audit.log({
      actorId: actor.id,
      action: 'DISCOUNT_SETTLEMENT_VOIDED',
      entity: SETTLEMENT_ENTITY,
      entityId: id,
      details: {
        reference: settlement.reference,
        merchantName: settlement.merchantName,
        amount: settlement.amount,
        from: settlement.status,
        reason: input.reason.trim(),
      },
    });
    return this.detail(actor, id);
  }

  // ── Helpers shared with the exports ───────────────────────────────────────

  /** The settlement, if the caller may see it. */
  async load(actor: GebeyaActor, id: string): Promise<SettlementRecord> {
    const settlement = await this.store.find(id);
    if (!settlement || !this.seesSettlement(actor, settlement))
      throw notFound('Settlement not found.');
    return settlement;
  }

  lineFilter(
    actor: GebeyaActor,
    query: PeriodQuery & { discountRuleId?: string; search?: string },
    view: LineView = 'ALL',
  ): LineFilter {
    const { from, to } = this.period(query.from, query.to);
    const search = query.search?.trim().replace(/^#/, '');
    return {
      visibility: this.visibility(actor),
      merchantId: query.merchantId,
      discountRuleId: query.discountRuleId,
      from,
      to,
      search: search || undefined,
      ...(view === 'ATTENTION' ? { attentionOnly: true } : { states: this.statesOf(view) }),
    };
  }

  settlementFilter(
    actor: GebeyaActor,
    query: Omit<SettlementListQuery, 'page' | 'pageSize'>,
  ): SettlementFilter {
    const { from, to } = this.period(query.from, query.to);
    return {
      visibility: this.visibility(actor),
      statuses: query.status ? [query.status] : undefined,
      merchantId: query.merchantId,
      search: query.search?.trim() || undefined,
      from,
      to,
    };
  }

  async views(items: SettlementRecord[]): Promise<SettlementView[]> {
    const names = await this.store.userNames(
      items.flatMap((s) =>
        [s.preparedById, s.approvedById, s.paymentRecordedById, s.voidedById].filter(
          (userId): userId is string => !!userId,
        ),
      ),
    );
    const name = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    return items.map((s) => ({
      ...s,
      preparedByName: name(s.preparedById),
      approvedByName: name(s.approvedById),
      paymentRecordedByName: name(s.paymentRecordedById),
      voidedByName: name(s.voidedById),
    }));
  }

  async view(settlement: SettlementRecord): Promise<SettlementView> {
    const [view] = await this.views([settlement]);
    return view!;
  }

  // ── Private ───────────────────────────────────────────────────────────────

  private withGroups(totals: StateTotals, merchants: MerchantTotals[]): Totals {
    return {
      ...totals,
      outstanding: groupOf(totals, OUTSTANDING_STATES),
      funded: groupOf(totals, FUNDED_STATES),
      toRecover: sumAmounts(merchants.map((m) => m.toRecover)),
      blocked: merchants.reduce((sum, m) => sum + m.blocked, 0),
    };
  }

  private statesOf(view: LineView): readonly LineState[] | undefined {
    if (view === 'ALL') return undefined;
    if (view === 'FUNDED') return FUNDED_STATES;
    if (view === 'OUTSTANDING') return OUTSTANDING_STATES;
    if (view === 'ATTENTION') return undefined;
    return [view];
  }

  private visibility(actor: GebeyaActor): Visibility {
    return actor.merchantId
      ? { merchantId: actor.merchantId, branchId: null }
      : { merchantId: null, branchId: actor.branchId };
  }

  private seesMerchant(actor: GebeyaActor, merchant: { id: string; branchId: string | null }) {
    if (actor.merchantId) return merchant.id === actor.merchantId;
    if (actor.branchId) return merchant.branchId === actor.branchId;
    return true;
  }

  private seesSettlement(actor: GebeyaActor, settlement: SettlementRecord) {
    return this.seesMerchant(actor, {
      id: settlement.merchantId,
      branchId: settlement.merchantBranchId,
    });
  }

  /** Staff holding the flag; merchant users only read. */
  private require(actor: GebeyaActor, action: string, what: string) {
    if (actor.merchantId) throw forbidden('Merchant users can only view settlements.');
    if (!actor.can(SETTLEMENTS_MODULE, action)) throw forbidden(`You are not allowed to ${what}.`);
  }

  /** From the first day's start to the last day's end; both optional. */
  private period(from?: string, to?: string): { from?: Date; to?: Date } {
    if (from && !isDay(from)) throw badRequest('Use a date like 2026-11-03.');
    if (to && !isDay(to)) throw badRequest('Use a date like 2026-11-03.');
    if (from && to && from > to) throw badRequest('The period ends before it starts.');
    return { from: from ? dayStart(from) : undefined, to: to ? dayEnd(to) : undefined };
  }

  private checkCutoff(cutoffDate: string): string {
    if (!isDay(cutoffDate)) throw badRequest('Choose the last order day the settlement covers.');
    if (cutoffDate > this.today()) throw badRequest('The cut-off day can’t be in the future.');
    return cutoffDate;
  }

  private warningsFor(merchant: DueMerchant): string[] {
    const warnings: string[] = [];
    if (!merchant.accountNumber) warnings.push('No account number on file');
    if (merchant.merchantStatus !== 'ACTIVE')
      warnings.push(`Merchant is ${merchant.merchantStatus.toLowerCase().replaceAll('_', ' ')}`);
    return warnings;
  }

  /** What orders no longer delivered mean for a settlement in this status. */
  private problemsOf(undelivered: Array<{ orderId: string }>, status: SettlementStatus): string[] {
    if (!undelivered.length) return [];
    const orders = [...new Set(undelivered.map((line) => orderRef(line.orderId)))];
    const list =
      orders.slice(0, 5).join(', ') + (orders.length > 5 ? ` and ${orders.length - 5} more` : '');
    return status === 'PAID'
      ? [
          `${orders.length === 1 ? 'Order' : 'Orders'} ${list} ${orders.length === 1 ? 'is' : 'are'} no longer delivered after this settlement was paid: the bank discount on ${orders.length === 1 ? 'it' : 'them'} is to be recovered from the merchant.`,
        ]
      : [
          `${orders.length === 1 ? 'Order' : 'Orders'} ${list} ${orders.length === 1 ? 'is' : 'are'} no longer delivered. Void this settlement and prepare it again.`,
        ];
  }

  private async approvalProblem(
    actor: GebeyaActor,
    settlement: SettlementRecord,
  ): Promise<string | null> {
    if (settlement.status !== 'PENDING_APPROVAL')
      return settlement.status === 'APPROVED'
        ? 'Already approved.'
        : `It is ${settlement.status === 'PAID' ? 'paid' : 'void'}.`;
    if (settlement.preparedById === actor.id) return 'You prepared it: another person approves it.';
    const undelivered = await this.store.undeliveredOrders(settlement.id);
    return undelivered.length ? this.problemsOf(undelivered, settlement.status).join(' ') : null;
  }

  private referenceTaken(reference: string, holder: SettlementRecord) {
    return conflict(
      `Transfer ${reference} is already recorded on settlement ${holder.reference} (${holder.merchantName}).`,
    );
  }
}
