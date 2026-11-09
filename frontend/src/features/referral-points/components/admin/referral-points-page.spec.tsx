// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderApp } from '@/testing/render';
import { ReferralPointsPage } from './referral-points-page';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

const RULES = {
  enabled: true,
  paymentTypes: { direct: true, bnpl: true },
  reward: { type: 'FIXED', points: 100 },
  minPointsPerOrder: null,
  maxPointsPerOrder: null,
  minEligibleAmount: 1,
  holdDays: 7,
  monthlyCapPoints: null,
  budgetPoints: 100_000,
  maxReferredOrdersPerAffiliatePerDay: null,
  selfRegistration: { enabled: true, minRepaidLoans: 0, blockIfOverdue: true },
};

const POINTS_OVERVIEW = {
  totals: {
    wallets: 3,
    pendingPoints: 150,
    availablePoints: 5000,
    reservedPoints: 0,
    totalEarned: 5150,
    totalRedeemed: 0,
    totalReversed: 0,
    totalAdjusted: 0,
  },
  liability: { availableCents: 50_000, pendingCents: 1500, reservedCents: 0 },
  config: {
    version: 1,
    settings: {
      ratePoints: 10,
      rateBirrCents: 100,
      redemptionEnabled: true,
      minRedemptionPoints: 100,
      maxRedemptionPercent: 100,
    },
    description: ['10 points = 1 ETB.', 'Customers can use points as a discount at checkout.'],
    approvedAt: '2026-11-01T09:00:00Z',
    pendingChange: false,
  },
};

function api() {
  return mockApi({
    'GET /api/referrals/overview': {
      period: { from: null, to: null },
      affiliates: { ACTIVE: 2, INACTIVE: 1, SELF: 2, ADMIN: 1 },
      referredOrders: { ATTRIBUTED: 1, EARNED: 3, NOT_ELIGIBLE: 1, CANCELLED: 0 },
      points: {
        pendingPoints: 150,
        availablePoints: 300,
        takenBackPoints: 0,
        eligibleCents: 450_000,
        commissions: 3,
      },
      top: [
        {
          affiliateId: 'aff-1',
          code: 'ALI123',
          name: 'Ali Mohammed',
          status: 'ACTIVE',
          points: 300,
          commissions: 2,
        },
      ],
      program: {
        open: true,
        ruleVersion: 1,
        description: ['100 points per order.'],
        pendingChange: false,
        earnedThisMonth: 450,
        earnedAllTime: 450,
        monthlyCapPoints: null,
        budget: { points: 100_000, used: 450, left: 99_550 },
      },
    },
    'GET /api/points/overview': POINTS_OVERVIEW,
    'GET /api/points/config/history': [],
    'GET /api/points/wallets': { rows: [], total: 0 },
    'GET /api/referrals/rules': {
      version: 1,
      rules: RULES,
      description: [
        'Codes are accepted on direct payment and Buy Now Pay Later orders.',
        '100 points per order.',
      ],
      approvedAt: '2026-11-01T09:00:00Z',
      pendingChange: true,
      history: [
        {
          version: 1,
          createdById: 'maker',
          approvedById: 'checker',
          createdAt: '2026-11-01T09:00:00Z',
        },
      ],
    },
  });
}

describe('Referrals & points (staff)', () => {
  it('shows the program at a glance, with the points customers hold', async () => {
    api();
    renderApp(<ReferralPointsPage />, { permissions: ['affiliates:read', 'points:read'] });
    await screen.findByText('Accepting codes');
    expect(screen.getByText('Ali Mohammed')).toBeTruthy();
    expect(screen.getByText(/99,550 points left/)).toBeTruthy();
    expect(await screen.findByText('Points accepted at checkout')).toBeTruthy();
  });

  it('shows the rules in force and holds changes while one waits for approval', async () => {
    api();
    renderApp(<ReferralPointsPage />, {
      permissions: ['affiliates:read', 'affiliates:update'],
    });
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Earning rules' }));
    await screen.findByText('Earning rules, version 1');
    expect(screen.getByText('A change awaiting approval')).toBeTruthy();
    const change = screen.getByRole('button', { name: /Change rules/ });
    expect((change as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows only Points & rewards to staff with the points flag alone', async () => {
    api();
    renderApp(<ReferralPointsPage />, { permissions: ['points:read'] });
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Points & rewards']);
    await screen.findByText('10 points = 1 ETB');
    // Reading only: no adjustments or settings changes without points:update.
    expect(screen.queryByRole('button', { name: /Adjust points/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Change settings/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Run reconciliation/ })).toBeTruthy();
  });
});
