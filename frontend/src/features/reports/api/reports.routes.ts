import { staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for reports — re-exported by the thin files under app/api/reports. */

export const collections = staffForward('/reports/collections');
export const directPayments = staffForward('/reports/direct-payments');
export const income = staffForward('/reports/income');
export const loans = staffForward('/reports/loans');
export const nationalBank = staffForward('/reports/national-bank');
export const providerSummary = staffForward('/reports/provider-summary');
export const subscriptions = staffForward('/reports/subscriptions');
export const transactions = staffForward('/reports/transactions');
