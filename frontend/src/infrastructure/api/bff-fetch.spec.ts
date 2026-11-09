// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CSRF_HEADER, SESSION_EXPIRED_EVENT } from './api-fetch';
import { bffFetch } from './bff-fetch';
import { CSRF_TOKEN_PATH, forgetCsrfToken } from './csrf-token';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('bffFetch (the moved Gebeya screens’ fetch)', () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let reply: Response;
  /** Answers before `reply`, in order. */
  let queued: Response[];
  /** What GET /api/csrf hands out, in order. */
  let tokens: string[];
  let tokenRequests: number;

  beforeEach(() => {
    calls.length = 0;
    queued = [];
    tokens = ['nonce.sig'];
    tokenRequests = 0;
    forgetCsrfToken();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        if (String(input) === CSRF_TOKEN_PATH) {
          tokenRequests += 1;
          return Promise.resolve(json({ success: true, data: { token: tokens.shift() } }));
        }
        calls.push({ url: String(input), init });
        return Promise.resolve(queued.shift() ?? reply);
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('hands the screen the original body of a success envelope, with its status', async () => {
    reply = json({ success: true, data: { borrowerId: '2519', legacy: true }, message: null }, 201);
    const res = await bffFetch('/api/auth/connect', { method: 'POST', body: '{}' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ borrowerId: '2519', legacy: true });
  });

  it('turns an error envelope into the original { error } body, details alongside', async () => {
    reply = json(
      {
        success: false,
        error: {
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Loan denied',
          details: { reason: 'NPL' },
        },
        correlationId: 'c-1',
      },
      422,
    );
    const res = await bffFetch('/api/loans', { method: 'POST', body: '{}' });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      error: 'Loan denied',
      message: 'Loan denied',
      code: 'BUSINESS_RULE_VIOLATION',
      reason: 'NPL',
      correlationId: 'c-1',
    });
  });

  it('exposes field issues as `issues`', async () => {
    reply = json(
      {
        success: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'The request contains invalid data.',
          details: [{ field: 'name', message: 'Required' }],
        },
        correlationId: 'c-2',
      },
      400,
    );
    const body = await (await bffFetch('/api/merchants', { method: 'POST', body: '{}' })).json();
    expect(body.issues).toEqual([{ field: 'name', message: 'Required' }]);
  });

  it('sends the CSRF token on state-changing calls only, and the correlation id always', async () => {
    reply = json({ success: true, data: null });
    await bffFetch('/api/merchants');
    await bffFetch('/api/merchants', { method: 'DELETE' });
    const get = new Headers(calls[0]!.init.headers);
    const del = new Headers(calls[1]!.init.headers);
    expect(get.get(CSRF_HEADER)).toBeNull();
    expect(del.get(CSRF_HEADER)).toBe('nonce.sig');
    expect(get.get('x-correlation-id')).toBeTruthy();
    expect(calls[1]!.init.credentials).toBe('same-origin');
  });

  it('asks the BFF for the token once (its cookie is httpOnly) and reuses it', async () => {
    reply = json({ success: true, data: null });
    await bffFetch('/api/merchants', { method: 'POST', body: '{}' });
    await bffFetch('/api/merchants', { method: 'PUT', body: '{}' });
    expect(tokenRequests).toBe(1);
    expect(calls.map((c) => new Headers(c.init.headers).get(CSRF_HEADER))).toEqual([
      'nonce.sig',
      'nonce.sig',
    ]);
  });

  it('sends a refused call once more with a fresh token', async () => {
    tokens = ['old.sig', 'new.sig'];
    queued = [
      json(
        { success: false, error: { code: 'CSRF_FAILED', message: 'Refresh' }, correlationId: 'c' },
        403,
      ),
    ];
    reply = json({ success: true, data: { saved: true } });
    const res = await bffFetch('/api/merchants', { method: 'POST', body: '{}' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: true });
    expect(calls.map((c) => new Headers(c.init.headers).get(CSRF_HEADER))).toEqual([
      'old.sig',
      'new.sig',
    ]);
  });

  it('gives up after one fresh token', async () => {
    const refusal = () =>
      json(
        { success: false, error: { code: 'CSRF_FAILED', message: 'Refresh' }, correlationId: 'c' },
        403,
      );
    tokens = ['a.sig', 'b.sig', 'c.sig'];
    queued = [refusal(), refusal()];
    const res = await bffFetch('/api/merchants', { method: 'POST', body: '{}' });
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(2);
  });

  it('passes files and other non-envelope answers through untouched', async () => {
    reply = new Response('id,name\n1,a\n', {
      headers: {
        'content-type': 'text/csv',
        'content-disposition': 'attachment; filename="x.csv"',
      },
    });
    const res = await bffFetch('/api/borrowers/export');
    expect(await res.text()).toBe('id,name\n1,a\n');
    expect(res.headers.get('content-disposition')).toContain('x.csv');
  });

  it('leaves calls to other origins alone', async () => {
    reply = json({ ok: true });
    await bffFetch('https://example.com/api/x', { method: 'POST' });
    expect(new Headers(calls[0]!.init.headers).get(CSRF_HEADER)).toBeNull();
  });

  it('announces an ended session, as apiFetch does', async () => {
    const ended = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, ended);
    reply = json(
      {
        success: false,
        error: { code: 'AUTH_SESSION_EXPIRED', message: 'Session expired' },
        correlationId: 'c-3',
      },
      401,
    );
    await bffFetch('/api/merchants');
    window.removeEventListener(SESSION_EXPIRED_EVENT, ended);
    expect(ended).toHaveBeenCalledOnce();
  });
});
