import { Inject, Injectable } from '@nestjs/common';
import { JOB_SCHEDULER, type JobScheduler } from '#core/application/ports/job-scheduler.port.js';
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import { addisMonthStart } from '../domain/addis-time.js';
import { waitingFor } from '../domain/earning.js';
import { describeRules } from '../domain/referral-rules.js';
import {
  earningsJobStatus,
  REFERRAL_EARNINGS_JOB,
  type EarningsJobStatus,
} from './earnings-job.js';
import { ReferralRulesService } from './referral-rules.service.js';
import {
  REFERRAL_REPORTS,
  type ReferralReports,
  type ReferredOrderFilter,
  type ReferredOrderRow,
  type ReportPeriod,
} from './referral-reports.ports.js';
import {
  CUSTOMER_DIRECTORY,
  REFERRAL_STORE,
  type CustomerDirectory,
  type ReferralStore,
} from './referral.ports.js';

/**
 * A qualifying referred order still unsettled this long after its order last
 * changed means the earnings run (every 5 minutes) is not doing its work.
 */
export const UNPROCESSED_AFTER_MINUTES = 15;
const UNPROCESSED_LIMIT = 500;

/** Where one of their referred orders stands, as the affiliate reads it. */
export type CustomerReferralState =
  'WAITING' | 'PENDING' | 'AVAILABLE' | 'NOT_ELIGIBLE' | 'CANCELLED' | 'TAKEN_BACK';

export interface CustomerReferredOrder {
  /** "#A1B2C3": the end of the order id, nothing about the buyer. */
  reference: string;
  placedAt: Date;
  state: CustomerReferralState;
  /** Points earned (net of any taken back); null before the order qualifies. */
  points: number | null;
  /** PENDING: when the points become available. */
  availableOn: Date | null;
  /** Plain words for the state. */
  note: string;
}

/** Plain words for a referred order, for its affiliate. */
export function customerView(row: ReferredOrderRow): CustomerReferredOrder {
  const base = { reference: orderRef(row.orderId), placedAt: row.placedAt };
  const c = row.commission;
  if (row.status === 'ATTRIBUTED')
    return {
      ...base,
      state: 'WAITING',
      points: null,
      availableOn: null,
      note: 'Waiting for the order to be delivered and paid.',
    };
  if (row.status === 'CANCELLED')
    return {
      ...base,
      state: 'CANCELLED',
      points: null,
      availableOn: null,
      note: 'The order was cancelled.',
    };
  if (row.status === 'NOT_ELIGIBLE' || !c)
    return {
      ...base,
      state: 'NOT_ELIGIBLE',
      points: null,
      availableOn: null,
      note: row.statusReason ?? 'This order does not earn points.',
    };
  const net = c.points - c.reversedPoints;
  switch (c.status) {
    case 'PENDING':
      return {
        ...base,
        state: 'PENDING',
        points: c.points,
        availableOn: c.holdUntil,
        note: 'Pending until the return period ends.',
      };
    case 'AVAILABLE':
      return {
        ...base,
        state: 'AVAILABLE',
        points: net,
        availableOn: null,
        note: c.reversedPoints
          ? `${c.reversedPoints} points were taken back after a partial refund.`
          : 'Added to your points.',
      };
    case 'CANCELLED':
      return {
        ...base,
        state: 'CANCELLED',
        points: 0,
        availableOn: null,
        note: 'The order was cancelled or returned, so no points were added.',
      };
    default:
      return {
        ...base,
        state: 'TAKEN_BACK',
        points: net,
        availableOn: null,
        note: 'The points were taken back because the order was refunded.',
      };
  }
}

/** The program's figures for staff, and an affiliate's own referred orders. */
@Injectable()
export class ReferralReportService {
  constructor(
    @Inject(REFERRAL_REPORTS) private readonly reports: ReferralReports,
    @Inject(REFERRAL_STORE) private readonly store: ReferralStore,
    @Inject(CUSTOMER_DIRECTORY) private readonly customers: CustomerDirectory,
    private readonly rules: ReferralRulesService,
    @Inject(JOB_SCHEDULER) private readonly scheduler: JobScheduler,
  ) {}

  /** The earnings job on the server that answers: whether it runs, when it last did. */
  earningsJob(now = new Date()): EarningsJobStatus {
    return earningsJobStatus(
      this.scheduler.list().find((job) => job.name === REFERRAL_EARNINGS_JOB),
      now,
    );
  }

  async overview(period: ReportPeriod, now = new Date()) {
    const [figures, current, pendingChange, earnedThisMonth, earnedAllTime, unprocessed] =
      await Promise.all([
        this.reports.figures(period),
        this.rules.current(),
        this.rules.hasPendingChange(),
        this.store.earnedPoints({ since: addisMonthStart(now) }),
        this.store.earnedPoints({}),
        this.reports.unprocessedQualified(
          new Date(now.getTime() - UNPROCESSED_AFTER_MINUTES * 60_000),
          UNPROCESSED_LIMIT,
        ),
      ]);
    const { budgetPoints, monthlyCapPoints } = current.rules;
    return {
      period: { from: period.from ?? null, to: period.to ?? null },
      ...figures,
      /**
       * Referred orders that qualify but the earnings run has not settled for
       * UNPROCESSED_AFTER_MINUTES: the job is not running (or failing) on any
       * server. Not limited to the period. `job`: the earnings job on this
       * server.
       */
      earnings: {
        unprocessed,
        unprocessedAfterMinutes: UNPROCESSED_AFTER_MINUTES,
        more: unprocessed >= UNPROCESSED_LIMIT,
        job: this.earningsJob(now),
      },
      program: {
        open: current.version > 0 && current.rules.enabled,
        ruleVersion: current.version,
        description: describeRules(current.rules),
        /** The rules themselves, so screens can word them in the reader's language. */
        rules: current.rules,
        pendingChange,
        earnedThisMonth,
        earnedAllTime,
        monthlyCapPoints,
        budget:
          budgetPoints == null
            ? null
            : {
                points: budgetPoints,
                used: earnedAllTime,
                left: Math.max(0, budgetPoints - earnedAllTime),
              },
      },
    };
  }

  /**
   * Referred orders for staff; those not settled yet say what they wait for.
   * `earningsJob` says whether "the next earnings run" will come.
   */
  async referredOrders(filter: ReferredOrderFilter) {
    const { rows, total } = await this.reports.referredOrders(filter);
    return {
      total,
      rows: rows.map((row) => ({
        ...row,
        waitingFor: row.status === 'ATTRIBUTED' && row.order ? waitingFor(row.order) : null,
      })),
      earningsJob: this.earningsJob(),
    };
  }

  /** The signed-in customer's referred orders, if they are an affiliate. Nothing about the buyers. */
  async forCustomer(
    customerId: string,
    page = 1,
    pageSize = 20,
  ): Promise<{ rows: CustomerReferredOrder[]; total: number }> {
    const affiliate = await this.store.findAffiliateByCustomer(
      await this.customers.phonesOf(customerId),
    );
    if (!affiliate) return { rows: [], total: 0 };
    const { rows, total } = await this.reports.referredOrders({
      affiliateId: affiliate.id,
      page,
      pageSize,
    });
    return { rows: rows.map(customerView), total };
  }
}
