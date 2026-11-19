// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/testing/render';
import type { LoanProduct } from '@/shared/gebeya/lib/types';
import { ProductCard } from './product-card';

/** A plan lending 10 ETB and up; this borrower may borrow up to 500 ETB on it. */
const product = {
  id: 'p1',
  providerId: 'nib',
  name: 'Shop plan',
  description: '',
  icon: 'Landmark',
  minLoan: 10,
  maxLoan: 5000,
  duration: 30,
  serviceFee: { type: 'percentage', value: 2 },
  dailyFee: { type: 'percentage', value: 2 },
  penaltyRules: [],
  requiredDocuments: [],
  status: 'Active',
  availableLimit: 500,
} satisfies LoanProduct;

function renderCard(orderAmount?: number, providerCanFund?: boolean) {
  renderApp(
    <ProductCard
      product={product}
      taxConfigs={[]}
      onApply={vi.fn()}
      onRepay={vi.fn()}
      IconDisplayComponent={() => null}
      isEligible
      eligibilityReason=""
      availableToBorrow={500}
      asOfDate={new Date('2026-11-18T09:00:00Z')}
      actionLabel={orderAmount === undefined ? undefined : 'Choose'}
      orderAmount={orderAmount}
      providerCanFund={providerCanFund}
    />,
  );
}

const BELOW_MIN = "This order is less than this plan's minimum of 10.00 ETB.";
const ABOVE_LIMIT = 'This order is more than you can borrow on this plan.';
const PROVIDER_CANT_FUND =
  "This plan can't finance your order right now. Please choose another lender or pay directly.";

describe('a loan plan offered for a purchase', () => {
  it('can be chosen for an order it can lend', () => {
    renderCard(80);
    expect((screen.getByRole('button', { name: 'Choose' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByText(BELOW_MIN)).toBeNull();
    expect(screen.queryByText(ABOVE_LIMIT)).toBeNull();
  });

  it("can't be chosen for an order below its minimum, and says why", () => {
    renderCard(8);
    expect(screen.getByText(BELOW_MIN)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Choose' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("says when an order is above the borrower's limit (points may still bring it within)", () => {
    renderCard(800);
    expect(screen.getByText(ABOVE_LIMIT)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Choose' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("can't be chosen when its provider has too little money for the order, and says why", () => {
    renderCard(80, false);
    expect(screen.getByText(PROVIDER_CANT_FUND)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Choose' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('is unchanged on the loans dashboard', () => {
    renderCard();
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByText(BELOW_MIN)).toBeNull();
    expect(screen.queryByText(ABOVE_LIMIT)).toBeNull();
  });
});
