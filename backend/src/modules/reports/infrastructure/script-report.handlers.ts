import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import type { LoanProvider } from '#modules/gebeya-core/domain/types.js';
import {
  ScriptDepsFactory,
  type ScriptDeps,
} from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { AdminOverviewQueries, ReportHandlers } from '../application/report-handlers.port.js';
import { adminDashboardScript } from './scripts/admin-dashboard.script.js';
import { reportCollectionsRoute } from './scripts/collections.route.js';
import { reportDirectPaymentsRoute } from './scripts/direct-payments.route.js';
import { reportIncomeRoute } from './scripts/income.route.js';
import { reportLoansRoute } from './scripts/loans.route.js';
import { reportNationalBankRoute } from './scripts/national-bank.route.js';
import { reportProviderSummaryRoute } from './scripts/provider-summary.route.js';
import { reportsPageScript } from './scripts/reports-page.script.js';
import { reportSubscriptionsRoute } from './scripts/subscriptions.route.js';
import { reportTransactionsRoute } from './scripts/transactions.route.js';

/** The moved report route handlers, bound to this backend. */
@Injectable()
export class ScriptReportHandlers implements ReportHandlers {
  readonly collections: RouteHandler;
  readonly directPayments: RouteHandler;
  readonly income: RouteHandler;
  readonly loans: RouteHandler;
  readonly nationalBank: RouteHandler;
  readonly providerSummary: RouteHandler;
  readonly subscriptions: RouteHandler;
  readonly transactions: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Reports');
    this.collections = reportCollectionsRoute(deps).GET;
    this.directPayments = reportDirectPaymentsRoute(deps).GET;
    this.income = reportIncomeRoute(deps).GET;
    this.loans = reportLoansRoute(deps).GET;
    this.nationalBank = reportNationalBankRoute(deps).GET;
    this.providerSummary = reportProviderSummaryRoute(deps).GET;
    this.subscriptions = reportSubscriptionsRoute(deps).GET;
    this.transactions = reportTransactionsRoute(deps).GET;
  }
}

/** Dashboard, reports-screen providers and the admin layout's provider list. */
@Injectable()
export class ScriptAdminOverview implements AdminOverviewQueries {
  private readonly deps: ScriptDeps;
  private readonly dashboardScript: ReturnType<typeof adminDashboardScript>;
  private readonly reportsPage: ReturnType<typeof reportsPageScript>;

  constructor(scripts: ScriptDepsFactory) {
    this.deps = scripts.create('AdminOverview');
    this.dashboardScript = adminDashboardScript(this.deps);
    this.reportsPage = reportsPageScript(this.deps);
  }

  dashboard(userId: string) {
    return this.dashboardScript.getDashboardData(userId);
  }

  reportProviders(userId: string) {
    return this.reportsPage.getProviders(userId);
  }

  /** gebeya/src/app/admin/layout.tsx getProviders(). */
  async allProviders(): Promise<LoanProvider[]> {
    const providers = await this.deps.prisma.loanProvider.findMany({
      orderBy: {
        displayOrder: 'asc',
      },
    });
    return providers as unknown as LoanProvider[];
  }
}
