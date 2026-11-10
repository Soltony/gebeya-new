import { describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { merchantOptionsRoute } from './merchant-options.route.js';

type Flags = Record<string, Record<string, boolean>>;

/** GET /merchants/options as the given staff member; returns the status and the query. */
async function optionsAs(user: { merchantId?: string; branchId?: string; permissions: Flags } | null) {
  const findMany = vi.fn((_args: { where: unknown; select: unknown }) =>
    Promise.resolve([{ id: 'm-1', name: 'TechZone Electronics', bnplEnabled: true }]),
  );
  const { GET } = merchantOptionsRoute(
    fakeScriptDeps({
      prisma: { merchant: { findMany } } as never,
      getUserFromSession: () =>
        Promise.resolve(user && { id: 'u-1', merchantId: null, branchId: null, ...user }) as never,
    }),
  );
  const res = await GET();
  return { status: res.status, query: findMany.mock.calls[0]?.[0] };
}

const read: Flags = { merchants: { read: true } };

describe('GET /merchants/options', () => {
  it('refuses callers without the Merchants or Branch read permission', async () => {
    expect((await optionsAs(null)).status).toBe(403);
    const noFlag = await optionsAs({ permissions: { 'merchant-dashboard': { read: true } } });
    expect(noFlag.status).toBe(403);
    expect(noFlag.query).toBeUndefined();
  });

  it("gives a merchant's own users their merchant, with what a picker shows only", async () => {
    const { status, query } = await optionsAs({ merchantId: 'm-1', branchId: 'b-1', permissions: read });
    expect(status).toBe(200);
    expect(query).toMatchObject({
      where: { id: 'm-1' },
      select: { id: true, name: true, bnplEnabled: true },
    });
  });

  it("gives branch staff their branch's merchants and head office every merchant", async () => {
    const branch = await optionsAs({ branchId: 'b-1', permissions: { branch: { read: true } } });
    expect(branch.query).toMatchObject({ where: { branchId: 'b-1' } });
    const headOffice = await optionsAs({ permissions: read });
    expect(headOffice.query).toMatchObject({ where: {} });
  });
});
