// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { saveAs } from 'file-saver';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, type AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';
import type { LoanProvider } from '@/shared/gebeya/lib/types';
import { mockApi, openMenu, renderApp, setLocation } from '@/testing/render';
import type { LoanReportRow, ProviderSummary } from '../types';
import { ReportsClient } from './reports-client';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());
vi.mock('file-saver', () => ({ saveAs: vi.fn() }));

const providers = [
  { id: 'p1', name: 'NIb Bank', startingCapital: 1_000_000 },
  { id: 'p2', name: 'Other Bank', startingCapital: 500_000 },
] as LoanProvider[];

const admin = {
  id: 'u1',
  role: 'Super Admin',
  loanProviderId: null,
  permissions: { reports: { read: true } },
} as unknown as AuthenticatedUser;

const loan = (overrides: Partial<LoanReportRow> = {}): LoanReportRow => ({
  provider: 'NIb Bank',
  loanId: 'cmloan00000000000591tmhls',
  borrowerId: '251911223344',
  borrowerName: 'Abebe Kebede',
  borrowerPhone: '251911223344',
  borrowerAccount: '1000123456',
  disbursedDate: '2026-10-20T08:00:00.000Z',
  dueDate: '2026-11-20T08:00:00.000Z',
  principalDisbursed: 28_600,
  principalOutstanding: 28_600,
  interestOutstanding: 0,
  serviceFeeOutstanding: 2_860,
  penaltyOutstanding: 0,
  totalOutstanding: 31_460,
  status: 'Current',
  daysInArrears: 0,
  ...overrides,
});

const buckets = { Pass: 1, 'Special Mention': 0, Substandard: 1, Doubtful: 0, Loss: 0 };
const summary = (providerId: string): ProviderSummary => ({
  providerId,
  portfolioSummary: { disbursed: 50_000, disbursedCount: 2, outstanding: 40_000, openCount: 2 },
  receivables: {
    principal: 40_000,
    interest: 100,
    serviceFee: 2_000,
    penalty: 0,
    tax: 0,
    total: 42_100,
  },
  collectionsReport: { principal: 900, interest: 50, servicefee: 50, penalty: 0, total: 1_000 },
  fundUtilization: 5,
  agingReport: {
    buckets,
    bucketAmounts: { Pass: 300, 'Special Mention': 0, Substandard: 700, Doubtful: 0, Loss: 0 },
    totalOverdue: 2,
    totalOverdueAmount: 1_000,
    borrowerCount: 2,
  },
});

const pageOf = <T,>(data: T[]) => ({
  data,
  total: data.length,
  page: 1,
  pageSize: 50,
  totalPages: 1,
});

function routes(overrides: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/reports/loans': pageOf([
      loan(),
      loan({
        loanId: 'cmloan00000000000kuhr9g4e',
        borrowerName: '',
        borrowerPhone: '251922000111',
        borrowerAccount: '',
        principalDisbursed: 19_492.5,
        totalOutstanding: 21_441.75,
      }),
    ]),
    'GET /api/reports/provider-summary': ({ url }: { url: URL }) =>
      summary(url.searchParams.get('providerId')!),
    'GET /api/reports/collections': {
      ...pageOf([]),
      totals: { principal: 0, interest: 0, serviceFee: 0, penalty: 0, tax: 0, total: 0 },
    },
    'GET /api/reports/transactions': pageOf([]),
    ...overrides,
  });
}

const callsTo = (api: ReturnType<typeof mockApi>, path: string) =>
  api.calls.filter((c) => c.path === path);

function renderReports(user: AuthenticatedUser = admin) {
  return renderApp(
    <AuthProvider initialUser={user}>
      <ReportsClient providers={providers} />
    </AuthProvider>,
  );
}

beforeEach(() => {
  setLocation('/admin/reports');
  vi.mocked(saveAs).mockClear();
});

describe('ReportsClient', () => {
  it('loads the open tab once, with each borrower named and the page totalled', async () => {
    const api = routes();
    renderReports();

    expect(await screen.findByText('Abebe Kebede')).toBeTruthy();
    expect(screen.getByText('251911223344 · 1000123456')).toBeTruthy();
    // No name on file: nothing is made up, the phone still shows.
    expect(screen.getByText('Name not on file')).toBeTruthy();
    expect(screen.getByText('251922000111')).toBeTruthy();
    expect(screen.getByText('48,092.50')).toBeTruthy(); // principal disbursed, both rows

    const loans = callsTo(api, '/api/reports/loans');
    expect(loans).toHaveLength(1);
    expect(Object.fromEntries(loans[0]!.query)).toMatchObject({
      providerId: 'all',
      timeframe: 'overall',
      page: '1',
      pageSize: '50',
    });
    // Only the open tab is loaded; the summary once per provider.
    expect(callsTo(api, '/api/reports/transactions')).toHaveLength(0);
    expect(callsTo(api, '/api/reports/collections')).toHaveLength(0);
    await waitFor(() =>
      expect(
        callsTo(api, '/api/reports/provider-summary').map((c) => c.query.get('providerId')),
      ).toEqual(['p1', 'p2']),
    );
    expect(await screen.findByText('84,200.00')).toBeTruthy(); // outstanding, both providers
  });

  it('sorts and filters on the server, and keeps the view in the URL', async () => {
    const api = routes();
    renderReports();
    await screen.findByText('Abebe Kebede');

    fireEvent.click(screen.getByRole('button', { name: 'Principal Disbursed' }));
    await waitFor(() =>
      expect(callsTo(api, '/api/reports/loans').at(-1)!.query.get('sortBy')).toBe(
        'principalDisbursed',
      ),
    );
    expect(callsTo(api, '/api/reports/loans').at(-1)!.query.get('sortDir')).toBe('desc');

    fireEvent.click(screen.getByRole('button', { name: 'Overdue' }));
    await waitFor(() =>
      expect(callsTo(api, '/api/reports/loans').at(-1)!.query.get('status')).toBe('overdue'),
    );
    expect(window.location.search).toBe('?status=overdue&sort=principalDisbursed%3Adesc');
  });

  it('loads another tab only when it is opened, without the search it ignores', async () => {
    const api = routes();
    renderReports();
    await screen.findByText('Abebe Kebede');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Collections' }));
    expect(await screen.findByText('No collections in this period.')).toBeTruthy();
    expect(callsTo(api, '/api/reports/collections')).toHaveLength(1);
    expect(callsTo(api, '/api/reports/transactions')).toHaveLength(0);
    expect((screen.getByLabelText('Search reports') as HTMLInputElement).disabled).toBe(true);
    expect(window.location.search).toBe('?tab=collections');
  });

  it('searches after the typing stops', async () => {
    const api = routes();
    renderReports();
    await screen.findByText('Abebe Kebede');

    fireEvent.change(screen.getByLabelText('Search reports'), { target: { value: '0911' } });
    await waitFor(() =>
      expect(callsTo(api, '/api/reports/loans').at(-1)!.query.get('search')).toBe('0911'),
    );
    expect(callsTo(api, '/api/reports/loans')).toHaveLength(2);
  });

  it('opens a shared link on the same view', async () => {
    setLocation(
      '/admin/reports',
      'tab=disbursements&timeframe=custom&from=2026-10-01&to=2026-10-15&provider=p1',
    );
    const api = routes();
    renderReports();

    await waitFor(() => expect(callsTo(api, '/api/reports/transactions')).toHaveLength(1));
    expect(Object.fromEntries(callsTo(api, '/api/reports/transactions')[0]!.query)).toMatchObject({
      type: 'disbursement',
      providerId: 'p1',
      timeframe: 'custom',
      from: new Date(2026, 9, 1).toISOString(),
    });
    expect(screen.getByText('Oct 01, 2026 – Oct 15, 2026')).toBeTruthy();
    await waitFor(() =>
      expect(
        callsTo(api, '/api/reports/provider-summary').map((c) => c.query.get('providerId')),
      ).toEqual(['p1']),
    );
  });

  it('exports the open tab as a workbook built on the server', async () => {
    const api = routes();
    const fetchJson = api.fetch;
    // The workbook comes back as a file, not an envelope.
    const fetchWithFile = vi.fn(async (input: string | URL, init?: RequestInit) =>
      String(input).startsWith('/api/reports/export')
        ? new Response('xlsx', {
            headers: {
              'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'content-disposition':
                'attachment; filename="LoanFlow_Provider_Loans_overall_2026-10-29.xlsx"',
            },
          })
        : fetchJson(input, init),
    );
    vi.stubGlobal('fetch', fetchWithFile);
    renderReports();
    await screen.findByText('Abebe Kebede');

    const menu = await openMenu(screen.getByRole('button', { name: /Excel/ }));
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Export this tab/ }));

    await waitFor(() => expect(saveAs).toHaveBeenCalled());
    expect(vi.mocked(saveAs).mock.calls[0]![1]).toBe(
      'LoanFlow_Provider_Loans_overall_2026-10-29.xlsx',
    );
    const exportCall = fetchWithFile.mock.calls.find(([input]) =>
      String(input).startsWith('/api/reports/export'),
    )!;
    const query = new URL(String(exportCall[0]), 'http://localhost').searchParams;
    expect(query.get('sheets')).toBe('loans');
    expect(query.get('providerId')).toBe('all');
  });

  it("shows a provider's own user only that provider", async () => {
    const api = routes();
    renderReports({ ...admin, role: 'Loan Provider', loanProviderId: 'p2' } as AuthenticatedUser);
    await screen.findByText('Abebe Kebede');

    expect(screen.queryByRole('combobox', { name: 'Provider' })).toBeNull();
    expect(callsTo(api, '/api/reports/loans')[0]!.query.get('providerId')).toBe('p2');
    await waitFor(() =>
      expect(
        callsTo(api, '/api/reports/provider-summary').map((c) => c.query.get('providerId')),
      ).toEqual(['p2']),
    );
  });
});
