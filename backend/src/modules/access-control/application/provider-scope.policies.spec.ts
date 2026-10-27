import type { Principal } from '#core/application/security/principal.js';
import { AuthorizationService } from '#modules/authorization/application/authorization.service.js';
import { withAccessControlGrants } from '#modules/roles/domain/role-permissions.js';
import { ProviderScopePolicy, UnassignedScopePolicy } from './provider-scope.policies.js';

/** A staff member whose role holds the given Gebeya flags (as the user mapper builds it). */
const staff = (codes: string[], loanProviderId: string | null): Principal => ({
  userId: 'u1',
  username: '0911000001',
  sessionId: 's1',
  roles: [],
  permissions: withAccessControlGrants(codes, loanProviderId),
  attributes: { branchCode: null, loanProviderId },
  mfaVerified: false,
  authMethod: 'password',
});

const account = (loanProviderId: string | null) => ({
  type: 'User',
  id: 'target',
  ownerId: 'target',
  attributes: { branchCode: null, loanProviderId },
});

describe('Access Control flags on AppCore user administration', () => {
  const authz = new AuthorizationService({ record: vi.fn().mockResolvedValue(undefined) });
  authz.registerPolicy(ProviderScopePolicy);
  authz.registerPolicy(UnassignedScopePolicy);

  it('open the Users and Roles & permissions pages for the actions the role holds', () => {
    expect(withAccessControlGrants(['access-control:read'], null)).toEqual([
      'access-control:read',
      'roles:read',
      'users:read',
    ]);
    const all = withAccessControlGrants(
      ['access-control:create', 'access-control:update', 'access-control:delete'],
      null,
    );
    expect(all).toEqual(
      expect.arrayContaining([
        'roles:create',
        'roles:update',
        'roles:delete',
        'users:create',
        'users:update',
        'users:reset-password',
        'users:delete',
        'users:restore',
      ]),
    );
    expect(all).not.toContain('users:read');
    expect(withAccessControlGrants(['reports:read'], null)).toEqual(['reports:read']);
    expect(withAccessControlGrants(['*'], 'p1')).toEqual(['*']);
  });

  it('let provider staff manage their provider and unassigned accounts only (original /api/users)', () => {
    const admin = staff(['access-control:read', 'access-control:update'], 'p1');
    expect(admin.permissions).toContain('users:update:provider');
    expect(admin.permissions).toContain('users:update:unassigned');
    expect(admin.permissions).toContain('roles:update'); // roles are not provider-scoped

    expect(authz.listConstraint(admin, 'users:read')).toEqual({
      kind: 'any-of',
      constraints: [{ loanProviderId: 'p1' }, { loanProviderId: null }],
    });
    expect(authz.can(admin, 'users:update', account('p1'))).toBe(true);
    expect(authz.can(admin, 'users:update', account(null))).toBe(true);
    expect(authz.can(admin, 'users:update', account('p2'))).toBe(false);
  });

  it('give staff tied to no provider (and Super Admin) every account', () => {
    const untied = staff(['access-control:read'], null);
    expect(authz.listConstraint(untied, 'users:read')).toEqual({ kind: 'all' });
    expect(authz.can(untied, 'users:read', account('p2'))).toBe(true);
    expect(authz.listConstraint(staff(['*'], 'p1'), 'users:read')).toEqual({ kind: 'all' });
  });
});
