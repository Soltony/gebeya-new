// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/testing/render';
import { CheckoutHandoff, GO_ON_SCRIPT } from './checkout-handoff';

const PAGE = 'https://portal.yagoutpay.com/checkout/cs_1?t=secret&lang=en';

/** As the server sends it: the browser runs the script only when it reads it from there. */
beforeEach(() => {
  document.body.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CheckoutHandoff url={PAGE} amount={250} merchantName="Hello Beg" nonce="n0nce" />
    </NextIntlClientProvider>,
  );
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('CheckoutHandoff', () => {
  it('sends the browser on to YagoutPay by itself, and leaves no page to come back to', () => {
    const replace = vi.fn();
    new Function('document', 'location', GO_ON_SCRIPT)(document, { replace });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(PAGE);
  });

  it('carries that script with the nonce the CSP asks for, after the link it reads', () => {
    const scripts = document.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    const script = scripts[0]!;
    expect(script.nonce).toBe('n0nce');
    expect(script.innerHTML).toBe(GO_ON_SCRIPT);
    const link = screen.getByRole('link');
    expect(link.compareDocumentPosition(script)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says where the customer is going and how much, with a button to go on by hand', () => {
    expect(screen.getByText('Hello Beg')).toBeTruthy();
    expect(screen.getByText('250.00 ETB')).toBeTruthy();
    expect(screen.getByText(/Taking you to YagoutPay/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Continue to YagoutPay' });
    expect(link.getAttribute('href')).toBe(PAGE);
  });
});
