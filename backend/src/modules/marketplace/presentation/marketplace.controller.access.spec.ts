import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import {
  endpointMethods,
  guardAllows,
  staffPrincipal,
} from '#modules/authorization/testing/guard-harness.js';
import { MarketplaceAdminController } from './marketplace.controller.js';

/*
 * Broken access control (VA finding, CWE-285): a user of the no_perm role,
 * refused by the admin UI, called GET /merchants/dashboard, /categories, /items
 * and /discount-rules directly and got 200 with the data, because the reads
 * were open to every signed-in staff user. Every endpoint of the staff
 * marketplace now needs the module flag of the page that uses it.
 */

const C = MarketplaceAdminController;

/** Each read and the flags that open it (the admin pages' permissions). */
const READS: Record<string, readonly string[]> = {
  listMerchants: ['merchants:read', 'branch:read'],
  merchantOptions: ['merchants:read', 'branch:read'],
  listCategories: ['merchants:read', 'branch:read'],
  listItems: ['merchants:read'],
  catalogItem: ['merchants:read'],
  listVariants: ['merchants:read'],
  listDiscountRules: ['merchants:read', 'discounts:read'],
  listOrders: ['merchants:read', 'orders:read'],
  pendingChanges: ['merchants:read', 'discounts:read'],
  dashboard: ['merchant-dashboard:read'],
  inventory: ['merchants:read', 'branch:read'],
  inventoryMovements: ['merchants:read', 'branch:read'],
};

/** Read flags of the modules a staff role may hold. */
const MODULE_READS = [
  'merchants:read',
  'branch:read',
  'discounts:read',
  'merchant-dashboard:read',
  'orders:read',
  'reports:read',
  'approvals:read',
  'discount-settlements:read',
  'merchant-payouts:read',
];

/** What a merchant's own users hold (roles/domain/role-permissions.ts MERCHANT_PORTAL_FLAGS). */
const MERCHANT_PORTAL = [
  ...['create', 'read', 'update', 'delete'].map((a) => `merchants:${a}`),
  ...['create', 'read', 'update', 'delete'].map((a) => `merchant-dashboard:${a}`),
  'discount-settlements:read',
  'merchant-payouts:read',
];

const isGet = (method: string) =>
  Reflect.getMetadata(
    METHOD_METADATA,
    (C.prototype as unknown as Record<string, object>)[method]!,
  ) === RequestMethod.GET;

describe('MarketplaceAdminController access', () => {
  const methods = endpointMethods(C);

  it('declares the flags of every read (no read is left to "any signed-in user")', () => {
    expect(methods.filter(isGet).sort()).toEqual(Object.keys(READS).sort());
  });

  it('refuses every endpoint, reads and writes, to a role granting nothing (no_perm)', () => {
    const noPerm = staffPrincipal([]);
    for (const method of methods) expect(guardAllows(C, method, noPerm), method).toBe(false);
  });

  it.each(Object.entries(READS))('opens %s with %j and with no other read flag', (method, open) => {
    for (const flag of open)
      expect(guardAllows(C, method, staffPrincipal([flag])), flag).toBe(true);
    for (const flag of MODULE_READS.filter((f) => !open.includes(f))) {
      expect(guardAllows(C, method, staffPrincipal([flag])), flag).toBe(false);
    }
    // Write flags of the same module do not open a read.
    const writes = open.flatMap((f) =>
      ['create', 'update', 'delete'].map((a) => f.replace(':read', `:${a}`)),
    );
    expect(guardAllows(C, method, staffPrincipal(writes))).toBe(false);
  });

  it('keeps every merchant portal screen open to merchant users', () => {
    const merchant = staffPrincipal(MERCHANT_PORTAL);
    for (const method of Object.keys(READS)) {
      expect(guardAllows(C, method, merchant), method).toBe(true);
    }
  });

  it('keeps everything open to the super user', () => {
    const superUser = staffPrincipal(['*']);
    for (const method of methods) expect(guardAllows(C, method, superUser), method).toBe(true);
  });
});
