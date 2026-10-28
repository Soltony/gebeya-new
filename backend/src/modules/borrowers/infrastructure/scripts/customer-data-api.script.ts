/* Moved from Loan/src/lib/customer-data-api.ts (Credit_scoring branch): the upstream client, unchanged apart from `process.env` and `fetch` coming from ScriptDeps (the stored-payload helpers are in borrowers/domain/customer-info-payload.ts). */
import type { ScriptDeps, ScriptEnv } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * @fileOverview Client for customer info and account statements.
 *
 * When CUSTOMER_DATA_API_URL is set (e.g. http://10.0.0.5:8000/nibtera-loan) the calls go to the
 * shared Nibtera Data API, logging in with CUSTOMER_DATA_API_USERNAME / CUSTOMER_DATA_API_PASSWORD.
 * Otherwise they go to the bank middleware URLs used before (EXTERNAL_CUSTOMER_INFO_URL,
 * EXTERNAL_STATEMENT_URL) with the EXTERNAL_API_* login, which disbursement and get-accounts
 * also use.
 */

export type UpstreamResult =
  | {
      ok: true;
      body: any;
      /** "ods" or "shared-store" when the data API answered; null for the bank middleware. */
      source: string | null;
      /** When the data API read this data from ODS (its X-Data-Fetched-At header), if it said. */
      odsFetchedAt: string | null;
    }
  | { ok: false; status: number; body: string | null };

// The data API reads customer info from ODS a few at a time; in a rush of new customers the rest
// wait their turn there. Wait long enough to keep that place: the fetch runs in the background
// (see borrower-data-sync.script.ts), so nobody looks at a spinner this long.
const CUSTOMER_INFO_TIMEOUT_MS = 180_000;
// The data API gives up on an ODS statement query after 240 s (QUERY_TIMEOUT_SECONDS in api.py).
// Wait longer than that, so a slow first fetch still reaches us instead of being abandoned.
const STATEMENT_TIMEOUT_MS = 300_000;

/** Whether statements are fetched with balances (needed for avgBalance only). */
export function openingBalanceWanted(env: ScriptEnv) {
  return env.STATEMENT_OPENING_BALANCE?.trim().toLowerCase() === 'true';
}

export function customerDataApiScript(deps: ScriptDeps) {
  const { env, fetch } = deps;

  function endpoint(kind: 'customer' | 'statement') {
    const base = env.CUSTOMER_DATA_API_URL?.trim().replace(/\/+$/, '');
    if (base) {
      return {
        url: `${base}/${kind === 'customer' ? 'get-customer-info' : 'get-account-statement'}`,
        user: env.CUSTOMER_DATA_API_USERNAME,
        pass: env.CUSTOMER_DATA_API_PASSWORD,
      };
    }
    return {
      url:
        kind === 'customer'
          ? env.EXTERNAL_CUSTOMER_INFO_URL
          : env.EXTERNAL_STATEMENT_URL || env.EXTERNAL_CUSTOMER_STATEMENT_URL,
      user: env.EXTERNAL_API_USERNAME,
      pass: env.EXTERNAL_API_PASSWORD,
    };
  }

  async function post(kind: 'customer' | 'statement', body: unknown, timeoutMs: number): Promise<UpstreamResult> {
    const { url, user, pass } = endpoint(kind);
    if (!url) {
      throw new Error(
        kind === 'customer'
          ? 'Set CUSTOMER_DATA_API_URL or EXTERNAL_CUSTOMER_INFO_URL'
          : 'Set CUSTOMER_DATA_API_URL or EXTERNAL_STATEMENT_URL'
      );
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (user && pass) {
      headers.Authorization = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    }

    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err: any) {
      const timedOut = err?.name === 'TimeoutError';
      return { ok: false, status: timedOut ? 504 : 502, body: String(err?.message ?? err) };
    }

    if (!res.ok) {
      return { ok: false, status: res.status, body: await res.text().catch(() => null) };
    }
    return {
      ok: true,
      body: await res.json().catch(() => null),
      source: res.headers.get('X-Data-Source'),
      odsFetchedAt: res.headers.get('X-Data-Fetched-At'),
    };
  }

  function fetchCustomerInfo(accountNumber: string) {
    return post('customer', { accountNumber }, CUSTOMER_INFO_TIMEOUT_MS);
  }

  /**
   * startDate / endDate are YYYYMMDD.
   *
   * From the data API the statement comes without balances unless STATEMENT_OPENING_BALANCE=true:
   * the opening balance is the sum of the account's whole history, which takes minutes because ODS
   * has no index on the account, and only avgBalance needs it. The bank middleware does not know
   * the option, so it is sent to the data API only.
   */
  function fetchAccountStatement(accountNumber: string, startDate?: string, endDate?: string) {
    const body: Record<string, unknown> = { accountNumber, startDate, endDate };
    if (env.CUSTOMER_DATA_API_URL?.trim() && !openingBalanceWanted(env)) {
      body.withOpeningBalance = false;
    }
    return post('statement', body, STATEMENT_TIMEOUT_MS);
  }

  return { fetchCustomerInfo, fetchAccountStatement, openingBalanceWanted: () => openingBalanceWanted(env) };
}

export type CustomerDataApiScript = ReturnType<typeof customerDataApiScript>;
