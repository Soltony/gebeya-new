/* Moved from gebeya/src/app/api/reports/transactions/route.ts; the timeframe applies, and the per-row lookups run once per page. */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { Prisma } from '#generated/prisma/client.js';
import { calculateTotalRepayable } from '#modules/loans/domain/loan-calculator.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { borrowerIdentities, phonesMatching } from './report-borrowers.js';
import {
  chunked,
  periodFilter,
  reportPage,
  reportPaging,
  reportPeriod,
  reportProvider,
  reportSort,
  skipOf,
  type Paging,
  type ReportPeriod,
  type ReportSort,
} from './report-params.js';

// Description prefixes of the journal posted when a loan is disbursed
// (api/loans, api/admin/applications, api/bnpl/orders).
const DISBURSEMENT_JOURNAL_PREFIXES = ['Loan disbursement for', 'BNPL disbursement for'];

// Bank (FT) reference written into the repayment journal description by the
// sources that have no PaymentTransaction row to look it up from:
// - portal manual resolution (api/approvals): "... (FT: FT25245ABCDE)"
// - CBS NPL auto-debit (actions/cbs-npl):     "... cbsTxn=FT25245ABCDE)"
const BANK_REFERENCE_PATTERNS = [/\(FT:\s*(.+)\)\s*$/, /\bcbsTxn=([^\s)]+)/];

function bankReferenceFromDescription(description: string): string | null {
  for (const pattern of BANK_REFERENCE_PATTERNS) {
    const m = description.match(pattern);
    if (m && m[1]!.trim()) return m[1]!.trim();
  }
  return null;
}

/** How far apart a disbursement transaction and its journal may be to match by account and amount. */
const DISBURSEMENT_MATCH_MS = 3 * 60 * 1000;
/** How far apart a completed pending payment and its payment may be. */
const PENDING_MATCH_MS = 60 * 1000;

export const TRANSACTION_SORT_COLUMNS = [
  'transactionDate',
  'loanId',
  'principalDisbursed',
] as const;
export type TransactionSortColumn = (typeof TRANSACTION_SORT_COLUMNS)[number];
export const DEFAULT_TRANSACTION_SORT: ReportSort<TransactionSortColumn> = {
  by: 'transactionDate',
  dir: 'desc',
};

function transactionOrder(
  sort: ReportSort<TransactionSortColumn>,
): Prisma.JournalEntryOrderByWithRelationInput {
  switch (sort.by) {
    case 'loanId':
      return { loanId: sort.dir };
    case 'principalDisbursed':
      return { loan: { loanAmount: sort.dir } };
    default:
      return { date: sort.dir };
  }
}

export type TransactionType = 'disbursement' | 'repayment';

export interface TransactionReportFilter {
  /** null = every provider. */
  providerId: string | null;
  period: ReportPeriod;
  /** Phone, bank account, loan id or journal id. */
  search?: string;
  type?: TransactionType | null;
}

const JOURNAL_INCLUDE = {
  loan: {
    include: {
      product: { include: { provider: { include: { ledgerAccounts: true } } } },
    },
  },
  entries: { include: { ledgerAccount: true } },
  payment: true,
} as const;
type JournalRow = Prisma.JournalEntryGetPayload<{ include: typeof JOURNAL_INCLUDE }>;

// rawResponse and responsePayload are left out to avoid large strings.
const DISBURSEMENT_SELECT = {
  id: true,
  transactionId: true,
  loanId: true,
  providerId: true,
  originalProviderId: true,
  creditAccount: true,
  amount: true,
  statusCode: true,
  disbursementStatus: true,
  createdAt: true,
} as const;
type DisbursementTx = Prisma.DisbursementTransactionGetPayload<{
  select: typeof DISBURSEMENT_SELECT;
}>;

interface ReceivedEntry {
  date: Date;
  category: string;
  amount: number;
}

const unique = <T>(items: Array<T | null | undefined>): T[] =>
  [...new Set(items)].filter((item): item is T => item !== null && item !== undefined);

const accountKey = (account: string | null | undefined) =>
  String(account || '')
    .replace(/\D/g, '')
    .replace(/^0+/, '');

/** GET /api/reports/transactions — ledger transactions. */
export function reportTransactionsRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  async function searchConditions(search: string): Promise<Prisma.JournalEntryWhereInput[]> {
    // loan.borrowerId is the borrower phone number; account numbers map to it
    // through PhoneAccount. Loan and journal ids match on any part (the screen
    // shows their last 8 characters).
    const phones = await phonesMatching(prisma, search);
    return [
      { id: { contains: search } },
      { loanId: { contains: search } },
      { loan: { borrowerId: { contains: search } } },
      ...(phones.length ? [{ loan: { borrowerId: { in: phones } } }] : []),
    ];
  }

  /** Received ledger entries of the loans, for the collected-to-date amounts. */
  async function receivedByLoan(loanIds: string[]): Promise<Map<string, ReceivedEntry[]>> {
    const byLoan = new Map<string, ReceivedEntry[]>();
    if (!loanIds.length) return byLoan;
    const entries = await prisma.ledgerEntry.findMany({
      where: { journalEntry: { loanId: { in: loanIds } }, ledgerAccount: { type: 'Received' } },
      select: {
        amount: true,
        journalEntry: { select: { loanId: true, date: true } },
        ledgerAccount: { select: { category: true } },
      },
    });
    for (const entry of entries) {
      const loanId = entry.journalEntry.loanId;
      if (!loanId) continue;
      const list = byLoan.get(loanId) ?? [];
      list.push({
        date: entry.journalEntry.date,
        category: entry.ledgerAccount.category,
        amount: entry.amount || 0,
      });
      byLoan.set(loanId, list);
    }
    return byLoan;
  }

  /** FT transaction ids of PaymentTransactions, by txnRef. */
  async function ftReferences(txnRefs: string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const chunk of chunked(unique(txnRefs))) {
      const rows = await prisma.paymentTransaction.findMany({
        where: { txnRef: { in: chunk } },
        select: { txnRef: true, transactionId: true },
      });
      for (const row of rows) {
        if (row.txnRef && /^FT/i.test(row.transactionId) && !found.has(row.txnRef)) {
          found.set(row.txnRef, row.transactionId);
        }
      }
    }
    return found;
  }

  /**
   * The CBS transaction reference (FT number) of each repayment journal, by
   * journal id. Each partial repayment has its own: in the description, or
   * through the PaymentTransaction of its TxRef or of its pending payment.
   */
  async function repaymentReferences(journals: JournalRow[]): Promise<Map<string, string>> {
    const references = new Map<string, string>();
    try {
      const txRefs = new Map<string, string>();
      for (const je of journals) {
        if (!je.payment || !je.loanId) continue;
        const description = String(je.description || '');
        // 0) Manual and CBS NPL repayments carry the FT in the description itself.
        const bankReference = bankReferenceFromDescription(description);
        if (bankReference) {
          references.set(je.id, bankReference);
          continue;
        }
        // 1) "via TxRef {txnRef}" in the description is specific to this payment.
        const m = description.match(/TxRef\s*[:#]?\s*([A-Za-z0-9-]+)/i);
        if (m && m[1]) txRefs.set(je.id, m[1]);
      }
      const ftByTxRef = await ftReferences([...txRefs.values()]);
      for (const [id, txRef] of txRefs) {
        const ft = ftByTxRef.get(txRef);
        if (ft) references.set(id, ft);
      }

      // 2) Still unresolved: the completed pending payment of the same loan and
      // amount, within a minute of the payment.
      const rest = journals.filter((je) => je.payment && je.loanId && !references.has(je.id));
      if (rest.length) {
        const times = rest.map((je) => je.payment!.date.getTime());
        const pending = await prisma.pendingPayment.findMany({
          where: {
            loanId: { in: unique(rest.map((je) => je.loanId)) },
            status: 'COMPLETED',
            updatedAt: {
              gte: new Date(Math.min(...times) - PENDING_MATCH_MS),
              lte: new Date(Math.max(...times) + PENDING_MATCH_MS),
            },
          },
          select: { loanId: true, amount: true, updatedAt: true, transactionId: true },
          orderBy: { updatedAt: 'desc' },
        });
        const pendingRefs = new Map<string, string>();
        for (const je of rest) {
          const paidAt = je.payment!.date.getTime();
          const match = pending.find(
            (p) =>
              p.loanId === je.loanId &&
              p.amount === je.payment!.amount &&
              Math.abs(p.updatedAt.getTime() - paidAt) <= PENDING_MATCH_MS,
          );
          if (match?.transactionId) pendingRefs.set(je.id, match.transactionId);
        }
        const ftByPending = await ftReferences([...pendingRefs.values()]);
        for (const [id, txnRef] of pendingRefs) {
          const ft = ftByPending.get(txnRef);
          if (ft) references.set(id, ft);
        }
      }
    } catch (error) {
      // Unresolved references stay the journal id.
      console.warn('Could not resolve repayment references:', error);
    }
    return references;
  }

  /** Disbursement transactions of the providers within the match window of any of the journals. */
  async function nearbyDisbursements(
    journals: JournalRow[],
    providerIds: string[],
  ): Promise<DisbursementTx[]> {
    if (!journals.length || !providerIds.length) return [];
    return prisma.disbursementTransaction.findMany({
      where: {
        AND: [
          {
            OR: [{ providerId: { in: providerIds } }, { originalProviderId: { in: providerIds } }],
          },
          {
            OR: journals.map((je) => ({
              createdAt: {
                gte: new Date(je.date.getTime() - DISBURSEMENT_MATCH_MS),
                lte: new Date(je.date.getTime() + DISBURSEMENT_MATCH_MS),
              },
            })),
          },
        ],
      },
      select: DISBURSEMENT_SELECT,
    });
  }

  async function query(
    filter: TransactionReportFilter,
    paging: Paging,
    sort: ReportSort<TransactionSortColumn> = DEFAULT_TRANSACTION_SORT,
  ) {
    const where: Prisma.JournalEntryWhereInput = {
      loanId: { not: null },
      loan: { repaymentStatus: { not: 'REVERSED' } },
    };
    if (filter.providerId) where.providerId = filter.providerId;
    const dates = periodFilter(filter.period);
    if (dates) where.date = dates;
    if (filter.type === 'repayment') {
      where.payment = { isNot: null };
    } else if (filter.type === 'disbursement') {
      where.payment = { is: null };
      // Accrual, reversal and "Correction:" ledger journals also have no
      // Payment; without this a loan shows up as disbursed once per journal.
      where.AND = [
        {
          OR: DISBURSEMENT_JOURNAL_PREFIXES.map((prefix) => ({
            description: { startsWith: prefix },
          })),
        },
      ];
    }
    if (filter.search) where.OR = await searchConditions(filter.search);

    const [total, journalEntries, taxConfig] = await Promise.all([
      prisma.journalEntry.count({ where }),
      prisma.journalEntry.findMany({
        where,
        include: JOURNAL_INCLUDE,
        orderBy: [transactionOrder(sort), { id: 'desc' }],
        skip: skipOf(paging),
        take: paging.pageSize,
      }),
      prisma.tax.findMany(),
    ]);

    const loanIds = unique(journalEntries.map((je) => je.loanId));
    const [identities, received, disbursementsOfLoans, references] = await Promise.all([
      borrowerIdentities(
        prisma,
        journalEntries.flatMap((je) => (je.loan ? [je.loan.borrowerId] : [])),
      ),
      receivedByLoan(loanIds),
      loanIds.length
        ? prisma.disbursementTransaction.findMany({
            where: { loanId: { in: loanIds } },
            select: DISBURSEMENT_SELECT,
          })
        : Promise.resolve<DisbursementTx[]>([]),
      repaymentReferences(journalEntries),
    ]);

    // 1) Strong match: the disbursement transaction of the loan (no date limit),
    // preferring one with a credit account, then the most recent.
    const disbByLoanId = new Map<string, DisbursementTx>();
    for (const d of disbursementsOfLoans) {
      if (!d.loanId) continue;
      const existing = disbByLoanId.get(d.loanId);
      if (
        !existing ||
        (Boolean(d.creditAccount) && !existing.creditAccount) ||
        (Boolean(d.creditAccount) === Boolean(existing.creditAccount) &&
          d.createdAt.getTime() > existing.createdAt.getTime())
      ) {
        disbByLoanId.set(d.loanId, d);
      }
    }

    // 2) Fallback for the rest: account + amount within minutes of the journal.
    const unmatched = journalEntries.filter((je) => je.loan && !disbByLoanId.has(je.loan.id));
    const nearby = await nearbyDisbursements(
      unmatched,
      unique(journalEntries.map((je) => je.providerId)),
    );
    const disbMap = new Map<string, DisbursementTx[]>();
    const seen = new Set<string>();
    for (const d of [...disbursementsOfLoans, ...nearby]) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const rawKey = String(d.creditAccount || '').trim();
      for (const key of new Set([rawKey, accountKey(rawKey)])) {
        if (!key) continue;
        disbMap.set(key, [...(disbMap.get(key) ?? []), d]);
      }
    }

    const rows = journalEntries.map((je) => {
      const loan = je.loan;
      const provider = loan?.product?.provider;

      const totals = loan
        ? calculateTotalRepayable(loan as any, loan.product as any, taxConfig, je.date)
        : { total: 0, principal: 0, interest: 0, serviceFee: 0, penalty: 0, tax: 0 };

      // Collected to the journal's date.
      const collected: Record<string, number> = {
        Principal: 0,
        Interest: 0,
        ServiceFee: 0,
        Penalty: 0,
        Tax: 0,
      };
      for (const entry of (loan && received.get(loan.id)) || []) {
        if (entry.date <= je.date) {
          collected[entry.category] = (collected[entry.category] || 0) + entry.amount;
        }
      }

      const principalDisbursed = loan?.loanAmount || 0;
      const principalOutstanding = Math.max(
        0,
        (totals.principal || 0) - (collected['Principal'] || 0),
      );
      const interestOutstanding = Math.max(
        0,
        (totals.interest || 0) - (collected['Interest'] || 0),
      );
      const serviceFeeOutstanding = Math.max(
        0,
        (totals.serviceFee || 0) - (collected['ServiceFee'] || 0),
      );
      const penaltyOutstanding = Math.max(0, (totals.penalty || 0) - (collected['Penalty'] || 0));
      const totalOutstanding =
        principalOutstanding + interestOutstanding + serviceFeeOutstanding + penaltyOutstanding;

      // For repayments: the amounts of THIS journal's ledger entries (not the
      // cumulative totals of all payments).
      let principalPaid = 0;
      let interestPaid = 0;
      let serviceFeePaid = 0;
      let penaltyPaid = 0;

      if (je.payment) {
        for (const entry of je.entries) {
          if (entry.ledgerAccount?.type === 'Received') {
            const category = entry.ledgerAccount?.category as string;
            const amount = entry.amount || 0;
            if (category === 'Principal') principalPaid += amount;
            else if (category === 'Interest') interestPaid += amount;
            else if (category === 'ServiceFee') serviceFeePaid += amount;
            else if (category === 'Penalty') penaltyPaid += amount;
          }
        }
      } else {
        // For non-repayment transactions, the cumulative collected amounts.
        principalPaid = collected['Principal'] || 0;
        interestPaid = collected['Interest'] || 0;
        serviceFeePaid = collected['ServiceFee'] || 0;
        penaltyPaid = collected['Penalty'] || 0;
      }

      const totalPaid = principalPaid + interestPaid + serviceFeePaid + penaltyPaid;

      const configuredDebit = provider?.accountNumber || null;
      const debitAccounts = configuredDebit
        ? [configuredDebit]
        : (je.entries
            .filter((e) => e.type === 'Debit')
            .map((e) => e.ledgerAccount?.name)
            .filter(Boolean) as string[]);
      let creditAccounts = je.entries
        .filter((e) => e.type === 'Credit')
        .map((e) => e.ledgerAccount?.name)
        .filter(Boolean);

      const providerLedgerAccounts = provider?.ledgerAccounts || [];
      const disbursementAccount =
        providerLedgerAccounts.find((a) => a.category === 'Principal' && a.type !== 'Receivable') ||
        providerLedgerAccounts.find((a) => /fund|cash|disburse/i.test(a.name)) ||
        providerLedgerAccounts.find((a) => a.type === 'Received') ||
        providerLedgerAccounts.find((a) => a.type === 'Income') ||
        null;

      const isDisbursement = filter.type === 'disbursement' || (!je.payment && !filter.type);
      if (isDisbursement && disbursementAccount) creditAccounts = [disbursementAccount.name];

      const identity = loan ? identities.get(loan.borrowerId) : undefined;
      const customerName = identity?.name || null;

      // A Payment row is only written once the repayment has been applied, so
      // repayments are always successful. The disbursement match below sets
      // the status for disbursement rows only — it describes the loan's
      // disbursement, not a repayment.
      let transactionStatus = je.payment ? 'SUCCESS' : 'POSTED';
      const reference = references.get(je.id) ?? je.id;

      // --- Disbursement matching: first by loanId, then by account + amount + time ---
      let cbsReference: string | null = null;
      let cbsCreditAmount: number | null = null;
      let disbursementCreatedAt: Date | null = null;
      let disbursementStatusCode: number | null = null;
      let disbursementStatusText: string | null = null;
      let disbursementOutcome: string | null = null;
      let borrowerAccount: string | null = null;
      let disbursementCreditAccount: string | null = null;

      if (loan && loan.borrowerId) {
        borrowerAccount = identity?.account || null;

        let foundMatch: DisbursementTx | null = disbByLoanId.get(loan.id) ?? null;

        if (!foundMatch) {
          const candidates =
            disbMap.get(accountKey(borrowerAccount)) || disbMap.get(String(borrowerAccount)) || [];
          const jeTime = je.date.getTime();
          let bestDiff = Infinity;
          for (const c of candidates) {
            if (Math.abs((c.amount || 0) - principalDisbursed) >= 0.01) continue;
            const diff = Math.abs(c.createdAt.getTime() - jeTime);
            if (diff <= DISBURSEMENT_MATCH_MS && diff < bestDiff) {
              bestDiff = diff;
              foundMatch = c;
            }
          }
        }

        if (foundMatch) {
          const match = foundMatch;
          disbursementCreatedAt = match.createdAt ?? null;
          disbursementStatusCode = match.statusCode ?? null;
          const matchDisbursementStatus = match.disbursementStatus ?? null;

          // Always capture the CBS transactionId if available (even for failures)
          // so the report shows the same reference as the reversals page.
          cbsReference = match.transactionId ?? null;

          // The DisbursementTransaction credit account (where funds went), next
          // to the borrower's own account.
          if (match.creditAccount) disbursementCreditAccount = match.creditAccount;

          // Prefer disbursementStatus (SUCCESS/FAILED), fall back to statusCode.
          if (
            matchDisbursementStatus === 'SUCCESS' ||
            (disbursementStatusCode !== null &&
              disbursementStatusCode >= 200 &&
              disbursementStatusCode < 300)
          ) {
            disbursementStatusText = 'Success';
            disbursementOutcome = 'Success';
            cbsCreditAmount = match.amount ?? null;
            if (!je.payment) transactionStatus = 'SUCCESS';
          } else if (
            matchDisbursementStatus === 'FAILED' ||
            (disbursementStatusCode !== null &&
              (disbursementStatusCode < 200 || disbursementStatusCode >= 300))
          ) {
            disbursementStatusText =
              disbursementStatusCode !== null ? `Status ${disbursementStatusCode}` : 'Failed';
            disbursementOutcome = 'Failure';
            cbsCreditAmount = 0;
            if (!je.payment) transactionStatus = 'FAILED';
          } else if (matchDisbursementStatus === 'PENDING' || matchDisbursementStatus === 'SENT') {
            disbursementStatusText = matchDisbursementStatus;
            disbursementOutcome = 'Pending';
            if (!je.payment) transactionStatus = 'PENDING';
          }
        }
      }

      return {
        provider: provider?.name || null,
        providerId: provider?.id || null,
        loanId: loan?.id || null,
        customerName,
        transactionDate: je.date,
        dueDate: loan?.dueDate || null,
        debitAccount: debitAccounts.join(', '),
        creditAccount: creditAccounts.join(', '),
        transactionStatus,
        reference,
        productType: loan?.product?.name || null,
        borrowerId: loan?.borrowerId || null,
        borrowerAccount,
        disbursementCreditAccount,
        principalDisbursed,
        netDisbursed: principalDisbursed,
        principalOutstanding,
        interestOutstanding,
        serviceFeeOutstanding,
        penaltyOutstanding,
        totalOutstanding,
        principalPaid,
        interestPaid,
        serviceFeePaid,
        penaltyPaid,
        totalPaid,
        status: loan?.repaymentStatus || null,
        cbsReference,
        cbsCreditAmount,
        disbursementCreatedAt,
        disbursementStatusCode,
        disbursementRawResponse: null,
        disbursementStatusText,
        disbursementOutcome,
      };
    });

    return reportPage(rows, total, paging);
  }

  async function GET(request: NextRequest) {
    try {
      const user = await getUserFromSession();
      if (!user || !user.permissions?.['reports']?.read) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }

      const url = new URL(request.url);
      const paging = reportPaging(url.searchParams);
      const providerId = reportProvider(user, url.searchParams.get('providerId'));
      if (providerId === 'none') return NextResponse.json(reportPage([], 0, paging));

      const type = url.searchParams.get('type');
      const page = await query(
        {
          providerId,
          period: reportPeriod(url.searchParams),
          search: url.searchParams.get('search')?.trim() || undefined,
          type: type === 'disbursement' || type === 'repayment' ? type : null,
        },
        paging,
        reportSort(url.searchParams, TRANSACTION_SORT_COLUMNS, DEFAULT_TRANSACTION_SORT),
      );
      return NextResponse.json(page);
    } catch (error: any) {
      console.error('Transactions report error', error);
      return NextResponse.json(
        { message: error.message || 'Internal server error' },
        { status: 500 },
      );
    }
  }

  return { GET, query };
}

export type ReportTransactionsRoute = ReturnType<typeof reportTransactionsRoute>;
export type TransactionReportRow = Awaited<
  ReturnType<ReportTransactionsRoute['query']>
>['data'][number];
