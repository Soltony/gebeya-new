import { AUDIT_DETAILS_PERMISSION, withAuditGrants, withGebeyaGrants } from './role-permissions.js';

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
