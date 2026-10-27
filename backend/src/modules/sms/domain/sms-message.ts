import { differenceInDays, format } from 'date-fns';
import type { SmsCampaignTargetCriteria } from '#modules/gebeya-core/domain/types.js';

/**
 * SMS rules moved unchanged from gebeya/src/lib/sms.ts and
 * gebeya/src/actions/sms.ts. Pure functions (no I/O).
 */

/** The gateway expects the local form: 0 followed by the last nine digits (0912345678). */
export function formatSmsPhone(to: string): string {
  return `0${to.replace(/\D/g, '').slice(-9)}`;
}

/** Values a template's {{placeholders}} are filled with. */
export interface LoanSmsContext {
  borrowerId: string;
  borrowerName?: string;
  loanAmount: number;
  outstandingAmount: number;
  dueDate: Date;
  disbursedDate: Date;
  productName: string;
  providerName: string;
  penaltyAmount: number;
}

const money = (value: number): string =>
  value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function replacePlaceholders(
  template: string,
  context: LoanSmsContext,
  today: Date = new Date(),
): string {
  const daysOverdue = differenceInDays(today, context.dueDate);
  return template
    .replace(/\{\{borrowerName\}\}/g, context.borrowerName || context.borrowerId)
    .replace(/\{\{borrowerId\}\}/g, context.borrowerId)
    .replace(/\{\{loanAmount\}\}/g, money(context.loanAmount))
    .replace(/\{\{outstandingAmount\}\}/g, money(context.outstandingAmount))
    .replace(/\{\{dueDate\}\}/g, format(context.dueDate, 'MMM dd, yyyy'))
    .replace(/\{\{disbursedDate\}\}/g, format(context.disbursedDate, 'MMM dd, yyyy'))
    .replace(/\{\{productName\}\}/g, context.productName)
    .replace(/\{\{providerName\}\}/g, context.providerName)
    .replace(/\{\{daysOverdue\}\}/g, Math.max(0, daysOverdue).toString())
    .replace(/\{\{penaltyAmount\}\}/g, money(context.penaltyAmount));
}

/** The loan fields the SMS rules read. */
export interface SmsLoan {
  id: string;
  borrowerId: string;
  productId: string;
  loanAmount: number;
  serviceFee: number;
  penaltyAmount: number;
  disbursedDate: Date;
  dueDate: Date;
  payments: Array<{ amount: number }>;
  product: { name: string; provider: { name: string } };
}

/** Outstanding amount as the SMS module quotes it: principal + fee + penalty − payments, never negative. */
export function smsOutstanding(loan: SmsLoan): number {
  const totalPaid = loan.payments.reduce((sum, p) => sum + p.amount, 0);
  return Math.max(0, loan.loanAmount + loan.serviceFee + loan.penaltyAmount - totalPaid);
}

export function smsContextFor(loan: SmsLoan): LoanSmsContext {
  return {
    borrowerId: loan.borrowerId,
    loanAmount: loan.loanAmount,
    outstandingAmount: smsOutstanding(loan),
    dueDate: loan.dueDate,
    disbursedDate: loan.disbursedDate,
    productName: loan.product.name,
    providerName: loan.product.provider.name,
    penaltyAmount: loan.penaltyAmount,
  };
}

/** Loan age, overdue and custom date filters of a campaign (applied in memory). */
export function matchesCampaignCriteria(
  loan: Pick<SmsLoan, 'disbursedDate' | 'dueDate'>,
  criteria: SmsCampaignTargetCriteria,
  today: Date = new Date(),
): boolean {
  const daysSinceDisbursement = differenceInDays(today, loan.disbursedDate);
  const daysOverdue = differenceInDays(today, loan.dueDate);

  if (criteria.loanAgeFrom !== undefined && daysSinceDisbursement < criteria.loanAgeFrom) {
    return false;
  }
  if (criteria.loanAgeTo !== undefined && daysSinceDisbursement > criteria.loanAgeTo) {
    return false;
  }
  if (criteria.overdueFrom !== undefined && daysOverdue < criteria.overdueFrom) return false;
  if (criteria.overdueTo !== undefined && daysOverdue > criteria.overdueTo) return false;

  if (criteria.customDateField && criteria.customDateFrom) {
    const dateField =
      criteria.customDateField === 'disbursedDate' ? loan.disbursedDate : loan.dueDate;
    if (dateField < new Date(criteria.customDateFrom)) return false;
  }
  if (criteria.customDateField && criteria.customDateTo) {
    const dateField =
      criteria.customDateField === 'disbursedDate' ? loan.disbursedDate : loan.dueDate;
    if (dateField > new Date(criteria.customDateTo)) return false;
  }
  return true;
}

/** Sample values for previewing a template without a loan. */
export function sampleSmsContext(now: Date = new Date()): LoanSmsContext {
  return {
    borrowerId: '0912345678',
    borrowerName: 'Sample Borrower',
    loanAmount: 10000,
    outstandingAmount: 8500,
    dueDate: now,
    disbursedDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    productName: 'Personal Loan',
    providerName: 'Sample Provider',
    penaltyAmount: 250,
  };
}
