import { staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for reports — re-exported by the thin files under app/api/reports. */

export const agingBorrowers = staffForward('/reports/aging-borrowers');
export const collections = staffForward('/reports/collections');
export const directPayments = staffForward('/reports/direct-payments');
// A whole workbook can take longer than one report page.
export const exportWorkbook = staffForward('/reports/export', { timeoutMs: 300_000 });
export const income = staffForward('/reports/income');
export const loans = staffForward('/reports/loans');
export const nationalBank = staffForward('/reports/national-bank');
export const providerSummary = staffForward('/reports/provider-summary');
export const subscriptions = staffForward('/reports/subscriptions');
export const transactions = staffForward('/reports/transactions');
