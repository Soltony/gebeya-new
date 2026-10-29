import { differenceInDays, subDays } from 'date-fns';
import type { Prisma, PrismaClient } from '#generated/prisma/client.js';
import { chunked } from './report-params.js';

/** Who a borrower is, as the reports show it. The borrower id is the phone number. */
export interface BorrowerIdentity {
  /** Registered name; empty when no source has one. */
  name: string;
  phone: string;
  /** Bank account; empty when no source has one. */
  account: string;
}

const NAME_KEYS = [
  'fullname',
  'full name',
  'full_name',
  'customername',
  'customer name',
  'customer_name',
  'name',
];
const FIRST_NAME_KEYS = ['firstname', 'first name', 'first_name'];
const MIDDLE_NAME_KEYS = ['middlename', 'middle name', 'middle_name', 'fathername', 'father_name'];
const LAST_NAME_KEYS = [
  'lastname',
  'last name',
  'last_name',
  'grandfathername',
  'grandfather_name',
];
const ACCOUNT_KEYS = [
  'accountnumber',
  'account number',
  'account_number',
  'accountno',
  'account_no',
  'customeraccount',
  'account',
];

/** Provisioned data as one flat record; a nested `detail` object (customer info) wins. */
function flatten(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const record = parsed as Record<string, unknown>;
    const detail = record.detail;
    return detail && typeof detail === 'object'
      ? { ...record, ...(detail as Record<string, unknown>) }
      : record;
  } catch {
    return {};
  }
}

/** The first non-empty text under any of the keys (compared case-insensitively), in key order. */
function pick(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    for (const [name, value] of Object.entries(record)) {
      if (name.toLowerCase() !== key) continue;
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      const text = String(value).trim();
      if (text) return text;
    }
  }
  return '';
}

function nameOf(record: Record<string, unknown>): string {
  return (
    pick(record, NAME_KEYS) ||
    [pick(record, FIRST_NAME_KEYS), pick(record, MIDDLE_NAME_KEYS), pick(record, LAST_NAME_KEYS)]
      .filter(Boolean)
      .join(' ')
  );
}

/**
 * Name, phone and bank account of each borrower, read in batches: the phone
 * accounts first (the active one, then the latest), provisioned data for
 * whatever they leave out.
 */
export async function borrowerIdentities(
  prisma: PrismaClient,
  borrowerIds: Iterable<string>,
): Promise<Map<string, BorrowerIdentity>> {
  const ids = [...new Set(borrowerIds)].filter(Boolean);
  const identities = new Map<string, BorrowerIdentity>(
    ids.map((id) => [id, { name: '', phone: id, account: '' }]),
  );

  for (const chunk of chunked(ids)) {
    const accounts = await prisma.phoneAccount.findMany({
      where: { phoneNumber: { in: chunk } },
      select: { phoneNumber: true, accountNumber: true, customerName: true },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
    for (const account of accounts) {
      const identity = identities.get(account.phoneNumber);
      if (!identity) continue;
      identity.account ||= account.accountNumber;
      identity.name ||= account.customerName?.trim() ?? '';
    }
  }

  const incomplete = ids.filter((id) => {
    const identity = identities.get(id)!;
    return !identity.name || !identity.account;
  });
  for (const chunk of chunked(incomplete)) {
    const rows = await prisma.provisionedData.findMany({
      where: { borrowerId: { in: chunk } },
      select: { borrowerId: true, data: true },
      orderBy: { createdAt: 'desc' },
    });
    for (const row of rows) {
      const identity = identities.get(row.borrowerId);
      if (!identity || (identity.name && identity.account)) continue;
      const data = flatten(row.data);
      identity.name ||= nameOf(data);
      identity.account ||= pick(data, ACCOUNT_KEYS);
    }
  }
  return identities;
}

/** Phone numbers whose phone account matches the text (phone number or bank account). */
export async function phonesMatching(prisma: PrismaClient, search: string): Promise<string[]> {
  const accounts = await prisma.phoneAccount.findMany({
    where: { OR: [{ accountNumber: { contains: search } }, { phoneNumber: { contains: search } }] },
    select: { phoneNumber: true },
    take: 500,
  });
  return [...new Set(accounts.map((a) => a.phoneNumber))];
}

/** Loans whose borrower phone, bank account or loan id contains the text. */
export async function loanSearchWhere(
  prisma: PrismaClient,
  search: string,
): Promise<Prisma.LoanWhereInput> {
  const phones = await phonesMatching(prisma, search);
  return {
    OR: [
      { borrowerId: { contains: search } },
      { id: { contains: search } },
      ...(phones.length ? [{ borrowerId: { in: phones } }] : []),
    ],
  };
}

export const LOAN_STATUS_FILTERS = ['current', 'overdue', 'defaulted', 'paid'] as const;
export type LoanStatusFilter = (typeof LOAN_STATUS_FILTERS)[number];

export function loanStatusFilter(value: string | null): LoanStatusFilter | null {
  return (LOAN_STATUS_FILTERS as readonly string[]).includes(value ?? '')
    ? (value as LoanStatusFilter)
    : null;
}

/** Days past due after which an unpaid loan reads Defaulted instead of Overdue. */
const DEFAULTED_AFTER_DAYS = 60;

/**
 * A loan's report status: Paid, Overdue (1–60 full days past due), Defaulted
 * (more than 60), otherwise Current; with its days in arrears.
 */
export function loanReportStatus(
  loan: { repaymentStatus: string; dueDate: Date },
  now: Date,
): { status: 'Paid' | 'Overdue' | 'Defaulted' | 'Current'; daysInArrears: number } {
  const days = differenceInDays(now, loan.dueDate);
  if (loan.repaymentStatus === 'Unpaid' && days > 0) {
    return { status: days > DEFAULTED_AFTER_DAYS ? 'Defaulted' : 'Overdue', daysInArrears: days };
  }
  return { status: loan.repaymentStatus === 'Paid' ? 'Paid' : 'Current', daysInArrears: 0 };
}

/** The loans loanReportStatus puts under a status, as a Prisma filter. */
export function loanStatusWhere(status: LoanStatusFilter, now: Date): Prisma.LoanWhereInput {
  const overdueFrom = subDays(now, 1);
  const defaultedFrom = subDays(now, DEFAULTED_AFTER_DAYS + 1);
  switch (status) {
    case 'paid':
      return { repaymentStatus: 'Paid' };
    case 'overdue':
      return { repaymentStatus: 'Unpaid', dueDate: { lte: overdueFrom, gt: defaultedFrom } };
    case 'defaulted':
      return { repaymentStatus: 'Unpaid', dueDate: { lte: defaultedFrom } };
    case 'current':
      return {
        NOT: [
          { repaymentStatus: 'Paid' },
          { repaymentStatus: 'Unpaid', dueDate: { lte: overdueFrom } },
        ],
      };
  }
}
