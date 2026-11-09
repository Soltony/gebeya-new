import { describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { merchantsRoute } from './merchants.route.js';

type Flags = Record<string, Record<string, boolean>>;

/** GET /merchants as the given staff member; returns the status, the body and the query's filter. */
async function listAs(user: { merchantId?: string; branchId?: string; permissions: Flags } | null) {
  const findMany = vi.fn((_args: { where: unknown }) => Promise.resolve([{ id: 'm-1' }]));
  const route = merchantsRoute(
    fakeScriptDeps({
      prisma: { merchant: { findMany } } as never,
      getUserFromSession: () =>
        Promise.resolve(user && { id: 'u-1', merchantId: null, branchId: null, ...user }) as never,
    }),
  );
  const res = await route.GET();
  return { status: res.status, body: res.body, where: findMany.mock.calls[0]?.[0]?.where };
}

const read: Flags = { merchants: { read: true } };

/**
 * VA-002 (assessment of 2026-11-09): a merchant's user could list merchants
 * onboarded by branch staff. Fixed on 2026-11-05 (a2eeb0f); kept fixed here.
 */
describe('GET /merchants access', () => {
  it('refuses callers without the Merchants or Branch read permission', async () => {
    expect((await listAs(null)).status).toBe(403);
    const noFlag = await listAs({ permissions: { 'merchant-dashboard': { read: true } } });
    expect(noFlag.status).toBe(403);
    expect(noFlag.where).toBeUndefined();
  });

  it("shows a merchant's own users their merchant only, even with a branch on the account", async () => {
    const { status, where } = await listAs({
      merchantId: 'm-1',
      branchId: 'b-1',
      permissions: read,
    });
    expect(status).toBe(200);
    expect(where).toEqual({ id: 'm-1' });
  });

  it("shows branch staff their branch's merchants", async () => {
    const { where } = await listAs({ branchId: 'b-1', permissions: { branch: { read: true } } });
    expect(where).toEqual({ branchId: 'b-1' });
  });

  it('shows head-office staff every merchant', async () => {
    const { where } = await listAs({ permissions: read });
    expect(where).toEqual({});
  });
});
