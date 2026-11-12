import { describe, expect, it, vi } from 'vitest';
import type { HandlerRequest } from '#modules/gebeya-core/application/handler-response.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { discountRulesRoute } from './discount-rules.route.js';
import { merchantCategoriesRoute } from './merchant-categories.route.js';
import { merchantItemsRoute } from './merchant-items.route.js';
import { merchantPendingChangesRoute } from './merchant-pending-changes.route.js';
import { merchantVariantsRoute } from './merchant-variants.route.js';

/*
 * Broken access control (VA finding, CWE-285): the merchant reads answered any
 * signed-in staff user, so a role granting nothing (no_perm) read categories,
 * every merchant's catalogue and the bank's discount rules. Each read now needs
 * the module flag of the page that shows it, in the handler as in the guard.
 */

type Flags = Record<string, Record<string, boolean>>;
type Staff = { merchantId?: string | null; branchId?: string | null; permissions: Flags };

/** Every query these handlers run, answering nothing. */
function emptyPrisma() {
  const none = () => vi.fn((_args?: unknown) => Promise.resolve([] as unknown[]));
  return {
    productCategory: { findMany: none() },
    item: { findMany: none() },
    itemVariant: { findMany: none() },
    pendingChange: { findMany: none() },
    merchant: { findMany: none() },
    discountRule: { findMany: none() },
    $queryRaw: none(),
  };
}

function depsAs(user: Staff | null) {
  const prisma = emptyPrisma();
  const deps = fakeScriptDeps({
    prisma: prisma as never,
    getUserFromSession: () =>
      Promise.resolve(user && { id: 'u-1', merchantId: null, branchId: null, ...user }) as never,
  });
  return { prisma, deps };
}

const request = (path: string) =>
  new Request(`http://gebeya.local/api/merchants/${path}`) as unknown as HandlerRequest;

/** Each read, with the flags that open it. */
const READS = {
  categories: {
    open: ['merchants', 'branch'],
    get: (user: Staff | null) => {
      const { prisma, deps } = depsAs(user);
      return { prisma, run: () => merchantCategoriesRoute(deps).GET() };
    },
  },
  items: {
    open: ['merchants'],
    get: (user: Staff | null) => {
      const { prisma, deps } = depsAs(user);
      return { prisma, run: () => merchantItemsRoute(deps).GET(request('items')) };
    },
  },
  variants: {
    open: ['merchants'],
    get: (user: Staff | null) => {
      const { prisma, deps } = depsAs(user);
      return { prisma, run: () => merchantVariantsRoute(deps).GET(request('variants')) };
    },
  },
  'discount-rules': {
    open: ['merchants', 'discounts'],
    get: (user: Staff | null) => {
      const { prisma, deps } = depsAs(user);
      return { prisma, run: () => discountRulesRoute(deps).GET() };
    },
  },
  'pending-changes': {
    open: ['merchants', 'discounts'],
    get: (user: Staff | null) => {
      const { prisma, deps } = depsAs(user);
      return { prisma, run: () => merchantPendingChangesRoute(deps).GET() };
    },
  },
} as const;

const queried = (prisma: ReturnType<typeof emptyPrisma>) =>
  Object.values(prisma).some((m) =>
    typeof m === 'function' ? m.mock.calls.length > 0 : m.findMany.mock.calls.length > 0,
  );

const ALL_MODULES = ['merchants', 'branch', 'discounts', 'merchant-dashboard', 'reports'];

describe.each(Object.entries(READS))('GET /merchants/%s', (_name, read) => {
  it('refuses no session and a role granting nothing (no_perm), before any query', async () => {
    for (const user of [null, { permissions: {} }]) {
      const { prisma, run } = read.get(user);
      expect((await run()).status).toBe(403);
      expect(queried(prisma)).toBe(false);
    }
  });

  it('refuses the flags of other modules, and write flags without read', async () => {
    const others = ALL_MODULES.filter((m) => !(read.open as readonly string[]).includes(m));
    const permissions: Flags = Object.fromEntries(others.map((m) => [m, { read: true }]));
    for (const m of read.open) permissions[m] = { create: true, update: true, delete: true };
    const { prisma, run } = read.get({ permissions });
    expect((await run()).status).toBe(403);
    expect(queried(prisma)).toBe(false);
  });

  it.each(read.open)('answers the %s read flag', async (module) => {
    const { run } = read.get({ permissions: { [module]: { read: true } } });
    expect((await run()).status).toBe(200);
  });
});

describe('GET /merchants/items: what it returns', () => {
  const merchantsRead: Flags = { merchants: { read: true } };

  it("never carries the merchant's account number or contacts", async () => {
    const { prisma, run } = READS.items.get({ permissions: merchantsRead });
    await run();
    const [args] = prisma.item.findMany.mock.calls[0] as [{ include: { merchant: unknown } }];
    expect(args.include.merchant).toEqual({
      select: { id: true, name: true, status: true, bnplEnabled: true },
    });
  });

  it("scopes merchant users to their merchant and branch staff to their branch's merchants", async () => {
    const where = async (user: Staff) => {
      const { prisma, run } = READS.items.get(user);
      await run();
      return (prisma.item.findMany.mock.calls[0] as [{ where: unknown }])[0].where;
    };
    expect(await where({ merchantId: 'm-1', branchId: 'b-1', permissions: merchantsRead })).toEqual(
      {
        status: { not: 'DELETED' },
        merchantId: 'm-1',
      },
    );
    expect(await where({ branchId: 'b-1', permissions: merchantsRead })).toEqual({
      status: { not: 'DELETED' },
      merchant: { branchId: 'b-1' },
    });
    expect(await where({ permissions: merchantsRead })).toEqual({ status: { not: 'DELETED' } });
  });
});
