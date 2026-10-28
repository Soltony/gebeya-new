import { type Prisma } from '#generated/prisma/client.js';
import { PersistenceMapper } from '#core/application/mapper.js';
import {
  parseStoredPermissions,
  roleCodeOf,
  storedToCodes,
  withGebeyaGrants,
} from '#modules/roles/domain/role-permissions.js';
import { User, type MfaMethod, type UserStatus } from '../domain/user.entity.js';

export const userInclude = {
  role: { select: { id: true, code: true, name: true, permissions: true, deletedAt: true } },
} satisfies Prisma.UserInclude;

export type UserRecord = Prisma.UserGetPayload<{ include: typeof userInclude }>;
/**
 * Columns written for a user. `roleId` is resolved from the role code by the
 * repository (PrismaUserRepository.prepareWrite) inside the write transaction.
 */
export type UserWrite = Omit<Prisma.UserUncheckedCreateInput, 'roleId'> & { roleId?: string };

/**
 * Gebeya stores the account state as text. AppCore statuses map onto it so the
 * original application (which blocks only "Inactive") keeps working:
 *   ACTIVE ⇄ Active · DISABLED ⇄ Inactive · LOCKED ⇄ Locked · PENDING_ACTIVATION ⇄ Pending
 */
const STATUS_FROM_DB: Record<string, UserStatus> = {
  active: 'ACTIVE',
  inactive: 'DISABLED',
  locked: 'LOCKED',
  pending: 'PENDING_ACTIVATION',
};
const STATUS_TO_DB: Record<UserStatus, string> = {
  ACTIVE: 'Active',
  DISABLED: 'Inactive',
  LOCKED: 'Locked',
  PENDING_ACTIVATION: 'Pending',
};

/** Unknown values fail closed (the account cannot sign in). */
export const userStatusFromDb = (status: string): UserStatus =>
  STATUS_FROM_DB[status.trim().toLowerCase()] ?? 'DISABLED';
export const userStatusToDb = (status: UserStatus): string => STATUS_TO_DB[status];

/** Maps between the Gebeya `User` row and the User domain entity. */
export class UserPersistenceMapper extends PersistenceMapper<User, UserRecord, UserWrite> {
  toDomain(r: UserRecord): User {
    const roles =
      r.role && r.role.deletedAt === null
        ? [
            {
              code: roleCodeOf(r.role),
              name: r.role.name,
              // The account's effective codes (token): Access Control flags open
              // user and role administration (scoped to the user's provider), the
              // Audit Logs flag and the Auditor role open the audit trail.
              permissions: withGebeyaGrants(
                storedToCodes(parseStoredPermissions(r.role.permissions), r.role.name),
                { loanProviderId: r.loanProviderId, roleName: r.role.name },
              ),
            },
          ]
        : [];
    return User.reconstitute(
      {
        id: r.id,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        createdBy: r.createdBy,
        updatedBy: r.updatedBy,
        version: r.version,
        deletedAt: r.deletedAt,
        deletedBy: r.deletedBy,
      },
      {
        username: r.phoneNumber.trim().toLowerCase(),
        email: r.email,
        fullName: r.fullName,
        phoneNumber: r.phoneNumber,
        // External (SSO-only) accounts have no local password.
        passwordHash: r.password ? r.password : null,
        status: userStatusFromDb(r.status),
        branchCode: r.branchId,
        loanProviderId: r.loanProviderId,
        merchantId: r.merchantId,
        externalSubject: r.externalSubject,
        externalProvider: r.externalProvider,
        mfaEnabled: r.mfaEnabled,
        mfaMethod: (r.mfaMethod as MfaMethod | null) ?? null,
        mfaSecret: r.mfaSecret,
        failedLoginAttempts: r.failedLoginAttempts,
        lockedUntil: r.lockedUntil,
        lastLoginAt: r.lastLoginAt,
        passwordChangedAt: r.passwordChangedAt,
        passwordMustChange: r.passwordChangeRequired,
        roleCodes: roles.map((x) => x.code),
        roles,
      },
    );
  }

  toPersistence(user: User): UserWrite {
    const s = user.toSnapshot();
    const m = user.metadata;
    return {
      id: m.id,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      createdBy: m.createdBy,
      updatedBy: m.updatedBy,
      version: m.version,
      deletedAt: m.deletedAt,
      deletedBy: m.deletedBy,
      phoneNumber: s.phoneNumber ?? s.username,
      email: s.email,
      fullName: s.fullName,
      password: s.passwordHash ?? '',
      status: userStatusToDb(s.status),
      branchId: s.branchCode,
      loanProviderId: s.loanProviderId,
      merchantId: s.merchantId,
      externalSubject: s.externalSubject,
      externalProvider: s.externalProvider,
      mfaEnabled: s.mfaEnabled,
      mfaMethod: s.mfaMethod,
      mfaSecret: s.mfaSecret,
      failedLoginAttempts: s.failedLoginAttempts,
      lockedUntil: s.lockedUntil,
      lastLoginAt: s.lastLoginAt,
      passwordChangedAt: s.passwordChangedAt,
      passwordChangeRequired: s.passwordMustChange,
    };
  }
}
