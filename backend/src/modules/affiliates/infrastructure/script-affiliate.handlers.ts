import { Injectable } from '@nestjs/common';
import type { RouteMethods } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { AffiliateHandlers, AffiliateJobs } from '../application/affiliate-handlers.port.js';
import { affiliatesAccountRoute } from './scripts/affiliates-account.route.js';
import { affiliatesCommissionsRoute } from './scripts/affiliates-commissions.route.js';
import { affiliatesOptionsRoute } from './scripts/affiliates-options.route.js';
import { affiliatesPayoutsRoute } from './scripts/affiliates-payouts.route.js';
import { affiliatesPointsRoute } from './scripts/affiliates-points.route.js';
import { affiliatesProgramsStatusRoute } from './scripts/affiliates-programs-status.route.js';
import { affiliatesProgramsRoute } from './scripts/affiliates-programs.route.js';
import { affiliatesReferralsRoute } from './scripts/affiliates-referrals.route.js';
import { affiliatesReportsRoute } from './scripts/affiliates-reports.route.js';
import { affiliatesStatusRoute } from './scripts/affiliates-status.route.js';
import { affiliatesRoute } from './scripts/affiliates.route.js';
import { commissionsScript } from './scripts/commissions.script.js';
import { earnRoute } from './scripts/earn.route.js';
import { payoutsScript } from './scripts/payouts.script.js';
import { referralCodeRoute } from './scripts/referral-code.route.js';
import { transfersScript } from './scripts/transfers.script.js';

/** The moved affiliate route handlers, bound to this backend. */
@Injectable()
export class ScriptAffiliateHandlers implements AffiliateHandlers {
  readonly affiliates: RouteMethods;
  readonly affiliateStatus: RouteMethods;
  readonly options: RouteMethods;
  readonly programs: RouteMethods;
  readonly programStatus: RouteMethods;
  readonly referrals: RouteMethods;
  readonly commissions: RouteMethods;
  readonly payouts: RouteMethods;
  readonly points: RouteMethods;
  readonly account: RouteMethods;
  readonly reports: RouteMethods;
  readonly earn: RouteMethods;
  readonly referralCode: RouteMethods;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Affiliates');
    this.affiliates = affiliatesRoute(deps);
    this.affiliateStatus = affiliatesStatusRoute(deps);
    this.options = affiliatesOptionsRoute(deps);
    this.programs = affiliatesProgramsRoute(deps);
    this.programStatus = affiliatesProgramsStatusRoute(deps);
    this.referrals = affiliatesReferralsRoute(deps);
    this.commissions = affiliatesCommissionsRoute(deps);
    this.payouts = affiliatesPayoutsRoute(deps);
    this.points = affiliatesPointsRoute(deps);
    this.account = affiliatesAccountRoute(deps);
    this.reports = affiliatesReportsRoute(deps);
    this.earn = earnRoute(deps);
    this.referralCode = referralCodeRoute(deps);
  }
}

/** The worker's affiliate tasks (gebeya/src/worker.ts runAffiliateServiceLoop and its one-off commands). */
@Injectable()
export class ScriptAffiliateJobs implements AffiliateJobs {
  private readonly commissions: ReturnType<typeof commissionsScript>;
  private readonly payouts: ReturnType<typeof payoutsScript>;
  private readonly transfers: ReturnType<typeof transfersScript>;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('AffiliateJobs');
    this.commissions = commissionsScript(deps);
    this.payouts = payoutsScript(deps);
    this.transfers = transfersScript(deps);
  }

  async runCommissions() {
    return { ...(await this.commissions.runAffiliateCommissionsOnce()) };
  }

  /**
   * Safety net for approved payouts and points transfers that were not sent
   * right after approval (e.g. disbursements were switched off); failed ones
   * are never retried here. Also returns the points of cancelled shop orders.
   */
  async runPayouts() {
    const payouts = await this.payouts.sendApprovedPayouts();
    const transfers = await this.transfers.runTransferSweep();
    return { payouts, transfers };
  }
}
