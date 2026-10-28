import { borrowerForward, staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for borrower accounts — re-exported by the thin files under app/api. */

// ── Mini app (borrower session) ───────────────────────────────────────────────

/** /api/loan-accounts */
export const loanAccounts = borrowerForward('/borrower/loan-accounts');

/** /api/phone-accounts (GET, POST link, PATCH activate) */
export const phoneAccounts = borrowerForward('/borrower/phone-accounts');

/** /api/phone-accounts/fetch-customer (answers within ~25 s; the fetch carries on in the background) */
export const fetchCustomer = borrowerForward('/borrower/phone-accounts/fetch-customer');

/** /api/phone-accounts/fetch-statement (waits for the statement: up to 5 minutes from the data API) */
export const fetchStatement = borrowerForward('/borrower/phone-accounts/fetch-statement', {
  timeoutMs: 330_000,
});

/** /api/phone-accounts/data-status?accountNumber= (waits up to 20 s for fetched data to land) */
export const dataStatus = borrowerForward('/borrower/phone-accounts/data-status', {
  timeoutMs: 30_000,
});

/** /api/borrowers/agreements (GET status, POST accept) */
export const agreements = borrowerForward('/borrower/agreements');

// ── Staff ─────────────────────────────────────────────────────────────────────

/** /api/npl-borrowers */
export const nplBorrowers = staffForward('/npl-borrowers');

/** /api/borrowers/export (spreadsheet download) */
export const borrowersExport = staffForward('/borrowers/export');
