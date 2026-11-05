import type { Principal } from '#core/application/security/principal.js';
import { ForbiddenError } from '#core/domain/errors/app-error.js';
import { AuthorizationService } from '#modules/authorization/application/authorization.service.js';
import {
  ProviderScopePolicy,
  UnassignedScopePolicy,
} from '#modules/access-control/application/provider-scope.policies.js';
import { withAccessControlGrants } from '#modules/roles/domain/role-permissions.js';
import { User, type UserProps } from '../domain/user.entity.js';
import type { RoleSummary, UserRepository } from '../domain/user.repository.js';
import { CreateUserUseCase } from './create-user.use-case.js';
import type { PasswordPolicyService } from './password-policy.service.js';
import type { StaffCredentialsNotifier } from './staff-credentials.notifier.js';
import { UpdateUserUseCase } from './update-user.use-case.js';
import { ResetUserPasswordUseCase } from './user-admin.use-cases.js';

/**
 * The account rules of Gebeya's Access Control on AppCore's user use cases
 * (fakes for persistence; the real authorization service and scope policies).
 */

const ROLES: Record<string, RoleSummary> = {
  SUPER_ADMIN: { code: 'SUPER_ADMIN', name: 'Super Admin', permissions: ['*'] },
  ADMIN: { code: 'ADMIN', name: 'Admin', permissions: ['reports:read'] },
  MERCHANT: { code: 'MERCHANT', name: 'Merchant', permissions: ['merchants:read'] },
  REPORTER: { code: 'REPORTER', name: 'Reporter', permissions: ['reports:read'] },
};

function account(id: string, over: Partial<UserProps> = {}): User {
  const roleCode = over.roleCodes?.[0] ?? 'REPORTER';
  return User.reconstitute(
    {
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: null,
      updatedBy: null,
      version: 1,
      deletedAt: null,
      deletedBy: null,
    },
    {
      username: '0911000009',
      email: `${id}@nib.et`,
      fullName: 'Staff Member',
      phoneNumber: '0911000009',
      passwordHash: 'hash',
      status: 'ACTIVE',
      branchCode: null,
      loanProviderId: null,
      merchantId: null,
      externalSubject: null,
      externalProvider: null,
      mfaEnabled: false,
      mfaMethod: null,
      mfaSecret: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      passwordChangedAt: null,
      passwordMustChange: false,
      roleCodes: [roleCode],
      roles: [{ ...ROLES[roleCode]!, permissions: [...ROLES[roleCode]!.permissions] }],
      ...over,
    },
  );
}

function principal(codes: string[], loanProviderId: string | null = null): Principal {
  return {
    userId: 'admin',
    username: '0911000001',
    sessionId: 's1',
    roles: [],
    permissions: withAccessControlGrants(codes, loanProviderId),
    attributes: { branchCode: null, loanProviderId },
    mfaVerified: false,
    authMethod: 'password',
  };
}

const PROVIDER_ADMIN = principal(
  ['access-control:create', 'access-control:read', 'access-control:update', 'reports:read'],
  'p1',
);

function setup(existing: User[] = []) {
  const store = new Map(existing.map((u) => [u.id, u]));
  const users = {
    getById: vi.fn((id: string) => Promise.resolve(store.get(id)!)),
    findByUsername: vi.fn().mockResolvedValue(null),
    findByEmail: vi.fn().mockResolvedValue(null),
    findRoles: vi.fn((codes: string[]) =>
      Promise.resolve(codes.map((c) => ROLES[c]!).filter(Boolean)),
    ),
    loanProviderExists: vi.fn().mockResolvedValue(true),
    branchExists: vi.fn().mockResolvedValue(true),
    findMerchant: vi.fn((id: string) => Promise.resolve({ id, branchId: null })),
    save: vi.fn((u: User) => Promise.resolve(u)),
    update: vi.fn((u: User) => Promise.resolve(u)),
  } as unknown as UserRepository;
  const authz = new AuthorizationService({ record: vi.fn().mockResolvedValue(undefined) });
  authz.registerPolicy(ProviderScopePolicy);
  authz.registerPolicy(UnassignedScopePolicy);
  const tx = { run: <T>(fn: () => Promise<T>) => fn() };
  const sessions = { terminateAllForUser: vi.fn().mockResolvedValue(1) };
  const passwords = {
    assertAcceptable: vi.fn().mockResolvedValue(undefined),
    remember: vi.fn().mockResolvedValue(undefined),
    policy: { password: { changeOnFirstLogin: true } },
  } as unknown as PasswordPolicyService;
  const credentials = {
    accountCreated: vi.fn().mockResolvedValue(undefined),
    passwordReset: vi.fn().mockResolvedValue(true),
    resend: vi.fn().mockResolvedValue(true),
  } as unknown as StaffCredentialsNotifier & Record<string, ReturnType<typeof vi.fn>>;
  const hasher = {
    hash: vi.fn((p: string) => Promise.resolve(`hashed:${p}`)),
    verify: vi.fn(),
    needsRehash: vi.fn().mockReturnValue(false),
  };
  const events = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() };
  return {
    users,
    sessions,
    credentials,
    passwords,
    create: new CreateUserUseCase(users, hasher, tx, authz, passwords, credentials),
    update: new UpdateUserUseCase(users, tx, sessions, authz),
    reset: new ResetUserPasswordUseCase(
      users,
      hasher,
      sessions,
      events,
      authz,
      passwords,
      credentials,
    ),
  };
}

const newUser = (over: Record<string, unknown> = {}) => ({
  username: '0911000002',
  phoneNumber: '0911000002',
  email: 'new@nib.et',
  fullName: 'New Staff',
  password: 'Str0ng!Passw0rd',
  roles: ['REPORTER'],
  ...over,
});

describe('Gebeya staff accounts on AppCore user administration', () => {
  it('creates accounts within the provider admin’s own provider (or none)', async () => {
    const { create } = setup();
    const own = await create.execute({
      principal: PROVIDER_ADMIN,
      ...newUser({ loanProviderId: 'p1' }),
    });
    expect(own.loanProviderId).toBe('p1');
    await expect(
      create.execute({ principal: PROVIDER_ADMIN, ...newUser({ loanProviderId: 'p2' }) }),
    ).rejects.toThrow('You can only create users for your own provider.');
    await expect(
      create.execute({ principal: PROVIDER_ADMIN, ...newUser({ roles: ['ADMIN'] }) }),
    ).rejects.toThrow('You cannot create a user with a higher-privileged role.');
  });

  it('texts the sign-in details to a new merchant user', async () => {
    const { create, credentials } = setup();
    const merchantAdmin = principal(['access-control:create', 'merchants:read']);
    await create.execute({
      principal: merchantAdmin,
      ...newUser({ roles: ['MERCHANT'], merchantId: 'm1' }),
    });
    expect(credentials.accountCreated).toHaveBeenCalledWith(
      expect.objectContaining({ merchantId: 'm1' }),
      'Str0ng!Passw0rd',
    );
  });

  it('refuses accounts of another provider and Super Admin accounts', async () => {
    const other = account('other', { loanProviderId: 'p2' });
    const root = account('root', { roleCodes: ['SUPER_ADMIN'] });
    const { update } = setup([other, root]);
    await expect(
      update.execute({ principal: PROVIDER_ADMIN, id: 'other', version: 1, fullName: 'X Y' }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      update.execute({ principal: PROVIDER_ADMIN, id: 'root', version: 1, fullName: 'X Y' }),
    ).rejects.toThrow('Only a Super Admin can manage a Super Admin account.');
  });

  it('signs the user out when the role or the status changes, not for other edits', async () => {
    const staff = account('staff', { loanProviderId: 'p1', roleCodes: ['MERCHANT'] });
    const { update, sessions } = setup([staff]);
    // Managing a merchant user takes the merchant permissions it carries.
    const admin = principal(
      [
        'access-control:create',
        'access-control:read',
        'access-control:update',
        'reports:read',
        'merchants:read',
      ],
      'p1',
    );

    await update.execute({ principal: admin, id: 'staff', version: 1, fullName: 'A B' });
    expect(sessions.terminateAllForUser).not.toHaveBeenCalled();

    await update.execute({
      principal: admin,
      id: 'staff',
      version: 1,
      roles: ['REPORTER'],
    });
    expect(sessions.terminateAllForUser).toHaveBeenLastCalledWith('staff', 'role_changed');

    await update.execute({
      principal: admin,
      id: 'staff',
      version: 1,
      status: 'DISABLED',
    });
    expect(sessions.terminateAllForUser).toHaveBeenLastCalledWith('staff', 'status:DISABLED');
  });

  it('moves an account only to the admin’s own provider', async () => {
    const staff = account('staff', { loanProviderId: null });
    const { update } = setup([staff]);
    await expect(
      update.execute({ principal: PROVIDER_ADMIN, id: 'staff', version: 1, loanProviderId: 'p2' }),
    ).rejects.toThrow('You can only assign users to your own provider.');
    const moved = await update.execute({
      principal: PROVIDER_ADMIN,
      id: 'staff',
      version: 1,
      loanProviderId: 'p1',
    });
    expect(moved.loanProviderId).toBe('p1');
  });

  it('resets a password to a generated one sent by SMS (the original reset)', async () => {
    const staff = account('staff', { loanProviderId: 'p1' });
    const { reset, credentials, sessions } = setup([staff]);
    // Without the account's own permissions, no reset (it would hand them over).
    await expect(
      reset.execute(principal(['access-control:update'], 'p1'), 'staff'),
    ).rejects.toThrow('You cannot manage an account with permissions you do not hold.');
    const resetter = principal(['access-control:update', 'reports:read'], 'p1');
    const result = await reset.execute(resetter, 'staff');
    expect(result.smsSent).toBe(true);
    const sent = (credentials.passwordReset as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(sent[1]).toMatch(/^.{16}$/);
    expect(sessions.terminateAllForUser).toHaveBeenCalledWith('staff', 'password_reset');
  });
});
