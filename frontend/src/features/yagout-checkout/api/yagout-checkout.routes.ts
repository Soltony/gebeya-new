import { headers as requestHeaders } from 'next/headers';
import { NextResponse } from 'next/server';
import { selfAuthenticated } from '@/features/gebeya-core/api/relay';
import { backend } from '@/infrastructure/api/backend';
import { logger } from '@/infrastructure/logging/logger';
import type { YagoutCheckoutView } from '../types';

/**
 * Where YagoutPay's page returns the customer (the success_url and failure_url
 * of the request). It is a form POST by the customer's own browser, not a
 * webhook, which shapes everything here:
 *  - it carries no cookies we rely on, and no CSRF token: anyone can post here,
 *    and the backend believes a post only if it decrypts with our key;
 *  - the person is waiting, so every path ends in a page, never an error;
 *  - which URL was called is a hint; the decrypted result decides.
 */

const RESULT_PATH = '/pay/yagout/result';

/** The fields YagoutPay posts (document page 12); anything else is not relayed. */
const RETURN_FIELDS = [
  'txn_response',
  'me_id',
  'pg_details',
  'txn_details',
  'other_details',
  'fraud_details',
] as const;

/** Relative, so it holds behind a proxy; 303, so the browser follows with a GET. */
function seeOther(path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { location: path } });
}

async function returnFields(req: Request): Promise<Record<string, string>> {
  const form = await req.formData();
  const fields: Record<string, string> = {};
  for (const name of RETURN_FIELDS) {
    const value = form.get(name);
    if (typeof value === 'string' && value) fields[name] = value;
  }
  return fields;
}

/** /api/payments/yagout/return/[outcome] (POST by YagoutPay's page) */
export const yagoutReturn = selfAuthenticated(
  async (req: Request, context: { params: Promise<{ outcome: string }> }) => {
    const correlationId = (await requestHeaders()).get('x-correlation-id') ?? undefined;
    const { outcome } = await context.params;
    try {
      const { data } = await backend().post<{ path: string }>('/yagout-checkout/return', {
        outcome: outcome === 'success' ? 'success' : 'failure',
        ...(await returnFields(req)),
      });
      return seeOther(/^\/[^/\\]/.test(data.path) ? data.path : RESULT_PATH);
    } catch (error) {
      // The payment may be real: this is an operator's to settle from YagoutPay's portal.
      logger.error({ correlationId, err: String(error) }, 'YagoutPay return could not be recorded');
      return seeOther(RESULT_PATH);
    }
  },
);

/** /api/payments/yagout/return/[outcome] (GET: someone reloading or following the URL) */
export const yagoutReturnPage = selfAuthenticated(
  async (_req: Request, _context: { params: Promise<{ outcome: string }> }) =>
    seeOther(RESULT_PATH),
);

/** One payment attempt for the public pages; null when there is none (or no answer). */
export async function loadYagoutCheckout(ref: string): Promise<YagoutCheckoutView | null> {
  try {
    const { data } = await backend().get<YagoutCheckoutView>(
      `/yagout-checkout/${encodeURIComponent(ref)}`,
    );
    return data;
  } catch (error) {
    logger.warn({ err: String(error) }, 'YagoutPay checkout could not be loaded');
    return null;
  }
}
