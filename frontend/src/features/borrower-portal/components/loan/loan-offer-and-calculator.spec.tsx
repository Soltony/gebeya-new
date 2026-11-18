// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/testing/render';
import type { LoanProduct } from '@/shared/gebeya/lib/types';
import { LoanOfferAndCalculator } from './loan-offer-and-calculator';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

/** A plan lending 10 ETB and up for 30 days: 2% service fee, 2% a day. */
const product = {
  id: 'p1',
  providerId: 'nib',
  name: 'Shop plan',
  description: '',
  icon: 'Landmark',
  minLoan: 10,
  maxLoan: 0,
  duration: 30,
  serviceFee: { type: 'percentage', value: 2 },
  serviceFeeEnabled: true,
  dailyFee: { type: 'percentage', value: 2, calculationBase: 'principal' },
  dailyFeeEnabled: true,
  penaltyRules: [],
  requiredDocuments: [],
  status: 'Active',
} satisfies LoanProduct;

/** What the loan plans step passes on: the plan's minimum and the borrower's limit (500 ETB). */
const eligibility = {
  isEligible: true,
  suggestedLoanAmountMin: 10,
  suggestedLoanAmountMax: 500,
  reason: 'You are eligible for a loan.',
};

function Checkout({
  amount,
  onAccept = vi.fn(),
  onChangePlan = vi.fn(),
}: Readonly<{
  amount: number;
  onAccept?: () => void;
  onChangePlan?: () => void;
}>) {
  // Loyalty points chosen above the plan lower what the loan finances.
  const [financed, setFinanced] = useState(amount);
  return (
    <>
      <button type="button" onClick={() => setFinanced(450)}>
        Use my points
      </button>
      <LoanOfferAndCalculator
        product={product}
        taxConfigs={[]}
        isLoading={false}
        eligibilityResult={eligibility}
        onAccept={onAccept}
        isBnplOrder
        bnplAmount={financed}
        onChangePlan={onChangePlan}
      />
    </>
  );
}

const acceptButton = () => screen.queryByRole('button', { name: 'Accept and place order' });

describe('confirming a pay-later order', () => {
  it('places an order the plan can lend', async () => {
    const onAccept = vi.fn();
    renderApp(<Checkout amount={80} onAccept={onAccept} />);
    const accept = await screen.findByRole('button', { name: 'Accept and place order' });
    expect((accept as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(accept);
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept.mock.calls[0]?.[0]).toMatchObject({ loanAmount: 80 });
  });

  it("says why an order below the plan's minimum can't be placed, and offers the plans", async () => {
    const onAccept = vi.fn();
    const onChangePlan = vi.fn();
    renderApp(<Checkout amount={8} onAccept={onAccept} onChangePlan={onChangePlan} />);
    await screen.findByText("This order (8.00 ETB) is less than this plan's minimum of 10.00 ETB.");
    // No button that greys out and does nothing.
    expect(acceptButton()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose another plan' }));
    expect(onChangePlan).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it("says why an order above the borrower's limit can't be placed", async () => {
    renderApp(<Checkout amount={800} />);
    await screen.findByText(
      'This order (800.00 ETB) is more than the 500.00 ETB you can borrow on this plan.',
    );
    expect(acceptButton()).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Choose another plan' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('can be placed once loyalty points bring the amount within the limit', async () => {
    const onAccept = vi.fn();
    renderApp(<Checkout amount={800} onAccept={onAccept} />);
    await screen.findByText(/is more than the 500\.00 ETB you can borrow/);
    fireEvent.click(screen.getByRole('button', { name: 'Use my points' }));
    const accept = await screen.findByRole('button', { name: 'Accept and place order' });
    expect(screen.queryByText(/you can borrow on this plan/)).toBeNull();
    fireEvent.click(accept);
    expect(onAccept.mock.calls[0]?.[0]).toMatchObject({ loanAmount: 450 });
  });

  it("says when the borrower can't borrow on the plan at all", async () => {
    renderApp(
      <LoanOfferAndCalculator
        product={product}
        taxConfigs={[]}
        isLoading={false}
        eligibilityResult={{ ...eligibility, suggestedLoanAmountMax: 0 }}
        onAccept={vi.fn()}
        isBnplOrder
        bnplAmount={80}
        onChangePlan={vi.fn()}
      />,
    );
    await screen.findByText("You can't borrow on this plan right now.");
    expect(acceptButton()).toBeNull();
  });
});

describe('taking a cash loan', () => {
  it('still checks the amount typed in', async () => {
    const onAccept = vi.fn();
    renderApp(
      <LoanOfferAndCalculator
        product={product}
        taxConfigs={[]}
        isLoading={false}
        eligibilityResult={eligibility}
        onAccept={onAccept}
      />,
    );
    const amount = await screen.findByLabelText('How much do you need?');
    fireEvent.change(amount, { target: { value: '600' } });
    await screen.findByText('Please enter an amount between 10.00 ETB and 500.00 ETB.');
    expect(
      (screen.getByRole('button', { name: 'Accept and get the loan' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.change(amount, { target: { value: '200' } });
    const accept = screen.getByRole('button', { name: 'Accept and get the loan' });
    expect((accept as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(accept);
    expect(onAccept.mock.calls[0]?.[0]).toMatchObject({ loanAmount: 200 });
  });
});
