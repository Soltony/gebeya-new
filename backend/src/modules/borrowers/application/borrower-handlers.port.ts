import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

/**
 * Borrower account API of the original application, moved unchanged
 * (infrastructure/scripts/*.route.ts): the borrower's bank accounts from the
 * core banking service, linked accounts, customer info and statement metrics
 * for scoring, terms acceptance; for staff the NPL list, the sample export and the
 * Scoring Engine's customer-data settings (data fetching, statement parameters, saved figures).
 */
export interface BorrowerHandlers {
  loanAccounts: RouteHandler;
  listPhoneAccounts: RouteHandler;
  linkPhoneAccount: RouteHandler;
  activatePhoneAccount: RouteHandler;
  fetchCustomer: RouteHandler;
  fetchStatement: RouteHandler;
  dataStatus: RouteHandler;
  agreementStatus: RouteHandler;
  acceptAgreement: RouteHandler;
  nplBorrowers: RouteHandler;
  sampleExport: RouteHandler;
  dataFetchSettings: RouteHandler;
  saveDataFetchSettings: RouteHandler;
  statementFigures: RouteHandler;
  statementParameters: RouteHandler;
  previewStatementParameter: RouteHandler;
}
export const BORROWER_HANDLERS = Symbol('BorrowerHandlers');
