import { startOfDay } from 'date-fns';
import { vi } from 'vitest';
import type { ScriptDeps } from '../script-deps.js';

/**
 * ScriptDeps for unit tests of the moved scripts: every dependency is a spy
 * or a harmless default; pass the ones a test cares about (a fake `prisma`,
 * ...). `env` reads process.env live and `fetch` the global fetch, so the
 * original tests' `process.env` assignments and `vi.stubGlobal('fetch')` keep
 * working.
 */
export function fakeScriptDeps(overrides: Partial<ScriptDeps> = {}): ScriptDeps {
  const noop = () => undefined;
  const env = new Proxy<Record<string, string | undefined>>(
    {},
    {
      get: (_target, key) => (typeof key === 'string' ? process.env[key] : undefined),
    },
  );
  const base: ScriptDeps = {
    prisma: {} as ScriptDeps['prisma'],
    createAuditLog: vi.fn(() => Promise.resolve()),
    newAuditCorrelationId: () => 'test',
    auditExternalApiRequest: vi.fn(() => Promise.resolve('test')),
    auditExternalApiResponse: vi.fn(() => Promise.resolve('test')),
    auditExternalApiError: vi.fn(() => Promise.resolve('test')),
    getAsOfDate: () => startOfDay(new Date()),
    getServerAsOfDate: () => startOfDay(new Date()),
    logger: { info: noop, warn: noop, error: noop, debug: noop },
    console: { log: noop, info: noop, warn: noop, error: noop, debug: noop },
    sendSms: vi.fn(() => Promise.resolve({ ok: true })),
    getPhoneNumbersForAccount: (phone: string) => Promise.resolve([phone]),
    getActiveAccountNumber: () => Promise.resolve(null),
    env,
    fetch: (input, init) => globalThis.fetch(input, init),
    auditLog: {
      findMany: vi.fn(() => Promise.resolve([])),
      findFirst: vi.fn(() => Promise.resolve(null)),
      findUnique: vi.fn(() => Promise.resolve(null)),
      count: vi.fn(() => Promise.resolve(0)),
    } as unknown as ScriptDeps['auditLog'],
    revokeAllUserSessions: vi.fn(() => Promise.resolve()),
    getDisbursementControl: () => Promise.resolve({ enabled: true, updatedAt: null }),
    areDisbursementsEnabled: () => Promise.resolve(true),
    isSmsBypassEnabled: () => false,
    getSession: () => Promise.resolve(null),
    getUserFromSession: () => Promise.resolve(null),
    requireMiniAppAuthContext: () =>
      Promise.resolve({
        superAppToken: 'test',
        borrowerId: '251900000000',
        sessionUserId: null,
      }),
    assertBorrowerMatches: noop,
    isMiniAppBypassEnabled: () => false,
  };
  return { ...base, ...overrides };
}
