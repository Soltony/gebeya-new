// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderApp } from '@/testing/render';
import type { EarningsJob } from '../../types';
import { ReferralPointsPage } from './referral-points-page';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

/** The earnings job on the server: ran 3 minutes ago unless told otherwise. */
const job = (overrides: Partial<EarningsJob> = {}): EarningsJob => ({
  state: 'ON',
  everyMinutes: 5,
  lastRunAt: new Date(Date.now() - 3 * 60_000).toISOString(),
  nextRunAt: new Date(Date.now() + 2 * 60_000).toISOString(),
  error: null,
  ...overrides,
});

/** Background jobs switched off on the server (JOBS_ENABLED=false). */
const OFF = job({ state: 'OFF', lastRunAt: null, nextRunAt: null });

/** `earningsJob` undefined: a backend from before the job's state was reported. */
function overview(unprocessed: number, earningsJob?: EarningsJob) {
  return {
    period: { from: null, to: null },
    affiliates: { ACTIVE: 1, INACTIVE: 0, SELF: 1, ADMIN: 0 },
    referredOrders: { ATTRIBUTED: 4, EARNED: 0, NOT_ELIGIBLE: 0, CANCELLED: 0 },
    points: {
      pendingPoints: 0,
      availablePoints: 0,
      takenBackPoints: 0,
      eligibleCents: 0,
      commissions: 0,
    },
    top: [],
    program: {
      open: true,
      ruleVersion: 1,
      description: ['10 points for every 100 ETB.'],
      pendingChange: false,
      earnedThisMonth: 0,
      earnedAllTime: 0,
      monthlyCapPoints: null,
      budget: null,
    },
    earnings: {
      unprocessed,
      unprocessedAfterMinutes: 15,
      more: false,
      ...(earningsJob ? { job: earningsJob } : {}),
    },
  };
}

/** A referred order not settled yet, waiting for `waitingFor`. */
function waiting(n: number, waitingFor: string, status = 'DELIVERED') {
  return {
    referralId: `ref-${n}`,
    orderId: `cmorder0000000${n}abcdef`,
    placedAt: '2026-11-18T13:12:00Z',
    codeUsed: '8PIDR25U',
    affiliate: { id: 'aff-1', code: '8PIDR25U', name: 'Gutema Abebe Gurie' },
    customerId: '251949385646',
    paymentType: 'DIRECT',
    ruleVersion: 1,
    status: 'ATTRIBUTED',
    statusReason: null,
    order: { status, paymentType: 'DIRECT', totalCents: 1_080_562 },
    commission: null,
    waitingFor,
  };
}

function api(unprocessed: number, earningsJob?: EarningsJob) {
  return mockApi({
    'GET /api/referrals/overview': overview(unprocessed, earningsJob),
    'GET /api/referrals/orders': {
      rows: [
        waiting(1, 'EARNINGS_RUN'),
        waiting(2, 'DELIVERY', 'ON_DELIVERY'),
        waiting(3, 'PAYMENT'),
        waiting(4, 'DISBURSEMENT_FAILED'),
      ],
      total: 4,
      ...(earningsJob ? { earningsJob } : {}),
    },
    'POST /api/referrals/earnings/run': {
      scanned: 4,
      earned: 1,
      notEligible: 0,
      cancelled: 0,
      released: 0,
      commissionsCancelled: 0,
      reversed: 0,
      errors: 0,
    },
  });
}

const calls = (stub: ReturnType<typeof api>, method: string, path: string) =>
  stub.calls.filter((c) => c.method === method && c.path === path).length;

const openReports = async () =>
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Reports' }));

describe('referred orders the earnings run has not settled', () => {
  it('warns on the Overview, says why, and processes them now', async () => {
    const stub = api(3, OFF);
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read', 'affiliates:update'] });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      '3 referred orders are delivered and paid but haven’t earned points',
    );
    expect(alert.textContent).toContain(
      'Background jobs are switched off on this server (JOBS_ENABLED=false)',
    );
    // The program card says it too, with or without waiting orders.
    expect(screen.getByText(/^Earnings job: off on this server/)).toBeTruthy();
    const loadsBefore = calls(stub, 'GET', '/api/referrals/overview');
    fireEvent.click(within(alert).getByRole('button', { name: 'Process now' }));

    await waitFor(() => expect(calls(stub, 'POST', '/api/referrals/earnings/run')).toBe(1));
    // Every figure is read again afterwards.
    await waitFor(() =>
      expect(calls(stub, 'GET', '/api/referrals/overview')).toBeGreaterThan(loadsBefore),
    );
  });

  it('warns staff who can only read, without the button (and older backends)', async () => {
    api(2);
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read'] });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('the earnings job is not running or is failing');
    expect(within(alert).queryByRole('button', { name: 'Process now' })).toBeNull();
  });

  it('says nothing while the earnings run keeps up, but when it last ran', async () => {
    api(0, job());
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read', 'affiliates:update'] });

    await screen.findByText('Accepting codes');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Earnings job: runs every 5 minutes/)).toBeTruthy();
    expect(screen.getByText('3 minutes ago')).toBeTruthy();
  });

  it('shows why the earnings job fails', async () => {
    api(1, job({ state: 'FAILED', error: 'Login failed for user gebeya' }));
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read', 'affiliates:update'] });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The earnings job fails on this server');
    expect(within(alert).getByText('Login failed for user gebeya')).toBeTruthy();
    expect(
      screen.getByText(/Earnings job: its last run failed; it tries again every 5 minutes/),
    ).toBeTruthy();
  });

  it('tells in Reports what each waiting order waits for', async () => {
    api(0, job());
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read', 'affiliates:update'] });
    await openReports();

    await screen.findByText('Ready: earns at the next earnings run (every 5 minutes)');
    expect(screen.getByText('Waiting for delivery')).toBeTruthy();
    expect(screen.getByText('Delivered: waiting for the payment to be confirmed')).toBeTruthy();
    expect(
      screen.getByText('Delivered, but the loan disbursement to the merchant failed'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Process now' })).toBeTruthy();
  });

  it('never promises the next earnings run in Reports where none comes', async () => {
    api(0, OFF);
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read', 'affiliates:update'] });
    await openReports();

    await screen.findByText(
      'Ready, but the earnings job isn’t working on this server: Process now gives its points',
    );
    expect(
      screen.queryByText('Ready: earns at the next earnings run (every 5 minutes)'),
    ).toBeNull();
    expect(screen.getByText(/^Earnings job: off on this server/)).toBeTruthy();
  });
});
