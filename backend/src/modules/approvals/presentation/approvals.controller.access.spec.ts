import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { guardAllows, staffPrincipal } from '#modules/authorization/testing/guard-harness.js';
import { APPROVAL_POLICY_READERS, ApprovalsController } from './approvals.controller.js';

/*
 * Broken access control (VA finding, CWE-285): GET /approvals/policy — every
 * four-eyes action and the permissions of its checkers — answered any signed-in
 * user, the no_perm role included.
 */

const C = ApprovalsController;
const noPerm = staffPrincipal([]);
const merchantUser = staffPrincipal(['merchants:read', 'merchant-dashboard:read']);

describe('ApprovalsController access', () => {
  it('keeps the approval policy from users without a screen that shows it', () => {
    expect(guardAllows(C, 'policy', noPerm)).toBe(false);
    expect(guardAllows(C, 'policy', merchantUser)).toBe(false);
  });

  it.each(APPROVAL_POLICY_READERS)('shows the approval policy to %s', (permission) => {
    expect(guardAllows(C, 'policy', staffPrincipal([permission]))).toBe(true);
  });

  it('asks for read access to some record type before the pending-change badges', () => {
    expect(guardAllows(C, 'pending', noPerm)).toBe(false);
    expect(guardAllows(C, 'pending', merchantUser)).toBe(false);
    expect(guardAllows(C, 'pending', staffPrincipal(['users:read']))).toBe(true);
    // The use case then checks the record type asked for (approval.use-cases.spec.ts).
  });

  it("leaves the caller's own views open: they list only what the caller made or may decide", () => {
    for (const method of ['list', 'summary', 'get', 'cancel']) {
      expect(guardAllows(C, method, noPerm), method).toBe(true);
    }
  });

  it('lets only approvers decide', () => {
    for (const method of ['approve', 'reject']) {
      expect(guardAllows(C, method, noPerm), method).toBe(false);
      expect(guardAllows(C, method, staffPrincipal(['approvals:read'])), method).toBe(false);
      expect(guardAllows(C, method, staffPrincipal(['approvals:approve'])), method).toBe(true);
    }
  });
});
