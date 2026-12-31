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
import type { Visibility } from '#modules/discount-settlements/application/settlement.ports.js';
import {
  addisDay,
  dayEnd,
  dayStart,
  isDay,
  normalizePaymentReference,
  sumAmounts,
} from '#modules/discount-settlements/domain/settlement.js';
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import {
  YAGOUT_MODE,
  type YagoutMode,
} from '#modules/yagout-checkout/application/yagout-checkout.ports.js';
import {
  OUTSTANDING_STATES,
  PAYMENT_STATES,
  notOwedMessage,
  notOwedPayments,
  type NotOwedPayments,
  type PaymentState,
  type PayoutStatus,
} from '../domain/payout.js';
import {
  PAYOUT_STORE,
  PaymentsTakenError,
  TransferReferenceTakenError,
  type DueMerchant,
  type PaymentFilter,
  type PayoutFilter,
  type PayoutLineRecord,
  type PayoutRecord,
  type PayoutStore,
  type StateTotals,
  type YagoutPayment,
} from './payout.ports.js';

/** Permission module of the payouts (Create = prepare, Update = record transfers, Delete = void, Approve). */
export const PAYOUTS_MODULE = 'merchant-payouts';
/** Audit entity of every payout event. */
export const PAYOUT_ENTITY = 'MerchantPayout';

/** What the payments report lists: a state, or a group of them. */
export const PAYMENT_VIEWS = [...PAYMENT_STATES, 'OUTSTANDING', 'ATTENTION', 'ALL'] as const;
export type PaymentView = (typeof PAYMENT_VIEWS)[number];

export interface PeriodQuery {
  /** Payments made from this day … */
  from?: string;
  /** … to this day, inclusive (Addis Ababa days). */
  to?: string;
  merchantId?: string;
}

export interface PaymentsQuery extends PeriodQuery {
  view: PaymentView;
  search?: string;
  page: number;
  pageSize: number;
}

export interface PayoutListQuery {
  status?: PayoutStatus;
  merchantId?: string;
  search?: string;
  /** Prepared from this day to that day, inclusive. */
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export type YagoutPaymentView = YagoutPayment & {
  orderRef: string;
  /** In a payout although the merchant is not owed it. */
  attention: boolean;
};

export type PayoutView = PayoutRecord & {
  preparedByName: string | null;
  approvedByName: string | null;
  transferRecordedByName: string | null;
  voidedByName: string | null;
};

export type PayoutLineView = PayoutLineRecord & { orderRef: string };

export interface PayoutDetail {
  payout: PayoutView;
  lines: PayoutLineView[];
  /** Payments that keep it from going ahead, or that were paid although not owed. */
  problems: NotOwedPayments[];
  actions: { approve: boolean; recordTransfer: boolean; void: boolean };
  /** The signed-in person may approve payouts, but prepared this one. */
  needsAnotherApprover: boolean;
}

/** What the business team should know before paying a merchant. */
export type DueWarning = 'NO_ACCOUNT_NUMBER' | 'MERCHANT_NOT_ACTIVE';
export type DueMerchantView = DueMerchant & { warnings: DueWarning[] };

export interface PayoutAccess {
  merchantUser: boolean;
  prepare: boolean;
  approve: boolean;
  recordTransfer: boolean;
  void: boolean;
}

const emptyTotals = (): StateTotals =>
  Object.fromEntries(
    PAYMENT_STATES.map((state) => [state, { amount: 0, count: 0 }]),
  ) as StateTotals;

/** Adds `from` into `into`, in cents. */
function addTotals(into: StateTotals, from: StateTotals) {
  for (const state of PAYMENT_STATES) {
    into[state] = {
      amount: sumAmounts([into[state].amount, from[state].amount]),
      count: into[state].count + from[state].count,
    };
  }
}

const groupOf = (totals: StateTotals, states: readonly PaymentState[]) => ({
  amount: sumAmounts(states.map((state) => totals[state].amount)),
  count: states.reduce((sum, state) => sum + totals[state].count, 0),
});

/**
 * Merchant payouts: the report of every payment customers made on YagoutPay,
 * what is due to each merchant, and the payouts that pay it (prepare, approve by
 * a second person, record the transfer, void before that).
 *
 * While the server uses YagoutPay's sandbox everything here is about test
 * payments, so the process can be tried out; on the live address only real ones
 * exist. The two never mix, and a payout of one is not found in the other.
 */
@Injectable()
export class PayoutService {
  constructor(
    @Inject(PAYOUT_STORE) private readonly store: PayoutStore,
    @Inject(YAGOUT_MODE) private readonly yagout: YagoutMode,
    private readonly audit: BusinessAudit,
  ) {}

  /** Today in Addis Ababa: cut-offs and transfers can't be later. */
  today(): string {
    return addisDay(new Date());
  }

  /** Whether the payments and payouts here are tests. */
  isSandbox(): boolean {
    return this.yagout.isSandbox();
  }

  access(actor: GebeyaActor): PayoutAccess {
    const staff = !actor.merchantId;
    const can = (action: string) => staff && actor.can(PAYOUTS_MODULE, action);
    return {
      merchantUser: !staff,
      prepare: can('create'),
      approve: can('approve'),
      recordTransfer: can('update'),
      void: can('delete') || can('approve'),
    };
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  /** Totals, and what each merchant is owed, for payments made in the period. */
  async overview(actor: GebeyaActor, query: PeriodQuery) {
    const filter = this.paymentFilter(actor, query);
    const [merchants, payouts] = await Promise.all([
      this.store.merchantTotals(filter),
      this.store.countByStatus({
        visibility: filter.visibility,
        sandbox: filter.sandbox,
        merchantId: query.merchantId,
      }),
    ]);
    const totals = emptyTotals();
    for (const merchant of merchants) addTotals(totals, merchant.totals);
    return {
      sandbox: filter.sandbox,
      period: { from: query.from ?? null, to: query.to ?? null },
      today: this.today(),
      totals: {
        ...totals,
        /** Everything customers paid on YagoutPay. */
        collected: groupOf(totals, PAYMENT_STATES),
        /** Owed and not paid yet: due, waiting for approval, approved. */
        outstanding: groupOf(totals, OUTSTANDING_STATES),
        toRecover: sumAmounts(merchants.map((m) => m.toRecover)),
        blocked: merchants.reduce((sum, m) => sum + m.blocked, 0),
      },
      merchants: merchants
        .map((m) => ({ ...m, outstanding: groupOf(m.totals, OUTSTANDING_STATES) }))
        .sort(
          (a, b) =>
            b.outstanding.amount - a.outstanding.amount ||
            a.merchantName.localeCompare(b.merchantName),
        ),
      payouts,
      access: this.access(actor),
    };
  }

  /** The YagoutPay payments themselves, newest first. */
  async payments(actor: GebeyaActor, query: PaymentsQuery) {
    const filter = this.paymentFilter(actor, query, query.view);
    const { items, total, amount } = await this.store.payments(filter, {
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return {
      items: items.map((payment): YagoutPaymentView => ({
        ...payment,
        orderRef: orderRef(payment.orderId),
        attention: payment.payout !== null && payment.notOwed !== null,
      })),
      total,
      amount,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  // ── Preparing ─────────────────────────────────────────────────────────────

  /** What each merchant is due for payments made up to the cut-off day (today by default). */
  async due(actor: GebeyaActor, cutoffDate?: string) {
    this.require(actor, 'create', 'prepare payouts');
    const cutoff = this.checkCutoff(cutoffDate ?? this.today());
    const merchants = await this.store.due({
      visibility: this.visibility(actor),
      sandbox: this.isSandbox(),
      cutoffEnd: dayEnd(cutoff),
    });
    const items: DueMerchantView[] = merchants
      .map((m) => ({ ...m, warnings: this.warningsFor(m) }))
      .sort((a, b) => b.amount - a.amount || a.merchantName.localeCompare(b.merchantName));
    return {
      cutoffDate: cutoff,
      today: this.today(),
      merchants: items,
      total: {
        amount: sumAmounts(items.map((m) => m.amount)),
        paymentCount: items.reduce((sum, m) => sum + m.paymentCount, 0),
        merchants: items.length,
      },
    };
  }

  /**
   * One payout per merchant with everything due to it for payments made up to
   * the cut-off day. Each waits for a second person's approval.
   */
  async prepare(
    actor: GebeyaActor,
    input: { cutoffDate: string; merchantIds: string[]; note?: string | null },
  ) {
    this.require(actor, 'create', 'prepare payouts');
    const cutoffDate = this.checkCutoff(input.cutoffDate);
    const created: PayoutView[] = [];
    const skipped: Array<{ merchantId: string; merchantName: string | null; reason: string }> = [];

    for (const merchantId of new Set(input.merchantIds)) {
      const merchant = await this.store.merchant(merchantId);
      if (!merchant || !this.seesMerchant(actor, merchant)) {
        skipped.push({ merchantId, merchantName: null, reason: 'Merchant not found.' });
        continue;
      }
      const skip = (reason: string) =>
        skipped.push({ merchantId, merchantName: merchant.name, reason });
      try {
        const payout = await this.store.prepare({
          merchantId,
          sandbox: this.isSandbox(),
          cutoffDate,
          cutoffEnd: dayEnd(cutoffDate),
          note: input.note?.trim() || null,
          preparedById: actor.id,
        });
        if (!payout) {
          skip(`Nothing is due for payments made up to ${cutoffDate}.`);
          continue;
        }
        await this.record(actor, 'MERCHANT_PAYOUT_PREPARED', payout, {
          merchantId,
          paymentCount: payout.paymentCount,
          cutoffDate,
        });
        created.push(await this.view(payout));
      } catch (error) {
        if (!(error instanceof PaymentsTakenError)) throw error;
        skip(
          'Someone prepared a payout with some of these payments at the same moment. Check the payouts and try again.',
        );
      }
    }
    return { created, skipped };
  }

  // ── Payouts ───────────────────────────────────────────────────────────────

  async list(actor: GebeyaActor, query: PayoutListQuery) {
    const filter = this.payoutFilter(actor, query);
    const [{ items, total, amount }, counts] = await Promise.all([
      this.store.list(filter, {
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.store.countByStatus(filter),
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

  async detail(actor: GebeyaActor, id: string): Promise<PayoutDetail> {
    const payout = await this.load(actor, id);
    const [view, lines] = await Promise.all([this.view(payout), this.linesOf(payout)]);
    const problems = notOwedPayments(lines);
    const access = this.access(actor);
    const ownWork = payout.preparedById === actor.id;
    const waiting = payout.status === 'PENDING_APPROVAL';
    return {
      payout: view,
      lines,
      problems,
      actions: {
        approve: access.approve && waiting && !ownWork && !problems.length,
        recordTransfer: access.recordTransfer && payout.status === 'APPROVED' && !problems.length,
        void: this.mayVoid(actor, payout),
      },
      needsAnotherApprover: access.approve && waiting && ownWork,
    };
  }

  /**
   * The checker approves payouts for transfer: never their own, and never one
   * with a payment the merchant is not owed. Each is approved or refused on its own.
   */
  async approve(actor: GebeyaActor, ids: string[]) {
    this.require(actor, 'approve', 'approve payouts');
    const approved: Array<{ id: string; reference: string }> = [];
    const refusedList: Array<{ id: string; reference: string | null; reason: string }> = [];
    for (const id of new Set(ids)) {
      const payout = await this.store.find(id);
      if (!payout || !this.seesPayout(actor, payout)) {
        refusedList.push({ id, reference: null, reason: 'Payout not found.' });
        continue;
      }
      const reason = await this.approvalProblem(actor, payout);
      const moved = reason
        ? null
        : await this.store.move(id, 'PENDING_APPROVAL', 'APPROVED', {
            approvedById: actor.id,
            approvedAt: new Date(),
          });
      if (!moved) {
        refusedList.push({
          id,
          reference: payout.reference,
          reason: reason ?? 'Someone else decided it meanwhile.',
        });
        continue;
      }
      await this.record(actor, 'MERCHANT_PAYOUT_APPROVED', payout, {
        preparedById: payout.preparedById,
      });
      approved.push({ id, reference: payout.reference });
    }
    return { approved, refused: refusedList };
  }

  /** Records the transfer the business team made: the payout is paid. */
  async recordTransfer(
    actor: GebeyaActor,
    id: string,
    input: { reference: string; paidOn: string; paidToAccount: string; note?: string | null },
  ): Promise<PayoutDetail> {
    this.require(actor, 'update', 'record transfers');
    const payout = await this.load(actor, id);
    if (payout.status === 'PAID')
      throw conflict(
        `This payout is already paid (${payout.transferReference ?? 'no reference'}).`,
      );
    if (payout.status !== 'APPROVED')
      throw refused(
        payout.status === 'PENDING_APPROVAL'
          ? 'This payout is not approved yet. Transfer the money once a second person has approved it.'
          : 'This payout is void: its payments go into the next one.',
      );

    const reference = normalizePaymentReference(input.reference);
    if (!reference)
      throw badRequest(
        'Enter the bank’s transfer reference as printed (letters, digits, - / .), e.g. FT24310ABC12.',
      );
    if (!isDay(input.paidOn)) throw badRequest('Enter the value date of the transfer.');
    if (input.paidOn > this.today()) throw badRequest('The transfer can’t be dated in the future.');
    if (input.paidOn < addisDay(payout.firstPaidAt))
      throw badRequest('The transfer can’t be dated before the payments it covers.');
    const paidToAccount = input.paidToAccount.trim();
    if (!paidToAccount) throw badRequest('Enter the account the money was paid into.');

    const problems = notOwedPayments(await this.linesOf(payout));
    if (problems.length) throw refused(notOwedMessage(problems, payout.status));

    const holder = await this.store.findByTransferReference(reference, payout.sandbox);
    if (holder) throw this.referenceTaken(reference, holder);

    let moved: PayoutRecord | null;
    try {
      moved = await this.store.move(id, 'APPROVED', 'PAID', {
        transferReference: reference,
        paidOn: input.paidOn,
        paidToAccount,
        transferNote: input.note?.trim() || null,
        transferRecordedById: actor.id,
        transferRecordedAt: new Date(),
      });
    } catch (error) {
      if (!(error instanceof TransferReferenceTakenError)) throw error;
      const taken = await this.store.findByTransferReference(reference, payout.sandbox);
      throw taken ? this.referenceTaken(reference, taken) : conflict(error.message);
    }
    if (!moved) throw this.changedMeanwhile();
    await this.record(actor, 'MERCHANT_PAYOUT_PAID', payout, {
      transferReference: reference,
      paidOn: input.paidOn,
      paidToAccount,
    });
    return this.detail(actor, id);
  }

  /**
   * Cancels a payout before the money is transferred: its payments are due again
   * and go into the next one. A checker voids what they will not approve.
   */
  async void(actor: GebeyaActor, id: string, input: { reason: string }): Promise<PayoutDetail> {
    this.refuseMerchants(actor);
    const payout = await this.load(actor, id);
    if (payout.status === 'PAID')
      throw refused('A paid payout can’t be voided: the money has been transferred.');
    if (payout.status === 'VOID') throw conflict('This payout is already void.');
    if (!this.mayVoid(actor, payout)) throw forbidden('You are not allowed to void this payout.');

    const reason = input.reason.trim();
    const moved = await this.store.move(id, payout.status, 'VOID', {
      voidedById: actor.id,
      voidedAt: new Date(),
      voidReason: reason,
    });
    if (!moved) throw this.changedMeanwhile();
    await this.record(actor, 'MERCHANT_PAYOUT_VOIDED', payout, { from: payout.status, reason });
    return this.detail(actor, id);
  }

  // ── Shared with the exports ───────────────────────────────────────────────

  payoutFilter(
    actor: GebeyaActor,
    query: Omit<PayoutListQuery, 'page' | 'pageSize'>,
  ): PayoutFilter {
    return {
      ...this.period(query),
      visibility: this.visibility(actor),
      sandbox: this.isSandbox(),
      statuses: query.status ? [query.status] : undefined,
      merchantId: query.merchantId,
      search: query.search?.trim() || undefined,
    };
  }

  async views(items: PayoutRecord[]): Promise<PayoutView[]> {
    const names = await this.store.userNames(
      items
        .flatMap((p) => [p.preparedById, p.approvedById, p.transferRecordedById, p.voidedById])
        .filter((userId) => userId !== null),
    );
    const name = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    return items.map((p) => ({
      ...p,
      preparedByName: name(p.preparedById),
      approvedByName: name(p.approvedById),
      transferRecordedByName: name(p.transferRecordedById),
      voidedByName: name(p.voidedById),
    }));
  }

  // ── Private ───────────────────────────────────────────────────────────────

  private async view(payout: PayoutRecord): Promise<PayoutView> {
    const [view] = await this.views([payout]);
    return view!;
  }

  /** The payout, if the caller may see it. */
  private async load(actor: GebeyaActor, id: string): Promise<PayoutRecord> {
    const payout = await this.store.find(id);
    if (!payout || !this.seesPayout(actor, payout)) throw notFound('Payout not found.');
    return payout;
  }

  /** What the payout covers. A void one holds no payment back, whatever became of it. */
  private async linesOf(payout: PayoutRecord): Promise<PayoutLineView[]> {
    const lines = await this.store.lines(payout.id);
    return lines.map((line) => ({
      ...line,
      orderRef: orderRef(line.orderId),
      notOwed: payout.status === 'VOID' ? null : line.notOwed,
    }));
  }

  private async approvalProblem(actor: GebeyaActor, payout: PayoutRecord): Promise<string | null> {
    if (payout.status === 'APPROVED') return 'Already approved.';
    if (payout.status !== 'PENDING_APPROVAL')
      return `It is ${payout.status === 'PAID' ? 'paid' : 'void'}.`;
    if (payout.preparedById === actor.id) return 'You prepared it: another person approves it.';
    const problems = notOwedPayments(await this.linesOf(payout));
    return problems.length ? notOwedMessage(problems, payout.status) : null;
  }

  private paymentFilter(
    actor: GebeyaActor,
    query: PeriodQuery & { search?: string },
    view: PaymentView = 'ALL',
  ): PaymentFilter {
    return {
      ...this.period(query),
      visibility: this.visibility(actor),
      sandbox: this.isSandbox(),
      merchantId: query.merchantId,
      search: query.search?.trim().replace(/^#/, '') || undefined,
      ...(view === 'ATTENTION' ? { attentionOnly: true } : { states: this.statesOf(view) }),
    };
  }

  private statesOf(view: Exclude<PaymentView, 'ATTENTION'>): readonly PaymentState[] | undefined {
    if (view === 'ALL') return undefined;
    return view === 'OUTSTANDING' ? OUTSTANDING_STATES : [view];
  }

  private visibility(actor: GebeyaActor): Visibility {
    return actor.merchantId
      ? { merchantId: actor.merchantId, branchId: null }
      : { merchantId: null, branchId: actor.branchId };
  }

  private seesMerchant(actor: GebeyaActor, merchant: { id: string; branchId: string | null }) {
    if (actor.merchantId) return merchant.id === actor.merchantId;
    return !actor.branchId || merchant.branchId === actor.branchId;
  }

  private seesPayout(actor: GebeyaActor, payout: PayoutRecord) {
    return (
      payout.sandbox === this.isSandbox() &&
      this.seesMerchant(actor, { id: payout.merchantId, branchId: payout.merchantBranchId })
    );
  }

  private mayVoid(actor: GebeyaActor, { status }: PayoutRecord): boolean {
    if (actor.merchantId) return false;
    if (status === 'PENDING_APPROVAL') return this.access(actor).void;
    return status === 'APPROVED' && actor.can(PAYOUTS_MODULE, 'delete');
  }

  /** Staff holding the flag; merchant users only read. */
  private require(actor: GebeyaActor, action: string, what: string) {
    this.refuseMerchants(actor);
    if (!actor.can(PAYOUTS_MODULE, action)) throw forbidden(`You are not allowed to ${what}.`);
  }

  private refuseMerchants(actor: GebeyaActor) {
    if (actor.merchantId) throw forbidden('Merchant users can only view payouts.');
  }

  /** From the first day's start to the last day's end; both optional. */
  private period({ from, to }: { from?: string; to?: string }): { from?: Date; to?: Date } {
    if ((from && !isDay(from)) || (to && !isDay(to)))
      throw badRequest('Use a date like 2026-12-31.');
    if (from && to && from > to) throw badRequest('The period ends before it starts.');
    return { from: from ? dayStart(from) : undefined, to: to ? dayEnd(to) : undefined };
  }

  private checkCutoff(cutoffDate: string): string {
    if (!isDay(cutoffDate)) throw badRequest('Choose the last payment day the payout covers.');
    if (cutoffDate > this.today()) throw badRequest('The cut-off day can’t be in the future.');
    return cutoffDate;
  }

  private warningsFor(merchant: DueMerchant): DueWarning[] {
    return [
      ...(merchant.accountNumber ? [] : (['NO_ACCOUNT_NUMBER'] as const)),
      ...(merchant.merchantStatus === 'ACTIVE' ? [] : (['MERCHANT_NOT_ACTIVE'] as const)),
    ];
  }

  private referenceTaken(reference: string, holder: PayoutRecord) {
    return conflict(
      `Transfer ${reference} is already recorded on payout ${holder.reference} (${holder.merchantName}).`,
    );
  }

  private changedMeanwhile() {
    return conflict('Someone else changed this payout meanwhile. Reload it.');
  }

  private record(
    actor: GebeyaActor,
    action: `MERCHANT_PAYOUT_${'PREPARED' | 'APPROVED' | 'PAID' | 'VOIDED'}`,
    payout: PayoutRecord,
    details: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.log({
      actorId: actor.id,
      action,
      entity: PAYOUT_ENTITY,
      entityId: payout.id,
      details: {
        reference: payout.reference,
        merchantName: payout.merchantName,
        amount: payout.amount,
        ...details,
        ...(payout.sandbox ? { sandbox: true } : {}),
      },
    });
  }
}
