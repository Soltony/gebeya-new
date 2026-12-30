/* The reports screen's Excel export, built on the server (the browser used to page through every report). */
import ExcelJS from 'exceljs';
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  directPaymentMethodLabel,
  directPaymentStatusCopy,
} from '#modules/repayments/domain/direct-payment-status.js';
import { orderChannelLabel } from '#modules/marketplace/domain/order-status.js';
import {
  AGING_SORT_COLUMNS,
  DEFAULT_AGING_SORT,
  reportAgingBorrowersRoute,
  type BorrowerAgingRow,
} from './aging-borrowers.route.js';
import {
  COLLECTION_SORT_COLUMNS,
  DEFAULT_COLLECTION_SORT,
  reportCollectionsRoute,
  type CollectionRow,
} from './collections.route.js';
import { reportDirectPaymentsRoute, type DirectPaymentRow } from './direct-payments.route.js';
import {
  DEFAULT_LOAN_SORT,
  LOAN_SORT_COLUMNS,
  reportLoansRoute,
  type LoanReportRow,
} from './loans.route.js';
import {
  DEFAULT_NATIONAL_BANK_SORT,
  NATIONAL_BANK_SORT_COLUMNS,
  reportNationalBankRoute,
  type NationalBankRow,
} from './national-bank.route.js';
import { reportProviderSummaryRoute, type ProviderSummary } from './provider-summary.route.js';
import { AGING_CLASSES } from './report-aging.js';
import { loanStatusFilter } from './report-borrowers.js';
import {
  allRows,
  reportPeriod,
  reportProvider,
  reportSort,
  reportTzOffset,
} from './report-params.js';
import {
  DEFAULT_TRANSACTION_SORT,
  TRANSACTION_SORT_COLUMNS,
  reportTransactionsRoute,
  type TransactionReportRow,
} from './transactions.route.js';

/** The workbook's sheets, in workbook order. */
export const EXPORT_SHEETS = [
  'loans',
  'collections',
  'utilization',
  'disbursements',
  'repayments',
  'aging',
  'borrowerAging',
  'borrowerPerformance',
  'nationalBank',
  'directPayments',
] as const;
export type ExportSheet = (typeof EXPORT_SHEETS)[number];

const SHEET_NAMES: Record<ExportSheet, string> = {
  loans: 'Provider Loans',
  collections: 'Collections',
  utilization: 'Fund Utilization',
  disbursements: 'Disbursements',
  repayments: 'Repayments',
  aging: 'Aging Report',
  borrowerAging: 'Borrower Aging',
  borrowerPerformance: 'Borrower Performance',
  nationalBank: 'National Bank Report',
  directPayments: 'Direct Payments',
};

interface Column<T> {
  header: string;
  value: (row: T) => unknown;
  money?: boolean;
  width?: number;
}

/** Text that a spreadsheet would run as a formula is written as text. */
function sanitize(value: unknown): unknown {
  return typeof value === 'string' && ['=', '+', '-', '@'].some((c) => value.startsWith(c))
    ? `'${value}`
    : value;
}

function parseSheets(value: string | null): ExportSheet[] {
  const asked = new Set((value ?? '').split(',').map((s) => s.trim()));
  const sheets = EXPORT_SHEETS.filter((sheet) => asked.has(sheet));
  return sheets.length ? sheets : [...EXPORT_SHEETS];
}

/** GET /api/reports/export — the reports (or one of them) as an Excel workbook. */
export function reportExportRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;
  const loans = reportLoansRoute(deps);
  const transactions = reportTransactionsRoute(deps);
  const collections = reportCollectionsRoute(deps);
  const nationalBank = reportNationalBankRoute(deps);
  const directPayments = reportDirectPaymentsRoute(deps);
  const providerSummary = reportProviderSummaryRoute(deps);
  const agingBorrowers = reportAgingBorrowersRoute(deps);

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['reports']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const { searchParams: params } = new URL(req.url);
    const sheets = parseSheets(params.get('sheets'));
    const wants = (...names: ExportSheet[]) => names.some((name) => sheets.includes(name));
    const providerId = reportProvider(user, params.get('providerId'));
    const period = reportPeriod(params);
    const search = params.get('search')?.trim() || undefined;
    const tzOffset = reportTzOffset(params);
    const timeframe = params.get('timeframe') || 'overall';

    // Dates on the user's calendar (tzOffset), as the screen shows them.
    const local = (value: Date | string | null | undefined, withTime = false): string => {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      const iso = new Date(date.getTime() + tzOffset * 60_000).toISOString();
      return withTime ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
    };

    try {
      if (providerId === 'none') {
        return NextResponse.json({ error: 'No data to export.' }, { status: 404 });
      }
      const providers = await prisma.loanProvider.findMany({
        where: providerId ? { id: providerId } : {},
        orderBy: { displayOrder: 'asc' },
        select: { id: true, name: true, startingCapital: true },
      });

      const [
        loanRows,
        collectionRows,
        disbursementRows,
        repaymentRows,
        summaries,
        borrowerAgingRows,
        nationalBankRows,
        directPaymentRows,
      ] = await Promise.all([
        wants('loans', 'borrowerPerformance')
          ? allRows((paging) =>
              loans.query(
                { providerId, period, search, status: loanStatusFilter(params.get('status')) },
                paging,
                reportSort(params, LOAN_SORT_COLUMNS, DEFAULT_LOAN_SORT),
              ),
            )
          : [],
        wants('collections')
          ? allRows(
              (paging) =>
                collections.query(
                  { providerId, period, tzOffset },
                  paging,
                  reportSort(params, COLLECTION_SORT_COLUMNS, DEFAULT_COLLECTION_SORT),
                ),
              1000,
            )
          : [],
        wants('disbursements')
          ? allRows(
              (paging) =>
                transactions.query(
                  { providerId, period, search, type: 'disbursement' },
                  paging,
                  reportSort(params, TRANSACTION_SORT_COLUMNS, DEFAULT_TRANSACTION_SORT),
                ),
              400,
            )
          : [],
        wants('repayments')
          ? allRows(
              (paging) =>
                transactions.query(
                  { providerId, period, search, type: 'repayment' },
                  paging,
                  reportSort(params, TRANSACTION_SORT_COLUMNS, DEFAULT_TRANSACTION_SORT),
                ),
              400,
            )
          : [],
        wants('utilization', 'aging')
          ? Promise.all(providers.map((p) => providerSummary.summary(p.id, period)))
          : [],
        wants('borrowerAging')
          ? allRows(
              (paging) =>
                agingBorrowers.query(
                  { providerId, search },
                  paging,
                  reportSort(params, AGING_SORT_COLUMNS, DEFAULT_AGING_SORT),
                ),
              1000,
            )
          : [],
        wants('nationalBank')
          ? allRows((paging) =>
              nationalBank.query(
                { providerId, period, search },
                paging,
                reportSort(params, NATIONAL_BANK_SORT_COLUMNS, DEFAULT_NATIONAL_BANK_SORT),
              ),
            )
          : [],
        wants('directPayments')
          ? allRows((paging) => directPayments.query({ period, search }, paging))
          : [],
      ]);

      const summaryOf = new Map<string, ProviderSummary>(summaries.map((s) => [s.providerId, s]));
      const providerRows = providers.flatMap((p) => {
        const summary = summaryOf.get(p.id);
        return summary ? [{ provider: p, summary }] : [];
      });

      const workbook = new ExcelJS.Workbook();
      const add = <T>(sheet: ExportSheet, columns: Column<T>[], rows: T[]) => {
        if (!wants(sheet) || rows.length === 0) return;
        const worksheet = workbook.addWorksheet(SHEET_NAMES[sheet], {
          views: [{ state: 'frozen', ySplit: 1 }],
        });
        worksheet.columns = columns.map((column) => ({
          header: column.header,
          key: column.header,
          width: column.width ?? Math.min(40, Math.max(12, column.header.length + 2)),
          ...(column.money && { style: { numFmt: '#,##0.00' } }),
        }));
        worksheet.getRow(1).font = { bold: true };
        for (const row of rows) worksheet.addRow(columns.map((c) => sanitize(c.value(row))));
      };

      add<LoanReportRow>(
        'loans',
        [
          { header: 'Provider', value: (r) => r.provider },
          { header: 'Loan ID', value: (r) => r.loanId, width: 28 },
          { header: 'Borrower', value: (r) => r.borrowerName, width: 28 },
          { header: 'Phone', value: (r) => r.borrowerPhone, width: 16 },
          { header: 'Account', value: (r) => r.borrowerAccount, width: 18 },
          { header: 'Disbursed', value: (r) => local(r.disbursedDate) },
          { header: 'Due Date', value: (r) => local(r.dueDate) },
          { header: 'Principal Disbursed', value: (r) => r.principalDisbursed, money: true },
          { header: 'Principal Outstanding', value: (r) => r.principalOutstanding, money: true },
          {
            header: 'Interest (Daily Fee) Outstanding',
            value: (r) => r.interestOutstanding,
            money: true,
          },
          { header: 'Service Fee Outstanding', value: (r) => r.serviceFeeOutstanding, money: true },
          { header: 'Penalty Outstanding', value: (r) => r.penaltyOutstanding, money: true },
          { header: 'Total Outstanding', value: (r) => r.totalOutstanding, money: true },
          { header: 'Status', value: (r) => r.status },
        ],
        loanRows,
      );

      add<CollectionRow>(
        'collections',
        [
          { header: 'Provider', value: (r) => r.provider },
          { header: 'Date', value: (r) => r.date },
          { header: 'Principal Received', value: (r) => r.principal, money: true },
          { header: 'Interest Received', value: (r) => r.interest, money: true },
          { header: 'Service Fee Received', value: (r) => r.serviceFee, money: true },
          { header: 'Penalty Received', value: (r) => r.penalty, money: true },
          { header: 'Tax Received', value: (r) => r.tax, money: true },
          { header: 'Total Collected', value: (r) => r.total, money: true },
        ],
        collectionRows,
      );

      add<(typeof providerRows)[number]>(
        'utilization',
        [
          { header: 'Provider', value: (r) => r.provider.name },
          { header: 'Provider Fund', value: (r) => r.provider.startingCapital, money: true },
          {
            header: 'Loans Disbursed',
            value: (r) => r.summary.portfolioSummary.disbursed,
            money: true,
          },
          {
            header: 'Outstanding Principal',
            value: (r) => r.summary.portfolioSummary.outstanding,
            money: true,
          },
          {
            header: 'Available Fund',
            value: (r) => r.provider.startingCapital - r.summary.portfolioSummary.outstanding,
            money: true,
          },
          { header: 'Utilization %', value: (r) => r.summary.fundUtilization, money: true },
        ],
        providerRows,
      );

      add<TransactionReportRow>(
        'disbursements',
        [
          { header: 'Provider', value: (r) => r.provider },
          { header: 'Date', value: (r) => local(r.transactionDate) },
          { header: 'Loan ID', value: (r) => r.loanId, width: 28 },
          {
            header: 'Customer Name',
            value: (r) => r.customerName || r.borrowerAccount || r.borrowerId || '',
            width: 28,
          },
          { header: 'Debit Account', value: (r) => r.debitAccount },
          {
            header: 'Credit Account',
            value: (r) => r.disbursementCreditAccount || r.creditAccount,
          },
          { header: 'Customer Account', value: (r) => r.borrowerAccount || r.borrowerId || '' },
          {
            header: 'Txn Status',
            value: (r) => r.disbursementOutcome || r.disbursementStatusText || r.transactionStatus,
          },
          { header: 'CBS Reference', value: (r) => r.cbsReference || r.reference },
          { header: 'Loan Amount (MLS)', value: (r) => r.principalDisbursed || 0, money: true },
          { header: 'Interest Fee (MLS)', value: (r) => r.interestOutstanding || 0, money: true },
          { header: 'Service Fee (MLS)', value: (r) => r.serviceFeeOutstanding || 0, money: true },
          { header: 'Net Disbursed (MLS)', value: (r) => r.netDisbursed, money: true },
          { header: 'CBS Credit Amount', value: (r) => r.cbsCreditAmount ?? 0, money: true },
          { header: 'Due Date', value: (r) => local(r.dueDate) },
          {
            header: 'Difference',
            value: (r) => r.netDisbursed - (r.cbsCreditAmount ?? 0),
            money: true,
          },
        ],
        disbursementRows,
      );

      add<TransactionReportRow>(
        'repayments',
        [
          { header: 'Provider', value: (r) => r.provider },
          { header: 'Loan ID', value: (r) => r.loanId, width: 28 },
          {
            header: 'Customer Name',
            value: (r) => r.customerName || r.borrowerAccount || r.borrowerId || '',
            width: 28,
          },
          { header: 'Transaction Date', value: (r) => local(r.transactionDate) },
          { header: 'Due Date', value: (r) => local(r.dueDate) },
          { header: 'Debit Account', value: (r) => r.debitAccount },
          { header: 'Credit Account', value: (r) => r.borrowerAccount || r.creditAccount },
          { header: 'Txn Status', value: (r) => r.transactionStatus },
          { header: 'Reference', value: (r) => r.reference },
          { header: 'Product Type', value: (r) => r.productType },
          { header: 'Borrower', value: (r) => r.borrowerId },
          { header: 'Principal Disbursed', value: (r) => r.principalDisbursed, money: true },
          { header: 'Principal Paid', value: (r) => r.principalPaid, money: true },
          { header: 'Interest Paid', value: (r) => r.interestPaid, money: true },
          { header: 'Service Fee Paid', value: (r) => r.serviceFeePaid, money: true },
          { header: 'Penalty Paid', value: (r) => r.penaltyPaid, money: true },
          { header: 'Total Paid', value: (r) => r.totalPaid, money: true },
          { header: 'Status', value: (r) => r.status },
        ],
        repaymentRows,
      );

      add<(typeof providerRows)[number]>(
        'aging',
        [
          { header: 'Provider', value: (r) => r.provider.name },
          ...AGING_CLASSES.flatMap((c): Column<(typeof providerRows)[number]>[] => [
            { header: `${c.label} Loans`, value: (r) => r.summary.agingReport.buckets[c.key] },
            {
              header: `${c.label} Amount`,
              value: (r) => r.summary.agingReport.bucketAmounts[c.key],
              money: true,
            },
          ]),
          { header: 'Total Overdue Loans', value: (r) => r.summary.agingReport.totalOverdue },
          {
            header: 'Total Overdue Amount',
            value: (r) => r.summary.agingReport.totalOverdueAmount,
            money: true,
          },
        ],
        providerRows,
      );

      add<BorrowerAgingRow>(
        'borrowerAging',
        [
          { header: 'Provider', value: (r) => r.provider },
          { header: 'Borrower', value: (r) => r.borrowerPhone, width: 16 },
          { header: 'Borrower Account', value: (r) => r.borrowerAccount, width: 18 },
          { header: 'Borrower Name', value: (r) => r.borrowerName, width: 28 },
          { header: 'Days Overdue', value: (r) => r.daysOverdue },
          { header: 'Category', value: (r) => r.classification },
          { header: 'Principal Outstanding', value: (r) => r.principalOutstanding, money: true },
          { header: 'Interest Outstanding', value: (r) => r.interestOutstanding, money: true },
          { header: 'Service Fee Outstanding', value: (r) => r.serviceFeeOutstanding, money: true },
          { header: 'Penalty Outstanding', value: (r) => r.penaltyOutstanding, money: true },
          { header: 'Total Outstanding', value: (r) => r.totalOutstanding, money: true },
        ],
        borrowerAgingRows,
      );

      add<LoanReportRow>(
        'borrowerPerformance',
        [
          { header: 'Borrower ID', value: (r) => r.borrowerPhone, width: 16 },
          { header: 'Borrower Name', value: (r) => r.borrowerName, width: 28 },
          { header: 'Account', value: (r) => r.borrowerAccount, width: 18 },
          { header: 'Loan ID', value: (r) => r.loanId, width: 28 },
          { header: 'Principal Disbursed', value: (r) => r.principalDisbursed, money: true },
          { header: 'Principal Outstanding', value: (r) => r.principalOutstanding, money: true },
          { header: 'Interest Outstanding', value: (r) => r.interestOutstanding, money: true },
          { header: 'Service Fee Outstanding', value: (r) => r.serviceFeeOutstanding, money: true },
          { header: 'Penalty Outstanding', value: (r) => r.penaltyOutstanding, money: true },
          { header: 'Days in Arrears', value: (r) => r.daysInArrears },
          { header: 'Status', value: (r) => r.status },
        ],
        loanRows,
      );

      // Column headers follow the regulator's submission template verbatim.
      add<NationalBankRow>(
        'nationalBank',
        [
          { header: 'First Name', value: (r) => r.firstName },
          { header: 'Middle Name', value: (r) => r.middleName },
          { header: 'Last Name', value: (r) => r.lastName },
          { header: 'Gender', value: (r) => r.gender },
          { header: 'Personal Income Level', value: (r) => r.personalIncomeLevel },
          { header: 'National ID/Fayda No', value: (r) => r.nationalId },
          { header: 'TIN', value: (r) => r.tin },
          { header: 'Other ID No', value: (r) => r.otherIdNo },
          { header: 'Region', value: (r) => r.region },
          { header: 'Zone', value: (r) => r.zone },
          { header: 'Sub-city', value: (r) => r.subCity },
          { header: 'Woreda', value: (r) => r.woreda },
          { header: 'Kebele', value: (r) => r.kebele },
          { header: 'House No', value: (r) => r.houseNo },
          { header: 'Tel. No', value: (r) => r.phoneNo },
          { header: 'Personal Loan', value: (r) => r.personalLoan || '', money: true },
          { header: 'Working Capital Loan', value: (r) => r.workingCapitalLoan || '', money: true },
          { header: 'Buy Now Pay Later', value: (r) => r.buyNowPayLater || '', money: true },
          { header: 'Revolving Credit', value: (r) => r.revolvingCredit || '', money: true },
          { header: 'MSME Loans', value: (r) => r.msmeLoans || '', money: true },
          { header: 'Other', value: (r) => r.otherLoanType || '', money: true },
          { header: 'Application Amount', value: (r) => r.applicationAmount, money: true },
          { header: 'Purpose of Loan', value: (r) => r.purposeOfLoan },
          { header: 'Loan Account Ref No', value: (r) => r.loanAccountRefNo, width: 28 },
          { header: 'Approved/Disbursed Amount', value: (r) => r.approvedAmount, money: true },
          { header: 'Disbursement Date', value: (r) => r.disbursementDate },
          { header: 'Repayment Frequency', value: (r) => r.repaymentFrequency },
          { header: 'Duration (Days)', value: (r) => r.durationDays },
          { header: 'Outstanding Balance', value: (r) => r.outstandingBalance, money: true },
          { header: 'Settlement Date', value: (r) => r.settlementDate },
          { header: 'Loan Status/Classification', value: (r) => r.loanClassification },
          { header: 'Loan Cycle', value: (r) => r.loanCycle },
          { header: 'Interest Rate', value: (r) => r.interestRate },
          { header: 'Service Charge', value: (r) => r.serviceCharge },
          { header: 'Credit Score', value: (r) => r.creditScore },
        ],
        nationalBankRows,
      );

      // Direct (order) payments: super-app gateway and NIB USSD push.
      add<DirectPaymentRow>(
        'directPayments',
        [
          { header: 'Date', value: (r) => local(r.createdAt, true) },
          {
            header: 'Payment Status',
            value: (r) => directPaymentStatusCopy(r.status, r.method).label,
          },
          {
            header: 'Status Detail',
            value: (r) =>
              r.awaitingApproval ? 'Marked paid; waiting for approval.' : r.statusDesc || '',
            width: 32,
          },
          { header: 'Order', value: (r) => r.orderRef },
          {
            header: 'Channel',
            value: (r) => orderChannelLabel(r.channel),
          },
          { header: 'Order Status', value: (r) => r.orderStatus },
          { header: 'Customer', value: (r) => r.borrowerName, width: 28 },
          { header: 'Phone', value: (r) => r.borrowerPhone, width: 16 },
          { header: 'Merchant', value: (r) => r.merchantName, width: 24 },
          { header: 'Merchant Account', value: (r) => r.merchantAccount, width: 18 },
          { header: 'Amount', value: (r) => r.amount, money: true },
          { header: 'Method', value: (r) => directPaymentMethodLabel(r.method, r.walletType) },
          // A YagoutPay payment's reference is YagoutPay's (its session), not a bank FT.
          { header: 'Bank Ref (FT) / YagoutPay Ref', value: (r) => r.cbsReference },
          { header: 'Paid At', value: (r) => local(r.completedAt, true) },
          { header: 'Transaction ID', value: (r) => r.transactionId, width: 28 },
        ],
        directPaymentRows,
      );

      if (workbook.worksheets.length === 0) {
        return NextResponse.json(
          { error: 'No data to export for the selected filters.' },
          { status: 404 },
        );
      }

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const label = sheets.length === 1 ? SHEET_NAMES[sheets[0]!].replace(/\s+/g, '_') : 'Report';
      const filename = `LoanFlow_${label}_${timeframe}_${local(new Date())}.xlsx`;
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      });
    } catch (error) {
      console.error('Failed to export reports:', error);
      return NextResponse.json({ error: 'Could not generate the Excel file.' }, { status: 500 });
    }
  }

  return { GET };
}

export type ReportExportRoute = ReturnType<typeof reportExportRoute>;
