import type { AuditSnapshot } from '#core/domain/audit-change.js';
import { Injectable } from '@nestjs/common';
import { ValidationError } from '#core/domain/errors/app-error.js';
import { compareCodeUnits } from '#core/domain/strings.js';
import type { FilterCondition, Page, PageRequest } from '#core/domain/pagination.js';
import {
  PrismaBaseRepository,
  type PrismaDelegate,
  type QuerySpec,
} from '#core/infrastructure/prisma/prisma-base.repository.js';
import { PrismaService, type DbClient } from '#core/infrastructure/prisma/prisma.service.js';
import {
  parseStoredPermissions,
  roleCodeOf,
  storedToCodes,
} from '#modules/roles/domain/role-permissions.js';
import type { User } from '../domain/user.entity.js';
import type {
  PasswordHistoryRepository,
  RoleSummary,
  UserAccessConstraint,
  UserContact,
  UserDirectoryFilter,
  UserRepository,
} from '../domain/user.repository.js';
import {
  userInclude,
  UserPersistenceMapper,
  type UserRecord,
  type UserWrite,
} from './user.persistence-mapper.js';

/** Authorization constraint attribute → column. */
const CONSTRAINT_COLUMNS: Record<string, string> = {
  ownerId: 'id',
  branchCode: 'branchId',
  loanProviderId: 'loanProviderId',
  merchantId: 'merchantId',
};

/** Signed-in accounts the directory may address: Active and temporarily Locked. */
const REACHABLE_STATUSES = ['Active', 'Locked'];

/**
 * AppCore user store on the Gebeya `User` table. The phone number is the
 * sign-in name; each user holds exactly one role (`roleId`).
 */
@Injectable()
export class PrismaUserRepository
  extends PrismaBaseRepository<User, UserRecord, UserWrite>
  implements UserRepository
{
  protected readonly resourceName = 'User';
  protected readonly mapper = new UserPersistenceMapper();
  protected override readonly include = userInclude;
  protected readonly querySpec: QuerySpec = {
    sortable: {
      username: 'phoneNumber',
      phoneNumber: 'phoneNumber',
      fullName: 'fullName',
      email: 'email',
      status: 'status',
      createdAt: 'createdAt',
      lastLoginAt: 'lastLoginAt',
    },
    filterable: {
      id: { column: 'id', type: 'string' },
      status: { column: 'status', type: 'string' },
      branchCode: { column: 'branchId', type: 'string' },
      branchId: { column: 'branchId', type: 'string' },
      loanProviderId: { column: 'loanProviderId', type: 'string' },
      merchantId: { column: 'merchantId', type: 'string' },
      roleId: { column: 'roleId', type: 'string' },
      mfaEnabled: { column: 'mfaEnabled', type: 'boolean' },
      createdAt: { column: 'createdAt', type: 'date' },
    },
    searchable: ['phoneNumber', 'fullName', 'email'],
    defaultSort: [{ field: 'createdAt', direction: 'desc' }],
  };

  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected delegate(db: DbClient): PrismaDelegate {
    return db.user;
  }

  /** The sign-in name is the phone number, matched exactly as stored. */
  findByUsername(username: string): Promise<User | null> {
    return this.findOneWhere({ phoneNumber: username.trim() });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.findOneWhere({ email: email.trim().toLowerCase() });
  }

  findByExternalIdentity(provider: string, subject: string): Promise<User | null> {
    return this.findOneWhere({ externalProvider: provider, externalSubject: subject });
  }

  findPageConstrained(
    request: PageRequest,
    constraints: UserAccessConstraint[] | null,
  ): Promise<Page<User>> {
    const scope = constraints
      ? {
          OR: constraints.map((c) =>
            Object.fromEntries(
              Object.entries(c).map(([attr, value]) => [
                CONSTRAINT_COLUMNS[attr] ?? '__invalid__',
                value,
              ]),
            ),
          ),
        }
      : {};
    const { deleted, filters } = takeDeletedFilter(request.filters);
    if (!deleted) return this.findPage({ ...request, filters }, undefined, scope);
    // Deleted accounts only (to find one and restore it), within the same scope.
    return this.findPage(
      { ...request, filters },
      { includeDeleted: true },
      { AND: [scope, { deletedAt: { not: null } }] },
    );
  }

  /** Roles by code (codes of roles created by the original app are derived from names). */
  async findRoles(codes: string[]): Promise<RoleSummary[]> {
    const wanted = new Set(codes.map((c) => c.trim().toUpperCase()));
    const roles = await this.db.role.findMany({ where: { deletedAt: null } });
    return roles
      .filter((r) => wanted.has(roleCodeOf(r)))
      .map((r) => ({
        code: roleCodeOf(r),
        name: r.name,
        permissions: storedToCodes(parseStoredPermissions(r.permissions), r.name),
      }));
  }

  async findActiveUserIds(filter: UserDirectoryFilter, limit = 1_000): Promise<string[]> {
    let roleIds: string[] | null = null;
    if (filter.roles?.length || filter.allPermissions?.length) {
      const wanted = new Set((filter.roles ?? []).map((r) => r.toUpperCase()));
      const roles = await this.db.role.findMany({ where: { deletedAt: null } });
      roleIds = roles
        .filter((r) => {
          if (wanted.size && !wanted.has(roleCodeOf(r))) return false;
          const held = storedToCodes(parseStoredPermissions(r.permissions), r.name);
          return (filter.allPermissions ?? []).every((p) =>
            grantingCodes(p).some((g) => held.includes(g)),
          );
        })
        .map((r) => r.id);
      if (roleIds.length === 0) return [];
    }
    const rows = await this.db.user.findMany({
      where: {
        deletedAt: null,
        status: { in: REACHABLE_STATUSES },
        ...(roleIds ? { roleId: { in: roleIds } } : {}),
        ...(filter.excludeIds?.length ? { id: { notIn: filter.excludeIds } } : {}),
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map((r) => r.id);
  }

  async findContacts(ids: readonly string[]): Promise<UserContact[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.user.findMany({
      where: { id: { in: [...ids] }, deletedAt: null },
      select: { id: true, phoneNumber: true, email: true, fullName: true },
    });
    return rows.map((r) => ({
      id: r.id,
      username: r.phoneNumber,
      email: r.email,
      fullName: r.fullName,
    }));
  }

  async findPasswordsChangedBetween(
    from: Date,
    to: Date,
    limit: number,
  ): Promise<Array<{ id: string; passwordChangedAt: Date }>> {
    const rows = await this.db.user.findMany({
      where: {
        deletedAt: null,
        status: 'Active',
        password: { not: '' },
        passwordChangedAt: { gte: from, lt: to },
      },
      select: { id: true, passwordChangedAt: true },
      take: limit,
    });
    return rows.map((r) => ({ id: r.id, passwordChangedAt: r.passwordChangedAt! }));
  }

  async loanProviderExists(id: string): Promise<boolean> {
    return (await this.db.loanProvider.count({ where: { id } })) > 0;
  }

  async branchExists(id: string): Promise<boolean> {
    return (await this.db.branch.count({ where: { id } })) > 0;
  }

  findMerchant(id: string): Promise<{ id: string; branchId: string | null } | null> {
    return this.db.merchant.findUnique({ where: { id }, select: { id: true, branchId: true } });
  }

  /** The role assignment is audited; sign-in bookkeeping is not a data change. */
  protected override readonly auditDiff = {
    ignore: ['lastLoginAt', 'failedLoginAttempts'],
  };

  protected override auditSnapshot(user: User): AuditSnapshot {
    return { ...super.auditSnapshot(user), roles: [...user.roleCodes].sort(compareCodeUnits) };
  }

  /** Resolves the role code to `roleId` (one role per user) in the write transaction. */
  protected override async prepareWrite(
    data: Record<string, unknown>,
    user: User,
  ): Promise<Record<string, unknown>> {
    const [code] = user.roleCodes;
    if (!code)
      throw new ValidationError([{ field: 'roles', message: 'Exactly one role is required' }]);
    const roles = await this.db.role.findMany({
      where: { deletedAt: null },
      select: { id: true, code: true, name: true },
    });
    const role = roles.find((r) => roleCodeOf(r) === code);
    if (!role) throw new ValidationError([{ field: 'roles', message: `Unknown role: ${code}` }]);
    return { ...data, roleId: role.id };
  }
}

/**
 * `deleted` is not a column filter: `true` lists the soft-deleted accounts
 * instead of the current ones (`false`, the default). Returns the other filters.
 */
function takeDeletedFilter(all: readonly FilterCondition[]): {
  deleted: boolean;
  filters: FilterCondition[];
} {
  let deleted = false;
  const filters: FilterCondition[] = [];
  for (const f of all) {
    if (f.field !== 'deleted') {
      filters.push(f);
      continue;
    }
    if (f.operator !== 'eq' || (f.value !== 'true' && f.value !== 'false')) {
      throw new ValidationError([{ field: 'filter[deleted]', message: 'must be true or false' }]);
    }
    deleted = f.value === 'true';
  }
  return { deleted, filters };
}

/** Permission codes that grant `permission` unscoped: itself, <resource>:* and *. */
function grantingCodes(permission: string): string[] {
  const [resource] = permission.split(':');
  return [...new Set(['*', permission, `${resource}:*`])];
}

/** Password history in its own table (hashes only, pruned to the policy size). */
@Injectable()
export class PrismaPasswordHistoryRepository implements PasswordHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async recent(userId: string, count: number): Promise<string[]> {
    if (count <= 0) return [];
    const rows = await this.prisma.db.passwordHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: count,
      select: { passwordHash: true },
    });
    return rows.map((r) => r.passwordHash);
  }

  async add(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.db.passwordHistory.create({ data: { userId, passwordHash } });
  }

  async prune(userId: string, keep: number): Promise<void> {
    const stale = await this.prisma.db.passwordHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: keep,
      select: { id: true },
    });
    if (stale.length) {
      await this.prisma.db.passwordHistory.deleteMany({
        where: { id: { in: stale.map((r) => r.id) } },
      });
    }
  }
}
