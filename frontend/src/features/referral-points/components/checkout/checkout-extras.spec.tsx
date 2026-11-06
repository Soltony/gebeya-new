// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure, mockApi, renderApp } from '@/testing/render';
import { CheckoutExtras, useCheckoutExtras } from './checkout-extras';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

const LIMITS = {
  enabled: true,
  available: 8000,
  minPoints: 100,
  maxPoints: 8000,
  maxDiscount: 800,
  rate: { points: 10, birr: 1 },
  rateText: '10 points = 1 ETB',
};

/** A 2,000 ETB basket; 10 points take 1 ETB off. */
function quote({ body }: { body: unknown }) {
  const asked = (body as { redeemPoints?: number }).redeemPoints ?? 0;
  return {
    subtotal: 2000,
    discountAmount: 0,
    totalBeforePoints: 2000,
    pointsDiscount: asked / 10,
    totalAmount: 2000 - asked / 10,
    points: {
      ...LIMITS,
      applied: asked ? { points: asked, discount: asked / 10 } : null,
      error: null,
    },
  };
}

function Harness() {
  const extras = useCheckoutExtras({
    items: [{ itemId: 'i1', quantity: 1, optionSelections: [] }],
    paymentType: 'DIRECT',
  });
  const fields = extras.orderFields();
  return (
    <div>
      <CheckoutExtras extras={extras} paymentType="DIRECT" />
      <output data-testid="fields">
        {JSON.stringify({ ...fields, requestId: 'requestId' in fields ? 'set' : undefined })}
      </output>
      <output data-testid="total">{String(extras.total)}</output>
      <output data-testid="ready">{String(extras.ready)}</output>
    </div>
  );
}

let api: ReturnType<typeof mockApi>;

beforeEach(() => {
  api = mockApi({
    'POST /api/bnpl/quote': quote,
    'GET /api/earn/referral': { open: true, affiliate: null, registration: null, howItWorks: [] },
    'POST /api/earn/validate-code': ({ body }: { body: unknown }) =>
      (body as { code: string }).code === 'ALI123'
        ? { code: 'ALI123', affiliateName: 'Ali M.' }
        : new ApiFailure(409, 'CONFLICT', 'This code is not valid. Please check it and try again.'),
  });
});

const fields = () =>
  JSON.parse(screen.getByTestId('fields').textContent ?? '{}') as Record<string, unknown>;

describe('the referral code and points at checkout', () => {
  it('sends no points and no code until the customer chooses them', async () => {
    renderApp(<Harness />);
    await screen.findByText('Use my points');
    expect(fields()).toEqual({});
    expect(screen.getByTestId('total').textContent).toBe('2000');
  });

  it('sends the points only once the server priced exactly those points', async () => {
    renderApp(<Harness />);
    fireEvent.click(await screen.findByRole('switch'));
    // The most this order takes, priced by the server.
    await screen.findByText('8,000 points take 800.00 ETB off.');
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(fields()).toEqual({ redeemPoints: 8000, requestId: 'set' });
    expect(screen.getByTestId('total').textContent).toBe('1200');
    const priced = api.calls.filter((c) => c.path === '/api/bnpl/quote').map((c) => c.body);
    expect(priced).toContainEqual(
      expect.objectContaining({ paymentType: 'DIRECT', redeemPoints: 8000 }),
    );
  });

  it('checks a referral code first and sends it with the order', async () => {
    renderApp(<Harness />);
    fireEvent.click(await screen.findByText('Have a referral code?'));
    const input = screen.getByLabelText('Referral code');
    fireEvent.change(input, { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByText('This code is not valid. Please check it and try again.');
    expect(fields()).toEqual({});

    fireEvent.change(input, { target: { value: 'ali123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByText('Ali M.', { exact: false });
    expect(fields()).toEqual({ referralCode: 'ALI123' });
  });
});
