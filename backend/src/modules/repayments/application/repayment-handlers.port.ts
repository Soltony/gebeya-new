import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

type IdParams = { id: string };

/**
 * The repayment API of the original application, moved unchanged
 * (infrastructure/scripts/*.route.ts): gateway payment intents and the
 * gateway's callback, pending-payment resolution (maker–checker) and the
 * manual repayment module. Each handler keeps its own validation, inline
 * authorization and audit trail; the controllers add the AppCore guards.
 */
export interface RepaymentHandlers {
  initiatePayment: RouteHandler;
  directPaymentInitiate: RouteHandler;
  paymentCallback: RouteHandler;
  pendingPayments: RouteHandler;
  resolvePendingPayment: RouteHandler;
  directPendingPayments: RouteHandler;
  resolveDirectPendingPayment: RouteHandler;
  listManualRepayments: RouteHandler;
  createManualRepayment: RouteHandler;
  manualRepayment: RouteHandler<IdParams>;
  decideManualRepayment: RouteHandler<IdParams>;
  manualRepaymentReversal: RouteHandler<IdParams>;
  manualRepaymentConfig: RouteHandler;
  updateManualRepaymentConfig: RouteHandler;
  searchManualRepaymentLoans: RouteHandler;
}

export const REPAYMENT_HANDLERS = Symbol('RepaymentHandlers');
