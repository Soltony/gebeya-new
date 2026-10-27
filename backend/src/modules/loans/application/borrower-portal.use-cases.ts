import { Inject, Injectable } from '@nestjs/common';
import {
  BORROWER_ACCOUNTS,
  type BorrowerAccounts,
} from '#modules/gebeya-core/application/borrower-accounts.port.js';
import type { BorrowerContext } from '#modules/gebeya-core/application/borrower-context.js';
import { BusinessClock } from '#modules/gebeya-core/application/business-clock.js';
import { notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import { BORROWER_PORTAL, type BorrowerPortalQueries } from './loan-handlers.port.js';

export interface LoanPageQuery {
  view?: string;
  itemId?: string;
  step?: string;
}

/**
 * The data behind each mini-app page, assembled the way the original server
 * components did (gebeya/src/app/{dashboard,loan,history,apply}/page.tsx).
 * Every query is for the borrower of the session.
 */
@Injectable()
export class BorrowerPortalUseCases {
  constructor(
    @Inject(BORROWER_PORTAL) private readonly portal: BorrowerPortalQueries,
    @Inject(BORROWER_ACCOUNTS) private readonly accounts: BorrowerAccounts,
    private readonly clock: BusinessClock,
  ) {}

  async dashboard(borrowerId: string) {
    // the asOfDate for all calculations (ASOF_DATE simulates other dates)
    const asOfDate = this.clock.asOfDate();
    const [providers, loanHistory, taxConfigs] = await Promise.all([
      this.portal.dashboardProviders(),
      this.portal.dashboardLoanHistory(borrowerId),
      this.portal.taxConfigs(),
    ]);
    return { providers, loanHistory, taxConfigs, asOfDate };
  }

  /**
   * /loan: a borrower with an unpaid loan lands on the dashboard (to see the
   * balance and repay) unless they browse the shop (view=shop) or open an item;
   * step=products always shows the dashboard. Otherwise the shop is shown.
   */
  async loanPage(borrowerId: string, query: LoanPageQuery) {
    const hasActiveLoan = await this.portal.hasActiveLoan(borrowerId);
    const forceShop = query.view === 'shop';
    const showDashboard =
      (hasActiveLoan && !forceShop && !query.itemId) || query.step === 'products';
    if (!showDashboard) {
      return { screen: query.itemId ? ('item' as const) : ('shop' as const), hasActiveLoan };
    }
    const asOfDate = this.clock.asOfDate();
    const [providers, loanHistory, taxConfigs] = await Promise.all([
      this.portal.loanPageProviders(),
      this.portal.loanPageLoanHistory(borrowerId),
      this.portal.taxConfigs(),
    ]);
    return {
      screen: 'dashboard' as const,
      hasActiveLoan,
      providers,
      loanHistory,
      taxConfigs,
      asOfDate,
    };
  }

  async history(borrowerId: string) {
    const [loanHistory, providers, taxConfigs] = await Promise.all([
      this.portal.historyLoanHistory(borrowerId),
      this.portal.historyProviders(),
      this.portal.taxConfigs(),
    ]);
    return { loanHistory, providers, taxConfigs, asOfDate: this.clock.asOfDate() };
  }

  async loanDetails(borrowerId: string, loanId: string) {
    const loanDetails = await this.portal.loanDetails(loanId, borrowerId);
    if (!loanDetails) throw notFound('Loan not found.');
    return loanDetails;
  }

  /** /apply: the provider (null when it no longer exists) and the tax set-up. */
  async apply(providerId: string) {
    const [provider, taxConfigs] = await Promise.all([
      this.portal.applyProvider(providerId),
      this.portal.taxConfigs(),
    ]);
    return { provider, taxConfigs };
  }

  /**
   * /apply/upload: the application and its document checklist (not once
   * disbursed) — only the borrower's own (any phone number of their account).
   */
  async uploadApplication(borrower: BorrowerContext, applicationId: string) {
    const application = await this.portal.uploadApplication(applicationId);
    const own =
      application !== null &&
      (borrower.bypass ||
        (await this.accounts.phoneNumbersForAccount(borrower.borrowerId)).includes(
          String(application.borrowerId),
        ));
    if (!application || !own) throw notFound('Application not found.');
    return application;
  }

  /** The eligibility check the dashboard runs per product (for the session's borrower). */
  checkEligibility(borrowerId: string, providerId: string, productId: string) {
    return this.portal.checkLoanEligibility(borrowerId, providerId, productId);
  }
}
