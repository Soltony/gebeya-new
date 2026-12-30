/**
 * YagoutPay's checkout API in memory, for unit tests: sessions are created and
 * read back over `fetch` as https://portal.yagoutpay.com/docs describes, and a
 * test decides how each one ends. `down`, `refuse` and `tokens` cover the rest.
 */

export const FAKE_YAGOUT_BASE = 'https://portal.yagoutpay.com/api/sandbox/v1';

export type FakeSession = {
  sessionId: string;
  requestId: string;
  amount: number;
  currency: string;
  status: string;
  paymentMethod?: string;
  /** Opens the payment page: must not be logged. */
  publicToken?: string;
  [field: string]: unknown;
};

type Call = {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
};

export function fakeYagoutPay() {
  const sessions = new Map<string, FakeSession>();
  const calls: Call[] = [];
  let tokensIssued = 0;
  const state = {
    /** No connection at all. */
    down: false,
    /** The answer to every call but the token's, instead of the real one. */
    refuse: null as { status: number; body: unknown; headers?: Record<string, string> } | null,
    /** The tokens YagoutPay still takes; empty it to end them early. */
    tokens: new Set<string>(),
  };

  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });

  function answer(call: Call): Response {
    if (call.path === '/auth/token') {
      if (!String(call.body?.client_secret).startsWith('yp_sk_test_')) {
        return json(401, {
          success: false,
          error: 'invalid_credentials',
          message: 'Invalid client credentials.',
        });
      }
      const token = `ypat_sbx_${++tokensIssued}`;
      state.tokens.add(token);
      return json(200, { token_type: 'Bearer', access_token: token, expires_in: 3600 });
    }
    if (state.refuse) return json(state.refuse.status, state.refuse.body, state.refuse.headers);
    if (!state.tokens.has(call.headers.Authorization?.replace('Bearer ', '') ?? '')) {
      return json(401, { success: false, error: 'unauthorized', message: 'Token expired.' });
    }
    if (call.method === 'POST' && call.path === '/checkout/sessions') {
      const { requestId, amount } = call.body as FakeSession;
      const session: FakeSession = {
        sessionId: `cs_test_${requestId}`,
        requestId,
        amount,
        currency: 'ETB',
        status: 'open',
        publicToken: 'secret',
      };
      sessions.set(requestId, session);
      const checkoutUrl = `https://portal.yagoutpay.com/sandbox/checkout/${session.sessionId}?t=secret`;
      return json(201, { success: true, data: { ...session, checkoutUrl } });
    }
    const requestId = /^\/checkout\/sessions\/by-request\/(.+)$/.exec(call.path)?.[1];
    const session = requestId ? sessions.get(decodeURIComponent(requestId)) : undefined;
    return session
      ? json(200, { success: true, data: { ...session } })
      : json(404, { success: false, error: 'not_found', message: 'Session not found.' });
  }

  function respond(input: string | URL, init: RequestInit): Response {
    const url = String(input);
    if (state.down) throw new TypeError('fetch failed');
    if (!url.startsWith(FAKE_YAGOUT_BASE)) throw new Error(`Unexpected call to ${url}`);
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.slice(FAKE_YAGOUT_BASE.length),
      headers: init.headers as Record<string, string>,
      body:
        typeof init.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined,
    };
    calls.push(call);
    return answer(call);
  }

  return {
    sessions,
    calls,
    state,
    tokensIssued: () => tokensIssued,
    /** How often the status of a session was asked for. */
    statusCalls: () => calls.filter((c) => c.path.includes('/by-request/')).length,
    /** A session as YagoutPay has it, for an attempt a test records itself. */
    has(requestId: string, changes: Partial<FakeSession> = {}): FakeSession {
      const session = {
        sessionId: `cs_test_${requestId}`,
        requestId,
        amount: 250,
        currency: 'ETB',
        status: 'open',
        publicToken: 'secret',
        ...changes,
      };
      sessions.set(requestId, session);
      return session;
    },
    fetch: (input: string | URL, init: RequestInit = {}): Promise<Response> =>
      new Promise((resolve) => resolve(respond(input, init))),
  };
}

/** Settings for the fake. Each test file run gets its own keys, so no token is shared between tests. */
let keysMade = 0;
export function fakeYagoutEnv(): Record<string, string> {
  const id = `${Date.now()}${++keysMade}`;
  return {
    YAGOUTPAY_BASE_URL: FAKE_YAGOUT_BASE,
    YAGOUTPAY_CLIENT_ID: `yp_pk_test_${id}`,
    YAGOUTPAY_CLIENT_SECRET: `yp_sk_test_${id}`,
    NEXT_PUBLIC_APP_URL: 'https://shop.example.et/',
  };
}
