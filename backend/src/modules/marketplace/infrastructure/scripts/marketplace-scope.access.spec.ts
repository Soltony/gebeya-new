import { describe, expect, it, vi } from 'vitest';
import type { HandlerRequest } from '#modules/gebeya-core/application/handler-response.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { merchantItemsRoute } from './merchant-items.route.js';
import { merchantOrdersRoute } from './merchant-orders.route.js';

/*
 * Who acts for which merchant: a merchant's own users for their merchant, branch
 * staff for their branch's merchants, head office for all — as the merchant list,
 * the variants, the stock and the discount screens already scoped them. The item
 * changes and the orders (customers' names, phones and addresses) now do too.
 */

type Flags = Record<string, Record<string, boolean>>;
type Staff = { merchantId?: string | null; branchId?: string | null; permissions: Flags };

const ALL: Flags = { merchants: { create: true, read: true, update: true, delete: true } };
const MERCHANT_BRANCH: Record<string, string> = { 'm-1': 'b-1', 'm-2': 'b-2' };

function prismaWith(item: { id: string; merchantId: string } | null = null) {
  return {
    merchant: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id in MERCHANT_BRANCH ? { branchId: MERCHANT_BRANCH[where.id] } : null,
        ),
      ),
    },
    item: {
      findUnique: vi.fn(() => Promise.resolve(item && { ...item, status: 'ACTIVE' })),
    },
    order: {
      count: vi.fn((_args: { where: unknown }) => Promise.resolve(0)),
      findMany: vi.fn(() => Promise.resolve([])),
      findUnique: vi.fn(() =>
        Promise.resolve({
          id: 'o-1',
          merchantId: 'm-2',
          status: 'PENDING_MERCHANT_CONFIRMATION',
          paymentType: 'BNPL',
        }),
      ),
      update: vi.fn(),
    },
    pendingChange: {
      create: vi.fn((args: { data: object }) => Promise.resolve({ id: 'change-1', ...args.data })),
    },
  };
}

function depsAs(user: Staff, prisma: ReturnType<typeof prismaWith>) {
  return fakeScriptDeps({
    prisma: prisma as never,
    getUserFromSession: () =>
      Promise.resolve({ id: 'u-1', merchantId: null, branchId: null, ...user }) as never,
  });
}

const json = (method: string, body: unknown, query = '') =>
  new Request(`http://gebeya.local/api/merchants/items${query}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as unknown as HandlerRequest;

const newItem = { merchantId: 'm-2', categoryId: 'c-1', name: 'Bag', price: 100 };

describe('item changes: who acts for which merchant', () => {
  it("lets branch staff submit items for their branch's merchants only", async () => {
    const other = prismaWith();
    const res = await merchantItemsRoute(depsAs({ branchId: 'b-1', permissions: ALL }, other)).POST(
      json('POST', newItem),
    );
    expect(res.status).toBe(403);
    expect(other.pendingChange.create).not.toHaveBeenCalled();

    const own = prismaWith();
    const ok = await merchantItemsRoute(depsAs({ branchId: 'b-2', permissions: ALL }, own)).POST(
      json('POST', newItem),
    );
    expect(ok.status).toBe(201);
  });

  it("refuses branch staff changing or deleting another branch's merchant's item", async () => {
    const put = prismaWith({ id: 'i-1', merchantId: 'm-2' });
    const branchStaff = depsAs({ branchId: 'b-1', permissions: ALL }, put);
    expect(
      (await merchantItemsRoute(branchStaff).PUT(json('PUT', { id: 'i-1', name: 'X' }))).status,
    ).toBe(403);
    const del = prismaWith({ id: 'i-1', merchantId: 'm-2' });
    const deleting = depsAs({ branchId: 'b-1', permissions: ALL }, del);
    expect(
      (await merchantItemsRoute(deleting).DELETE(json('DELETE', undefined, '?id=i-1'))).status,
    ).toBe(403);
    expect(put.pendingChange.create).not.toHaveBeenCalled();
    expect(del.pendingChange.create).not.toHaveBeenCalled();
  });

  it('refuses a merchant user moving their item to another merchant', async () => {
    const prisma = prismaWith({ id: 'i-1', merchantId: 'm-1' });
    const merchantUser = depsAs({ merchantId: 'm-1', permissions: ALL }, prisma);
    const moved = await merchantItemsRoute(merchantUser).PUT(
      json('PUT', { id: 'i-1', merchantId: 'm-2', name: 'Bag' }),
    );
    expect(moved.status).toBe(403);
    expect(prisma.pendingChange.create).not.toHaveBeenCalled();

    const kept = await merchantItemsRoute(merchantUser).PUT(
      json('PUT', { id: 'i-1', merchantId: 'm-1', name: 'Bag' }),
    );
    expect(kept.status).toBe(200);
  });

  it('lets head office act for every merchant', async () => {
    const prisma = prismaWith({ id: 'i-1', merchantId: 'm-2' });
    const headOffice = depsAs({ permissions: ALL }, prisma);
    expect((await merchantItemsRoute(headOffice).POST(json('POST', newItem))).status).toBe(201);
    expect(
      (await merchantItemsRoute(headOffice).PUT(json('PUT', { id: 'i-1', name: 'X' }))).status,
    ).toBe(200);
  });
});

describe('merchant orders: who sees and changes which', () => {
  const ordersRequest = (method: string, body?: unknown) =>
    new Request('http://gebeya.local/api/merchants/orders', {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }) as unknown as HandlerRequest;

  it("lists branch staff their branch's merchants' orders only", async () => {
    const prisma = prismaWith();
    const branchStaff = depsAs({ branchId: 'b-1', permissions: ALL }, prisma);
    expect((await merchantOrdersRoute(branchStaff).GET(ordersRequest('GET'))).status).toBe(200);
    expect(prisma.order.count.mock.calls[0]![0].where).toEqual({ merchant: { branchId: 'b-1' } });

    const merchantUser = prismaWith();
    await merchantOrdersRoute(
      depsAs({ merchantId: 'm-1', branchId: 'b-1', permissions: ALL }, merchantUser),
    ).GET(ordersRequest('GET'));
    expect(merchantUser.order.count.mock.calls[0]![0].where).toEqual({ merchantId: 'm-1' });

    const headOffice = prismaWith();
    await merchantOrdersRoute(depsAs({ permissions: ALL }, headOffice)).GET(ordersRequest('GET'));
    expect(headOffice.order.count.mock.calls[0]![0].where).toEqual({});
  });

  it("refuses branch staff and merchant users changing another's order", async () => {
    for (const user of [
      { branchId: 'b-1', permissions: ALL },
      { merchantId: 'm-1', permissions: ALL },
    ]) {
      const prisma = prismaWith();
      const res = await merchantOrdersRoute(depsAs(user, prisma)).PUT(
        ordersRequest('PUT', { id: 'o-1', status: 'CANCELLED' }),
      );
      expect(res.status).toBe(403);
      expect(prisma.order.update).not.toHaveBeenCalled();
    }
  });
});
