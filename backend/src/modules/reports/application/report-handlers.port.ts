import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import type { LoanProvider } from '#modules/gebeya-core/domain/types.js';

/**
 * Reports and the admin dashboard of the original application, moved
 * unchanged (infrastructure/scripts). Each report keeps its own provider
 * scoping (Super Admin and Reconciliation see every provider, provider users
 * their own) and its export formats.
 */
export interface ReportHandlers {
  agingBorrowers: RouteHandler;
  collections: RouteHandler;
  directPayments: RouteHandler;
  /** The reports (or one of them) as an Excel workbook. */
  exportWorkbook: RouteHandler;
  income: RouteHandler;
  loans: RouteHandler;
  nationalBank: RouteHandler;
  providerSummary: RouteHandler;
  subscriptions: RouteHandler;
  transactions: RouteHandler;
}
export const REPORT_HANDLERS = Symbol('ReportHandlers');

/** The data the admin dashboard, the reports screen and the admin layout loaded on the server. */
export interface AdminOverviewQueries {
  dashboard(userId: string): Promise<unknown>;
  reportProviders(userId: string): Promise<LoanProvider[]>;
  allProviders(): Promise<LoanProvider[]>;
}
export const ADMIN_OVERVIEW = Symbol('AdminOverviewQueries');
