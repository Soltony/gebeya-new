import { borrowerForward, staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for borrower accounts — re-exported by the thin files under app/api. */

// ── Mini app (borrower session) ───────────────────────────────────────────────

/** /api/loan-accounts */
export const loanAccounts = borrowerForward('/borrower/loan-accounts');

/** /api/phone-accounts (GET, POST link, PATCH activate) */
export const phoneAccounts = borrowerForward('/borrower/phone-accounts');

/** /api/phone-accounts/fetch-customer */
export const fetchCustomer = borrowerForward('/borrower/phone-accounts/fetch-customer');

/** /api/phone-accounts/fetch-statement */
export const fetchStatement = borrowerForward('/borrower/phone-accounts/fetch-statement');

/** /api/borrowers/agreements (GET status, POST accept) */
export const agreements = borrowerForward('/borrower/agreements');

// ── Staff ─────────────────────────────────────────────────────────────────────

/** /api/npl-borrowers */
export const nplBorrowers = staffForward('/npl-borrowers');

/** /api/borrowers/export (spreadsheet download) */
export const borrowersExport = staffForward('/borrowers/export');
