import { differenceInDays, startOfDay } from 'date-fns';
import { Prisma, type PrismaClient } from '#generated/prisma/client.js';

/** Aging classes by full days past due. */
export const AGING_CLASSES = [
  { key: 'Pass', label: 'Pass (0-29 Days)', min: 0, max: 29 },
  { key: 'Special Mention', label: 'Special Mention (30-89 Days)', min: 30, max: 89 },
  { key: 'Substandard', label: 'Substandard (90-179 Days)', min: 90, max: 179 },
  { key: 'Doubtful', label: 'Doubtful (180-359 Days)', min: 180, max: 359 },
  { key: 'Loss', label: 'Loss (360+ Days)', min: 360, max: Infinity },
] as const;

export type AgingClass = (typeof AGING_CLASSES)[number]['key'];

export function agingClass(days: number): AgingClass | 'Unknown' {
  return AGING_CLASSES.find((c) => days >= c.min && days <= c.max)?.key ?? 'Unknown';
}

const emptyBuckets = (): Record<AgingClass, number> => ({
  Pass: 0,
  'Special Mention': 0,
  Substandard: 0,
  Doubtful: 0,
  Loss: 0,
});

export interface OverdueLoan {
  loanId: string;
  borrowerId: string;
  providerId: string;
  provider: string;
  daysOverdue: number;
  classification: AgingClass | 'Unknown';
  /** Principal less everything repaid: the amount the aging buckets add up. */
  overdueAmount: number;
  principalOutstanding: number;
  interestOutstanding: number;
  serviceFeeOutstanding: number;
  penaltyOutstanding: number;
}

/**
 * Unpaid loans past their due date as of the start of today, with what is
 * overdue and their outstanding parts from the ledger (Debits add, Credits
 * subtract). Three set-based queries for the whole portfolio.
 */
export async function overdueLoans(
  prisma: PrismaClient,
  providerId: string | null,
  today: Date = startOfDay(new Date()),
): Promise<OverdueLoan[]> {
  const loanWhere: Prisma.LoanWhereInput = {
    repaymentStatus: 'Unpaid',
    dueDate: { lt: today },
    ...(providerId ? { product: { providerId } } : {}),
  };
  const [loans, payments, ledger] = await Promise.all([
    prisma.loan.findMany({
      where: loanWhere,
      select: {
        id: true,
        borrowerId: true,
        loanAmount: true,
        repaidAmount: true,
        dueDate: true,
        product: { select: { providerId: true, provider: { select: { name: true } } } },
      },
    }),
    prisma.payment.groupBy({ by: ['loanId'], where: { loan: loanWhere }, _sum: { amount: true } }),
    prisma.$queryRaw<Array<{ loanId: string; category: string; signed: number | null }>>(Prisma.sql`
      SELECT [je].[loanId] AS [loanId], [la].[category] AS [category],
        SUM(CASE WHEN [le].[type] = 'Debit' THEN [le].[amount] ELSE -[le].[amount] END) AS [signed]
      FROM [dbo].[LedgerEntry] [le]
      JOIN [dbo].[JournalEntry] [je] ON [je].[id] = [le].[journalEntryId]
      JOIN [dbo].[LedgerAccount] [la] ON [la].[id] = [le].[ledgerAccountId]
      JOIN [dbo].[Loan] [l] ON [l].[id] = [je].[loanId]
      JOIN [dbo].[LoanProduct] [lp] ON [lp].[id] = [l].[productId]
      WHERE [l].[repaymentStatus] = 'Unpaid' AND [l].[dueDate] < ${today}
        ${providerId ? Prisma.sql`AND [lp].[providerId] = ${providerId}` : Prisma.empty}
      GROUP BY [je].[loanId], [la].[category]`),
  ]);

  const paid = new Map(payments.map((p) => [p.loanId, p._sum.amount ?? 0]));
  const parts = new Map<string, Record<string, number>>();
  for (const row of ledger) {
    const loanParts = parts.get(row.loanId) ?? {};
    loanParts[row.category] = (loanParts[row.category] ?? 0) + Number(row.signed ?? 0);
    parts.set(row.loanId, loanParts);
  }

  return loans.flatMap((loan) => {
    // The stored repaid amount, or the payments when it was never set.
    const repaid = loan.repaidAmount || paid.get(loan.id) || 0;
    const overdueAmount = Math.max(0, (loan.loanAmount || 0) - repaid);
    if (overdueAmount <= 0) return [];
    const daysOverdue = differenceInDays(today, loan.dueDate);
    const ledgerParts = parts.get(loan.id) ?? {};
    const part = (category: string) => Math.max(0, ledgerParts[category] ?? 0) || 0;
    const interestOutstanding = part('Interest');
    const serviceFeeOutstanding = part('ServiceFee');
    const penaltyOutstanding = part('Penalty');
    let principalOutstanding = part('Principal');
    // No ledger entries: the whole overdue amount is principal.
    if (
      principalOutstanding + interestOutstanding + serviceFeeOutstanding + penaltyOutstanding ===
      0
    ) {
      principalOutstanding = overdueAmount;
    }
    return [
      {
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        providerId: loan.product.providerId,
        provider: loan.product.provider.name,
        daysOverdue,
        classification: agingClass(daysOverdue),
        overdueAmount,
        principalOutstanding,
        interestOutstanding,
        serviceFeeOutstanding,
        penaltyOutstanding,
      },
    ];
  });
}

export interface AgingSummary {
  /** Overdue loans per class. */
  buckets: Record<AgingClass, number>;
  /** Overdue amount per class. */
  bucketAmounts: Record<AgingClass, number>;
  /** Overdue loans. */
  totalOverdue: number;
  totalOverdueAmount: number;
  borrowerCount: number;
}

/** Loans and amounts per aging class (each loan classed by its own days overdue). */
export function agingSummary(loans: OverdueLoan[]): AgingSummary {
  const buckets = emptyBuckets();
  const bucketAmounts = emptyBuckets();
  let totalOverdueAmount = 0;
  for (const loan of loans) {
    if (loan.classification !== 'Unknown') {
      buckets[loan.classification] += 1;
      bucketAmounts[loan.classification] += loan.overdueAmount;
    }
    totalOverdueAmount += loan.overdueAmount;
  }
  return {
    buckets,
    bucketAmounts,
    totalOverdue: loans.length,
    totalOverdueAmount,
    borrowerCount: new Set(loans.map((l) => `${l.providerId}|${l.borrowerId}`)).size,
  };
}

export interface BorrowerAging {
  providerId: string;
  provider: string;
  borrowerId: string;
  loanCount: number;
  /** Days overdue of the borrower's oldest overdue loan. */
  daysOverdue: number;
  /** The class of that loan: the borrower's classification. */
  classification: AgingClass | 'Unknown';
  buckets: Record<AgingClass, number>;
  totalOverdue: number;
  /** The overdue amount in the borrower's classification. */
  classificationAmount: number;
  principalOutstanding: number;
  interestOutstanding: number;
  serviceFeeOutstanding: number;
  penaltyOutstanding: number;
}

/** Overdue loans per borrower (and provider), classed by the borrower's oldest overdue loan. */
export function borrowerAging(loans: OverdueLoan[]): BorrowerAging[] {
  const byBorrower = new Map<string, BorrowerAging>();
  for (const loan of loans) {
    const key = `${loan.providerId}|${loan.borrowerId}`;
    let row = byBorrower.get(key);
    if (!row) {
      row = {
        providerId: loan.providerId,
        provider: loan.provider,
        borrowerId: loan.borrowerId,
        loanCount: 0,
        daysOverdue: loan.daysOverdue,
        classification: loan.classification,
        buckets: emptyBuckets(),
        totalOverdue: 0,
        classificationAmount: 0,
        principalOutstanding: 0,
        interestOutstanding: 0,
        serviceFeeOutstanding: 0,
        penaltyOutstanding: 0,
      };
      byBorrower.set(key, row);
    }
    row.loanCount += 1;
    row.daysOverdue = Math.max(row.daysOverdue, loan.daysOverdue);
    if (loan.classification !== 'Unknown') row.buckets[loan.classification] += loan.overdueAmount;
    row.totalOverdue += loan.overdueAmount;
    row.principalOutstanding += loan.principalOutstanding;
    row.interestOutstanding += loan.interestOutstanding;
    row.serviceFeeOutstanding += loan.serviceFeeOutstanding;
    row.penaltyOutstanding += loan.penaltyOutstanding;
  }
  for (const row of byBorrower.values()) {
    row.classification = agingClass(row.daysOverdue);
    row.classificationAmount =
      row.classification === 'Unknown' ? 0 : row.buckets[row.classification];
  }
  return [...byBorrower.values()];
}
