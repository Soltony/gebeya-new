import ExcelJS from 'exceljs';
import { describe, expect, test, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import type { HandlerRequest } from '#modules/gebeya-core/application/handler-response.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { reportExportRoute } from './export.route.js';

vi.mock('#modules/loans/domain/loan-calculator.js', () => ({
  calculateTotalRepayable: () => ({
    total: 1100,
    principal: 1000,
    interest: 0,
    serviceFee: 100,
    penalty: 0,
    tax: 0,
  }),
}));

type Row = Record<string, any>;

const admin = {
  id: 'u1',
  role: 'Super Admin',
  loanProviderId: null,
  permissions: { reports: { read: true } },
};

function routeWith(loans: Row[]) {
  const prisma = {
    loanProvider: {
      findMany: vi.fn(async () => [{ id: 'p1', name: 'NIb Bank', startingCapital: 1_000_000 }]),
    },
    loan: {
      count: vi.fn(async () => loans.length),
      findMany: vi.fn(async ({ skip }: Row) => (skip ? [] : loans)),
    },
    tax: { findMany: vi.fn(async () => []) },
    phoneAccount: {
      findMany: vi.fn(async () => [
        { phoneNumber: '251911223344', accountNumber: '1000123456', customerName: 'Abebe Kebede' },
      ]),
    },
    provisionedData: { findMany: vi.fn(async () => []) },
  };
  const deps = fakeScriptDeps({
    prisma: prisma as unknown as ScriptDeps['prisma'],
    getUserFromSession: async () => admin as never,
  });
  return { route: reportExportRoute(deps), prisma };
}

const request = (query: string) =>
  new Request(`http://gebeya.local/api/reports/export?${query}`) as unknown as HandlerRequest;

describe('report export', () => {
  test('one tab as a workbook, borrower named from the phone account', async () => {
    const { route, prisma } = routeWith([
      {
        id: 'cmloan0000000000000000001',
        borrowerId: '251911223344',
        loanAmount: 1000,
        repaidAmount: 0,
        repaymentStatus: 'Unpaid',
        disbursedDate: new Date('2026-10-28T22:30:00Z'),
        dueDate: new Date('2099-01-01T00:00:00Z'),
        product: { provider: { name: 'NIb Bank' } },
        payments: [],
      },
    ]);

    const res = await route.GET(
      request(
        'sheets=loans&timeframe=custom&tzOffset=180&status=current&sortBy=provider&sortDir=asc',
      ),
    );

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="LoanFlow_Provider_Loans_custom_\d{4}-\d{2}-\d{2}\.xlsx"/,
    );
    // The screen's status filter and sort reach the query.
    const findArgs = prisma.loan.findMany.mock.calls[0]![0] as Row;
    expect(JSON.stringify(findArgs.where)).toContain('"NOT"');
    expect(findArgs.orderBy[0]).toEqual({ product: { provider: { name: 'asc' } } });

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual(['Provider Loans']);
    const sheet = workbook.getWorksheet('Provider Loans')!;
    expect((sheet.getRow(1).values as unknown[]).slice(1, 8)).toEqual([
      'Provider',
      'Loan ID',
      'Borrower',
      'Phone',
      'Account',
      'Disbursed',
      'Due Date',
    ]);
    const row = sheet.getRow(2);
    expect(row.getCell(3).value).toBe('Abebe Kebede');
    expect(row.getCell(4).value).toBe('251911223344');
    expect(row.getCell(5).value).toBe('1000123456');
    // 22:30 UTC is the next morning in UTC+3.
    expect(row.getCell(6).value).toBe('2026-10-29');
    expect(row.getCell(8).value).toBe(1000);
    expect(row.getCell(8).numFmt).toBe('#,##0.00');
    expect(row.getCell(14).value).toBe('Current');
  });

  test('nothing to export is a 404 with a message', async () => {
    const { route } = routeWith([]);
    const res = await route.GET(request('sheets=loans'));
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No data to export for the selected filters.' });
  });

  test('refuses users without the reports permission', async () => {
    const deps = fakeScriptDeps({
      getUserFromSession: async () => ({ ...admin, permissions: {} }) as never,
    });
    const res = await reportExportRoute(deps).GET(request('sheets=loans'));
    expect(res.status).toBe(403);
  });
});
