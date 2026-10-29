import { addDays, addMilliseconds, subDays, subHours } from 'date-fns';
import { describe, expect, test, vi } from 'vitest';
import type { PrismaClient } from '#generated/prisma/client.js';
import {
  LOAN_STATUS_FILTERS,
  borrowerIdentities,
  loanReportStatus,
  loanSearchWhere,
  loanStatusWhere,
} from './report-borrowers.js';

type Row = Record<string, any>;

/** Evaluates the part of a Prisma Loan filter that loanStatusWhere writes. */
function matches(loan: Row, where: Row): boolean {
  if (where.NOT) return (where.NOT as Row[]).every((w) => !matches(loan, w));
  if (where.repaymentStatus !== undefined && loan.repaymentStatus !== where.repaymentStatus) {
    return false;
  }
  if (where.dueDate?.lte && !(loan.dueDate <= where.dueDate.lte)) return false;
  if (where.dueDate?.gt && !(loan.dueDate > where.dueDate.gt)) return false;
  return true;
}

describe('loan status', () => {
  const now = new Date(2026, 9, 29, 10, 30);
  const loans = [
    { repaymentStatus: 'Unpaid', dueDate: addDays(now, 3) },
    { repaymentStatus: 'Unpaid', dueDate: now },
    { repaymentStatus: 'Unpaid', dueDate: subHours(now, 12) },
    { repaymentStatus: 'Unpaid', dueDate: subDays(now, 1) },
    { repaymentStatus: 'Unpaid', dueDate: addMilliseconds(subDays(now, 1), 1) },
    { repaymentStatus: 'Unpaid', dueDate: subDays(now, 30) },
    { repaymentStatus: 'Unpaid', dueDate: subDays(now, 60) },
    { repaymentStatus: 'Unpaid', dueDate: addMilliseconds(subDays(now, 61), 1) },
    { repaymentStatus: 'Unpaid', dueDate: subDays(now, 61) },
    { repaymentStatus: 'Unpaid', dueDate: subDays(now, 400) },
    { repaymentStatus: 'Paid', dueDate: subDays(now, 90) },
    { repaymentStatus: 'Paid', dueDate: addDays(now, 5) },
    { repaymentStatus: 'NPL', dueDate: subDays(now, 120) },
  ];

  test('reports days in arrears for overdue and defaulted loans', () => {
    expect(loanReportStatus(loans[3]!, now)).toEqual({ status: 'Overdue', daysInArrears: 1 });
    expect(loanReportStatus(loans[6]!, now)).toEqual({ status: 'Overdue', daysInArrears: 60 });
    expect(loanReportStatus(loans[8]!, now)).toEqual({ status: 'Defaulted', daysInArrears: 61 });
    expect(loanReportStatus(loans[2]!, now)).toEqual({ status: 'Current', daysInArrears: 0 });
    expect(loanReportStatus(loans[10]!, now)).toEqual({ status: 'Paid', daysInArrears: 0 });
  });

  test.each(LOAN_STATUS_FILTERS)(
    'the %s filter selects exactly the loans reported so',
    (status) => {
      for (const loan of loans) {
        const reported = loanReportStatus(loan, now).status.toLowerCase();
        expect(matches(loan, loanStatusWhere(status, now)), JSON.stringify(loan)).toBe(
          reported === status,
        );
      }
    },
  );
});

describe('borrowerIdentities', () => {
  const accounts = [
    // As the database returns them: active first, then newest.
    { phoneNumber: '251911000001', accountNumber: '1000123', customerName: ' Abebe Kebede ' },
    { phoneNumber: '251911000001', accountNumber: '1000999', customerName: 'Old Name' },
    { phoneNumber: '251911000002', accountNumber: '2000456', customerName: null },
  ];
  const provisioned = [
    { borrowerId: '251911000002', data: JSON.stringify({ detail: { FullName: 'Sara Tadesse' } }) },
    {
      borrowerId: '251911000003',
      data: JSON.stringify({ firstName: 'Hana', lastName: 'Bekele', accountNumber: '3000789' }),
    },
    { borrowerId: '251911000003', data: 'not json' },
  ];
  const prisma = {
    phoneAccount: {
      findMany: vi.fn(async ({ where }: Row) =>
        accounts.filter((a) => where.phoneNumber.in.includes(a.phoneNumber)),
      ),
    },
    provisionedData: {
      findMany: vi.fn(async ({ where }: Row) =>
        provisioned.filter((p) => where.borrowerId.in.includes(p.borrowerId)),
      ),
    },
  } as unknown as PrismaClient;

  test('phone accounts first, provisioned data for the gaps, nothing invented', async () => {
    const identities = await borrowerIdentities(prisma, [
      '251911000001',
      '251911000002',
      '251911000003',
      '251911000004',
      '251911000001',
    ]);
    expect(Object.fromEntries(identities)).toEqual({
      '251911000001': { name: 'Abebe Kebede', phone: '251911000001', account: '1000123' },
      '251911000002': { name: 'Sara Tadesse', phone: '251911000002', account: '2000456' },
      '251911000003': { name: 'Hana Bekele', phone: '251911000003', account: '3000789' },
      '251911000004': { name: '', phone: '251911000004', account: '' },
    });
    // Provisioned data is only read for borrowers the phone accounts leave incomplete.
    const asked = vi.mocked(prisma.provisionedData.findMany).mock.calls[0]![0] as Row;
    expect(asked.where.borrowerId.in).toEqual(['251911000002', '251911000003', '251911000004']);
  });
});

describe('loanSearchWhere', () => {
  test('matches phone, account (through phone accounts) and loan id', async () => {
    const prisma = {
      phoneAccount: {
        findMany: vi.fn(async () => [
          { phoneNumber: '251911000001' },
          { phoneNumber: '251911000001' },
        ]),
      },
    } as unknown as PrismaClient;
    expect(await loanSearchWhere(prisma, '1000123')).toEqual({
      OR: [
        { borrowerId: { contains: '1000123' } },
        { id: { contains: '1000123' } },
        { borrowerId: { in: ['251911000001'] } },
      ],
    });
  });
});
