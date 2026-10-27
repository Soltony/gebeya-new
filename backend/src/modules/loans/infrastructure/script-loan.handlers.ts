import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type {
  BorrowerPortalQueries,
  LoanHandlers,
  LoanJobs,
} from '../application/loan-handlers.port.js';
import { adminApplicationsRoute } from './scripts/admin-applications.route.js';
import { applicationDocumentsRoute } from './scripts/application-documents.route.js';
import { applicationSubmitRoute } from './scripts/application-submit.route.js';
import { applicationsRoute } from './scripts/applications.route.js';
import { borrowerPortalScript } from './scripts/borrower-portal.script.js';
import { eligibilityScript } from './scripts/eligibility.script.js';
import { externalDisbursementRoute } from './scripts/external-disbursement.route.js';
import { interestAccrualScript } from './scripts/interest-accrual.script.js';
import { loansRoute } from './scripts/loans.route.js';
import { nplStatusScript } from './scripts/npl-status.script.js';
import { penaltyAccrualScript } from './scripts/penalty-accrual.script.js';
import { providerDistributionScript } from './scripts/provider-distribution.script.js';
import { ussdBorrowersRoute } from './scripts/ussd-borrowers.route.js';
import { ussdEligibilityRoute } from './scripts/ussd-eligibility.route.js';
import { ussdLoansRoute } from './scripts/ussd-loans.route.js';
import { ussdTransactionsRoute } from './scripts/ussd-transactions.route.js';

type IdParams = { id: string };

/** The moved loan route handlers, bound to this backend. */
@Injectable()
export class ScriptLoanHandlers implements LoanHandlers {
  readonly createLoan: RouteHandler;
  readonly externalDisbursement: RouteHandler;
  readonly createApplication: RouteHandler;
  readonly uploadApplicationDocument: RouteHandler;
  readonly submitApplication: RouteHandler;
  readonly listApplicationsForReview: RouteHandler;
  readonly reviewApplication: RouteHandler;
  readonly ussdFindBorrower: RouteHandler;
  readonly ussdEligibility: RouteHandler<IdParams>;
  readonly ussdLoans: RouteHandler<IdParams>;
  readonly ussdTransactions: RouteHandler<IdParams>;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Loans');
    this.createLoan = loansRoute(deps).POST;
    this.externalDisbursement = externalDisbursementRoute(deps).POST;
    this.createApplication = applicationsRoute(deps).POST;
    this.uploadApplicationDocument = applicationDocumentsRoute(deps).POST;
    this.submitApplication = applicationSubmitRoute(deps).POST;
    const review = adminApplicationsRoute(deps);
    this.listApplicationsForReview = review.GET;
    this.reviewApplication = review.PUT;
    this.ussdFindBorrower = ussdBorrowersRoute(deps).GET;
    this.ussdEligibility = ussdEligibilityRoute(deps).GET;
    this.ussdLoans = ussdLoansRoute(deps).GET;
    this.ussdTransactions = ussdTransactionsRoute(deps).GET;
  }
}

/** The mini-app page queries and the eligibility check (moved unchanged). */
@Injectable()
export class ScriptBorrowerPortal implements BorrowerPortalQueries {
  private readonly portal: ReturnType<typeof borrowerPortalScript>;
  private readonly eligibility: ReturnType<typeof eligibilityScript>;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('BorrowerPortal');
    this.portal = borrowerPortalScript(deps);
    this.eligibility = eligibilityScript(deps);
  }

  taxConfigs() {
    return this.portal.getTaxConfigs();
  }
  dashboardProviders() {
    return this.portal.dashboardProviders();
  }
  dashboardLoanHistory(borrowerId: string) {
    return this.portal.dashboardLoanHistory(borrowerId);
  }
  loanPageProviders() {
    return this.portal.loanPageProviders();
  }
  loanPageLoanHistory(borrowerId: string) {
    return this.portal.loanPageLoanHistory(borrowerId);
  }
  hasActiveLoan(borrowerId: string) {
    return this.portal.hasActiveLoan(borrowerId);
  }
  historyProviders() {
    return this.portal.historyProviders();
  }
  historyLoanHistory(borrowerId: string) {
    return this.portal.historyLoanHistory(borrowerId);
  }
  loanDetails(loanId: string, borrowerId: string) {
    return this.portal.loanDetails(loanId, borrowerId);
  }
  applyProvider(providerId: string) {
    return this.portal.applyProvider(providerId);
  }
  uploadApplication(applicationId: string) {
    return this.portal.uploadApplication(applicationId);
  }
  checkLoanEligibility(borrowerId: string, providerId: string, productId: string) {
    return this.eligibility.checkLoanEligibility(borrowerId, providerId, productId);
  }
}

/** The daily jobs of the original worker, moved unchanged. */
@Injectable()
export class ScriptLoanJobs implements LoanJobs {
  private readonly interest: ReturnType<typeof interestAccrualScript>;
  private readonly penalty: ReturnType<typeof penaltyAccrualScript>;
  private readonly npl: ReturnType<typeof nplStatusScript>;
  private readonly distribution: ReturnType<typeof providerDistributionScript>;

  constructor(scripts: ScriptDepsFactory) {
    this.interest = interestAccrualScript(scripts.create('InterestAccrual'));
    this.penalty = penaltyAccrualScript(scripts.create('PenaltyAccrual'));
    this.npl = nplStatusScript(scripts.create('NplStatus'));
    this.distribution = providerDistributionScript(scripts.create('ProviderDistribution'));
  }

  interestAccrual(asOf: Date) {
    return this.interest.runDailyInterestAccrualOnce(asOf);
  }
  penaltyAccrual(asOf: Date) {
    return this.penalty.runDailyPenaltyAccrualOnce(asOf);
  }
  nplStatus() {
    return this.npl.updateNplStatusJob();
  }
  providerDistribution() {
    return this.distribution.runProviderDistributionOnce();
  }
}
