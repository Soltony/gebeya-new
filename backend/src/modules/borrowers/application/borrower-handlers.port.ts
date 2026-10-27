import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

/**
 * Borrower account API of the original application, moved unchanged
 * (infrastructure/scripts/*.route.ts): the borrower's bank accounts from the
 * core banking service, linked accounts, customer info and statement metrics
 * for scoring, terms acceptance; for staff the NPL list and the sample export.
 */
export interface BorrowerHandlers {
  loanAccounts: RouteHandler;
  listPhoneAccounts: RouteHandler;
  linkPhoneAccount: RouteHandler;
  activatePhoneAccount: RouteHandler;
  fetchCustomer: RouteHandler;
  fetchStatement: RouteHandler;
  agreementStatus: RouteHandler;
  acceptAgreement: RouteHandler;
  nplBorrowers: RouteHandler;
  sampleExport: RouteHandler;
}
export const BORROWER_HANDLERS = Symbol('BorrowerHandlers');
