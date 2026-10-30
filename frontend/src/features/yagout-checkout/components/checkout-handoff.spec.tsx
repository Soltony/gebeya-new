// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/testing/render';
import { CheckoutHandoff } from './checkout-handoff';

const form = {
  postUrl:
    'https://checkout.yagoutpay.com/ms-transaction-core-1-0/paymentRedirection/checksumGatewayPage',
  fields: { me_id: '202507070002', merchant_request: 'ENCRYPTED+/=', hash: 'HASH' },
};

const submit = vi.fn();

function renderHandoff() {
  renderApp(<CheckoutHandoff form={form} amount="250.00 ETB" merchantName="Hello Beg" />);
  return document.querySelector('form')!;
}

beforeEach(() => {
  vi.useFakeTimers();
  submit.mockClear();
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(submit);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('CheckoutHandoff', () => {
  it('posts the form to YagoutPay as the document requires', () => {
    const element = renderHandoff();

    expect(element.getAttribute('method')).toBe('POST');
    expect(element.getAttribute('action')).toBe(form.postUrl);
    expect(element.getAttribute('enctype')).toBe('application/x-www-form-urlencoded');
    const posted = Object.fromEntries(new FormData(element).entries());
    expect(posted).toEqual(form.fields);
  });

  it('submits on its own, once', () => {
    renderHandoff();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('says where the customer is going and how much', () => {
    renderHandoff();
    expect(screen.getByText('Hello Beg')).toBeTruthy();
    expect(screen.getByText('250.00 ETB')).toBeTruthy();
    expect(screen.getByText(/Taking you to YagoutPay/)).toBeTruthy();
  });

  it('leaves a button to go on by hand, and says so if nothing happened', () => {
    renderHandoff();
    expect(screen.getByRole('button', { name: 'Continue to YagoutPay' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByText(/Use the button below/)).toBeTruthy();
    expect(screen.queryByText(/Taking you to YagoutPay/)).toBeNull();
  });
});
