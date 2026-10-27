import { Injectable } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { PersistenceMapper } from '#core/application/mapper.js';
import type { AuditSnapshot } from '#core/domain/audit-change.js';
import { compareCodeUnits } from '#core/domain/strings.js';
import {
  PrismaBaseRepository,
  type PrismaDelegate,
  type QuerySpec,
} from '#core/infrastructure/prisma/prisma-base.repository.js';
import { PrismaService, type DbClient } from '#core/infrastructure/prisma/prisma.service.js';
import {
  GEBEYA_MODULES,
  PERMISSION_CATALOGUE,
} from '#modules/authorization/domain/permission-catalogue.js';
import { Role } from '../domain/role.entity.js';
import type { PermissionDefinition, RoleRepository } from '../domain/role.repository.js';
import {
  codesToStored,
  CORE_ROLE_NAMES,
  parseStoredPermissions,
  roleCodeOf,
  storedToCodes,
} from '../domain/role-permissions.js';

/** Users counted for "role in use": soft-deleted accounts no longer hold it. */
const roleInclude = {
  _count: { select: { users: { where: { deletedAt: null } } } },
} satisfies Prisma.RoleInclude;

type RoleRecord = Prisma.RoleGetPayload<{ include: typeof roleInclude }>;
type RoleWrite = Omit<Prisma.RoleUncheckedCreateInput, 'users'>;

const MODULE_KEYS = Object.keys(GEBEYA_MODULES);

/**
 * Maps the Gebeya `Role` row (permissions as JSON flags) to the AppCore Role
 * aggregate (permission codes) and back.
 */
class RolePersistenceMapper extends PersistenceMapper<Role, RoleRecord, RoleWrite> {
  toDomain(r: RoleRecord): Role {
    return Role.reconstitute(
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
        code: roleCodeOf(r),
        name: r.name,
        description: r.description,
        // The roles the original application relies on by name are system roles too
        // (never deleted or renamed), as its Access Control protected them.
        isSystem: r.isSystem || CORE_ROLE_NAMES.includes(r.name.trim()),
        permissionCodes: storedToCodes(parseStoredPermissions(r.permissions), r.name),
        userCount: r._count.users,
      },
    );
  }

  toPersistence(role: Role): RoleWrite {
    const m = role.metadata;
    const s = role.toSnapshot();
    return {
      id: m.id,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      createdBy: m.createdBy,
      updatedBy: m.updatedBy,
      version: m.version,
      deletedAt: m.deletedAt,
      deletedBy: m.deletedBy,
      code: s.code,
      name: s.name,
      description: s.description,
      isSystem: s.isSystem,
      permissions: JSON.stringify(codesToStored(s.permissionCodes, MODULE_KEYS)),
    };
  }
}

@Injectable()
export class PrismaRoleRepository
  extends PrismaBaseRepository<Role, RoleRecord, RoleWrite>
  implements RoleRepository
{
  protected readonly resourceName = 'Role';
  protected readonly mapper = new RolePersistenceMapper();
  protected override readonly include = roleInclude;
  protected readonly querySpec: QuerySpec = {
    sortable: { code: 'code', name: 'name', createdAt: 'createdAt' },
    filterable: {
      id: { column: 'id', type: 'string' },
      code: { column: 'code', type: 'string' },
      isSystem: { column: 'isSystem', type: 'boolean' },
    },
    searchable: ['name', 'code', 'description'],
    defaultSort: [{ field: 'name', direction: 'asc' }],
  };

  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected delegate(db: DbClient): PrismaDelegate {
    return db.role;
  }

  /** Codes may be derived from names, so match in memory (roles are a short list). */
  async findByCode(code: string): Promise<Role | null> {
    const wanted = code.trim().toUpperCase();
    const rows = await this.db.role.findMany({ where: { deletedAt: null }, include: roleInclude });
    const row = rows.find((r) => roleCodeOf(r) === wanted);
    return row ? this.toDomain(row) : null;
  }

  async memberIds(roleId: string): Promise<string[]> {
    const rows = await this.db.user.findMany({
      where: { roleId, deletedAt: null },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  listPermissions(): Promise<PermissionDefinition[]> {
    return Promise.resolve(
      Object.entries(PERMISSION_CATALOGUE)
        .map(([code, description]) => ({ code, description }))
        .sort((a, b) => compareCodeUnits(a.code, b.code)),
    );
  }

  /** Permission grants are part of the audited view of a role. */
  protected override auditSnapshot(role: Role): AuditSnapshot {
    const { permissions: _stored, ...columns } = super.auditSnapshot(role);
    return { ...columns, permissions: [...role.permissionCodes].sort(compareCodeUnits) };
  }

  /**
   * The super-user role keeps its stored JSON untouched (its permissions cannot
   * change; the original application shows menus from that JSON).
   */
  protected override prepareWrite(
    data: Record<string, unknown>,
    role: Role,
    operation: 'create' | 'update',
  ): Promise<Record<string, unknown>> {
    if (operation === 'update' && role.permissionCodes.includes('*')) {
      const { permissions: _unchanged, ...rest } = data;
      return Promise.resolve(rest);
    }
    return Promise.resolve(data);
  }
}
