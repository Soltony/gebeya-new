import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import type {
  LoanApplication,
  LoanDetails,
  LoanProvider,
  Tax,
} from '#modules/gebeya-core/domain/types.js';

type IdParams = { id: string };

/**
 * The loan API of the original application, moved unchanged
 * (infrastructure/scripts/*.route.ts): taking a loan, applications and their
 * documents, the staff application review and the USSD channel.
 */
export interface LoanHandlers {
  createLoan: RouteHandler;
  /** Sends the loan's pending disbursement to the core banking service. */
  externalDisbursement: RouteHandler;
  createApplication: RouteHandler;
  uploadApplicationDocument: RouteHandler;
  submitApplication: RouteHandler;
  listApplicationsForReview: RouteHandler;
  reviewApplication: RouteHandler;
  ussdFindBorrower: RouteHandler;
  ussdEligibility: RouteHandler<IdParams>;
  ussdLoans: RouteHandler<IdParams>;
  ussdTransactions: RouteHandler<IdParams>;
}
export const LOAN_HANDLERS = Symbol('LoanHandlers');

export interface EligibilityResult {
  isEligible: boolean;
  reason: string;
  score: number;
  maxLoanAmount: number;
}

/** What the mini-app pages show, queried exactly as each original page did. */
export interface BorrowerPortalQueries {
  taxConfigs(): Promise<Tax[]>;
  dashboardProviders(): Promise<LoanProvider[]>;
  dashboardLoanHistory(borrowerId: string): Promise<LoanDetails[]>;
  loanPageProviders(): Promise<LoanProvider[]>;
  loanPageLoanHistory(borrowerId: string): Promise<LoanDetails[]>;
  hasActiveLoan(borrowerId: string): Promise<boolean>;
  historyProviders(): Promise<LoanProvider[]>;
  historyLoanHistory(borrowerId: string): Promise<LoanDetails[]>;
  loanDetails(loanId: string, borrowerId: string): Promise<LoanDetails | null>;
  applyProvider(providerId: string): Promise<LoanProvider | null>;
  uploadApplication(applicationId: string): Promise<LoanApplication | null>;
  checkLoanEligibility(
    borrowerId: string,
    providerId: string,
    productId: string,
  ): Promise<EligibilityResult>;
}
export const BORROWER_PORTAL = Symbol('BorrowerPortalQueries');

/** The daily loan jobs of the original worker (gebeya/src/worker.ts). */
export interface LoanJobs {
  interestAccrual(asOf: Date): Promise<{ processedLoans: number; totalAccrued: number }>;
  penaltyAccrual(asOf: Date): Promise<{ processedLoans: number; totalAccrued: number }>;
  nplStatus(): Promise<{ success: boolean; message: string; updatedCount: number }>;
  providerDistribution(): Promise<unknown>;
}
export const LOAN_JOBS = Symbol('LoanJobs');
