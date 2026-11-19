// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NIB_PAYMENT_OPTION } from '@/shared/gebeya/lib/payment-summary';
import { mockApi, navigation, renderApp } from '@/testing/render';
import type { ItemDetail } from '../types';
import { BuyNowSheet, type BuyNowLine } from './buy-now-sheet';

vi.mock('next/navigation', async () => (await import('@/testing/render')).nextNavigationModule());

const ITEM: ItemDetail = {
  id: 'kettle',
  name: 'Kettle',
  description: null,
  price: 1000,
  currency: 'ETB',
  images: [],
  merchant: { id: 'm1', name: 'Hello Beg' },
  category: null,
  bestDiscount: null,
  optionGroups: [],
  requiresMerchantConfirmation: false,
  paymentMethods: [NIB_PAYMENT_OPTION],
  stock: null,
  inStock: true,
};

const CART = { items: [{ itemId: 'kettle', quantity: 1, optionSelections: [] }] };

const LINE: BuyNowLine = {
  request: CART,
  quantity: 1,
  maxQuantity: 5,
  options: [],
  total: 1000,
  regular: 1000,
  priced: true,
};

/** A 1,000 ETB kettle; 10 points take 1 ETB off; the customer has `available` points. */
function customerQuote(available: number) {
  return ({ body }: { body: unknown }) => {
    const asked = (body as { redeemPoints?: number }).redeemPoints ?? 0;
    const maxPoints = Math.min(available, 10_000);
    return {
      totalBeforePoints: 1000,
      pointsDiscount: asked / 10,
      totalAmount: 1000 - asked / 10,
      points: {
        enabled: true,
        available,
        minPoints: 100,
        maxPoints,
        maxDiscount: maxPoints / 10,
        rate: { points: 10, birr: 1 },
        rateText: '10 points = 1 ETB',
        applied: asked ? { points: asked, discount: asked / 10 } : null,
        error: null,
      },
    };
  };
}

let api: ReturnType<typeof mockApi>;

function stub(available: number) {
  api = mockApi({
    'GET /api/store/auth/session': { phone: '251911000002' },
    'GET /api/store/earn': {
      referral: { open: true, affiliate: null, registration: null, howItWorks: [] },
    },
    'POST /api/store/customer-quote': customerQuote(available),
    'POST /api/store/earn/validate-code': { code: 'ALI123', affiliateName: 'Ali M.' },
    'POST /api/store/orders': { id: 'o1', status: 'ON_DELIVERY', paymentType: 'DIRECT' },
  });
}

function renderSheet() {
  return renderApp(<BuyNowSheet item={ITEM} line={LINE} open onOpenChange={() => undefined} />);
}

/** What POST /api/store/orders was sent. */
const placed = () =>
  api.calls.filter((c) => c.method === 'POST' && c.path === '/api/store/orders').map((c) => c.body);

beforeEach(() => {
  navigation.push.mockClear();
});

describe('Buy now with loyalty points and a referral code', () => {
  it('places the order with the code and the points, and pays what is left now', async () => {
    stub(5000);
    renderSheet();

    fireEvent.click(await screen.findByRole('switch'));
    await screen.findByText('5,000 points take 500.00 ETB off.');
    fireEvent.click(screen.getByText('Have a referral code?'));
    fireEvent.change(screen.getByLabelText('Referral code'), { target: { value: 'ali123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByText('Ali M.', { exact: false });

    // The points come off what is paid now: 1,000 − 500.
    expect(screen.getByText('To pay')).toBeTruthy();
    const pay = await screen.findByRole('button', { name: /^Pay 500(\.00)? ETB$/ });
    await waitFor(() => expect((pay as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(pay);

    await waitFor(() => expect(placed()).toHaveLength(1));
    expect(placed()[0]).toEqual({
      ...CART,
      referralCode: 'ALI123',
      redeemPoints: 5000,
      requestId: expect.any(String),
      payNow: true,
    });
    // The payment then starts for what is left.
    await waitFor(() =>
      expect(api.calls.some((c) => c.path === '/api/store/orders/o1/pay')).toBe(true),
    );
  });

  it('places an order paid entirely with points without paying, and opens it', async () => {
    stub(20_000);
    renderSheet();

    fireEvent.click(await screen.findByRole('switch'));
    await screen.findByText('10,000 points take 1,000.00 ETB off.');
    const place = await screen.findByRole('button', { name: 'Place order · paid with points' });
    // Nothing to pay now or on delivery: the delivery is confirmed with a code.
    expect(screen.getByText(/confirm the delivery with the code we text you/)).toBeTruthy();
    expect(screen.queryByText('How do you want to pay?')).toBeNull();
    await waitFor(() => expect((place as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(place);

    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/store/orders/o1'));
    expect(placed()).toEqual([{ ...CART, redeemPoints: 10_000, requestId: expect.any(String) }]);
    expect(api.calls.some((c) => c.path.endsWith('/pay'))).toBe(false);
  });

  it('places the order exactly as before without points or a code', async () => {
    stub(5000);
    renderSheet();

    await screen.findByText('Use my points');
    fireEvent.click(await screen.findByRole('button', { name: /^Pay 1,000(\.00)? ETB$/ }));

    await waitFor(() => expect(placed()).toHaveLength(1));
    expect(placed()[0]).toEqual({ ...CART, payNow: true });
  });
});
