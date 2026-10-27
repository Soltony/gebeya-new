import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

/**
 * NPL collection through the core banking system (CBS), moved unchanged
 * (infrastructure/scripts): the NPL list pushed to the CBS, deletions when a
 * borrower is no longer NPL, credit notifications from the CBS and the repay
 * attempts they trigger.
 */
export interface CbsNplHandlers {
  notifications: RouteHandler;
  creditNotification: RouteHandler;
  retryNotification: RouteHandler<{ id: string }>;
  deleteAccounts: RouteHandler;
  deletions: RouteHandler;
  staleAccounts: RouteHandler;
  uploadNow: RouteHandler;
  uploads: RouteHandler;
}
export const CBS_NPL_HANDLERS = Symbol('CbsNplHandlers');

export interface CbsNplJobs {
  /** Pushes the current NPL list to the CBS. */
  upload(): Promise<{
    success: boolean;
    batchId?: string | null;
    accountsSentCount?: number;
    insertedCount?: number | null;
    alreadyExistsCount?: number | null;
  }>;
  /** Retries failed credit notifications (repay requests). */
  retrySweep(): Promise<{
    scanned: number;
    eligible: number;
    retried: number;
    collected: number;
    stillFailing: number;
  }>;
}
export const CBS_NPL_JOBS = Symbol('CbsNplJobs');
