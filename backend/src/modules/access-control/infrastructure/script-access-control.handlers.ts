import { Injectable } from '@nestjs/common';
import type { RouteMethods } from '#modules/gebeya-core/application/handler-response.js';
import {
  ScriptDepsFactory,
  type ScriptDeps,
} from '#modules/gebeya-core/infrastructure/script-deps.js';
import { GEBEYA_MODULES } from '#modules/authorization/domain/permission-catalogue.js';
import { SUPER_ADMIN_ROLE_NAME } from '#modules/roles/domain/role-permissions.js';
import type {
  AccessControlHandlers,
  CurrentStaffUser,
  CurrentStaffUserQuery,
} from '../application/access-control.ports.js';
import { branchUsersRoute } from './scripts/branch-users.route.js';
import { pwnedPasswordRoute } from './scripts/pwned-password.route.js';
import { rolesRoute } from './scripts/roles.route.js';
import { usersRoute } from './scripts/users.route.js';

/** The moved access-control route handlers, bound to this backend. */
@Injectable()
export class ScriptAccessControlHandlers implements AccessControlHandlers {
  readonly users: RouteMethods;
  readonly roles: RouteMethods;
  readonly branchUsers: RouteMethods;
  readonly pwnedPassword: RouteMethods;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('AccessControl');
    this.users = usersRoute(deps);
    this.roles = rolesRoute(deps);
    this.branchUsers = branchUsersRoute(deps);
    this.pwnedPassword = pwnedPasswordRoute(deps);
  }
}

const ALL_ACTIONS = ['create', 'read', 'update', 'delete', 'approve'];

/**
 * gebeya/src/app/api/auth/user: the user record (no secrets) with the role
 * name, provider name and the role's stored module flags. A role stored with
 * the `*` wildcard (created in this backend) is shown with every module, and
 * so is Super Admin: it passes every check (`*`, as in the original
 * middleware), so its screens and menu must not refuse what the API allows —
 * the original hid modules missing from the role's stored map from it.
 */
@Injectable()
export class PrismaCurrentStaffUser implements CurrentStaffUserQuery {
  private readonly deps: ScriptDeps;

  constructor(scripts: ScriptDepsFactory) {
    this.deps = scripts.create('CurrentUser');
  }

  async find(userId: string): Promise<CurrentStaffUser | null> {
    const user = await this.deps.prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        loanProvider: true,
      },
    });
    if (!user) return null;

    const { password: _password, mfaSecret: _mfaSecret, role, loanProvider, ...rest } = user;
    let permissions: Record<string, Record<string, boolean>>;
    try {
      permissions = JSON.parse(role.permissions) as Record<string, Record<string, boolean>>;
    } catch {
      permissions = {};
    }
    if (permissions['*']?.['*'] === true || role.name.trim() === SUPER_ADMIN_ROLE_NAME) {
      const stored = permissions['*'] ? {} : permissions;
      permissions = {
        ...stored,
        ...Object.fromEntries(
          Object.keys(GEBEYA_MODULES).map((m) => [
            m,
            Object.fromEntries(ALL_ACTIONS.map((a) => [a, true])),
          ]),
        ),
      };
    }
    return {
      ...rest,
      role: role.name,
      providerName: loanProvider?.name,
      permissions,
    };
  }
}
