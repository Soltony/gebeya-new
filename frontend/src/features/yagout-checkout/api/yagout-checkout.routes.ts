import { headers as requestHeaders } from 'next/headers';
import { NextResponse } from 'next/server';
import { selfAuthenticated } from '@/features/gebeya-core/api/relay';
import { backend } from '@/infrastructure/api/backend';
import { logger } from '@/infrastructure/logging/logger';
import { isApiClientError } from '@/shared/errors/api-client-error';
import { checkoutResultPath, isYagoutUrl } from '@/shared/gebeya/lib/yagout-checkout';
import type { YagoutCheckoutView } from '../types';

/**
 * The public addresses of a YagoutPay checkout: our link that takes the customer
 * to its page, the address it sends them back to, and its webhook. They have no
 * session (a Telegram customer pays in an external browser) and no CSRF token,
 * and nothing they are told is believed: the backend asks YagoutPay how a
 * payment stands.
 *
 * A person is waiting at the first two, so those always end in a page, never an
 * error.
 */

type AttemptParams = { params: Promise<{ ref: string }> };

/** The reference our backend gives an attempt. */
const REFERENCE = /^[A-Za-z0-9]{1,70}$/;

/** The backend may be waiting for YagoutPay's answer; asking it twice would not help. */
const PATIENT = { timeoutMs: 30_000, retries: 0 };

/** An event is a small JSON object; the backend takes no more than this either. */
const WEBHOOK_MAX_LENGTH = 64 * 1024;

/** 303, so the browser follows with a GET. Not kept: where it leads changes with the payment. */
function seeOther(location: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: { location, 'cache-control': 'no-store' },
  });
}

async function correlationId(): Promise<string | undefined> {
  return (await requestHeaders()).get('x-correlation-id') ?? undefined;
}

/** One payment attempt for the public pages; null when there is none (or no answer). */
export async function loadYagoutCheckout(ref: unknown): Promise<YagoutCheckoutView | null> {
  if (typeof ref !== 'string' || !REFERENCE.test(ref)) return null;
  try {
    const { data } = await backend().get<YagoutCheckoutView>(`/yagout-checkout/${ref}`, PATIENT);
    return data;
  } catch (error) {
    logger.warn({ err: String(error) }, 'YagoutPay checkout could not be loaded');
    return null;
  }
}

/**
 * /pay/yagout/[ref]: takes the customer to YagoutPay's page. The web shop links
 * here, and the Telegram Mini App opens it in an external browser. Once there is
 * nothing to pay (any more), it goes to the page that says how the payment stands.
 */
export const yagoutHandoff = selfAuthenticated(async (_req: Request, context: AttemptParams) => {
  const { ref } = await context.params;
  const view = await loadYagoutCheckout(ref);
  if (view?.checkoutUrl && isYagoutUrl(view.checkoutUrl)) return seeOther(view.checkoutUrl);
  return seeOther(view?.orderPath ?? checkoutResultPath(view ? ref : undefined));
});

/** /api/payments/yagout/return/[ref]: where YagoutPay sends the customer when it is done. */
export const yagoutReturn = selfAuthenticated(async (_req: Request, context: AttemptParams) => {
  const { ref } = await context.params;
  try {
    const { data } = await backend().post<{ path: string }>(
      '/yagout-checkout/return',
      { ref },
      PATIENT,
    );
    return seeOther(/^\/[^/\\]/.test(data.path) ? data.path : checkoutResultPath());
  } catch (error) {
    // Nothing is lost: the backend goes on asking YagoutPay about the payment.
    logger.error(
      { correlationId: await correlationId(), err: String(error) },
      'YagoutPay return could not be handled',
    );
    return seeOther(checkoutResultPath());
  }
});

/**
 * /api/payments/yagout/webhook: YagoutPay's servers say that a payment changed.
 * The signature covers the body exactly as it came, so the backend gets the text
 * and not the JSON in it. Any answer but a 2xx makes YagoutPay send it again.
 */
export const yagoutWebhook = selfAuthenticated(async (req: Request) => {
  const announced = Number(req.headers.get('content-length'));
  const rawBody = announced > WEBHOOK_MAX_LENGTH ? null : await req.text();
  if (rawBody === null || rawBody.length > WEBHOOK_MAX_LENGTH)
    return NextResponse.json({ error: 'Too long' }, { status: 413 });
  try {
    await backend().post(
      '/yagout-checkout/webhook',
      { rawBody, signature: req.headers.get('x-yagoutpay-signature') ?? '' },
      PATIENT,
    );
    return NextResponse.json({ received: true });
  } catch (error) {
    logger.warn(
      { correlationId: await correlationId(), err: String(error) },
      'YagoutPay webhook was not taken',
    );
    return isApiClientError(error) && error.status === 401
      ? NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      : NextResponse.json({ error: 'Not handled yet' }, { status: 503 });
  }
});
