import type { Principal } from '#core/application/security/principal.js';
import { ForbiddenError, ValidationError } from '#core/domain/errors/app-error.js';
import type { User } from '../domain/user.entity.js';
import type { UserRepository } from '../domain/user.repository.js';
import {
  assertAffiliations,
  assertAssignableRoles,
  assertManageable,
  assertProviderAssignable,
  assertSignInIsPhone,
} from './staff-account.rules.js';
import { generateTemporaryPassword } from './user-admin.use-cases.js';

const principal = (
  permissions: string[],
  attributes: Record<string, string | null> = {},
): Principal => ({
  userId: 'u1',
  username: '0911000001',
  sessionId: 's1',
  roles: [],
  permissions,
  attributes: { branchCode: null, loanProviderId: null, ...attributes },
  mfaVerified: false,
  authMethod: 'password',
});

const SUPER = principal(['*']);
const PROVIDER_ADMIN = principal(['users:create:provider'], { loanProviderId: 'p1' });
const role = (name: string) => ({ code: name.toUpperCase(), name, permissions: [] });

describe('Gebeya staff-account rules', () => {
  it('only a Super Admin assigns the Super Admin or Admin role', () => {
    expect(() => assertAssignableRoles(PROVIDER_ADMIN, [role('Admin')], 'create')).toThrow(
      'You cannot create a user with a higher-privileged role.',
    );
    expect(() => assertAssignableRoles(PROVIDER_ADMIN, [role('Super Admin')], 'assign')).toThrow(
      'You cannot assign a higher-privileged role.',
    );
    expect(() => assertAssignableRoles(PROVIDER_ADMIN, [role('Merchant')], 'create')).not.toThrow();
    expect(() => assertAssignableRoles(SUPER, [role('Admin')], 'create')).not.toThrow();
  });

  it('provider staff attach accounts to their own provider only', () => {
    expect(() => assertProviderAssignable(PROVIDER_ADMIN, 'p2', 'create')).toThrow(
      'You can only create users for your own provider.',
    );
    expect(() => assertProviderAssignable(PROVIDER_ADMIN, 'p2', 'assign')).toThrow(
      'You can only assign users to your own provider.',
    );
    expect(() => assertProviderAssignable(PROVIDER_ADMIN, 'p1', 'create')).not.toThrow();
    expect(() => assertProviderAssignable(PROVIDER_ADMIN, null, 'assign')).not.toThrow();
    // Staff tied to no provider cannot hand one out; a Super Admin can.
    expect(() => assertProviderAssignable(principal(['users:create']), 'p1', 'create')).toThrow(
      ForbiddenError,
    );
    expect(() => assertProviderAssignable(SUPER, 'p2', 'create')).not.toThrow();
  });

  it('only a Super Admin manages a Super Admin account', () => {
    const superAccount = { permissions: ['*'] } as unknown as User;
    const staffAccount = { permissions: ['users:create'] } as unknown as User;
    expect(() => assertManageable(PROVIDER_ADMIN, superAccount)).toThrow(
      'Only a Super Admin can manage a Super Admin account.',
    );
    // The provider-scoped grant covers the same permission on an unassigned account.
    expect(() => assertManageable(PROVIDER_ADMIN, staffAccount)).not.toThrow();
    expect(() => assertManageable(SUPER, superAccount)).not.toThrow();
  });

  it('nobody manages an account holding a permission they do not hold', () => {
    const reporter = { permissions: ['reports:read'] } as unknown as User;
    expect(() => assertManageable(PROVIDER_ADMIN, reporter)).toThrow(
      'You cannot manage an account with permissions you do not hold.',
    );
    expect(() => assertManageable(SUPER, reporter)).not.toThrow();
  });

  it('keeps the phone number as the sign-in name', () => {
    expect(() => assertSignInIsPhone('0911000002', '0911000003')).toThrow(ValidationError);
    expect(() => assertSignInIsPhone('0911000002', '0911000002')).not.toThrow();
    expect(() => assertSignInIsPhone('0911000002', null)).not.toThrow();
  });

  it('checks the affiliations exist and branch staff pick merchants of their branch', async () => {
    const users = {
      loanProviderExists: vi.fn((id: string) => Promise.resolve(id === 'p1')),
      branchExists: vi.fn((id: string) => Promise.resolve(id === 'b1')),
      findMerchant: vi.fn((id: string) =>
        Promise.resolve(
          id === 'm1' ? { id, branchId: 'b1' } : id === 'm2' ? { id, branchId: 'b2' } : null,
        ),
      ),
    } as unknown as UserRepository;
    const branchStaff = principal(['users:create'], { branchCode: 'b1' });

    await expect(assertAffiliations(users, SUPER, { loanProviderId: 'nope' })).rejects.toThrow(
      ValidationError,
    );
    await expect(assertAffiliations(users, SUPER, { branchCode: 'nope' })).rejects.toThrow(
      ValidationError,
    );
    await expect(assertAffiliations(users, SUPER, { merchantId: 'nope' })).rejects.toThrow(
      ValidationError,
    );
    await expect(assertAffiliations(users, branchStaff, { merchantId: 'm2' })).rejects.toThrow(
      'You can only create users for merchants in your branch.',
    );
    await expect(
      assertAffiliations(users, branchStaff, { merchantId: 'm1', loanProviderId: 'p1' }),
    ).resolves.toBeUndefined();
    await expect(assertAffiliations(users, SUPER, { merchantId: 'm2' })).resolves.toBeUndefined();
  });

  it('generates temporary passwords with every character class', () => {
    for (let i = 0; i < 20; i++) {
      const pw = generateTemporaryPassword();
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/\d/);
      expect(pw).toMatch(/[^A-Za-z0-9]/);
    }
  });
});
