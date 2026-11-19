// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderApp, setLocation } from '@/testing/render';
import { StoreShell } from './store-shell';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

const POINTS = {
  pendingPoints: 0,
  availablePoints: 0,
  reservedPoints: 0,
  totalEarned: 0,
  totalRedeemed: 0,
  totalReversed: 0,
  availableValueCents: 0,
  pendingValueCents: 0,
  rateText: '10 points = 1 ETB',
  redemptionEnabled: true,
  minRedemptionPoints: 100,
  history: { rows: [], total: 0 },
};

let api: ReturnType<typeof mockApi>;

function stub({
  open = false,
  redemptionEnabled = false,
  phone = null as string | null,
  availablePoints = 0,
}) {
  api = mockApi({
    'GET /api/store/auth/session': { phone },
    'GET /api/store/earn/program': { open, redemptionEnabled },
    'GET /api/store/earn/points': { ...POINTS, availablePoints, redemptionEnabled },
    'GET /api/store/orders': [],
  });
}

const renderShell = () =>
  renderApp(
    <StoreShell telegramUrl={null} privacyUrl={null}>
      <p>Shop content</p>
    </StoreShell>,
  );

/** The links to Points & referrals (header and tab bar say "Earn"; the footer names it). */
const earnLinks = () =>
  screen.queryAllByRole('link').filter((a) => a.getAttribute('href') === '/store/earn');

beforeEach(() => {
  setLocation('/store');
});

describe('the web shop’s way to Points & referrals', () => {
  it('shows nothing until the program is switched on', async () => {
    stub({ open: false });
    renderShell();

    await screen.findByText('Shop content');
    await waitFor(() =>
      expect(api.calls.some((c) => c.path === '/api/store/earn/program')).toBe(true),
    );
    expect(earnLinks()).toEqual([]);
  });

  it('shows Earn in the header, the tab bar and the footer once codes are accepted', async () => {
    stub({ open: true });
    renderShell();

    await waitFor(() => expect(earnLinks()).toHaveLength(3));
    expect(screen.getAllByText('Earn')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Points & referrals' })).toBeTruthy();
    // Signed out: no points are read.
    expect(api.calls.some((c) => c.path === '/api/store/earn/points')).toBe(false);
  });

  it('marks points the signed-in shopper can spend at checkout', async () => {
    stub({ open: true, redemptionEnabled: true, phone: '251911000001', availablePoints: 1200 });
    renderShell();

    await waitFor(() => expect(screen.getAllByText('Points to spend')).toHaveLength(2));
  });

  it('keeps Earn for a shopper who still has points after the program closed', async () => {
    stub({ open: false, phone: '251911000001', availablePoints: 50 });
    renderShell();

    await waitFor(() => expect(earnLinks()).toHaveLength(3));
    // Points can't be spent while redemption is off: no dot.
    expect(screen.queryByText('Points to spend')).toBeNull();
  });
});
