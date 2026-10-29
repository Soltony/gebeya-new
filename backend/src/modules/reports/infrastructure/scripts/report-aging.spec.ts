import { subDays } from 'date-fns';
import { describe, expect, test, vi } from 'vitest';
import type { Prisma, PrismaClient } from '#generated/prisma/client.js';
import { agingClass, agingSummary, borrowerAging, overdueLoans } from './report-aging.js';

const today = new Date(2026, 9, 29);
const product = { providerId: 'p1', provider: { name: 'NIb Bank' } };

const loans = [
  // Partly repaid (stored amount), with ledger parts.
  {
    id: 'a',
    borrowerId: 'b1',
    loanAmount: 1000,
    repaidAmount: 200,
    dueDate: subDays(today, 10),
    product,
  },
  // Repaid amount never stored: the payments count; no ledger entries.
  {
    id: 'b',
    borrowerId: 'b2',
    loanAmount: 500,
    repaidAmount: null,
    dueDate: subDays(today, 100),
    product,
  },
  // Fully repaid: not overdue.
  {
    id: 'c',
    borrowerId: 'b2',
    loanAmount: 300,
    repaidAmount: 300,
    dueDate: subDays(today, 5),
    product,
  },
  // Same borrower as "a", older.
  {
    id: 'd',
    borrowerId: 'b1',
    loanAmount: 100,
    repaidAmount: 0,
    dueDate: subDays(today, 40),
    product,
  },
];

function fakePrisma() {
  return {
    loan: { findMany: vi.fn(async () => loans) },
    payment: { groupBy: vi.fn(async () => [{ loanId: 'b', _sum: { amount: 100 } }]) },
    $queryRaw: vi.fn(async () => [
      { loanId: 'a', category: 'Principal', signed: 700 },
      { loanId: 'a', category: 'Interest', signed: 50 },
      { loanId: 'a', category: 'Penalty', signed: -10 },
    ]),
  };
}

describe('aging', () => {
  test('classes by full days past due', () => {
    expect(agingClass(0)).toBe('Pass');
    expect(agingClass(29)).toBe('Pass');
    expect(agingClass(30)).toBe('Special Mention');
    expect(agingClass(179)).toBe('Substandard');
    expect(agingClass(360)).toBe('Loss');
    expect(agingClass(-1)).toBe('Unknown');
  });

  test('overdue loans come from three queries, not one per loan', async () => {
    const prisma = fakePrisma();
    const overdue = await overdueLoans(prisma as unknown as PrismaClient, 'p1', today);

    expect(overdue.map((l) => [l.loanId, l.overdueAmount, l.classification])).toEqual([
      ['a', 800, 'Pass'],
      ['b', 400, 'Substandard'],
      ['d', 100, 'Special Mention'],
    ]);
    expect(overdue[0]).toMatchObject({
      principalOutstanding: 700,
      interestOutstanding: 50,
      penaltyOutstanding: 0,
    });
    // Without ledger entries the overdue amount is principal.
    expect(overdue[1]!.principalOutstanding).toBe(400);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = prisma.$queryRaw.mock.calls[0] as unknown as [Prisma.Sql];
    expect(sql[0].values).toEqual([today, 'p1']);
  });

  test('provider totals count loans and add their amounts per class', async () => {
    const overdue = await overdueLoans(fakePrisma() as unknown as PrismaClient, 'p1', today);
    expect(agingSummary(overdue)).toEqual({
      buckets: { Pass: 1, 'Special Mention': 1, Substandard: 1, Doubtful: 0, Loss: 0 },
      bucketAmounts: { Pass: 800, 'Special Mention': 100, Substandard: 400, Doubtful: 0, Loss: 0 },
      totalOverdue: 3,
      totalOverdueAmount: 1300,
      borrowerCount: 2,
    });
  });

  test('a borrower is classed by their oldest overdue loan', async () => {
    const overdue = await overdueLoans(fakePrisma() as unknown as PrismaClient, 'p1', today);
    const [first, second] = borrowerAging(overdue);
    expect(first).toMatchObject({
      borrowerId: 'b1',
      loanCount: 2,
      daysOverdue: 40,
      classification: 'Special Mention',
      totalOverdue: 900,
      classificationAmount: 100,
      principalOutstanding: 800,
      interestOutstanding: 50,
    });
    expect(second).toMatchObject({
      borrowerId: 'b2',
      classification: 'Substandard',
      totalOverdue: 400,
      classificationAmount: 400,
    });
  });
});
