import { borrowerForward, staffForward } from '@/features/gebeya-core/api/forward';
import { relayRoute } from '@/features/gebeya-core/api/relay';

/** Route handlers for repayments — re-exported by the thin files under app/api. */

// ── Mini app (borrower session) ───────────────────────────────────────────────

/** /api/initiate-payment — the super-app gateway token for a repayment. */
export const initiatePayment = borrowerForward('/payments/initiate');

/** /api/direct-payment/initiate — paying an order directly. */
export const initiateDirectPayment = borrowerForward('/payments/direct/initiate');

// ── Payment gateway callbacks (public URLs, the original contract) ───────────

/** /api/payment-callback and /api/direct-payment/callback */
export const paymentCallback = relayRoute({ to: '/payments/callback' });

// ── Staff ─────────────────────────────────────────────────────────────────────

/** /api/pending-payments */
export const pendingPayments = staffForward('/pending-payments');

/** /api/pending-payments/resolve */
export const resolvePendingPayment = staffForward('/pending-payments/resolve');

/** /api/pending-payments/direct */
export const directPendingPayments = staffForward('/pending-payments/direct');

/** /api/pending-payments/direct/resolve */
export const resolveDirectPendingPayment = staffForward('/pending-payments/direct/resolve');

/** /api/manual-repayments (GET list, POST entry) */
export const manualRepayments = staffForward('/manual-repayments');

/** /api/manual-repayments/search */
export const searchManualRepaymentLoans = staffForward('/manual-repayments/search');

/** /api/manual-repayments/config (GET, PUT) */
export const manualRepaymentConfig = staffForward('/manual-repayments/config');

type IdParams = { id: string };

/** /api/manual-repayments/[id] (?attachment=1 for the receipt) */
export const manualRepayment = staffForward<IdParams>(
  ({ params }) => `/manual-repayments/${encodeURIComponent(params.id)}`,
);

/** /api/manual-repayments/[id]/decision */
export const decideManualRepayment = staffForward<IdParams>(
  ({ params }) => `/manual-repayments/${encodeURIComponent(params.id)}/decision`,
);

/** /api/manual-repayments/[id]/reversal */
export const manualRepaymentReversal = staffForward<IdParams>(
  ({ params }) => `/manual-repayments/${encodeURIComponent(params.id)}/reversal`,
);
