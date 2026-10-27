import type { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import {
  GEBEYA_MODULES,
  PERMISSION_CATALOGUE,
  type SystemRoleDefinition,
} from '#modules/authorization/domain/permission-catalogue.js';
import {
  codesToStored,
  parseStoredPermissions,
  roleCodeOf,
  storedToCodes,
  SUPER_ADMIN_ROLE_NAME,
} from '#modules/roles/domain/role-permissions.js';

export interface CatalogueState {
  permissions: Array<{
    code: string;
    description: string | null;
    deleted: boolean;
    roleCount: number;
  }>;
  roles: Array<{ code: string; isSystem: boolean; permissions: string[] }>;
}

export interface CatalogueSyncPlan {
  /** In the code catalogue, missing from (or soft-deleted in) the database. */
  createPermissions: Array<{ code: string; description: string }>;
  /** Present, but the description changed in code. */
  updatePermissions: Array<{ code: string; description: string }>;
  /** In the database but no longer in the code catalogue. */
  orphanPermissions: Array<{ code: string; roleCount: number; pruned: boolean }>;
  /** Standard roles that do not exist yet (created with their default permissions). */
  createRoles: Array<{ code: string; permissions: string[] }>;
  /** Standard roles whose permissions differ from the defaults. */
  driftedRoles: Array<{ code: string; missing: string[]; extra: string[]; reset: boolean }>;
}

export interface CatalogueSyncOptions {
  /** Soft-delete orphan permissions that no role uses any more. */
  prune: boolean;
  /** Put the standard roles back to their default permissions. */
  resetRoles: boolean;
}

export const isEmptyPlan = (plan: CatalogueSyncPlan): boolean =>
  plan.createPermissions.length === 0 &&
  plan.updatePermissions.length === 0 &&
  plan.createRoles.length === 0 &&
  !plan.orphanPermissions.some((p) => p.pruned) &&
  !plan.driftedRoles.some((r) => r.reset);

/**
 * Compares the code catalogue with the database. Pure: no I/O, so the plan can
 * be shown (--dry-run) and tested before anything is written.
 *
 * Deliberately conservative: an existing role's permissions are an
 * administrator's decision and are only reported as drift, never overwritten,
 * unless `resetRoles` is set.
 */
export function planCatalogueSync(
  catalogue: Readonly<Record<string, string>>,
  systemRoles: Readonly<Record<string, SystemRoleDefinition>>,
  state: CatalogueState,
  options: CatalogueSyncOptions,
): CatalogueSyncPlan {
  for (const [code, role] of Object.entries(systemRoles)) {
    const unknown = role.permissions.filter((p) => !(p in catalogue));
    if (unknown.length) {
      throw new Error(
        `Role ${code} grants permissions that are not in the catalogue: ${unknown.join(', ')}`,
      );
    }
  }
  return {
    ...planPermissions(catalogue, state, options),
    ...planRoles(systemRoles, state, options),
  };
}

function planPermissions(
  catalogue: Readonly<Record<string, string>>,
  state: CatalogueState,
  options: CatalogueSyncOptions,
): Pick<CatalogueSyncPlan, 'createPermissions' | 'updatePermissions' | 'orphanPermissions'> {
  const existing = new Map(state.permissions.map((p) => [p.code, p]));
  const plan: ReturnType<typeof planPermissions> = {
    createPermissions: [],
    updatePermissions: [],
    orphanPermissions: [],
  };
  for (const [code, description] of Object.entries(catalogue)) {
    const current = existing.get(code);
    if (!current || current.deleted) plan.createPermissions.push({ code, description });
    else if (current.description !== description) {
      plan.updatePermissions.push({ code, description });
    }
  }
  for (const permission of state.permissions) {
    if (permission.code in catalogue || permission.deleted) continue;
    plan.orphanPermissions.push({
      code: permission.code,
      roleCount: permission.roleCount,
      pruned: options.prune && permission.roleCount === 0,
    });
  }
  return plan;
}

function planRoles(
  systemRoles: Readonly<Record<string, SystemRoleDefinition>>,
  state: CatalogueState,
  options: CatalogueSyncOptions,
): Pick<CatalogueSyncPlan, 'createRoles' | 'driftedRoles'> {
  const roles = new Map(state.roles.map((r) => [r.code, r]));
  const plan: ReturnType<typeof planRoles> = { createRoles: [], driftedRoles: [] };
  for (const [code, definition] of Object.entries(systemRoles)) {
    const current = roles.get(code);
    if (!current) {
      plan.createRoles.push({ code, permissions: [...definition.permissions] });
      continue;
    }
    const held = new Set(current.permissions);
    const wanted = new Set(definition.permissions);
    const missing = definition.permissions.filter((p) => !held.has(p));
    const extra = current.permissions.filter((p) => !wanted.has(p));
    if (missing.length || extra.length) {
      plan.driftedRoles.push({ code, missing, extra, reset: options.resetRoles });
    }
  }
  return plan;
}

/**
 * Reads roles from the Gebeya `Role` table. The permission catalogue lives in
 * code (there is no permissions table): every catalogue code counts as present,
 * and codes granted by roles but unknown to the catalogue are reported as orphans.
 */
export async function readCatalogueState(prisma: PrismaService): Promise<CatalogueState> {
  const rows = await prisma.db.role.findMany({
    where: { deletedAt: null },
    orderBy: { name: 'asc' },
    select: { code: true, name: true, isSystem: true, permissions: true },
  });
  const roles = rows.map((r) => ({
    code: roleCodeOf(r),
    isSystem: r.isSystem || r.name.trim() === SUPER_ADMIN_ROLE_NAME,
    permissions: storedToCodes(parseStoredPermissions(r.permissions), r.name),
  }));
  const holders = new Map<string, number>();
  for (const role of roles) {
    for (const code of role.permissions) holders.set(code, (holders.get(code) ?? 0) + 1);
  }
  const known = Object.entries(PERMISSION_CATALOGUE).map(([code, description]) => ({
    code,
    description,
    deleted: false,
    roleCount: holders.get(code) ?? 0,
  }));
  const orphans = [...holders]
    .filter(([code]) => !(code in PERMISSION_CATALOGUE))
    .map(([code, roleCount]) => ({ code, description: null, deleted: false, roleCount }));
  return { permissions: [...known, ...orphans], roles };
}

const storedJson = (codes: readonly string[]): string =>
  JSON.stringify(codesToStored(codes, Object.keys(GEBEYA_MODULES)));

/**
 * Applies a plan in ONE transaction. The catalogue itself needs no writes (it
 * lives in code); standard roles are created or reset in the `Role` table.
 */
export async function applyCatalogueSync(
  prisma: PrismaService,
  plan: CatalogueSyncPlan,
  systemRoles: Readonly<Record<string, SystemRoleDefinition>>,
  actorId: string,
): Promise<void> {
  await prisma.transaction(async () => {
    const db = prisma.db;
    for (const { code } of plan.createRoles) {
      const definition = systemRoles[code]!;
      await db.role.create({
        data: {
          code,
          name: definition.name,
          description: definition.description,
          isSystem: true,
          permissions: storedJson(definition.permissions),
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
    }
    const resets = plan.driftedRoles.filter((r) => r.reset).map((r) => r.code);
    if (resets.length) {
      const rows = await db.role.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true },
      });
      for (const code of resets) {
        const row = rows.find((r) => roleCodeOf(r) === code);
        if (!row) continue;
        await db.role.update({
          where: { id: row.id },
          data: {
            code,
            permissions: storedJson(systemRoles[code]!.permissions),
            updatedBy: actorId,
            version: { increment: 1 },
          },
        });
      }
    }
  });
}
