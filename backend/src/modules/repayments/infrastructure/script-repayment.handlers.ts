import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { RepaymentHandlers } from '../application/repayment-handlers.port.js';
import { directPaymentInitiateRoute } from './scripts/direct-payment-initiate.route.js';
import { directPendingPaymentsResolveRoute } from './scripts/direct-pending-payments-resolve.route.js';
import { directPendingPaymentsRoute } from './scripts/direct-pending-payments.route.js';
import { initiatePaymentRoute } from './scripts/initiate-payment.route.js';
import { manualRepaymentConfigRoute } from './scripts/manual-repayment-config.route.js';
import { manualRepaymentDecisionRoute } from './scripts/manual-repayment-decision.route.js';
import { manualRepaymentReversalRoute } from './scripts/manual-repayment-reversal.route.js';
import { manualRepaymentSearchRoute } from './scripts/manual-repayment-search.route.js';
import { manualRepaymentRoute } from './scripts/manual-repayment.route.js';
import { manualRepaymentsRoute } from './scripts/manual-repayments.route.js';
import { paymentCallbackRoute } from './scripts/payment-callback.route.js';
import { pendingPaymentsResolveRoute } from './scripts/pending-payments-resolve.route.js';
import { pendingPaymentsRoute } from './scripts/pending-payments.route.js';

type IdParams = { id: string };

/** The moved repayment route handlers, bound to this backend's database, audit trail and SMS. */
@Injectable()
export class ScriptRepaymentHandlers implements RepaymentHandlers {
  readonly initiatePayment: RouteHandler;
  readonly directPaymentInitiate: RouteHandler;
  readonly paymentCallback: RouteHandler;
  readonly pendingPayments: RouteHandler;
  readonly resolvePendingPayment: RouteHandler;
  readonly directPendingPayments: RouteHandler;
  readonly resolveDirectPendingPayment: RouteHandler;
  readonly listManualRepayments: RouteHandler;
  readonly createManualRepayment: RouteHandler;
  readonly manualRepayment: RouteHandler<IdParams>;
  readonly decideManualRepayment: RouteHandler<IdParams>;
  readonly manualRepaymentReversal: RouteHandler<IdParams>;
  readonly manualRepaymentConfig: RouteHandler;
  readonly updateManualRepaymentConfig: RouteHandler;
  readonly searchManualRepaymentLoans: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Repayments');
    this.initiatePayment = initiatePaymentRoute(deps).POST;
    this.directPaymentInitiate = directPaymentInitiateRoute(deps).POST;
    this.paymentCallback = paymentCallbackRoute(deps).POST;
    this.pendingPayments = pendingPaymentsRoute(deps).GET;
    this.resolvePendingPayment = pendingPaymentsResolveRoute(deps).POST;
    this.directPendingPayments = directPendingPaymentsRoute(deps).GET;
    this.resolveDirectPendingPayment = directPendingPaymentsResolveRoute(deps).POST;
    const manualRepayments = manualRepaymentsRoute(deps);
    this.listManualRepayments = manualRepayments.GET;
    this.createManualRepayment = manualRepayments.POST;
    this.manualRepayment = manualRepaymentRoute(deps).GET;
    this.decideManualRepayment = manualRepaymentDecisionRoute(deps).POST;
    this.manualRepaymentReversal = manualRepaymentReversalRoute(deps).POST;
    const config = manualRepaymentConfigRoute(deps);
    this.manualRepaymentConfig = config.GET;
    this.updateManualRepaymentConfig = config.PUT;
    this.searchManualRepaymentLoans = manualRepaymentSearchRoute(deps).GET;
  }
}
