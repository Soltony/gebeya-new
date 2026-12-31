import {
  AUDIT_DETAILS_PERMISSION,
  holdsRoleFlags,
  isMerchantPortalRole,
  isReservedRole,
  withAuditGrants,
  withGebeyaGrants,
} from './role-permissions.js';

const flags = (...codes: string[]) => {
  const out: Record<string, Record<string, boolean>> = {};
  for (const code of codes) {
    const [module, action] = code.split(':') as [string, string];
    out[module] = { ...(out[module] ?? {}), [action]: true };
  }
  return out;
};

describe('Gebeya flags that open AppCore pages', () => {
  it('the Audit Logs flag opens the audit trail, without details', () => {
    expect(withAuditGrants(['audit-logs:read'], 'Reconciliation')).toEqual([
      'audit-logs:read',
      'audit:read',
    ]);
    expect(withAuditGrants(['reports:read'], 'Reconciliation')).toEqual(['reports:read']);
  });

  it('the Auditor role reads the trail with details, as the original screen allowed', () => {
    expect(withAuditGrants([], 'Auditor')).toEqual(['audit:read', AUDIT_DETAILS_PERMISSION]);
    expect(withAuditGrants(['*'], 'Super Admin')).toEqual(['*']);
  });

  it('combines the Access Control and audit grants', () => {
    expect(
      withGebeyaGrants(['access-control:read', 'audit-logs:read'], {
        loanProviderId: 'p1',
        roleName: 'Loan Provider',
      }),
    ).toEqual([
      'access-control:read',
      'audit-logs:read',
      'audit:read',
      'roles:read',
      'users:read:provider',
      'users:read:unassigned',
    ]);
  });
});

describe('roles only a Super Admin may hand out or create', () => {
  it('recognises the reserved names and codes whatever their spelling', () => {
    expect(isReservedRole('Super Admin')).toBe(true);
    expect(isReservedRole('  super admin ')).toBe(true);
    expect(isReservedRole('Auditor')).toBe(true);
    expect(isReservedRole('Admin')).toBe(true);
    expect(isReservedRole('Branch Auditor')).toBe(false);
    expect(isReservedRole('Reviewers', 'AUDITOR')).toBe(true);
    expect(isReservedRole('Approver', 'APPROVER')).toBe(false);
  });

  it('a holder may give a role only when they hold every one of its flags', () => {
    const held = (granted: string[]) => (module: string, action: string) =>
      granted.includes(`${module}:${action}`);
    const approver = flags('approvals:read', 'approvals:update');
    expect(
      holdsRoleFlags(held(['approvals:read', 'approvals:update', 'branch:read']), approver),
    ).toBe(true);
    expect(holdsRoleFlags(held(['branch:create', 'branch:read', 'branch:update']), approver)).toBe(
      false,
    );
    // Nobody but a super user holds the super-user role.
    expect(holdsRoleFlags(() => true, {}, 'Super Admin')).toBe(false);
    expect(holdsRoleFlags(() => true, { '*': { '*': true } })).toBe(false);
  });

  it('a merchant portal role carries nothing beyond the merchant portal', () => {
    const merchant = flags(
      'merchants:create',
      'merchants:read',
      'merchants:update',
      'merchants:delete',
      'merchant-dashboard:read',
      'discount-settlements:read',
      'merchant-payouts:read',
    );
    expect(isMerchantPortalRole(merchant, 'Merchant')).toBe(true);
    expect(isMerchantPortalRole(flags('merchants:read', 'approvals:update'), 'Merchant')).toBe(
      false,
    );
    expect(isMerchantPortalRole(flags('discount-settlements:approve'), 'Merchant')).toBe(false);
    expect(isMerchantPortalRole(flags('merchant-payouts:update'), 'Merchant')).toBe(false);
    expect(isMerchantPortalRole(merchant, 'Auditor')).toBe(false);
    expect(isMerchantPortalRole({ '*': { '*': true } }, 'Merchant')).toBe(false);
  });
});
