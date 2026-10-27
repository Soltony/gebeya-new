import { borrowerForward, staffForward } from '@/features/gebeya-core/api/forward';
import { relayRoute } from '@/features/gebeya-core/api/relay';

/** Route handlers for lending — re-exported by the thin files under app/api. */

// ── Staff ─────────────────────────────────────────────────────────────────────

/** /api/admin/applications (GET list, PUT review) */
export const adminApplications = staffForward('/admin/applications');

/** /api/npl/status-update — the NPL screen's former server action (updateNplStatus). */
export const nplStatusUpdate = staffForward('/npl/status-update');

// ── Mini app (borrower session) ───────────────────────────────────────────────

/** /api/loans */
export const createLoan = borrowerForward('/loans');

/** /api/external/disbursement */
export const externalDisbursement = borrowerForward('/external/disbursement');

/** /api/applications */
export const createApplication = borrowerForward('/applications');

/** /api/applications/documents (multipart upload) */
export const uploadApplicationDocument = borrowerForward('/applications/documents');

/** /api/applications/submit */
export const submitApplication = borrowerForward('/applications/submit');

/** /api/eligibility?providerId= — fresh score and per-product limits. */
export const eligibility = borrowerForward('/borrower/eligibility');

/** /api/eligibility/check — the dashboard's former server action (checkLoanEligibility). */
export const eligibilityCheck = borrowerForward('/borrower/eligibility/check');

// ── USSD gateway (server to server; x-ussd-token when USSD_API_TOKEN is set) ─

const ussd = { passHeaders: ['x-ussd-token'] };

/** /api/ussd/borrowers */
export const ussdBorrowers = relayRoute({ ...ussd, to: '/ussd/borrowers' });

/** /api/ussd/borrowers/[id]/eligibility */
export const ussdEligibility = relayRoute<{ id: string }>({
  ...ussd,
  to: ({ id }) => `/ussd/borrowers/${encodeURIComponent(id)}/eligibility`,
});

/** /api/ussd/borrowers/[id]/loans */
export const ussdLoans = relayRoute<{ id: string }>({
  ...ussd,
  to: ({ id }) => `/ussd/borrowers/${encodeURIComponent(id)}/loans`,
});

/** /api/ussd/borrowers/[id]/transactions */
export const ussdTransactions = relayRoute<{ id: string }>({
  ...ussd,
  to: ({ id }) => `/ussd/borrowers/${encodeURIComponent(id)}/transactions`,
});
