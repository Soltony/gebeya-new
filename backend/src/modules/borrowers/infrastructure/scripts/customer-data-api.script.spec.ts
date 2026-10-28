/* Moved from Loan/src/lib/customer-data-api.test.ts (Credit_scoring branch): the statement request tests; `process.env` and `fetch` are handed in as ScriptDeps. */
import { describe, it, expect, vi } from 'vitest';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { customerDataApiScript } from './customer-data-api.script.js';

describe('fetchAccountStatement', () => {
  /** The JSON body the next call sends with these settings. */
  async function sentBody(env: Record<string, string>) {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    const { fetchAccountStatement } = customerDataApiScript({ env, fetch: fetchMock } as unknown as ScriptDeps);
    await fetchAccountStatement('7000101737506', '20260301', '20260831');
    return JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
  }

  it('asks the data API for no balances by default', async () => {
    expect(await sentBody({ CUSTOMER_DATA_API_URL: 'http://127.0.0.1:8000/nibtera-loan' })).toEqual({
      accountNumber: '7000101737506', startDate: '20260301', endDate: '20260831', withOpeningBalance: false,
    });
  });

  it('asks for balances when STATEMENT_OPENING_BALANCE=true', async () => {
    expect(
      await sentBody({ CUSTOMER_DATA_API_URL: 'http://127.0.0.1:8000/nibtera-loan', STATEMENT_OPENING_BALANCE: 'true' }),
    ).not.toHaveProperty('withOpeningBalance');
  });

  it('never sends the option to the bank middleware', async () => {
    expect(await sentBody({ EXTERNAL_STATEMENT_URL: 'http://middleware.test/statement' })).not.toHaveProperty(
      'withOpeningBalance',
    );
  });
});
