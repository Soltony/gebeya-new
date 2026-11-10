import { describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { merchantsRoute } from './merchants.route.js';

type Flags = Record<string, Record<string, boolean>>;
type Caller = { merchantId?: string; branchId?: string; permissions: Flags } | null;

/** The merchants route as the given staff member, with spies on what it reads and queues. */
function routeAs(user: Caller) {
  const findMany = vi.fn((_args: { where: unknown }) => Promise.resolve([{ id: 'm-1' }]));
  const findUnique = vi.fn(() => Promise.resolve({ id: 'm-1', branchId: 'b-1' }));
  const create = vi.fn(() => Promise.resolve({ id: 'change-1' }));
  const route = merchantsRoute(
    fakeScriptDeps({
      prisma: { merchant: { findMany, findUnique }, pendingChange: { create } } as never,
      getUserFromSession: () =>
        Promise.resolve(user && { id: 'u-1', merchantId: null, branchId: null, ...user }) as never,
    }),
  );
  return { route, findMany, findUnique, create };
}

/** GET /merchants as the given staff member; returns the status and the query's filter. */
async function listAs(user: Caller) {
  const { route, findMany } = routeAs(user);
  const res = await route.GET();
  return { status: res.status, where: findMany.mock.calls[0]?.[0]?.where };
}

const all: Flags = { merchants: { create: true, read: true, update: true, delete: true } };

/**
 * VA-002 (assessment of 2026-11-09): a merchant's user could list merchants
 * onboarded by branch staff. Fixed on 2026-11-05 (a2eeb0f) by showing merchant
 * users their own merchant only; since the retest of 2026-11-10 the merchant
 * records are for bank staff only, and the merchant portal reads its merchant
 * from /merchants/options.
 */
describe('/merchants access', () => {
  it('refuses callers without the Merchants or Branch read permission', async () => {
    expect((await listAs(null)).status).toBe(403);
    const noFlag = await listAs({ permissions: { 'merchant-dashboard': { read: true } } });
    expect(noFlag.status).toBe(403);
    expect(noFlag.where).toBeUndefined();
  });

  it("refuses a merchant's own users on every method, whatever their flags", async () => {
    const { route, findMany, findUnique, create } = routeAs({
      merchantId: 'm-1',
      branchId: 'b-1',
      permissions: { ...all, branch: { create: true, read: true, update: true, delete: true } },
    });
    const body = { json: () => Promise.resolve({ id: 'm-1', name: 'TechZone Electronics' }) };
    const statuses = [
      (await route.GET()).status,
      (await route.POST(body as never)).status,
      (await route.PUT(body as never)).status,
      (await route.DELETE({ url: 'http://localhost/merchants?id=m-1' } as never)).status,
    ];
    expect(statuses).toEqual([403, 403, 403, 403]);
    expect(findMany).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("shows branch staff their branch's merchants", async () => {
    const { where } = await listAs({ branchId: 'b-1', permissions: { branch: { read: true } } });
    expect(where).toEqual({ branchId: 'b-1' });
  });

  it('shows head-office staff every merchant', async () => {
    const { status, where } = await listAs({ permissions: all });
    expect(status).toBe(200);
    expect(where).toEqual({});
  });
});
